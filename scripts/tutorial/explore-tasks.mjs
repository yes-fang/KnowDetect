import { chromium } from 'playwright';
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:8802';
const SHOT = '/tmp/tut-explore';
fs.mkdirSync(SHOT, { recursive: true });

const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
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
            text: (document.body.innerText || '').replace(/\n+/g, ' | ').slice(0, 1500),
            buttons: [...document.querySelectorAll('button')].map((x) => (x.innerText || x.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 50),
        };
    });
    console.log(`\n##### ${tag} #####`);
    console.log(JSON.stringify(info, null, 1));
    await page.screenshot({ path: `${SHOT}/${tag}.png` });
};

// ---- 1. 识别任务 → 最新一条 → 继续校对 ----
await page.goto(`${BASE}/import-tasks`, { waitUntil: 'domcontentloaded' });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(2000);
await dump('r-tasks-list');
const cont = page.locator('button:has-text("继续校对")').first();
if (await cont.count()) {
    await cont.click();
    await page.waitForTimeout(6000);
    await dump('s-review-page');
} else {
    console.log('!! 没有「继续校对」按钮（识别可能还没完成）');
}

// ---- 2. 导入题库文件：下载 CSV 模板 ----
await page.goto(`${BASE}/import`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
await page.locator('[role=tab]:has-text("导入题库文件")').first().click();
await page.waitForTimeout(1200);
try {
    const [dl] = await Promise.all([
        page.waitForEvent('download', { timeout: 15000 }),
        page.locator('button:has-text("下载 CSV 模板")').first().click(),
    ]);
    const p = '/tmp/tut-explore/template.csv';
    await dl.saveAs(p);
    const head = fs.readFileSync(p, 'utf8').split('\n').slice(0, 3).join('\n');
    console.log('\n===== CSV 模板前3行 =====\n' + head);
} catch (e) {
    console.log('!! 模板下载失败:', String(e).slice(0, 120));
}
await b.close();
