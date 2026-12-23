/**
 * 前端回归采集：对一批真实错题逐题打开详情页，采集可判定的指标。
 * 由 scripts/regress-ui.py 调用（它负责临时账号、归属转移、与数据库基准比对）。
 *
 * 输出：JSON 数组到 stdout，每项 { sid, ...metrics }
 */
import { createRequire } from "node:module";
const require = createRequire("/path/to/knowdetect-src/package.json");
const { chromium } = require("playwright");

const urls = JSON.parse(process.env.URLS);
const signatures = JSON.parse(process.env.SIGNATURES || "{}");
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const context = await browser.newContext({ viewport: { width: 1680, height: 1000 } });
const page = await context.newPage();

const jsErrors = [];
page.on("pageerror", (error) => jsErrors.push(String(error).slice(0, 120)));

await page.goto("http://127.0.0.1:8801/login", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(1500);
await page.fill('input[name="email"]', process.env.EMAIL);
await page.fill('input[name="password"]', process.env.PW);
await page.click('button[type="submit"]');
await page.waitForTimeout(9000);

const results = [];
for (const [sid, url] of Object.entries(urls)) {
    jsErrors.length = 0;
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3500);
    const metrics = await page.evaluate((signature) => {
        // 题干不一定在 .markdown-content 里（笔算表、多列块、纯文本行都是别的结构），
        // 因此按「包含题干特征串的最小容器」来定位，避免把整页导航算进正文
        // 主内容区（不含左侧导航）：笔算表、多列块、纯文本行的渲染结构各不相同，
        // 统一按 main 的文本量做「相对基线」比对，比逐题抠容器更可靠
        const main = document.querySelector("main") || document.body;
        const stemText = main.innerText || "";
        void signature;
        // KaTeX 会把 TeX 源码塞进 MathML 的 <annotation>，innerText 里能看到 \times，
        // 那是渲染产物、不是残留：先克隆主内容区并剔除 .katex 再取文本
        const clone = (document.querySelector("main") || document.body).cloneNode(true);
        clone.querySelectorAll(".katex, annotation").forEach((node) => node.remove());
        const bodyText = clone.innerText || "";
        const blanks = (stemText.match(/＿+/g) ?? []).map((run) => run.length);
        const grids = [...document.querySelectorAll('ul[style*="grid"], div[style*="grid-template-columns"]')];
        const optionGrid = grids.find((grid) => grid.tagName === "UL");
        const doc = document.documentElement;
        return {
            stemLength: stemText.replace(/\s+/g, "").length,
            maxBlank: blanks.length > 0 ? Math.max(...blanks) : 0,
            parenBlank: /[（(][＿_]{2,}[）)]/.test(stemText),
            optionColumns: optionGrid ? getComputedStyle(optionGrid).gridTemplateColumns.split(" ").length : null,
            overflowX: doc.scrollWidth > doc.clientWidth + 2,
            residue: {
                underlineTag: /<u>|<\/u>/.test(bodyText),
                metaLine: /图示[:：]|配图[:：]/.test(bodyText),
                rawUnderscore: /_{2,}/.test(stemText),
                rawDollar: /\$/.test(stemText),
                latexTimes: /\\times/.test(bodyText),
            },
            writingLines: [...document.querySelectorAll("div.border-b")].filter(
                (node) => (node.className || "").toString().includes("w-full"),
            ).length,
            centeredTitle: [...document.querySelectorAll("*")].some(
                (node) =>
                    typeof node.className === "string" &&
                    node.className.includes("text-center") &&
                    (node.textContent || "").trim().length > 1 &&
                    (node.textContent || "").trim().length < 30,
            ),
        };
    }, signatures[sid] ?? "");
    results.push({ sid, ...metrics, jsErrors: [...jsErrors] });
}
await browser.close();
console.log(JSON.stringify(results));
