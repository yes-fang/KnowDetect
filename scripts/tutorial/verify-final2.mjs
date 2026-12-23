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

await page.goto(`${BASE}/notebooks`, { waitUntil: "networkidle" });
await page.waitForTimeout(2000);

// 点「数学」卡片
const clicked = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll("*")).filter(e => e.children.length <= 3 && /数学/.test(e.textContent || "") && /77/.test(e.textContent || ""));
    const card = els.find(e => e.closest("[role=button],button,a,div[class*=cursor]"));
    const target = els[els.length - 1];
    if (target) { target.click(); return target.tagName + ":" + (target.textContent||"").slice(0,20); }
    return null;
});
console.log("点击数学卡片:", clicked);
await page.waitForTimeout(3000);
console.log("URL:", page.url());

// 搜索测试
let reqs = 0;
page.on("request", (r) => { if (/\/api\/error-items\//.test(r.url()) && !/detail/.test(r.url())) reqs += 1; });
const input = await page.$('input[placeholder*="搜索"]');
console.log("搜索框:", !!input);
if (input) {
    await input.click();
    await input.type("乘法", { delay: 150 });
    await page.waitForTimeout(1800);
    const during = reqs;
    const btn = await page.$('button:has-text("搜索")');
    if (btn) { await btn.click(); await page.waitForTimeout(2000); }
    console.log(JSON.stringify({ 打字请求: during, 点搜索请求: reqs - during, 有搜索按钮: !!btn }));
    await page.screenshot({ path: "/tmp/appicon/verify-search-final.png", fullPage: true });
}

// 进第一道题
const d = await page.evaluate(() => {
    const a = document.querySelector('a[href*="/error-items/"]');
    if (a) { a.click(); return a.getAttribute("href"); }
    return null;
});
console.log("详情链接:", d, "URL:", page.url());
await page.waitForTimeout(2500);
const prac = await page.evaluate(() => {
    const a = Array.from(document.querySelectorAll("a")).find(x => (x.getAttribute("href")||"").includes("/practice"));
    if (a) { a.click(); return a.getAttribute("href"); }
    return null;
});
console.log("练习页:", prac);
await page.waitForTimeout(2500);
const btns = await page.evaluate(() => Array.from(document.querySelectorAll("button")).map(b => b.innerText.trim()).filter(Boolean));
console.log("练习按钮:", JSON.stringify(btns));
await page.screenshot({ path: "/tmp/appicon/verify-practice-final.png" });
const bb = await page.$('button:has-text("从题库选题")');
console.log("有从题库选题按钮:", !!bb);
if (bb) {
    await bb.click();
    await page.waitForTimeout(6000);
    console.log("=== 出题结果 ===");
    console.log((await page.innerText("body")).slice(0, 600));
    await page.screenshot({ path: "/tmp/appicon/verify-bank-final.png", fullPage: true });
}
await browser.close();