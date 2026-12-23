import { describe, it, expect } from 'vitest';
import { detectColumnLayout } from '@/lib/homework/column-detect';
import type { OcrLine } from '@/lib/import/label-bands';

const line = (text: string, x: number, y: number, w = 0.3, h = 0.03): OcrLine => ({ text, x, y, w, h });

describe('detectColumnLayout', () => {
    it('two columns: left cluster + right cluster with an empty gutter', () => {
        const lines: OcrLine[] = [];
        for (let i = 0; i < 6; i += 1) lines.push(line(`左${i}`, 0.08, 0.05 + i * 0.12, 0.3));
        for (let i = 0; i < 6; i += 1) lines.push(line(`右${i}`, 0.55, 0.05 + i * 0.12, 0.3));
        const layout = detectColumnLayout(lines);
        expect(layout.kind).toBe('two_column');
        expect(layout.splitX).not.toBeNull();
        expect(layout.splitX as number).toBeGreaterThan(0.45);
        expect(layout.splitX as number).toBeLessThan(0.55);
    });

    it('single column: full-width lines crossing the middle', () => {
        const lines: OcrLine[] = [];
        for (let i = 0; i < 8; i += 1) lines.push(line(`一行${i}`, 0.1, 0.05 + i * 0.1, 0.8));
        expect(detectColumnLayout(lines).kind).toBe('single');
    });

    it('fewer than 4 usable lines → uncertain', () => {
        const lines: OcrLine[] = [line('一', 0.1, 0.1), line('二', 0.55, 0.2), line('三', 0.1, 0.3)];
        expect(detectColumnLayout(lines).kind).toBe('uncertain');
    });

    it('4 sparse lines with one line to the right → not two-column (Important 4)', () => {
        const lines: OcrLine[] = [
            line('长题干左栏一', 0.08, 0.1, 0.35),
            line('长题干左栏二', 0.08, 0.2, 0.35),
            line('长题干左栏三', 0.08, 0.3, 0.35),
            line('答：', 0.55, 0.4, 0.1),
        ];
        expect(detectColumnLayout(lines).kind).not.toBe('two_column');
    });

    it('full-width title rows (w > 0.6) do not break two-column detection', () => {
        const lines: OcrLine[] = [
            line('数学作业 第一单元 万以上数的认识', 0.05, 0.02, 0.9),
            line('姓名：小明  班级：403', 0.05, 0.07, 0.9),
        ];
        for (let i = 0; i < 5; i += 1) lines.push(line(`左${i}`, 0.08, 0.15 + i * 0.12, 0.3));
        for (let i = 0; i < 5; i += 1) lines.push(line(`右${i}`, 0.55, 0.15 + i * 0.12, 0.3));
        expect(detectColumnLayout(lines).kind).toBe('two_column');
    });
});
