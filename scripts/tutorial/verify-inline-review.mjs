import { chromium } from 'playwright';
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:8803';
const SHOT = '/tmp/verify-inline';
fs.mkdirSync(SHOT, { recursive: true });
const IMG = process.env.IMG;
const EMAIL = process.env.EMAIL || 'admin@example.com';

const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1680, height: 1000 } });
const page = await ctx.newPage();
const log = [];
const snap = async (tag, note) => {
    const info = await page.evaluate(() => ({
        url: location.pathname,
        text: (document.body.innerText || '').replace(/\n+/g, ' | ').slice(0, 1400),
        editorFields: document.querySelectorAll('textarea, input[type="text"], [contenteditable="true"]').length,
        hasTaskList: !!document.querySelector('[data-testid="batch-task-list"]'),
    }));
    log.push({ tag, ...info });
    console.log(`\n##### ${tag} #####\nURL=${info.url} 任务列表=${info.hasTaskList} 编辑控件=${info.editorFields}`);
    console.log(info.text.slice(0, 700));
    await page.screenshot({ path: `${SHOT}/${tag}.png` });
    await page.screenshot({ path: `${SHOT}/${tag}-full.png`, fullPage: true });
    return info;
};

await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(700);
await page.fill('input[name="email"]', EMAIL);
await page.fill('input[name="password"]', process.env.VERIFY_PW);
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes('/login'), null, { timeout: 60000 });
await page.waitForTimeout(1000);

await page.goto(`${BASE}/import`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
await page.locator('input[type=file][accept="image/*"]').first().setInputFiles(IMG);
await page.waitForTimeout(2500);
await page.locator('[role=dialog] button:has-text("手工框选")').click();
await page.waitForTimeout(1200);
const box = await page.locator('[role=dialog] img').first().boundingBox();
const draw = async (y1, y2) => {
    const x1 = box.x + box.width * 0.08, x2 = box.x + box.width * 0.92;
    await page.mouse.move(x1, box.y + box.height * y1);
    await page.mouse.down();
    await page.mouse.move(x2, box.y + box.height * y2, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(600);
};
await draw(0.05, 0.47);
await draw(0.52, 0.95);
await page.locator('[role=dialog] button').filter({ hasText: /导入\s*2\s*道题/ }).first().click();
await page.waitForTimeout(5000);
const batchUrl = page.url();
console.log('批次页:', batchUrl);
await snap('1-草稿三段式');

const startBtn = page.locator('button').filter({ hasText: /解析\s*\d+\s*题/ }).first();
await startBtn.click();
await page.waitForTimeout(6000);
await snap('2-点解析后-仍在本页');

// 等至少一题进入待校对（最多 3 分钟）
let reached = false;
for (let i = 0; i < 18; i++) {
    await page.waitForTimeout(10000);
    const t = await page.evaluate(() => document.body.innerText);
    if (/待校对/.test(t)) { reached = true; break; }
    if (page.url() !== batchUrl) { console.log('!! 页面被跳走了:', page.url()); break; }
}
console.log('到达待校对:', reached, '｜当前 URL:', page.url());
await snap('3-解析后三段式-右栏编辑器');

// 滚到底看右栏是否真的是编辑器（有文本框）
if (reached) {
    const fields = await page.evaluate(() => document.querySelectorAll('textarea').length);
    console.log('右栏 textarea 数:', fields);
    await page.screenshot({ path: `${SHOT}/4-右栏编辑器-局部.png`, clip: { x: 560, y: 120, width: 1100, height: 820 } });
}
fs.writeFileSync(`${SHOT}/log.json`, JSON.stringify({ batchUrl, finalUrl: page.url(), reached, log }, null, 1));
await b.close();