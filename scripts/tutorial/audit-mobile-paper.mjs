import { chromium } from "playwright";

const BASE = "http://127.0.0.1:8803";
const PW = process.env.PW;
const BATCH = process.env.BATCH ?? "cmx34sfzf000591f8agpccjsp";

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
await page.waitForTimeout(1200);
await page.goto(`${BASE}/homework/${BATCH}`, { waitUntil: "networkidle" });
await page.waitForTimeout(2000);

const audit = await page.evaluate(() => {
    const vw = innerWidth;
    const out = { vw, scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight };
    const wide = [];
    document.querySelectorAll("main *").forEach((el) => {
        const r = el.getBoundingClientRect();
        if (!r.width) return;
        if (r.right > vw + 1 || r.left < -1) wide.push({ tag: el.tagName.toLowerCase(), cls: String(el.className).slice(0, 60), left: Math.round(r.left), right: Math.round(r.right) });
    });
    out.overflowCount = wide.length;
    out.overflowEls = wide.slice(0, 5);
    const small = [];
    document.querySelectorAll("main button, main a, main [role=button]").forEach((el) => {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) return;
        if (r.height < 32 || r.width < 32) small.push({ txt: (el.innerText || el.getAttribute("aria-label") || "").trim().slice(0, 16), w: Math.round(r.width), h: Math.round(r.height) });
    });
    out.smallCount = small.length;
    out.small = small.slice(0, 8);
    let tiny = 0;
    const tinySample = [];
    document.querySelectorAll("main *").forEach((el) => {
        if (el.children.length || !(el.textContent || "").trim()) return;
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (fs > 0 && fs < 12) { tiny++; if (tinySample.length < 5) tinySample.push({ fs, txt: el.textContent.trim().slice(0, 20) }); }
    });
    out.tinyFonts = tiny;
    out.tinySample = tinySample;
    const clipped = [];
    document.querySelectorAll("main *").forEach((el) => {
        const cs = getComputedStyle(el);
        if (el.scrollWidth > el.clientWidth + 2 && (cs.overflow !== "visible" || cs.textOverflow === "ellipsis")) clipped.push({ tag: el.tagName.toLowerCase(), txt: (el.textContent || "").trim().slice(0, 24) });
    });
    out.clippedCount = clipped.length;
    out.clipped = clipped.slice(0, 5);
    return out;
});
console.log("=== 手机端量化审计 ===");
console.log(JSON.stringify(audit, null, 2));

// 悬停 FAB 重叠
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(300);
const fab = await page.evaluate(() => {
    const el = [...document.querySelectorAll("body *")].find((e) => {
        const cs = getComputedStyle(e), r = e.getBoundingClientRect();
        return cs.position === "fixed" && r.width > 36 && r.width < 60 && r.bottom > innerHeight - 140;
    });
    if (!el) return { fab: null };
    const f = el.getBoundingClientRect();
    const hits = [];
    document.querySelectorAll("main button, main a").forEach((e) => {
        const r = e.getBoundingClientRect();
        if (!r.width) return;
        const overlap = Math.max(0, Math.min(f.right, r.right) - Math.max(f.left, r.left)) * Math.max(0, Math.min(f.bottom, r.bottom) - Math.max(f.top, r.top));
        if (overlap > 40) hits.push({ label: (e.getAttribute("aria-label") || e.innerText || "").trim().slice(0, 12), overlap: Math.round(overlap) });
    });
    return { fab: { top: Math.round(f.top), bottom: Math.round(f.bottom) }, overlapped: hits };
});
console.log("=== FAB 重叠 ===", JSON.stringify(fab));

// 跨页题号：点第 12 题（第 2 页）看是否翻页
const navBtn = await page.$('button[aria-label^="第 12 题"]');
let crossPage = null;
if (navBtn) {
    await navBtn.click();
    await page.waitForTimeout(800);
    crossPage = await page.evaluate(() => {
        const active = [...document.querySelectorAll("button")].find((b) => b.className.includes("bg-foreground text-background"));
        const pageTab = [...document.querySelectorAll("button")].filter((b) => /^第 \d+ 页$/.test(b.innerText.trim())).find((b) => b.className.includes("bg-primary"));
        const m = document.body.innerText.match(/当前第\s*(\d+)\s*题/);
        return { activeNum: active?.innerText.trim(), tab: pageTab?.innerText.trim(), current: m ? m[1] : null };
    });
}
console.log("=== 跨页点第12题 ===", JSON.stringify(crossPage));
await page.screenshot({ path: "/tmp/mobile-paper-3.png", fullPage: false });
await browser.close();