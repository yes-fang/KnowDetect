import { describe, it, expect } from "vitest";
import { emptyTrack, nextMasteryState, computeMasteryScore } from "@/lib/review/stage";

const base = new Date("2026-12-22T12:00:00Z");

describe("复习两轮状态机 + 掌握度公式", () => {
    it("原题对：A=1,T=0 → 70 分黄，进入待变式（1 天后）", () => {
        const s = nextMasteryState(emptyTrack(), "original", true, base);
        expect(s.score).toBe(70);
        expect(s.level).toBe("yellow");
        expect(s.mastered).toBe(false);
        expect(s.stage).toBe("variant");
        expect(s.stageDueAt.getTime() - base.getTime()).toBe(86400000);
    });

    it("原题错：进入待加练（立即）+ 稳定度下降", () => {
        const s = nextMasteryState(emptyTrack(), "original", false, base);
        expect(s.stage).toBe("drill");
        expect(s.score).toBeLessThan(60);
        expect(s.level).toBe("red");
        expect(s.stabilityDays).toBeCloseTo(2.8, 5);
    });

    it("变式对 → 待延迟测 7 天；延迟测对 → 掌握", () => {
        const s1 = nextMasteryState(emptyTrack(), "original", true, base);
        const s2 = nextMasteryState({ ...emptyTrack(), ...s1 }, "variant", true, base);
        expect(s2.stage).toBe("delayed");
        expect(s2.stageDueAt.getTime() - base.getTime()).toBe(7 * 86400000);
        expect(s2.score).toBe(100);
        const s3 = nextMasteryState({ ...emptyTrack(), ...s2 }, "delayed", true, base);
        expect(s3.stage).toBe("mastered");
        expect(s3.mastered).toBe(true);
    });

    it("变式错 → 回加练；加练对 → 回原题；加练错 → 前置知识", () => {
        const s1 = nextMasteryState(emptyTrack(), "original", true, base);
        const s2 = nextMasteryState({ ...emptyTrack(), ...s1 }, "variant", false, base);
        expect(s2.stage).toBe("drill");
        const s3 = nextMasteryState({ ...emptyTrack(), ...s2 }, "drill", true, base);
        expect(s3.stage).toBe("original");
        const s4 = nextMasteryState({ ...emptyTrack(), ...s2 }, "drill", false, base);
        expect(s4.stage).toBe("prereq");
    });

    it("保留度随时间衰减（7 天后 R=0.9）", () => {
        const s1 = nextMasteryState(emptyTrack(), "original", true, base);
        const later = new Date(base.getTime() + 7 * 86400000);
        const score = computeMasteryScore({ ...emptyTrack(), ...s1 }, later);
        expect(score).toBe(63);
    });
});
