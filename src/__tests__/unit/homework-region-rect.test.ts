import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import { parseRegion, regionToRect } from '@/lib/homework/paper-overlay';
import { cropRegionToJpeg, type PageImage } from '@/lib/homework-crop';

describe('parseRegion — 2D fields', () => {
    it('keeps column / left / right', () => {
        const region = parseRegion(JSON.stringify({ page: 0, top: 100, bottom: 500, column: 'left', left: 30, right: 470 }));
        expect(region.column).toBe('left');
        expect(region.left).toBe(30);
        expect(region.right).toBe(470);
    });
});

describe('regionToRect', () => {
    it('no left/right → full paper width', () => {
        const rect = regionToRect({ page: 0, top: 100, bottom: 500 }, 0.05, 0.95);
        expect(rect).not.toBeNull();
        expect(rect!.left).toBe(0);
        expect(rect!.right).toBe(1);
        expect(rect!.top).toBeCloseTo(0.05 + 0.1 * 0.9, 4);
        expect(rect!.bottom).toBeCloseTo(0.05 + 0.5 * 0.9, 4);
    });

    it('left=30,right=470 → 0.03..0.47 (paper 0..1)', () => {
        const rect = regionToRect({ page: 0, top: 100, bottom: 500, left: 30, right: 470 }, 0, 1, 0, 1);
        expect(rect!.left).toBeCloseTo(0.03, 4);
        expect(rect!.right).toBeCloseTo(0.47, 4);
    });

    it('paper offset applied horizontally', () => {
        const rect = regionToRect({ page: 0, top: 100, bottom: 500, left: 0, right: 500 }, 0, 1, 0.1, 0.9);
        expect(rect!.left).toBeCloseTo(0.1, 4);
        expect(rect!.right).toBeCloseTo(0.5, 4);
    });

    it('null when top/bottom missing or inverted', () => {
        expect(regionToRect({ page: 0 }, 0, 1)).toBeNull();
        expect(regionToRect({ page: 0, top: 500, bottom: 100 }, 0, 1)).toBeNull();
    });
});

describe('cropRegionToJpeg — horizontal', () => {
    it('crops to the right half when left/right present', async () => {
        const buf = await sharp({
            create: { width: 200, height: 200, channels: 3, background: { r: 255, g: 255, b: 255 } },
        })
            .png()
            .toBuffer();
        const page: PageImage = {
            buf,
            width: 200,
            height: 200,
            paper: { top: 0, bottom: 199, left: 0, right: 199, width: 200, height: 200 },
        };
        const out = await cropRegionToJpeg(page, { page: 0, top: 0, bottom: 1000, left: 500, right: 1000 });
        expect(out).not.toBeNull();
        const meta = await sharp(out as Buffer).metadata();
        expect(meta.width).toBeGreaterThan(90);
        expect(meta.width).toBeLessThan(110);
    });

    it('full width when left/right absent (backward compat)', async () => {
        const buf = await sharp({
            create: { width: 200, height: 200, channels: 3, background: { r: 255, g: 255, b: 255 } },
        })
            .png()
            .toBuffer();
        const page: PageImage = {
            buf,
            width: 200,
            height: 200,
            paper: { top: 0, bottom: 199, left: 0, right: 199, width: 200, height: 200 },
        };
        const out = await cropRegionToJpeg(page, { page: 0, top: 0, bottom: 1000 });
        const meta = await sharp(out as Buffer).metadata();
        expect(meta.width).toBe(199);
    });
});
