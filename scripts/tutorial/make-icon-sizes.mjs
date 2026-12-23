import { chromium } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const OUT = "/tmp/icon-design";
mkdirSync(OUT, { recursive: true });

/* 完整版（≥128px）：三条学科线 + 对勾 */
const FULL = `
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bg2" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#1E3A6E"/><stop offset="1" stop-color="#0B1220"/>
    </linearGradient>
    <linearGradient id="ring2" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#7DD3FC"/><stop offset="1" stop-color="#0284C7"/>
    </linearGradient>
  </defs>
  <rect width="256" height="256" rx="56" fill="url(#bg2)"/>
  <line x1="160" y1="160" x2="206" y2="206" stroke="url(#ring2)" stroke-width="21" stroke-linecap="round"/>
  <circle cx="116" cy="116" r="72" fill="none" stroke="url(#ring2)" stroke-width="18"/>
  <circle cx="116" cy="116" r="63" fill="#0E1B33"/>
  <g stroke-width="9" stroke-linecap="round">
    <line x1="74" y1="88" x2="128" y2="88" stroke="#60A5FA"/>
    <line x1="74" y1="110" x2="118" y2="110" stroke="#C084FC"/>
    <line x1="74" y1="132" x2="104" y2="132" stroke="#FBBF24"/>
  </g>
  <path d="M116 160 L129 173 L158 142" fill="none" stroke="#34D399" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

/* 简化版（≤64px）：两条更粗的线 + 更大更粗的对勾，间距拉开 */
const SMALL = `
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bg2" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#1E3A6E"/><stop offset="1" stop-color="#0B1220"/>
    </linearGradient>
    <linearGradient id="ring2" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#7DD3FC"/><stop offset="1" stop-color="#0284C7"/>
    </linearGradient>
  </defs>
  <rect width="256" height="256" rx="56" fill="url(#bg2)"/>
  <line x1="160" y1="160" x2="206" y2="206" stroke="url(#ring2)" stroke-width="24" stroke-linecap="round"/>
  <circle cx="116" cy="116" r="72" fill="none" stroke="url(#ring2)" stroke-width="21"/>
  <circle cx="116" cy="116" r="63" fill="#0E1B33"/>
  <g stroke-width="13" stroke-linecap="round">
    <line x1="76" y1="96" x2="126" y2="96" stroke="#60A5FA"/>
    <line x1="76" y1="124" x2="108" y2="124" stroke="#FBBF24"/>
  </g>
  <path d="M118 154 L131 167 L160 136" fill="none" stroke="#34D399" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const at = (svg, s) => svg.replace('width="256" height="256"', `width="${s}" height="${s}"`);

const page = await (await chromium.launch()).newPage({ viewport: { width: 1020, height: 520 }, deviceScaleFactor: 2 });
const html = `<html><body style="margin:0;background:#0b0e14;color:#e6edf3;font-family:system-ui,-apple-system,'Noto Sans CJK SC',sans-serif">
<div style="padding:30px 34px">
  <div style="font-size:15px;font-weight:600;margin-bottom:18px">标准版（≥128px）与小尺寸简化版对比</div>
  <div style="display:flex;gap:40px;align-items:flex-start">
    <div>
      <div style="width:200px;height:200px">${at(FULL, 200)}</div>
      <div style="font-size:12px;color:#9aa4b2;margin-top:8px">标准版 · 3 条线 + 对勾</div>
    </div>
    <div>
      <div style="width:200px;height:200px">${at(SMALL, 200)}</div>
      <div style="font-size:12px;color:#9aa4b2;margin-top:8px">简化版 · 2 条线 + 粗对勾</div>
    </div>
    <div style="flex:1">
      <div style="font-size:13px;color:#9aa4b2;line-height:1.8;margin-bottom:12px">
        小尺寸（64/48/32）用简化版：<br>
        元素从 4 个降到 3 个，线粗 9→13，对勾 12→16<br>
        避免 32px 时三条线和对勾糊在一起
      </div>
      <div style="display:flex;gap:20px;align-items:flex-end">
        ${[128, 64, 48, 32]
            .map((s) => {
                const svg = s >= 128 ? FULL : SMALL;
                return `<div style="text-align:center"><div style="width:${s}px;height:${s}px">${at(svg, s)}</div><div style="font-size:10px;color:#6b7280;margin-top:6px">${s}</div></div>`;
            })
            .join("")}
      </div>
    </div>
  </div>
</div></body></html>`;

writeFileSync(`${OUT}/sizes.html`, html, "utf8");
await page.goto(`file://${OUT}/sizes.html`);
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/sizes.png`, fullPage: true });

// 导出可直接替换的 PNG：256 标准、128 标准、64/32 简化
const exports = [
    [256, FULL],
    [128, FULL],
    [64, SMALL],
    [48, SMALL],
    [32, SMALL],
];
for (const [s, svg] of exports) {
    const b = await chromium.launch();
    const p = await b.newPage({ viewport: { width: s, height: s } });
    await p.setContent(`<body style="margin:0">${at(svg, s)}</body>`);
    await p.screenshot({ path: `${OUT}/export-${s}.png`, omitBackground: true });
    await b.close();
}
// 512 主图（PWA / 商店用）
{
    const b = await chromium.launch();
    const p = await b.newPage({ viewport: { width: 512, height: 512 } });
    await p.setContent(`<body style="margin:0">${at(FULL, 512)}</body>`);
    await p.screenshot({ path: `${OUT}/export-512.png`, omitBackground: true });
    await b.close();
}
console.log("done");
process.exit(0);
