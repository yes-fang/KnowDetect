import { describe, it, expect } from 'vitest';
import {
    resolveImportOverride,
    regionJsonToDraftRegions,
    draftRegionToRegionJson,
} from '@/lib/homework/import-overrides';

const item = { id: 'item-1', regionJson: JSON.stringify({ page: 0, top: 100, bottom: 300 }) };

describe('resolveImportOverride', () => {
    it('no override → passthrough, no locks', () => {
        const r = resolveImportOverride(item);
        expect(r.cropRegionJson).toBe(item.regionJson);
        expect(r.forceFallback).toBe(false);
        expect(r.humanRegionLocked).toBe(false);
        expect(r.figureDecision).toBeNull();
        expect(r.humanFigureLocked).toBe(false);
    });

    it('overrideRegionJson → used for crop + humanRegionLocked', () => {
        const overrideRegionJson = JSON.stringify({ page: 0, top: 120, bottom: 400 });
        const r = resolveImportOverride(item, { itemId: 'item-1', overrideRegionJson });
        expect(r.cropRegionJson).toBe(overrideRegionJson);
        expect(r.humanRegionLocked).toBe(true);
        expect(r.forceFallback).toBe(false);
    });

    it('invalid overrideRegionJson is ignored', () => {
        const r = resolveImportOverride(item, { itemId: 'item-1', overrideRegionJson: 'not-json' });
        expect(r.cropRegionJson).toBe(item.regionJson);
        expect(r.humanRegionLocked).toBe(false);
    });

    it('forceFallback → forceFallback + humanRegionLocked', () => {
        const r = resolveImportOverride(item, { itemId: 'item-1', forceFallback: true });
        expect(r.forceFallback).toBe(true);
        expect(r.humanRegionLocked).toBe(true);
    });

    it('hasFigure=false → figureDecision none + humanFigureLocked', () => {
        const r = resolveImportOverride(item, { itemId: 'item-1', hasFigure: false });
        expect(r.figureDecision).toBe('none');
        expect(r.humanFigureLocked).toBe(true);
        expect(r.humanRegionLocked).toBe(false);
    });

    it('figureBoxes → figureDecision boxes + humanFigureLocked', () => {
        const boxes = [{ x: 0.1, y: 0.2, w: 0.3, h: 0.2 }];
        const r = resolveImportOverride(item, { itemId: 'item-1', figureBoxes: boxes });
        expect(r.figureDecision).toBe('boxes');
        expect(r.figureBoxes).toEqual(boxes);
        expect(r.humanFigureLocked).toBe(true);
    });
});

describe('regionJson ↔ draft region (editor coords)', () => {
    const box = { paperTop: 0, paperBottom: 1, paperLeft: 0, paperRight: 1 };

    it('regionJsonToDraftRegions converts paper per-mille to image 0-1', () => {
        const regionJson = JSON.stringify({ page: 0, top: 100, bottom: 500, left: 0, right: 500 });
        const regions = regionJsonToDraftRegions(regionJson, box);
        expect(regions).toHaveLength(1);
        expect(regions[0].x).toBeCloseTo(0, 5);
        expect(regions[0].y).toBeCloseTo(0.1, 5);
        expect(regions[0].width).toBeCloseTo(0.5, 5);
        expect(regions[0].height).toBeCloseTo(0.4, 5);
    });

    it('draftRegionToRegionJson converts image 0-1 back to paper per-mille', () => {
        const json = draftRegionToRegionJson(0, { x: 0.1, y: 0.2, width: 0.3, height: 0.2 }, box);
        const parsed = JSON.parse(json);
        expect(parsed).toEqual({ page: 0, top: 200, bottom: 400, left: 100, right: 400 });
    });

    it('returns empty when page box missing', () => {
        expect(regionJsonToDraftRegions(JSON.stringify({ page: 0, top: 100, bottom: 500 }), undefined)).toEqual([]);
    });
});
