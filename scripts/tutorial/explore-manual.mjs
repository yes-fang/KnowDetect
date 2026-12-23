import { chromium } from 'playwright';
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:8802';
const SHOT = '/tmp/tut-explore';
fs.mkdirSync(SHOT, { recursive: true });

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
await page.waitForTimeout(1200);

const dump = async (tag, extra = {}) => {
    const info = await page.evaluate(() => ({
        url: location.pathname,
        text: (document.body.innerText || '').replace(/\n+/g, ' | ').slice(0, 1800),
        buttons: [...document.querySelectorAll('button')].map((x) => (x.innerText || x.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 60),
        inputs: [...document.querySelectorAll('textarea,input,select')].map((x) => `${x.tagName.toLowerCase()}[${x.type || ''}]${x.name || x.id || ''}ph=${x.placeholder || ''}`).slice(0, 20),
        dialogs: [...document.querySelectorAll('[role=dialog]')].length,
    }));
    console.log(`\n########## ${tag} ##########`);
    console.log(JSON.stringify({ ...info, ...extra }, null, 1));
    await page.screenshot({ path: `${SHOT}/${tag}.png` });
};

// ---- 直接录入 tab ----
await page.goto(`${BASE}/import`, { waitUntil: 'domcontentloaded' });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(1200);
await page.locator('[role=tab]:has-text("直接录入")').first().click().catch(async () => {
    await page.locator('button:has-text("直接录入")').first().click();
});
await page.waitForTimeout(1500);
await dump('f-direct-tab');

// ---- 手动输入 tab：填一道真题，点 AI 解题 ----
await page.locator('[role=tab]:has-text("手动输入")').first().click();
await page.waitForTimeout(1000);
const ta = page.locator('textarea').first();
await ta.fill('小明买了 3 支笔，每支 5 元，付了 20 元，应找回多少元？');
await dump('g-manual-filled');
await page.locator('button:has-text("AI 解题")').first().click();
for (const ms of [3000, 6000, 10000]) {
    await page.waitForTimeout(ms);
    await dump(`h-after-solve-${ms}`);
}
await b.close();
