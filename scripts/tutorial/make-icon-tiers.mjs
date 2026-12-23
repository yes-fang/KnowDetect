import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = "/tmp/icon-design";
mkdirSync(OUT, { recursive: true });

const BASE_DEFS = `
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#1E3A6E"/><stop offset="1" stop-color="#0B1220"/>
    </linearGradient>
    <linearGradient id="ring" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#7DD3FC"/><stop offset="1" stop-color="#0284C7"/>
    </linearGradient>
  </defs>
  <rect width="256" height="256" rx="56" fill="url(#bg)"/>`;

/* ≥128px：三条学科线 + 对勾 */
const FULL = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">${BASE_DEFS}
  <line x1="160" y1="160" x2="206" y2="206" stroke="url(#ring)" stroke-width="21" stroke-linecap="round"/>
  <circle cx="116" cy="116" r="72" fill="none" stroke="url(#ring)" stroke-width="18"/>
  <circle cx="116" cy="116" r="63" fill="#0E1B33"/>
  <g stroke-width="9" stroke-linecap="round">
    <line x1="74" y1="88" x2="128" y2="88" stroke="#60A5FA"/>
    <line x1="74" y1="110" x2="118" y2="110" stroke="#C084FC"/>
    <line x1="74" y1="132" x2="104" y2="132" stroke="#FBBF24"/>
  </g>
  <path d="M116 160 L129 173 L158 142" fill="none" stroke="#34D399" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

/* 64/48px：两条线 + 粗对勾 */
const SMALL = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">${BASE_DEFS}
  <line x1="158" y1="158" x2="206" y2="206" stroke="url(#ring)" stroke-width="24" stroke-linecap="round"/>
  <circle cx="116" cy="116" r="72" fill="none" stroke="url(#ring)" stroke-width="21"/>
  <circle cx="116" cy="116" r="63" fill="#0E1B33"/>
  <g stroke-width="13" stroke-linecap="round">
    <line x1="76" y1="94" x2="124" y2="94" stroke="#60A5FA"/>
    <line x1="76" y1="120" x2="106" y2="120" stroke="#FBBF24"/>
  </g>
  <path d="M118 156 L131 169 L162 136" fill="none" stroke="#34D399" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

/* 32px 及以下：放大镜 + 粗对勾，去掉所有文字线，手柄加粗 */
const TINY = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">${BASE_DEFS}
  <line x1="158" y1="158" x2="202" y2="202" stroke="url(#ring)" stroke-width="30" stroke-linecap="round"/>
  <circle cx="116" cy="116" r="74" fill="none" stroke="url(#ring)" stroke-width="26"/>
  <circle cx="116" cy="116" r="61" fill="#0E1B33"/>
  <path d="M92 120 L112 144 L150 100" fill="none" stroke="#34D399" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const at = (svg, s) => svg.replace('width="256" height="256"', `width="${s}" height="${s}"`);

const page = await (await chromium.launch()).newPage({ viewport: { width: 1040, height: 300 }, deviceScaleFactor: 2 });
const html = `<html><body style="margin:0;background:#0b0e14;color:#e6edf3;font-family:system-ui,-apple-system,'Noto Sans CJK SC',sans-serif">
<div style="padding:26px 32px;display:flex;gap:46px;align-items:flex-end">
  ${[
        ["256 / 128", FULL, 128],
        ["64 / 48", SMALL, 64],
        ["32", TINY, 32],
    ]
        .map(
            ([label, svg, size]) => `<div style="text-align:center">
    <div style="width:128px;height:128px;margin:0 auto">${at(svg, 128)}</div>
    <div style="font-size:12px;color:#9aa4b2;margin-top:10px">${label} 用这一版</div>
    <div style="margin-top:10px;width:${size}px;height:${size}px;margin-left:auto;margin-right:auto">${at(svg, size)}</div>
    <div style="font-size:10px;color:#6b7280;margin-top:6px">实际 ${size}px</div>
  </div>`,
        )
        .join("")}
</div></body></html>`;

writeFileSync(`${OUT}/tiers.html`, html, "utf8");
await page.goto(`file://${OUT}/tiers.html`);
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/tiers.png`, fullPage: true });

for (const [s, svg] of [
    [512, FULL],
    [256, FULL],
    [128, FULL],
    [64, SMALL],
    [48, SMALL],
    [32, TINY],
    [16, TINY],
]) {
    const b = await chromium.launch();
    const p = await b.newPage({ viewport: { width: s, height: s } });
    await p.setContent(`<body style="margin:0">${at(svg, s)}</body>`);
    await p.screenshot({ path: `${OUT}/icon-${s}.png`, omitBackground: true });
    await b.close();
}
console.log("done");
process.exit(0);
