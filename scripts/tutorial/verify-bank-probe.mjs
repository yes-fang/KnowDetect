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
console.log("登录后 URL:", page.url());

// 找一个错题详情 → 练习页
await page.goto(`${BASE}/`, { waitUntil: "networkidle" });
await page.waitForTimeout(2000);
const practiceHref = await page.evaluate(() => {
    const links = Array.from(document.querySelectorAll("a"));
    const target = links.find((a) => (a.getAttribute("href") || "").includes("/practice?id="));
    if (target) { target.click(); return target.getAttribute("href"); }
    return null;
});
console.log("练习页链接:", practiceHref);
if (!practiceHref) {
    // 首页可能没有直达，先进错题列表
    await page.goto(`${BASE}/error-items`, { waitUntil: "networkidle" });
    await page.waitForTimeout(2000);
    console.log("错题列表页 URL:", page.url());
    await page.screenshot({ path: "/tmp/appicon/verify-step1.png" });
} else {
    await page.waitForTimeout(2500);
    const btns = await page.evaluate(() => Array.from(document.querySelectorAll("button")).map((b) => b.innerText.trim()).filter(Boolean));
    console.log("练习页按钮:", JSON.stringify(btns));
    await page.screenshot({ path: "/tmp/appicon/verify-practice-buttons.png" });
}
await browser.close();