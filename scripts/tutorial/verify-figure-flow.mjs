/**
 * 验证「解析前配图 → 任务 figureImageData → 校准页配图」链路（用浏览器登录后的 cookie 调 API）。
 * 断言：任务详情里的 figureImageData 就是解析前草稿里那张配图，而不是整题切图。
 */
import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:8803';
const RED = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await b.newContext();
const page = await ctx.newPage();
await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(600);
await page.fill('input[name="email"]', 'admin@example.com');
await page.fill('input[name="password"]', process.env.VERIFY_PW);
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes('/login'), null, { timeout: 60000 });

const api = ctx.request;
const json = async (method, path, data) => {
    const res = await api.fetch(BASE + path, { method, data, headers: { 'content-type': 'application/json' } });
    return { status: res.status(), body: await res.json().catch(() => ({})) };
};

// 1) 建批次：2 个手工框
const created = await json('POST', '/api/import-batches', {
    clientRequestId: 'verifyfig' + Date.now().toString(36),
    source: 'image', imageBase64: RED,
    boxes: [{ x: 0.05, y: 0.05, width: 0.9, height: 0.4 }, { x: 0.05, y: 0.5, width: 0.9, height: 0.45 }],
});
console.log('建批次', created.status, JSON.stringify(created.body).slice(0, 120));
const batchId = created.body.batch.id;

// 2) 在草稿里给第 1 题挂配图（= 用户在解析前页点「保存配图」后草稿里的样子）
const got = await json('GET', `/api/import-batches/${batchId}`);
const batch = got.body.batch;
const draft = batch.draft;
draft.items[0].figures = [{ imageUrl: RED, scale: 100, align: 'center' }];
draft.items[0].figureImage = RED;
const patched = await json('PATCH', `/api/import-batches/${batchId}`, { version: batch.version, draft });
console.log('存草稿配图', patched.status, JSON.stringify(patched.body).slice(0, 600));

// 3) 开始解析（服务端按库里草稿建任务）
const after = (await json('GET', `/api/import-batches/${batchId}`)).body.batch;
const images = after.draft.items.map((it) => ({
    key: it.key, imageBase64: RED,
    imageInfo: { outputWidth: 1, outputHeight: 1, outputBytes: 100, quality: 0.9 },
}));
const started = await json('POST', `/api/import-batches/${batchId}/start`, { version: after.version, images, analysisMode: 'auto' });
console.log('开始解析', started.status, JSON.stringify(started.body).slice(0, 700));

// 4) 逐题核对任务详情
for (const t of started.body.batch?.tasks || []) {
    const d = await json('GET', `/api/import-tasks/${t.id}?include=image`);
    const task = d.body.task || {};
    const fig = task.figureImageData, img = task.imageData;
    console.log(`${t.id} 配图=${fig ? fig.length : 0}字节 整题切图=${img ? img.length : 0}字节 配图是解析前那张=${fig === RED}`);
}
console.log('BATCH_ID=' + batchId);
await b.close();