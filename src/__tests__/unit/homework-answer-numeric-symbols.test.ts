import { describe, it, expect } from 'vitest';
import { compareAnswers } from '@/lib/answer-compare';

describe('sameAnswerStrict numeric symbols (Critical 3 regression)', () => {
    it('3.5 vs 35 must NOT be equal', () => {
        expect(compareAnswers('3.5', '35').verdict).not.toBe('correct');
    });
    it('1/2 vs 12 must NOT be equal', () => {
        expect(compareAnswers('1/2', '12').verdict).not.toBe('correct');
    });
    it('-5 vs 5 must NOT be equal', () => {
        expect(compareAnswers('-5', '5').verdict).not.toBe('correct');
    });
    it('0.5 vs 05 must NOT be equal', () => {
        expect(compareAnswers('0.5', '05').verdict).not.toBe('correct');
    });
});

describe('compareAnswers unordered numeric (Important 6 regression)', () => {
    it('fraction answers "1/2、3/4" vs "1、2、3、4" must NOT be correct', () => {
        const result = compareAnswers('1/2、3/4', '1、2、3、4', null, 'unordered');
        expect(result.verdict).not.toBe('correct');
    });
    it('genuine same fraction set in any order stays correct', () => {
        expect(compareAnswers('1/2、3/4', '3/4、1/2', null, 'unordered').verdict).toBe('correct');
    });
});