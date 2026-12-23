import { chromium } from "playwright";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const bcrypt = require("bcryptjs");
const { execSync } = require("node:child_process");

// 1. 先确认密码哈希能通过
const hash = execSync(
    `python3 -c "import sqlite3;c=sqlite3.connect('file:/tmp/tut-shadow/knowdetect.db?mode=ro',uri=True);print(c.execute(\\"select password from User where email='admin@example.com'\\").fetchone()[0])"`,
)
    .toString()
    .trim();
console.log("hash:", hash.slice(0, 7), "compare:", bcrypt.compareSync("Preview2026!", hash));

// 2. 试着登录，看卡在哪
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
page.on("console", (m) => console.log("[console]", m.type(), m.text().slice(0, 120)));
page.on("response", (r) => {
    if (r.url().includes("/api/auth") || r.status() >= 400) {
        console.log("[resp]", r.status(), r.url().slice(0, 90));
    }
});

await page.goto("http://127.0.0.1:8803/login", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(1500);
await page.fill('input[name="email"]', "admin@example.com");
await page.fill('input[name="password"]', "Preview2026!");
await page.waitForTimeout(300);
console.log("buttons:", await page.$$eval("button", (bs) => bs.map((b) => `${b.type}:${b.innerText.trim().slice(0, 12)}`)));
await page.click('button[type="submit"]').catch(() => page.keyboard.press("Enter"));
await page.waitForTimeout(6000);
console.log("URL:", page.url());
console.log("body:", (await page.innerText("body")).replace(/\s+/g, " ").slice(0, 200));
await page.screenshot({ path: "/tmp/login-debug.png" });
await browser.close();
