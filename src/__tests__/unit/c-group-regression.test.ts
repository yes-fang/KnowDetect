import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { sizeBlanksByAnswer, blankWidthFor } from '@/lib/question/answer-blanks';

const data = JSON.parse(readFileSync('/path/to/knowdetect-src/.c-group.json', 'utf8')) as Record<
    string,
    { shortId: string; questionText: string; answerText: string; sub: string }
>;

const blankRuns = (text: string) => [...text.matchAll(/[＿_]{2,}/g)].map((m) => m[0].length);

describe('C 组横线宽度', () => {
    it('Qa7Qj2：4 个空一个不少，且数学空不超过 12 格', () => {
        const item = data.Qa7Qj2;
        const out = sizeBlanksByAnswer(item.questionText, item.answerText);
        const runs = blankRuns(out);
        expect(runs.length).toBe(4);
        expect(Math.max(...runs)).toBeLessThanOrEqual(12);
    });

    it('Qa7Qj2：至少有一空按答案提炼成短空（62 / 锐角 级别）', () => {
        const item = data.Qa7Qj2;
        const out = sizeBlanksByAnswer(item.questionText, item.answerText);
        const runs = blankRuns(out);
        expect(Math.min(...runs)).toBeLessThanOrEqual(6);
    });

    it('atxJsm：11 位数那空 12 格，短答案不超长', () => {
        const item = data.atxJsm;
        const runs = blankRuns(sizeBlanksByAnswer(item.questionText, item.answerText));
        expect(Math.max(...runs)).toBeLessThanOrEqual(12);
        expect(runs.length).toBeGreaterThanOrEqual(4);
    });

    it('aPLXcv：答案带过程（除以18（…））也只画短横线', () => {
        const item = data.aPLXcv;
        const runs = blankRuns(sizeBlanksByAnswer(item.questionText, item.answerText));
        expect(runs.length).toBe(1);
        expect(runs[0]).toBeLessThanOrEqual(8);
        expect(blankWidthFor('除以 18（缩小到原来的 1/18）')).toBeLessThanOrEqual(8);
    });

    it('QozxGe 回归：算式等号/约等号后仍然不留横线', () => {
        const out = sizeBlanksByAnswer(
            '1. 直接写出得数。\n$72\\times40=$ ____　$203\\times62\\approx$ ____',
            '$72\\times40=2880$\n$203\\times62\\approx12000$',
        );
        expect(blankRuns(out).length).toBe(0);
    });

    it('ZZX8Mz：长句横线保留（简答题书写位），不被缩成短空', () => {
        const item = data.ZZX8Mz;
        const runs = blankRuns(sizeBlanksByAnswer(item.questionText, item.answerText));
        expect(runs.length).toBeGreaterThanOrEqual(1);
        expect(Math.max(...runs)).toBeGreaterThanOrEqual(20);
    });
});