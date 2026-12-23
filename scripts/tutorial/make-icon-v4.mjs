import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = "/tmp/icon-v4";
mkdirSync(OUT, { recursive: true });

const OWL = `
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0" stop-color="#FFE3A8"/><stop offset="1" stop-color="#FFC46B"/>
    </linearGradient>
    <linearGradient id="body" x1="0.2" y1="0" x2="0.8" y2="1">
      <stop offset="0" stop-color="#B5855C"/><stop offset="1" stop-color="#8A5C38"/>
    </linearGradient>
    <linearGradient id="wing" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#9A6A45"/><stop offset="1" stop-color="#6F4526"/>
    </linearGradient>
    <linearGradient id="hat" x1="0" y1="0" x2="0.3" y2="1">
      <stop offset="0" stop-color="#4160D8"/><stop offset="1" stop-color="#233A9E"/>
    </linearGradient>
    <linearGradient id="lens" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#F0FBFF" stop-opacity="0.95"/><stop offset="1" stop-color="#BCE4FF" stop-opacity="0.9"/>
    </linearGradient>
    <linearGradient id="metal" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#F8FBFF"/><stop offset="1" stop-color="#B9C6D8"/>
    </linearGradient>
    <filter id="soft" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="6"/>
    </filter>
  </defs>
  <rect width="256" height="256" rx="58" fill="url(#bg)"/>

  <!-- 落地阴影 -->
  <ellipse cx="120" cy="228" rx="62" ry="11" fill="#C2803A" opacity="0.3" filter="url(#soft)"/>

  <!-- 身体（蛋形，底部略宽） -->
  <path d="M122 64
           C 82 64 58 100 55 146
           C 52 196 82 224 122 224
           C 162 224 192 196 189 146
           C 186 100 162 64 122 64 Z"
        fill="url(#body)"/>

  <!-- 面盘（花生形，浅色） -->
  <circle cx="100" cy="116" r="41" fill="#F2E2CB"/>
  <circle cx="144" cy="116" r="41" fill="#F2E2CB"/>

  <!-- 肚皮 -->
  <path d="M122 150 C 148 150 168 176 166 198 C 164 218 146 228 122 228 C 98 228 80 218 78 198 C 76 176 96 150 122 150 Z"
        fill="#F7EBD8"/>

  <!-- 肚皮羽毛（两列小 U 形） -->
  <g stroke="#C9A684" stroke-width="3" fill="none" stroke-linecap="round" opacity="0.75">
    <path d="M104 168 q6 6 12 0"/>
    <path d="M128 168 q6 6 12 0"/>
    <path d="M94 184 q6 6 12 0"/>
    <path d="M140 184 q6 6 12 0"/>
    <path d="M104 200 q6 6 12 0"/>
    <path d="M128 200 q6 6 12 0"/>
  </g>

  <!-- 左翅膀（垂着，贴合身体） -->
  <path d="M72 138 C 62 162 64 190 78 206 C 84 182 86 158 84 138 Z" fill="url(#wing)"/>

  <!-- 放大镜柄（先画，稍后被右翅末端的“手”压住） -->
  <line x1="222" y1="92" x2="196" y2="118" stroke="url(#metal)" stroke-width="13" stroke-linecap="round"/>
  <line x1="221" y1="93" x2="198" y2="116" stroke="#7E8FA6" stroke-width="4" stroke-linecap="round" opacity="0.5"/>

  <!-- 右翅膀：从身体右侧抬起，末端是圆圆的“手”抓住镜柄 -->
  <path d="M168 176 C 186 172 196 148 196 124 C 196 112 190 104 182 106 C 174 108 170 118 170 128 C 170 146 166 162 160 170 Z"
        fill="url(#wing)"/>
  <circle cx="188" cy="118" r="14" fill="url(#wing)"/>

  <!-- 眼睛 -->
  <circle cx="100" cy="116" r="27" fill="#FFFFFF"/>
  <circle cx="100" cy="119" r="12.5" fill="#2C2230"/>
  <circle cx="95" cy="113" r="5" fill="#FFFFFF"/>

  <circle cx="144" cy="116" r="27" fill="#FFFFFF"/>
  <circle cx="144" cy="119" r="12.5" fill="#2C2230"/>
  <circle cx="139" cy="113" r="5" fill="#FFFFFF"/>

  <!-- 喙 -->
  <path d="M116 137 Q122 156 128 137 Q122 143 116 137 Z" fill="#F0A32E"/>

  <!-- 侦探帽 -->
  <path d="M66 96 Q70 50 122 46 Q174 50 178 96 Z" fill="url(#hat)"/>
  <path d="M56 92 Q122 78 188 92 Q188 106 122 111 Q56 106 56 92 Z" fill="#1B2C7A"/>
  <!-- 帽檐高光 -->
  <path d="M64 92 Q122 81 180 92" stroke="#5E79E8" stroke-width="3.5" fill="none" stroke-linecap="round" opacity="0.8"/>
  <!-- 帽顶羽毛 -->
  <circle cx="122" cy="46" r="8" fill="#1B2C7A"/>

  <!-- 放大镜 -->
  <circle cx="204" cy="74" r="32" fill="none" stroke="#E9EFF8" stroke-width="4"/>
  <circle cx="204" cy="74" r="30" fill="none" stroke="url(#metal)" stroke-width="8"/>
  <circle cx="204" cy="74" r="25" fill="url(#lens)"/>
  <!-- 玻璃高光 -->
  <path d="M188 60 A 24 24 0 0 1 214 52" fill="none" stroke="#FFFFFF" stroke-width="6" stroke-linecap="round" opacity="0.9"/>
  <!-- 镜片里的一个小星星（“发现的线索”） -->
  <path d="M206 68 l2.6 6.4 6.4 2.6 -6.4 2.6 -2.6 6.4 -2.6 -6.4 -6.4 -2.6 6.4 -2.6 Z"
        fill="#FBBF24" opacity="0.95"/>

  <!-- 脚爪（圆润三趾） -->
  <g fill="#F0A32E">
    <path d="M100 224 q-2 10 4 12 q6 2 8 -4 l2 -8 Z"/>
    <path d="M112 224 q0 11 6 12 q6 1 6 -6 l0 -6 Z"/>
    <path d="M124 224 q2 10 8 8 q6 -2 4 -10 l-2 -4 Z"/>
  </g>
  <g fill="#F0A32E">
    <path d="M140 224 q-2 10 4 12 q6 2 8 -4 l2 -8 Z"/>
    <path d="M152 224 q0 11 6 12 q6 1 6 -6 l0 -6 Z"/>
  </g>
</svg>`;

const at = (svg, s) => svg.replace('width="256" height="256"', `width="${s}" height="${s}"`);

const page = await (await chromium.launch()).newPage({ viewport: { width: 800, height: 480 }, deviceScaleFactor: 2 });
const html = `<html><body style="margin:0;background:#0d1017;color:#e6edf3;font-family:system-ui,-apple-system,'Noto Sans CJK SC',sans-serif">
<div style="padding:28px 34px">
  <div style="font-size:15px;font-weight:600;margin-bottom:6px">猫头鹰小侦探 · 重绘（曲线造型，翅膀握镜柄）</div>
  <div style="font-size:12px;color:#9aa4b2;margin-bottom:20px">
    身体/翅膀改用曲线（不再是椭圆叠加）· 右翅末端画出圆圆的“手”压在镜柄上 · 面盘 + 腹部羽毛纹理 · 圆润三趾
  </div>
  <div style="display:flex;gap:40px;align-items:flex-end">
    <div style="text-align:center"><div style="width:256px;height:256px">${at(OWL, 256)}</div>
      <div style="font-size:12px;color:#9aa4b2;margin-top:6px">256</div></div>
    ${[128, 96, 64, 48, 32]
        .map(
            (s) =>
                `<div style="text-align:center"><div style="width:${s}px;height:${s}px">${at(OWL, s)}</div><div style="font-size:11px;color:#6b7280;margin-top:6px">${s}</div></div>`,
        )
        .join("")}
  </div>
</div></body></html>`;

writeFileSync(`${OUT}/owl.html`, html, "utf8");
await page.goto(`file://${OUT}/owl.html`);
await page.waitForTimeout(700);
await page.screenshot({ path: `${OUT}/owl.png`, fullPage: true });

for (const s of [512, 256, 128, 64, 48, 32]) {
    const b = await chromium.launch();
    const p = await b.newPage({ viewport: { width: s, height: s } });
    await p.setContent(`<body style="margin:0">${at(OWL, s)}</body>`);
    await p.screenshot({ path: `${OUT}/owl-${s}.png`, omitBackground: true });
    await b.close();
}
console.log("done");
process.exit(0);