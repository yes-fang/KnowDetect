import { describe, it, expect } from 'vitest';
import { guessSubjectKey } from '@/lib/guess-subject';

describe('guessSubjectKey — 学科粗判', () => {
    it('回归：四年级「平行与垂直」几何题（无数字无符号）应判数学，不是语文', () => {
        const q = '六组直线图①～⑥（见原图）。\n\n下面各组直线中，互相平行的有（　　）。（填序号）\n下面各组直线中，相交的有（　　）。（填序号）\n在相交的直线中，互相垂直的有（　　）。（填序号）';
        expect(guessSubjectKey(q)).toBe('math');
    });

    it('几何关键词单句也能判数学', () => {
        expect(guessSubjectKey('互相平行的有（　　）')).toBe('math');
        expect(guessSubjectKey('下面各组直线中，相交的有（　　）。（填序号）')).toBe('math');
        expect(guessSubjectKey('用量角器量出下面各角的度数')).toBe('math');
    });

    it('纯语文题（古诗/字音）仍判语文', () => {
        expect(guessSubjectKey('古诗《暮江吟》的作者是谁？请默写这首诗。')).toBe('chinese');
    });

    it('英语题判英语', () => {
        expect(guessSubjectKey('What is the letter? 补全对话')).toBe('english');
    });
});