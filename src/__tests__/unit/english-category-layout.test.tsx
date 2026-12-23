import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StructuredQuestion } from '@/components/question/structured-question';
import { planColumnsFor } from '@/lib/question/multi-column';
import { normalizeBracketSlot } from '@/lib/question/stem-text';

/**
 * 5n4KQi：英语「选出不同类的一项」，题号写在括号前面（`1. ( ) A. teacher B. doctor C. sweep`）。
 *
 * 用户要求：括号 + 题号 + A/B/C 排成一行。
 * 曾经的故障链（2026-11-20 实测）：
 *   reorderBracketNumber 把选项用全角双空格隔开后 → planColumnsFor 误判成「空格对齐成列」
 *   → 详情页被 ColumnBlock 抢走，括号被切成 `（` 和 `）1. A. teacher` 两格（data-plan 丢失）。
 * 所以这里同时守住三件事：判定入口、网格守卫、渲染产物。
 */
const TEXT = [
    '一 选出不同类的一项。',
    '1. ( ) A. teacher B. doctor C. sweep',
    '2. ( ) A. clean B. worker C. make',
    '3. ( ) A. nurse B. sing C. dance',
    '4. ( ) A. busy B. tired C. room',
].join('\n');

describe('normalizeBracketSlot 括号作答位归一化', () => {
    it('题号在前 → 括号在前、选项之间全角双空格', () => {
        const { text, changed } = normalizeBracketSlot('1. ( ) A. teacher B. doctor C. sweep');
        expect(changed).toBe(true);
        expect(text).toBe('（　）1. A. teacher\u3000\u3000B. doctor\u3000\u3000C. sweep');
    });

    it('括号被横线/空白撑开时也压回留白作答位', () => {
        expect(normalizeBracketSlot('（____）2. A. kind').text).toBe('（　）2. A. kind');
        expect(normalizeBracketSlot('(   )3. A. smile').text).toBe('（　）3. A. smile');
    });

    it('普通句子不动（不误伤括号里的正文）', () => {
        const plain = '阅读短文，回答问题（用一句话概括）。';
        expect(normalizeBracketSlot(plain)).toEqual({ text: plain, changed: false });
    });
});

describe('5n4KQi 排版：一行放括号+题号+三选项', () => {
    it('归一化后的文本不再被判成「空格对齐成列」', () => {
        expect(planColumnsFor(normalizeBracketSlot(TEXT).text)).toBeNull();
    });

    it('详情页走 english-category 分支（不被网格抢走）', () => {
        const out = renderToStaticMarkup(<StructuredQuestion text={TEXT} subject="英语" />);
        expect(out).toContain('data-plan="english-category"');
        // 括号作答位必须是空白，不能是补出来的横线
        expect(out).toContain('（\u3000）1.');
        expect(out).not.toContain('（＿＿＿）');
        // 一行 = 括号+题号一列 + A/B/C 三列（每列按内容宽，head 列不吸满剩余空间）
        expect(out).toMatch(/grid-template-columns:repeat\(4, minmax\(0,max-content\)\)/);
        // 括号不能被切成两格
        expect(out).not.toContain('>（<');
    });

    it('每个小问的选项都落在同一行（4 个小问 → 4 个 contents 行）', () => {
        const out = renderToStaticMarkup(<StructuredQuestion text={TEXT} subject="英语" />);
        expect((out.match(/class="contents"/g) ?? []).length).toBe(4);
    });
});
