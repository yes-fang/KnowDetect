import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, internalError, notFound } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { gradeReviewSession } from "@/lib/review/session-generate";

const logger = createLogger("api:review:session:grade");
const Body = z.object({
    results: z.array(z.object({ itemId: z.string(), correct: z.boolean() })).min(1),
});

type RouteContext = { params: Promise<{ id: string }> };

export const POST = withUser(async (req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    try {
        const { id } = await params;
        const parsed = Body.safeParse(await req.json().catch(() => ({})));
        if (!parsed.success) return badRequest("INVALID_BODY");
        const result = await gradeReviewSession(user.id, id, parsed.data.results);
        return NextResponse.json(result);
    } catch (error) {
        if (error instanceof Error && error.message === "SESSION_NOT_FOUND") return notFound("SESSION_NOT_FOUND");
        logger.error({ error }, "Failed to grade review session");
        return internalError("REVIEW_GRADE_FAILED");
    }
});
