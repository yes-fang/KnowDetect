import { describe, it, expect } from 'vitest';
import { parseMarkdownSolutions } from '@/lib/ai/homework-solve';
import { mergeByGroup } from '@/lib/homework-group';
import type { MarkdownSolution } from '@/lib/ai/homework-solve';

const base = (over: Partial<MarkdownSolution> = {}): MarkdownSolution => ({
    no: '1',
    question: '题干',
    answer: 'A',
    explanation: '解析',
    studentAnswer: 'A',
    top: 100,
    bottom: 200,
    ...over,
});

describe('parseMarkdownSolutions — GROUP_STEM 大题前提', () => {
    it('parses groupStem', () => {
        const text = `### GROUP
无
### GROUP_STEM
一 选出与画线单词同类的一项。
### PROBLEM_TEXT
（　）1. My grandma is a farmer.
### ANSWER
A
### BAND
{"top":100,"bottom":200}`;
        const items = parseMarkdownSolutions(text);
        expect(items).toHaveLength(1);
        expect(items[0].groupStem).toBe('一 选出与画线单词同类的一项。');
    });

    it('missing / 无 → undefined', () => {
        const missing = `### PROBLEM_TEXT
1. 计算 3+5。
### ANSWER
8
### BAND
{"top":100,"bottom":200}`;
        expect(parseMarkdownSolutions(missing)[0].groupStem).toBeUndefined();

        const wu = `### GROUP_STEM
无
### PROBLEM_TEXT
1. 计算 3+5。
### ANSWER
8
### BAND
{"top":100,"bottom":200}`;
        expect(parseMarkdownSolutions(wu)[0].groupStem).toBeUndefined();
    });
});

describe('mergeByGroup — groupStem', () => {
    it('each sub-question keeps its own row, groupStem kept on every row (不再合并)', () => {
        const merged = mergeByGroup([
            { solution: base({ no: '1(1)', group: '第1题', groupStem: '一 选出与画线单词同类的一项。' }), judgement: { verdict: 'correct', confidence: 0.9 }, no: '1(1)' },
            { solution: base({ no: '1(2)', group: '第1题', groupStem: '一 选出与画线单词同类的一项。' }), judgement: { verdict: 'correct', confidence: 0.9 }, no: '1(2)' },
        ]);
        expect(merged).toHaveLength(2);
        expect(merged[0].groupStem).toBe('一 选出与画线单词同类的一项。');
        expect(merged[1].groupStem).toBe('一 选出与画线单词同类的一项。');
    });

    it('standalone item keeps its groupStem; none → undefined', () => {
        const merged = mergeByGroup([
            { solution: base({ no: '2', groupStem: '二 单项选择。' }), judgement: { verdict: 'wrong', confidence: 0.9 }, no: '2' },
            { solution: base({ no: '3' }), judgement: { verdict: 'correct', confidence: 0.9 }, no: '3' },
        ]);
        expect(merged[0].groupStem).toBe('二 单项选择。');
        expect(merged[1].groupStem).toBeUndefined();
    });
});