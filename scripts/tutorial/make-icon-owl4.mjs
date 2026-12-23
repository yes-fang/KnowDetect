import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = "/tmp/icon-v2";
mkdirSync(OUT, { recursive: true });

/* 猫头鹰小侦探 v4：补可见镜柄（翅膀握住）+ 脚爪加深 + 放大镜整体略放大 */
const OWL4 = `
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
  <ellipse cx="126" cy="170" rx="62" ry="58" fill="url(#body)"/>
  <!-- 肚皮 -->
  <ellipse cx="126" cy="182" rx="39" ry="39" fill="#F3D9B6"/>
  <path d="M116 170 L126 184 L136 170" stroke="#A9714B" stroke-width="5" fill="none" stroke-linecap="round"/>

  <!-- 左翅膀（垂下） -->
  <ellipse cx="69" cy="174" rx="15" ry="28" fill="#6B3E24" transform="rotate(16 69 174)"/>

  <!-- 放大镜柄：从镜框右下斜向下，翅膀末端搭在柄上（先画柄，翅膀盖住交界） -->
  <line x1="218" y1="98" x2="196" y2="124" stroke="#168FD8" stroke-width="11" stroke-linecap="round"/>

  <!-- 右翅膀：末端明确搭/包住镜柄下段 -->
  <path d="M192 170 Q202 132 190 108 Q212 114 216 138 Q217 156 192 170 Z" fill="#6B3E24"/>

  <!-- 眼睛 -->
  <circle cx="103" cy="138" r="24" fill="#fff" stroke="#7C4A2D" stroke-width="3"/>
  <circle cx="103" cy="141" r="11" fill="#2B2330"/>
  <circle cx="98" cy="137" r="4" fill="#fff"/>

  <circle cx="151" cy="138" r="24" fill="#fff" stroke="#7C4A2D" stroke-width="3"/>
  <circle cx="151" cy="141" r="11" fill="#2B2330"/>
  <circle cx="146" cy="137" r="4" fill="#fff"/>

  <!-- 嘴巴 -->
  <path d="M123 148 Q127 158 131 148 L127 156 Z" fill="#F59E0B"/>

  <!-- 侦探帽 -->
  <path d="M63 126 Q65 72 127 68 Q189 72 191 126 L63 126 Z" fill="url(#hat)"/>
  <rect x="55" y="122" width="144" height="11" rx="5.5" fill="#223A9E"/>
  <circle cx="127" cy="68" r="9" fill="#223A9E"/>

  <!-- 放大镜：大一点，白圈描边，镜片略抬高 -->
  <circle cx="196" cy="72" r="38" fill="none" stroke="#fff" stroke-width="4.5"/>
  <circle cx="196" cy="72" r="35.5" fill="none" stroke="#1FA2FF" stroke-width="9"/>
  <circle cx="196" cy="72" r="29" fill="url(#lens)"/>
  <!-- 问号更粗 -->
  <path d="M186 62 Q186 52 196 52 Q206 52 206 62 Q206 70 196 75" fill="none" stroke="#2563EB" stroke-width="8" stroke-linecap="round"/>
  <circle cx="196" cy="85" r="5" fill="#2563EB"/>

  <!-- 脚爪：红棕加深，从背景里跳出来 -->
  <path d="M106 228 L100 220 L94 228 Z" fill="#C2410C"/>
  <path d="M106 228 L106 220 L112 228 Z" fill="#C2410C"/>
  <path d="M106 228 L100 236 L106 230 L112 236 Z" fill="#C2410C"/>
  <path d="M148 228 L142 220 L136 228 Z" fill="#C2410C"/>
  <path d="M148 228 L148 220 L154 228 Z" fill="#C2410C"/>
  <path d="M148 228 L142 236 L148 230 L154 236 Z" fill="#C2410C"/>
</svg>`;

const at = (svg, s) => svg.replace('width="256" height="256"', `width="${s}" height="${s}"`);

const page = await (await chromium.launch()).newPage({ viewport: { width: 780, height: 470 }, deviceScaleFactor: 2 });
const html = `<html><body style="margin:0;background:#10131c;color:#e6edf3;font-family:system-ui,-apple-system,'Noto Sans CJK SC',sans-serif">
<div style="padding:30px 36px">
  <div style="font-size:15px;font-weight:600;margin-bottom:8px">猫头鹰小侦探 v4 · 握住放大镜</div>
  <div style="font-size:12px;color:#9aa4b2;margin-bottom:22px;line-height:1.7">
    放大镜加了一段可见深蓝镜柄 → 右翅膀尖包住镜柄下段，「握住」成立<br>
    放大镜整体加大 4px，问号加粗<br>
    脚爪改成红棕色三趾 → 最小尺寸也认得出
  </div>
  <div style="display:flex;gap:44px;align-items:flex-end">
    <div style="text-align:center">
      <div style="width:256px;height:256px">${at(OWL4, 256)}</div>
      <div style="font-size:12px;color:#9aa4b2;margin-top:8px">256px</div>
    </div>
    ${[128, 64, 48, 32]
        .map(
            (s) => `<div style="text-align:center"><div style="width:${s}px;height:${s}px">${at(OWL4, s)}</div><div style="font-size:11px;color:#6b7280;margin-top:6px">${s}px</div></div>`,
        )
        .join("")}
  </div>
</div></body></html>`;

writeFileSync(`${OUT}/owl4.html`, html, "utf8");
await page.goto(`file://${OUT}/owl4.html`);
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/owl4.png`, fullPage: true });

for (const s of [512, 256, 128, 64, 48, 32]) {
    const b = await chromium.launch();
    const p = await b.newPage({ viewport: { width: s, height: s } });
    await p.setContent(`<body style="margin:0">${at(OWL4, s)}</body>`);
    await p.screenshot({ path: `${OUT}/owl4-${s}.png`, omitBackground: true });
    await b.close();
}
console.log("done");
process.exit(0);