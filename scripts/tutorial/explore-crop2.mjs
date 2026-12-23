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

const dump = async (tag) => {
    const info = await page.evaluate(() => {
        const dlg = document.querySelector('[role=dialog]');
        return {
            url: location.pathname,
            dialogText: dlg ? (dlg.innerText || '').replace(/\n+/g, ' | ').slice(0, 900) : null,
            pageText: (document.body.innerText || '').replace(/\n+/g, ' | ').slice(0, 700),
            dlgButtons: dlg ? [...dlg.querySelectorAll('button')].map((x) => (x.innerText || x.getAttribute('aria-label') || '').trim()).filter(Boolean) : [],
            dialogs: document.querySelectorAll('[role=dialog]').length,
        };
    });
    console.log(`\n##### ${tag} #####`);
    console.log(JSON.stringify(info, null, 1));
    await page.screenshot({ path: `${SHOT}/${tag}.png` });
};

await page.goto(`${BASE}/import`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
// 只选图片输入框（拍照上传 tab 的拖拽框）
await page.locator('input[type=file][accept="image/*"]').first().setInputFiles(IMG);
await page.waitForTimeout(2500);
await dump('n-crop-single');
await page.locator('[role=dialog] button:has-text("自动分题")').click().catch(async () => {
    await page.locator('button:has-text("自动分题")').first().click();
});
await page.waitForTimeout(2000);
await dump('o-crop-auto');
await page.locator('[role=dialog] button:has-text("手工框选")').click().catch(async () => {
    await page.locator('button:has-text("手工框选")').first().click();
});
await page.waitForTimeout(1500);
await dump('p-crop-manual');
await page.locator('[role=dialog] button:has-text("单题裁剪")').click().catch(() => {});
await page.waitForTimeout(1200);
await page.locator('[role=dialog] button:has-text("确认")').first().click();
try {
    await page.waitForFunction(() => {
        const d = document.querySelector('[role=dialog]');
        return !d || !/识别中|正在识别/.test(document.body.innerText);
    }, null, { timeout: 150000 });
} catch { console.log('!! 识别未在 150s 内结束'); }
await page.waitForTimeout(3500);
await dump('q-after-recognize');
await b.close();
