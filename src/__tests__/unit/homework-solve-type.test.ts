import { describe, it, expect } from 'vitest';
import { parseMarkdownSolutions } from '@/lib/ai/homework-solve';

const SAMPLE = `### GROUP
无
### MATERIAL
—
### PROBLEM_TEXT
1. 在一个梯形中，最多有（____）个直角。
A. 1　B. 2　C. 3　D. 4
### TYPE
objective
### FORMAT
choice
### STUDENT_ANSWER
A
### EXPLANATION
考什么：梯形的直角。
### ANSWER
B
### BAND
{"top":320,"bottom":405}
---PROBLEM_SEPARATOR---
### GROUP
无
### PROBLEM_TEXT
2. 请写出梯形面积公式的推导过程。
### TYPE
subjective（主观题）
### FORMAT
fill_blank
### STUDENT_ANSWER
上底加下底乘高除以二
### EXPLANATION
考什么：梯形面积。
### ANSWER
略
### BAND
{"top":500,"bottom":600}
---PROBLEM_SEPARATOR---
### GROUP
无
### PROBLEM_TEXT
3. 没有 type 字段的老响应
### STUDENT_ANSWER
x
### EXPLANATION
旧格式
### ANSWER
x
### BAND
{"top":700,"bottom":800}`;

describe('parseMarkdownSolutions 的 type / format 弱信号字段（v2 收敛）', () => {
    it('解析 TYPE / FORMAT（含「subjective（主观题）」这种带括号写法）', () => {
        const list = parseMarkdownSolutions(SAMPLE);
        expect(list.length).toBe(3);
        expect(list[0].type).toBe('objective');
        expect(list[0].format).toBe('choice');
        expect(list[1].type).toBe('subjective');
        expect(list[1].format).toBe('fill_blank');
    });

    it('缺失或非法值一律 unknown，不影响题干/答案解析', () => {
        const list = parseMarkdownSolutions(SAMPLE);
        expect(list[2].type).toBe('unknown');
        expect(list[2].format).toBe('unknown');
        expect(list[2].question).toContain('老响应');
        expect(list[2].answer).toBe('x');

        const bad = parseMarkdownSolutions('### PROBLEM_TEXT\n4. 题\n### TYPE\n随便写的\n### FORMAT\n???\n### ANSWER\nA\n');
        expect(bad[0].type).toBe('unknown');
        expect(bad[0].format).toBe('unknown');
        expect(bad[0].answer).toBe('A');
    });
});
