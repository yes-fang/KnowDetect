import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";

const logger = createLogger("api:bank:extract");

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const BODY = z.object({
    /** 页图 data URL */
    image: z.string().min(100),
    subject: z.string().optional(),
    gradeSemester: z.string().optional(),
});

const SUBJECT_KEY_BY_NAME: Record<string, string> = {
    数学: "math",
    语文: "chinese",
    英语: "english",
    科学: "science",
};

const SUBJECT_NAME_BY_KEY: Record<string, string> = {
    math: "数学",
    chinese: "语文",
    english: "英语",
    science: "科学",
};

function parseDataUrl(dataUrl: string): { base64: string; mimeType: string } | null {
    const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(dataUrl);
    if (!match) return null;
    return { mimeType: match[1], base64: match[2] };
}

/**
 * POST /api/bank/extract
 * 复用 AI 录题核心：图片分题 → 逐题解题（答案+解析）→ 按知识点库选标签。
 * 只返回候选，不写库；用户编辑确认后再 POST /api/bank/questions。
 */
export const POST = withUser(async (req, { user }: AuthenticatedContext) => {
    try {
        const parsed = BODY.safeParse(await req.json().catch(() => ({})));
        if (!parsed.success) return badRequest("INVALID_BODY");
        const image = parseDataUrl(parsed.data.image);
        if (!image) return badRequest("INVALID_IMAGE");

        const subjectName = parsed.data.subject
            ? SUBJECT_NAME_BY_KEY[parsed.data.subject] ?? parsed.data.subject
            : null;

        const splitter = await getAIService({ userId: user.id, kind: "split" });
        const split = await splitter.splitQuestions({
            kind: "image",
            imageBase64: image.base64,
            mimeType: image.mimeType,
            language: "zh",
        });

        const picked = split.questions.slice(0, 15);
        if (picked.length === 0) {
            return NextResponse.json({ items: [], warnings: split.warnings ?? [] });
        }

        // 候选知识点：题库沿用错题本的 KP- 节点（限定学科，避免跨年级污染）
        const subjectKey = parsed.data.subject ?? null;
        const tags = await prisma.knowledgeTag.findMany({
            where: {
                code: { startsWith: "KP-" },
                ...(subjectKey ? { subject: subjectKey } : {}),
            },
            select: { id: true, name: true, code: true, subject: true },
            orderBy: { name: "asc" },
        });
        const tagByName = new Map(tags.map((tag) => [tag.name, tag]));
        const allowedTags = tags.map((tag) => tag.name);

        const answerer = await getAIService({ userId: user.id, kind: "reanswer" });
        const tagger = await getAIService({ userId: user.id, kind: "analyze" });

        const items = [];
        for (const question of picked) {
            const text = [question.material, question.text].filter(Boolean).join("\n").slice(0, 4000);
            let answerText = "";
            let analysis = "";
            let gradeSemester: string | null = parsed.data.gradeSemester ?? null;

            try {
                const solved = await answerer.reanswerQuestion(
                    text,
                    "zh",
                    subjectName,
                    image.base64,
                    gradeSemester
                );
                answerText = solved.answerText ?? "";
                analysis = solved.analysis ?? "";
                gradeSemester = solved.gradeSemester ?? gradeSemester;
            } catch (error) {
                logger.warn({ error }, "Bank extract: reanswer failed");
            }

            const tagIds: string[] = [];
            const tagNames: string[] = [];
            if (allowedTags.length > 0) {
                try {
                    const suggestion = await tagger.suggestKnowledgeTags({
                        questionText: text,
                        answerText,
                        analysis,
                        subject: subjectName ?? "数学",
                        allowedTags,
                        gradeSemester,
                    });
                    const names = Array.isArray(suggestion.tags) ? suggestion.tags : [];
                    for (const name of names) {
                        const hit = tagByName.get(String(name).trim());
                        if (hit) {
                            tagIds.push(hit.id);
                            tagNames.push(hit.name);
                        }
                    }
                } catch (error) {
                    logger.warn({ error }, "Bank extract: tag suggestion failed");
                }
            }

            items.push({
                label: question.label,
                questionText: text,
                answerText,
                analysis,
                subjectKey: subjectKey ?? (subjectName ? SUBJECT_KEY_BY_NAME[subjectName] ?? null : null),
                gradeSemester,
                hasFigure: question.hasFigure,
                tagIds,
                tagNames,
            });
        }

        return NextResponse.json({ items, warnings: split.warnings ?? [] });
    } catch (error) {
        logger.error({ error }, "Error extracting bank questions");
        return internalError("Failed to extract bank questions");
    }
});