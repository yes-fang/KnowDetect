"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Loader2, Printer, RefreshCw, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { usePageTitle } from "@/lib/page-title";
import { frontendLogger } from "@/lib/frontend-logger";
import { apiClient } from "@/lib/api-client";

interface TalkThroughCells {
    condition: string;
    knowledge: string;
    thinking: string;
    solution: string;
    extension: string;
    reflection: string;
    topic: string;
}

interface TalkThroughPayload {
    shortId: string;
    questionText: string;
    wrongAnswerText: string | null;
    subject: string | null;
    gradeSemester: string | null;
    cells: TalkThroughCells;
}

type SheetState =
    | { status: "loading" }
    | { status: "ready"; payload: TalkThroughPayload }
    | { status: "error"; message: string };

/** 六格的固定顺序与取值键 */
const STEPS = [
    { key: "condition", no: 1 },
    { key: "knowledge", no: 2 },
    { key: "thinking", no: 3 },
    { key: "solution", no: 4 },
    { key: "extension", no: 5 },
    { key: "reflection", no: 6 },
] as const;

/** 每格最小高度（mm）：要手写的那几格给得宽一点 */
const ROW_MIN_HEIGHT = ["30mm", "32mm", "30mm", "38mm", "32mm", "28mm"];
/** 多余高度按这个比例分给六行：说解法那格最宽，说反思最窄 */
const ROW_GROW = [1.0, 1.05, 1.0, 1.35, 1.05, 0.95];

/**
 * 说题单打印页：进页面自动生成一次，六格填好后按 A4 打印。
 * 版式在下面的 <style> 里写死 A4 零边距，打印对话框不要再选「适应页面」。
 */
export default function TalkThroughPage() {
    const params = useParams<{ id: string }>();
    const router = useRouter();
    const { t } = useLanguage();
    const id = typeof params?.id === "string" ? params.id : Array.isArray(params?.id) ? params.id[0] : "";

    const [state, setState] = useState<SheetState>({ status: "loading" });
    /** demo = 印答案当示范；blank = 只印题目和横线，孩子自己填 */
    const [mode, setMode] = useState<"demo" | "blank">("demo");
    /** 递增即重新生成（「重新生成」按钮和首次加载共用同一条 effect） */
    const [nonce, setNonce] = useState(0);

    const copy = t.talkThrough;
    const loading = state.status === "loading";
    const payload = state.status === "ready" ? state.payload : null;

    usePageTitle(copy?.title || "说题单");

    useEffect(() => {
        if (!id) return;
        const controller = new AbortController();
        void (async () => {
            try {
                const result = await apiClient.post<TalkThroughPayload>(`/api/error-items/${id}/talk-through`, {});
                if (!controller.signal.aborted) setState({ status: "ready", payload: result });
            } catch (err) {
                frontendLogger.error("[TalkThrough]", "生成说题单失败", { error: err });
                if (!controller.signal.aborted) setState({ status: "error", message: copy?.error || "生成失败，请重试" });
            }
        })();
        return () => controller.abort();
    }, [id, nonce, copy?.error]);

    const goBack = () => {
        if (typeof window !== "undefined" && window.history.length > 1) {
            router.back();
        } else {
            router.push(`/error-items/${id}`);
        }
    };

    const regenerate = () => {
        setState({ status: "loading" });
        setNonce((value) => value + 1);
    };

    return (
        <main className="min-h-screen bg-muted/30">
            <style>{`
                @page { size: A4; margin: 0; }
                @media print {
                    .tt-toolbar, .tt-tip { display: none !important; }
                    main { background: #fff !important; }
                    .tt-paper { box-shadow: none !important; margin: 0 !important; }
                }
                .tt-paper {
                    width: 210mm; min-height: 297mm; padding: 9mm 11mm 6mm;
                    margin: 16px auto; background: #fff; color: #1d232e;
                    display: flex; flex-direction: column;
                    box-shadow: 0 6px 24px rgba(20, 30, 50, .14);
                    -webkit-print-color-adjust: exact; print-color-adjust: exact;
                }
                .tt-hd { display: flex; align-items: flex-end; justify-content: space-between; gap: 6mm;
                         padding-bottom: 2mm; border-bottom: 2.2px solid #1d232e; }
                .tt-hd h1 { margin: 0; font-size: 16.5pt; font-weight: 700; letter-spacing: 1.2px; }
                .tt-hd h1 small { font-size: 8pt; font-weight: 400; color: #7b8494; margin-left: 3mm; letter-spacing: 0; }
                .tt-stamp { border: 1.4px solid #a2570a; color: #a2570a; font-size: 7.6pt; font-weight: 700;
                            padding: .8mm 2.4mm; border-radius: 1mm; letter-spacing: 1px; white-space: nowrap; }
                .tt-prob { border: 1px solid #b9c1cd; border-top: none; background: #fbfcfe; padding: 2mm 3.2mm 2.2mm; }
                .tt-cap { font-size: 7.3pt; color: #7b8494; letter-spacing: .2px; }
                .tt-cap b { background: #1e3a8a; color: #fff; font-size: 7.8pt; padding: .4mm 2mm;
                            border-radius: .8mm; letter-spacing: 1px; margin-right: 2mm; }
                .tt-prob p { margin: 1.6mm 0 0; font-size: 10pt; line-height: 1.8; white-space: pre-wrap; }
                .tt-sheet { flex: 1; display: flex; flex-direction: column; border: 1.4px solid #1d232e; border-top: none; }
                .tt-thead { display: grid; grid-template-columns: 20mm 32mm 1fr; background: #1e3a8a; color: #fff;
                            font-size: 8pt; letter-spacing: 1px; text-align: center; }
                .tt-thead div { padding: 1.2mm 0; border-right: 1px solid rgba(255,255,255,.35); }
                .tt-thead div:last-child { border-right: none; }
                .tt-row { display: grid; grid-template-columns: 20mm 32mm 1fr; border-top: 1px solid #b9c1cd;
                          flex: var(--g, 1) 0 auto; min-height: var(--minh, 30mm); }
                .tt-row:first-of-type { border-top: none; }
                .tt-step { background: #f2f4f8; border-right: 1px solid #b9c1cd; display: flex;
                           flex-direction: column; align-items: center; justify-content: center; gap: 1.1mm; }
                .tt-step .n { width: 6mm; height: 6mm; border-radius: 50%; background: #1e3a8a; color: #fff;
                              font-size: 10pt; font-weight: 700; display: grid; place-items: center; line-height: 1; }
                .tt-step .t { font-size: 10pt; font-weight: 700; color: #1e3a8a; letter-spacing: .4px; white-space: nowrap; }
                .tt-core { border-right: 1px solid #b9c1cd; padding: 1.8mm 2.2mm; font-size: 7.3pt;
                           line-height: 1.6; color: #4d5666; }
                .tt-fill { padding: 2mm 3.2mm; font-size: 9pt; line-height: 1.62; color: #1746a2;
                           font-weight: 700; white-space: pre-wrap; word-break: break-word;
                           display: flex; flex-direction: column; justify-content: center; }
                /* 空白版：cell 内画横线，孩子照着讲、照着写 */
                .tt-fill.blank { background-image: repeating-linear-gradient(
                        to bottom, transparent 0, transparent 7.1mm, #92a0b3 7.1mm, #92a0b3 7.45mm);
                        background-position: 0 2mm; }
                .tt-ft { display: flex; align-items: center; justify-content: space-between; gap: 4mm;
                         padding-top: 1.6mm; font-size: 7.1pt; color: #7b8494; letter-spacing: .3px; }
            `}</style>

            <div className="tt-toolbar sticky top-0 z-10 flex items-center justify-between gap-3 border-b bg-background/95 px-4 py-3 backdrop-blur md:px-8">
                <div className="flex min-w-0 items-center gap-2">
                    <Button variant="ghost" size="icon" aria-label={copy?.back || "返回"} onClick={goBack}>
                        <ArrowLeft className="h-5 w-5" />
                    </Button>
                    <div className="truncate text-base font-semibold">
                        {copy?.title || "说题单"}
                        {payload?.shortId ? <span className="ml-2 font-mono text-xs text-muted-foreground">{payload.shortId}</span> : null}
                    </div>
                </div>
                <div className="flex items-center gap-2">
                    <div className="flex items-center overflow-hidden rounded-md border text-xs">
                        <button
                            type="button"
                            onClick={() => setMode("demo")}
                            className={`px-3 py-1.5 ${mode === "demo" ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground"}`}
                        >
                            {copy?.modeDemo || "示范"}
                        </button>
                        <button
                            type="button"
                            onClick={() => setMode("blank")}
                            className={`px-3 py-1.5 ${mode === "blank" ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground"}`}
                        >
                            {copy?.modeBlank || "空白"}
                        </button>
                    </div>
                    <Button variant="outline" size="sm" onClick={regenerate} disabled={loading}>
                        <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
                        {copy?.regenerate || "重新生成"}
                    </Button>
                    <Button size="sm" onClick={() => window.print()} disabled={!payload || loading}>
                        <Printer className="mr-2 h-4 w-4" />
                        {copy?.print || "打印 A4"}
                    </Button>
                </div>
            </div>

            {state.status === "error" ? (
                <div className="tt-tip mx-auto mt-6 flex max-w-xl items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm">
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                    <div className="space-y-2">
                        <p className="font-medium">{state.message}</p>
                        <Button size="sm" variant="outline" onClick={regenerate}>
                            {copy?.retry || "重试"}
                        </Button>
                    </div>
                </div>
            ) : null}

            <div className="tt-paper">
                <div className="tt-hd">
                    <h1>
                        {(mode === "blank" ? copy?.sheetTitleBlank : copy?.sheetTitle) || "数学应用题 · 说题填空"}
                        <small>{copy?.sheetSubtitle || "先说出来，再算出来"}</small>
                    </h1>
                    <div className="tt-stamp">{payload?.cells.topic || copy?.sheetBadge || "说题单"}</div>
                </div>

                <div className="tt-prob">
                    <div className="tt-cap">
                        <b>{copy?.sourceLabel || "本题"}</b>
                        {[payload?.subject, payload?.gradeSemester, payload?.shortId].filter(Boolean).join(" · ")}
                    </div>
                    <p>{payload?.questionText || (loading ? copy?.generating || "正在生成…" : "")}</p>
                </div>

                <div className="tt-sheet">
                    <div className="tt-thead">
                        <div>{copy?.colStep || "步骤"}</div>
                        <div>{copy?.colCore || "核心内容"}</div>
                        <div>{copy?.colFill || "说题解题步骤（说出来的话，就填这些格）"}</div>
                    </div>

                    {STEPS.map(({ key, no }, index) => (
                        <div
                            className="tt-row"
                            key={key}
                            style={{ ["--minh" as string]: ROW_MIN_HEIGHT[index], ["--g" as string]: ROW_GROW[index] }}
                        >
                            <div className="tt-step">
                                <span className="n">{no}</span>
                                <span className="t">{copy?.steps?.[key]?.label || key}</span>
                            </div>
                            <div className="tt-core">{copy?.steps?.[key]?.core || ""}</div>
                            <div className={`tt-fill${mode === "blank" ? " blank" : ""}`}>
                                {mode === "blank"
                                    ? ""
                                    : payload
                                      ? payload.cells[key]
                                      : loading
                                        ? <span className="text-muted-foreground">{copy?.generating || "正在生成…"}</span>
                                        : ""}
                            </div>
                        </div>
                    ))}
                </div>

                <div className="tt-ft">
                    <span>{copy?.footerFlow || "说题六步：说条件 → 说知识 → 说思路 → 说解法 → 说拓展 → 说反思"}</span>
                    <span>{copy?.footerHint || "让孩子合上这张，自己再讲一遍"}</span>
                </div>
            </div>

            {loading ? (
                <div className="tt-tip flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {copy?.generating || "正在生成…"}
                </div>
            ) : null}
        </main>
    );
}
