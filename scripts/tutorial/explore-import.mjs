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

const dump = async (tag) => {
    const info = await page.evaluate(() => ({
        url: location.pathname,
        text: (document.body.innerText || '').replace(/\n+/g, ' | ').slice(0, 1400),
        buttons: [...document.querySelectorAll('button')].map((x) => (x.innerText || x.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ')).filter(Boolean),
        tabs: [...document.querySelectorAll('[role=tab]')].map((x) => `${x.innerText.trim()}:${x.getAttribute('aria-selected')}`),
        fileInputs: [...document.querySelectorAll('input[type=file]')].map((x) => `${x.name || x.id || 'file'}|accept=${x.accept}|multiple=${x.multiple}`),
        dialogs: [...document.querySelectorAll('[role=dialog]')].length,
    }));
    console.log(`\n########## ${tag} ##########`);
    console.log(JSON.stringify(info, null, 1));
    await page.screenshot({ path: `${SHOT}/${tag}.png` });
};

await page.goto(`${BASE}/import`, { waitUntil: 'domcontentloaded' });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(1500);
await dump('a-import-default');

// 手动输入
await page.locator('button:has-text("手动输入")').first().click();
await page.waitForTimeout(1200);
await dump('b-manual');

// 导入题库文件
await page.locator('button:has-text("导入题库文件")').first().click();
await page.waitForTimeout(1200);
await dump('c-bankfile');

// 回到拍照上传，展开子按钮
await page.locator('button:has-text("拍照上传")').first().click();
await page.waitForTimeout(1000);
await dump('d-camera-tab');

// 上传一张真实扫描页
const fi = page.locator('input[type=file]').first();
await fi.setInputFiles(IMG);
for (const ms of [800, 2500, 5000, 9000]) {
    await page.waitForTimeout(ms);
    await dump(`e-after-upload-${ms}`);
}
await b.close();
