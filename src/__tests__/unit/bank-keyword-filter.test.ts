/**
 * 题库关键字搜索：支持用试卷上的短号（题库 id 尾 8 位）检索
 */
import { describe, expect, it } from "vitest";
import { buildBankKeywordFilter } from "@/lib/bank/keyword-filter";

describe("buildBankKeywordFilter", () => {
    it("空关键字不过滤", () => {
        expect(buildBankKeywordFilter("")).toEqual({});
        expect(buildBankKeywordFilter(null)).toEqual({});
        expect(buildBankKeywordFilter("   ")).toEqual({});
    });

    it("中文题干只按题干匹配，不追加 id 条件", () => {
        expect(buildBankKeywordFilter("计算器")).toEqual({
            OR: [{ questionText: { contains: "计算器" } }],
        });
    });

    it("8 位短号同时匹配题干与 id 尾号", () => {
        expect(buildBankKeywordFilter("1hq2pquy")).toEqual({
            OR: [{ questionText: { contains: "1hq2pquy" } }, { id: { endsWith: "1hq2pquy" } }],
        });
    });

    it("完整 id 也能命中（endsWith 对完整 id 同样成立）", () => {
        const filter = buildBankKeywordFilter("cd2hm1n9dyw00z4ta1hq2pquy") as { OR: unknown[] };
        expect(filter.OR).toHaveLength(2);
    });

    it("过短的纯字母数字（<4 位）不追加 id 条件，避免误命中大量题", () => {
        expect(buildBankKeywordFilter("A1")).toEqual({
            OR: [{ questionText: { contains: "A1" } }],
        });
    });

    it("首尾空格被裁掉", () => {
        expect(buildBankKeywordFilter("  1hq2pquy  ")).toEqual({
            OR: [{ questionText: { contains: "1hq2pquy" } }, { id: { endsWith: "1hq2pquy" } }],
        });
    });
});