import { describe, it, expect } from 'vitest';
import { mapLocalBoxToPage } from '@/lib/ai/figure-detect-page';

describe('mapLocalBoxToPage', () => {
    it('maps a local box back to page coordinates', () => {
        const mapped = mapLocalBoxToPage(
            { x: 0.1, y: 0.2, w: 0.5, h: 0.3 },
            { x: 0.0, y: 0.5, w: 0.5, h: 0.4 },
        );
        expect(mapped).not.toBeNull();
        expect(mapped!.x).toBeCloseTo(0.05, 5);
        expect(mapped!.y).toBeCloseTo(0.58, 5);
        expect(mapped!.w).toBeCloseTo(0.25, 5);
        expect(mapped!.h).toBeCloseTo(0.12, 5);
    });

    it('clamps a box that sticks out of the region', () => {
        const mapped = mapLocalBoxToPage(
            { x: 0.8, y: 0.0, w: 0.5, h: 0.2 },
            { x: 0.5, y: 0.0, w: 0.5, h: 0.5 },
        );
        expect(mapped).not.toBeNull();
        expect(mapped!.x + mapped!.w).toBeLessThanOrEqual(1.0001);
        expect(mapped!.x).toBeCloseTo(0.9, 5);
        expect(mapped!.w).toBeCloseTo(0.1, 5);
    });

    it('returns null for a degenerate box or region', () => {
        expect(mapLocalBoxToPage({ x: 0.1, y: 0.1, w: 0, h: 0.2 }, { x: 0, y: 0, w: 1, h: 1 })).toBeNull();
        expect(mapLocalBoxToPage({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, { x: 0, y: 0, w: 0, h: 1 })).toBeNull();
    });
});
