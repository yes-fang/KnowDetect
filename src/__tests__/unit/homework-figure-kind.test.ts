import { describe, it, expect } from 'vitest';
import { parsePageFigureBoxes, type PageFigureQuestion } from '@/lib/ai/figure-detect-page';

const questions: PageFigureQuestion[] = [{ key: 'q1', label: '7', text: '画一张全家福，并写一写（3~4人）' }];

describe('parsePageFigureBoxes — 视觉区域分类（空画图框≠配图）', () => {
    it('kind=drawing_area → hasFigure=false（空画图框是作答区，不是配图）', () => {
        const raw = JSON.stringify({
            items: [{ key: 'q1', has_figure: true, kind: 'drawing_area', box: { x: 0.5, y: 0.3, w: 0.4, h: 0.3 } }],
        });
        const [r] = parsePageFigureBoxes(raw, questions);
        expect(r.hasFigure).toBe(false);
        expect(r.box).toBeNull();
        // 视觉区域仍被记录，供 UI/后续使用
        expect(r.visualRegions?.some((v) => v.kind === 'drawing_area')).toBe(true);
    });

    it('kind=illustration → hasFigure=true（真配图）', () => {
        const raw = JSON.stringify({
            items: [{ key: 'q1', has_figure: true, kind: 'illustration', box: { x: 0.1, y: 0.2, w: 0.5, h: 0.3 } }],
        });
        const [r] = parsePageFigureBoxes(raw, questions);
        expect(r.hasFigure).toBe(true);
        expect(r.box).not.toBeNull();
        expect(r.visualRegions?.[0]?.kind).toBe('illustration');
    });

    it('无 kind 字段（旧格式）→ 保持原行为 hasFigure=true', () => {
        const raw = JSON.stringify({
            items: [{ key: 'q1', has_figure: true, box: { x: 0.1, y: 0.2, w: 0.5, h: 0.3 } }],
        });
        const [r] = parsePageFigureBoxes(raw, questions);
        expect(r.hasFigure).toBe(true);
        expect(r.box).not.toBeNull();
    });

    it('visual_regions 数组 → 解析出 kind + box；drawing_area 不算配图', () => {
        const raw = JSON.stringify({
            items: [{
                key: 'q1',
                has_figure: false,
                visual_regions: [
                    { kind: 'drawing_area', box: { x: 0.5, y: 0.3, w: 0.4, h: 0.3 } },
                    { kind: 'student_drawing', box: { x: 0.52, y: 0.32, w: 0.36, h: 0.26 } },
                ],
            }],
        });
        const [r] = parsePageFigureBoxes(raw, questions);
        expect(r.hasFigure).toBe(false);
        expect(r.visualRegions?.map((v) => v.kind)).toEqual(['drawing_area', 'student_drawing']);
        expect(r.visualRegions?.[0]?.box?.x).toBeCloseTo(0.5, 5);
    });
});