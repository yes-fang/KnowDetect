import { describe, expect, it } from "vitest";
import { ORDER_PER_PAGE, itemOrder } from "@/lib/homework-group";

/**
 * 回归：多页并发批改时，序号必须按「页」严格递增，不能再出现第 2 页的题插进第 1 页。
 * 旧实现用 batch.totalCount 当起始序号，两页并发读到同一个总数 → order 撞车。
 */
describe("itemOrder", () => {
    it("页内递增、跨页不重叠", () => {
        expect(itemOrder(0, 0)).toBe(0);
        expect(itemOrder(0, 5)).toBe(5);
        expect(itemOrder(1, 0)).toBe(ORDER_PER_PAGE);
        expect(itemOrder(2, 3)).toBe(2 * ORDER_PER_PAGE + 3);
    });

    it("任意两页的序号区间不相交（并发写入也不会撞号）", () => {
        const pages = [0, 1, 2, 3, 4, 5];
        const orders = pages.flatMap((page) => [0, 1, 2, 10, 50].map((offset) => itemOrder(page, offset)));
        expect(new Set(orders).size).toBe(orders.length);
    });

    it("列表按 order 升序排列＝按页排列", () => {
        const raw = [
            itemOrder(2, 0), itemOrder(0, 1), itemOrder(1, 3), itemOrder(0, 0), itemOrder(2, 1),
        ];
        const sorted = [...raw].sort((a, b) => a - b);
        expect(sorted).toEqual([itemOrder(0, 0), itemOrder(0, 1), itemOrder(1, 3), itemOrder(2, 0), itemOrder(2, 1)]);
    });
});
