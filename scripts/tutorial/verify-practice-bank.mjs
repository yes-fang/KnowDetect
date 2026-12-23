import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8803";
const EMAIL = process.env.EMAIL || "admin@example.com";
const PW = "Preview2026!";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 430, height: 932 } });

await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
await page.fill('input[name="email"]', EMAIL);
await page.fill('input[name="password"]', PW);
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes("/login"), null, { timeout: 60000 });
await page.waitForTimeout(1200);

// 直接进错题列表
await page.goto(`${BASE}/error-items`, { waitUntil: "networkidle" });
await page.waitForTimeout(2500);
console.log("列表页 URL:", page.url());

// 记录列表请求数
let listRequests = 0;
page.on("request", (req) => { if (/\/api\/error-items\/list/.test(req.url())) listRequests += 1; });

const input = await page.$('input[placeholder*="搜索"]');
if (input) {
    await input.click();
    await input.type("乘法", { delay: 150 });
    await page.waitForTimeout(1500);
    const during = listRequests;
    const btn = await page.$('button:has-text("搜索")');
    if (btn) { await btn.click(); await page.waitForTimeout(2000); }
    await page.screenshot({ path: "/tmp/appicon/verify-search-result.png" });
    console.log(JSON.stringify({ reqWhileTyping: during, reqAfterClick: listRequests - during, hasSearchBtn: !!btn }));
} else {
    console.log("未找到搜索框");
}

// 进第一道错题详情
const first = await page.evaluate(() => {
    const a = document.querySelector('a[href^="/error-items/"]');
    if (a) { a.click(); return a.getAttribute("href"); }
    return null;
});
console.log("详情:", first);
await page.waitForTimeout(2500);

// 找练习入口
const href = await page.evaluate(() => {
    const a = Array.from(document.querySelectorAll("a")).find((x) => (x.getAttribute("href") || "").includes("/practice?id="));
    if (a) { a.click(); return a.getAttribute("href"); }
    return null;
});
console.log("练习页:", href);
await page.waitForTimeout(2000);

const btns = await page.evaluate(() => Array.from(document.querySelectorAll("button")).map((b) => b.innerText.trim()).filter(Boolean));
console.log("练习页按钮:", JSON.stringify(btns));
await page.screenshot({ path: "/tmp/appicon/verify-practice-buttons.png" });

// 点「从题库选题」
const bankBtn = await page.$('button:has-text("从题库选题")');
if (bankBtn) {
    await bankBtn.click();
    await page.waitForTimeout(5000);
    const bodyText = (await page.innerText("body")).slice(0, 600);
    console.log("=== 点击后内容 ===");
    console.log(bodyText);
    const failed = /没有这道题|Failed|错误|Error/.test(bodyText);
    console.log("题库选题失败?", failed);
    await page.screenshot({ path: "/tmp/appicon/verify-bank-result.png" });
}
await browser.close();