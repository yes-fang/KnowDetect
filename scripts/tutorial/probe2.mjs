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

for (const path of ["/notebooks", "/error-items"]) {
    await page.goto(`${BASE}${path}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(2000);
    console.log(`\n=== ${path} (${page.url()}) ===`);
    console.log("BODY:", (await page.innerText("body")).replace(/\n+/g, " ").slice(0, 300));
    const links = await page.evaluate(() => Array.from(document.querySelectorAll("a")).map(a => a.getAttribute("href")).filter(h => h && !h.startsWith("/admin") && !h.startsWith("/import") && !h.startsWith("/bank") && !h.startsWith("/exams") && !h.startsWith("/review") && !h.startsWith("/kp") && !h.startsWith("/handouts") && !h.startsWith("/stats") && !h.startsWith("/homework")));
    console.log("业务链接:", JSON.stringify([...new Set(links)].slice(0, 20)));
}
await browser.close();