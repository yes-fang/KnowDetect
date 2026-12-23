/**
 * 列表排序号：**页序号 * 10000 + 页内序号**。
 *
 * 实测教训（2026-11-15）：原来用 `batch.totalCount` 当起始序号，
 * 多页并发批改时会读到同一个总数，导致不同页拿到相同 order，
 * 列表里第 2 页的题插到第 1 页中间——用户按 1-6 页上传，看到的是打乱的顺序。
 */
export const ORDER_PER_PAGE = 10000;

export function itemOrder(pageIndex: number, offsetInPage: number): number {
    return pageIndex * ORDER_PER_PAGE + offsetInPage;
}

/**
 * 每道小题一条（2026-12-18 起不再按 GROUP 合并）。
 * 历史：曾按 GROUP 把同一大题的小问合成一条（组内有任一错→整组判错），实测把「一、填空题 1~10」
 * 压成 1 条，导致一个空错了整题入库、答案变编号列表后对齐失败。现在只做「保留每条 + 回填共享材料」。
 */

import type { MarkdownSolution } from "./ai/homework-solve";

export interface SubJudgement {
    verdict: "correct" | "wrong" | "unknown";
    confidence: number;
}

export interface MergedItem {
    no: string;
    question: string;
    correctAnswer: string;
    analysis: string;
    studentAnswer: string;
    verdict: "correct" | "wrong" | "unknown";
    confidence: number;
    top: number | null;
    bottom: number | null;
    /** 组内小问个数（1 表示独立题） */
    subCount: number;
    /** 识别不全的原因（题干空数 > 答案值数），有值则整题判存疑 */
    incomplete?: string;
    /** 题型大类（objective | subjective | unknown），弱信号，只用于审计规则分流 */
    type?: string;
    /** 多空答案是否与顺序有关：ordered | unordered | unknown */
    answerMode?: string;
    /** 所属大题的共享题干要求（如「一 选出与画线单词同类的一项。」）；无则 undefined */
    groupStem?: string;
    /** 纵向区间是否由 OCR 锚点（题号行/题干/锚点窗口）定准；未锚定的不参与裁图采信 */
    bandAnchored?: boolean;
    /** 左右并排题的横向区间（相对纸面千分比）；缺省 = 整幅宽 */
    bandLeft?: number;
    bandRight?: number;
}

/**
 * 按 solution.group 分组并合并；group 为空或「无」视为独立题。
 * 合并后：题干 = 共享材料 + 各小问题干；学生作答/答案按小问换行拼接。
 */
export function mergeByGroup(
    entries: {
        solution: MarkdownSolution;
        judgement: SubJudgement;
        no: string;
        /** 该小问是否识别不全（题干空数 > 答案值数） */
        incomplete?: string;
    }[],
): MergedItem[] {
    // 2026-12-18 改：**不再按 GROUP 合并成一条**。
    // 原因（真实批次 cmxsxpryz…）：模型把「一、填空题 1~10」的 GROUP 都写成大标题，
    // 合并后 10 道小题压成 1 条 → 一个空填错就得整题入库，且答案/作答变成编号列表、对齐失败全判存疑。
    // 现在保持「一道小题一条」；同组共享的材料/大题要求仍拼到 groupStem 里给每题展示。
    const placeholder = (text: string) => /^(—+|-+|－+|无|同上|略|同上材料)$/.test(text.trim());
    const groupKey = (raw: string | undefined) => {
        const value = (raw ?? "").trim();
        return !value || value === "无" ? "" : value;
    };

    // 同组共享材料：只在第一条写内容、后续写「—」，这里回填给组内每题做展示
    const sharedMaterial = new Map<string, string>();
    for (const entry of entries) {
        const key = groupKey(entry.solution.group);
        if (!key || sharedMaterial.has(key)) continue;
        const material = (entry.solution.material ?? "").trim();
        if (material && !placeholder(material)) sharedMaterial.set(key, material);
    }

    return entries.map((entry) => {
        const key = groupKey(entry.solution.group);
        const ownMaterial = (entry.solution.material ?? "").trim();
        const material = ownMaterial && !placeholder(ownMaterial)
            ? ownMaterial
            : (sharedMaterial.get(key) ?? "");
        const rawStem = (entry.solution.groupStem ?? "").trim();
        const stem = rawStem && !placeholder(rawStem) ? rawStem : "";
        const groupStem = [stem, material].filter(Boolean).join("\n").trim();
        const type = entry.solution.type === "subjective"
            ? "subjective"
            : entry.solution.type === "objective" ? "objective" : "unknown";

        return {
            no: entry.no,
            question: (entry.solution.question ?? "").trim(),
            correctAnswer: entry.solution.answer ?? "",
            analysis: entry.solution.explanation ?? "",
            studentAnswer: entry.solution.studentAnswer ?? "",
            verdict: entry.judgement.verdict,
            confidence: entry.judgement.confidence,
            top: entry.solution.top,
            bottom: entry.solution.bottom,
            /** 一道小题一条，恒为 1（保留字段兼容旧数据/打印逻辑） */
            subCount: 1,
            incomplete: entry.incomplete,
            type,
            answerMode: entry.solution.answerMode && entry.solution.answerMode !== "unknown"
                ? entry.solution.answerMode
                : "unknown",
            groupStem: groupStem || undefined,
        };
    });
}
