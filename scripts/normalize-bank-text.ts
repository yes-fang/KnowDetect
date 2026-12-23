/**
 * 存量题目文本规范化（一次性脚本，可重复执行）
 *
 * 用途：把已经入库的 questionText 按 normalizeBankQuestionText 重排——
 *   ① 同一行里的 A/B/C/D 拆成每项一行
 *   ② 空括号 → （　　），下划线统一 4 个
 *   ③ 「（图：…）」→ [图1]
 *
 * 安全：
 *   - 只改 questionText，不动答案/解析/配图/标签；
 *   - 只写「规范化后确实不同」的行；
 *   - 执行前自动备份数据库（.bak-normalize-<时间戳>）；
 *   - --dry 只看统计不写库。
 *
 * 用法：
 *   npx tsx scripts/normalize-bank-text.ts --dry
 *   npx tsx scripts/normalize-bank-text.ts
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { prisma } from "@/lib/prisma";
import { normalizeBankQuestionText } from "@/lib/ai/bank-page";

const DB = "/path/to/knowdetect-app/data/knowdetect.db";
const dry = process.argv.includes("--dry");

function backup(): string {
    const stamp = new Date().toISOString().replace(/[-:T.]/g, "").slice(0, 14);
    const target = `${DB}.bak-normalize-${stamp}`;
    execFileSync("cp", [DB, target]);
    if (!existsSync(target)) throw new Error(`备份失败：${target}`);
    return target;
}

async function main() {
    const rows = await prisma.bankQuestion.findMany({ select: { id: true, questionText: true } });
    const changes: { id: string; before: string; after: string }[] = [];
    for (const row of rows) {
        const after = normalizeBankQuestionText(row.questionText ?? "");
        if (after && after !== (row.questionText ?? "")) {
            changes.push({ id: row.id, before: row.questionText ?? "", after });
        }
    }
    console.log(`总数 ${rows.length}，需要重排 ${changes.length}`);
    for (const c of changes.slice(0, 3)) {
        console.log("\n--- 样例 ---");
        console.log("[前]", c.before.slice(0, 160).replace(/\n/g, " ⏎ "));
        console.log("[后]", c.after.slice(0, 160).replace(/\n/g, " ⏎ "));
    }
    if (dry) {
        console.log("\n--dry：未写库");
        return;
    }
    if (changes.length === 0) return;

    const bak = backup();
    console.log(`数据库已备份：${bak}`);

    let done = 0;
    for (const c of changes) {
        await prisma.bankQuestion.update({
            where: { id: c.id },
            data: { questionText: c.after, updatedAt: new Date() },
        });
        done += 1;
        if (done % 200 === 0) console.log(`  已更新 ${done}/${changes.length}`);
    }
    console.log(`完成：更新 ${done} 条`);
}

main()
    .catch((error) => {
        console.error("失败：", error);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
