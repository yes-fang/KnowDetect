/**
 * 裁图重解复核（2026-12-18，多模型讨论后定）：
 *
 * 整页一次解时，模型对「带图 / 几何 / 数图形 / 多步应用题」容易看错或算错
 * （实测同一页：填空10 答 75° 实为 55°；选择4 答 B 实为 C；解决问题3 答 204 米 实为 78 米）。
 * 把这一道题按纵向区间裁出来（整页宽、带余量，保证配图完整）单独重解，答案就对了。
 *
 * 规则：
 *   1. 触发：判错/存疑 ∪ 题干带图 ∪ 应用题（解决问题）——不给「判对」留盲区
 *   2. 裁图重解后先做「题干一致性」校验：重解抄出来的题干和原题干对不上（裁歪/裁漏）→ 不采信
 *   3. 校验通过：重解答案与首轮一致 → 不变；不一致 → 采信重解答案并重判对错
 *   4. 不通过 / 重解失败 → 不动原结果（原样保留），只记日志
 */

export interface CropVerifyCandidate {
    question: string;
    groupStem?: string;
    verdict: "correct" | "wrong" | "unknown";
    correctAnswer: string;
    studentAnswer: string;
    answerMode?: string;
    top: number | null;
    bottom: number | null;
    /** 解析（采信重解时可被替换/追加复核说明） */
    analysis?: string;
    confidence?: number;
    /** 区间是否由 OCR 锚点（题号行/题干）定准；false = 没锚定，不做裁图采信 */
    bandAnchored?: boolean;
}

export interface CropVerifyOutcome {
    /** 裁图重解得到的那道题（题干 + 答案）；失败返回 null */
    reSolved: { question?: string; answer: string; explanation?: string } | null;
    /** 重判结果（用重解答案 vs 学生作答） */
    verdict: "correct" | "wrong" | "unknown";
    confidence: number;
    /** 两遍重解答案不一致（本页内二次确认失败）→ 不允许采信，改存疑 */
    conflict?: boolean;
    /** 冲突时两遍答案的简短描述，用于写进解析 */
    conflictDetail?: string;
}

export interface CropVerifyDeps<T extends CropVerifyCandidate> {
    /** 裁图并重解一道题（并发由实现控制）；失败/超时返回 null */
    resolve: (item: T, index: number) => Promise<CropVerifyOutcome | null>;
    /** 两次答案是否一致（走 compareAnswers） */
    sameAnswer: (a: string, b: string, question: string, mode?: string) => boolean;
    concurrency?: number;
    maxItems?: number;
    isExpired?: (elapsedMs: number) => boolean;
    onEvent?: (event: { index: number; action: "adopted" | "agreed" | "rejected" | "failed"; detail?: string }) => void;
    t0?: number;
}

export interface CropVerifySummary {
    selected: number;
    processed: number;
    adopted: number;
    agreed: number;
    rejected: number;
    failed: number;
}

const FIGURE_HINT = /(如图|右图|左图|上图|下图|图中|看图|图形|图示|图里|数一数.*图)/;
const WORD_PROBLEM_HINT = /(解决问题|应用题)/;

/** 该题要不要做裁图重解：判错/存疑、带图、应用题都要（不给「判对」留盲区） */
export function needsCropVerify(item: Pick<CropVerifyCandidate, "question" | "groupStem" | "verdict">): boolean {
    if (item.verdict !== "correct") return true;
    const text = `${item.groupStem ?? ""}\n${item.question ?? ""}`;
    if (FIGURE_HINT.test(text)) return true;
    if (WORD_PROBLEM_HINT.test(text)) return true;
    return false;
}

/** 题干归一化（去空白/标点/大小写） */
function normalize(text: string): string {
    return (text ?? "").replace(/[\s　，。；：、（）()【】\[\]“”"'`·.,:;!?？!]/g, "").toLowerCase();
}

/** 最长公共子串长度 */
function lcs(a: string, b: string): number {
    let best = 0;
    let prev = new Array<number>(b.length + 1).fill(0);
    for (let i = 1; i <= a.length; i += 1) {
        const cur = new Array<number>(b.length + 1).fill(0);
        for (let j = 1; j <= b.length; j += 1) {
            if (a[i - 1] === b[j - 1]) {
                cur[j] = prev[j - 1] + 1;
                if (cur[j] > best) best = cur[j];
            }
        }
        prev = cur;
    }
    return best;
}

/**
 * 裁图里重解出来的题干，和原来的题干是不是同一道题。
 * 阈值放宽（重叠 ≥ 0.45 或公共子串 ≥ 12 字）：重解会把题干抄得略有出入，只要不是裁歪到别的题就行。
 */
export function cropQuestionMatches(original: string, reSolved: string): boolean {
    const a = normalize(original);
    const b = normalize(reSolved);
    if (!a || !b) return false;
    if (a === b) return true;
    // 关键数字校验：两边都有 ≥2 位数字时，交集要过半（防「字数相近的别题」蒙过 LCS）
    const bigNums = (t: string) => new Set((t.match(/\d{2,}/g) ?? []));
    const na = bigNums(a);
    const nb = bigNums(b);
    if (na.size > 0 && nb.size > 0) {
        let hit = 0;
        for (const n of na) if (nb.has(n)) hit += 1;
        if (hit / Math.min(na.size, nb.size) < 0.5) return false;
    }
    const common = lcs(a, b);
    if (common >= 12) return true;
    return common / Math.min(a.length, b.length) >= 0.45;
}

function pickIndices<T extends CropVerifyCandidate>(items: T[], limit: number): number[] {
    const scored = items.map((item, index) => {
        let score = 0;
        if (item.top === null || item.bottom === null) score -= 100; // 没坐标裁不了
        if (item.verdict === "wrong") score += 40;
        else if (item.verdict === "unknown") score += 30;
        const text = `${item.groupStem ?? ""}\n${item.question ?? ""}`;
        // 判对的「带图 / 应用题」也要能排进队（防漏判：填空10 那种 AI 和学生对上、其实都错的题）
        if (FIGURE_HINT.test(text)) score += 12;
        if (WORD_PROBLEM_HINT.test(text)) score += 10;
        return { index, score };
    });
    return scored.filter((s) => s.score > 0).sort((x, y) => y.score - x.score).slice(0, limit).map((s) => s.index);
}

export async function verifyItemsByCrop<T extends CropVerifyCandidate>(
    items: T[],
    deps: CropVerifyDeps<T>,
): Promise<CropVerifySummary> {
    const summary: CropVerifySummary = { selected: 0, processed: 0, adopted: 0, agreed: 0, rejected: 0, failed: 0 };
    const concurrency = Math.max(1, deps.concurrency ?? 3);
    const t0 = deps.t0 ?? Date.now();

    const eligible = items
        .map((item, index) => ({ item, index }))
        .filter(({ item }) => needsCropVerify(item) && item.top !== null && item.bottom !== null && item.bandAnchored !== false);
    const picked = new Set(pickIndices(items, deps.maxItems ?? 14));
    const queue = eligible.filter(({ index }) => picked.has(index));
    summary.selected = queue.length;
    if (queue.length === 0) return summary;

    let cursor = 0;
    const worker = async () => {
        while (cursor < queue.length) {
            const { item, index } = queue[cursor];
            cursor += 1;
            if (deps.isExpired?.(Date.now() - t0)) continue;

            let outcome: CropVerifyOutcome | null = null;
            try {
                outcome = await deps.resolve(item, index);
            } catch {
                outcome = null;
            }
            summary.processed += 1;

            if (!outcome || !outcome.reSolved || !outcome.reSolved.answer?.trim()) {
                summary.failed += 1;
                deps.onEvent?.({ index, action: "failed" });
                continue;
            }
            const reSolved = outcome.reSolved;
            if (outcome.conflict) {
                item.verdict = "unknown";
                item.confidence = Math.min(item.confidence ?? 1, 0.3);
                const note = `【裁图复核】两次重解答案不一致（${outcome.conflictDetail ?? "答案不同"}）→ 存疑，请人工确认`;
                item.analysis = `${note}\n${item.analysis ?? ""}`.trim();
                summary.rejected += 1;
                deps.onEvent?.({ index, action: "rejected", detail: note });
                continue;
            }
            if (!cropQuestionMatches(item.question, reSolved.question ?? "")) {
                // 裁歪了/裁漏了：不采信，原结果不动
                summary.rejected += 1;
                deps.onEvent?.({ index, action: "rejected", detail: (reSolved.question ?? "").slice(0, 60) });
                continue;
            }
            if (deps.sameAnswer(item.correctAnswer, reSolved.answer, item.question, item.answerMode)) {
                summary.agreed += 1;
                deps.onEvent?.({ index, action: "agreed" });
                continue;
            }
            // 首轮判「对」的题：重解不同 → 不直接改判（防复核把对的改错），降「存疑」交人工
            if (item.verdict === "correct" && outcome.verdict !== "correct") {
                item.verdict = "unknown";
                item.confidence = Math.min(item.confidence ?? 1, 0.5);
                const note = `【裁图复核】首轮判对，重解答案「${reSolved.answer.trim().slice(0, 40)}」与首轮「${item.correctAnswer.slice(0, 40)}」不同 → 改判存疑，请人工确认`;
                item.analysis = `${note}\n${item.analysis ?? ""}`.trim();
                summary.rejected += 1;
                deps.onEvent?.({ index, action: "rejected", detail: note });
                continue;
            }

            // 首轮「存疑」但重解置信度低 → 保持存疑（防单次幻觉升级成确定结论）
            if (item.verdict === "unknown" && (outcome.confidence ?? 0) < 0.6) {
                const note = `【裁图复核】重解置信度低（${(outcome.confidence ?? 0).toFixed(2)}），保持存疑`;
                item.analysis = `${note}\n${item.analysis ?? ""}`.trim();
                summary.rejected += 1;
                deps.onEvent?.({ index, action: "rejected", detail: note });
                continue;
            }

            // 采信重解结果：换答案、重判对错、换解析
            const oldAnswer = item.correctAnswer;
            const oldVerdict = item.verdict;
            item.correctAnswer = reSolved.answer.trim();
            item.verdict = outcome.verdict;
            if (reSolved.explanation && reSolved.explanation.trim()) item.analysis = reSolved.explanation.trim();
            const note = `【裁图复核】原答案「${oldAnswer.slice(0, 40)}」（判${oldVerdict === "wrong" ? "错" : oldVerdict === "correct" ? "对" : "存疑"}）→ 重解「${item.correctAnswer.slice(0, 40)}」`;
            item.analysis = `${note}\n${item.analysis ?? ""}`.trim();
            summary.adopted += 1;
            deps.onEvent?.({ index, action: "adopted", detail: note });
        }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, () => worker()));
    return summary;
}
