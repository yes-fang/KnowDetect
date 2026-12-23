import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveWorkbuddyCliEntry } from "@/lib/ai/workbuddy-cli";

const dirs: string[] = [];

function makeTempCli(content: string): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wb-cli-test-"));
    dirs.push(dir);
    const file = path.join(dir, "codebuddy");
    fs.writeFileSync(file, content, { mode: 0o755 });
    return file;
}

afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("resolveWorkbuddyCliEntry", () => {
    it("能识别 WorkBuddy 桌面版无扩展名的 Node 脚本入口", () => {
        const file = makeTempCli('#!/usr/bin/env node\nif (process.argv.includes("--version")) console.log("WorkBuddy CLI 2.176.0");\n');

        expect(resolveWorkbuddyCliEntry(file)).toEqual({
            path: file,
            version: "WorkBuddy CLI 2.176.0",
            useNode: true,
        });
    });

    it("不存在的路径返回 null", () => {
        expect(resolveWorkbuddyCliEntry(path.join(os.tmpdir(), "not-exist-codebuddy"))).toBeNull();
    });
});
