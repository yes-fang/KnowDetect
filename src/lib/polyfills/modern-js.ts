/**
 * pdfjs 需要的「较新 JS API」兜底。
 *
 * pdfjs-dist 6.x 直接用了一批还没进主流浏览器的方法：
 *   - `Uint8Array.prototype.toHex` / `toBase64`、`Uint8Array.fromBase64`（Chrome 130+）
 *   - `Map.prototype.getOrInsert` / `getOrInsertComputed`（更新，Chrome 137+）
 *   - `WeakMap.prototype.getOrInsert` / `getOrInsertComputed`
 *
 * 用户还在 Chrome 128（macOS）：浏览器里一渲染 PDF 就抛
 * `a.toHex is not a function` / `this[#nb].getOrInsertComputed is not a function`，
 * 表现为「预览失败」，导入流程也会中断。
 *
 * 注意：worker 有独立全局，主线程调用本函数管不到 worker；
 * worker 侧的同一份兜底在 `public/pdf-worker/polyfilled-worker.mjs`，两处要同步改。
 */

interface ToBase64Options {
    alphabet?: "base64" | "base64url";
    omitPadding?: boolean;
}

type Uint8ArrayWithBase64 = Uint8Array & {
    toHex?: () => string;
    toBase64?: (options?: ToBase64Options) => string;
};

const CHUNK = 0x8000;

function define(target: object, name: string, value: unknown): void {
    Object.defineProperty(target, name, { value, writable: true, configurable: true, enumerable: false });
}

function installUint8ArrayParts(): void {
    const proto = Uint8Array.prototype as Uint8ArrayWithBase64;

    if (typeof proto.toHex !== "function") {
        define(proto, "toHex", function toHex(this: Uint8Array): string {
            let out = "";
            for (let i = 0; i < this.length; i += 1) out += this[i].toString(16).padStart(2, "0");
            return out;
        });
    }

    if (typeof proto.toBase64 !== "function") {
        define(proto, "toBase64", function toBase64(this: Uint8Array, options?: ToBase64Options): string {
            let binary = "";
            for (let i = 0; i < this.length; i += CHUNK) {
                binary += String.fromCharCode(...this.subarray(i, i + CHUNK));
            }
            let encoded = btoa(binary);
            if (options?.alphabet === "base64url") encoded = encoded.replace(/\+/g, "-").replace(/\//g, "_");
            if (options?.omitPadding) encoded = encoded.replace(/=+$/, "");
            return encoded;
        });
    }

    const statics = Uint8Array as unknown as { fromBase64?: (input: string) => Uint8Array };
    if (typeof statics.fromBase64 !== "function") {
        define(Uint8Array, "fromBase64", function fromBase64(input: string): Uint8Array {
            const normalized = input.replace(/-/g, "+").replace(/_/g, "/").replace(/\s+/g, "");
            const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
            const binary = atob(padded);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
            return bytes;
        });
    }
}

/** Map / WeakMap 的 getOrInsert*（ES 提案，pdfjs 6 大量使用） */
function installMapParts(): void {
    const proto = Map.prototype as Map<unknown, unknown> & {
        getOrInsert?: (key: unknown, value: unknown) => unknown;
        getOrInsertComputed?: (key: unknown, callback: (key: unknown) => unknown) => unknown;
    };

    if (typeof proto.getOrInsert !== "function") {
        define(proto, "getOrInsert", function getOrInsert(this: Map<unknown, unknown>, key: unknown, value: unknown) {
            if (this.has(key)) return this.get(key);
            this.set(key, value);
            return value;
        });
    }

    if (typeof proto.getOrInsertComputed !== "function") {
        define(
            proto,
            "getOrInsertComputed",
            function getOrInsertComputed(this: Map<unknown, unknown>, key: unknown, callback: (key: unknown) => unknown) {
                if (this.has(key)) return this.get(key);
                const computed = callback(key);
                this.set(key, computed);
                return computed;
            },
        );
    }

    const weak = WeakMap.prototype as WeakMap<object, unknown> & {
        getOrInsert?: (key: object, value: unknown) => unknown;
        getOrInsertComputed?: (key: object, callback: (key: object) => unknown) => unknown;
    };

    if (typeof weak.getOrInsert !== "function") {
        define(weak, "getOrInsert", function getOrInsert(this: WeakMap<object, unknown>, key: object, value: unknown) {
            if (this.has(key)) return this.get(key);
            this.set(key, value);
            return value;
        });
    }

    if (typeof weak.getOrInsertComputed !== "function") {
        define(
            weak,
            "getOrInsertComputed",
            function getOrInsertComputed(this: WeakMap<object, unknown>, key: object, callback: (key: object) => unknown) {
                if (this.has(key)) return this.get(key);
                const computed = callback(key);
                this.set(key, computed);
                return computed;
            },
        );
    }
}

/** Math.sumPrecise / Promise.try：pdfjs 6 里也是无保护直接调用（Chrome 128 边缘） */
function installMiscParts(): void {
    const math = Math as unknown as { sumPrecise?: (values: Iterable<number>) => number };
    if (typeof math.sumPrecise !== "function") {
        define(math, "sumPrecise", function sumPrecise(values: Iterable<number>): number {
            // Kahan 补偿求和，与规范语义（无精度损失）一致到可实现范围
            let sum = 0;
            let compensation = 0;
            for (const value of values) {
                const addend = value - compensation;
                const next = sum + addend;
                compensation = next - sum - addend;
                sum = next;
            }
            return sum;
        });
    }

    const promise = Promise as unknown as { try?: (fn: (...args: unknown[]) => unknown, ...args: unknown[]) => Promise<unknown> };
    if (typeof promise.try !== "function") {
        define(promise, "try", function promiseTry(fn: (...args: unknown[]) => unknown, ...args: unknown[]) {
            return new Promise((resolve) => resolve(fn(...args)));
        });
    }
}

/** 装齐 pdfjs 需要的兜底，幂等（已存在则跳过） */
export function installModernJsPolyfills(): void {
    if (typeof Uint8Array !== "undefined") installUint8ArrayParts();
    if (typeof Map !== "undefined") installMapParts();
    installMiscParts();
}
