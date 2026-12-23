import { describe, it, expect } from 'vitest';
import { parseMarkdownSolutions } from '@/lib/ai/homework-solve';
import { mergeByGroup } from '@/lib/homework-group';
import type { MarkdownSolution } from '@/lib/ai/homework-solve';

const base = (over: Partial<MarkdownSolution> = {}): MarkdownSolution => ({
    no: '1',
    question: '题干',
    answer: '答案',
    explanation: '解析',
    studentAnswer: '作答',
    top: 100,
    bottom: 200,
    ...over,
});

describe('parseMarkdownSolutions — ANSWERMODE', () => {
    it('parses unordered', () => {
        const text = `### GROUP
无
### PROBLEM_TEXT
1. 读一个七位数时要读出两个零，写一写可能的数。
### STUDENT_ANSWER
8370754、8037504、8037054、8030754
### ANSWERMODE
unordered
### ANSWER
8030754、8037054、8037504、8370504
### BAND
{"top":100,"bottom":200}`;
        const items = parseMarkdownSolutions(text);
        expect(items).toHaveLength(1);
        expect(items[0].answerMode).toBe('unordered');
    });

    it('parses ordered', () => {
        const text = `### PROBLEM_TEXT
1. 先算加法，再算乘法。
### ANSWERMODE
ordered
### ANSWER
20
### BAND
{"top":100,"bottom":200}`;
        expect(parseMarkdownSolutions(text)[0].answerMode).toBe('ordered');
    });

    it('defaults to unknown when missing or garbage', () => {
        const missing = `### PROBLEM_TEXT
1. 计算 3+5。
### ANSWER
8
### BAND
{"top":100,"bottom":200}`;
        expect(parseMarkdownSolutions(missing)[0].answerMode).toBe('unknown');

        const garbage = `### PROBLEM_TEXT
1. 计算 3+5。
### ANSWERMODE
随便写点别的
### ANSWER
8
### BAND
{"top":100,"bottom":200}`;
        expect(parseMarkdownSolutions(garbage)[0].answerMode).toBe('unknown');
    });
});

describe('mergeByGroup — answerMode', () => {
    it('每条小题各自保留自己的 answerMode（不再组内取第一条）', () => {
        const merged = mergeByGroup([
            { solution: base({ no: '1(1)', group: '第1题', answerMode: 'unknown' }), judgement: { verdict: 'correct', confidence: 0.9 }, no: '1(1)' },
            { solution: base({ no: '1(2)', group: '第1题', answerMode: 'unordered' }), judgement: { verdict: 'correct', confidence: 0.9 }, no: '1(2)' },
        ]);
        expect(merged).toHaveLength(2);
        expect(merged[0].answerMode).toBe('unknown');
        expect(merged[1].answerMode).toBe('unordered');
    });

    it('defaults to unknown when no sub-item has one', () => {
        const merged = mergeByGroup([
            { solution: base({ no: '2' }), judgement: { verdict: 'correct', confidence: 0.9 }, no: '2' },
        ]);
        expect(merged[0].answerMode).toBe('unknown');
    });
});
