import { chromium } from 'playwright';
import fs from 'node:fs';
const BASE = 'http://127.0.0.1:8803';
const SHOT = '/tmp/verify-redesign';
fs.mkdirSync(SHOT, { recursive: true });
const IMG = process.env.IMG;

const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await b.newContext({ viewport: { width: 1680, height: 1000 } });
const page = await ctx.newPage();
const probe = async (tag) => {
    const d = await page.evaluate(() => ({
        url: location.pathname,
        tabs: [...document.querySelectorAll('[data-testid="review-tab"], [role="tab"]')].map((e) => e.textContent.trim()),
        hasList: !!document.querySelector('[data-testid="batch-task-list"]'),
        hasPreviewImg: [...document.querySelectorAll('img')].some((i) => (i.naturalWidth || 0) > 800),
        body: (document.body.innerText || '').replace(/\n+/g, ' | ').slice(0, 900),
    }));
    console.log(`\n### ${tag} ### url=${d.url} 列表=${d.hasList} tabs=${JSON.stringify(d.tabs)} 大图=${d.hasPreviewImg}`);
    console.log(d.body.slice(0, 600));
    await page.screenshot({ path: `${SHOT}/${tag}.png` });
    return d;
};

await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(700);
await page.fill('input[name="email"]', 'admin@example.com');
await page.fill('input[name="password"]', process.env.VERIFY_PW);
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes('/login'), null, { timeout: 60000 });
await page.waitForTimeout(1000);

await page.goto(`${BASE}/import`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
await page.locator('input[type=file][accept="image/*"]').first().setInputFiles(IMG);
await page.waitForTimeout(2500);
await page.locator('[role=dialog] button:has-text("手工框选")').click();
await page.waitForTimeout(1200);
const box = await page.locator('[role=dialog] img').first().boundingBox();
const draw = async (y1, y2) => {
    const x1 = box.x + box.width * 0.08, x2 = box.x + box.width * 0.92;
    await page.mouse.move(x1, box.y + box.height * y1);
    await page.mouse.down();
    await page.mouse.move(x2, box.y + box.height * y2, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(500);
};
await draw(0.05, 0.47);
await draw(0.52, 0.95);
await page.locator('[role=dialog] button').filter({ hasText: /导入\s*2\s*道题/ }).first().click();
await page.waitForTimeout(5000);
const draftUrl = page.url();
console.log('批次页:', draftUrl);
await probe('01-解析前-2段式');

// 点第 2 题 Tab，看左图定位框是否联动（aria-selected）
const tab2 = page.locator('[role="tab"]').nth(1);
if (await tab2.count()) {
    await tab2.click();
    await page.waitForTimeout(1200);
    const sel = await page.evaluate(() => [...document.querySelectorAll('[role="tab"]')].map((e) => `${e.textContent.trim()}:${e.getAttribute('aria-selected')}`));
    console.log('点第2题后 tab 状态:', JSON.stringify(sel));
    await page.screenshot({ path: `${SHOT}/02-解析前-点第2题.png` });
}

// 解析
const startBtn = page.locator('button').filter({ hasText: /解析\s*\d+\s*题/ }).first();
if (await startBtn.count()) {
    await startBtn.click();
    await page.waitForTimeout(6000);
    await probe('03-解析后-校准页');
}
console.log('BATCH_URL=' + draftUrl);
await b.close();