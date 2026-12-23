import { chromium } from "playwright";
const BASE = "http://127.0.0.1:8803";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 430, height: 932 } });
await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
await page.fill('input[name="email"]', "admin@example.com");
await page.fill('input[name="password"]', "Preview2026!");
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes("/login"), null, { timeout: 60000 });
await page.waitForTimeout(800);

// 拦截接口
let captured = {};
page.on("response", async (r) => {
    if (r.url().includes("/api/practice/bank-similar")) {
        captured.status = r.status();
        try { captured.body = (await r.text()).slice(0, 300); } catch {}
    }
});

await page.goto(`${BASE}/practice?id=cmwnjagyg000fi7ot9yxkhpgr`, { waitUntil: "networkidle" });
await page.waitForTimeout(2000);
const bb = await page.$('button:has-text("从题库选题")');
if (bb) {
    await bb.click();
    await page.waitForTimeout(5000);
}
console.log("接口响应:", JSON.stringify(captured, null, 1));

// 再测一道知识点正确的数学题（乘法）
await page.goto(`${BASE}/practice?id=cmwnjagyg000fi7ot9yxkhpgr`, { waitUntil: "networkidle" });
await browser.close();