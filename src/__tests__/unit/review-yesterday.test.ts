import { describe, expect, it } from "vitest";
import { isYesterdayCst, isWithinRecentDaysCst } from "@/lib/review/knowledge-points";

/**
 * 用户要求：昨天复习过的知识点今天不再安排（连续两天做同一批没什么用）。
 * 判定按 CST（UTC+8）自然日。
 */
describe("isYesterdayCst", () => {
    // 2026-11-15 20:00 CST = 2026-11-15T12:00Z
    const nowMs = Date.UTC(2026, 10, 15, 12, 0, 0);

    const cst = (y: number, m: number, d: number, h = 0, min = 0) =>
        Date.UTC(y, m - 1, d, h - 8, min, 0); // CST → UTC

    it("昨天 09:00（CST）算昨天", () => {
        expect(isYesterdayCst(cst(2026, 11, 14, 9), nowMs)).toBe(true);
    });

    it("昨天 23:59（CST）算昨天", () => {
        expect(isYesterdayCst(cst(2026, 11, 14, 23, 59), nowMs)).toBe(true);
    });

    it("今天 00:01（CST）不算昨天", () => {
        expect(isYesterdayCst(cst(2026, 11, 15, 0, 1), nowMs)).toBe(false);
    });

    it("前天 23:59（CST）不算昨天", () => {
        expect(isYesterdayCst(cst(2026, 11, 13, 23, 59), nowMs)).toBe(false);
    });

    it("跨 UTC 日期但仍是 CST 昨天（CST 昨天 01:00 = UTC 前天 17:00）", () => {
        expect(isYesterdayCst(cst(2026, 11, 14, 1), nowMs)).toBe(true);
    });
});

/**
 * 用户 2026-11-16 追加：冷却期从「昨天」扩到 5 天。
 * 孩子前几天刚做过的知识点先不急着再排，优先没做过的。
 */
describe("isWithinRecentDaysCst（近 N 天冷却）", () => {
    // 2026-11-16 20:00 CST
    const nowMs = Date.UTC(2026, 10, 16, 12, 0, 0);
    const cst = (y: number, m: number, d: number, h = 0, min = 0) =>
        Date.UTC(y, m - 1, d, h - 8, min, 0);

    it("今天、昨天、前 4 天（含今天共 5 天）都在冷却期内", () => {
        expect(isWithinRecentDaysCst(cst(2026, 11, 16, 9), nowMs, 5)).toBe(true);
        expect(isWithinRecentDaysCst(cst(2026, 11, 15, 9), nowMs, 5)).toBe(true);
        expect(isWithinRecentDaysCst(cst(2026, 11, 14, 9), nowMs, 5)).toBe(true);
        expect(isWithinRecentDaysCst(cst(2026, 11, 13, 9), nowMs, 5)).toBe(true);
        expect(isWithinRecentDaysCst(cst(2026, 11, 12, 9), nowMs, 5)).toBe(true);
    });

    it("第 6 天及更早出了冷却期", () => {
        expect(isWithinRecentDaysCst(cst(2026, 11, 11, 23, 59), nowMs, 5)).toBe(false);
        expect(isWithinRecentDaysCst(cst(2026, 11, 1, 9), nowMs, 5)).toBe(false);
    });

    it("days=1 等价于只看今天", () => {
        expect(isWithinRecentDaysCst(cst(2026, 11, 16, 1), nowMs, 1)).toBe(true);
        expect(isWithinRecentDaysCst(cst(2026, 11, 15, 23, 59), nowMs, 1)).toBe(false);
    });
});