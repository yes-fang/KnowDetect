import { describe, it, expect } from 'vitest';
import { assignItemColumns } from '@/lib/homework/column-detect';
import type { OcrLine } from '@/lib/import/label-bands';

const line = (text: string, x: number, y: number, w = 0.3, h = 0.03): OcrLine => ({ text, x, y, w, h });
const layout = { kind: 'two_column' as const, splitX: 0.5 };

describe('assignItemColumns', () => {
    it('assigns left/right by majority side and computes bounds relative to paper', () => {
        const lines: OcrLine[] = [
            line('左1', 0.08, 0.12, 0.3),
            line('左2', 0.1, 0.2, 0.25),
            line('右1', 0.56, 0.6, 0.3),
            line('右2', 0.6, 0.7, 0.28),
        ];
        const items = [{ top: 100, bottom: 350 }, { top: 500, bottom: 850 }];
        const hints = assignItemColumns(items, lines, layout);
        expect(hints[0]?.column).toBe('left');
        expect(hints[0]!.left).toBeCloseTo(80, 0);
        expect(hints[0]!.right).toBeCloseTo(380, 0);
        expect(hints[1]?.column).toBe('right');
        expect(hints[1]!.left).toBeCloseTo(560, 0);
        expect(hints[1]!.right).toBeCloseTo(880, 0);
    });

    it('returns null when no lines fall in the item band', () => {
        const lines: OcrLine[] = [line('左1', 0.08, 0.12, 0.3), line('右1', 0.56, 0.6, 0.3)];
        const items = [{ top: 400, bottom: 450 }];
        const hints = assignItemColumns(items, lines, layout);
        expect(hints[0]).toBeNull();
    });

    it('non-two-column layout → all null', () => {
        const lines: OcrLine[] = [line('左1', 0.08, 0.12, 0.3)];
        const items = [{ top: 100, bottom: 350 }];
        expect(assignItemColumns(items, lines, { kind: 'single', splitX: null })[0]).toBeNull();
        expect(assignItemColumns(items, lines, { kind: 'uncertain', splitX: null })[0]).toBeNull();
    });

    it('applies paper offsets when mapping item band', () => {
        // paperTop=0.1, span=0.8 → top=100,bottom=350 → y 0.18..0.38
        const lines: OcrLine[] = [line('左1', 0.1, 0.2, 0.3), line('左2', 0.1, 0.3, 0.3)];
        const items = [{ top: 100, bottom: 350 }];
        const hints = assignItemColumns(items, lines, layout, 0.1, 0.8, 0, 1);
        expect(hints[0]?.column).toBe('left');
    });
});
