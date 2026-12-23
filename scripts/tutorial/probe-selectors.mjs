import { chromium } from 'playwright';
const BASE = 'http://127.0.0.1:8802';
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
const page = await ctx.newPage();
await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(600);
await page.fill('input[name="email"]', 'admin@example.com');
await page.fill('input[name="password"]', process.env.VERIFY_PW);
await page.click('button[type="submit"]');
await page.waitForFunction(() => !location.pathname.includes('/login'), null, { timeout: 60000 });
await page.waitForLoadState('networkidle').catch(() => {});
await page.waitForTimeout(1200);

const probe = async (path, needles) => {
    await page.goto(BASE + path, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(1200);
    const out = await page.evaluate((needles) => {
        const desc = (el) => {
            if (!el) return null;
            const parts = [el.tagName.toLowerCase()];
            if (el.id) parts.push(`#${el.id}`);
            if (el.className && typeof el.className === 'string') parts.push('.' + el.className.trim().split(/\s+/).slice(0, 3).join('.'));
            if (el.getAttribute('name')) parts.push(`[name=${el.getAttribute('name')}]`);
            if (el.getAttribute('data-testid')) parts.push(`[data-testid=${el.getAttribute('data-testid')}]`);
            const r = el.getBoundingClientRect();
            return { sel: parts.join(''), text: (el.innerText || '').trim().slice(0, 40), rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] };
        };
        const res = {};
        for (const n of needles) {
            const all = [...document.querySelectorAll('div,section,button,label,a,select,input,form,h1,h2,h3,textarea')];
            const hit = all.filter((el) => (el.innerText || el.getAttribute('placeholder') || '').includes(n));
            // 取包含该文字的最深元素，再取它的「合适容器」（父级带 class 的块）
            const deepest = hit.sort((a, b) => (a.innerText || '').length - (b.innerText || '').length)[0];
            res[n] = desc(deepest);
        }
        res.__selects = [...document.querySelectorAll('select')].map(desc);
        res.__tabs = [...document.querySelectorAll('[role=tab],button')].map((b) => (b.innerText || '').trim()).filter(Boolean).slice(0, 30);
        return res;
    }, needles);
    console.log(`\n===== ${path} =====`);
    console.log(JSON.stringify(out, null, 1));
};
await probe('/import', ['拖拽图片到此处', '拍照上传', '手动输入', '导入题库文件', '识别小贴士', '学段学科']);
await probe('/import-tasks', ['待校对', '继续校对', '多题录入']);
await probe('/notebooks', ['我的错题本', '新建错题本']);
await browser.close();
