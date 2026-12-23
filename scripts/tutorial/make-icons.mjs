import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";

const OUT = "/tmp/icon-design";
mkdirSync(OUT, { recursive: true });

/* A：镜中书 —— 放大镜里是一页知识点（最直白：查错题=查知识） */
const A = `
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bgA" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#1E3A6E"/><stop offset="1" stop-color="#0B1220"/>
    </linearGradient>
    <linearGradient id="ringA" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#7DD3FC"/><stop offset="1" stop-color="#0EA5E9"/>
    </linearGradient>
  </defs>
  <rect width="256" height="256" rx="56" fill="url(#bgA)"/>
  <!-- 手柄 -->
  <line x1="158" y1="158" x2="204" y2="204" stroke="url(#ringA)" stroke-width="22" stroke-linecap="round"/>
  <!-- 镜环 -->
  <circle cx="116" cy="116" r="72" fill="none" stroke="url(#ringA)" stroke-width="18"/>
  <!-- 镜片底 -->
  <circle cx="116" cy="116" r="63" fill="#0E1B33"/>
  <!-- 知识点：三行文字 + 对勾 -->
  <g stroke="#93C5FD" stroke-width="9" stroke-linecap="round">
    <line x1="82" y1="92" x2="146" y2="92"/>
    <line x1="82" y1="116" x2="134" y2="116"/>
    <line x1="82" y1="140" x2="118" y2="140"/>
  </g>
  <path d="M124 150 L134 160 L154 136" fill="none" stroke="#34D399" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

/* B：镜中网络 —— 放大镜里是 AI 知识节点（强调"智能定位"） */
const B = `
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bgB" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#123041"/><stop offset="1" stop-color="#08131C"/>
    </linearGradient>
    <linearGradient id="ringB" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#5EEAD4"/><stop offset="1" stop-color="#14B8A6"/>
    </linearGradient>
  </defs>
  <rect width="256" height="256" rx="56" fill="url(#bgB)"/>
  <line x1="158" y1="158" x2="204" y2="204" stroke="url(#ringB)" stroke-width="22" stroke-linecap="round"/>
  <circle cx="116" cy="116" r="72" fill="none" stroke="url(#ringB)" stroke-width="18"/>
  <circle cx="116" cy="116" r="63" fill="#0A1A22"/>
  <g stroke="#99F6E4" stroke-width="6" opacity="0.9">
    <line x1="96" y1="90" x2="140" y2="96"/>
    <line x1="140" y1="96" x2="128" y2="140"/>
    <line x1="128" y1="140" x2="96" y2="90"/>
    <line x1="140" y1="96" x2="90" y2="134"/>
  </g>
  <circle cx="96" cy="90" r="11" fill="#2DD4BF"/>
  <circle cx="140" cy="96" r="9" fill="#99F6E4"/>
  <circle cx="128" cy="140" r="10" fill="#2DD4BF"/>
  <circle cx="90" cy="134" r="7" fill="#5EEAD4"/>
</svg>`;

/* C：书+镜（方案 A 的变体：书立起来，放大镜压在角上，更像"全科"） */
const C = `
<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="bgC" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#2A2350"/><stop offset="1" stop-color="#0D0B1A"/>
    </linearGradient>
    <linearGradient id="bookC" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FDE68A"/><stop offset="1" stop-color="#F59E0B"/>
    </linearGradient>
    <linearGradient id="ringC" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#C7D2FE"/>
    </linearGradient>
  </defs>
  <rect width="256" height="256" rx="56" fill="url(#bgC)"/>
  <!-- 书 -->
  <rect x="58" y="62" width="112" height="132" rx="14" fill="url(#bookC)"/>
  <rect x="72" y="78" width="84" height="8" rx="4" fill="#7C2D12" opacity="0.35"/>
  <rect x="72" y="96" width="66" height="8" rx="4" fill="#7C2D12" opacity="0.28"/>
  <rect x="72" y="114" width="76" height="8" rx="4" fill="#7C2D12" opacity="0.28"/>
  <!-- 放大镜压在右下 -->
  <circle cx="166" cy="166" r="54" fill="#0D0B1A" stroke="url(#ringC)" stroke-width="14"/>
  <line x1="204" y1="204" x2="230" y2="230" stroke="url(#ringC)" stroke-width="18" stroke-linecap="round"/>
  <path d="M148 168 L162 182 L188 152" fill="none" stroke="#34D399" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const page = await chromium.launch().then((b) => b.newPage({ viewport: { width: 1180, height: 460 }, deviceScaleFactor: 2 }));
const html = `<html><body style="margin:0;background:#0b0e14;font-family:system-ui,-apple-system,'Noto Sans CJK SC',sans-serif;color:#e6edf3">
<div style="display:flex;gap:36px;padding:34px;align-items:flex-start">
${[
    ["A · 镜中书", A, "放大镜里一页知识点 + 对勾<br>最直白：查错题 = 查知识点"],
    ["B · 镜中网络", B, "放大镜里 AI 知识节点<br>强调智能定位、跨学科关联"],
    ["C · 书+镜", C, "书本 + 放大镜压角<br>「全科」+「侦探」两个符号都在"],
]
    .map(
        ([title, svg, desc]) => `<div style="text-align:center;width:320px">
  <div style="width:256px;height:256px;margin:0 auto">${svg}</div>
  <div style="margin-top:14px;font-size:17px;font-weight:600">${title}</div>
  <div style="margin-top:6px;font-size:13px;line-height:1.5;color:#9aa4b2">${desc}</div>
  <div style="margin-top:16px;display:flex;gap:14px;justify-content:center;align-items:center">
    ${[64, 32]
        .map(
            (s) => `<div><div style="width:${s}px;height:${s}px;overflow:hidden">${svg
                .replace('width="256" height="256"', `width="${s}" height="${s}"`)}</div><div style="font-size:11px;color:#6b7280;margin-top:4px">${s}px</div></div>`,
        )
        .join("")}
  </div>
</div>`,
    )
    .join("")}
</div></body></html>`;

writeFileSync(`${OUT}/compare.html`, html, "utf8");
await page.goto(`file://${OUT}/compare.html`);
await page.waitForTimeout(600);
await page.screenshot({ path: `${OUT}/compare.png`, fullPage: true });

// 单独导出 512 版
for (const [name, svg] of [["A", A], ["B", B], ["C", C]]) {
    const p2 = await (await chromium.launch()).newPage({ viewport: { width: 512, height: 512 } });
    await p2.setContent(`<body style="margin:0">${svg.replace('width="256" height="256"', 'width="512" height="512"')}</body>`);
    await p2.screenshot({ path: `${OUT}/icon-${name}-512.png`, omitBackground: true });
    await p2.context().browser().close();
}
console.log("done", OUT);
process.exit(0);
