/**
 * 作业批改「主模型超时 → 备用型号兜底」。
 *
 * 现状：单页 solve 直接 Promise.race 超时后 resolve 空数组，页面表现为「0 题」静默降级。
 * 这里把「超时」「报错」「模型返回空」三种没结果的情况统一识别出来，交给备用型号再跑一次；
 * 两次都没拿到结果时明确 failed，由调用方报错（而不是显示 0 题）。
 *
 * 只做「同一次调用换型号重试」，不做多轮重试/退避——2 核机器上一次请求的预算就 240s。
 */

import type { MarkdownSolution } from "@/lib/ai/homework-solve";

export type SolveAttempt = (signal?: AbortSignal) => Promise<MarkdownSolution[]>;

export type SolveAttemptOutcome = "ok" | "empty" | "timeout" | "error";

export interface SolveAttemptEvent {
    stage: "primary" | "fallback";
    outcome: SolveAttemptOutcome;
    ms: number;
    items: number;
    error?: string;
}

export interface SolveWithFallbackOptions {
    primary: SolveAttempt;
    /** 备用型号调用；为空＝不兜底（行为与旧版一致） */
    fallback?: SolveAttempt | null;
    primaryTimeoutMs: number;
    fallbackTimeoutMs: number;
    onEvent?: (event: SolveAttemptEvent) => void;
}

export interface SolveWithFallbackResult {
    solutions: MarkdownSolution[];
    /** 本次结果来自备用型号 */
    usedFallback: boolean;
    /** 主备两次都超时/报错且没有任何可用结果 → 调用方应报错 */
    failed: boolean;
}

interface AttemptResult {
    outcome: SolveAttemptOutcome;
    items: MarkdownSolution[];
    ms: number;
    error?: string;
}

async function runAttempt(call: SolveAttempt, timeoutMs: number): Promise<AttemptResult> {
    const startedAt = Date.now();
    let timer: NodeJS.Timeout | undefined;
    const controller = new AbortController();
    const promise = (async () => call(controller.signal))();
    // 超时后原请求仍在后台跑，其失败不能再冒成未处理的 rejection
    promise.catch(() => {});

    try {
        const raced = await Promise.race<{ kind: "value"; value: MarkdownSolution[] } | { kind: "timeout" }>([
            promise.then((value) => ({ kind: "value" as const, value })),
            new Promise<{ kind: "timeout" }>((resolve) => {
                timer = setTimeout(() => resolve({ kind: "timeout" }), timeoutMs);
            }),
        ]);
        const ms = Date.now() - startedAt;
        if (raced.kind === "timeout") {
            // 真正取消上游请求（fetch/SDK signal），避免主备两路并发占网关/CPU（代码审查 F4）
            controller.abort();
            return { outcome: "timeout", items: [], ms };
        }
        const items = Array.isArray(raced.value) ? raced.value : [];
        return { outcome: items.length > 0 ? "ok" : "empty", items, ms };
    } catch (error) {
        return {
            outcome: "error",
            items: [],
            ms: Date.now() - startedAt,
            error: error instanceof Error ? error.message : String(error),
        };
    } finally {
        if (timer) clearTimeout(timer);
    }
}

export async function solveWithFallback(options: SolveWithFallbackOptions): Promise<SolveWithFallbackResult> {
    const { primary, fallback, primaryTimeoutMs, fallbackTimeoutMs, onEvent } = options;

    const first = await runAttempt(primary, primaryTimeoutMs);
    onEvent?.({ stage: "primary", outcome: first.outcome, ms: first.ms, items: first.items.length, ...(first.error ? { error: first.error } : {}) });

    if (first.outcome === "ok") {
        return { solutions: first.items, usedFallback: false, failed: false };
    }
    if (!fallback) {
        // 没配备用型号：empty 仍按空页处理；但 timeout/error 是技术失败，必须显式报 failed，
        // 不能再像旧版那样返回空数组伪装成「正常 0 题」（代码审查 F4）。
        const broken = first.outcome === "timeout" || first.outcome === "error";
        return { solutions: first.items, usedFallback: false, failed: broken };
    }

    const second = await runAttempt(fallback, fallbackTimeoutMs);
    onEvent?.({ stage: "fallback", outcome: second.outcome, ms: second.ms, items: second.items.length, ...(second.error ? { error: second.error } : {}) });

    if (second.outcome === "ok") {
        return { solutions: second.items, usedFallback: true, failed: false };
    }

    const primaryBroken = first.outcome === "timeout" || first.outcome === "error";
    const fallbackBroken = second.outcome === "timeout" || second.outcome === "error";
    // 两次都是模型没回应（超时/报错）才算真失败；模型正常回了个空页（empty）不算
    if (primaryBroken && fallbackBroken) {
        return { solutions: [], usedFallback: true, failed: true };
    }
    // 主模型正常返回空，备用也没给结果：按空页处理；备用有结果已在上面的 ok 分支返回
    return { solutions: [], usedFallback: true, failed: false };
}
