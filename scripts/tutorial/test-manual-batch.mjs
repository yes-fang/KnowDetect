import { chromium } from 'playwright';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://127.0.0.1:8803';
const SHOT = '/tmp/verify-A';
fs.mkdirSync(SHOT, { recursive: true });
const IMG = process.env.IMG;

const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 } });
const page = await ctx.newPage();
const log = [];
const dump = async (tag, n = 800) => {
    const info = await page.evaluate((n) => ({
        url: location.pathname,
        text: (document.body.innerText || '').replace(/\n+/g, ' | ').slice(0, n),
        btns: [...document.querySelectorAll('button')].map((x) => (x.innerText || '').trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 18),
    }), n);
    log.push({ tag, ...info });
    console.log(`\n### ${tag} ### HTTP路径=${info.url}`);
    console.log('  按钮:', info.btns.join(' ｜ '));
    await page.screenshot({ path: `${SHOT}/${tag}.png` });
    return info;
};

await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(700);
await page.fill('input[name="email"]', 'admin@example.com');
await page.fill('input[name="password"]', process.env.VERIFY_PW);
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes('/login'), null, { timeout: 60000 });
await page.waitForTimeout(1200);
console.log('登录后:', page.url());

await page.goto(`${BASE}/import`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
await page.locator('input[type=file][accept="image/*"]').first().setInputFiles(IMG);
await page.waitForTimeout(2500);
await page.locator('[role=dialog] button:has-text("手工框选")').click();
await page.waitForTimeout(1200);

// 画 3 个框（竖排三段）
const box = await page.locator('[role=dialog] img').first().boundingBox();
const draw = async (y1, y2) => {
    const x1 = box.x + box.width * 0.07, x2 = box.x + box.width * 0.93;
    await page.mouse.move(x1, box.y + box.height * y1);
    await page.mouse.down();
    await page.mouse.move(x2, box.y + box.height * y2, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(600);
};
await draw(0.03, 0.34);
await draw(0.36, 0.66);
await draw(0.68, 0.97);
const before = await page.evaluate(() => {
    const d = document.querySelector('[role=dialog]');
    return d ? (d.innerText || '').replace(/\n+/g, ' | ').slice(0, 300) : '';
});
console.log('\n框选后对话框:', before);
await page.screenshot({ path: `${SHOT}/1-画好3个框.png` });

const importBtn = page.locator('[role=dialog] button').filter({ hasText: /导入\s*3\s*道题/ }).first();
console.log('「导入 3 道题」是否可点:', await importBtn.count(), await importBtn.isEnabled());
await importBtn.click();
await page.waitForTimeout(5000);
const after = await dump('2-点导入3道题之后', 1400);
console.log('>>> 是否跳到了批次页:', /import-batches/.test(page.url()), '｜URL:', page.url());

// 等页面稳定（草稿渲染）
await page.waitForTimeout(2500);
await dump('3-多题录入页', 1200);

// 点解析 3 题
const startBtn = page.locator('button').filter({ hasText: /解析\s*\d+\s*题/ }).first();
if (await startBtn.count()) {
    console.log('\n解析按钮:', (await startBtn.innerText()).trim());
    await startBtn.click();
    await page.waitForTimeout(6000);
    await dump('4-已提交解析', 1000);
} else {
    console.log('\n!! 没找到「解析 N 题」按钮');
}

// 去识别任务页看是否一张卡
await page.goto(`${BASE}/import-tasks`, { waitUntil: 'domcontentloaded' });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(3000);
await dump('5-识别任务列表', 900);

fs.writeFileSync(`${SHOT}/log.json`, JSON.stringify({ batchUrl: page.url(), log }, null, 1));
console.log('\n批次 URL:', page.url());
await b.close();