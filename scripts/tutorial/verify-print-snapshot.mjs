import { chromium } from "playwright";

/**
 * A+B 验证：
 * A. 打印单快照 → 上传时按快照清单批改（不再用上传当天重算）
 * B. 宽松识别 → 清单外的题也会被抄出来（q=0 + t）
 *
 * 用真实照片（用户 12/12 那张 5 题复习单）跑一次真实批改。
 */

const BASE = "http://127.0.0.1:8801";
const PW = process.env.PW;
const IMAGE = "/tmp/sheet-cmxjxtb.jpg";

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();

await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
await page.waitForTimeout(1500);
await page.fill('input[name="email"]', "admin@example.com");
await page.fill('input[name="password"]', PW);
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes("/login"), null, { timeout: 60000 });
await page.waitForTimeout(1500);

// 1) 打印数据 + 建快照
const printData = await page.evaluate(async () => {
    const res = await fetch("/api/review/knowledge/print?quota=5");
    return res.ok ? await res.json() : { error: res.status };
});
const blocks = printData.items ?? [];
const questions = blocks.flatMap((block) =>
    block.questions.map((question) => ({ id: question.id, knowledgePoint: block.knowledgePoint })),
);
console.log("1) 打印数据：", blocks.length, "个知识点 /", questions.length, "道题");
console.log("   知识点：", blocks.map((b) => `${b.knowledgePoint}(${b.questions.length})`).join(", "));

const snap = await page.evaluate(async (qs) => {
    const res = await fetch("/api/review/knowledge/print/snapshot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quota: 5, questions: qs }),
    });
    return res.ok ? await res.json() : { error: res.status, body: await res.text() };
}, questions);
console.log("2) 快照：", JSON.stringify(snap));

// 2) 用真实照片 + 快照 id 批改
const b64 = await (await import("node:fs/promises")).readFile(IMAGE, { encoding: "base64" });
const grade = await page.evaluate(
    async ({ imageBase64, printSheetId }) => {
        const res = await fetch("/api/review/knowledge/grade-sheet", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ imageBase64, mimeType: "image/jpeg", quota: 5, printSheetId }),
        });
        const text = await res.text();
        try {
            return { status: res.status, body: JSON.parse(text) };
        } catch {
            return { status: res.status, raw: text.slice(0, 300) };
        }
    },
    { imageBase64: b64, printSheetId: snap.printSheetId },
);

const results = grade.body?.results ?? [];
console.log("3) 批改结果：", grade.status, "题数 =", results.length, "| sheetId =", grade.body?.sheetId);
results.forEach((r) => {
    console.log(
        `   [${r.label}] ${r.knowledgePoint} | 学生答=${JSON.stringify(r.studentAnswer)} | 对=${r.correct} | 存疑=${r.uncertain} | ${r.reason ?? ""}`,
    );
});

// 3) 断言
const checks = {
    "快照已生成": Boolean(snap.printSheetId),
    "快照题数=打印题数": snap.count === questions.length,
    "批改题数>=快照题数": results.length >= questions.length,
    "无 0 题": results.length > 0,
};
console.log("\n=== 断言 ===");
for (const [key, value] of Object.entries(checks)) console.log(` ${value ? "✅" : "❌"} ${key}`);

await browser.close();