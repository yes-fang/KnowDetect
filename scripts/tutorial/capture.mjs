/**
 * 教程截图引擎：按 flows.mjs 的定义逐章逐步骤截图，并给目标元素画红框 + 步骤号。
 * 输出：<OUT>/<chapter>/NN-slug.png + <OUT>/manifest.json
 *
 * 用法：node scripts/tutorial/capture.mjs [chapterId ...]
 * 环境：VERIFY_PW 口令；OUT 输出目录；BASE 站点地址（默认影子实例 8802）
 */
import { chromium } from 'playwright';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
const FLOWS_MOD = process.env.FLOWS_FILE || './flows.mjs';
const { FLOWS } = await import(FLOWS_MOD);

const BASE = process.env.BASE || 'http://127.0.0.1:8802';
const EMAIL = process.env.EMAIL || 'admin@example.com';
const PW = process.env.VERIFY_PW;
const OUT = process.env.OUT || '/path/to/knowdetect-docs/使用教程-20261126';
const only = process.argv.slice(2);

const slug = (s) => s.replace(/[^\w\u4e00-\u9fa5]+/g, '-').replace(/^-|-$/g, '').slice(0, 24);

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();

async function login() {
    await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(700);
    await page.fill('input[name="email"]', EMAIL);
    await page.fill('input[name="password"]', PW);
    await page.click('button[type="submit"]');
    await page.waitForFunction(() => !location.pathname.includes('/login'), null, { timeout: 60000 });
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(1200);
}

/** 在截图上画红框 + 编号角标 */
async function annotate(file, boxes, index) {
    if (!boxes.length) return;
    const meta = await sharp(file).metadata();
    const W = meta.width, H = meta.height;
    const pad = 3;
    let svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">`;
    boxes.forEach((b, i) => {
        const x = Math.max(0, b.x - pad), y = Math.max(0, b.y - pad);
        const w = Math.min(W - x, b.w + pad * 2), h = Math.min(H - y, b.h + pad * 2);
        svg += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="none" stroke="#e11d48" stroke-width="3"/>`;
        const n = b.n ?? index;
        // 编号画在框内右上角：那里通常是空白，不会压住输入框标签/按钮文字
        const cx = Math.min(W - 16, x + w - 15), cy = y + 15;
        svg += `<circle cx="${cx}" cy="${cy}" r="12" fill="#e11d48" stroke="#fff" stroke-width="2"/>`;
        svg += `<text x="${cx}" y="${cy + 5}" font-family="sans-serif" font-size="14" font-weight="bold" fill="#fff" text-anchor="middle">${n}</text>`;
    });
    svg += '</svg>';
    const buf = await sharp(file).composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).png().toBuffer();
    fs.writeFileSync(file, buf);
}

// 只重拍部分章节时不要冲掉其它章节：读入已有 manifest 按 id 合并
let prev = { chapters: [] };
try { prev = JSON.parse(fs.readFileSync(path.join(OUT, 'manifest.json'), 'utf8')); } catch {}
const byId = new Map((prev.chapters || []).map((c) => [c.id, c]));
const manifest = { generatedAt: new Date().toISOString(), base: BASE, chapters: [] };

await login();
console.log('已登录');

for (const ch of FLOWS) {
    if (only.length && !only.includes(ch.id)) continue;
    const dir = path.join(OUT, ch.id);
    fs.mkdirSync(dir, { recursive: true });
    const steps = [];
    console.log(`\n=== ${ch.id} ${ch.title} ===`);
    for (let i = 0; i < ch.steps.length; i++) {
        const st = ch.steps[i];
        const n = i + 1;
        try {
            if (st.fresh) {
                // 需要未登录状态（如登录页本身）：换一个无 Cookie 的上下文
                const freshCtx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
                const freshPage = await freshCtx.newPage();
                await freshPage.goto(BASE + st.url, { waitUntil: 'domcontentloaded' });
                await freshPage.waitForLoadState('networkidle').catch(() => {});
                await freshPage.waitForTimeout(st.wait ?? 1200);
                const boxes = [];
                const fspecs = Array.isArray(st.highlight) ? st.highlight : st.highlight ? [st.highlight] : [];
                for (let k = 0; k < fspecs.length; k++) {
                    const el = await freshPage.$(fspecs[k]).catch(() => null);
                    if (!el) { console.log(`  ! 步骤${n} 选择器未命中: ${fspecs[k]}`); continue; }
                    const box = await el.boundingBox();
                    if (box) boxes.push({ x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height), n: fspecs.length > 1 ? k + 1 : n });
                }
                const file = path.join(dir, `${String(n).padStart(2, '0')}-${slug(st.t)}.png`);
                await freshPage.screenshot({ path: file, fullPage: false });
                await annotate(file, boxes, n);
                await freshCtx.close();
                steps.push({ n, t: st.t, shot: path.relative(OUT, file), do: st.do, expect: st.expect, pitfall: st.pitfall, url: st.url });
                console.log(`  ✓ ${n}. ${st.t} (fresh)`);
                continue;
            }
            if (st.url) {
                await page.goto(BASE + st.url, { waitUntil: 'domcontentloaded' });
                await page.waitForLoadState('networkidle').catch(() => {});
                await page.waitForTimeout(st.wait ?? 1300);
            }
            if (st.before) await st.before(page);
            if (st.waitAfter) await page.waitForTimeout(st.waitAfter);

            const boxes = [];
            const specs = Array.isArray(st.highlight) ? st.highlight : st.highlight ? [st.highlight] : [];
            for (let k = 0; k < specs.length; k++) {
                const spec = specs[k];
                let box = null;
                if (typeof spec === 'string') {
                    const el = await page.$(spec).catch(() => null);
                    if (el) {
                        await el.scrollIntoViewIfNeeded().catch(() => {});
                        await page.waitForTimeout(250);
                        box = await el.boundingBox();
                    }
                    if (!box) console.log(`  ! 步骤${n} 选择器未命中: ${spec}`);
                } else if (spec.text) {
                    // 按文字定位：取 innerText 最短的命中元素，再上溯一层拿到可点的块
                    box = await page.evaluate((needle) => {
                        const all = [...document.querySelectorAll('div,section,button,label,a,select,form,h1,h2,h3,td,li')];
                        const hits = all.filter((el) => (el.innerText || el.getAttribute('placeholder') || '').includes(needle));
                        if (!hits.length) return null;
                        const el = hits.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length)[0];
                        el.scrollIntoView({ block: 'center' });
                        const r = el.getBoundingClientRect();
                        return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
                    }, spec.text);
                    if (!box) console.log(`  ! 步骤${n} 文字未命中: ${spec.text}`);
                    await page.waitForTimeout(400);
                }
                if (box) boxes.push({ x: box.x, y: box.y, w: box.width ?? box.w, h: box.height ?? box.h, n: specs.length > 1 ? k + 1 : n });
            }
            await page.waitForTimeout(300);
            const file = path.join(dir, `${String(n).padStart(2, '0')}-${slug(st.t)}.png`);
            await page.screenshot({ path: file, fullPage: false });
            await annotate(file, boxes, n);
            steps.push({ n, t: st.t, shot: path.relative(OUT, file), do: st.do, expect: st.expect, pitfall: st.pitfall, url: st.url || page.url().replace(BASE, '') });
            console.log(`  ✓ ${n}. ${st.t}`);
        } catch (e) {
            steps.push({ n, t: st.t, error: String(e).slice(0, 200), do: st.do, expect: st.expect, pitfall: st.pitfall });
            console.log(`  ✗ ${n}. ${st.t} → ${String(e).slice(0, 120)}`);
        }
    }
    byId.set(ch.id, { id: ch.id, title: ch.title, intro: ch.intro, goal: ch.goal, steps });
}

manifest.chapters = FLOWS.map((f) => byId.get(f.id)).filter(Boolean);
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log(`\n完成：${manifest.chapters.length} 章，manifest.json 已写入 ${OUT}`);
await browser.close();
