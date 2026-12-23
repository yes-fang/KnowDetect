import { describe, it, expect } from 'vitest';
import { parseBankPage } from '@/lib/ai/bank-page';
import { snapshotOriginalQuestion } from '@/lib/exam/exam';

describe('parseBankPage — GROUP_STEM 大题前提', () => {
    it('parses groupStem into BankPageItem', () => {
        const raw = `### LABEL
一、1
### GROUP_STEM
一 选出与画线单词同类的一项。
### PROBLEM_TEXT
1. My grandma is a farmer. A. worker B. mother
### ANSWER
B
### EXPLANATION
考什么：词义
### HAS_FIGURE
no
### FIGURE_BAND
{"top":null,"bottom":null}
### TAGS
主：KP-ENG-001
### DIFFICULTY
2
---PAGE_ITEM---`;
        const items = parseBankPage(raw, []);
        expect(items).toHaveLength(1);
        expect(items[0].groupStem).toBe('一 选出与画线单词同类的一项。');
    });

    it('无 GROUP_STEM / 无 → undefined', () => {
        const raw = `### LABEL
1
### PROBLEM_TEXT
计算 3+5。
### ANSWER
8
### EXPLANATION
加法
### HAS_FIGURE
no
### FIGURE_BAND
{"top":null,"bottom":null}
### TAGS
### DIFFICULTY
1
---PAGE_ITEM---`;
        const items = parseBankPage(raw, []);
        expect(items[0].groupStem).toBeUndefined();
    });
});

describe('snapshotOriginalQuestion — groupStem 透传到组卷快照', () => {
    it('copies groupStem from ErrorItem to ExamQuestion snapshot', () => {
        const snap = snapshotOriginalQuestion({
            questionText: '（　）1. My grandma is a farmer.',
            answerText: 'B',
            analysis: '解析',
            figureSvg: null,
            figuresJson: null,
            figureScale: 100,
            figureAlign: 'center',
            answerSpacePx: null,
            questionType: 'choice',
            groupStem: '一 选出与画线单词同类的一项。',
        });
        expect(snap.groupStem).toBe('一 选出与画线单词同类的一项。');
    });

    it('groupStem 缺失 → null', () => {
        const snap = snapshotOriginalQuestion({
            questionText: '计算 3+5',
            answerText: '8',
            analysis: '',
            figureSvg: null,
            figureScale: 100,
            figureAlign: 'center',
            answerSpacePx: null,
            questionType: null,
        });
        expect(snap.groupStem).toBeNull();
    });
});