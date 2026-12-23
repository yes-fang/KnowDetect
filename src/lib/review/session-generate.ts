/**
 * 复习改版（2026-12-19）：手动「生成复习题」——按知识点 + 轮转 + 举一反三 + 全量知识点专项。
 *
 * 规则（多模型讨论 + 竞品调研后定）：
 *  - 取消每天自动轮换；点一次生成一场 ReviewSession（默认 10 题）
 *  - 混合模式配比：错题+变式 4（2 个知识点 × 1 原题 + 1 变式）+ 全量知识点扫 4 + 知识点卡 2
 *  - 同一知识点内优先「出过次数最少、最久没出过」的题（QuestionExposure 流水）
 *  - 全量知识点：KnowledgeTag 里带题库题的都进专项池；覆盖进度记 KnowledgeCoverage
 */

import { prisma } from "@/lib/prisma";
import { cleanStemText, extractStemNumber } from "@/lib/question/stem-text";
import { sizeBlanksByAnswer } from "@/lib/question/answer-blanks";
import { resolveFigures } from "@/lib/question/figures";
import { nextMasteryState } from "@/lib/review/stage";
import type { MasteryTrack, RoundKind } from "@/lib/review/stage";
import { applyDifficultyPreference, DEFAULT_DIFFICULTY_STARS } from "@/lib/bank/difficulty";
import type { DifficultyPreference } from "@/lib/bank/difficulty";

export interface GenerateOptions {
    userId: string;
    mode?: "mixed" | "drill" | "final";
    size?: number;
    /** drill 模式：指定知识点名 */
    knowledgePoint?: string;
}

interface ExposureStat {
    count: number;
    lastSeen: number;
}

interface Snapshot {
    questionText: string;
    sizedQuestionText: string;
    answerText: string;
    questionType: string | null;
    subjectKey: string | null;
    figures: { kind: "image" | "svg"; value: string; scale?: number; align?: string; layout?: string }[];
    /** 知识点卡文案（kind=card 时有） */
    cardText?: string;
}

const SUBJECT_NAME: Record<string, string> = {
    math: "数学",
    chinese: "语文",
    english: "英语",
    science: "科学",
};

function makeSnapshot(
    questionText: string,
    answerText: string,
    questionType: string | null,
    subjectKey: string | null,
    figureFields: { figuresJson?: string | null; figureImageUrl?: string | null; figureSvg?: string | null; figureScale?: number | null; figureAlign?: string | null },
    cardText?: string,
): Snapshot {
    const rest = extractStemNumber(questionText ?? "").rest.replace(/^\s*[*＊]\s*\d{1,2}\s*[.．、]\s*/, "");
    const sized = sizeBlanksByAnswer(cleanStemText(rest), answerText ?? "").replace(/\[([^\]\n]+)\]\(#center\)/g, "$1");
    const figures = resolveFigures({
        figuresJson: figureFields.figuresJson ?? null,
        figureImageUrl: figureFields.figureImageUrl ?? null,
        figureSvg: figureFields.figureSvg ?? null,
        figureScale: figureFields.figureScale ?? 100,
        figureAlign: figureFields.figureAlign ?? "center",
    })
        .map((f) => ({
            kind: f.imageUrl ? ("image" as const) : ("svg" as const),
            value: f.imageUrl ?? f.svg ?? "",
            scale: Math.max(10, Math.round((f.scale ?? 100) * 0.7)),
            align: f.align,
            layout: f.layout,
        }))
        .filter((f) => f.value);
    return {
        questionText: questionText ?? "",
        sizedQuestionText: sized,
        answerText: answerText ?? "",
        questionType: questionType ?? null,
        subjectKey,
        figures,
        ...(cardText ? { cardText } : {}),
    };
}

/** 读取该用户所有题目的曝光统计：key = sourceType:sourceId */
async function loadExposures(userId: string): Promise<Map<string, ExposureStat>> {
    const rows = await prisma.questionExposure.findMany({ where: { userId }, select: { sourceType: true, sourceId: true, seenAt: true } });
    const map = new Map<string, ExposureStat>();
    for (const row of rows) {
        const key = `${row.sourceType}:${row.sourceId}`;
        const stat = map.get(key) ?? { count: 0, lastSeen: 0 };
        stat.count += 1;
        stat.lastSeen = Math.max(stat.lastSeen, row.seenAt.getTime());
        map.set(key, stat);
    }
    return map;
}

function exposureSortKey(stat: ExposureStat | undefined): [number, number] {
    return stat ? [stat.count, stat.lastSeen] : [0, 0];
}

/** 知识点优先级：逾期 > 未掌握 > 错题多 */
function kpPriority(row: { nextDue: Date | null; mastered: boolean; errorCount: number; level: string | null }): number {
    const overdueDays = row.nextDue ? Math.max(0, (Date.now() - row.nextDue.getTime()) / 86400000) : 0;
    const overdue = Math.min(2, overdueDays / 7);
    const notMastered = row.mastered ? 0 : 1;
    const red = row.level === "red" ? 1 : 0;
    return 40 * overdue + 20 * notMastered + 15 * red + 5 * Math.min(1, row.errorCount / 3);
}

interface TagWithCount {
    id: string;
    name: string;
    subject: string | null;
    bankCount: number;
}

async function loadTagsWithBankCount(): Promise<TagWithCount[]> {
    const rows = await prisma.$queryRaw<{ id: string; name: string; subject: string | null; cnt: bigint | number }[]>`
        SELECT kt.id as id, kt.name as name, kt.subject as subject, COUNT(DISTINCT bl.questionId) as cnt
        FROM KnowledgeTag kt
        JOIN BankTagLink bl ON bl.tagId = kt.id
        GROUP BY kt.id
        HAVING cnt > 0
    `;
    return rows.map((r) => ({ id: r.id, name: r.name, subject: r.subject ?? null, bankCount: Number(r.cnt) }));
}

async function pickBankQuestion(
    tagId: string,
    exposures: Map<string, ExposureStat>,
    used: Set<string>,
    pref: DifficultyPreference = {},
): Promise<{ id: string; snapshot: Snapshot } | null> {
    const links = await prisma.bankTagLink.findMany({ where: { tagId }, select: { questionId: true }, take: 400 });
    if (links.length === 0) return null;
    const ids = links.map((l) => l.questionId).filter((id) => !used.has(id));
    if (ids.length === 0) return null;
    const questions = await prisma.bankQuestion.findMany({
        where: { id: { in: ids }, qualityStatus: "PUBLISHED", answerText: { not: null } },
        select: {
            id: true,
            questionText: true,
            answerText: true,
            questionType: true,
            difficulty: true,
            subjectKey: true,
            figuresJson: true,
            figureImageUrl: true,
            figureSvg: true,
        },
    });
    if (questions.length === 0) return null;
    // 难度偏好（变式按原题星级 ±1、加练不高于原题星级）无同档时逐级降级，保留曝光轮转与 used 去重
    const candidates = applyDifficultyPreference(questions, pref);
    const scored = candidates
        .map((q) => ({ q, key: exposureSortKey(exposures.get(`BANK:${q.id}`)) }))
        .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1]);
    const chosen = scored[0].q;
    used.add(chosen.id);
    return {
        id: chosen.id,
        snapshot: makeSnapshot(chosen.questionText, chosen.answerText ?? "", chosen.questionType, chosen.subjectKey, { figuresJson: chosen.figuresJson, figureImageUrl: chosen.figureImageUrl, figureSvg: chosen.figureSvg }),
    };
}

/** 找该知识点下「出过次数最少」的错题 */
async function pickErrorItem(userId: string, kpName: string, exposures: Map<string, ExposureStat>, used: Set<string>) {
    const items = await prisma.errorItem.findMany({
        where: { userId, OR: [{ tags: { some: { name: kpName } } }, { knowledgePoints: { contains: kpName } }] },
        select: {
            id: true,
            questionText: true,
            answerText: true,
            questionType: true,
            difficultyStars: true,
            figuresJson: true,
            figureImageUrl: true,
            figureSvg: true,
            figureScale: true,
            figureAlign: true,
            subject: { select: { name: true } },
        },
        take: 50,
    });
    const list = items.filter((it) => it.questionText && !used.has(it.id));
    if (list.length === 0) return null;
    const scored = list
        .map((it) => ({ it, key: exposureSortKey(exposures.get(`ERROR:${it.id}`)) }))
        .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1]);
    const chosen = scored[0].it;
    used.add(chosen.id);
    return {
        id: chosen.id,
        difficultyStars: chosen.difficultyStars,
        questionType: chosen.questionType,
        snapshot: makeSnapshot(
            chosen.questionText ?? "",
            chosen.answerText ?? "",
            chosen.questionType,
            null,
            chosen,
        ),
    };
}

/** 该知识点原错题的难度星级与题型（变式按星级出同档题、加练按上限取题） */
async function loadSourceMeta(
    userId: string,
    kpName: string,
): Promise<{ difficultyStars: number | null; questionType: string | null }> {
    const item = await prisma.errorItem.findFirst({
        where: { userId, OR: [{ tags: { some: { name: kpName } } }, { knowledgePoints: { contains: kpName } }] },
        select: { difficultyStars: true, questionType: true },
        orderBy: { createdAt: "desc" },
    });
    return { difficultyStars: item?.difficultyStars ?? null, questionType: item?.questionType ?? null };
}

export interface GeneratedSession {
    sessionId: string;
    itemCount: number;
}

export async function generateReviewSession(opts: GenerateOptions): Promise<GeneratedSession> {
    const { userId, mode = "mixed" } = opts;
    const size = Math.max(1, Math.min(30, opts.size ?? 10));

    const exposures = await loadExposures(userId);
    const used = new Set<string>();
    const items: {
        kind: string;
        sourceType: string | null;
        sourceId: string | null;
        knowledgePoint: string;
        subjectKey: string | null;
        snapshot: Snapshot;
    }[] = [];

    const tags = await loadTagsWithBankCount();
    const tagByName = new Map(tags.map((t) => [t.name, t]));

    const mastery = await prisma.knowledgeMastery.findMany({ where: { userId } });
    const covered = new Set((await prisma.knowledgeCoverage.findMany({ where: { userId }, select: { knowledgeTagId: true } })).map((r) => r.knowledgeTagId));

    if (mode === "drill" && opts.knowledgePoint) {
        // 专项：指定知识点，全部从题库按轮转出题
        const tag = tagByName.get(opts.knowledgePoint) ?? (await prisma.knowledgeTag.findFirst({ where: { name: opts.knowledgePoint } }));
        const tagId = tag ? tag.id : null;
        if (tagId) {
            for (let i = 0; i < size; i += 1) {
                const picked = await pickBankQuestion(tagId, exposures, used);
                if (!picked) break;
                items.push({
                    kind: "bank",
                    sourceType: "BANK",
                    sourceId: picked.id,
                    knowledgePoint: opts.knowledgePoint,
                    subjectKey: (tag as { subject?: string | null }).subject ?? null,
                    snapshot: picked.snapshot,
                });
            }
        }
    } else if (mode === "final") {
        // 期末扫全：未覆盖的标签优先，每个标签 1 题
        const ordered = [...tags].sort((a, b) => {
            const ca = covered.has(a.id) ? 1 : 0;
            const cb = covered.has(b.id) ? 1 : 0;
            return ca - cb || String(a.subject ?? "").localeCompare(String(b.subject ?? "")) || a.name.localeCompare(b.name);
        });
        for (const tag of ordered) {
            if (items.length >= size) break;
            const picked = await pickBankQuestion(tag.id, exposures, used);
            if (!picked) continue;
            items.push({
                kind: "bank",
                sourceType: "BANK",
                sourceId: picked.id,
                knowledgePoint: tag.name,
                subjectKey: tag.subject,
                snapshot: picked.snapshot,
            });
        }
    } else {
        // 两轮状态机优先：到期的阶段（原题/变式/延迟测/加练/补前置）排在最前
        // variant/delayed=1 道题库变式；drill=2 道同知识点加练；original=原错题；prereq=前置知识题库题
        const nowMs = Date.now();
        const dueStages = mastery
            .filter((m) => m.stage && m.stage !== "mastered" && (!m.stageDueAt || m.stageDueAt.getTime() <= nowMs))
            .sort((a, b) => (a.stageDueAt?.getTime() ?? 0) - (b.stageDueAt?.getTime() ?? 0));
        for (const kp of dueStages) {
            if (items.length >= size) break;
            const tag = tagByName.get(kp.knowledgePoint);
            if (kp.stage === "original") {
                const err = await pickErrorItem(userId, kp.knowledgePoint, exposures, used);
                if (err) {
                    items.push({
                        kind: "error", sourceType: "ERROR", sourceId: err.id,
                        knowledgePoint: kp.knowledgePoint, subjectKey: kp.subjectKey ?? null, snapshot: err.snapshot,
                    });
                }
                continue;
            }
            if (!tag) continue;
            const isDrill = kp.stage === "drill";
            const qty = isDrill ? 2 : 1;
            const kind = isDrill ? "bank" : "variant";
            // 变式/延迟测按原题星级 ±1 出同档题；加练（2 题）优先同题型且不高于原题星级（空按 medium=3）
            let pref: DifficultyPreference = {};
            if (isDrill || kp.stage === "variant" || kp.stage === "delayed") {
                const meta = await loadSourceMeta(userId, kp.knowledgePoint);
                const sourceStars = meta.difficultyStars ?? DEFAULT_DIFFICULTY_STARS;
                pref = isDrill
                    ? { maxStars: sourceStars, preferType: meta.questionType }
                    : { targetStars: sourceStars };
            }
            for (let i = 0; i < qty && items.length < size; i += 1) {
                const picked = await pickBankQuestion(tag.id, exposures, used, pref);
                if (!picked) break;
                items.push({
                    kind, sourceType: "BANK", sourceId: picked.id,
                    knowledgePoint: kp.knowledgePoint, subjectKey: kp.subjectKey ?? tag.subject ?? null,
                    snapshot: picked.snapshot,
                });
            }
        }

        // 混合：错题+变式 4（2 KP × 2） + 全量知识点扫 4 + 知识点卡 2
        const errorKps = mastery
            .filter((m) => m.errorCount > 0)
            .sort((a, b) => kpPriority(b) - kpPriority(a))
            .slice(0, 2);
        for (const kp of errorKps) {
            const err = await pickErrorItem(userId, kp.knowledgePoint, exposures, used);
            if (err) {
                items.push({
                    kind: "error",
                    sourceType: "ERROR",
                    sourceId: err.id,
                    knowledgePoint: kp.knowledgePoint,
                    subjectKey: kp.subjectKey ?? null,
                    snapshot: err.snapshot,
                });
            }
            const tag = tagByName.get(kp.knowledgePoint);
            if (tag) {
                const variant = await pickBankQuestion(tag.id, exposures, used, {
                    targetStars: err ? (err.difficultyStars ?? DEFAULT_DIFFICULTY_STARS) : null,
                });
                if (variant) {
                    items.push({
                        kind: "variant",
                        sourceType: "BANK",
                        sourceId: variant.id,
                        knowledgePoint: kp.knowledgePoint,
                        subjectKey: kp.subjectKey ?? null,
                        snapshot: variant.snapshot,
                    });
                }
            }
        }
        // 全量知识点扫：未覆盖优先
        const sweepTarget = 4;
        const sweepTags = [...tags]
            .filter((t) => !covered.has(t.id))
            .sort((a, b) => String(a.subject ?? "").localeCompare(String(b.subject ?? "")) || a.name.localeCompare(b.name));
        let added = 0;
        for (const tag of sweepTags) {
            if (added >= sweepTarget) break;
            const picked = await pickBankQuestion(tag.id, exposures, used);
            if (!picked) continue;
            items.push({
                kind: "bank",
                sourceType: "BANK",
                sourceId: picked.id,
                knowledgePoint: tag.name,
                subjectKey: tag.subject,
                snapshot: picked.snapshot,
            });
            added += 1;
        }
        // 知识点卡 2（优先弱知识点，给一句讲解；有题则带自测）
        const cardKps = [...mastery].sort((a, b) => kpPriority(b) - kpPriority(a)).slice(0, 2);
        for (const kp of cardKps) {
            if (items.length >= size) break;
            const explain = (kp.explainText ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
            const cardText = explain || `复习「${kp.knowledgePoint}」：回忆核心方法，再做一道题检验。`;
            const tag = tagByName.get(kp.knowledgePoint);
            let picked: { id: string; snapshot: Snapshot } | null = null;
            if (tag) picked = await pickBankQuestion(tag.id, exposures, used);
            items.push({
                kind: "card",
                sourceType: picked ? "BANK" : null,
                sourceId: picked ? picked.id : null,
                knowledgePoint: kp.knowledgePoint,
                subjectKey: kp.subjectKey ?? null,
                snapshot: picked
                    ? { ...picked.snapshot, cardText }
                    : {
                          questionText: "",
                          sizedQuestionText: "",
                          answerText: "",
                          questionType: null,
                          subjectKey: kp.subjectKey ?? null,
                          figures: [],
                          cardText,
                      },
            });
        }
    }

    // 截断到 size
    const finalItems = items.slice(0, size);
    if (finalItems.length === 0) {
        throw new Error("NO_REVIEW_ITEMS");
    }

    const session = await prisma.reviewSession.create({
        data: {
            userId,
            mode,
            filterJson: opts.knowledgePoint ? JSON.stringify({ knowledgePoint: opts.knowledgePoint }) : null,
            status: "generated",
            itemCount: finalItems.length,
            items: {
                create: finalItems.map((it, idx) => ({
                    position: idx + 1,
                    kind: it.kind,
                    sourceType: it.sourceType,
                    sourceId: it.sourceId,
                    knowledgePoint: it.knowledgePoint,
                    subjectKey: it.subjectKey,
                    snapshotJson: JSON.stringify(it.snapshot),
                })),
            },
        },
        select: { id: true, itemCount: true },
    });

    // 曝光流水
    const exposuresToCreate = finalItems
        .filter((it) => it.sourceType && it.sourceId)
        .map((it) => ({
            userId,
            sourceType: it.sourceType as string,
            sourceId: it.sourceId as string,
            sessionId: session.id,
        }));
    if (exposuresToCreate.length > 0) {
        await prisma.questionExposure.createMany({ data: exposuresToCreate });
    }

    return { sessionId: session.id, itemCount: session.itemCount };
}

/**
 * 记录本场结果：逐题 ✓/✗ → 更新 ReviewItem、QuestionExposure 统计用的结果、
 * KnowledgeMastery（level/连续正确/nextDue 7→14→30 天）和 KnowledgeCoverage。
 */
export async function gradeReviewSession(userId: string, sessionId: string, results: { itemId: string; correct: boolean }[]): Promise<{ updated: number }> {
    const session = await prisma.reviewSession.findFirst({ where: { id: sessionId, userId }, include: { items: true } });
    if (!session) throw new Error("SESSION_NOT_FOUND");
    const byId = new Map(session.items.map((it) => [it.id, it]));
    let updated = 0;

    for (const res of results) {
        const item = byId.get(res.itemId);
        if (!item) continue;
        await prisma.reviewItem.update({
            where: { id: item.id },
            data: { status: res.correct ? "correct" : "wrong", answeredAt: new Date() },
        });
        updated += 1;

        // 覆盖进度：出过题并批改 → 该知识点算覆盖
        if (item.subjectKey !== undefined) {
            const tag = await prisma.knowledgeTag.findFirst({ where: { name: item.knowledgePoint } });
            if (tag) {
                await prisma.knowledgeCoverage.upsert({
                    where: { userId_knowledgeTagId: { userId, knowledgeTagId: tag.id } },
                    create: { userId, knowledgeTagId: tag.id },
                    update: { coveredAt: new Date() },
                });
            }
        }

        // 掌握度：按知识点
        const kp = await prisma.knowledgeMastery.findUnique({
            where: { userId_knowledgePoint: { userId, knowledgePoint: item.knowledgePoint } },
        });
        if (kp) {
            const track = kp as unknown as MasteryTrack;
            // 轮次判定：错题=原题；variant/延迟测；drill（加练）/prereq（补前置）；其余题库扫题按变式计
            const kind: RoundKind = item.kind === "error"
                ? "original"
                : item.kind === "variant"
                  ? (track.stage === "delayed" ? "delayed" : "variant")
                  : (track.stage === "drill" || track.stage === "prereq" ? track.stage : "variant");
            const patch = nextMasteryState(track, kind, res.correct, new Date());
            await prisma.knowledgeMastery.update({
                where: { id: kp.id },
                data: { ...patch },
            });
        }
    }

    const remaining = await prisma.reviewItem.count({ where: { sessionId, status: "pending" } });
    if (remaining === 0) {
        await prisma.reviewSession.update({ where: { id: sessionId }, data: { status: "completed", completedAt: new Date() } });
    }
    return { updated };
}
