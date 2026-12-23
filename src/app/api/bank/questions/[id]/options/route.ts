import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, notFound, internalError } from "@/lib/api-errors";
import { prisma } from "@/lib/prisma";
import { createLogger } from "@/lib/logger";

/**
 * PATCH /api/bank/questions/:id/options
 * 手工框选后保存「每个选项的裁图」（用户拍板：框到哪就是哪，100% 保真）。
 *
 * body: { options: [{ label: "A", text?: string, imageUrl?: string | null }] }
 *   - imageUrl 传 data:image/jpeg;base64,... 表示用图；传 null 表示回退文字
 *   - 只改 optionsJson，不动题干/答案/标签
 */
const logger = createLogger("api:bank:question:options");
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

const bodySchema = z.object({
    options: z.array(z.object({
        label: z.string().min(1).max(4),
        text: z.string().optional(),
        imageUrl: z.string().nullable().optional(),
    })).min(1).max(12),
});

export const PATCH = withUser(async (req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    try {
        const { id } = await params;
        const parsed = bodySchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return badRequest("INVALID_BODY");

        const question = await prisma.bankQuestion.findFirst({
            where: { id, userId: user.id },
            select: { id: true, optionsJson: true },
        });
        if (!question) return notFound("BANK_QUESTION_NOT_FOUND");

        // 合并：以传入项为准，未传的保留原值
        let existing: { label: string; text?: string; imageUrl?: string | null }[] = [];
        if (question.optionsJson) {
            try {
                const v = JSON.parse(question.optionsJson);
                if (Array.isArray(v)) existing = v;
            } catch {
                existing = [];
            }
        }
        const byLabel = new Map(existing.map((o) => [o.label, o]));
        for (const incoming of parsed.data.options) {
            const prev = byLabel.get(incoming.label) ?? { label: incoming.label };
            byLabel.set(incoming.label, {
                ...prev,
                ...incoming,
                imageUrl: incoming.imageUrl === undefined ? prev.imageUrl ?? null : incoming.imageUrl,
            });
        }
        const merged = [...byLabel.values()].sort((a, b) => a.label.localeCompare(b.label));

        await prisma.bankQuestion.update({
            where: { id },
            data: {
                optionsJson: JSON.stringify(merged),
                structureVer: 2, // 2 = 人工框选后的结构化
                updatedAt: new Date(),
            },
        });
        return NextResponse.json({ ok: true, options: merged });
    } catch (error) {
        logger.error({ error }, "save option crops failed");
        return internalError("SAVE_OPTIONS_FAILED");
    }
});
