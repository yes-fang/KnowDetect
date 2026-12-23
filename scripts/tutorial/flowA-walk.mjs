import { chromium } from 'playwright';
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:8802';
const SHOT = '/tmp/flowA';
fs.mkdirSync(SHOT, { recursive: true });
const IMG = process.env.IMG;

const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 } });
const page = await ctx.newPage();
await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(600);
await page.fill('input[name="email"]', 'admin@example.com');
await page.fill('input[name="password"]', process.env.VERIFY_PW);
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes('/login'), null, { timeout: 60000 });
await page.waitForTimeout(1000);

const dump = async (tag, n = 900) => {
    const info = await page.evaluate((n) => ({
        url: location.pathname,
        text: (document.body.innerText || '').replace(/\n+/g, ' | ').slice(0, n),
        btns: [...document.querySelectorAll('button')].map((x) => (x.innerText || '').trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 24),
    }), n);
    console.log(`\n### ${tag} ###\n${JSON.stringify(info, null, 1)}`);
    await page.screenshot({ path: `${SHOT}/${tag}.png` });
};

await page.goto(`${BASE}/import`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
await page.locator('input[type=file][accept="image/*"]').first().setInputFiles(IMG);
await page.waitForTimeout(2500);
await dump('01-裁剪对话框');
await page.locator('[role=dialog] button:has-text("自动分题")').click();
await page.waitForTimeout(900);
await dump('02-自动分题说明');
await page.locator('[role=dialog] button:has-text("自动识别题目")').click();
await page.waitForTimeout(1500);
await dump('03-分题中');

// 等草稿出来
for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(3000);
    const u = page.url();
    const t = await page.evaluate(() => document.body.innerText);
    if (/import-batches/.test(u) && !/分题中|正在分题/.test(t)) break;
}
await page.waitForTimeout(1500);
await dump('04-多题录入草稿页', 1600);

// 点「解析 N 题」
const start = page.locator('button').filter({ hasText: /解析\s*\d+\s*题/ }).first();
if (await start.count()) {
    const label = (await start.innerText()).trim();
    console.log('\n解析按钮文案:', label);
    await start.click();
    await page.waitForTimeout(4000);
    await dump('05-已提交解析', 1200);
} else {
    console.log('!! 没找到「解析 N 题」按钮');
}

// 等批次任务建好并识别完（最多 4 分钟）
for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(6000);
    const t = await page.evaluate(() => document.body.innerText);
    if (!/识别中|分析中|解析中/.test(t)) break;
}
await page.waitForTimeout(2000);
await dump('06-批次核对页', 1600);

await page.goto(`${BASE}/import-tasks`, { waitUntil: 'domcontentloaded' });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(2500);
await dump('07-识别任务列表', 800);
await b.close();