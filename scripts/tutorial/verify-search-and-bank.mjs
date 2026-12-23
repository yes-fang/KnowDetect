/**
 * 验证两项改动（2026-12-09）：
 *   1) 练习页两个来源按钮：从题库选题 / AI 生成新题
 *   2) 错题本搜索：打字时列表静止，点「搜索」才出结果
 *
 * 用法: BASE=http://127.0.0.1:8803 node scripts/tutorial/verify-search-and-bank.mjs
 */
import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8803";
const EMAIL = process.env.EMAIL || "admin@example.com";
const PW = process.env.PW || "Preview2026!";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2 });

// 登录
await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
await page.fill('input[name="email"]', EMAIL);
await page.fill('input[name="password"]', PW);
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes("/login"), null, { timeout: 60000 });
await page.waitForTimeout(1000);

// ── 1. 找一道有知识点的错题，进练习页 ──
const itemId = process.env.ITEM_ID || "";
if (!itemId) {
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
}

const report = {};

// 搜索静止测试：进错题本列表
await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
await page.waitForTimeout(1500);

// 找侧边栏/入口里的错题本链接
const navOk = await page.evaluate(() => {
    const links = Array.from(document.querySelectorAll("a"));
    const target = links.find((a) => /错题本|error-items/.test(a.getAttribute("href") || ""));
    if (target) { target.click(); return target.getAttribute("href"); }
    return null;
});
report.notebookLink = navOk;
await page.waitForTimeout(2500);

// 记录列表在"打字期间"的请求次数
let listRequests = 0;
page.on("request", (req) => {
    if (/\/api\/error-items\/list/.test(req.url())) listRequests += 1;
});

const searchInput = await page.$('input[placeholder*="搜索"]');
if (searchInput) {
    await searchInput.click();
    // 逐字符输入但不点搜索
    await searchInput.type("乘法", { delay: 120 });
    await page.waitForTimeout(1200);
    report.requestsWhileTyping = listRequests;

    const btn = await page.$('button:has-text("搜索")');
    report.hasSearchButton = !!btn;
    if (btn) {
        const before = listRequests;
        await btn.click();
        await page.waitForTimeout(1500);
        report.requestsAfterClick = listRequests - before;
    }
} else {
    report.searchInputFound = false;
}

// ── 2. 练习页两个按钮 ──
// 从列表第一张卡片进详情
const opened = await page.evaluate(() => {
    const link = document.querySelector('a[href^="/error-items/"]');
    if (link) { link.click(); return link.getAttribute("href"); }
    return null;
});
report.detailHref = opened;
await page.waitForTimeout(2500);

const practiceLink = await page.evaluate(() => {
    const link = Array.from(document.querySelectorAll("a")).find((a) => (a.getAttribute("href") || "").includes("/practice?id="));
    if (link) { link.click(); return link.getAttribute("href"); }
    return null;
});
report.practiceHref = practiceLink;
if (practiceLink) {
    await page.waitForTimeout(2500);
    const texts = await page.evaluate(() => Array.from(document.querySelectorAll("button")).map((b) => b.innerText.trim()));
    report.buttonsOnPractice = texts.filter((t) => t);
    const bankBtn = await page.$('button:has-text("从题库选题")');
    report.hasBankButton = !!bankBtn;
    if (bankBtn) {
        await bankBtn.click();
        await page.waitForTimeout(4000);
        const body = await page.innerText("body");
        report.bankQuestionShown = body.slice(0, 300);
        report.bankFailed = /没有这道题的同知识点|Failed|错误/.test(body);
        await page.screenshot({ path: "/tmp/appicon/verify-practice-bank.png", fullPage: true });
    }
}
await page.screenshot({ path: "/tmp/appicon/verify-search.png", fullPage: false });
console.log(JSON.stringify(report, null, 1));
await browser.close();
