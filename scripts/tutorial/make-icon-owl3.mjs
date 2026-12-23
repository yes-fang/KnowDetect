import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = "/tmp/icon-v2";
mkdirSync(OUT, { recursive: true });

/* 猫头鹰小侦探 v3：
   1. 右翅膀明确伸出、末端搭在镜柄上（"握住"的感觉）
   2. 瞳孔下移到眼白中央，不被帽檐压
   3. 镜框加一圈白色内描边 → 与蓝帽子分开
   4. 脚爪加深棕色描边 → 从橙黄背景里跳出来 */
const OWL3 = `
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFD86E"/><stop offset="1" stop-color="#FFB347"/>
    </linearGradient>
    <linearGradient id="body" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#A9714B"/><stop offset="1" stop-color="#7C4A2D"/>
    </linearGradient>
    <linearGradient id="hat" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3B5BD6"/><stop offset="1" stop-color="#223A9E"/>
    </linearGradient>
    <linearGradient id="lens" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#EAF7FF"/><stop offset="1" stop-color="#C2E5FF"/>
    </linearGradient>
  </defs>
  <rect width="256" height="256" rx="56" fill="url(#bg)"/>

  <!-- 身体 -->
  <ellipse cx="128" cy="168" rx="63" ry="59" fill="url(#body)"/>
  <!-- 肚皮 -->
  <ellipse cx="128" cy="180" rx="40" ry="40" fill="#F3D9B6"/>
  <path d="M118 168 L128 182 L138 168" stroke="#A9714B" stroke-width="5" fill="none" stroke-linecap="round"/>

  <!-- 左翅膀（垂下） -->
  <ellipse cx="70" cy="172" rx="15" ry="28" fill="#6B3E24" transform="rotate(16 70 172)"/>

  <!-- 放大镜柄（先画，让翅膀盖住它：柄从镜框右下斜向下伸到翅膀末端） -->
  <line x1="222" y1="92" x2="200" y2="118" stroke="#1FA2FF" stroke-width="10" stroke-linecap="round"/>

  <!-- 右翅膀：从身体右侧伸出，末端搭在镜柄上（握住） -->
  <path d="M194 168 Q206 130 192 104 Q214 112 218 136 Q220 154 194 168 Z" fill="#6B3E24"/>

  <!-- 眼睛（瞳孔居中偏下一点，不被帽檐压） -->
  <circle cx="104" cy="136" r="24" fill="#fff" stroke="#7C4A2D" stroke-width="3"/>
  <circle cx="104" cy="138" r="11" fill="#2B2330"/>
  <circle cx="99" cy="134" r="4" fill="#fff"/>

  <circle cx="152" cy="136" r="24" fill="#fff" stroke="#7C4A2D" stroke-width="3"/>
  <circle cx="152" cy="138" r="11" fill="#2B2330"/>
  <circle cx="147" cy="134" r="4" fill="#fff"/>

  <!-- 嘴巴 -->
  <path d="M124 146 Q128 156 132 146 L128 154 Z" fill="#F59E0B"/>

  <!-- 侦探帽（帽檐收窄一点，不压眼睛） -->
  <path d="M64 124 Q66 70 128 66 Q190 70 192 124 L64 124 Z" fill="url(#hat)"/>
  <rect x="56" y="120" width="144" height="11" rx="5.5" fill="#223A9E"/>
  <circle cx="128" cy="66" r="9" fill="#223A9E"/>

  <!-- 放大镜：白内描边把它和蓝帽子分开 -->
  <circle cx="196" cy="72" r="34" fill="none" stroke="#fff" stroke-width="4"/>
  <circle cx="196" cy="72" r="32" fill="none" stroke="#1FA2FF" stroke-width="9"/>
  <circle cx="196" cy="72" r="26" fill="url(#lens)"/>
  <!-- 问号（更大更粗） -->
  <path d="M187 63 Q187 54 196 54 Q205 54 205 63 Q205 70 196 74" fill="none" stroke="#2563EB" stroke-width="7" stroke-linecap="round"/>
  <circle cx="196" cy="83" r="4.5" fill="#2563EB"/>

  <!-- 小爪子（加深色描边，从背景里跳出来） -->
  <ellipse cx="107" cy="224" rx="10" ry="6" fill="#F59E0B" stroke="#B45309" stroke-width="3"/>
  <ellipse cx="149" cy="224" rx="10" ry="6" fill="#F59E0B" stroke="#B45309" stroke-width="3"/>
</svg>`;

const at = (svg, s) => svg.replace('width="256" height="256"', `width="${s}" height="${s}"`);

const page = await (await chromium.launch()).newPage({ viewport: { width: 780, height: 470 }, deviceScaleFactor: 2 });
const html = `<html><body style="margin:0;background:#10131c;color:#e6edf3;font-family:system-ui,-apple-system,'Noto Sans CJK SC',sans-serif">
<div style="padding:30px 36px">
  <div style="font-size:15px;font-weight:600;margin-bottom:8px">猫头鹰小侦探 v3 · 修翅膀持握与细节</div>
  <div style="font-size:12px;color:#9aa4b2;margin-bottom:22px;line-height:1.7">
    1. 右翅膀伸出、末端搭在镜柄上 →「握住」放大镜<br>
    2. 瞳孔下移居中 → 不瞟天<br>
    3. 镜框加白色内描边 → 和蓝帽子分清<br>
    4. 脚爪加深棕描边 → 从橙黄背景跳出来
  </div>
  <div style="display:flex;gap:44px;align-items:flex-end">
    <div style="text-align:center">
      <div style="width:256px;height:256px">${at(OWL3, 256)}</div>
      <div style="font-size:12px;color:#9aa4b2;margin-top:8px">256px</div>
    </div>
    ${[128, 64, 48, 32]
        .map(
            (s) => `<div style="text-align:center"><div style="width:${s}px;height:${s}px">${at(OWL3, s)}</div><div style="font-size:11px;color:#6b7280;margin-top:6px">${s}px</div></div>`,
        )
        .join("")}
  </div>
</div></body></html>`;

writeFileSync(`${OUT}/owl3.html`, html, "utf8");
await page.goto(`file://${OUT}/owl3.html`);
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/owl3.png`, fullPage: true });

for (const s of [512, 256, 128, 64, 48, 32]) {
    const b = await chromium.launch();
    const p = await b.newPage({ viewport: { width: s, height: s } });
    await p.setContent(`<body style="margin:0">${at(OWL3, s)}</body>`);
    await p.screenshot({ path: `${OUT}/owl3-${s}.png`, omitBackground: true });
    await b.close();
}
console.log("done");
process.exit(0);