import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { createLogger } from "@/lib/logger";
import { syncAllUsers } from "@/lib/review/knowledge-points";
import { prisma } from "@/lib/prisma";
import { reconcileUserSchedules } from "@/lib/review/schedule-store";

/**
 * POST /api/cron/review-sync
 *
 * 每天凌晨由定时任务调用：把所有用户的错题重新聚合到知识点复习状态。
 * 复习页本身只读，不再每次进页面重算（那样 41 个知识点要写 41 次库，页面要 7 秒）。
 *
 * 鉴权：请求头 x-cron-token 必须等于 <数据目录>/config/review-cron-token 里的值。
 * 该文件不存在时端点直接拒绝（默认关闭），避免被外网随意触发。
 * 用文件而不是环境变量：启动参数由 launcher 拼装，改环境变量会影响部署脚本。
 */

/** 读密钥文件；读不到就视为未配置（端点关闭） */
function readCronToken(): string | null {
    const home = process.env.WRONG_NOTEBOOK_HOME;
    if (!home) return null;
    try {
        const value = fs.readFileSync(path.join(home, "config", "review-cron-token"), "utf8").trim();
        return value.length > 0 ? value : null;
    } catch {
        return null;
    }
}
const logger = createLogger("api:cron:review-sync");

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function handle(req: Request) {
    const expected = readCronToken();
    if (!expected) {
        logger.warn("config/review-cron-token 未配置，拒绝执行同步");
        return NextResponse.json({ ok: false, error: "CRON_TOKEN_NOT_CONFIGURED" }, { status: 503 });
    }
    const token = req.headers.get("x-cron-token");
    if (token !== expected) {
        return NextResponse.json({ ok: false, error: "FORBIDDEN" }, { status: 403 });
    }

    const startedAt = Date.now();
    try {
        const result = await syncAllUsers();
        // 复习排期对账：补「有错题没排期」、清「排期指向已删错题」（2026-11-17 物化）
        const users = await prisma.user.findMany({ select: { id: true } });
        const schedule = { created: 0, removed: 0 };
        for (const account of users) {
            const one = await reconcileUserSchedules(account.id);
            schedule.created += one.created;
            schedule.removed += one.removed;
        }
        const durationMs = Date.now() - startedAt;
        logger.info({ ...result, schedule, durationMs }, "每日知识点同步完成");
        return NextResponse.json({ ok: true, ...result, schedule, durationMs });
    } catch (error) {
        logger.error({ error }, "每日知识点同步失败");
        return NextResponse.json({ ok: false, error: "SYNC_FAILED" }, { status: 500 });
    }
}

export const POST = handle;
export const GET = handle;
