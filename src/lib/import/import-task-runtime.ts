/**
 * 导入任务的进程内运行时：启动编号、并发登记、心跳与后台调度。
 *
 * 从 import-tasks.ts 拆出（2026-11-17 结构整改）：这里不碰任务业务字段，只负责
 * 「谁在跑、跑完没、进程重启怎么识别」。import-tasks 再从这里转出，外部引用路径不变。
 */

import "server-only";

import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { serializeWrite } from "@/lib/db-write-queue";
import { getErrorMessage } from "@/lib/error-message";
import { createLogger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

const logger = createLogger('import-task-runtime');

/** 执行中刷新心跳的间隔 */
const HEARTBEAT_MS = 15_000;
/** 多实例部署时心跳超过此时长视为中断 */
export const STALE_HEARTBEAT_MS = 90_000;

// 本进程的启动编号：任务记录执行它的进程，进程不同即说明执行该任务的服务已重启
const runtime = globalThis as typeof globalThis & {
    __importTaskBootId?: string;
    __importTaskRunning?: Map<string, Set<symbol>>;
    __importTaskInflight?: Map<string, Promise<void>>;
};
/** 本进程的启动编号（测试中可更换以模拟重启） */
export function bootId(): string {
    return runtime.__importTaskBootId ??= randomUUID();
}
/**
 * 本进程正在执行的任务：每次执行（识别、保存）登记一个独立令牌，结束时只移除自己的令牌，
 * 抢占失败的并发请求不会移除获胜者的登记。
 */
const running: Map<string, Set<symbol>> = runtime.__importTaskRunning ??= new Map();

export function isRunningHere(id: string): boolean {
    return (running.get(id)?.size ?? 0) > 0;
}

/** 登记一次执行，返回释放函数（只释放本次登记，可重复调用） */
export function register(id: string): () => void {
    const token = Symbol(id);
    const tokens = running.get(id) ?? new Set<symbol>();
    tokens.add(token);
    running.set(id, tokens);
    return () => {
        const current = running.get(id);
        if (!current) return;
        current.delete(token);
        if (current.size === 0) running.delete(id);
    };
}
export const inflight: Map<string, Promise<void>> = runtime.__importTaskInflight ??= new Map();
export function startHeartbeat(id: string, model: 'task' | 'batch' = 'task'): () => void {
    const timer = setInterval(() => {
        const where = { id, runnerId: bootId() };
        const data = { heartbeatAt: new Date() };
        (model === 'batch' ? serializeWrite(() => prisma.importBatch.updateMany({ where, data })) : serializeWrite(() => prisma.importTask.updateMany({ where, data })))
            .catch((error: unknown) => logger.warn({ id, model, error: getErrorMessage(error) }, 'Import heartbeat failed'));
    }, HEARTBEAT_MS);
    timer.unref?.();
    return () => clearInterval(timer);
}

/**
 * 安排后台执行：在请求上下文中用 after() 保证响应返回后继续执行（含 Vercel），否则直接执行。
 * release 为调用方抢占成功前已登记的执行令牌，执行结束后释放。
 * 后台执行只使用任务中记录的用户编号从数据库读取用户，不读取请求的 Cookie 或会话。
 */
export function schedule(id: string, release: () => void, work: () => Promise<void>): void {
    scheduleWork(id, release, work);
}

/** 在后台执行一项工作（任务或批次分题）；inflight 以 id 记录，供测试等待 */
export function scheduleWork(id: string, release: () => void, work: () => Promise<void>): void {
    const run = () => {
        const promise = work()
            .catch((error: unknown) => logger.error({ taskId: id, error: getErrorMessage(error) }, 'Import task crashed'))
            .finally(() => {
                release();
                inflight.delete(id);
            });
        inflight.set(id, promise);
        return promise;
    };
    try {
        after(run);
    } catch {
        void run();
    }
}

/** 仅供测试：模拟服务重启（清空本进程的执行登记并更换启动编号） */
export function simulateRestartForTest(): void {
    running.clear();
    inflight.clear();
    runtime.__importTaskBootId = randomUUID();
}
