import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { StructuredQuestion } from '@/components/question/structured-question';
import { sizeBlanksByAnswer } from '@/lib/question/answer-blanks';

const data = JSON.parse(readFileSync('/path/to/knowdetect-src/.b-group.json', 'utf8')) as Record<
    string,
    { shortId: string; questionText: string; answerText: string; sub: string }
>;

const render = (id: string) => {
    const item = data[id];
    return renderToStaticMarkup(
        <StructuredQuestion text={sizeBlanksByAnswer(item.questionText, item.answerText)} subject={item.sub} />,
    );
};

describe('B 组回归用例', () => {
    it('6P1WU8 拼音表按 3 列网格排，单元格不粘连', () => {
        const html = render('6P1WU8');
        expect(html).toContain('repeat(3, minmax(0, 1fr))');
        expect(html).toContain('倔（jiān jiàng）硬');
        // 每格独立成块，不能三格挤在一个段落里
        expect((html.match(/class="min-w-0"/g) ?? []).length).toBeGreaterThanOrEqual(15);
    });

    it('FizCVY (1)(2)(3) 排成一行三列（不拆成两排）', () => {
        const html = render('FizCVY');
        expect(html).toContain('repeat(3, minmax(0, 1fr))');
        for (const n of ['(1)', '(2)', '(3)']) expect(html).toContain(n);
    });

    it('Dkdgr8 四个选项走 OptionGrid（2×2 由客户端实测决定），不横向滑动', () => {
        const html = render('Dkdgr8');
        expect((html.match(/<li /g) ?? []).length).toBe(4);
        for (const t of ['购买 1 把椅子的钱', '购买 5 把椅子的钱', '购买 10 把椅子的钱', '购买 50 把椅子的钱']) {
            expect(html).toContain(t);
        }
        expect(html).toContain('竖式中箭头所指表示');
    });
});