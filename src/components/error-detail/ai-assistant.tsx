"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bot, Loader2, Maximize2, Minimize2, Send, Sparkles, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { AssistantContext } from "@/components/error-detail/assistant-context";
import {
    AssistantProposal,
    FIELD_LABEL,
    type AssistantField,
    type AssistantPatch,
} from "@/components/error-detail/assistant-proposal";
import { apiClient } from "@/lib/api-client";
import { toast } from "@/lib/feedback";
import { frontendLogger } from "@/lib/frontend-logger";

type ChatMessage = { role: "user" | "assistant"; content: string };
type AppliedField = { field: AssistantField; before: string | string[] };

/** 页面把这道题的现值传进来：用于上下文条、改动对照与撤销快照 */
export interface AssistantItem {
    shortId?: string | null;
    subjectName?: string | null;
    gradeSemester?: string | null;
    questionType?: string | null;
    questionText: string;
    wrongAnswerText?: string | null;
    answerText: string;
    analysis: string;
    knowledgePoints: string;
}

interface ErrorAssistantProps {
    itemId: string;
    item: AssistantItem;
    /** 应用修改后刷新详情 */
    onApplied: () => void;
    /** 「定位到解析」：滚到页面上那张解析卡片 */
    onLocateAnalysis?: () => void;
}

const QUICK_ASKS = ["这道题的解析思路对吗？", "按知识点重写解析", "知识点挂对了吗？"];

function storageKey(itemId: string) {
    return `assistant-chat:${itemId}`;
}

/** 错题详情页的 AI 助手：右侧抽屉（手机上底部面板），带头改动预览与逐条写入 */
export function ErrorAssistant({ itemId, item, onApplied, onLocateAnalysis }: ErrorAssistantProps) {
    const current = useMemo<AssistantPatch>(
        () => ({
            analysis: item.analysis,
            answerText: item.answerText,
            questionText: item.questionText,
            knowledgePoints: item.knowledgePoints,
        }),
        [item.analysis, item.answerText, item.questionText, item.knowledgePoints],
    );

    const [open, setOpen] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [input, setInput] = useState("");
    const [busy, setBusy] = useState(false);
    const [patch, setPatch] = useState<AssistantPatch | null>(null);
    const [skipped, setSkipped] = useState<AssistantField[]>([]);
    const [applied, setApplied] = useState<AppliedField[]>([]);
    const [applyingField, setApplyingField] = useState<AssistantField | null>(null);
    const listRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLTextAreaElement | null>(null);
    const triggerRef = useRef<HTMLButtonElement | null>(null);

    // 抽屉打开时给页面右侧留出 452px，避免遮住答案/解析（只在 lg 生效，见 page.tsx）
    useEffect(() => {
        document.documentElement.style.setProperty("--assistant-w", open ? "452px" : "0px");
        return () => document.documentElement.style.setProperty("--assistant-w", "0px");
    }, [open]);

    // 同一道题的对话在关闭面板、刷新页面后仍然保留（每题一份）
    useEffect(() => {
        if (!open) return;
        try {
            const saved = sessionStorage.getItem(storageKey(itemId));
            // eslint-disable-next-line react-hooks/set-state-in-effect -- 打开面板时恢复这条错题的会话历史
            if (saved) setMessages(JSON.parse(saved) as ChatMessage[]);
        } catch {
            // 历史损坏时按空会话处理
        }
        inputRef.current?.focus();
    }, [open, itemId]);

    useEffect(() => {
        if (messages.length === 0) return;
        try {
            sessionStorage.setItem(storageKey(itemId), JSON.stringify(messages.slice(-40)));
        } catch {
            // 存储不可用（隐私模式）时只影响持久化
        }
    }, [messages, itemId]);

    useEffect(() => {
        if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
    }, [messages, busy, patch]);

    useEffect(() => {
        if (!open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") setOpen(false);
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [open]);

    const close = useCallback(() => {
        setOpen(false);
        triggerRef.current?.focus();
    }, []);

    const send = async (text: string) => {
        const content = text.trim();
        if (!content || busy) return;
        const next: ChatMessage[] = [...messages, { role: "user", content }];
        setMessages(next);
        setInput("");
        setBusy(true);
        setPatch(null);
        setSkipped([]);
        try {
            const result = await apiClient.post<{ reply: string; patch: AssistantPatch | null }>(
                `/api/error-items/${itemId}/assistant`,
                { messages: next.slice(-8) },
            );
            setMessages([...next, { role: "assistant", content: result.reply || "（无回答）" }]);
            if (result.patch) setPatch(result.patch);
        } catch (error) {
            frontendLogger.error("[ErrorAssistant]", "assistant failed", { error });
            toast.error("AI 助手暂时不可用，稍后再试（问题已放回输入框）");
            setMessages(messages);
            setInput(content);
        } finally {
            setBusy(false);
        }
    };

    /** 逐字段写入：一次只改一个字段，失败不影响其它提案 */
    const applyField = async (field: AssistantField) => {
        if (!patch) return;
        const value = patch[field];
        if (value === undefined) return;
        setApplyingField(field);
        try {
            await apiClient.put(`/api/error-items/${itemId}`, { [field]: value });
            setApplied((prev) => [...prev, { field, before: (current[field] ?? "") as string | string[] }]);
            setPatch((prev) => {
                if (!prev) return prev;
                const rest: AssistantPatch = { ...prev };
                delete rest[field];
                return Object.keys(rest).length ? rest : null;
            });
            onApplied();
            toast.success(`已写入${FIELD_LABEL[field]}`);
        } catch (error) {
            frontendLogger.error("[ErrorAssistant]", "apply failed", { error, field });
            toast.error("写入失败，请重试");
        } finally {
            setApplyingField(null);
        }
    };

    /** 撤销本轮会话的全部写入（一次 PUT，按字段回写改前值） */
    const undoAll = async () => {
        if (applied.length === 0) return;
        const restore: AssistantPatch = {};
        for (const entry of applied) {
            if (entry.field === "knowledgePoints") restore.knowledgePoints = entry.before;
            else restore[entry.field] = entry.before as string;
        }
        try {
            await apiClient.put(`/api/error-items/${itemId}`, restore);
            setApplied([]);
            onApplied();
            toast.success("已撤销本轮全部修改");
        } catch (error) {
            frontendLogger.error("[ErrorAssistant]", "undo failed", { error });
            toast.error("撤销失败，请手动核对");
        }
    };

    const proposals = useMemo(() => {
        if (!patch) return [] as [AssistantField, string | string[]][];
        return (Object.entries(patch) as [AssistantField, string | string[]][]).filter(([field]) => !skipped.includes(field));
    }, [patch, skipped]);

    const prefill = (prefix: string, text?: string | null) => {
        if (!text) {
            toast.error("这道题没有这项内容");
            return;
        }
        setInput(`${prefix}：${text.slice(0, 200)}\n请针对这段内容说说问题在哪。`);
        inputRef.current?.focus();
    };

    if (!open) {
        return (
            <button
                ref={triggerRef}
                type="button"
                onClick={() => setOpen(true)}
                className="fixed bottom-28 right-0 z-40 flex min-h-11 items-center gap-1 rounded-l-lg border border-r-0 bg-primary px-2 py-3 text-xs font-medium text-primary-foreground shadow-lg focus-visible:ring-2 focus-visible:ring-ring"
                aria-label="打开 AI 助手，围绕这道题对话改题"
            >
                <Bot className="h-4 w-4" />
                <span className="[writing-mode:vertical-rl]">AI 助手</span>
            </button>
        );
    }

    return (
        <aside
            role="dialog"
            aria-modal="false"
            aria-label="AI 助手：围绕这道题对话并写入修改"
            className={`fixed inset-x-0 bottom-0 z-50 flex flex-col rounded-t-2xl border bg-background shadow-2xl ${
                expanded ? "h-[100dvh] rounded-none" : "h-[76dvh]"
            } lg:inset-x-auto lg:bottom-0 lg:right-0 lg:top-16 lg:h-auto lg:w-[452px] lg:rounded-l-xl lg:rounded-tr-none`}
        >
            <header className="flex items-center gap-2 border-b px-3 py-2">
                <Sparkles className="h-4 w-4 text-primary" />
                <span className="text-sm font-medium">AI 助手</span>
                <span className="text-[11px] text-muted-foreground">围绕这道题</span>
                <button
                    type="button"
                    onClick={() => setExpanded((prev) => !prev)}
                    className="ml-auto rounded p-1 text-muted-foreground hover:bg-muted lg:hidden"
                    aria-label={expanded ? "收起到半屏" : "展开为全屏"}
                >
                    {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                </button>
                <Button size="sm" variant="ghost" onClick={close} aria-label="关闭 AI 助手" className="lg:ml-0 ml-1">
                    <X className="h-4 w-4" />
                </Button>
            </header>

            <AssistantContext
                shortId={item.shortId}
                subjectName={item.subjectName}
                gradeSemester={item.gradeSemester}
                questionType={item.questionType}
                questionText={item.questionText}
                wrongAnswerText={item.wrongAnswerText}
                answerText={item.answerText}
                onLocateAnalysis={onLocateAnalysis}
            />

            {(applied.length > 0 || proposals.length > 0) && (
                <div className="flex items-center gap-2 border-b bg-primary/5 px-3 py-1 text-[11px]">
                    <span className="font-medium">本次会话</span>
                    <span className="text-muted-foreground">
                        待应用 {proposals.length} · 已应用 {applied.length}
                    </span>
                    {applied.length > 0 && (
                        <button type="button" onClick={undoAll} className="ml-auto inline-flex items-center gap-0.5 text-primary hover:underline">
                            <Undo2 className="h-3 w-3" />
                            撤销全部
                        </button>
                    )}
                </div>
            )}

            <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-3 py-3 text-sm">
                {messages.length === 0 && (
                    <div className="space-y-2 text-muted-foreground">
                        <p>把这道题的问题告诉我，比如「解析思路不对」「知识点挂错了」，我改完先给你看改动，你点一下才写入。</p>
                        <div className="flex flex-wrap gap-2">
                            {QUICK_ASKS.map((ask) => (
                                <button
                                    key={ask}
                                    type="button"
                                    onClick={() => send(ask)}
                                    className="rounded-full border px-2 py-1 text-xs hover:bg-muted"
                                >
                                    {ask}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {messages.map((msg, index) => (
                    <div key={`${msg.role}-${index}`} className={msg.role === "user" ? "ml-8" : "mr-2"}>
                        <div
                            className={
                                msg.role === "user"
                                    ? "rounded-lg bg-primary/10 px-3 py-2 text-sm whitespace-pre-wrap"
                                    : "rounded-lg bg-muted px-3 py-2 text-sm"
                            }
                        >
                            {msg.role === "user" ? (
                                msg.content
                            ) : (
                                // 列表项里的段落改成行内并压掉段距：否则 list-inside 的圆点会单独占一行（AI 回复常见松散列表）
                                <MarkdownRenderer
                                    content={msg.content}
                                    className="space-y-1.5 [&_p]:mb-1.5 [&_p:last-child]:mb-0 [&_li>p]:mb-0 [&_li>p]:inline [&_ul]:mb-1 [&_ol]:mb-1"
                                />
                            )}
                        </div>
                    </div>
                ))}

                {busy && (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
                        <Loader2 className="h-3 w-3 animate-spin" /> 思考中…（关掉面板不影响结果）
                    </div>
                )}

                {proposals.map(([field, value], index) => (
                    <AssistantProposal
                        key={field}
                        index={index + 1}
                        total={proposals.length}
                        field={field}
                        value={value}
                        before={current[field] as string | string[] | undefined}
                        applying={applyingField === field}
                        onApply={() => applyField(field)}
                        onSkip={() => setSkipped((prev) => [...prev, field])}
                    />
                ))}
            </div>

            <div className="border-t p-2">
                <div className="mb-1.5 flex flex-wrap gap-1.5">
                    <button
                        type="button"
                        onClick={() => prefill("题干", item.questionText)}
                        className="rounded-full border px-2 py-0.5 text-[11px] hover:bg-muted"
                    >
                        引用题干
                    </button>
                    <button
                        type="button"
                        onClick={() => prefill("孩子当时的答案", item.wrongAnswerText)}
                        className="rounded-full border px-2 py-0.5 text-[11px] hover:bg-muted"
                    >
                        引用他的答案
                    </button>
                </div>
                <div className="flex items-end gap-1.5">
                    <textarea
                        ref={inputRef}
                        value={input}
                        onChange={(event) => {
                            setInput(event.target.value);
                            event.target.style.height = "auto";
                            event.target.style.height = `${Math.min(event.target.scrollHeight, 120)}px`;
                        }}
                        onKeyDown={(event) => {
                            if (event.key === "Enter" && !event.shiftKey) {
                                event.preventDefault();
                                send(input);
                            }
                        }}
                        rows={1}
                        placeholder="哪里不对？可直接说「第二段不对」"
                        className="flex-1 resize-none rounded-md border bg-background px-2 py-2 text-sm outline-none focus:ring-1 focus:ring-primary"
                        style={{ minHeight: 38 }}
                    />
                    <Button size="sm" className="h-[38px]" onClick={() => send(input)} disabled={busy || !input.trim()}>
                        <Send className="mr-1 h-3 w-3" />
                        发送
                    </Button>
                </div>
            </div>
        </aside>
    );
}
