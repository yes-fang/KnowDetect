import { chromium } from 'playwright';
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:8802';
const SHOT = '/tmp/tut-explore';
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

const dump = async (tag, n = 1300) => {
    const info = await page.evaluate((n) => ({
        url: location.pathname,
        text: (document.body.innerText || '').replace(/\n+/g, ' | ').slice(0, n),
        buttons: [...document.querySelectorAll('button,a')].map((x) => (x.innerText || '').trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 25),
    }), n);
    console.log(`\n##### ${tag} #####`);
    console.log(JSON.stringify(info, null, 1));
    await page.screenshot({ path: `${SHOT}/${tag}.png` });
};

await page.goto(`${BASE}/import`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
await page.locator('input[type=file][accept="image/*"]').first().setInputFiles(IMG);
await page.waitForTimeout(2500);
await page.locator('[role=dialog] button:has-text("自动分题")').click();
await page.waitForTimeout(1000);
await page.locator('[role=dialog] button:has-text("自动识别题目")').click();
await dump('w-auto-split-submitted');
// 等分题结束（对话框关闭 + 跳转）
for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(4000);
    const t = await page.evaluate(() => document.body.innerText);
    if (!/分题中|识别中|正在识别/.test(t)) break;
}
await dump('x-after-auto-split');
await page.goto(`${BASE}/import-tasks`, { waitUntil: 'domcontentloaded' });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(2500);
await dump('y-tasks-with-batch', 900);
await b.close();