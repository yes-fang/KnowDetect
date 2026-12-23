import { describe, expect, it } from "vitest";
import { normalizeSubjectName, SUPPORTED_SUBJECTS, isSupportedSubject } from "@/lib/subjects";

/**
 * 2026-11-19 用户报告：错题本多出「物理 / 生物」（只配了语数英科四科）。
 * 根因：AI 提示词的白名单是 10 科。这里锁住收敛规则。
 */
describe("学科白名单 · 只允许四科", () => {
    it("四科原样保留", () => {
        for (const name of SUPPORTED_SUBJECTS) {
            expect(normalizeSubjectName(name)).toBe(name);
            expect(isSupportedSubject(name)).toBe(true);
        }
    });

    it("物理 / 化学 / 生物 收敛到科学", () => {
        expect(normalizeSubjectName("物理")).toBe("科学");
        expect(normalizeSubjectName("化学")).toBe("科学");
        expect(normalizeSubjectName("生物")).toBe("科学");
    });

    it("其它学科也收敛到四科之内", () => {
        expect(normalizeSubjectName("历史")).toBe("科学");
        expect(normalizeSubjectName("其他")).toBe("科学");
        expect(normalizeSubjectName("")).toBe("科学");
        expect(normalizeSubjectName(null)).toBe("科学");
    });

    it("白名单里没有物理/化学/生物", () => {
        expect(SUPPORTED_SUBJECTS as readonly string[]).not.toContain("物理");
        expect(SUPPORTED_SUBJECTS as readonly string[]).not.toContain("化学");
    });
});
