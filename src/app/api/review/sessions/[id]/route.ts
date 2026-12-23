import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { prisma } from "@/lib/prisma";
import { notFound, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";

const logger = createLogger("api:review:session");

type RouteContext = { params: Promise<{ id: string }> };

export const GET = withUser(async (_req: Request, { user, params }: RouteContext & AuthenticatedContext) => {
    try {
        const { id } = await params;
        const session = await prisma.reviewSession.findFirst({
            where: { id, userId: user.id },
            include: { items: { orderBy: { position: "asc" } } },
        });
        if (!session) return notFound("SESSION_NOT_FOUND");
        return NextResponse.json({
            id: session.id,
            mode: session.mode,
            status: session.status,
            itemCount: session.itemCount,
            createdAt: session.createdAt,
            items: session.items.map((it) => ({
                id: it.id,
                position: it.position,
                kind: it.kind,
                knowledgePoint: it.knowledgePoint,
                subjectKey: it.subjectKey,
                status: it.status,
                snapshot: JSON.parse(it.snapshotJson),
            })),
        });
    } catch (error) {
        logger.error({ error }, "Failed to load review session");
        return internalError("REVIEW_SESSION_LOAD_FAILED");
    }
});
