import { describe, expect, it } from "vitest";
import { aggregateWeakUnits, resolveUnitCode, type UnitTagInput, type WeakTagInput } from "@/lib/bank/weak-units";

const tags: UnitTagInput[] = [
    { id: "u3", name: "第三单元 多位数乘两位数", code: "KP-P-MATH-PEP-4A-U3", parentId: null },
    { id: "u3n2", name: "笔算乘法（多位数乘两位数）", code: "KP-P-MATH-PEP-4A-U3-N2", parentId: "u3" },
    { id: "u1", name: "第一单元 万以上数的认识", code: "KP-P-MATH-PEP-4A-U1", parentId: null },
    { id: "u1n2", name: "亿以内数的读法和写法", code: "KP-P-MATH-PEP-4A-U1-N2", parentId: "u1" },
    { id: "free", name: "有理数的乘法", code: null, parentId: null },
    { id: "free2", name: "求近似数", code: null, parentId: null },
    { id: "free2kp", name: "求近似数", code: "KP-P-MATH-PEP-4A-U1-N4", parentId: "u1" },
];

function weak(patch: Partial<WeakTagInput> & Pick<WeakTagInput, "id" | "name">): WeakTagInput {
    return { subject: "math", code: null, parentId: null, errorCount: 1, ...patch };
}

describe("resolveUnitCode", () => {
    it("知识点节点归到父单元", () => {
        expect(resolveUnitCode(weak({ id: "u3n2", name: "笔算乘法（多位数乘两位数）", code: "KP-P-MATH-PEP-4A-U3-N2", parentId: "u3" }), tags)).toBe(
            "KP-P-MATH-PEP-4A-U3",
        );
    });

    it("单元标签直接返回自身", () => {
        expect(resolveUnitCode(weak({ id: "u1", name: "第一单元 万以上数的认识", code: "KP-P-MATH-PEP-4A-U1" }), tags)).toBe(
            "KP-P-MATH-PEP-4A-U1",
        );
    });

    it("无 code 的自由标签按同名有 code 的标签映射", () => {
        expect(resolveUnitCode(weak({ id: "free2", name: "求近似数" }), tags)).toBe("KP-P-MATH-PEP-4A-U1");
    });

    it("无 code 且无同名映射返回 null", () => {
        expect(resolveUnitCode(weak({ id: "free", name: "有理数的乘法" }), tags)).toBeNull();
    });
});

describe("aggregateWeakUnits", () => {
    it("按单元聚合错题权重并保留薄弱点名称", () => {
        const result = aggregateWeakUnits(
            [
                weak({ id: "u3n2", name: "笔算乘法（多位数乘两位数）", code: "KP-P-MATH-PEP-4A-U3-N2", parentId: "u3", errorCount: 11 }),
                weak({ id: "u1n2", name: "亿以内数的读法和写法", code: "KP-P-MATH-PEP-4A-U1-N2", parentId: "u1", errorCount: 8 }),
                weak({ id: "free2", name: "求近似数", errorCount: 5 }),
            ],
            tags,
        );
        expect(result.map((unit) => unit.code)).toEqual(["KP-P-MATH-PEP-4A-U1", "KP-P-MATH-PEP-4A-U3"]);
        expect(result[1]).toMatchObject({ name: "第三单元 多位数乘两位数", errorCount: 11 });
        // 同一单元的多个薄弱点合并权重、名称去重
        const u1 = result.find((unit) => unit.code === "KP-P-MATH-PEP-4A-U1");
        expect(u1?.errorCount).toBe(13);
        expect(u1?.weakNames).toEqual(["亿以内数的读法和写法", "求近似数"]);
    });
});
