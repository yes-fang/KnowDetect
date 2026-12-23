import { NextResponse } from "next/server";
import { z } from "zod";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { GRADE_SEMESTERS, gradesForStage } from "@/lib/grade-options";
import { STAGE_SUBJECTS, SUBJECT_DISPLAY_NAMES, isNotebookSubject, type NotebookSubject } from "@/lib/notebook-scope";
import { detectWorkbuddyCli } from "@/lib/ai/workbuddy-cli";
import { updateAppConfig } from "@/lib/config";

const logger = createLogger("api:onboarding");

export const dynamic = "force-dynamic";

const STAGES = ["primary", "junior_high", "senior_high", "university"] as const;

export const GET = withUser(async (_req: Request, { user }: AuthenticatedContext) => {
    try {
        const profile = await prisma.user.findUniqueOrThrow({
            where: { id: user.id },
            select: {
                name: true,
                email: true,
                educationStage: true,
                fixedGradeSemester: true,
                curriculumMode: true,
                onboardingCompletedAt: true,
                subjects: { select: { subjectKey: true } },
            },
        });
        const workbuddy = detectWorkbuddyCli();
        return NextResponse.json({
            completed: !!profile.onboardingCompletedAt,
            user: {
                name: profile.name ?? "",
                email: profile.email,
                educationStage: profile.educationStage ?? "",
                fixedGradeSemester: profile.fixedGradeSemester ?? "",
                curriculumMode: profile.curriculumMode ?? "",
            },
            notebooks: profile.subjects.map((s) => s.subjectKey).filter(Boolean),
            workbuddy: { detected: !!workbuddy, version: workbuddy?.version ?? null },
        });
    } catch (error) {
        logger.error({ error }, "Failed to load onboarding status");
        return internalError("Failed to load onboarding status");
    }
});

const onboardingSchema = z.object({
    name: z.string().trim().min(1).max(50),
    educationStage: z.enum(STAGES),
    fixedGradeSemester: z.enum(GRADE_SEMESTERS),
    curriculumMode: z.enum(["builtin_4a", "none"]),
    subjectKeys: z.array(z.string()).min(1).max(12),
    useWorkbuddyCli: z.boolean().optional(),
});

export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    try {
        const parsed = onboardingSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) return badRequest("Invalid onboarding data", parsed.error.issues);
        const data = parsed.data;
        if (!gradesForStage(data.educationStage).includes(data.fixedGradeSemester.slice(0, -1))) {
            return badRequest("年级与学段不匹配");
        }
        if (data.curriculumMode === "builtin_4a" && data.fixedGradeSemester !== "四年级上") {
            return badRequest("内置教材大纲仅适用于四年级上册；其他年级请选择暂不使用教材大纲");
        }
        const allowed = STAGE_SUBJECTS[data.educationStage as keyof typeof STAGE_SUBJECTS] ?? [];
        const subjectKeys = [...new Set(data.subjectKeys)].filter((key): key is NotebookSubject => isNotebookSubject(key) && allowed.includes(key));
        if (subjectKeys.length === 0) return badRequest("至少选择一个错题本学科");

        await prisma.$transaction(async (tx) => {
            await tx.user.update({
                where: { id: user.id },
                data: {
                    name: data.name,
                    educationStage: data.educationStage,
                    fixedGradeSemester: data.fixedGradeSemester,
                    curriculumMode: data.curriculumMode,
                    onboardingCompletedAt: new Date(),
                },
            });
            for (const subjectKey of subjectKeys) {
                const name = SUBJECT_DISPLAY_NAMES[subjectKey];
                const existing = await tx.subject.findFirst({
                    where: { userId: user.id, OR: [{ subjectKey }, { name }] },
                    select: { id: true },
                });
                if (!existing) {
                    await tx.subject.create({
                        data: { name, stage: data.educationStage, subjectKey, tagSet: "default", userId: user.id },
                    });
                }
            }
        });

        let workbuddyConfigured = false;
        if (data.useWorkbuddyCli) {
            const cli = detectWorkbuddyCli();
            if (cli) {
                updateAppConfig({ aiProvider: "workbuddy-cli", workbuddyCli: { cliPath: cli.path } });
                workbuddyConfigured = true;
            }
        }
        logger.info({ userId: user.id, subjectKeys, curriculumMode: data.curriculumMode, workbuddyConfigured }, "Onboarding completed");
        return NextResponse.json({ ok: true, workbuddyConfigured });
    } catch (error) {
        logger.error({ error }, "Failed to complete onboarding");
        return internalError("Failed to complete onboarding");
    }
});
