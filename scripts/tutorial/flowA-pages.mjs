import { chromium } from 'playwright';
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:8802';
const SHOT = '/tmp/flowA';
fs.mkdirSync(SHOT, { recursive: true });
const BATCHES = process.env.BATCHES.split(',');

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

let i = 0;
for (const id of BATCHES) {
    i++;
    await page.goto(`${BASE}/import-batches/${id}`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(3500);
    const info = await page.evaluate(() => ({
        url: location.pathname,
        text: (document.body.innerText || '').replace(/\n+/g, ' | ').slice(0, 1000),
        btns: [...document.querySelectorAll('button')].map((x) => (x.innerText || '').trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 20),
    }));
    console.log(`\n### 批次${i} ${id.slice(0, 12)} ###\n${JSON.stringify(info, null, 1)}`);
    await page.screenshot({ path: `${SHOT}/batch-${i}-${id.slice(0, 8)}.png` });
    await page.screenshot({ path: `${SHOT}/batch-${i}-${id.slice(0, 8)}-full.png`, fullPage: true });
}
await b.close();