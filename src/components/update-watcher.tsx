"use client";

import { useEffect, useRef, useState } from "react";

/**
 * 新版本提示：服务端重新构建上线后，已经打开的旧页面（尤其手机 PWA / 常驻标签页）
 * 不会自动换代码。这里轮询 /api/build-id，发现 BUILD_ID 变了就弹固定条，点一下刷新。
 */
export function UpdateWatcher() {
    const initial = useRef<string | null>(null);
    const [stale, setStale] = useState(false);

    useEffect(() => {
        let cancelled = false;
        const check = async () => {
            try {
                const res = await fetch("/api/build-id", { cache: "no-store" });
                if (!res.ok) return;
                const data = (await res.json()) as { buildId?: string };
                const id = data.buildId;
                if (!id || id === "unknown") return;
                if (initial.current === null) {
                    initial.current = id;
                    return;
                }
                if (!cancelled && id !== initial.current) setStale(true);
            } catch {
                // 网络抖动忽略
            }
        };
        void check();
        const timer = window.setInterval(() => {
            if (document.visibilityState === "visible") void check();
        }, 30000);
        const onVisible = () => {
            if (document.visibilityState === "visible") void check();
        };
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            cancelled = true;
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, []);

    if (!stale) return null;
    return (
        <div className="fixed inset-x-0 bottom-0 z-[9999] flex items-center justify-center gap-3 bg-amber-600 px-4 py-2.5 text-sm text-white shadow-lg">
            <span>系统已更新，当前页面还是旧版本</span>
            <button
                type="button"
                className="rounded bg-white px-3 py-1 font-semibold text-amber-700"
                onClick={() => window.location.reload()}
            >
                点此刷新
            </button>
        </div>
    );
}
