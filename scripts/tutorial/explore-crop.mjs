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
await page.waitForTimeout(1200);

const dump = async (tag) => {
    const info = await page.evaluate(() => ({
        url: location.pathname,
        text: (document.body.innerText || '').replace(/\n+/g, ' | ').slice(0, 1500),
        buttons: [...document.querySelectorAll('button')].map((x) => (x.innerText || x.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 40),
        dialogs: [...document.querySelectorAll('[role=dialog]')].length,
    }));
    console.log(`\n##### ${tag} #####`);
    console.log(JSON.stringify(info, null, 1));
    await page.screenshot({ path: `${SHOT}/${tag}.png` });
};

// ===== 1. 手动输入 → AI 解题 → 结果页 =====
await page.goto(`${BASE}/import`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
await page.locator('[role=tab]:has-text("手动输入")').first().click();
await page.waitForTimeout(800);
await page.locator('textarea').first().fill('小明买了 3 支笔，每支 5 元，付了 20 元，应找回多少元？');
await page.locator('button:has-text("AI 解题")').first().click();
try {
    await page.waitForFunction(() => !document.body.innerText.includes('AI 正在解题'), null, { timeout: 90000 });
} catch { console.log('!! 手动输入 90s 未返回'); }
await page.waitForTimeout(2500);
await dump('i-manual-result');

// ===== 2. 拍照上传 → 裁剪对话框三种模式 =====
await page.goto(`${BASE}/import`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
await page.locator('input[type=file]').first().setInputFiles(IMG);
await page.waitForTimeout(2000);
await dump('j-crop-dialog-single');
await page.locator('button:has-text("自动分题")').first().click().catch(() => {});
await page.waitForTimeout(1500);
await dump('k-crop-auto');
await page.locator('button:has-text("手工框选")').first().click().catch(() => {});
await page.waitForTimeout(1500);
await dump('l-crop-manual');
// 回到单题裁剪并确认
await page.locator('button:has-text("单题裁剪")').first().click().catch(() => {});
await page.waitForTimeout(1000);
await page.locator('[role=dialog] button:has-text("确认")').first().click().catch(async () => {
    await page.locator('button:has-text("确认")').last().click();
});
try {
    await page.waitForFunction(() => !document.body.innerText.includes('AI 正在识别') && !document.body.innerText.includes('识别中'), null, { timeout: 120000 });
} catch { console.log('!! 识别 120s 未结束'); }
await page.waitForTimeout(3000);
await dump('m-after-recognize');
await b.close();
