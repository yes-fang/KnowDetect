import { chromium } from "playwright";

/**
 * 拍照批改 v1 验证：
 * A. 安全上下文（127.0.0.1）+ 假摄像头 → 取景框 + 快门 + 缩略图 + 完成
 * B. 非安全上下文（localhost）→ 降级提示 + 系统相机按钮
 */

const LOCAL = "http://127.0.0.1:8803";
const LAN = "http://localhost:8803";
const PW = process.env.PW;

const browser = await chromium.launch({
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
});

async function login(page, base) {
    await page.goto(`${base}/login`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500); // 等 React 水合，否则填进去的值会被重置成空
    await page.fill('input[name="email"]', "admin@example.com");
    await page.fill('input[name="password"]', PW);
    await page.click('button[type="submit"]');
    await page.waitForFunction(() => !location.pathname.includes("/login"), null, { timeout: 60000 });
    await page.waitForTimeout(1200);
}

// ---------- A. 安全上下文 ----------
const ctxA = await browser.newContext({
    viewport: { width: 390, height: 844 },
    is_mobile: true,
    has_touch: true,
    permissions: ["camera"],
});
const pageA = await ctxA.newPage();
await login(pageA, LOCAL);
await pageA.goto(`${LOCAL}/homework`, { waitUntil: "networkidle" });
await pageA.waitForTimeout(1200);

const btn = await pageA.$('button:has-text("拍照批改")');
console.log("A1 拍照批改按钮:", !!btn);
await btn.click();
await pageA.waitForTimeout(3000);

const aState = await pageA.evaluate(() => {
    const video = document.querySelector("video");
    const grid = document.querySelectorAll(".pointer-events-none.absolute.inset-0 .bg-white\\/45").length;
    const shutter = document.querySelector('button[aria-label="拍照"]');
    const text = document.body.innerText;
    return {
        hasVideo: !!video,
        videoReady: video ? video.videoWidth > 0 : false,
        videoSize: video ? `${video.videoWidth}x${video.videoHeight}` : null,
        gridLines: grid,
        hasShutter: !!shutter,
        fallbackShown: text.includes("局域网 http") || text.includes("系统相机"),
    };
});
console.log("A2 取景框状态:", JSON.stringify(aState));

if (aState.hasShutter) {
    // 拍两张
    await pageA.click('button[aria-label="拍照"]');
    await pageA.waitForTimeout(700);
    await pageA.click('button[aria-label="拍照"]');
    await pageA.waitForTimeout(700);
    const afterShots = await pageA.evaluate(() => {
        const thumbs = document.querySelectorAll('img[alt^="第 "]').length;
        const done = [...document.querySelectorAll("button")].find((b) => /^完成（\d+）$/.test(b.innerText.trim()));
        return { thumbs, doneLabel: done?.innerText.trim() ?? null };
    });
    console.log("A3 连拍两张:", JSON.stringify(afterShots));
    await pageA.screenshot({ path: "/tmp/camera-A.png" });

    // 删掉一张
    const del = await pageA.$('button[aria-label="删除第 1 张"]');
    if (del) {
        await del.click();
        await pageA.waitForTimeout(400);
    }
    const afterDel = await pageA.evaluate(() => document.querySelectorAll('img[alt^="第 "]').length);
    console.log("A4 删除一张后剩余:", afterDel);
}

// ---------- B. 非安全上下文（局域网 IP） ----------
const ctxB = await browser.newContext({ viewport: { width: 390, height: 844 }, is_mobile: true, has_touch: true });
const pageB = await ctxB.newPage();
await login(pageB, LAN);
await pageB.goto(`${LAN}/homework`, { waitUntil: "networkidle" });
await pageB.waitForTimeout(1200);
const btnB = await pageB.$('button:has-text("拍照批改")');
await btnB.click();
await pageB.waitForTimeout(1500);
const bState = await pageB.evaluate(() => ({
    secure: window.isSecureContext,
    hasMediaDevices: !!navigator.mediaDevices,
    text: document.body.innerText.slice(0, 400).replace(/\n{2,}/g, "\n"),
    hasSystemCamBtn: document.body.innerText.includes("用系统相机拍"),
    captureInput: !!document.querySelector('input[capture="environment"]'),
}));
console.log("B 局域网降级:", JSON.stringify(bState, null, 1));
await pageB.screenshot({ path: "/tmp/camera-B.png" });

await browser.close();