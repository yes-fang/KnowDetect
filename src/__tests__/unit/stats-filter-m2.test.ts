/**
 * M2 修复：练习正确率统计口径 —— homework 首错不算进练习成绩，但热力图/薄弱点仍算。
 */
import { describe, expect, it } from "vitest";
import { EXCLUDE_DUPLICATE_IMPORT, EXCLUDE_NON_PRACTICE_FOR_RATE } from "@/lib/stats/stats-filter";

describe("stats-filter 口径", () => {
    it("EXCLUDE_DUPLICATE_IMPORT 只排除 duplicate_import", () => {
        expect(EXCLUDE_DUPLICATE_IMPORT).toEqual({ source: { not: "duplicate_import" } });
    });

    it("EXCLUDE_NON_PRACTICE_FOR_RATE 同时排除 duplicate_import 与 homework", () => {
        expect(EXCLUDE_NON_PRACTICE_FOR_RATE).toEqual({ source: { notIn: ["duplicate_import", "homework"] } });
    });

    it("练习正确率口径不应漏掉 homework（防回归）", () => {
        const excluded = (EXCLUDE_NON_PRACTICE_FOR_RATE.source as { notIn: string[] }).notIn;
        expect(excluded).toContain("homework");
        expect(excluded).toContain("duplicate_import");
    });
});