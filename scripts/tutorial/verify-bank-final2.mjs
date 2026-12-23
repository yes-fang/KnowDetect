import { chromium } from "playwright";
const BASE = "http://127.0.0.1:8803";
const PW = process.env.PW;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 430, height: 932 } });
await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
await page.fill('input[name="email"]', "admin@example.com");
await page.fill('input[name="password"]', PW);
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes("/login"), null, { timeout: 60000 });
await page.waitForTimeout(800);

let cap = {};
page.on("response", async (r) => {
    if (r.url().includes("/api/practice/bank-similar")) {
        cap.status = r.status();
        try { cap.body = (await r.text()).slice(0, 500); } catch {}
    }
});

await page.goto(`${BASE}/practice?id=cmwnjagyg000fi7ot9yxkhpgr`, { waitUntil: "networkidle" });
await page.waitForTimeout(2000);
const btns = await page.evaluate(() => Array.from(document.querySelectorAll("button")).map(b => b.innerText.trim()).filter(Boolean));
console.log("练习页按钮:", JSON.stringify(btns));
const bb = await page.$('button:has-text("从题库选题")');
await bb.click();
await page.waitForTimeout(5000);
console.log("接口:", JSON.stringify(cap));
const body = await page.innerText("body");
console.log("=== 出题后页面 ===");
console.log(body.replace(/\n{2,}/g, "\n").slice(0, 500));
await page.screenshot({ path: "/tmp/appicon/FINAL-bank.png", fullPage: true });
await browser.close();