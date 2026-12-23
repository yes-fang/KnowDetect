/**
 * 验证复习打印页的表格渲染（GVE55F 场景）：
 *   表格必须是一整块、5 列、第一列不被压成竖排。
 * 用法: BASE=http://127.0.0.1:8803 PW=... node scripts/tutorial/verify-print-table.mjs
 */
import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8803";
const EMAIL = process.env.EMAIL || "admin@example.com";
const PW = process.env.PW || "Preview2026!";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 1600 } });

// 登录
await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
await page.fill('input[name="email"]', EMAIL);
await page.fill('input[name="password"]', PW);
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes("/login"), null, { timeout: 60000 });
await page.waitForTimeout(800);

// 打开复习打印页
await page.goto(`${BASE}/review/print`, { waitUntil: "networkidle" });
await page.waitForTimeout(2500);

const report = await page.evaluate(() => {
    const tables = Array.from(document.querySelectorAll("table"));
    return {
        tableCount: tables.length,
        pageText: document.body.innerText.slice(0, 200),
        tables: tables.map((t) => {
            const firstCell = t.querySelector("th, td");
            const firstRow = t.querySelector("tr");
            const rect = t.getBoundingClientRect();
            // 逐字竖排的判据：单元格高度远大于行高（正常单行约 20~26px）
            const rows = Array.from(t.querySelectorAll("tr")).map((tr) => {
                const td = tr.querySelector("th, td");
                return td ? { text: td.innerText.trim().slice(0, 12), h: Math.round(td.getBoundingClientRect().height), w: Math.round(td.getBoundingClientRect().width) } : null;
            });
            return {
                width: Math.round(rect.width),
                cols: firstRow ? firstRow.querySelectorAll("th, td").length : 0,
                rows: rows.filter(Boolean),
                maxCellHeight: Math.max(0, ...rows.filter(Boolean).map((r) => r.h)),
                firstCellText: firstCell?.innerText.trim().slice(0, 20) ?? "",
            };
        }),
    };
});

console.log(JSON.stringify(report, null, 1));
await page.screenshot({ path: "/tmp/print-table-verify.png", fullPage: true });
await browser.close();
