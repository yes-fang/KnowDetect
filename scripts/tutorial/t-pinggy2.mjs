import { chromium } from "playwright";
const U = process.env.U;
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const p = await ctx.newPage();
await p.goto(`${U}/login`, { waitUntil: "domcontentloaded", timeout: 60000 });
await p.waitForTimeout(2500);
// 点 Enter site
const enter = await p.$('text=Enter site');
if (enter) { await enter.click(); await p.waitForTimeout(3000); }
console.log("URL:", p.url());
const txt = (await p.innerText("body")).replace(/\n{2,}/g, "\n").slice(0, 300);
console.log("--- 内容 ---"); console.log(txt);
console.log("有登录表单:", !!(await p.$('input[name="email"]')));
await p.screenshot({ path: "/tmp/pinggy-after.png" });
await b.close();
