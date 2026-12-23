import { describe, it, expect } from 'vitest';
import { detectColumnLayout } from '@/lib/homework/column-detect';
import type { OcrLine } from '@/lib/import/label-bands';

const line = (text: string, x: number, y: number, w = 0.3, h = 0.03): OcrLine => ({ text, x, y, w, h });

describe('detectColumnLayout — 假双栏（左文字+右空白图框）不误判（用户真实案例 2026-12-16）', () => {
    it('左侧一列宽行题目 + 右侧少量透印杂字 → single（不是 two_column）', () => {
        // 模拟英语卷：左侧题目其实是宽行（跨中线），右侧只有画图框边缘的短杂字
        const lines: OcrLine[] = [
            line('C Project: Make a poster of a happy family', 0.05, 0.02, 0.9, 0.03),  // 标题宽行
            line('一 选出与画线单词同类的一项。', 0.06, 0.08, 0.5, 0.025),              // 大题要求（到 0.56）
            line('1. My grandma is a farmer. A. worker B. mother', 0.06, 0.13, 0.75, 0.025),  // 宽行跨中线
            line('2. This is my father. A. uncle B. nurse', 0.06, 0.17, 0.65, 0.025),
            line('3. I can cook for my mother. A. cool B. clean', 0.06, 0.21, 0.7, 0.025),
            line('4. I often sing and dance. A. make B. picture', 0.06, 0.25, 0.68, 0.025),
            line('5. What can you do? A. where B. they', 0.06, 0.29, 0.6, 0.025),
            line('二 单项选择。', 0.06, 0.34, 0.25, 0.025),
            line('1. —What do you often do?', 0.06, 0.38, 0.6, 0.025),
            line('A. I often cook for them. B. I can cook for them.', 0.06, 0.42, 0.8, 0.025),
            // 右侧「画图框」边缘透印杂字（短、孤立）
            line('图', 0.52, 0.45, 0.05, 0.02),
            line('片', 0.53, 0.5, 0.05, 0.02),
            line('区', 0.52, 0.55, 0.05, 0.02),
        ];
        const layout = detectColumnLayout(lines);
        expect(layout.kind).toBe('single');
    });

    it('左侧宽行（跨中线）+ 右侧空框杂字：没有右侧连贯文本块 → 不判双栏（single/uncertain 都可）', () => {
        // 更贴近截图：写作题在右半，右侧有题干短行但没有『连贯的题目文本块』。
        // 关键验收：绝不能判 two_column 把左栏题框压窄（single 与 uncertain 对下游等同：全宽画框）
        const lines: OcrLine[] = [
            line('画一张全家福，并写一写（3~4人）', 0.06, 0.5, 0.5, 0.025),
            line('My father is a/an', 0.06, 0.56, 0.3, 0.02),
            line('My mother is a/an', 0.06, 0.6, 0.3, 0.02),
            line('I have a/an', 0.06, 0.64, 0.3, 0.02),
            line('I\'m a/an', 0.06, 0.68, 0.25, 0.02),
            // 右侧空白画图框杂字（短行、零星）
            line('8.20', 0.55, 0.52, 0.06, 0.02),
            line('20', 0.6, 0.55, 0.04, 0.02),
        ];
        expect(detectColumnLayout(lines).kind).not.toBe('two_column');
    });

    it('真双栏：左右两侧各有连贯文本块 → two_column（回归）', () => {
        const lines: OcrLine[] = [];
        for (let i = 0; i < 6; i += 1) lines.push(line(`左${i}`, 0.06, 0.05 + i * 0.12, 0.38));
        for (let i = 0; i < 6; i += 1) lines.push(line(`右${i}`, 0.55, 0.05 + i * 0.12, 0.38));
        expect(detectColumnLayout(lines).kind).toBe('two_column');
    });

    it('右侧只有孤立的 1-2 个短行 → 不判双栏（single/uncertain 都可）', () => {
        const lines: OcrLine[] = [
            line('左题一', 0.06, 0.05, 0.35),
            line('左题二', 0.06, 0.1, 0.35),
            line('左题三', 0.06, 0.15, 0.35),
            line('答：右', 0.56, 0.12, 0.1),
        ];
        expect(detectColumnLayout(lines).kind).not.toBe('two_column');
    });
});