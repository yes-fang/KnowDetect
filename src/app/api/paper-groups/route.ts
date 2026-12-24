import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { validationError } from "@/lib/api-errors";
import { ensureDefaultPaperGroups } from "@/lib/paper-level";

const createSchema = z.object({
    name: z.string().trim().min(1).max(30),
    order: z.number().int().optional(),
});

async function handleGet(_req: Request, { user }: AuthenticatedContext) {
    // 新用户第一次打开录入/校对页时还没有卷别分组，这里幂等补齐 A卷/B卷/其他，
    // 否则前端会把空值或旧 id 传给保存接口，报「所选卷别分组不可用」。
    await ensureDefaultPaperGroups(user.id);
    const groups = await prisma.paperGroup.findMany({
        where: { userId: user.id },
        orderBy: [{ order: "asc" }, { createdAt: "asc" }],
        include: { _count: { select: { errorItems: true } } },
    });

    return NextResponse.json(groups);
}

export const GET = withUser(handleGet);

async function handlePost(req: Request, { user }: AuthenticatedContext) {
    const parsed = createSchema.safeParse(await req.json());
    if (!parsed.success) return validationError("Invalid request", parsed.error.issues);

    const { name, order } = parsed.data;

    const existing = await prisma.paperGroup.findFirst({
        where: { userId: user.id, name },
    });
    if (existing) {
        return validationError("Group name already exists", [{ code: "duplicate_name", path: ["name"], message: "Group name already exists" }]);
    }

    const maxOrder = await prisma.paperGroup.aggregate({
        where: { userId: user.id },
        _max: { order: true },
    });

    const group = await prisma.paperGroup.create({
        data: {
            userId: user.id,
            name,
            order: order ?? (maxOrder._max.order ?? -1) + 1,
        },
    });

    return NextResponse.json(group, { status: 201 });
}

export const POST = withUser(handlePost);
