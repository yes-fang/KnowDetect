import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = "/tmp/icon-v2";
mkdirSync(OUT, { recursive: true });

/* 猫头鹰小侦探 v2：两只正常大眼睛 + 翅膀举放大镜（镜片里一个小问号） */
const OWL2 = `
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
      <stop offset="0" stop-color="#E8F6FF"/><stop offset="1" stop-color="#BFE3FF"/>
    </linearGradient>
  </defs>
  <rect width="256" height="256" rx="56" fill="url(#bg)"/>

  <!-- 身体 -->
  <ellipse cx="128" cy="166" rx="64" ry="60" fill="url(#body)"/>
  <!-- 肚皮 -->
  <ellipse cx="128" cy="178" rx="40" ry="40" fill="#F3D9B6"/>
  <path d="M118 166 L128 180 L138 166" stroke="#A9714B" stroke-width="5" fill="none" stroke-linecap="round"/>

  <!-- 左翅膀（垂下） -->
  <ellipse cx="70" cy="170" rx="15" ry="28" fill="#6B3E24" transform="rotate(16 70 170)"/>
  <!-- 右翅膀（抬起举放大镜） —— 抬到脸右侧，指尖对着放大镜柄 -->
  <path d="M196 168 Q204 120 180 96 Q206 106 210 130 Q212 152 196 168 Z" fill="#6B3E24"/>

  <!-- 两只正常大眼睛 -->
  <circle cx="104" cy="132" r="25" fill="#fff"/>
  <circle cx="104" cy="132" r="12" fill="#2B2330"/>
  <circle cx="99" cy="128" r="4.5" fill="#fff"/>

  <circle cx="152" cy="132" r="25" fill="#fff"/>
  <circle cx="152" cy="132" r="12" fill="#2B2330"/>
  <circle cx="147" cy="128" r="4.5" fill="#fff"/>

  <!-- 嘴巴 -->
  <path d="M124 142 Q128 152 132 142 L128 150 Z" fill="#F59E0B"/>

  <!-- 侦探帽 -->
  <path d="M64 120 Q66 66 128 62 Q190 66 192 120 L64 120 Z" fill="url(#hat)"/>
  <rect x="56" y="116" width="144" height="12" rx="6" fill="#223A9E"/>
  <circle cx="128" cy="62" r="9" fill="#223A9E"/>

  <!-- 放大镜：举在脸右上方，由右翅膀托着 -->
  <circle cx="196" cy="74" r="34" fill="none" stroke="#1FA2FF" stroke-width="10"/>
  <circle cx="196" cy="74" r="28" fill="url(#lens)"/>
  <!-- 镜柄，指向翅膀 -->
  <line x1="226" y1="96" x2="212" y2="114" stroke="#1FA2FF" stroke-width="9" stroke-linecap="round"/>
  <!-- 镜片里的小问号 -->
  <path d="M188 66 Q188 58 196 58 Q204 58 204 66 Q204 72 196 76" fill="none" stroke="#2563EB" stroke-width="6" stroke-linecap="round"/>
  <circle cx="196" cy="84" r="4" fill="#2563EB"/>

  <!-- 小爪子 -->
  <ellipse cx="107" cy="222" rx="10" ry="6" fill="#F59E0B"/>
  <ellipse cx="149" cy="222" rx="10" ry="6" fill="#F59E0B"/>
</svg>`;

const at = (svg, s) => svg.replace('width="256" height="256"', `width="${s}" height="${s}"`);

const page = await (await chromium.launch()).newPage({ viewport: { width: 760, height: 470 }, deviceScaleFactor: 2 });
const html = `<html><body style="margin:0;background:#10131c;color:#e6edf3;font-family:system-ui,-apple-system,'Noto Sans CJK SC',sans-serif">
<div style="padding:30px 36px">
  <div style="font-size:15px;font-weight:600;margin-bottom:8px">猫头鹰小侦探 v2 · 翅膀举放大镜</div>
  <div style="font-size:12px;color:#9aa4b2;margin-bottom:22px">
    两只正常大眼睛（不再把放大镜当眼睛）· 右翅膀把放大镜举到脸旁 · 镜片里一个小问号（发现线索）
  </div>
  <div style="display:flex;gap:44px;align-items:flex-end">
    <div style="text-align:center">
      <div style="width:256px;height:256px">${at(OWL2, 256)}</div>
      <div style="font-size:12px;color:#9aa4b2;margin-top:8px">256px</div>
    </div>
    ${[128, 64, 48, 32]
        .map(
            (s) => `<div style="text-align:center"><div style="width:${s}px;height:${s}px">${at(OWL2, s)}</div><div style="font-size:11px;color:#6b7280;margin-top:6px">${s}px</div></div>`,
        )
        .join("")}
  </div>
</div></body></html>`;

writeFileSync(`${OUT}/owl2.html`, html, "utf8");
await page.goto(`file://${OUT}/owl2.html`);
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/owl2.png`, fullPage: true });

for (const s of [512, 256, 128, 64, 48, 32]) {
    const b = await chromium.launch();
    const p = await b.newPage({ viewport: { width: s, height: s } });
    await p.setContent(`<body style="margin:0">${at(OWL2, s)}</body>`);
    await p.screenshot({ path: `${OUT}/owl2-${s}.png`, omitBackground: true });
    await b.close();
}
console.log("done");
process.exit(0);