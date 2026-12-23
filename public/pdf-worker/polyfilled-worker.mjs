/**
 * pdfjs 的 Web Worker 入口（带 Uint8Array 新方法兜底）。
 *
 * 为什么需要这一层：pdfjs 6.x 在 worker 线程里直接调用
 * `Uint8Array.prototype.toHex()` / `toBase64()` / `Uint8Array.fromBase64()`。
 * 这些是较新的 JS 提案，Chrome 130+ / Safari 18+ 才有；用户还在 Chrome 128 时，
 * worker 里一跑就抛 `a.toHex is not a function`，界面表现为「预览失败」。
 *
 * 主线程的 polyfill（src/lib/polyfills/uint8array-base64.ts）管不到 worker 的全局，
 * 所以 worker 也必须有自己的入口先把方法补齐，再加载真正的 pdfjs worker。
 *
 * 升级 pdfjs 时记得把 node_modules/pdfjs-dist/build/pdf.worker.min.mjs 拷过来覆盖。
 */
(() => {
    const proto = Uint8Array.prototype;
    const CHUNK = 0x8000;
    const define = (target, name, value) => {
        Object.defineProperty(target, name, { value, writable: true, configurable: true, enumerable: false });
    };

    if (typeof proto.toHex !== "function") {
        define(proto, "toHex", function toHex() {
            let out = "";
            for (let i = 0; i < this.length; i += 1) out += this[i].toString(16).padStart(2, "0");
            return out;
        });
    }

    if (typeof proto.toBase64 !== "function") {
        define(proto, "toBase64", function toBase64(options) {
            let binary = "";
            for (let i = 0; i < this.length; i += CHUNK) {
                binary += String.fromCharCode(...this.subarray(i, i + CHUNK));
            }
            let encoded = btoa(binary);
            if (options && options.alphabet === "base64url") {
                encoded = encoded.replace(/\+/g, "-").replace(/\//g, "_");
            }
            if (options && options.omitPadding) encoded = encoded.replace(/=+$/, "");
            return encoded;
        });
    }

    if (typeof Uint8Array.fromBase64 !== "function") {
        define(Uint8Array, "fromBase64", function fromBase64(input) {
            const normalized = String(input).replace(/-/g, "+").replace(/_/g, "/").replace(/\s+/g, "");
            const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
            const binary = atob(padded);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
            return bytes;
        });
    }
    // Map / WeakMap 的 getOrInsert*（pdfjs 6 的 Dict 合并直接调用）
    for (const ctor of [Map, WeakMap]) {
        const proto = ctor.prototype;
        if (typeof proto.getOrInsert !== "function") {
            define(proto, "getOrInsert", function getOrInsert(key, value) {
                if (this.has(key)) return this.get(key);
                this.set(key, value);
                return value;
            });
        }
        if (typeof proto.getOrInsertComputed !== "function") {
            define(proto, "getOrInsertComputed", function getOrInsertComputed(key, callback) {
                if (this.has(key)) return this.get(key);
                const computed = callback(key);
                this.set(key, computed);
                return computed;
            });
        }
    }

    // Math.sumPrecise（TrueType 字体 getSize 里无保护调用）
    if (typeof Math.sumPrecise !== "function") {
        define(Math, "sumPrecise", function sumPrecise(values) {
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

    // Promise.try
    if (typeof Promise.try !== "function") {
        define(Promise, "try", function promiseTry(fn, ...args) {
            return new Promise((resolve) => resolve(fn(...args)));
        });
    }
})();

import("./pdf.worker.min.mjs");
