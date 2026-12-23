/**
 * 错因体系（nosie 落盘契约口径）：
 *   - 12 类行为错因（给学生/家长看的说法）
 *   - E1–E9（落库与分析用的编号）
 *   - 只有 6 类有对应 E 编号，其余「留空不硬塞」——这是原口径，不要为了凑齐而自造映射
 *
 * 定义来源：quanke-tiku/static_v2/bank.html（E_DESC / CLS / E_MAP），此处为唯一事实源，
 * 前端展示、AI 归因、回填脚本都引用这里，避免三处各写一份。
 */

export const ERROR_BEHAVIORS = [
    "概念不清",
    "审题偏差",
    "步骤断裂",
    "方法选择错误",
    "计算不稳",
    "表达不清",
    "记忆不牢",
    "迁移困难",
    "注意力或启动困难",
    "假装会了",
    "提示依赖",
    "前置知识断层",
] as const;

export type ErrorBehavior = typeof ERROR_BEHAVIORS[number];

/** E1–E9 的含义（编号口径） */
export const ERROR_CODES = {
    E1: "粗心失误",
    E2: "概念不清",
    E3: "方法不当",
    E4: "计算错误",
    E5: "审题失误",
    E6: "知识遗漏",
    E7: "时间不够",
    E8: "紧张失误",
    E9: "其他",
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

/** 12 类 → E 系映射；没有对应的一律留空（不要硬塞） */
export const BEHAVIOR_TO_CODE: Partial<Record<ErrorBehavior, ErrorCode>> = {
    概念不清: "E2",
    审题偏差: "E5",
    步骤断裂: "E3",
    方法选择错误: "E3",
    计算不稳: "E4",
    记忆不牢: "E6",
};

export function isErrorBehavior(value: unknown): value is ErrorBehavior {
    return typeof value === "string" && (ERROR_BEHAVIORS as readonly string[]).includes(value);
}

export function isErrorCode(value: unknown): value is ErrorCode {
    return typeof value === "string" && value in ERROR_CODES;
}

/** 行为 → 编号；无映射返回 null（不是猜一个最接近的） */
export function codeForBehavior(behavior: string | null | undefined): ErrorCode | null {
    if (!isErrorBehavior(behavior)) return null;
    return BEHAVIOR_TO_CODE[behavior] ?? null;
}

export interface AttributionLike {
    behavior?: string | null;
    ecode?: string | null;
    confidence?: number | null;
}

/**
 * 展示文案（三种状态要分得清）：
 *   概念不清 · E2      有依据的归因
 *   表达不清           有行为、但按契约没有 E 编号
 *   待补作答           有归因记录但缺学生错答原文，不硬塞行为
 *   未归因             还没跑过归因
 */
export function attributionLabel(attribution: AttributionLike | null | undefined): string {
    if (!attribution) return "未归因";
    const behavior = attribution.behavior?.trim() ?? "";
    const ecode = attribution.ecode?.trim() ?? "";
    if (behavior && ecode) return `${behavior} · ${ecode}`;
    if (behavior) return `${behavior}（无 E 编号）`;
    if (ecode && isErrorCode(ecode)) return `${ecode} ${ERROR_CODES[ecode]}`;
    if (ecode) return ecode;
    return "待补作答";
}

/** 徽章配色：E2/E6 概念类偏蓝、E3 方法类偏紫、E4 计算类偏橙、E5 审题类偏青、其余灰 */
export function attributionTone(ecode: string | null | undefined, hasBehavior = true): string {
    if (!hasBehavior) return "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400";
    switch ((ecode ?? "").trim()) {
        case "E2":
        case "E6":
            return "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300";
        case "E3":
            return "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300";
        case "E4":
            return "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300";
        case "E5":
            return "border-teal-500/40 bg-teal-500/10 text-teal-700 dark:text-teal-300";
        case "E1":
            return "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300";
        default:
            return "border-border bg-muted text-muted-foreground";
    }
}
