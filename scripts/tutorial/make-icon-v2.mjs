import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = "/tmp/icon-v2";
mkdirSync(OUT, { recursive: true });

/* ── 方案 1：猫头鹰小侦探（卡通、亲切、孩子气）
   猫头鹰 = 聪明/全科，侦探帽 + 放大镜形眼睛 = 侦探                    */
const OWL = `
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="oBg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFD86E"/><stop offset="1" stop-color="#FFB347"/>
    </linearGradient>
    <linearGradient id="oBody" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#A9714B"/><stop offset="1" stop-color="#7C4A2D"/>
    </linearGradient>
    <linearGradient id="oHat" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3B5BD6"/><stop offset="1" stop-color="#223A9E"/>
    </linearGradient>
  </defs>
  <rect width="256" height="256" rx="56" fill="url(#oBg)"/>

  <!-- 身体 -->
  <ellipse cx="128" cy="158" rx="66" ry="62" fill="url(#oBody)"/>
  <!-- 肚皮 -->
  <ellipse cx="128" cy="170" rx="42" ry="42" fill="#F3D9B6"/>
  <!-- 小 V 绒毛 -->
  <path d="M118 158 L128 172 L138 158" stroke="#A9714B" stroke-width="5" fill="none" stroke-linecap="round"/>

  <!-- 翅膀 -->
  <ellipse cx="68" cy="158" rx="16" ry="30" fill="#6B3E24" transform="rotate(14 68 158)"/>
  <ellipse cx="188" cy="158" rx="16" ry="30" fill="#6B3E24" transform="rotate(-14 188 158)"/>

  <!-- 左眼（普通） -->
  <circle cx="104" cy="128" r="24" fill="#fff"/>
  <circle cx="104" cy="128" r="11" fill="#2B2330"/>
  <circle cx="99" cy="124" r="4" fill="#fff"/>

  <!-- 右眼（放大镜形：镜圈+柄） -->
  <circle cx="160" cy="128" r="25" fill="none" stroke="#1FA2FF" stroke-width="8"/>
  <circle cx="160" cy="130" r="20" fill="#D6F0FF"/>
  <line x1="180" y1="148" x2="202" y2="170" stroke="#1FA2FF" stroke-width="9" stroke-linecap="round"/>
  <!-- 镜片里的瞳孔 -->
  <circle cx="160" cy="130" r="10" fill="#2B2330"/>

  <!-- 嘴巴 -->
  <path d="M128 138 L122 148 L134 148 Z" fill="#F59E0B"/>

  <!-- 侦探帽 -->
  <path d="M64 116 Q66 66 128 62 Q190 66 192 116 L64 116 Z" fill="url(#oHat)"/>
  <!-- 帽檐 -->
  <rect x="56" y="112" width="144" height="12" rx="6" fill="#223A9E"/>
  <!-- 帽顶突起 -->
  <circle cx="128" cy="62" r="9" fill="#223A9E"/>

  <!-- 小爪子 -->
  <ellipse cx="106" cy="218" rx="10" ry="6" fill="#F59E0B"/>
  <ellipse cx="150" cy="218" rx="10" ry="6" fill="#F59E0B"/>
</svg>`;

/* ── 方案 2：四科色放大镜（现代、几何、全科=四色）
   镜片由语/数/英/科四色扇形拼成，简洁有力                     */
const QUAD = `
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="qBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#7DD3FC"/><stop offset="1" stop-color="#38BDF8"/>
    </linearGradient>
  </defs>
  <rect width="256" height="256" rx="56" fill="url(#qBg)"/>

  <!-- 四色扇形镜片 -->
  <g transform="translate(118,112)">
    <path d="M0 0 L0 -52 A52 52 0 0 1 52 0 Z" fill="#F87171"/>      <!-- 语文 红 -->
    <path d="M0 0 L52 0 A52 52 0 0 1 0 52 Z" fill="#FBBF24"/>       <!-- 数学 黄 -->
    <path d="M0 0 L0 52 A52 52 0 0 1 -52 0 Z" fill="#34D399"/>      <!-- 科学 绿 -->
    <path d="M0 0 L-52 0 A52 52 0 0 1 0 -52 Z" fill="#60A5FA"/>     <!-- 英语 蓝 -->
  </g>
  <!-- 镜圈 -->
  <circle cx="118" cy="112" r="58" fill="none" stroke="#0F2A4A" stroke-width="14"/>
  <!-- 镜柄 -->
  <line x1="168" y1="162" x2="208" y2="202" stroke="#0F2A4A" stroke-width="16" stroke-linecap="round"/>

  <!-- 小对勾，压在最上层 -->
  <path d="M140 128 L152 142 L178 108" fill="none" stroke="#fff" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

/* ── 方案 3：侦探帽徽章（简洁、识别度高、像徽章/勋章）
   深蓝帽子 + 金星星 + 白对勾，天蓝底                        */
const BADGE = `
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bBg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFE1A1"/><stop offset="1" stop-color="#FFC46B"/>
    </linearGradient>
    <linearGradient id="bHat" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3248C8"/><stop offset="1" stop-color="#1B2B8F"/>
    </linearGradient>
  </defs>
  <rect width="256" height="256" rx="56" fill="url(#bBg)"/>

  <!-- 帽子主体 -->
  <path d="M54 138 Q56 74 128 68 Q200 74 202 138 L54 138 Z" fill="url(#bHat)"/>
  <!-- 帽檐 -->
  <rect x="44" y="134" width="168" height="15" rx="7" fill="#16246E"/>
  <!-- 帽顶扣 -->
  <circle cx="128" cy="68" r="10" fill="#16246E"/>

  <!-- 星星 -->
  <path d="M128 26 L134.6 47.2 L157 47.4 L139.2 60.4 L145.2 81.8 L128 69.2 L110.8 81.8 L116.8 60.4 L99 47.4 L121.4 47.2 Z" fill="#FFD34D" stroke="#E8A800" stroke-width="3" stroke-linejoin="round"/>

  <!-- 帽徽：小放大镜 -->
  <circle cx="128" cy="108" r="20" fill="#5B74EA" stroke="#AAB8FF" stroke-width="6"/>
  <line x1="144" y1="124" x2="156" y2="136" stroke="#AAB8FF" stroke-width="7" stroke-linecap="round"/>

  <!-- 底部对勾丝带 -->
  <g>
    <rect x="72" y="178" width="112" height="40" rx="10" fill="#FFFFFF" opacity="0.92"/>
    <rect x="78" y="171" width="15" height="16" rx="4" fill="#FF8FA3"/>
    <rect x="163" y="171" width="15" height="16" rx="4" fill="#FF8FA3"/>
    <path d="M98 196 L118 214 L152 182" fill="none" stroke="#1FB57A" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
</svg>`;

const at = (svg, s) => svg.replace('width="256" height="256"', `width="${s}" height="${s}"`);

const page = await (await chromium.launch()).newPage({ viewport: { width: 1180, height: 520 }, deviceScaleFactor: 2 });
const html = `<html><body style="margin:0;background:#10131c;color:#e6edf3;font-family:system-ui,-apple-system,'Noto Sans CJK SC',sans-serif">
<div style="padding:30px 34px">
  <div style="font-size:15px;font-weight:600;margin-bottom:20px">三个新方向 · 不用放大镜+横线的老思路</div>
  <div style="display:flex;gap:40px">
    ${[
        ["猫头鹰小侦探", OWL, "卡通风 · 猫头鹰=聪明+全科<br>侦探帽+放大镜眼=侦探<br>给孩子用最亲切"],
        ["四科色放大镜", QUAD, "现代几何 · 红黄绿蓝四色扇<br>= 语数英科四科<br>干净、识别度高"],
        ["侦探帽徽章", BADGE, "徽章风 · 侦探帽+星星+对勾<br>像一枚「小侦探勋章」<br>简洁、有荣誉感"],
    ]
        .map(
            ([title, svg, desc]) => `<div style="text-align:center;width:330px">
    <div style="width:220px;height:220px;margin:0 auto">${at(svg, 220)}</div>
    <div style="margin-top:12px;font-size:16px;font-weight:600">${title}</div>
    <div style="margin-top:6px;font-size:12px;line-height:1.6;color:#9aa4b2">${desc}</div>
    <div style="margin-top:14px;display:flex;gap:14px;justify-content:center;align-items:flex-end">
      ${[48, 32]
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

writeFileSync(`${OUT}/compare-v2.html`, html, "utf8");
await page.goto(`file://${OUT}/compare-v2.html`);
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/compare-v2.png`, fullPage: true });

// 导出各方案 256 + 64
for (const [name, svg] of [["owl", OWL], ["quad", QUAD], ["badge", BADGE]]) {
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