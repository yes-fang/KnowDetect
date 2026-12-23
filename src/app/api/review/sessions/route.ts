import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { internalError, badRequest } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { generateReviewSession } from "@/lib/review/session-generate";

const logger = createLogger("api:review:sessions");

const Body = z.object({
    mode: z.enum(["mixed", "drill", "final"]).optional(),
    size: z.number().int().min(1).max(30).optional(),
    knowledgePoint: z.string().trim().min(1).optional(),
});

export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    try {
        const parsed = Body.safeParse(await req.json().catch(() => ({})));
        if (!parsed.success) return badRequest("INVALID_BODY");
        const { mode = "mixed", size = 10, knowledgePoint } = parsed.data;
        if (mode === "drill" && !knowledgePoint) return badRequest("KNOWLEDGE_POINT_REQUIRED");
        const result = await generateReviewSession({ userId: user.id, mode, size, knowledgePoint });
        return NextResponse.json(result);
    } catch (error) {
        if (error instanceof Error && error.message === "NO_REVIEW_ITEMS") {
            return NextResponse.json({ error: "NO_REVIEW_ITEMS" }, { status: 422 });
        }
        logger.error({ error }, "Failed to generate review session");
        return internalError("REVIEW_SESSION_FAILED");
    }
});
