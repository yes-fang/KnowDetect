import { prisma } from "@/lib/prisma";
import { studentVisibleWhere } from "@/lib/bank/quality";
import { applyDifficultyPreference, difficultyToStars } from "@/lib/bank/difficulty";
import { createLogger } from "@/lib/logger";

const logger = createLogger("bank:similar");

/** 中文名 → BankQuestion.subjectKey */
const NAME_TO_KEY: Record<string, string> = {
    数学: "math", 语文: "chinese", 英语: "english", 科学: "science",
    物理: "physics", 化学: "chemistry", 生物: "biology",
    历史: "history", 地理: "geography", 政治: "politics",
};

export interface SimilarBankPick {
    bankQuestionId: string;
    questionText: string;
    answerText: string;
    analysis: string | null;
    questionType: string | null;
    groupStem: string | null;
    optionsJson: string | null;
    /** 统一成 ExamQuestion/复习快照能直接渲染的 figuresJson（[{imageUrl?,svg?,scale,align}]） */
    figuresJson: string | null;
    figureSvg: string | null;
}

export interface SimilarSource {
    subjectName?: string | null;
    knowledgePoints?: string[] | null;
    questionText?: string | null;
    gradeSemester?: string | null;
}

function compactText(text: string | null | undefined): string {
    return (text ?? "").replace(/\s+/g, "").slice(0, 120);
}

function headOf(text: string | null | undefined): string {
    return compactText(text).slice(0, 40);
}

/** 与 bank-similar 同口径：去掉与来源题高度相似的（同一道题） */
export function isTooSimilar(sourceText: string | null | undefined, candidateText: string | null | undefined): boolean {
    const a = compactText(sourceText);
    const b = compactText(candidateText);
    if (!a || !b) return false;
    return a === b || a.includes(b) || b.includes(a) || (a.slice(0, 40).length >= 12 && a.slice(0, 40) === b.slice(0, 40)) || headOf(sourceText) === headOf(candidateText);
}

interface PickOptions {
    /** 已被本场用掉的 bankQuestionId / 指纹，避免一场试卷出现重复题 */
    usedIds?: Set<string>;
    /** 优先同题型（原错题题型） */
    preferType?: string | null;
    /** 目标难度档 easy|medium|hard|harder → 题库星级（容差 ±1）；为空不按难度筛 */
    difficulty?: string | null;
    /** 每个知识点最多取几道时的随机顺序（默认按曝光轮转取第一道） */
    excludeTexts?: string[];
}

/**
 * 「举一反三 · 从题库来」公共取题函数。
 *
 * 逻辑与 /api/practice/bank-similar 一致（知识点 → KnowledgeTag 精确/唯一包含 → BankTagLink → BankQuestion），
 * 增量：① 只取 approved + PUBLISHED + 有答案；② 带上 optionsJson/groupStem/figuresJson（以前丢字段，有图题会没图）；
 * ③ 按 QuestionExposure 曝光轮转（出过最少、最久没出）；④ 找不到就是 null，由调用方决定是否 AI 兜底。
 */
export async function pickSimilarBankQuestion(
    userId: string,
    source: SimilarSource,
    options: PickOptions = {},
): Promise<SimilarBankPick | null> {
    const knowledgePoints = (source.knowledgePoints ?? []).map((k) => k.trim()).filter(Boolean);
    const subjectKey = source.subjectName ? NAME_TO_KEY[source.subjectName] ?? null : null;

    const tagIds: string[] = [];
    for (const kp of knowledgePoints) {
        const exact = await prisma.knowledgeTag.findMany({
            where: { name: kp, ...(subjectKey ? { subject: subjectKey } : {}) },
            select: { id: true },
        });
        if (exact.length > 0) {
            tagIds.push(...exact.map((t) => t.id));
            continue;
        }
        const fuzzy = await prisma.knowledgeTag.findMany({
            where: { ...(subjectKey ? { subject: subjectKey } : {}), name: { contains: kp } },
            select: { id: true },
            take: 3,
        });
        if (fuzzy.length === 1) tagIds.push(fuzzy[0].id);
    }
    const excludeIds = [...(options.usedIds ?? new Set<string>())];
    const targetStars = difficultyToStars(options.difficulty);
    const preference = { targetStars, preferType: options.preferType ?? null };
    const excludeTexts = (options.excludeTexts ?? []).map((t) => compactText(t));
    const baseWhere = { userId, status: "approved", answerText: { not: null }, ...studentVisibleWhere(), ...(subjectKey ? { subjectKey } : {}) } as const;
    const select = {
        id: true, questionText: true, answerText: true, analysis: true, questionType: true,
        difficulty: true,
        groupStem: true, optionsJson: true, figuresJson: true, figureSvg: true, figureImageUrl: true,
    } as const;
    const keep = <T extends { id: string; questionText: string }>(list: T[]): T[] => list.filter((row) =>
        !excludeIds.includes(row.id)
        && !isTooSimilar(source.questionText, row.questionText)
        && !excludeTexts.includes(compactText(row.questionText))
    );
    let rows: (Awaited<ReturnType<typeof prisma.bankQuestion.findMany<{ select: typeof select }>>>[number])[] = [];
    if (tagIds.length > 0) {
        const links = await prisma.bankTagLink.findMany({ where: { tagId: { in: [...new Set(tagIds)] } }, select: { questionId: true }, take: 400 });
        const qIds = [...new Set(links.map((l) => l.questionId))].filter((id) => !excludeIds.includes(id));
        if (qIds.length > 0) {
            rows = keep(await prisma.bankQuestion.findMany({ where: { id: { in: qIds }, ...baseWhere }, select, take: 200 }));
        }
    }
    // 知识点标签没命中（科学多数如此）或标签题全被过滤 → 退到同学科池，优先同年级
    if (rows.length === 0 && subjectKey) {
        const sameGrade = await prisma.bankQuestion.findMany({
            where: { ...baseWhere, ...(source.gradeSemester ? { gradeSemester: source.gradeSemester } : {}) },
            select, take: 300,
        });
        rows = keep(sameGrade);
        if (rows.length === 0) rows = keep(await prisma.bankQuestion.findMany({ where: baseWhere, select, take: 300 }));
    }
    if (rows.length === 0) return null;

    // 标签命中+同题型+难度档 > 标签命中+难度档 > 标签命中任意；不足逐级放宽（无同档降级不空手）
    rows = applyDifficultyPreference(rows, preference);

    // 曝光轮转：出过次数最少、最久没出优先
    const exposures = await prisma.questionExposure.findMany({
        where: { userId, sourceType: "BANK", sourceId: { in: rows.map((r) => r.id) } },
        select: { sourceId: true, seenAt: true },
    });
    const stat = new Map<string, { count: number; last: number }>();
    for (const e of exposures) {
        const cur = stat.get(e.sourceId) ?? { count: 0, last: 0 };
        cur.count += 1;
        cur.last = Math.max(cur.last, e.seenAt.getTime());
        stat.set(e.sourceId, cur);
    }
    rows.sort((a, b) => {
        const sa = stat.get(a.id) ?? { count: 0, last: 0 };
        const sb = stat.get(b.id) ?? { count: 0, last: 0 };
        return sa.count - sb.count || sa.last - sb.last || a.id.localeCompare(b.id);
    });

    const pick = rows[0];
    const figuresJson = pick.figuresJson
        ?? (pick.figureImageUrl ? JSON.stringify([{ imageUrl: pick.figureImageUrl, scale: 100, align: "center" }]) : null);
    return {
        bankQuestionId: pick.id,
        questionText: pick.questionText,
        answerText: pick.answerText ?? "",
        analysis: pick.analysis ?? null,
        questionType: pick.questionType ?? null,
        groupStem: pick.groupStem ?? null,
        optionsJson: pick.optionsJson ?? null,
        figuresJson,
        figureSvg: pick.figureSvg ?? null,
    };
}

/** 记录一次曝光（组卷用了题库题后调用，供下次轮转避重） */
export async function recordBankExposure(userId: string, bankQuestionId: string, sessionId: string): Promise<void> {
    try {
        await prisma.questionExposure.create({ data: { userId, sourceType: "BANK", sourceId: bankQuestionId, sessionId } });
    } catch (error) {
        logger.warn({ error, bankQuestionId }, "记录题库曝光失败（不影响出题）");
    }
}
