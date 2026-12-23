import "server-only";

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface WorkBuddyCliInfo {
    path: string;
    version: string;
}

let cached: WorkBuddyCliInfo | null | undefined;

function probe(candidate: string): WorkBuddyCliInfo | null {
    if (!candidate) return null;
    try {
        const result = spawnSync(candidate, ["--version"], {
            encoding: "utf8",
            timeout: 5000,
            windowsHide: true,
            stdio: ["ignore", "pipe", "pipe"],
        });
        if (result.status !== 0) return null;
        const version = `${result.stdout || ""}${result.stderr || ""}`.trim().split(/\r?\n/)[0]?.slice(0, 80) || "unknown";
        if (!fs.existsSync(candidate) && !candidate.includes(path.sep)) return { path: candidate, version };
        return { path: candidate, version };
    } catch {
        return null;
    }
}

function walkForCli(root: string, depth: number, hits: string[]): void {
    if (depth < 0 || hits.length >= 5) return;
    let entries: fs.Dirent[];
    try {
        entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
        return;
    }
    for (const entry of entries) {
        const full = path.join(root, entry.name);
        if (entry.isFile()) {
            const name = entry.name.toLowerCase();
            if (name === "codebuddy" || name === "codebuddy.exe" || name === "codebuddy.cmd" || name === "codebuddy.bat") {
                hits.push(full);
                if (hits.length >= 5) return;
            }
            continue;
        }
        if (!entry.isDirectory()) continue;
        const lower = entry.name.toLowerCase();
        if (lower === "node_modules" || lower === ".git" || lower === "cache" || lower === "logs") continue;
        if (depth > 0 || lower.includes("workbuddy") || lower.includes("codebuddy") || lower === "cli" || lower === "bin") {
            walkForCli(full, depth - 1, hits);
        }
    }
}

function collectCandidates(): string[] {
    const home = os.homedir();
    const list: string[] = [];
    if (process.env.WORKBUDDY_CLI_PATH) list.push(process.env.WORKBUDDY_CLI_PATH);
    if (process.env.CODEBUDDY_CLI_PATH) list.push(process.env.CODEBUDDY_CLI_PATH);

    // PATH 命令名（probe 会直接执行）
    if (process.platform === "win32") {
        list.push("codebuddy.cmd", "codebuddy.exe", "codebuddy", "cbc.cmd", "cbc.exe", "cbc");
    } else {
        list.push("codebuddy", "cbc");
    }

    // 常见安装位置（WorkBuddy 桌面端自带 CLI）
    if (process.platform === "darwin") {
        list.push(
            "/Applications/WorkBuddy.app/Contents/Resources/app.asar.unpacked/cli/bin/codebuddy",
            path.join(home, "Applications/WorkBuddy.app/Contents/Resources/app.asar.unpacked/cli/bin/codebuddy"),
            "/Applications/CodeBuddy.app/Contents/Resources/app.asar.unpacked/cli/bin/codebuddy",
        );
    } else if (process.platform === "win32") {
        const bases = [
            process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "WorkBuddy"),
            process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "CodeBuddy"),
            process.env.ProgramFiles && path.join(process.env.ProgramFiles, "WorkBuddy"),
            process.env["ProgramFiles(x86)"] && path.join(process.env["ProgramFiles(x86)"], "WorkBuddy"),
            process.env.APPDATA && path.join(process.env.APPDATA, "WorkBuddy"),
        ].filter(Boolean) as string[];
        for (const base of bases) {
            for (const suffix of [
                path.join("cli", "bin", "codebuddy.exe"),
                path.join("resources", "app.asar.unpacked", "cli", "bin", "codebuddy.exe"),
                path.join("resources", "app.asar.unpacked", "cli", "bin", "codebuddy.cmd"),
            ]) {
                list.push(path.join(base, suffix));
            }
            // 版本目录/打包目录不固定时浅层搜索
            if (fs.existsSync(base)) {
                const hits: string[] = [];
                walkForCli(base, 4, hits);
                list.push(...hits);
            }
        }
    } else {
        list.push(
            "/opt/WorkBuddy/cli/bin/codebuddy",
            "/opt/workbuddy/cli/bin/codebuddy",
            path.join(home, ".workbuddy", "cli", "bin", "codebuddy"),
        );
    }
    return list;
}

/** 检测本机是否有 WorkBuddy 自带/安装的 codebuddy CLI；结果缓存 60s。 */
export function detectWorkbuddyCli(force = false): WorkBuddyCliInfo | null {
    if (!force && cached !== undefined) return cached;
    const seen = new Set<string>();
    for (const candidate of collectCandidates()) {
        if (seen.has(candidate)) continue;
        seen.add(candidate);
        const info = probe(candidate);
        if (info) {
            cached = info;
            return info;
        }
    }
    cached = null;
    return null;
}

export function resetWorkbuddyCliDetectionForTest(): void {
    cached = undefined;
}
