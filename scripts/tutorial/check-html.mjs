import { chromium } from 'playwright';
const DIR = process.env.DIR || '/path/to/knowdetect-docs/使用教程-20261126';
const OUT = '/tmp/tut-html';
import fs from 'node:fs';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1200, height: 1000 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
for (const [f, name] of [['index.html', 'index'], ['01-登录与工作台.html', 'ch01'], ['02-录入错题.html', 'ch02']]) {
    await page.goto('file://' + encodeURI(DIR + '/' + f));
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
    const h = await page.evaluate(() => document.body.scrollHeight);
    console.log(f, '高度', h, '图片数', await page.$$eval('img', (e) => e.length));
}
await browser.close();
