/**
 * pdfjs 需要的现代 JS API 兜底：Chrome < 130/137 没有这些方法，
 * 缺一个就「预览失败」（a.toHex / getOrInsertComputed is not a function）。
 */
import { describe, it, expect } from "vitest";
import { installModernJsPolyfills } from "@/lib/polyfills/modern-js";

function installOnLegacyRuntime(): void {
    const u8 = Uint8Array.prototype as unknown as Record<string, unknown>;
    delete u8.toHex;
    delete u8.toBase64;
    delete (Uint8Array as unknown as Record<string, unknown>).fromBase64;
    const map = Map.prototype as unknown as Record<string, unknown>;
    delete map.getOrInsert;
    delete map.getOrInsertComputed;
    const weak = WeakMap.prototype as unknown as Record<string, unknown>;
    delete weak.getOrInsert;
    delete weak.getOrInsertComputed;
    installModernJsPolyfills();
}

describe("installModernJsPolyfills", () => {
    it("补齐 Uint8Array.toHex / toBase64 / fromBase64", () => {
        installOnLegacyRuntime();
        expect(new Uint8Array([0, 15, 255]).toHex()).toBe("000fff");
        const bytes = new Uint8Array(Array.from(Buffer.from("你好abc")));
        expect(bytes.toBase64()).toBe(Buffer.from("你好abc").toString("base64"));
        expect(Array.from(Uint8Array.fromBase64(bytes.toBase64()))).toEqual(Array.from(bytes));
    });

    it("补齐 Map.getOrInsert / getOrInsertComputed", () => {
        installOnLegacyRuntime();
        const map = new Map<string, number>();
        expect(map.getOrInsert("a", 1)).toBe(1);
        expect(map.getOrInsert("a", 2)).toBe(1);
        expect(map.getOrInsertComputed("b", (key) => key.length)).toBe(1);
        expect(map.get("b")).toBe(1);
        let calls = 0;
        map.getOrInsertComputed("b", () => { calls += 1; return 9; });
        expect(calls).toBe(0); // 已存在时不调用回调
    });

    it("补齐 WeakMap.getOrInsert / getOrInsertComputed", () => {
        installOnLegacyRuntime();
        const key = {};
        const weak = new WeakMap<object, string>();
        expect(weak.getOrInsert(key, "v")).toBe("v");
        expect(weak.getOrInsertComputed(key, () => "other")).toBe("v");
    });

    it("幂等：重复安装不替换已有实现", () => {
        installOnLegacyRuntime();
        const first = Uint8Array.prototype.toHex;
        installModernJsPolyfills();
        expect(Uint8Array.prototype.toHex).toBe(first);
    });
});
