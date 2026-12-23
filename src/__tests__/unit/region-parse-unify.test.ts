/**
 * parseRegion 收口验证：homework-crop 与 homework/paper-overlay 返回同一严格解析结果。
 * 2026-12-22 合并前 homework-crop 是裸 JSON.parse，遇到字符串数字/非对象会原样返回。
 */
import { describe, it, expect } from "vitest";
import { parseRegion as cropParseRegion } from "@/lib/homework-crop";
import { parseRegion as overlayParseRegion } from "@/lib/homework/paper-overlay";

const inputs: Array<string | null | undefined> = [
    '{"page":1,"top":120,"bottom":260,"column":"left","left":30,"right":470}',
    '{"top":"100","bottom":"200"}',
    "not json",
    "[]",
    "null",
    "{}",
    null,
    undefined,
];

describe("parseRegion 统一到严格解析版", () => {
    it("两处入口结果完全一致", () => {
        for (const input of inputs) {
            expect(cropParseRegion(input), `input=${String(input)}`).toEqual(overlayParseRegion(input));
        }
    });

    it("坏数据安全降级为空对象，不抛错", () => {
        expect(cropParseRegion("not json")).toEqual({});
        expect(cropParseRegion(null)).toEqual({});
        expect(cropParseRegion("[]")).toEqual({});
    });

    it("字符串数字按无坐标处理（不再原样透传）", () => {
        const parsed = cropParseRegion('{"top":"100","bottom":"200"}');
        expect(parsed.top).toBeUndefined();
        expect(parsed.bottom).toBeUndefined();
    });
});
