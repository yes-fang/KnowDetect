import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = 'http://127.0.0.1:8801';
const EMAIL = process.env.EMAIL, PW = process.env.PW;
const OUT = process.env.OUT || '/tmp/tut-probe.json';

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(800);
await page.fill('input[name="email"]', EMAIL);
await page.fill('input[name="password"]', PW);
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes('/login'), null, { timeout: 60000 });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(1200);

const result = {};
const visit = async (path) => {
    await page.goto(BASE + path, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(1400);
    result[path] = await page.evaluate(() => ({
        url: location.pathname,
        body: (document.body.innerText || '').slice(0, 2500),
        buttons: [...document.querySelectorAll('button,a[role="button"],label[for]')]
            .map((b) => (b.innerText || b.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 30))
            .filter(Boolean).slice(0, 40),
        inputs: [...document.querySelectorAll('input,textarea,select')]
            .map((i) => `${i.tagName.toLowerCase()}[${i.type || ''}]${i.name || i.id || ''}:${i.placeholder || ''}`).slice(0, 25),
    }));
    console.log('visited', path);
};
for (const p of ['/login', '/import', '/import-tasks', '/notebooks', '/bank', '/review', '/exams', '/homework', '/stats', '/admin', '/kp', '/handouts']) {
    await visit(p);
}
fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
console.log('写入', OUT);
await browser.close();
