import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = "/tmp/icon-design";
mkdirSync(OUT, { recursive: true });

/* A2：A 的精修版
   - 对勾移出文字线区域（原来压在第三条线上，32px 会糊成一块）
   - 镜柄与镜环同色渐变，去掉衔接断层
   - 三条知识点线用学科色（蓝/紫/橙），表达"全科"
*/
const A2 = `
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

  <!-- 手柄（先画，让镜环压在上面，衔接自然） -->
  <line x1="160" y1="160" x2="206" y2="206" stroke="url(#ring2)" stroke-width="21" stroke-linecap="round"/>
  <circle cx="116" cy="116" r="72" fill="none" stroke="url(#ring2)" stroke-width="18"/>
  <circle cx="116" cy="116" r="63" fill="#0E1B33"/>

  <!-- 知识点：三条学科色「文字」线 -->
  <g stroke-width="9" stroke-linecap="round">
    <line x1="74" y1="88" x2="128" y2="88" stroke="#60A5FA"/>
    <line x1="74" y1="110" x2="118" y2="110" stroke="#C084FC"/>
    <line x1="74" y1="132" x2="110" y2="132" stroke="#FBBF24"/>
  </g>

  <!-- 对勾：右下独立区域，不压任何文字线 -->
  <path d="M118 156 L131 169 L162 136" fill="none" stroke="#34D399" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const page = await (await chromium.launch()).newPage({ viewport: { width: 980, height: 470 }, deviceScaleFactor: 2 });
const html = `<html><body style="margin:0;background:#0b0e14;font-family:system-ui,-apple-system,'Noto Sans CJK SC',sans-serif;color:#e6edf3">
<div style="padding:32px">
  <div style="display:flex;gap:44px;align-items:flex-start">
    <div style="text-align:center">
      <div style="width:256px;height:256px">${A2}</div>
      <div style="margin-top:12px;font-size:16px;font-weight:600">A2 · 镜中书（精修）</div>
    </div>
    <div style="text-align:left;font-size:13px;line-height:1.9;color:#9aa4b2;max-width:560px">
      <div style="color:#e6edf3;font-size:15px;font-weight:600;margin-bottom:8px">相对 A 改了什么</div>
      1. <b style="color:#e6edf3">对勾移到右下独立区</b> —— 原来压在第三条线上，32px 糊成一团<br>
      2. <b style="color:#e6edf3">三条线分学科色</b>（蓝/紫/橙）—— 表达「全科」<br>
      3. <b style="color:#e6edf3">手柄同色渐变</b> —— 去掉衔接处的断层<br>
      4. 保持单主符号（放大镜）—— 缩到 32px 仍认得出
      <div style="color:#e6edf3;font-size:15px;font-weight:600;margin:16px 0 8px">各尺寸实际观感</div>
      <div style="display:flex;gap:22px;align-items:flex-end">
        ${[128, 96, 64, 48, 32]
            .map(
                (s) =>
                    `<div style="text-align:center"><div style="width:${s}px;height:${s}px">${A2.replace(
                        'width="256" height="256"',
                        `width="${s}" height="${s}"`,
                    )}</div><div style="font-size:11px;color:#6b7280;margin-top:6px">${s}</div></div>`,
            )
            .join("")}
      </div>
    </div>
  </div>
</div></body></html>`;

writeFileSync(`${OUT}/final.html`, html, "utf8");
await page.goto(`file://${OUT}/final.html`);
await page.waitForTimeout(700);
await page.screenshot({ path: `${OUT}/final.png`, fullPage: true });

// 导出各尺寸 PNG
const sizes = [512, 256, 128, 64, 32];
for (const s of sizes) {
    const b = await chromium.launch();
    const p = await b.newPage({ viewport: { width: s, height: s }, deviceScaleFactor: 1 });
    await p.setContent(
        `<body style="margin:0">${A2.replace('width="256" height="256"', `width="${s}" height="${s}"`)}</body>`,
    );
    await p.screenshot({ path: `${OUT}/a2-${s}.png`, omitBackground: true });
    await b.close();
}
console.log("done");
process.exit(0);
