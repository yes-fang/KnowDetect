/**
 * 复习计划 / 单元知识点整理（2026-12-19）。
 *
 * 数据来源：
 *  - 教材大纲：prisma/curriculum/*-4A.json（家长实拍目录，单元 + 课/节节点）
 *  - 题库标签与题量：KnowledgeTag + BankTagLink
 *  - 孩子状态：KnowledgeMastery（知识点掌握）、KnowledgeCoverage（已覆盖）、ErrorItem（错题）
 */

import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";

export type SubjectKey = "chinese" | "math" | "english" | "science";

const CURRICULUM_FILE: Record<SubjectKey, string> = {
    chinese: "chinese-4A.json",
    math: "mathematics-4A.json",
    english: "english-4A.json",
    science: "science-4A.json",
};

const SUBJECT_LABEL: Record<SubjectKey, string> = {
    chinese: "语文",
    math: "数学",
    english: "英语",
    science: "科学",
};

interface CurriculumNode {
    nodeId: string;
    title: string;
    level: number;
    parentId?: string;
    order: number;
}

export interface UnitPlan {
    subject: SubjectKey;
    subjectLabel: string;
    unitId: string;
    unitTitle: string;
    lessons: string[];
    /** 该单元下能匹配到的题库标签数 */
    tagCount: number;
    /** 这些标签下的题库题总数 */
    bankCount: number;
    /** 已覆盖（出过题并批改）的标签数 */
    coveredCount: number;
    /** 该单元相关错题数 */
    errorCount: number;
    /** 掌握度：红/黄/绿/灰 计数 */
    levelCounts: { red: number; yellow: number; green: number; gray: number };
    /** 建议优先级分数（越高越先复习） */
    score: number;
}

export interface ReviewPlan {
    days: number;
    examDate: string;
    subjects: {
        subject: SubjectKey;
        label: string;
        units: UnitPlan[];
        /** 建议日程：第几天复习哪个单元 */
        schedule: { day: number; date: string; unitTitle: string; subjectLabel: string }[];
    }[];
}

export function readCurriculum(subject: SubjectKey): { title: string; nodes: CurriculumNode[] } | null {
    const file = path.join(process.cwd(), "prisma", "curriculum", CURRICULUM_FILE[subject]);
    try {
        const raw = JSON.parse(fs.readFileSync(file, "utf8")) as { title?: string; nodes?: CurriculumNode[] };
        if (!raw.nodes || raw.nodes.length === 0) return null;
        return { title: raw.title ?? SUBJECT_LABEL[subject], nodes: raw.nodes };
    } catch {
        return null;
    }
}

/** 课名/单元名 → 题库标签：标签名包含课名的编号+标题算命中（如「1 观潮」） */
const GENERIC_LESSON_KEYS = new Set(["口语交际", "习作", "语文园地", "单元复习", "复习", "识字"]);

export function matchTags(unitTitle: string, lessons: string[], tags: { id: string; name: string }[]): string[] {
    const out = new Set<string>();
    const unitCore = unitTitle.replace(/^第[一二三四五六七八九十]+单元\s*/, "").trim();
    if (unitCore.length >= 3) {
        for (const tag of tags) {
            if (tag.name.trim().includes(unitCore)) out.add(tag.id);
        }
    }
    for (const lesson of lessons) {
        const trimmed = lesson.trim();
        const core = trimmed.replace(/^\d+\s*/, "").replace(/^\*/, "").trim();
        const key = core.split(/[：:（(]/)[0].trim();
        const usableKey = key.length >= 3 && !GENERIC_LESSON_KEYS.has(key);
        for (const tag of tags) {
            const name = tag.name.trim();
            if (name === trimmed || (usableKey && name.includes(key))) out.add(tag.id);
        }
    }
    return [...out];
}

export async function buildReviewPlan(userId: string, days = 21): Promise<ReviewPlan> {
    const tags = await prisma.knowledgeTag.findMany({ select: { id: true, name: true, subject: true } });
    const linkCounts = await prisma.$queryRaw<{ tagId: string; cnt: bigint | number }[]>`
        SELECT tagId, COUNT(DISTINCT questionId) as cnt FROM BankTagLink GROUP BY tagId
    `;
    const bankByTag = new Map(linkCounts.map((r) => [r.tagId, Number(r.cnt)]));
    const covered = new Set((await prisma.knowledgeCoverage.findMany({ where: { userId }, select: { knowledgeTagId: true } })).map((r) => r.knowledgeTagId));

    const mastery = await prisma.knowledgeMastery.findMany({ where: { userId } });
    const levelByPoint = new Map<string, string | null>();
    for (const row of mastery) {
        const level = row.level ?? (row.mastered ? "green" : row.errorCount > 0 ? "red" : "gray");
        levelByPoint.set(row.knowledgePoint, level);
    }

    // 错题：按标签统计
    const errors = await prisma.errorItem.findMany({ where: { userId }, select: { tags: { select: { name: true } } } });
    const errorCountByPoint = new Map<string, number>();
    for (const item of errors) {
        for (const tag of item.tags) {
            const name = tag.name.trim();
            if (name) errorCountByPoint.set(name, (errorCountByPoint.get(name) ?? 0) + 1);
        }
    }

    const subjectKeys: SubjectKey[] = ["chinese", "math", "english", "science"];
    const subjects: ReviewPlan["subjects"] = [];

    for (const subject of subjectKeys) {
        const curriculum = readCurriculum(subject);
        if (!curriculum) continue;
        const subjectTags = tags.filter((t) => t.subject === subject);
        const unitNodes = curriculum.nodes.filter((n) => n.level === 1).sort((a, b) => a.order - b.order);
        const units: UnitPlan[] = [];

        for (const unit of unitNodes) {
            const lessons = curriculum.nodes
                .filter((n) => n.level > 1 && n.parentId === unit.nodeId)
                .sort((a, b) => a.order - b.order)
                .map((n) => n.title);
            const matched = matchTags(unit.title, lessons, subjectTags);
            const bankCount = matched.reduce((sum, id) => sum + (bankByTag.get(id) ?? 0), 0);
            const coveredCount = matched.filter((id) => covered.has(id)).length;
            let errorCount = 0;
            let red = 0;
            let yellow = 0;
            let green = 0;
            let gray = 0;
            for (const id of matched) {
                const tag = subjectTags.find((t) => t.id === id);
                if (!tag) continue;
                errorCount += errorCountByPoint.get(tag.name) ?? 0;
                const level = levelByPoint.get(tag.name) ?? "gray";
                if (level === "red") red += 1;
                else if (level === "yellow") yellow += 1;
                else if (level === "green") green += 1;
                else gray += 1;
            }
            // 优先级：没覆盖的先复习；错题多、红标多的优先
            const uncovered = Math.max(0, matched.length - coveredCount);
            const score = uncovered * 3 + red * 4 + yellow * 2 + Math.min(10, errorCount);
            units.push({
                subject,
                subjectLabel: SUBJECT_LABEL[subject],
                unitId: unit.nodeId,
                unitTitle: unit.title,
                lessons,
                tagCount: matched.length,
                bankCount,
                coveredCount,
                errorCount,
                levelCounts: { red, yellow, green, gray },
                score,
            });
        }

        units.sort((a, b) => b.score - a.score);
        const schedule: ReviewPlan["subjects"][number]["schedule"] = [];
        const today = new Date();
        units.forEach((unit, index) => {
            if (index >= days) return;
            const date = new Date(today.getTime() + index * 86400000);
            schedule.push({
                day: index + 1,
                date: `${date.getMonth() + 1}/${date.getDate()}`,
                unitTitle: unit.unitTitle,
                subjectLabel: unit.subjectLabel,
            });
        });
        subjects.push({ subject, label: SUBJECT_LABEL[subject], units, schedule });
    }

    const exam = new Date(Date.now() + days * 86400000);
    return { days, examDate: `${exam.getMonth() + 1}/${exam.getDate()}`, subjects };
}

export interface UnitMaterial {
    material: string;
    subjectLabel: string;
    unitTitle: string;
}

/** 给 AI 的素材：单元课文、相关标签、该单元错题（含学生错答） */
export async function buildUnitMaterial(userId: string, subject: SubjectKey, unitId: string): Promise<UnitMaterial | null> {
    const curriculum = readCurriculum(subject);
    if (!curriculum) return null;
    const unit = curriculum.nodes.find((n) => n.nodeId === unitId && n.level === 1);
    if (!unit) return null;
    const lessons = curriculum.nodes
        .filter((n) => n.level > 1 && n.parentId === unit.nodeId)
        .sort((a, b) => a.order - b.order)
        .map((n) => n.title);
    const subjectTags = await prisma.knowledgeTag.findMany({ where: { subject }, select: { id: true, name: true } });
    const matched = matchTags(unit.title, lessons, subjectTags);
    const names = matched.map((id) => subjectTags.find((t) => t.id === id)?.name ?? "").filter(Boolean);
    const errors = matched.length > 0
        ? await prisma.errorItem.findMany({
              where: { userId, tags: { some: { id: { in: matched } } } },
              select: { questionText: true, answerText: true, wrongAnswerText: true, analysis: true },
              take: 10,
              orderBy: { createdAt: "desc" },
          })
        : [];
    const errorText = errors
        .map((e, i) => {
            const parts = [`错题${i + 1}：${(e.questionText ?? "").slice(0, 240)}`];
            if (e.answerText) parts.push(`正确答案：${e.answerText.slice(0, 160)}`);
            if (e.wrongAnswerText) parts.push(`孩子当时答：${e.wrongAnswerText.slice(0, 160)}`);
            if (e.analysis) parts.push(`解析：${e.analysis.slice(0, 200)}`);
            return parts.join("\n");
        })
        .join("\n\n");
    return {
        subjectLabel: SUBJECT_LABEL[subject],
        unitTitle: unit.title,
        material: [
            `学科：${SUBJECT_LABEL[subject]}`,
            `单元：${unit.title}`,
            `课文/小节：${lessons.join("；")}`,
            `相关知识点标签：${names.join("、") || "（暂无）"}`,
            errorText ? `本单元孩子的错题：\n${errorText}` : "本单元暂无错题记录",
        ].join("\n"),
    };
}
