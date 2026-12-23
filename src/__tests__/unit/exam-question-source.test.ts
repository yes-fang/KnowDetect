/**
 * 试卷题目来源判定（用户报障 2026-11-17：题库题被标成「原题已删除」）
 */
import { describe, expect, it } from "vitest";
import {
    BANK_SHORT_ID_LENGTH,
    bankShortId,
    buildBankTailIndex,
    resolveExamQuestionSource,
} from "@/lib/exam/exam-question-source";

describe("resolveExamQuestionSource", () => {
    it("有 errorItemId → 错题来源", () => {
        expect(resolveExamQuestionSource({ errorItemId: "ei1" })).toBe("error");
    });

    it("无 errorItemId 但有 bankQuestionId → 题库来源（不再误报已删除）", () => {
        expect(resolveExamQuestionSource({ errorItemId: null, bankQuestionId: "cd2hm1n9dyw00z4ta1hq2pquy" })).toBe("bank");
    });

    it("两者都没有 → 才是原题已删除", () => {
        expect(resolveExamQuestionSource({})).toBe("deleted");
        expect(resolveExamQuestionSource({ errorItemId: null, bankQuestionId: null })).toBe("deleted");
    });

    it("两者都有时优先错题来源（错题详情能看到练习历史）", () => {
        expect(resolveExamQuestionSource({ errorItemId: "ei1", bankQuestionId: "b1" })).toBe("error");
    });
});

describe("题库短号", () => {
    it("短号取 id 后 8 位，与 exam-bank.ts 建卷时写入的口径一致", () => {
        expect(BANK_SHORT_ID_LENGTH).toBe(8);
        expect(bankShortId("cd2hm1n9dyw00z4ta1hq2pquy")).toBe("1hq2pquy");
    });

    it("尾号索引能把短号还原成题库 id", () => {
        const index = buildBankTailIndex(["cd2hm1n9dyw00z4ta1hq2pquy", "cd2hm1n9dyw00z4taaaaaaaaa"]);
        expect(index.get("1hq2pquy")).toBe("cd2hm1n9dyw00z4ta1hq2pquy");
        expect(index.get("1hq2pquz")).toBeUndefined();
    });

    it("尾号碰撞时先到先得，不覆盖", () => {
        const index = buildBankTailIndex(["aaaaaaa111111111111", "bbbbbbb111111111111"]);
        expect(index.get("11111111")).toBe("aaaaaaa111111111111");
    });
});