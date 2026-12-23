import { chromium } from "playwright";
const BASE = "http://127.0.0.1:8803";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 430, height: 932 } });

await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
await page.fill('input[name="email"]', "admin@example.com");
await page.fill('input[name="password"]', "Preview2026!");
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes("/login"), null, { timeout: 60000 });
await page.waitForTimeout(1000);

// 进 notebooks 列表 → 数学错题本
await page.goto(`${BASE}/notebooks`, { waitUntil: "networkidle" });
await page.waitForTimeout(2000);
const book = await page.evaluate(() => {
    const a = Array.from(document.querySelectorAll('a[href^="/error-items/"]'))[0];
    if (a) { a.click(); return a.getAttribute("href"); }
    return null;
});
console.log("错题本:", book, "→", page.url());
await page.waitForTimeout(2500);

// 搜索静止测试
let reqs = 0;
page.on("request", (r) => { if (/\/api\/error-items\/list/.test(r.url())) reqs += 1; });
const input = await page.$('input[placeholder*="搜索"]');
console.log("搜索框找到:", !!input);
if (input) {
    await input.click();
    await input.type("乘法", { delay: 150 });
    await page.waitForTimeout(1800);
    const during = reqs;
    const btn = await page.$('button:has-text("搜索")');
    console.log("搜索按钮:", !!btn);
    if (btn) { await btn.click(); await page.waitForTimeout(2000); }
    console.log(JSON.stringify({ 打字期间请求: during, 点搜索后请求: reqs - during }));
    await page.screenshot({ path: "/tmp/appicon/verify-search-result.png", fullPage: true });
}

// 进第一道错题
const d = await page.evaluate(() => {
    const a = document.querySelector('a[href^="/error-items/"]');
    if (a) { a.click(); return a.getAttribute("href"); }
    return null;
});
console.log("详情:", d, "→", page.url());
await page.waitForTimeout(2500);
const prac = await page.evaluate(() => {
    const a = Array.from(document.querySelectorAll("a")).find((x) => (x.getAttribute("href") || "").includes("/practice?id="));
    if (a) { a.click(); return a.getAttribute("href"); }
    return null;
});
console.log("练习页:", prac);
await page.waitForTimeout(2500);
const btns = await page.evaluate(() => Array.from(document.querySelectorAll("button")).map((b) => b.innerText.trim()).filter(Boolean));
console.log("练习页按钮:", JSON.stringify(btns));
await page.screenshot({ path: "/tmp/appicon/verify-practice-buttons.png" });

const bb = await page.$('button:has-text("从题库选题")');
if (bb) {
    await bb.click();
    await page.waitForTimeout(5000);
    const t = await page.innerText("body");
    console.log("=== 点击从题库选题后 ===");
    console.log(t.slice(0, 500));
    await page.screenshot({ path: "/tmp/appicon/verify-bank-result.png", fullPage: true });
}
await browser.close();