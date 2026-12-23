import { describe, it, expect } from 'vitest';
import { parseMarkdownSolutions } from '@/lib/ai/homework-solve';

describe('parseMarkdownSolutions — 兼容模型返回 JSON 数组（2026-12-16 补抽实际输出）', () => {
    it('parses JSON array with GROUP/PROBLEM_TEXT/ANSWER/BAND object', () => {
        const raw = JSON.stringify([
            {
                GROUP: '2. 写出、读出下面各数。',
                GROUP_STEM: '写出、读出下面各数。',
                MATERIAL: '无',
                PROBLEM_TEXT: '(1)由八千万、四百万、二十万和二十组成。写作：____',
                TYPE: 'objective',
                FORMAT: 'fill_blank',
                ANSWERMODE: 'ordered',
                STUDENT_ANSWER: '8420 0020',
                EXPLANATION: '考的是按数位组成写数。',
                ANSWER: '84200020',
                BAND: { top: 700, bottom: 760 },
            },
            {
                GROUP: '2. 写出、读出下面各数。',
                GROUP_STEM: '无',
                MATERIAL: '—',
                PROBLEM_TEXT: '(2)表示7009个万和205个一。读作：____',
                ANSWER: '七千零九万零二百零五',
                BAND: { top: 760, bottom: 820 },
            },
        ]);
        const items = parseMarkdownSolutions(raw);
        expect(items.length).toBe(2);
        expect(items[0].groupStem).toBe('写出、读出下面各数。');
        expect(items[0].question).toContain('由八千万');
        expect(items[0].answer).toBe('84200020');
        expect(items[0].top).toBe(700);
        expect(items[0].bottom).toBe(760);
        expect(items[1].groupStem).toBeUndefined(); // "无" → undefined
    });

    it('```json 包裹的 JSON 数组也能解析', () => {
        const raw = '```json\n[{"PROBLEM_TEXT":"计算 3+5。","ANSWER":"8","BAND":{"top":10,"bottom":20}}]\n```';
        const items = parseMarkdownSolutions(raw);
        expect(items.length).toBe(1);
        expect(items[0].question).toContain('计算');
        expect(items[0].answer).toBe('8');
    });

    it('Markdown 分节格式仍正常解析（不回归）', () => {
        const raw = `### PROBLEM_TEXT
1. 计算 3+5。
### ANSWER
8
### BAND
{"top":10,"bottom":20}
---PROBLEM_SEPARATOR---`;
        const items = parseMarkdownSolutions(raw);
        expect(items.length).toBe(1);
        expect(items[0].answer).toBe('8');
    });
});
describe('parseMarkdownSolutions — 题号剥离不能吃掉算式开头数字（2026-12-18 回归）', () => {
    const block = (problem: string) => `### GROUP
无
### PROBLEM_TEXT
${problem}
### ANSWER
121
### BAND
{"top":100,"bottom":200}`;

    it('口算「72÷6=____」原样保留，不被当成题号 72', () => {
        const [item] = parseMarkdownSolutions(block('72÷6=____'));
        expect(item.question).toBe('72÷6=____');
    });

    it('题号仍会被剥掉（3. / 第3题 / （3））', () => {
        expect(parseMarkdownSolutions(block('3. 直接写出得数。'))[0].question).toBe('直接写出得数。');
        expect(parseMarkdownSolutions(block('第3题 直接写出得数。'))[0].question).toBe('直接写出得数。');
        expect(parseMarkdownSolutions(block('（3）直接写出得数。'))[0].question).toBe('直接写出得数。');
    });

    it('「1(1)」这种复合题号也照旧剥掉', () => {
        const [item] = parseMarkdownSolutions(block('1.(1) 由八千万、四百万组成。写作：____'));
        expect(item.question.startsWith('由八千万')).toBe(true);
    });

});

describe('parseMarkdownSolutions — 分隔符残渣清理（2026-12-18 回归）', () => {
    it('ANSWER 里夹 "---" 与 ---PROBLEM_SEPARATOR--- 会被去掉', () => {
        const md = `### PROBLEM_TEXT
72+49=____
### ANSWER
121
---
---PROBLEM_SEPARATOR---
### PROBLEM_TEXT
32×70=____
### ANSWER
2240`;
        const items = parseMarkdownSolutions(md);
        expect(items).toHaveLength(2);
        expect(items[0].answer).toBe('121');
        expect(items[1].answer).toBe('2240');
        expect(items[0].question).toBe('72+49=____');
    });

    it('STUDENT_ANSWER 里夹分隔线也清掉（否则跟答案比对不上判存疑）', () => {
        const md = `### PROBLEM_TEXT
批发部今天一共售出（____）箱
### ANSWER
360
### STUDENT_ANSWER
360
---
### BAND
{"top":100,"bottom":200}`;
        const [item] = parseMarkdownSolutions(md);
        expect(item.answer).toBe('360');
        expect(item.studentAnswer).toBe('360');
    });
});
