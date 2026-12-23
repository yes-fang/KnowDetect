import { chromium } from 'playwright';
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:8803';
const SHOT = '/tmp/verify-A';
const IMG = process.env.IMG;
const BATCH = process.env.BATCH;

const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 } });
const page = await ctx.newPage();
await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(700);
await page.fill('input[name="email"]', 'admin@example.com');
await page.fill('input[name="password"]', process.env.VERIFY_PW);
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes('/login'), null, { timeout: 60000 });
await page.waitForTimeout(1000);

// 1) 批次页当前状态
await page.goto(`${BASE}/import-batches/${BATCH}`, { waitUntil: 'domcontentloaded' });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(4000);
const t1 = await page.evaluate(() => (document.body.innerText || '').replace(/\n+/g, ' | ').slice(0, 1400));
console.log('\n### 批次页现状 ###\n', t1);
await page.screenshot({ path: `${SHOT}/6-批次页-2题已解析.png` });
await page.screenshot({ path: `${SHOT}/6-批次页-2题已解析-full.png`, fullPage: true });

// 2) 回归：单题裁剪仍走单条任务
await page.goto(`${BASE}/import`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
await page.locator('input[type=file][accept="image/*"]').first().setInputFiles(IMG);
await page.waitForTimeout(2500);
await page.locator('[role=dialog] button:has-text("单题裁剪")').click();
await page.waitForTimeout(800);
await page.locator('[role=dialog] button:has-text("确认")').click();
await page.waitForTimeout(4000);
const t2 = await page.evaluate(() => (document.body.innerText || '').replace(/\n+/g, ' | ').slice(0, 700));
console.log('\n### 单题裁剪回归（应仍出现单条上传卡片）###\n', t2);
await page.screenshot({ path: `${SHOT}/7-单题裁剪回归.png` });
await b.close();