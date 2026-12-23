import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';

/**
 * 27 道真实题号的 DOM 快照（防回归）。
 *
 * 目的：以后每次构建/改排版，自动比对「这 27 道题的题目卡片 DOM」有没有变化，
 * 变了就打印哪几道变了 —— 不用等用户发现「改了这个另外的又变了」。
 *
 * 模式：
 *   SNAPSHOT_MODE=write  重写基线（确认新排版是想要的样子之后才用）
 *   SNAPSHOT_MODE=check  与基线比对，打印变化清单（默认）
 */
const BASE = 'http://127.0.0.1:8801';
const MODE = (process.env.SNAPSHOT_MODE || 'check').toLowerCase();
const DIR = process.env.SNAPSHOT_DIR || '/path/to/knowdetect-src/.snapshots';
const ITEMS = JSON.parse(process.env.ITEMS || '[]');

mkdirSync(DIR, { recursive: true });

/** 归一化：去掉与内容无关的噪声（空白、React 注释、隐藏测量层内的随机属性） */
const normalize = (html) =>
    html
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/\s+/g, ' ')
        .replace(/>\s+</g, '><')
        .replace(/style="[^"]*left: -9999px[^"]*"/g, 'style="hidden-measure"')
        .trim();

const sha = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();

await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(800);
await page.fill('input[name="email"]', process.env.EMAIL);
await page.fill('input[name="password"]', process.env.PW);
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes('/login'), null, { timeout: 60000 });

const indexFile = `${DIR}/index.json`;
const index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : {};
const changed = [];
const missing = [];
/** 第 27 条：横向溢出/裁切（宽度测量算错的直接证据） */
const overflowIssues = [];

for (const item of ITEMS) {
    await page.goto(item.url, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(1200);
    const { html, docOverflow, clippedNodes } = await page.evaluate(() => {
        const card = [...document.querySelectorAll('div,section')].find(
            (el) => (el.textContent || '').includes('题目') && el.querySelector('.markdown-content, [data-plan]'),
        );
        const root = card || document.body;
        // 第 27 条：宽度测量正确性的自动断言 —— 选项/题干容器不得横向裁切或溢出
        const clippedNodes = [...root.querySelectorAll('ul, .markdown-content, [data-plan]')].filter(
            (el) => el.scrollWidth > el.clientWidth + 1,
        ).length;
        return {
            html: root.innerHTML,
            docOverflow: document.documentElement.scrollWidth > window.innerWidth,
            clippedNodes,
        };
    });
    const text = normalize(html);
    const hash = sha(text);
    if (docOverflow || clippedNodes > 0) {
        overflowIssues.push({ shortId: item.shortId, docOverflow, clippedNodes });
    }
    const prev = index[item.shortId];
    if (MODE === 'write') {
        writeFileSync(`${DIR}/${item.shortId}.html`, text);
        index[item.shortId] = { hash, at: new Date().toISOString() };
    } else if (!prev) {
        missing.push(item.shortId);
    } else if (prev.hash !== hash) {
        writeFileSync(`${DIR}/${item.shortId}.new.html`, text);
        changed.push(item.shortId);
    }
}

if (MODE === 'write') writeFileSync(indexFile, JSON.stringify(index, null, 1));
console.log(
    JSON.stringify(
        { mode: MODE, total: ITEMS.length, changed, missingBaseline: missing, overflowIssues, dir: DIR },
        null,
        1,
    ),
);
await browser.close();
