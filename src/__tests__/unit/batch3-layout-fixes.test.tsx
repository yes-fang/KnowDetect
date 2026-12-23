import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StructuredQuestion } from '@/components/question/structured-question';
import { sizeBlanksByAnswer } from '@/lib/question/answer-blanks';
import { cleanStemText } from '@/lib/question/stem-text';
import { planColumnsFor } from '@/lib/question/multi-column';

const YMJ = '3. 小越计算 $125\\times12$ 时，将 12 抄成了 2，为了弥补小越的错误，我们需要（ ）（填序号，有几个填几个）\n\n① 将积乘 6\n② 将积除以 6\n③ 将积加 10\n④ 将积加 $125\\times10$';
const KRS_TAIL = '（4）“游船、画舫在湖面慢慢地滑过，几乎不留一点儿痕迹。”这句话中“滑”用得好，是因为（____）\nA. 游船和画舫本来在水里就是用篙撑着滑的，所以“滑”用得准确。\nB. “滑”字与前面一句“昆明湖静得像一面镜子”相衬托，一静一动，更加突出了湖水的静。';
const QOZ = '\n1. 直接写出得数。（8分）\n\n$72\\times40=$ ____　$400\\times20=$ ____\n\n$203\\times62\\approx$ ____　$59\\times296\\approx$ ____';
const YFK = '小明开始写作业时,钟面上的时针指在5和6之间,分针指向6,完成作业时,分针正好转过了180∘,时针转动了\n____ ∘。小明是在下午 ____ 时完成作业的,此时分针与时针形成的角是 ____ ∘,是一个 ____ 角.';
const SWF = '笔算下面各题(第4题要验算)\n(1)407 × 25 = ____\n(2)530 × 32 = ____\n(3)540 × 680 = ____\n(4)64 × 405 = ____';

describe('本批 5 条修复实测', () => {
    it('ymjFjA 题干不再丢', () => {
        const html = renderToStaticMarkup(<StructuredQuestion text={YMJ} subject="数学" />);
        expect(html).toContain('小越计算');
        expect(html).toContain('将积乘 6');
        const cols = planColumnsFor(YMJ);
        expect(cols?.kind).toBe('numbered');
        expect((cols as { before?: string }).before).toContain('小越计算');
    });

    it('kRS7VR 长选项加 3.5ch 缩进（词义块分支）', () => {
        const text = [
            '（1）写出下列词语的近义词。',
            '远眺——（＿＿＿＿）',
            '葱郁——（＿＿＿＿）',
            '隐隐约约——（＿＿＿＿＿）',
            '（4）“游船、画舫在湖面慢慢地滑过。”这句话中“滑”用得好，是因为（＿＿）',
            'A. 游船和画舫本来在水里就是用篙撑着滑的，所以“滑”用得准确。',
            'B. “滑”字与前面一句“昆明湖静得像一面镜子”相衬托，一静一动，更加突出了湖水的静。',
        ].join('\n');
        const html = renderToStaticMarkup(<StructuredQuestion text={text} subject="语文" />);
        expect(html).toContain('pl-[3.5ch]');
        // A/B 必须是两个独立段落（否则缩进落不到行上）
        expect((html.match(/pl-\[3\.5ch\]/g) ?? []).length).toBe(2);
        // 词条网格要从「（1）」右缘开始，不顶格（kRS7VR 用户 2026-12-15）
        expect(html).toContain('margin-left:2.75em');
    });

    it('QozxGe 约等号后不留横线', () => {
        const out = sizeBlanksByAnswer(QOZ, '$203\\times62\\approx12000$');
        expect(out).not.toMatch(/\\approx\$?\s*＿/);
        expect(out).toContain('\\approx$');
    });

    it('1aYFKJ 横线并回上一行', () => {
        const out = cleanStemText(YFK);
        const firstLine = out.split('\n').filter(Boolean)[0];
        expect(firstLine).toContain('时针转动了');
        expect(firstLine).toContain('∘');
        expect(out.split('\n').filter(Boolean).length).toBe(1);
    });

    it('sWfWPt 竖式：算式后无横线 + 纯空白书写区', () => {
        const html = renderToStaticMarkup(<StructuredQuestion text={SWF} subject="数学" />);
        expect(html).not.toMatch(/25\s*=\s*[＿_]/);
        expect(html).toContain('h-24');
        expect(html).not.toContain('border-b border-slate-400');
        expect((html.match(/\(1\)/g) ?? []).length).toBeGreaterThan(0);
    });
});