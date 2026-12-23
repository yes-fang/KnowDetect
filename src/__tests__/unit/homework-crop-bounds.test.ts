import { describe, it, expect } from 'vitest';
import { expandPaperBoxToOcr, regionToPixelBounds, type PageImage } from '@/lib/homework-crop';
import type { OcrLine } from '@/lib/import/label-bands';

const PAGE: PageImage = {
    buf: Buffer.from(''),
    width: 1200,
    height: 1600,
    paper: { top: 0, left: 0, right: 1199, bottom: 1398, width: 1200, height: 1600 },
};

/** 造一条 OCR 行；x/y/w/h 为 0~1 整图比例 */
const line = (x: number, y: number, w: number, h: number, text = 'x'): OcrLine => ({ text, x, y, w, h });

describe('expandPaperBoxToOcr（纸面框 OCR 兜底，v2 多模型共识）', () => {
    it('OCR 文字行都在纸面框内 → 原样返回（保护 17:05 正常照片）', () => {
        // 纸面 bottom=1398；OCR 行顶 0.85*1600=1360、行底 0.86*1600=1376（行高 0.01）都在框内 → 不变
        const lines: OcrLine[] = [
            line(0.05, 0.06, 0.9, 0.01, '第一行'),
            line(0.05, 0.85, 0.9, 0.01, '最后一行'),
        ];
        const result = expandPaperBoxToOcr(PAGE, lines);
        expect(result.paper).toEqual(PAGE.paper);
    });

    it('OCR 文字行超出纸面框底部 → 扩框覆盖所有文字行', () => {
        // 纸面 bottom=970（sdnTB3 光照渐变误判），OCR 文字到 0.87*1600=1392 → 触发扩框
        const page: PageImage = {
            ...PAGE,
            paper: { top: 39, bottom: 970, left: 190, right: 1199, width: 1200, height: 1600 },
        };
        const lines: OcrLine[] = [
            line(0.05, 0.87, 0.9, 0.02, '末尾'),
            line(0.05, 0.06, 0.9, 0.03, '开头'),
        ];
        const result = expandPaperBoxToOcr(page, lines);
        expect(result.paper!.bottom).toBeGreaterThan(1390); // 扩到盖住 0.87*1600
        expect(result.paper!.top).toBeLessThanOrEqual(80);  // 顶部也覆盖 0.06*1600
    });

    it('OCR 文字行超出纸面框左侧 → 扩框到左侧', () => {
        // 纸面 left=190，OCR 文字从 x=0.04*1200=48 开始 → 触发扩框
        const page: PageImage = {
            ...PAGE,
            paper: { top: 39, bottom: 970, left: 190, right: 1199, width: 1200, height: 1600 },
        };
        const lines: OcrLine[] = [
            line(0.04, 0.2, 0.8, 0.03, '左边文字'),
        ];
        const result = expandPaperBoxToOcr(page, lines);
        expect(result.paper!.left).toBeLessThanOrEqual(60);
    });

    it('OCR 不可用 / 无行 → 原样返回', () => {
        expect(expandPaperBoxToOcr(PAGE, null).paper).toEqual(PAGE.paper);
        expect(expandPaperBoxToOcr(PAGE, []).paper).toEqual(PAGE.paper);
        const noPaper: PageImage = { ...PAGE, paper: null };
        expect(expandPaperBoxToOcr(noPaper, [line(0.1, 0.1, 0.5, 0.02)]).paper).toBeNull();
    });
});

describe('regionToPixelBounds（裁后可见性校验的换算，v2 P0-3）', () => {
    it('region 0-1000 相对纸面 → 像素区间（含 2.5% 上留白 / 12% 下留白）', () => {
        // paperH = 1398，top=320 → y = 0 + round(320/1000*1398) = 447；上留白 2.5% → 447-35=412
        // bottom=405 → y = round(405/1000*1398)=566；下留白 12% → 566+168=734
        const { y1, y2 } = regionToPixelBounds(PAGE, { page: 0, top: 320, bottom: 405 });
        expect(y1).toBe(412);
        expect(y2).toBe(734);
    });

    it('line.y(0~1)×page.height 落在区间内 → 可见', () => {
        const { y1, y2 } = regionToPixelBounds(PAGE, { page: 0, top: 320, bottom: 405 });
        const lineY = 0.3; // 480px
        const ypx = lineY * PAGE.height;
        expect(ypx).toBeGreaterThanOrEqual(y1);
        expect(ypx).toBeLessThanOrEqual(y2);
    });

    it('无 region（空对象）→ 整页区间', () => {
        const { y1, y2 } = regionToPixelBounds(PAGE, {});
        expect(y1).toBe(0);
        expect(y2).toBe(1398);
    });
});
