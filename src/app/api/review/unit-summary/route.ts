import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, internalError } from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import { buildUnitMaterial } from "@/lib/review/plan";
import type { SubjectKey } from "@/lib/review/plan";
import { buildUnitHandout } from "@/lib/review/unit-handout";

export const maxDuration = 300;

const RULE_VERSION = "2026-12-20.1";

const bodySchema = z.object({
    subject: z.enum(["chinese", "math", "english", "science"]),
    unitId: z.string().min(3).max(80),
    /** rule = 题库资产规则拼装（默认，语文）；ai = 旧的 AI 自由生成 */
    mode: z.enum(["rule", "ai"]).optional(),
});

const SYSTEM = [
    "你是小学特级教师，为四年级孩子整理单元复习讲义（家长打印给孩子用）。",
    "要求：用 Markdown；条目化、短句；不要空话套话；只讲该单元真正要掌握的内容。",
    "结构固定为：",
    "## 一、本单元学什么（知识点清单）",
    "## 二、重点方法（语文必须写「阅读理解重点方法」：概括内容、体会情感、品析词句、联系上下文理解词语、把握文章结构等，每条给出「方法 + 怎么用 + 本单元课文例子」；其他学科写解题方法与易错点）",
    "## 三、孩子易错点（结合错题，写错在哪、下次怎么做）",
    "## 四、复习建议（3-5 条，可执行，含练习量）",
].join("\n");

/** 语文：题库知识卡规则拼装（不调 AI，来源可追溯） */
async function buildRuleHandout(userId: string, unitId: string) {
    const built = await buildUnitHandout(userId, unitId);
    if (!built) return null;
    const subjectRow = await prisma.subject.findFirst({ where: { userId, name: "语文" }, select: { id: true } });
    const name = `语文 · ${built.unitTitle} 整理`;
    const inputHash = createHash("sha1")
        .update([RULE_VERSION, unitId, ...built.assets.map((a) => a.id)].join("|"))
        .digest("hex")
        .slice(0, 16);
    const coverJson = JSON.stringify({
        kind: "unit-summary",
        schema: 1,
        builder: "rule",
        ruleVersion: RULE_VERSION,
        subject: "chinese",
        unitId,
        unitTitle: built.unitTitle,
        inputHash,
        assetCount: built.assets.length,
        gapSections: built.gaps,
        assets: built.assets.map((a, i) => ({
            qid: a.id,
            section: a.section,
            order: i + 1,
            title: a.title,
            pageIndex: a.pageIndex,
        })),
    });

    // 同名讲义：若是旧的 AI 初版 → 改名保留；若是规则版 → 原地更新
    const existing = await prisma.handout.findFirst({
        where: { userId, name },
        include: { sections: { include: { blocks: true } } },
    });
    let handoutId: string;
    if (existing) {
        let isRule = false;
        try {
            isRule = JSON.parse(existing.coverJson ?? "{}").builder === "rule";
        } catch {
            isRule = false;
        }
        if (!isRule) {
            await prisma.handout.update({ where: { id: existing.id }, data: { name: `${name}（AI初版）` } });
            handoutId = await createRuleHandout(userId, name, subjectRow?.id ?? null, built, coverJson);
        } else {
            handoutId = existing.id;
            await prisma.handout.update({
                where: { id: existing.id },
                data: { coverJson, subjectId: subjectRow?.id ?? null },
            });
            const section = existing.sections[0];
            if (section) {
                await prisma.handoutBlock.deleteMany({ where: { sectionId: section.id } });
                await prisma.handoutBlock.createMany({
                    data: built.blocks.map((b, i) => ({ sectionId: section.id, type: "text", sortOrder: i, content: b.text })),
                });
            }
        }
    } else {
        handoutId = await createRuleHandout(userId, name, subjectRow?.id ?? null, built, coverJson);
    }
    return { handoutId, name, assetCount: built.assets.length, gaps: built.gaps, errors: built.errorCount };
}

async function createRuleHandout(
    userId: string,
    name: string,
    subjectId: string | null,
    built: NonNullable<Awaited<ReturnType<typeof buildUnitHandout>>>,
    coverJson: string,
): Promise<string> {
    const handout = await prisma.handout.create({
        data: {
            userId,
            name,
            subjectId,
            gradeSemester: "四年级上册",
            coverJson,
            sections: {
                create: [
                    {
                        title: built.unitTitle,
                        sortOrder: 0,
                        blocks: {
                            create: built.blocks.map((b, i) => ({ type: "text", sortOrder: i, content: b.text })),
                        },
                    },
                ],
            },
        },
        select: { id: true },
    });
    return handout.id;
}

/** POST /api/review/unit-summary {subject, unitId, mode?}：生成单元整理讲义（Handout） */
export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    let body: unknown;
    try {
        body = await req.json();
    } catch {
        return badRequest("INVALID_JSON");
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) return badRequest("INVALID_BODY");
    const { subject, unitId, mode = "rule" } = parsed.data as { subject: SubjectKey; unitId: string; mode: "rule" | "ai" };

    try {
        // 语文默认走规则版（题库资产拼装）；其他学科或显式 mode=ai 走旧 AI 逻辑
        if (mode === "rule" && subject === "chinese") {
            const result = await buildRuleHandout(user.id, unitId);
            if (!result) return badRequest("UNIT_NOT_FOUND");
            return NextResponse.json({ ...result, mode: "rule" });
        }

        const material = await buildUnitMaterial(user.id, subject, unitId);
        if (!material) return badRequest("UNIT_NOT_FOUND");

        const ai = await getAIService({ userId: user.id, kind: "grade" });
        if (!ai.chatWithContext) return internalError("AI_PROVIDER_UNSUPPORTED");
        const text = await ai.chatWithContext(SYSTEM, [{ role: "user", content: material.material }]);

        const subjectRow = await prisma.subject.findFirst({ where: { userId: user.id, name: material.subjectLabel }, select: { id: true } });
        const handout = await prisma.handout.create({
            data: {
                userId: user.id,
                name: `${material.subjectLabel} · ${material.unitTitle} 整理`,
                subjectId: subjectRow?.id ?? null,
                coverJson: JSON.stringify({ kind: "unit-summary", schema: 1, builder: "ai", subject, unitId }),
                sections: {
                    create: [
                        {
                            title: material.unitTitle,
                            sortOrder: 0,
                            blocks: { create: [{ type: "text", sortOrder: 0, content: text }] },
                        },
                    ],
                },
            },
            select: { id: true, name: true },
        });
        return NextResponse.json({ handoutId: handout.id, name: handout.name, mode: "ai" });
    } catch (error) {
        console.error("[review/unit-summary]", error);
        return internalError("UNIT_SUMMARY_FAILED");
    }
});
