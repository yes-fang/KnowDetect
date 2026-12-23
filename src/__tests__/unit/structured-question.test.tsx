import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StructuredQuestion } from '@/components/question/structured-question';

const html = (text: string, optionsJson?: string | null) =>
    renderToStaticMarkup(<StructuredQuestion text={text} optionsJson={optionsJson} />);

describe('StructuredQuestion 选项顺序', () => {
    it('选项夹在小问中间时保持原文顺序（不把选项挪到最后）', () => {
        const text = [
            '(1)小科按压气球有鼓鼓的感觉，说明____。',
            'A.空气没有固定的形状',
            'B.空气能占据空间',
            'C.空气可以被压缩',
            '(2)小科把气球放进瓶子，____能吹大。',
            '(3)选择合适工具帮他把球吹大：____。',
        ].join('\n');
        const out = html(text);
        // 原顺序：选项在小问 (2)(3) 之前；小问 (2) 必须出现在选项之后
        expect(out.indexOf('(2)')).toBeGreaterThan(out.indexOf('A.'));
        expect(out.indexOf('(3)')).toBeGreaterThan(out.indexOf('A.'));
    });

    it('选项确实在末尾时仍做结构化对齐（<ul> 选项列表）', () => {
        const text = ['下列选项中正确的是（ ）', 'A. 1', 'B. 2'].join('\n');
        const out = html(text);
        // 结构化渲染：选项 label 用 font-semibold 的 span，且包在 li 里
        expect(out).toContain('<li');
        expect(out).toContain('font-semibold');
        expect(out).toMatch(/A\.<\/span>/);
    });

    it('结构化字段（optionsJson）与正文里没有选项行时正常渲染选项', () => {
        const out = html('下列哪个数最大？', JSON.stringify([{ label: 'A', text: '3' }, { label: 'B', text: '5' }]));
        expect(out).toContain('<li');
        expect(out).toMatch(/A\.<\/span>/);
        expect(out).toMatch(/B\.<\/span>/);
    });
});

describe('StructuredQuestion 口算/直接写出得数均分（QozxGe）', () => {
    it('8 个算式排成 4 列网格、不留竖式书写区、标题单独一行', () => {
        const text = [
            '1. 直接写出得数。（8分）',
            '',
            '$72\\times40=$ ____　$400\\times20=$ ____　$330\\times60=$ ____　$700\\times50=$ ____',
            '',
            '$203\\times62\\approx$ ____　$59\\times296\\approx$ ____　$902\\times28\\approx$ ____　$499\\times31\\approx$ ____',
        ].join('\n');
        const out = renderToStaticMarkup(<StructuredQuestion text={text} subject="数学" />);
        expect(out).toContain('repeat(4, minmax(0, 1fr))');
        // 口算不留书写区（竖式的 h-24 空白不出现）
        expect(out).not.toContain('h-24');
        expect(out).toContain('直接写出得数');
        // 8 个算式都在
        for (const expr of ['72\\times40', '400\\times20', '330\\times60', '700\\times50', '203\\times62', '59\\times296', '902\\times28', '499\\times31']) {
            expect(out).toContain(expr);
        }
    });
});