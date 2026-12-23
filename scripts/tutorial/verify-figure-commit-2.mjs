/**
 * 后半段验证：刚裁好的配图 → 开始解析 → 校准页配图区显示这张裁切图（不是 AI 图/不是"没有配图"）。
 */
import { chromium } from 'playwright';
const BASE = 'http://127.0.0.1:8803';
const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const c = await b.newContext({ viewport: { width: 1680, height: 1050 } });
const p = await c.newPage();
await p.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(600);
await p.fill('input[name="email"]', 'admin@example.com');
await p.fill('input[name="password"]', process.env.VERIFY_PW);
await p.click('button[type="submit"]');
await p.waitForFunction(() => !location.pathname.includes('/login'), null, { timeout: 60000 });

const batchId = process.env.BATCH;
const page = await c.newPage();
await page.goto(`${BASE}/import-batches/${batchId}`, { waitUntil: 'domcontentloaded' });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(4000);

// 页面当前应是解析前页；点「解析 2 题」
const startBtn = page.locator('button').filter({ hasText: /解析\s*\d+\s*题/ }).first();
if (await startBtn.count()) {
    await startBtn.click();
    console.log('已点解析');
} else {
    console.log('!! 没找到解析按钮，当前文本:', (await page.evaluate(() => document.body.innerText.slice(0, 200))));
}
await page.waitForTimeout(8000);

// 此时服务端开始 AI 解析（可能卡在网关）。先查任务表里 figureImageData 是否已带上
const api = c.request;
const res = await api.fetch(`${BASE}/api/import-batches/${batchId}`);
const batch = (await res.json()).batch;
console.log('批次状态:', batch.status, '任务数:', batch.tasks?.length);
for (const t of batch.tasks || []) {
    const r2 = await api.fetch(`${BASE}/api/import-tasks/${t.id}?include=image`);
    const task = (await r2.json()).task;
    console.log(`任务 ${t.id.slice(0,8)} status=${task.status} figureImageData=${task.figureImageData ? task.figureImageData.length + '字节' : '空'} imageData=${task.imageData ? task.imageData.length + '字节' : '空'}`);
}
console.log('BATCH=' + batchId);
await b.close();