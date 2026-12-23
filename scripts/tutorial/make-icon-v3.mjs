import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = "/tmp/icon-v3";
mkdirSync(OUT, { recursive: true });

/* ── A：玻璃放大镜（深色底 + 发光玻璃镜片 + 金属镜框）────────────── */
const GLASS = `
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="aBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#312E81"/><stop offset="0.5" stop-color="#1E1B4B"/><stop offset="1" stop-color="#0B1020"/>
    </linearGradient>
    <radialGradient id="aGlow" cx="0.5" cy="0.35" r="0.6">
      <stop offset="0" stop-color="#38BDF8" stop-opacity="0.45"/><stop offset="1" stop-color="#38BDF8" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="aMetal" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#F8FAFC"/><stop offset="0.45" stop-color="#94A3B8"/><stop offset="1" stop-color="#475569"/>
    </linearGradient>
    <linearGradient id="aGlass" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#BAE6FD" stop-opacity="0.55"/><stop offset="1" stop-color="#0EA5E9" stop-opacity="0.28"/>
    </linearGradient>
    <filter id="aBlur" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="9"/>
    </filter>
  </defs>
  <rect width="256" height="256" rx="58" fill="url(#aBg)"/>
  <rect width="256" height="256" rx="58" fill="url(#aGlow)"/>

  <!-- 光晕 -->
  <circle cx="112" cy="108" r="66" fill="#22D3EE" opacity="0.35" filter="url(#aBlur)"/>

  <!-- 镜柄：金属渐变 -->
  <line x1="163" y1="163" x2="205" y2="205" stroke="url(#aMetal)" stroke-width="17" stroke-linecap="round"/>
  <line x1="166" y1="166" x2="202" y2="202" stroke="#0F172A" stroke-width="5" stroke-linecap="round" opacity="0.35"/>

  <!-- 镜框 -->
  <circle cx="112" cy="108" r="60" fill="none" stroke="url(#aMetal)" stroke-width="13"/>
  <!-- 镜片 -->
  <circle cx="112" cy="108" r="54" fill="url(#aGlass)"/>
  <!-- 玻璃高光弧 -->
  <path d="M74 82 A46 46 0 0 1 118 62" fill="none" stroke="#FFFFFF" stroke-width="9" stroke-linecap="round" opacity="0.75"/>
  <path d="M74 82 A46 46 0 0 1 118 62" fill="none" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" opacity="0.95"/>
  <!-- 镜片里的微弱星点 -->
  <circle cx="130" cy="122" r="3" fill="#fff" opacity="0.8"/>
  <circle cx="100" cy="128" r="2" fill="#fff" opacity="0.6"/>
  <circle cx="128" cy="92" r="2.2" fill="#fff" opacity="0.7"/>
</svg>`;

/* ── B：立体书本 + 发光星（致敬原图标的书本，但极简）────────────── */
const BOOK = `
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#60A5FA"/><stop offset="1" stop-color="#4338CA"/>
    </linearGradient>
    <linearGradient id="bPageL" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#E2E8F0"/>
    </linearGradient>
    <linearGradient id="bPageR" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#F8FAFC"/><stop offset="1" stop-color="#CBD5E1"/>
    </linearGradient>
    <linearGradient id="bStar" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FEF08A"/><stop offset="1" stop-color="#F59E0B"/>
    </linearGradient>
    <filter id="bBlur" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="10"/>
    </filter>
  </defs>
  <rect width="256" height="256" rx="58" fill="url(#bBg)"/>

  <!-- 星的光晕 -->
  <circle cx="128" cy="86" r="34" fill="#FDE68A" opacity="0.45" filter="url(#bBlur)"/>

  <!-- 书本：两页展开，中间书脊 -->
  <path d="M40 96 Q84 84 126 96 L126 196 Q84 184 40 196 Z" fill="url(#bPageL)"/>
  <path d="M216 96 Q172 84 130 96 L130 196 Q172 184 216 196 Z" fill="url(#bPageR)"/>
  <!-- 书脊阴影 -->
  <path d="M126 96 L130 96 L130 196 L126 196 Z" fill="#94A3B8" opacity="0.55"/>
  <!-- 页面线 -->
  <g stroke="#94A3B8" stroke-width="5" stroke-linecap="round" opacity="0.55">
    <line x1="58" y1="122" x2="108" y2="116"/>
    <line x1="58" y1="144" x2="108" y2="138"/>
    <line x1="58" y1="166" x2="94" y2="161"/>
    <line x1="148" y1="116" x2="198" y2="122"/>
    <line x1="148" y1="138" x2="198" y2="144"/>
    <line x1="148" y1="161" x2="182" y2="166"/>
  </g>

  <!-- 发光的四角星 -->
  <path d="M128 40 L137 70 L168 80 L137 90 L128 122 L119 90 L88 80 L119 70 Z" fill="url(#bStar)"/>
  <path d="M128 56 L133 74 L152 80 L133 86 L128 105 L123 86 L104 80 L123 74 Z" fill="#FFFBEB" opacity="0.85"/>
</svg>`;

/* ── C：侦探帽（精致渐变 + 帽檐高光 + 金星徽）──────────────────── */
const HAT = `
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="cBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#1E293B"/><stop offset="1" stop-color="#020617"/>
    </linearGradient>
    <linearGradient id="cHat" x1="0" y1="0" x2="0.6" y2="1">
      <stop offset="0" stop-color="#7C4A2D"/><stop offset="0.5" stop-color="#5B3420"/><stop offset="1" stop-color="#3B1F10"/>
    </linearGradient>
    <linearGradient id="cBand" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#B45309"/><stop offset="0.5" stop-color="#F59E0B"/><stop offset="1" stop-color="#B45309"/>
    </linearGradient>
    <linearGradient id="cStar" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FEF3C7"/><stop offset="1" stop-color="#F59E0B"/>
    </linearGradient>
    <filter id="cBlur" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="12"/>
    </filter>
  </defs>
  <rect width="256" height="256" rx="58" fill="url(#cBg)"/>
  <!-- 暖色底光 -->
  <circle cx="128" cy="140" r="80" fill="#F59E0B" opacity="0.22" filter="url(#cBlur)"/>

  <!-- 帽顶（猎鹿帽：圆顶 + 前后小尖） -->
  <path d="M56 148 Q54 84 128 76 Q202 84 200 148 Z" fill="url(#cHat)"/>
  <!-- 顶部两个小突起 -->
  <path d="M96 78 Q104 58 118 70 Z" fill="#5B3420"/>
  <path d="M160 78 Q152 58 138 70 Z" fill="#5B3420"/>
  <!-- 帽檐 -->
  <path d="M36 150 Q128 132 220 150 Q220 168 128 172 Q36 168 36 150 Z" fill="#3B1F10"/>
  <!-- 帽檐高光 -->
  <path d="M44 150 Q128 136 212 150" fill="none" stroke="#8B5A3C" stroke-width="4" stroke-linecap="round" opacity="0.7"/>

  <!-- 帽带 -->
  <path d="M58 140 Q128 128 198 140 L198 152 Q128 140 58 152 Z" fill="url(#cBand)"/>

  <!-- 金星徽 -->
  <path d="M128 158 L134 176 L153 177 L138 188 L143 207 L128 196 L113 207 L118 188 L103 177 L122 176 Z" fill="url(#cStar)"/>
</svg>`;

const at = (svg, s) => svg.replace('width="256" height="256"', `width="${s}" height="${s}"`);

const page = await (await chromium.launch()).newPage({ viewport: { width: 1180, height: 520 }, deviceScaleFactor: 2 });
const html = `<html><body style="margin:0;background:#0a0d14;color:#e6edf3;font-family:system-ui,-apple-system,'Noto Sans CJK SC',sans-serif">
<div style="padding:30px 34px">
  <div style="font-size:15px;font-weight:600;margin-bottom:20px">全新方向 · 精致质感（渐变 / 玻璃 / 发光），不做卡通手绘</div>
  <div style="display:flex;gap:40px">
    ${[
        ["A · 玻璃放大镜", GLASS, "深色底 + 发光玻璃镜片<br>金属镜框与手柄<br>科技感、高级"],
        ["B · 立体书本 + 星", BOOK, "延续原图标「书」的意象<br>但极简、无杂元素<br>明亮、有知识感"],
        ["C · 侦探帽", HAT, "猎鹿帽 + 金星徽<br>深色底 + 暖光<br>最有「侦探」气质"],
    ]
        .map(
            ([title, svg, desc]) => `<div style="text-align:center;width:330px">
    <div style="width:220px;height:220px;margin:0 auto">${at(svg, 220)}</div>
    <div style="margin-top:12px;font-size:16px;font-weight:600">${title}</div>
    <div style="margin-top:6px;font-size:12px;line-height:1.6;color:#9aa4b2">${desc}</div>
    <div style="margin-top:14px;display:flex;gap:14px;justify-content:center;align-items:flex-end">
      ${[64, 32]
          .map(
              (s) => `<div style="text-align:center"><div style="width:${s}px;height:${s}px">${at(svg, s)}</div><div style="font-size:10px;color:#6b7280;margin-top:4px">${s}</div></div>`,
          )
          .join("")}
    </div>
  </div>`,
        )
        .join("")}
  </div>
</div></body></html>`;

writeFileSync(`${OUT}/compare-v3.html`, html, "utf8");
await page.goto(`file://${OUT}/compare-v3.html`);
await page.waitForTimeout(700);
await page.screenshot({ path: `${OUT}/compare-v3.png`, fullPage: true });

for (const [name, svg] of [["glass", GLASS], ["book", BOOK], ["hat", HAT]]) {
    for (const s of [256, 64]) {
        const b = await chromium.launch();
        const p = await b.newPage({ viewport: { width: s, height: s } });
        await p.setContent(`<body style="margin:0">${at(svg, s)}</body>`);
        await p.screenshot({ path: `${OUT}/${name}-${s}.png`, omitBackground: true });
        await b.close();
    }
}
console.log("done");
process.exit(0);