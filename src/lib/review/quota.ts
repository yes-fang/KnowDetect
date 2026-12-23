/**
 * 「每天推几个知识点」的设置，屏幕页和打印页必须共用同一个值。
 *
 * 踩过的坑（2026-11-16）：打印页把 quota 写死 5，屏幕页读用户设置的 3/5/8。
 * 而服务端轮换偏移量 shift = (dayIndex × quota) % pending.length 依赖 quota，
 * 两套 quota 会算出**不同的知识点集合** —— 用户设了每天 3 个，
 * 点「打印今天的复习单」却打出另外 5 个，含 2 个当天没推过的。
 */

export const REVIEW_QUOTA_OPTIONS = [3, 5, 8] as const;

export const REVIEW_QUOTA_KEY = "review-knowledge-quota";

export const DEFAULT_REVIEW_QUOTA = 5;

/** 服务端接受的配额范围（api/review/knowledge/print/route.ts 会 clamp） */
export const MIN_REVIEW_QUOTA = 1;
export const MAX_REVIEW_QUOTA = 10;

/** 把任意值收敛到允许的配额 */
export function normalizeReviewQuota(value: unknown): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return DEFAULT_REVIEW_QUOTA;
    const rounded = Math.round(parsed);
    if (!REVIEW_QUOTA_OPTIONS.includes(rounded as (typeof REVIEW_QUOTA_OPTIONS)[number])) {
        // 不在预设档位里：夹到服务端可接受范围，保留用户自定义值
        return Math.min(MAX_REVIEW_QUOTA, Math.max(MIN_REVIEW_QUOTA, rounded));
    }
    return rounded;
}

/** 读用户上次选择的配额；localStorage 不可用（SSR/隐私模式）时回退默认值 */
export function readReviewQuota(): number {
    try {
        const raw = localStorage.getItem(REVIEW_QUOTA_KEY);
        if (raw === null) return DEFAULT_REVIEW_QUOTA;
        return normalizeReviewQuota(raw);
    } catch {
        return DEFAULT_REVIEW_QUOTA;
    }
}

/** 记住用户的选择 */
export function writeReviewQuota(quota: number): void {
    try {
        localStorage.setItem(REVIEW_QUOTA_KEY, String(normalizeReviewQuota(quota)));
    } catch {
        // localStorage 不可用，忽略
    }
}