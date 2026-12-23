import { chromium } from "playwright";

const BASE = "http://127.0.0.1:8803";
const PW = process.env.PW;
const BATCH = process.env.BATCH ?? "cmx34sfzf0000zn1zzhldl96w";

const browser = await chromium.launch();
const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    device_scale_factor: 2,
    is_mobile: true,
    has_touch: true,
});
const page = await ctx.newPage();

await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
await page.fill('input[name="email"]', "admin@example.com");
await page.fill('input[name="password"]', PW);
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes("/login"), null, { timeout: 60000 });
await page.waitForTimeout(1500);

// 记录接口
const calls = {};
page.on("response", async (r) => {
    const u = r.url();
    if (u.includes("/api/homework/")) {
        const key = u.replace(BASE, "").split("?")[0];
        calls[key] = r.status();
    }
});

await page.goto(`${BASE}/homework/${BATCH}`, { waitUntil: "networkidle" });
await page.waitForTimeout(2500);

const info = await page.evaluate(() => {
    const vw = innerWidth;
    const img = document.querySelector('img[alt*="原卷"]');
    const bands = [...document.querySelectorAll('button[aria-label*="题，"]')].length;
    const nav = [...document.querySelectorAll('button[aria-label*="题，"]')].filter(
        (b) => b.className.includes("h-7"),
    ).length;
    const box = img ? img.getBoundingClientRect() : null;
    return {
        vw,
        scrollW: document.documentElement.scrollWidth,
        imgLoaded: img ? img.complete && img.naturalWidth > 0 : false,
        naturalW: img ? img.naturalWidth : 0,
        naturalH: img ? img.naturalHeight : 0,
        imgBox: box ? { w: Math.round(box.width), h: Math.round(box.height) } : null,
        bandCount: bands,
        navCount: nav,
        pageBoxes: (window.__pageBoxes ?? null),
    };
});
console.log("=== 手机端批改结果页 ===");
console.log(JSON.stringify(info, null, 2));
console.log("接口:", JSON.stringify(calls));

// 叠加框位置 vs 数据库 region 对照
const check = await page.evaluate(() => {
    const img = document.querySelector('img[alt*="原卷"]');
    if (!img) return { error: "no img" };
    const box = img.getBoundingClientRect();
    const out = [];
    document.querySelectorAll('button[aria-label*="题，"]').forEach((b) => {
        if (!b.className.includes("absolute")) return;
        const r = b.getBoundingClientRect();
        out.push({
            label: b.getAttribute("aria-label"),
            topPct: +(((r.top - box.top) / box.height) * 100).toFixed(1),
            heightPct: +((r.height / box.height) * 100).toFixed(1),
        });
    });
    return { bands: out.slice(0, 8), total: out.length };
});
console.log("=== 叠加框位置（前8） ===");
console.log(JSON.stringify(check, null, 2));

await page.screenshot({ path: "/tmp/mobile-paper-1.png", fullPage: false });
// 点第 2 个框，看详情是否切换
const bands = await page.$$('button[aria-label*="题，"].absolute');
if (bands.length > 1) {
    await bands[1].click();
    await page.waitForTimeout(600);
}
const after = await page.evaluate(() => {
    const t = document.body.innerText;
    const m = t.match(/当前第\s*(\d+)\s*题/);
    return { current: m ? m[1] : null, hasDetail: t.includes("正确答案") || t.includes("知道答案") };
});
console.log("=== 点框后 ===", JSON.stringify(after));
await page.screenshot({ path: "/tmp/mobile-paper-2.png", fullPage: true });

// 桌面端不受影响
const desktop = await browser.newPage({ viewport: { width: 1280, height: 900 } });
await desktop.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
await desktop.fill('input[name="email"]', "admin@example.com");
await desktop.fill('input[name="password"]', PW);
await desktop.click('button[type="submit"]');
await desktop.waitForFunction(() => !location.pathname.includes("/login"), null, { timeout: 60000 });
await desktop.waitForTimeout(800);
await desktop.goto(`${BASE}/homework/${BATCH}`, { waitUntil: "networkidle" });
await desktop.waitForTimeout(1500);
const d = await desktop.evaluate(() => ({
    paperVisible: !!document.querySelector('img[alt*="原卷"]') && document.querySelector('img[alt*="原卷"]').getBoundingClientRect().width > 0,
    listVisible: !!document.querySelector('a[href^="/error-items/"], [data-item-list]') || document.body.innerText.includes("全部"),
    scrollW: document.documentElement.scrollWidth,
    vw: innerWidth,
}));
console.log("=== 桌面端 ===", JSON.stringify(d));
await browser.close();