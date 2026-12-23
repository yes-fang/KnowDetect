import { chromium } from 'playwright';
const BASE = 'http://127.0.0.1:8802';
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
for (const p of ['/notebooks/cmwolesa8001gnekn9rif6agy', '/practice', '/homework/cmwowbhk7000bju8uot1xct3g', '/homework/cmwowbhk7000bju8uot1xct3g/analysis', '/bank/questions/cmwdhrsxd007w14ayzr3q7s5k', '/handouts']) {
    await page.goto(BASE + p, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(2500);
    const t = await page.evaluate(() => (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 600));
    console.log(`\n===== ${p} =====\n${t}`);
}
await b.close();
