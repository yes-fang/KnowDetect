import { describe, it, expect } from 'vitest';
import { assignItemColumns } from '@/lib/homework/column-detect';
import type { OcrLine } from '@/lib/import/label-bands';

const line = (text: string, x: number, y: number, w = 0.3, h = 0.03): OcrLine => ({ text, x, y, w, h });
const layout = { kind: 'two_column' as const, splitX: 0.56 };

describe('assignItemColumns — 题干左栏+选项右栏 的题（用户英语卷真实案例 2026-12-16）', () => {
    it('题号行在左栏、选项行在右栏 → 整题框应覆盖题干+选项（左右都包住）', () => {
        // 模拟第 1 题：题号行 x[0.17-0.55]（左半跨中线），选项 A.worker x[0.56-0.69] B.mother x[0.72-0.84]
        const lines: OcrLine[] = [
            line('(A)1.My grandma is a farmer', 0.17, 0.33, 0.38, 0.03),
            line('A.worker', 0.56, 0.34, 0.13, 0.03),
            line('B.mother', 0.72, 0.35, 0.11, 0.03),
            // 相邻题（避免题带判进下一题）
            line('(A)2.This is my father', 0.17, 0.37, 0.3, 0.03),
            line('A.uncle', 0.57, 0.38, 0.09, 0.03),
        ];
        const items = [{ top: 320, bottom: 360 }, { top: 365, bottom: 395 }];
        const hints = assignItemColumns(items, lines, layout);
        // 第 1 题：必须同时包住题号行和右侧选项，left ≈ 170, right ≈ 840
        expect(hints[0]).not.toBeNull();
        expect(hints[0]!.left).toBeLessThan(200);
        expect(hints[0]!.right).toBeGreaterThan(800);
    });

    it('左栏独立题（题号+题干+选项都在左半）→ column=left 且框窄', () => {
        const lines: OcrLine[] = [
            line('1. 小明家离学校 500 米', 0.08, 0.3, 0.35, 0.03),
            line('A. 100 米 B. 500 米', 0.08, 0.34, 0.4, 0.03),
            line('2. 小红 3 分钟走 200 米', 0.08, 0.38, 0.35, 0.03),
            line('A. 200 米 B. 300 米', 0.08, 0.42, 0.4, 0.03),
        ];
        const items = [{ top: 290, bottom: 355 }, { top: 370, bottom: 430 }];
        const hints = assignItemColumns(items, lines, layout);
        expect(hints[0]?.column).toBe('left');
        expect(hints[0]!.left).toBeLessThan(150);
        expect(hints[0]!.right).toBeLessThan(550);
    });

    it('右栏独立题（题号行在右半）→ column=right', () => {
        const lines: OcrLine[] = [
            line('6. 计算 25×4=100', 0.6, 0.3, 0.3, 0.03),
            line('7. 计算 36÷6=6', 0.6, 0.35, 0.3, 0.03),
        ];
        const items = [{ top: 290, bottom: 340 }, { top: 345, bottom: 370 }];
        const hints = assignItemColumns(items, lines, layout);
        expect(hints[0]?.column).toBe('right');
        expect(hints[0]!.left).toBeGreaterThan(550);
    });
});