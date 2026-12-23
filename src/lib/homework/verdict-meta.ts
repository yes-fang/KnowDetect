import { CheckCircle2, HelpCircle, XCircle } from "lucide-react";

/**
 * 判定 → 文案/颜色/圆点，列表、详情、一键判定共用同一套。
 * 页面里的 toast（「已标记为「对」」）也取这里的 label，保证文案一致。
 */
export const VERDICT_META: Record<string, { label: string; icon: typeof CheckCircle2; className: string; dot: string }> = {
    correct: { label: "对", icon: CheckCircle2, className: "text-emerald-600 dark:text-emerald-400", dot: "text-emerald-500" },
    wrong: { label: "错", icon: XCircle, className: "text-destructive", dot: "text-destructive" },
    unknown: { label: "存疑", icon: HelpCircle, className: "text-amber-600 dark:text-amber-400", dot: "text-amber-500" },
};