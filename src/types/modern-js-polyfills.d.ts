/**
 * pdfjs 6 依赖、但 TS lib 还没收录的新 API 类型声明。
 * 运行期由 `@/lib/polyfills/modern-js` 补齐（见该文件注释）。
 */
interface Uint8Array {
    toHex(): string;
    toBase64(options?: { alphabet?: "base64" | "base64url"; omitPadding?: boolean }): string;
}

interface Uint8ArrayConstructor {
    fromBase64(input: string): Uint8Array;
}

interface Map<K, V> {
    getOrInsert(key: K, value: V): V;
    getOrInsertComputed(key: K, callback: (key: K) => V): V;
}

interface WeakMap<K extends object, V> {
    getOrInsert(key: K, value: V): V;
    getOrInsertComputed(key: K, callback: (key: K) => V): V;
}
