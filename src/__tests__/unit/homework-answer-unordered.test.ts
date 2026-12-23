import { describe, it, expect } from 'vitest';
import { compareAnswers } from '@/lib/answer-compare';
import { compareAnswerParts } from '@/lib/answer-parts';

const CORRECT = '8030754、8037054、8037504、8370504';
const STUDENT = '8370754、8037504、8037054、8030754';

describe('compareAnswers — answerMode=unordered', () => {
    it('3 of 4 match in any order → wrong (not all-wrong)', () => {
        const result = compareAnswers(CORRECT, STUDENT, null, 'unordered');
        expect(result.verdict).toBe('wrong');
    });

    it('same set in different order → correct', () => {
        const result = compareAnswers(CORRECT, '8370504、8037504、8037054、8030754', null, 'unordered');
        expect(result.verdict).toBe('correct');
    });

    it('multiset counts duplicates (0,0,5 vs 0,5,0 → correct; 0,0,5 vs 0,5,5 → wrong)', () => {
        expect(compareAnswers('0、0、5', '0、5、0', null, 'unordered').verdict).toBe('correct');
        expect(compareAnswers('0、0、5', '0、5、5', null, 'unordered').verdict).toBe('wrong');
    });

    it('ordered / missing answerMode keeps old behavior', () => {
        const ordered = compareAnswers(CORRECT, STUDENT, null, 'ordered');
        const legacy = compareAnswers(CORRECT, STUDENT, null);
        expect(ordered.verdict).toBe('wrong');
        expect(legacy.verdict).toBe('wrong');
    });
});

describe('compareAnswerParts — unordered', () => {
    it('matches by value, not by position', () => {
        const parts = compareAnswerParts(CORRECT, STUDENT, { answerMode: 'unordered' });
        expect(parts).toHaveLength(4);
        const mismatch = parts.filter((p) => p.status === 'mismatch');
        expect(mismatch).toHaveLength(1);
        expect(mismatch[0].text).toBe('8370754');
        expect(parts.filter((p) => p.status === 'match')).toHaveLength(3);
    });

    it('all correct → all match', () => {
        const parts = compareAnswerParts(CORRECT, '8370504、8037504、8037054、8030754', { answerMode: 'unordered' });
        expect(parts.every((p) => p.status === 'match')).toBe(true);
    });

    it('default (no options) keeps positional behavior', () => {
        const parts = compareAnswerParts(CORRECT, STUDENT);
        expect(parts.filter((p) => p.status === 'mismatch').length).toBeGreaterThan(1);
    });
});
