import { describe, it, expect, vi } from "vitest";
import { solveWithFallback, type SolveAttemptEvent, type SolveAttempt } from "@/lib/homework/solve-fallback";
import type { MarkdownSolution } from "@/lib/ai/homework-solve";

const sol = (no: string): MarkdownSolution => ({
    no,
    question: `第${no}题题干`,
    answer: "答案",
    explanation: "解析",
    studentAnswer: "",
    top: null,
    bottom: null,
});

const never = () => new Promise<MarkdownSolution[]>(() => {});

describe("solveWithFallback（作业批改备用型号兜底）", () => {
    it("主模型正常返回时不调用备用型号", async () => {
        const fallback = vi.fn(async () => [sol("2")]);
        const events: SolveAttemptEvent[] = [];
        const r = await solveWithFallback({
            primary: async () => [sol("1")],
            fallback,
            primaryTimeoutMs: 50,
            fallbackTimeoutMs: 50,
            onEvent: (e) => events.push(e),
        });
        expect(r.usedFallback).toBe(false);
        expect(r.failed).toBe(false);
        expect(r.solutions.map((s) => s.no)).toEqual(["1"]);
        expect(fallback).not.toHaveBeenCalled();
        expect(events).toEqual([{ stage: "primary", outcome: "ok", ms: expect.any(Number), items: 1 }]);
    });

    it("主模型超时 → 换备用型号重跑并采用其结果", async () => {
        const fallback = vi.fn(async () => [sol("fb")]);
        const events: SolveAttemptEvent[] = [];
        const r = await solveWithFallback({
            primary: never,
            fallback,
            primaryTimeoutMs: 20,
            fallbackTimeoutMs: 50,
            onEvent: (e) => events.push(e),
        });
        expect(fallback).toHaveBeenCalledTimes(1);
        expect(r.usedFallback).toBe(true);
        expect(r.failed).toBe(false);
        expect(r.solutions.map((s) => s.no)).toEqual(["fb"]);
        expect(events.map((e) => `${e.stage}:${e.outcome}`)).toEqual(["primary:timeout", "fallback:ok"]);
    });

    it("主模型报错 → 换备用型号", async () => {
        const r = await solveWithFallback({
            primary: async () => {
                throw new Error("gateway 502");
            },
            fallback: async () => [sol("fb")],
            primaryTimeoutMs: 50,
            fallbackTimeoutMs: 50,
        });
        expect(r.usedFallback).toBe(true);
        expect(r.failed).toBe(false);
        expect(r.solutions).toHaveLength(1);
    });

    it("主模型返回 0 题（旧版静默降级的形态）→ 也换备用型号", async () => {
        const r = await solveWithFallback({
            primary: async () => [],
            fallback: async () => [sol("a"), sol("b")],
            primaryTimeoutMs: 50,
            fallbackTimeoutMs: 50,
        });
        expect(r.usedFallback).toBe(true);
        expect(r.solutions.map((s) => s.no)).toEqual(["a", "b"]);
    });

    it("主备都超时 → failed=true（调用方应报错而不是显示 0 题）", async () => {
        const events: SolveAttemptEvent[] = [];
        const r = await solveWithFallback({
            primary: never,
            fallback: never,
            primaryTimeoutMs: 20,
            fallbackTimeoutMs: 20,
            onEvent: (e) => events.push(e),
        });
        expect(r.failed).toBe(true);
        expect(r.solutions).toEqual([]);
        expect(events.map((e) => `${e.stage}:${e.outcome}`)).toEqual(["primary:timeout", "fallback:timeout"]);
    });

    it("主模型超时、备用正常返回空页（empty）→ 不算失败，不报错", async () => {
        const r = await solveWithFallback({
            primary: never,
            fallback: async () => [],
            primaryTimeoutMs: 20,
            fallbackTimeoutMs: 50,
        });
        expect(r.failed).toBe(false);
        expect(r.usedFallback).toBe(true);
        expect(r.solutions).toEqual([]);
    });

    it("未配备用型号：超时/报错显式 failed=true，empty 仍算空页不报错", async () => {
        const timeout = await solveWithFallback({
            primary: never,
            fallback: null,
            primaryTimeoutMs: 20,
            fallbackTimeoutMs: 20,
        });
        expect(timeout.failed).toBe(true);
        expect(timeout.usedFallback).toBe(false);
        expect(timeout.solutions).toEqual([]);

        const error = await solveWithFallback({
            primary: async () => {
                throw new Error("gateway 502");
            },
            fallback: null,
            primaryTimeoutMs: 50,
            fallbackTimeoutMs: 50,
        });
        expect(error.failed).toBe(true);
        expect(error.solutions).toEqual([]);

        const empty = await solveWithFallback({
            primary: async () => [],
            fallback: null,
            primaryTimeoutMs: 50,
            fallbackTimeoutMs: 50,
        });
        expect(empty.failed).toBe(false);
        expect(empty.solutions).toEqual([]);
    });

    it("超时会 abort 传给主模型的 signal（F4：真正取消上游请求）", async () => {
        let seen: AbortSignal | undefined;
        const r = await solveWithFallback({
            primary: (signal) => {
                seen = signal;
                return new Promise<MarkdownSolution[]>(() => {});
            },
            fallback: null,
            primaryTimeoutMs: 20,
            fallbackTimeoutMs: 20,
        });
        expect(seen).toBeDefined();
        expect(seen?.aborted).toBe(true);
        expect(r.failed).toBe(true);
    });

    it("超时后原请求迟到的 rejection 不会冒成未处理异常", async () => {
        let rejectLate: (e: Error) => void = () => {};
        const late: SolveAttempt = () =>
            new Promise<MarkdownSolution[]>((_res, rej) => {
                rejectLate = rej;
            });
        const r = await solveWithFallback({
            primary: late,
            fallback: never,
            primaryTimeoutMs: 10,
            fallbackTimeoutMs: 10,
        });
        expect(r.failed).toBe(true);
        rejectLate(new Error("late failure"));
        await new Promise((resolve) => setTimeout(resolve, 10));
        expect(true).toBe(true);
    });
});
