import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:8801';
const EMAIL = process.env.EMAIL;
const PW = process.env.PW;

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(800);
console.log('登录页 input:', await page.$$eval('input', (els) => els.map((e) => `${e.name}/${e.type}/${e.placeholder}`)));
console.log('登录页 button:', await page.$$eval('button', (els) => els.map((e) => e.innerText.trim().slice(0, 20)).filter(Boolean)));

await page.fill('input[name="email"]', EMAIL);
await page.fill('input[name="password"]', PW);
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes('/login'), null, { timeout: 60000 });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(1500);
console.log('登录后 URL:', page.url());

const dump = async (path) => {
    await page.goto(BASE + path, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(1500);
    const info = await page.evaluate(() => ({
        url: location.pathname,
        title: document.title,
        h1: [...document.querySelectorAll('h1,h2')].map((e) => e.innerText.trim()).slice(0, 6),
        links: [...document.querySelectorAll('nav a, aside a')].map((a) => `${a.getAttribute('href')}|${a.innerText.trim().replace(/\s+/g, ' ').slice(0, 14)}`),
        buttons: [...document.querySelectorAll('button')].map((b) => (b.innerText || b.getAttribute('aria-label') || '').trim().slice(0, 18)).filter(Boolean).slice(0, 25),
        textHead: (document.body.innerText || '').replace(/\n+/g, ' / ').slice(0, 700),
    }));
    console.log(`\n===== ${path} =====`);
    console.log(JSON.stringify(info, null, 1));
};
for (const p of ['/import', '/notebooks', '/review', '/exams', '/bank', '/homework', '/import-tasks', '/stats', '/kp', '/handouts']) {
    await dump(p);
}
await browser.close();
