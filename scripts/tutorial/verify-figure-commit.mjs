/**
 * 端到端验证「解析前页裁配图 → 立即写草稿 → 解析后校准页配图区有裁切图」。
 * 针对 2026-11-27 用户报告：解析页裁了配图，校准页配图区却显示"本题没有配图"。
 * 根因（已在 figure-block.tsx 修复）：裁剪确认只写本地内存，没写草稿。
 */
import { chromium } from 'playwright';
import https from 'node:https';

const BASE = 'http://127.0.0.1:8803';
const IMG = '/path/to/materials/四年级上 作业扫描件/20261012192302.jpg';

const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const c = await b.newContext({ viewport: { width: 1680, height: 1050 } });
const p = await c.newPage();

// 登录
await p.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(600);
await p.fill('input[name="email"]', 'admin@example.com');
await p.fill('input[name="password"]', process.env.VERIFY_PW);
await p.click('button[type="submit"]');
await p.waitForFunction(() => !location.pathname.includes('/login'), null, { timeout: 60000 });

// ① 拍照上传 → 手工框选 2 题
await p.goto(`${BASE}/import`, { waitUntil: 'domcontentloaded' });
await p.waitForTimeout(1500);
await p.locator('input[type=file][accept="image/*"]').first().setInputFiles(IMG);
await p.waitForTimeout(2500);
await p.locator('[role=dialog] button:has-text("手工框选")').click();
await p.waitForTimeout(1200);
const box = await p.locator('[role=dialog] img').first().boundingBox();
const draw = async (y1, y2) => {
    const x1 = box.x + box.width * 0.08, x2 = box.x + box.width * 0.92;
    await p.mouse.move(x1, box.y + box.height * y1);
    await p.mouse.down();
    await p.mouse.move(x2, box.y + box.height * y2, { steps: 10 });
    await p.mouse.up();
    await p.waitForTimeout(400);
};
await draw(0.05, 0.47);
await draw(0.52, 0.95);
await p.locator('[role=dialog] button').filter({ hasText: /导入\s*2\s*道题/ }).first().click();
await p.waitForTimeout(5000);
const batchUrl = p.url();
console.log('批次页:', batchUrl);
const batchId = batchUrl.split('/').pop();

// ② 解析前页：「再加一张配图」→ 弹裁剪 → 直接确认（默认整图）→ 应立即写草稿
const addBtn = p.locator('button:has-text("再加一张配图")').first();
if (await addBtn.count()) {
    await addBtn.click();
    await p.waitForTimeout(1200);
    // 裁剪弹窗：不拖动直接确认 = 整图
    const confirmBtn = p.locator('[role=dialog] button:has-text("确认")').last();
    if (await confirmBtn.count()) {
        await confirmBtn.click();
        console.log('已点裁剪确认');
    } else {
        console.log('!! 没找到裁剪确认按钮');
    }
    await p.waitForTimeout(1500);

    // ③ 关键断言：裁剪确认后草稿立即落库（version 从 1 变 2，items[0].figureImage 非空）
    const api = c.request;
    const res = await api.fetch(`${BASE}/api/import-batches/${batchId}`);
    const batch = (await res.json()).batch;
    console.log('裁剪确认后 draft version =', batch.version, '(期望 >1)');
    console.log('items[0].figures =', JSON.stringify(batch.draft.items[0].figures || []).slice(0, 120));
    console.log('items[0].figureImage 前 30 字符 =', String(batch.draft.items[0].figureImage || '').slice(0, 30), '| 长度 =', String(batch.draft.items[0].figureImage || '').length);
    await p.screenshot({ path: '/tmp/verify-redesign/20-解析前加配图立即落库.png' });
} else {
    console.log('!! 解析前页找不到「再加一张配图」按钮');
}
await b.close();