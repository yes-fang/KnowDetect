import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/homework/import-crop', () => ({
    cropQuestionImageForImport: vi.fn(async () => ({ url: 'data:image/jpeg;base64,xx', cropStatus: 'SUCCESS' })),
    loadPageImage: vi.fn(async () => null),
}));

import { buildImportCropContext } from '@/lib/homework/import-preview';
import { cropQuestionImageForImport } from '@/lib/homework/import-crop';
import type { ImportCropCandidate } from '@/lib/homework/import-preview';

const mockedCrop = vi.mocked(cropQuestionImageForImport);

const candidates = (over: Partial<ImportCropCandidate> = {}): ImportCropCandidate[] => ([
    {
        id: 'item-L1',
        order: 0,
        regionJson: JSON.stringify({ page: 0, top: 100, bottom: 300, column: 'left', left: 30, right: 470 }),
        ...over,
    },
    {
        id: 'item-R1',
        order: 1,
        regionJson: JSON.stringify({ page: 0, top: 100, bottom: 300, column: 'right', left: 520, right: 980 }),
    },
]);

describe('buildImportCropContext — dual column horizontal passthrough (Critical 2)', () => {
    beforeEach(() => {
        mockedCrop.mockClear();
    });

    it('preserves column/left/right when cropping a dual-column item', async () => {
        const ctx = buildImportCropContext(candidates(), ['data:image/jpeg;base64,deadbeef']);
        await ctx.cropFor({ id: 'item-L1', order: 0, regionJson: candidates()[0].regionJson });
        expect(mockedCrop).toHaveBeenCalledTimes(1);
        const arg = mockedCrop.mock.calls[0][0] as { regionJson: string; labelBand: unknown };
        const region = JSON.parse(arg.regionJson) as { column?: string; left?: number; right?: number; top?: number };
        expect(region.column).toBe('left');
        expect(region.left).toBe(30);
        expect(region.right).toBe(470);
    });

    it('does NOT merge a right-column item into the left block', async () => {
        const ctx = buildImportCropContext(candidates(), ['data:image/jpeg;base64,deadbeef']);
        await ctx.cropFor({ id: 'item-R1', order: 1, regionJson: candidates()[1].regionJson });
        const arg = mockedCrop.mock.calls[0][0] as { regionJson: string };
        const region = JSON.parse(arg.regionJson) as { column?: string; left?: number; right?: number; top?: number };
        expect(region.column).toBe('right');
        expect(region.left).toBe(520);
        expect(region.right).toBe(980);
        // 顶不能跨栏拼到左栏的 top（左栏 top=100 也成立了，这里断言 top 还是它自己的 100）
        expect(region.top).toBe(100);
    });
});