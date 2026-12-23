/**
 * 题库质量闸门（P0-M1）：computeQualityIssues / studentVisibleWhere 的规则单测
 */
import { describe, expect, it } from "vitest";
import {
    QUALITY_STATUS,
    computeQualityIssues,
    studentVisibleWhere,
    studentVisibleWhereFull,
    QUALITY_RULE_VERSION,
} from "@/lib/bank/quality";

describe("computeQualityIssues", () => {
    it("完整正常题 → PUBLISHED 无问题", () => {
        const result = computeQualityIssues({
            questionText: "3+5=？",
            questionType: "calculation",
            answerText: "8",
        });
        expect(result.status).toBe(QUALITY_STATUS.PUBLISHED);
        expect(result.issues).toEqual([]);
    });

    it("选择题缺选项 → QUARANTINED missing_options", () => {
        const result = computeQualityIssues({
            questionText: "选出正确答案",
            questionType: "single_choice",
            answerText: "B",
            optionsJson: null,
        });
        expect(result.status).toBe(QUALITY_STATUS.QUARANTINED);
        expect(result.issues).toContain("missing_options");
    });

    it("选择题选项不足 2 个 → QUARANTINED", () => {
        const result = computeQualityIssues({
            questionText: "选一个",
            questionType: "single_choice",
            answerText: "A",
            optionsJson: JSON.stringify([{ label: "A", text: "对" }]),
        });
        expect(result.status).toBe(QUALITY_STATUS.QUARANTINED);
        expect(result.issues).toContain("missing_options");
    });

    it("选择题选项齐全 → 不报 missing_options", () => {
        const result = computeQualityIssues({
            questionText: "选一个",
            questionType: "single_choice",
            answerText: "A",
            optionsJson: JSON.stringify([
                { label: "A", text: "对" },
                { label: "B", text: "错" },
            ]),
        });
        expect(result.issues).not.toContain("missing_options");
        expect(result.status).toBe(QUALITY_STATUS.PUBLISHED);
    });

    it("题干要求看图但无图资源 → QUARANTINED missing_figure", () => {
        const result = computeQualityIssues({
            questionText: "看下图回答问题",
            questionType: "calculation",
            answerText: "10",
        });
        expect(result.status).toBe(QUALITY_STATUS.QUARANTINED);
        expect(result.issues).toContain("missing_figure");
    });

    it("题干要求看图且有 figureImageUrl → 不报 missing_figure", () => {
        const result = computeQualityIssues({
            questionText: "看下图回答问题",
            questionType: "calculation",
            answerText: "10",
            figureImageUrl: "data:image/jpeg;base64,abc",
        });
        expect(result.issues).not.toContain("missing_figure");
        expect(result.status).toBe(QUALITY_STATUS.PUBLISHED);
    });

    it("figureSvg 有值 → 视为有图资源", () => {
        const result = computeQualityIssues({
            questionText: "观察图并回答",
            questionType: "calculation",
            answerText: "3",
            figureSvg: "<svg></svg>",
        });
        expect(result.issues).not.toContain("missing_figure");
    });

    it("缺答案 → QUARANTINED missing_answer", () => {
        const result = computeQualityIssues({
            questionText: "计算 12×8",
            questionType: "calculation",
            answerText: "  ",
        });
        expect(result.status).toBe(QUALITY_STATUS.QUARANTINED);
        expect(result.issues).toContain("missing_answer");
    });

    it("缺题型但有答案选项 → NEEDS_REVIEW（可作答，仅元数据疑点）", () => {
        const result = computeQualityIssues({
            questionText: "随便一道题",
            questionType: null,
            answerText: "B",
        });
        expect(result.status).toBe(QUALITY_STATUS.NEEDS_REVIEW);
        expect(result.issues).toEqual(["missing_type"]);
    });

    it("同时缺多个 → 多个 issue 且状态 QUARANTINED", () => {
        const result = computeQualityIssues({
            questionText: "看下图选答案",
            questionType: "single_choice",
            answerText: null,
            optionsJson: null,
        });
        expect(result.status).toBe(QUALITY_STATUS.QUARANTINED);
        expect(result.issues).toContain("missing_figure");
        expect(result.issues).toContain("missing_options");
        expect(result.issues).toContain("missing_answer");
    });

    it("普通非选择题缺选项不误判（questionType=calculation 无 optionsJson 不报）", () => {
        const result = computeQualityIssues({
            questionText: "计算 3+5",
            questionType: "calculation",
            answerText: "8",
            optionsJson: null,
        });
        expect(result.issues).not.toContain("missing_options");
    });
});

describe("studentVisibleWhere", () => {
    it("学生端只取 PUBLISHED", () => {
        expect(studentVisibleWhere()).toEqual({ qualityStatus: QUALITY_STATUS.PUBLISHED });
    });

    it("合并 status=approved 的完整条件", () => {
        expect(studentVisibleWhereFull()).toEqual({
            status: "approved",
            qualityStatus: QUALITY_STATUS.PUBLISHED,
        });
    });
});

describe("QUALITY_RULE_VERSION", () => {
    it("规则版本已定义", () => {
        expect(QUALITY_RULE_VERSION).toBeGreaterThanOrEqual(1);
    });
});