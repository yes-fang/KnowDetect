import { chromium } from 'playwright';
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:8801';
const SHOT = '/tmp/prod-smoke';
fs.mkdirSync(SHOT, { recursive: true });
const IMG = process.env.IMG;

const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 } });
const page = await ctx.newPage();
await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(700);
await page.fill('input[name="email"]', process.env.EMAIL || 'admin@example.com');
await page.fill('input[name="password"]', process.env.VERIFY_PW);
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes('/login'), null, { timeout: 60000 });
await page.waitForTimeout(1200);
console.log('登录后:', page.url());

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
console.log('对话框:', (await page.evaluate(() => (document.querySelector('[role=dialog]').innerText || '').replace(/\n+/g, ' | ').slice(0, 260))));
await page.screenshot({ path: `${SHOT}/1-线上-框选2题.png` });

const btn = page.locator('[role=dialog] button').filter({ hasText: /导入\s*2\s*道题/ }).first();
await btn.click();
await page.waitForTimeout(5000);
const url = page.url();
console.log('>>> 落点:', url, '| 是批次页:', /import-batches/.test(url));
console.log('>> 页面:', (await page.evaluate(() => document.body.innerText.replace(/\n+/g, ' | ').slice(0, 500))));
await page.screenshot({ path: `${SHOT}/2-线上-落到批次页.png` });

// 清理：放弃这批
const discard = page.locator('button:has-text("放弃这批")').first();
if (await discard.count()) {
    await discard.click();
    await page.waitForTimeout(1200);
    const ok = page.locator('button:has-text("放弃"), button:has-text("确定"), button:has-text("确认")').last();
    await ok.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(3000);
    console.log('\n>> 放弃后:', (await page.evaluate(() => document.body.innerText.replace(/\n+/g, ' | ').slice(0, 300))));
    await page.screenshot({ path: `${SHOT}/3-线上-已放弃.png` });
} else console.log('!! 没找到放弃按钮');
console.log('BATCH_URL=' + url);
await b.close();