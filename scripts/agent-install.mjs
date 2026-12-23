#!/usr/bin/env node
/**
 * 给 WorkBuddy / 其他 AI Agent 的一键安装与更新脚本。
 * 只执行本地安装、迁移和构建；不会覆盖 data/ 与 config/。
 *
 * 用法：
 *   node scripts/agent-install.mjs            # 首次安装
 *   node scripts/agent-install.mjs --update   # 拉取代码后更新（先自行 git pull）
 */
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const update = process.argv.includes("--update");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const isWin = process.platform === "win32";

function run(cmd, args, opts = {}) {
    console.log(`\n==> ${cmd} ${args.join(" ")}`);
    const result = spawnSync(cmd, args, {
        cwd: root,
        stdio: "inherit",
        shell: isWin,
        env: process.env,
        ...opts,
    });
    if (result.status !== 0) process.exit(result.status ?? 1);
}

function ensureEnv() {
    const envPath = path.join(root, ".env");
    const examplePath = path.join(root, ".env.example");
    if (!fs.existsSync(envPath) && fs.existsSync(examplePath)) {
        let content = fs.readFileSync(examplePath, "utf8");
        const secret = crypto.randomBytes(32).toString("base64");
        content = content.replace(/^NEXTAUTH_SECRET=.*$/m, `NEXTAUTH_SECRET="${secret}"`);
        fs.writeFileSync(envPath, content, { mode: 0o600 });
        console.log("已从 .env.example 生成 .env 并随机设置 NEXTAUTH_SECRET");
    }
}

ensureEnv();
if (!update) {
    console.log("首次安装：保留已有 data/ 与 config/；如需更新请用 --update");
} else {
    console.log("更新模式：保留 data/ 与 config/，仅更新依赖、数据库迁移与构建");
}
const npx = isWin ? "npx.cmd" : "npx";
run("npm", ["ci"]);
run(npx, ["prisma", "generate"]);
run(npx, ["prisma", "migrate", "deploy"]);
run("npm", ["run", "build"]);
console.log("\n完成。启动：npm start（默认 http://localhost:3000）");
console.log("首次打开登录后会自动进入引导页；若本机已登录 WorkBuddy 并带 codebuddy CLI，将自动检测并使用其内置模型与积分。");
