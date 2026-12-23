import { describe, expect, it } from 'vitest';
import { figureSvgToDataUri, MAX_FIGURE_SVG_LENGTH, sanitizeFigureSvg } from '@/lib/figure-svg';
import { parseFigure } from '@/lib/ai/schema';

const triangle = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><polygon points="10,190 190,190 100,10" fill="none" stroke="#000"/><text x="5" y="198">A</text></svg>';

describe('sanitizeFigureSvg', () => {
    it('保留正常的几何图形', () => {
        expect(sanitizeFigureSvg(triangle)).toBe(triangle);
    });

    it('从 Markdown 代码块和前后说明文字中取出 SVG', () => {
        expect(sanitizeFigureSvg('这是配图：\n```svg\n' + triangle + '\n```\n画完了')).toBe(triangle);
    });

    it('去掉脚本、外部内容、事件属性和外部链接', () => {
        const dirty = '<svg viewBox="0 0 10 10" onload="alert(1)">'
            + '<script>alert(1)</script>'
            + '<foreignObject><div>x</div></foreignObject>'
            + '<image href="https://evil.example/a.png"/>'
            + '<a href="javascript:alert(1)"><circle cx="5" cy="5" r="4" onclick="steal()"/></a>'
            + '<use href="#p"/><path id="p" d="M0 0L1 1" style="fill:url(https://evil.example/x)"/>'
            + '<style>@import url("https://evil.example/x.css"); line { stroke: #000 }</style>'
            + '</svg>';
        const clean = sanitizeFigureSvg(dirty)!;

        expect(clean).not.toMatch(/script|foreignObject|<image|onload|onclick|javascript:|evil\.example|@import/i);
        expect(clean).toContain('<circle');
        expect(clean).toContain('<use href="#p"/>'); // 指向文档内部的引用保留
        expect(clean).toContain('xmlns="http://www.w3.org/2000/svg"'); // 缺少命名空间时补上，<img> 才能加载
    });

    it('嵌套拼接的脚本、事件属性和伪协议不会在净化后重新出现', () => {
        const svg = sanitizeFigureSvg(
            '<svg viewBox="0 0 10 10"><scr<script></script>ipt>alert(1)</script>'
            + '<rect x="1" oonnload="1" onclick="x()" width="5" height="5"/>'
            + '<text style="background:url(javajavascript:script:x)">a</text>'
            + '<a href="vbscript:x"><circle r="1" fill="data:x"/></a></svg>'
        );
        expect(svg).not.toBeNull();
        expect(svg).not.toMatch(/<script/i);
        expect(svg).not.toMatch(/\son[a-z]+\s*=/i);
        expect(svg).not.toMatch(/javascript:|vbscript:|data:/i);
        expect(svg).toContain('<rect');
    });

    it('没有图形元素、不是 SVG、超长或不是字符串时返回 null', () => {
        expect(sanitizeFigureSvg('<svg xmlns="http://www.w3.org/2000/svg"></svg>')).toBeNull();
        expect(sanitizeFigureSvg('<svg><script>alert(1)</script></svg>')).toBeNull();
        expect(sanitizeFigureSvg('没有配图')).toBeNull();
        expect(sanitizeFigureSvg('')).toBeNull();
        expect(sanitizeFigureSvg(null)).toBeNull();
        expect(sanitizeFigureSvg(42)).toBeNull();
        expect(sanitizeFigureSvg('<svg><text>' + 'x'.repeat(MAX_FIGURE_SVG_LENGTH) + '</text></svg>')).toBeNull();
    });

    it('生成可用于 <img> 的 data URI，并按 viewBox 补显式宽高', () => {
        const uri = figureSvgToDataUri(triangle);
        expect(uri.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
        const decoded = decodeURIComponent(uri.split(',').slice(1).join(','));
        // 只有 viewBox 的 SVG 在 <img> 里 naturalWidth=0，canvas 裁剪会得到 1×1 黑图，
        // 所以这里必须补出 width/height（2026-11-20 用户反馈配图全黑）。
        expect(decoded).toContain('width="200"');
        expect(decoded).toContain('height="200"');
        // 原有图形内容不得被改动
        expect(decoded).toContain(triangle.replace(/^<svg/, '').replace(/<\/svg>$/, '').slice(0, 40));
    });
});

describe('parseFigure', () => {
    it('有效配图视为有配图；只标记有配图但没画出时保留标记', () => {
        expect(parseFigure('true', triangle)).toEqual({ hasFigure: true, figureSvg: triangle });
        expect(parseFigure('false', triangle)).toEqual({ hasFigure: true, figureSvg: triangle });
        expect(parseFigure(' TRUE ', '')).toEqual({ hasFigure: true, figureSvg: null });
        expect(parseFigure('false', null)).toEqual({ hasFigure: false, figureSvg: null });
        expect(parseFigure(null, null)).toEqual({ hasFigure: false, figureSvg: null });
    });
});
