import "server-only";

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export interface WorkBuddyCliInfo {
    /** CLI 入口（桌面版通常是 resources/app.asar.unpacked/cli/bin/codebuddy 无扩展名 JS 脚本） */
    path: string;
    version: string;
    /** 入口是 Node 脚本时需要用 node 启动（Windows 桌面版没有 codebuddy.exe） */
    useNode: boolean;
}

let cached: WorkBuddyCliInfo | null | undefined;

function isBareCommand(candidate: string): boolean {
    return !candidate.includes("/") && !candidate.includes("\\");
}

function isScriptEntry(candidate: string): boolean {
    if (isBareCommand(candidate)) return false;
    const ext = path.extname(candidate).toLowerCase();
    if (ext === ".exe" || ext === ".cmd" || ext === ".bat") return false;
    if (ext === ".js" || ext === ".cjs" || ext === ".mjs") return true;
    if (ext) return false;
    try {
        const fd = fs.openSync(candidate, "r");
        const buffer = Buffer.alloc(256);
        const bytes = fs.readSync(fd, buffer, 0, 256, 0);
        fs.closeSync(fd);
        const head = buffer.subarray(0, bytes).toString("utf8");
        return head.startsWith("#!") || head.includes("require(") || head.includes("process.argv") || head.includes("import ");
    } catch {
        return false;
    }
}

function runProbe(command: string, args: string[], shell: boolean): { version: string } | null {
    try {
        const result = spawnSync(command, args, {
            encoding: "utf8",
            timeout: 8000,
            windowsHide: true,
            shell,
            stdio: ["ignore", "pipe", "pipe"],
        });
        if (result.status !== 0) return null;
        const version = `${result.stdout || ""}${result.stderr || ""}`.trim().split(/\r?\n/)[0]?.slice(0, 80) || "unknown";
        return { version };
    } catch {
        return null;
    }
}

/** 解析一个 CLI 入口：桌面版无扩展名脚本用当前 Node 运行，Windows .cmd 走 shell，其余直接执行 */
export function resolveWorkbuddyCliEntry(candidate: string): WorkBuddyCliInfo | null {
    if (!candidate) return null;
    const hasSep = candidate.includes("/") || candidate.includes("\\");
    if (hasSep && !fs.existsSync(candidate)) return null;

    const directShell = process.platform === "win32" && /\.(cmd|bat)$/i.test(candidate);
    if (isScriptEntry(candidate)) {
        const viaNode = runProbe(process.execPath, [candidate, "--version"], false);
        if (viaNode) return { path: candidate, version: viaNode.version, useNode: true };
        const direct = runProbe(candidate, ["--version"], directShell);
        if (direct) return { path: candidate, version: direct.version, useNode: false };
        return null;
    }

    const direct = runProbe(candidate, ["--version"], directShell);
    if (direct) return { path: candidate, version: direct.version, useNode: false };
    if (hasSep) {
        const viaNode = runProbe(process.execPath, [candidate, "--version"], false);
        if (viaNode) return { path: candidate, version: viaNode.version, useNode: true };
    }
    return null;
}

function walkForCli(root: string, depth: number, hits: string[]): void {
    if (depth < 0 || hits.length >= 8) return;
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
            if (name === "codebuddy" || name === "codebuddy.js" || name === "codebuddy.exe" || name === "codebuddy.cmd" || name === "codebuddy.bat") {
                hits.push(full);
                if (hits.length >= 8) return;
            }
            continue;
        }
        if (!entry.isDirectory()) continue;
        const lower = entry.name.toLowerCase();
        if (lower === "node_modules" || lower === ".git" || lower === "cache" || lower === "logs" || lower === "locales") continue;
        walkForCli(full, depth - 1, hits);
    }
}

function addCliLayouts(base: string, list: string[]): void {
    const layouts = [
        ["resources", "app.asar.unpacked", "cli", "bin", "codebuddy"],
        ["resources", "app.asar.unpacked", "cli", "bin", "codebuddy.exe"],
        ["resources", "app.asar.unpacked", "cli", "bin", "codebuddy.js"],
        ["Resources", "app.asar.unpacked", "cli", "bin", "codebuddy"],
        ["Contents", "Resources", "app.asar.unpacked", "cli", "bin", "codebuddy"],
        ["cli", "bin", "codebuddy"],
    ];
    for (const layout of layouts) list.push(path.join(base, ...layout));
    // WorkBuddy 5.12.3+ Windows 可能把 payload 放到 versions/<version>/ 下
    try {
        const versions = fs.readdirSync(path.join(base, "versions"), { withFileTypes: true }).filter((e) => e.isDirectory());
        for (const version of versions) {
            for (const layout of layouts.slice(0, 3)) {
                list.push(path.join(base, "versions", version.name, ...layout));
            }
        }
    } catch {
        // versions 目录不存在时忽略
    }
    if (fs.existsSync(base)) {
        const hits: string[] = [];
        walkForCli(base, 6, hits);
        list.push(...hits);
    }
}

function collectCandidates(): string[] {
    const home = os.homedir();
    const list: string[] = [];
    for (const envKey of ["WORKBUDDY_CLI_PATH", "CODEBUDDY_CLI_PATH", "WORKBUDDY_BIN", "CODEBUDDY_BIN"]) {
        if (process.env[envKey]) list.push(process.env[envKey]!);
    }

    if (process.platform === "win32") {
        list.push("codebuddy.exe", "codebuddy.cmd", "codebuddy", "cbc.exe", "cbc.cmd", "cbc");
    } else {
        list.push("codebuddy", "cbc");
    }

    if (process.platform === "darwin") {
        const apps = ["WorkBuddy.app", "WorkBuddy AI.app", "CodeBuddy.app"];
        for (const root of ["/Applications", path.join(home, "Applications")]) {
            for (const app of apps) {
                const base = path.join(root, app);
                list.push(path.join(base, "Contents", "Resources", "app.asar.unpacked", "cli", "bin", "codebuddy"));
                if (fs.existsSync(base)) {
                    const hits: string[] = [];
                    walkForCli(base, 6, hits);
                    list.push(...hits);
                }
            }
        }
    } else if (process.platform === "win32") {
        const bases = [
            process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "WorkBuddy"),
            process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "WorkBuddy AI"),
            process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "WorkBuddyAI"),
            process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "CodeBuddy"),
            process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "WorkBuddy"),
            process.env.APPDATA && path.join(process.env.APPDATA, "WorkBuddy"),
            process.env.ProgramFiles && path.join(process.env.ProgramFiles, "WorkBuddy"),
            process.env.ProgramFiles && path.join(process.env.ProgramFiles, "WorkBuddy AI"),
            process.env.ProgramFiles && path.join(process.env.ProgramFiles, "WorkBuddyAI"),
            process.env.ProgramFiles && path.join(process.env.ProgramFiles, "CodeBuddy"),
            process.env["ProgramFiles(x86)"] && path.join(process.env["ProgramFiles(x86)"], "WorkBuddy"),
            process.env["ProgramFiles(x86)"] && path.join(process.env["ProgramFiles(x86)"], "CodeBuddy"),
        ].filter(Boolean) as string[];
        for (const base of bases) addCliLayouts(base, list);
    } else {
        for (const base of ["/opt/WorkBuddy", "/opt/WorkBuddy AI", "/opt/workbuddy", "/opt/codebuddy", path.join(home, ".workbuddy"), path.join(home, ".codebuddy")]) {
            addCliLayouts(base, list);
        }
    }
    return list;
}

/** 检测本机是否有 WorkBuddy 自带/安装的 codebuddy CLI */
export function detectWorkbuddyCli(force = false): WorkBuddyCliInfo | null {
    if (!force && cached !== undefined) return cached;
    const seen = new Set<string>();
    for (const candidate of collectCandidates()) {
        if (seen.has(candidate)) continue;
        seen.add(candidate);
        const info = resolveWorkbuddyCliEntry(candidate);
        if (info) {
            cached = info;
            return info;
        }
    }
    cached = null;
    return null;
}

/** 用户显式配置了 cliPath 时优先用它（路径或命令名）；找不到时回退自动检测 */
export function resolveWorkbuddyCli(cliPath?: string): WorkBuddyCliInfo | null {
    if (cliPath?.trim()) {
        const explicit = resolveWorkbuddyCliEntry(cliPath.trim());
        if (explicit) return explicit;
    }
    return detectWorkbuddyCli();
}

export function resetWorkbuddyCliDetectionForTest(): void {
    cached = undefined;
}
