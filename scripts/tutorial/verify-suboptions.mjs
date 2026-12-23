import { chromium } from "playwright";

const BASE = process.env.BASE || "http://127.0.0.1:8803";
const EMAIL = process.env.EMAIL || "admin@example.com";
const PW = process.env.PW || "Preview2026!";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 1600 } });

await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
await page.fill('input[name="email"]', EMAIL);
await page.fill('input[name="password"]', PW);
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes("/login"), null, { timeout: 60000 });

await page.goto(`${BASE}/review/print`, { waitUntil: "networkidle" });
await page.waitForTimeout(2500);

const report = await page.evaluate(() => {
    const text = document.body.innerText;
    const out = { hasKm37XJ: text.includes("气球探究空气"), checks: [] };

    // 找所有「小题带选项」的形态：检查 A 是否排在小问之后、下一个小问之前
    const questions = Array.from(document.querySelectorAll("div.mb-2"));
    for (const q of questions) {
        const t = q.innerText.replace(/\s+/g, " ");
        if (!/[(（]\d[)）]/.test(t)) continue; // 没有小问
        const opts = ["A.", "B.", "C.", "D."].filter((l) => t.includes(l));
        if (opts.length === 0) continue;
        const posFirstSub = t.search(/[(（]\d[)）]/);
        const posA = t.indexOf("A.");
        const posSecondSub = t.search(/[(（]2[)）]/);
        out.checks.push({
            head: t.slice(0, 60),
            opts: opts.join(""),
            aAfterFirstSub: posA > posFirstSub,
            aBeforeSecondSub: posSecondSub < 0 ? null : posA < posSecondSub,
            snippet: t.slice(Math.max(0, posFirstSub - 10), posFirstSub + 160),
        });
    }
    return out;
});

console.log(JSON.stringify(report, null, 1));
await page.screenshot({ path: "/tmp/print-suboptions-verify.png", fullPage: true });
await browser.close();
