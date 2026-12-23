import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StructuredQuestion } from '@/components/question/structured-question';
import { planColumnsFor } from '@/lib/question/multi-column';
import { cleanStemText } from '@/lib/question/stem-text';

const AN4 = '2. 按要求填写词语。（4点）\n\n____鼓____天　　____耳欲____\n\n响____云____　　________私语\n\n（1）老师的话还没说完，讲台上已经交头接耳，____起来。\n\n（2）大街小巷，____，人们正在庆祝我国奥运健儿得胜归来。';
const F1B = '第12题  选择正确的读音，“✓”\n(1) 闷(mēn mèn)唱                (2) 薄(bó báo)雾\n(3) 霎(shà chà)时                (4) 薄(bó báo)纸';
const PQ4 = '用书中词语概括人物本领。\n孙悟空：_________ 猪八戒：_________ 哪 吒：_________\n女 娲：_________ 姜子牙：_________ 葫芦娃：_________';
const POEM = '\n                         浪淘沙\n\n                      [唐]刘禹锡\n\n           八月 ________________ ， ________________ 。\n\n           须臾 ________________ ， ________________ 。';
const BO = '二郎神担山赶太阳\n\n传说在很久很久以前，天空有十二个太阳同时照射大地，气候炎热无比，草木枯焦，人们汗如雨，苦不堪言。当时，在东南方盱眙(xū yí)县的山上，有一位法力无边的大师，他有徒姓杨名戬，又叫二郎神。二郎神决心捉拿太阳，为民除害。\n\n(1)根据文章内容，概括起因、经过和结果。\n____\n\n(2)体会他的形象。\n____\n\n(3)通过这件事说说你的感受。\n____';
const KPC = "(____) 2. —There is a big library there! —Yes! ____\n\nA. Let's buy some books!\nB. Let's play games.\nC. Let's read together!";
const SQ5 = '（二）阅读短文，选择正确的答案。（4☆）\n(    )4. Daming often plays football with his friends in the ____.\nA. park\nB. library\nC. playground';

describe('v1.1 第二批渲染修复', () => {
    it('an4R1w 四词条 2 列 2 行，横线不丢', () => {
        const cp = planColumnsFor(AN4);
        expect(cp?.kind).toBe('space-columns');
        expect((cp as { columns: number }).columns).toBe(2);
        const html = renderToStaticMarkup(<StructuredQuestion text={AN4} subject="语文" />);
        expect(html).toContain('repeat(2, minmax(0, 1fr))');
        // 词条块在（1）之前：从「（1）」右缘开始、不顶格
        expect(html).toContain('margin-left:2.75em');
        // 下划线转全角，不丢
        expect(html).toContain('＿＿＿＿鼓＿＿＿＿天');
        expect(html).toContain('按要求填写词语'.slice(0, 4));
    });

    it('F1Br73 四拼音 2 列（偶数按 2 列）', () => {
        const cp = planColumnsFor(F1B);
        expect(cp?.kind).toBe('numbered');
        expect((cp as { columns: number }).columns).toBe(2);
        const html = renderToStaticMarkup(<StructuredQuestion text={F1B} subject="语文" />);
        expect(html).toContain('repeat(2, minmax(0, 1fr))');
    });

    it('Pq4R7x 六人名 3 列 2 行', () => {
        const cp = planColumnsFor(PQ4);
        expect(cp?.kind).toBe('space-columns');
        expect((cp as { columns: number }).columns).toBe(3);
        const rows = (cp as { rows: string[][] }).rows;
        expect(rows[0]).toEqual(['孙悟空：_________', '猪八戒：_________', '哪 吒：_________']);
        const html = renderToStaticMarkup(<StructuredQuestion text={PQ4} subject="语文" />);
        expect(html).toContain('repeat(3, minmax(0, 1fr))');
    });

    it('3RHejH 古诗词整首居中（诗题/作者/诗句）', () => {
        const out = cleanStemText(POEM);
        expect(out).toContain('[浪淘沙](#center)');
        expect(out).toContain('[唐]刘禹锡](#center)');
        expect(out).toMatch(/\[八月 .*#center\)/);
    });

    it('boP9Mr 阅读正文段首缩进 2 字符，标题仍居中', () => {
        const out = cleanStemText(BO);
        expect(out).toContain('[二郎神担山赶太阳](#center)');
        expect(out).toContain('\u3000\u3000传说在很久很久以前');
        // 经 MarkdownRenderer 渲染后缩进仍在（normalizeText 的 \s* 曾吞掉 \u3000）
        const html = renderToStaticMarkup(<StructuredQuestion text={BO} subject="语文" />);
        expect(html).toContain('\u3000\u3000传说在很久很久以前');
    });

    it('KPCcCd 英语长选项走 OptionGrid（<li>），不再用 150px max-content 网格', () => {
        const html = renderToStaticMarkup(<StructuredQuestion text={KPC} subject="英语" />);
        expect(html).toContain('<li');
        expect(html).not.toContain('max-content');
        expect(html).not.toContain('150px');
    });

    it('5tSQVs 英语短选项无 span>div 非法嵌套', () => {
        const html = renderToStaticMarkup(<StructuredQuestion text={SQ5} subject="英语" />);
        expect(/<span[^>]*>\s*<div/.test(html)).toBe(false);
        // 选项从「（　）4. 」右侧开始（隐形占位前缀），不顶格
        expect(html).toContain('invisible');
        expect(html).toContain('（　）4. ');
    });
});
