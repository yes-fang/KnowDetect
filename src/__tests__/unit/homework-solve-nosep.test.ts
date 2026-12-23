import { describe, it, expect } from 'vitest';
import { parseMarkdownSolutions } from '@/lib/ai/homework-solve';

describe('parseMarkdownSolutions — 无 PROBLEM_SEPARATOR 时按 ### GROUP 切题（2026-12-16 实测 auto+reasoning none）', () => {
    it('two ### GROUP blocks without separator → 2 items', () => {
        const raw = `### GROUP
1. (1) 仿照示例给各数分级，再读数。
### GROUP_STEM
1. (1) 阅读
### MATERIAL
无
### PROBLEM_TEXT
34┆8006 读作：________
### TYPE
objective
### ANSWER
三十四万八千零六
### BAND
{"top":100,"bottom":200}

---

### GROUP
1. (2) 写出下面各数。
### GROUP_STEM
1. (2) 写数
### MATERIAL
无
### PROBLEM_TEXT
五千万零五百二十 写作：________
### TYPE
objective
### ANSWER
50000520
### BAND
{"top":210,"bottom":300}`;
        const items = parseMarkdownSolutions(raw);
        expect(items).toHaveLength(2);
        expect(items[0].question).toContain('读作');
        expect(items[0].answer).toBe('三十四万八千零六');
        expect(items[0].top).toBe(100);
        expect(items[0].bottom).toBe(200);
        expect(items[1].question).toContain('写作');
        expect(items[1].answer).toBe('50000520');
        expect(items[1].top).toBe(210);
    });

    it('separator format still takes priority (no regression)', () => {
        const raw = `### PROBLEM_TEXT
一题
### ANSWER
A
---PROBLEM_SEPARATOR---
### PROBLEM_TEXT
二题
### ANSWER
B`;
        const items = parseMarkdownSolutions(raw);
        expect(items).toHaveLength(2);
        expect(items[0].answer).toBe('A');
        expect(items[1].answer).toBe('B');
    });
});