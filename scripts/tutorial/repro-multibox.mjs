import { chromium } from 'playwright';
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:8802';
const SHOT = '/tmp/tut-explore';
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

const dump = async (tag, n = 1200) => {
    const info = await page.evaluate((n) => ({
        url: location.pathname,
        text: (document.body.innerText || '').replace(/\n+/g, ' | ').slice(0, n),
        buttons: [...document.querySelectorAll('button')].map((x) => (x.innerText || x.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 30),
    }), n);
    console.log(`\n##### ${tag} #####`);
    console.log(JSON.stringify(info, null, 1));
    await page.screenshot({ path: `${SHOT}/${tag}.png` });
};

await page.goto(`${BASE}/import`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
await page.locator('input[type=file][accept="image/*"]').first().setInputFiles(IMG);
await page.waitForTimeout(2500);
await page.locator('[role=dialog] button:has-text("手工框选")').click();
await page.waitForTimeout(1200);

// 在对话框里画两个框
const box = await page.locator('[role=dialog] img').first().boundingBox();
console.log('图片区域:', box);
const draw = async (y1, y2) => {
    const x1 = box.x + box.width * 0.06, x2 = box.x + box.width * 0.94;
    await page.mouse.move(x1, box.y + box.height * y1);
    await page.mouse.down();
    await page.mouse.move(x2, box.y + box.height * y2, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(700);
};
await draw(0.05, 0.46);
await draw(0.52, 0.93);
await dump('t-multi-2boxes', 500);
const btn = page.locator('[role=dialog] button').filter({ hasText: /导入\s*2\s*道题/ }).first();
console.log('导入按钮可见:', await btn.count());
await btn.click();
await page.waitForTimeout(4000);
await dump('u-after-multi-import');
// 再看识别任务列表
await page.goto(`${BASE}/import-tasks`, { waitUntil: 'domcontentloaded' });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(2500);
await dump('v-tasks-after', 1500);
await b.close();