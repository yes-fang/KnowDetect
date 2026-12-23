import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import { normalizeLabel } from "@/lib/ai/bank-answer";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { badRequest, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const logger = createLogger("api:bank:answer-import");
const run = promisify(execFile);

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const DPI = 150;
const PAGE_LIMIT = 6;

const BODY = z.object({
    pdf: z.string().min(100),
    subjectKey: z.string().min(1),
    gradeSemester: z.string().min(1).default("四年级上册"),
    jobId: z.string().optional(),
    from: z.number().int().min(0).default(0),
});

/**
 * POST /api/bank/answer-import
 * 上传答案册 PDF（可分批：from/limit），解析成「题号 → 答案」，
 * 按题号回填到题库里的题目，answerSource 标为 manual。
 */
export const POST = withUser(async (req, { user }: AuthenticatedContext) => {
    let dir: string | null = null;
    try {
        const parsed = BODY.safeParse(await req.json().catch(() => ({})));
        if (!parsed.success) return badRequest("INVALID_BODY");

        const match = /^data:application\/pdf(?:;charset=[^;]+)?;base64,(.+)$/i.exec(parsed.data.pdf);
        if (!match) return badRequest("INVALID_PDF");

        dir = await fs.mkdtemp(path.join(os.tmpdir(), "bankans-"));
        const pdfPath = path.join(dir, "in.pdf");
        await fs.writeFile(pdfPath, Buffer.from(match[1], "base64"));

        await run(process.env.GS_PATH || "gs", [
            "-dNOPAUSE", "-dBATCH", "-dSAFER", "-sDEVICE=txtwrite",
            `-sOutputFile=${path.join(dir, "t%03d.txt")}`, pdfPath,
        ], { timeout: 180_000, maxBuffer: 8 * 1024 * 1024 });

        const txtFiles = (await fs.readdir(dir)).filter((n) => /^t\d{3}\.txt$/.test(n)).sort();
        if (txtFiles.length === 0) return badRequest("PDF_RENDER_EMPTY");

        // 文字层太少说明是扫描答案册，退回渲染图识别
        const layers = new Map<number, string>();
        for (let i = 0; i < txtFiles.length; i += 1) {
            const raw = await fs.readFile(path.join(dir, txtFiles[i]), "utf8").catch(() => "");
            if (raw.trim().length >= 40) layers.set(i, raw.trim().slice(0, 8000));
        }
        const needImages = txtFiles.length > 0 && layers.size < txtFiles.length / 2;
        if (needImages) {
            await run(process.env.GS_PATH || "gs", [
                "-dNOPAUSE", "-dBATCH", "-dSAFER", "-sDEVICE=jpeg", `-r${DPI}`, "-dJPEGQ=90",
                `-sOutputFile=${path.join(dir, "p%03d.jpg")}`, pdfPath,
            ], { timeout: 180_000, maxBuffer: 8 * 1024 * 1024 });
        }

        const ai = await getAIService({ userId: user.id, kind: "analyze" });
        if (!ai.extractBankAnswers) return internalError("Answer extractor unavailable");

        const from = parsed.data.from;
        const to = Math.min(txtFiles.length, from + PAGE_LIMIT);
        const answers: { label: string; answer: string }[] = [];
        for (let i = from; i < to; i += 1) {
            let imageBase64: string | null = null;
            if (needImages) {
                const jpg = path.join(dir, `p${String(i + 1).padStart(3, "0")}.jpg`);
                imageBase64 = await fs.readFile(jpg).then((b) => b.toString("base64")).catch(() => null);
            }
            const pageAnswers = await ai.extractBankAnswers(imageBase64, "image/jpeg", layers.get(i) ?? null);
            answers.push(...pageAnswers);
            logger.info({ page: i, got: pageAnswers.length }, "answer page parsed");
        }

        if (answers.length === 0) {
            return NextResponse.json({ pages: txtFiles.length, matched: 0, answers: 0, nextFrom: to, done: to >= txtFiles.length });
        }

        const questions = await prisma.bankQuestion.findMany({
            where: {
                userId: user.id,
                ...(parsed.data.jobId ? { importJobId: parsed.data.jobId } : { subjectKey: parsed.data.subjectKey }),
                ...(parsed.data.jobId ? {} : { gradeSemester: parsed.data.gradeSemester }),
            },
            select: { id: true, sourceLabel: true, questionText: true, status: true },
        });
        const byLabel = new Map<string, { id: string }>();
        for (const question of questions) {
            const key = normalizeLabel(question.sourceLabel ?? "");
            if (key) byLabel.set(key, { id: question.id });
        }

        let matched = 0;
        const unmatched: string[] = [];
        for (const item of answers) {
            const key = normalizeLabel(item.label);
            const hit = key ? byLabel.get(key) : undefined;
            if (!hit) {
                unmatched.push(item.label);
                continue;
            }
            await prisma.bankQuestion.update({
                where: { id: hit.id },
                data: { answerText: item.answer, answerSource: "manual" },
            });
            matched += 1;
        }

        logger.info({ matched, total: answers.length, from, to }, "answer import batch done");
        return NextResponse.json({
            pages: txtFiles.length,
            answers: answers.length,
            matched,
            unmatchedLabels: unmatched.slice(0, 20),
            nextFrom: to,
            done: to >= txtFiles.length,
        });
    } catch (error) {
        logger.error({ error }, "Error importing answers");
        return internalError("Failed to import answers");
    } finally {
        if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
});