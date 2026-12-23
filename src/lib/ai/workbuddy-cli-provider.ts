import "server-only";

import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { BaseAIProvider } from "./base-provider";
import type { CompletionRequest } from "./base-provider";
import type { CompletionResult } from "./completion";
import { detectWorkbuddyCli } from "./workbuddy-cli";
import { createLogger } from "../logger";

const logger = createLogger("ai:workbuddy-cli");

export interface WorkBuddyCliConfig {
    model?: string;
    cliPath?: string;
}

function findText(value: unknown, depth = 0): string | null {
    if (depth > 6 || value == null) return null;
    if (typeof value === "string") return value.trim() ? value : null;
    if (Array.isArray(value)) {
        const parts = value.map((item) => findText(item, depth + 1)).filter((x): x is string => !!x);
        return parts.length ? parts.join("") : null;
    }
    if (typeof value === "object") {
        const obj = value as Record<string, unknown>;
        for (const key of ["result", "response", "text", "content", "message", "answer", "output"]) {
            if (key in obj) {
                const found = findText(obj[key], depth + 1);
                if (found) return found;
            }
        }
        if (obj.message && typeof obj.message === "object") return findText(obj.message, depth + 1);
        if (Array.isArray(obj.choices)) return findText(obj.choices[0], depth + 1);
    }
    return null;
}

/** 解析 CodeBuddy CLI --output-format json 的结果（兼容单 JSON / JSON 行 / 直接文本） */
export function parseWorkbuddyCliOutput(stdout: string): string {
    const raw = stdout.trim();
    if (!raw) throw new Error("WORKBUDDY_CLI_EMPTY_OUTPUT");
    const candidates = [raw, ...raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).reverse()];
    for (const candidate of candidates) {
        try {
            const parsed = JSON.parse(candidate) as unknown;
            const text = findText(parsed);
            if (text) return text;
        } catch {
            // try next line
        }
    }
    // CLI 输出了纯文本
    if (!raw.startsWith("{") && !raw.startsWith("[")) return raw;
    throw new Error("WORKBUDDY_CLI_INVALID_OUTPUT");
}

function dataUrlToFile(base64: string, mimeType?: string): { data: Buffer; ext: string } {
    const match = /^data:([^;,]+)?;base64,(.*)$/s.exec(base64);
    const mime = (mimeType || match?.[1] || "image/jpeg").split(";")[0].trim();
    const data = Buffer.from(match ? match[2] : base64, "base64");
    const ext = mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : mime.includes("gif") ? "gif" : "jpg";
    return { data, ext };
}

/**
 * 本机 WorkBuddy / CodeBuddy CLI（官方无头模式）AI 提供方。
 * 直接复用客户电脑上已登录的 WorkBuddy 账号与积分，无需 API Key。
 * 每次请求在临时目录 spawn `codebuddy -p ... --output-format json --max-turns 1`。
 */
export class WorkBuddyCliProvider extends BaseAIProvider {
    protected readonly providerName = "WorkBuddy CLI";
    protected readonly configuredModel: string;
    private readonly cliPath?: string;

    constructor(config?: WorkBuddyCliConfig) {
        super();
        this.configuredModel = config?.model?.trim() || "workbuddy-cli";
        this.cliPath = config?.cliPath?.trim() || undefined;
    }

    protected async complete(request: CompletionRequest): Promise<CompletionResult> {
        const cli = this.cliPath || detectWorkbuddyCli()?.path;
        if (!cli) {
            throw new Error("WORKBUDDY_CLI_NOT_FOUND: 未检测到本机 WorkBuddy / codebuddy CLI");
        }
        const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "knowdetect-workbuddy-"));
        try {
            let prompt = request.user;
            const args = [
                "-p", "",
                "--output-format", "json",
                "--max-turns", "1",
                "--append-system-prompt", request.system,
            ];
            if (request.image) {
                const { data, ext } = dataUrlToFile(request.image.base64, request.image.mimeType);
                const imagePath = path.join(tempDir, `question.${ext}`);
                await fs.writeFile(imagePath, data);
                prompt += `\n\n【本题图片】已保存到本地文件：${imagePath}\n请先使用 ViewImage 工具查看这张图片，再完成任务。`;
                args.push("--allowedTools", "Read,ViewImage", "-y");
            }
            args[1] = prompt;
            const stdout = await new Promise<string>((resolve, reject) => {
                const child = spawn(cli, args, {
                    cwd: tempDir,
                    env: { ...process.env },
                    windowsHide: true,
                    stdio: ["ignore", "pipe", "pipe"],
                });
                let out = "";
                let err = "";
                let settled = false;
                const finish = (fn: () => void) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    request.signal?.removeEventListener("abort", onAbort);
                    fn();
                };
                const timer = setTimeout(() => {
                    child.kill("SIGKILL");
                    finish(() => reject(new Error("WORKBUDDY_CLI_TIMEOUT")));
                }, 180_000);
                const onAbort = () => {
                    child.kill("SIGKILL");
                    finish(() => reject(new Error("AI_REQUEST_ABORTED")));
                };
                request.signal?.addEventListener("abort", onAbort, { once: true });
                child.stdout.on("data", (chunk: Buffer) => { out += chunk.toString("utf8"); });
                child.stderr.on("data", (chunk: Buffer) => { err += chunk.toString("utf8"); });
                child.on("error", (error) => finish(() => reject(error)));
                child.on("close", (code) => {
                    if (code !== 0) {
                        logger.warn({ code, stderr: err.slice(0, 500) }, "WorkBuddy CLI exited with error");
                        finish(() => reject(new Error(`WORKBUDDY_CLI_FAILED: exit ${code}${err ? `: ${err.slice(0, 200)}` : ""}`)));
                        return;
                    }
                    finish(() => resolve(out));
                });
            });
            const text = parseWorkbuddyCliOutput(stdout);
            return { text, model: this.configuredModel };
        } finally {
            await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
        }
    }
}

