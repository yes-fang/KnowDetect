"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Download, FileUp, Loader2, Plus, Save, Scissors, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { QuestionPicker } from "@/components/handouts/question-picker";
import { toast } from "@/lib/feedback";
import { apiClient } from "@/lib/api-client";
import type { HandoutBlockType, HandoutDetailDto, QuestionSnapshot } from "@/lib/handouts/types";

/**
 * 讲义编辑器（P1）：左侧章节、右侧内容块。
 * 块只有四种（文本/题卡/图片/分页），保存时整体 PATCH 全量替换——
 * 家用排版规模小，增量协议反而更容易出错。
 */

interface LocalBlock {
    type: HandoutBlockType;
    content: string;
}

interface LocalSection {
    title: string;
    blocks: LocalBlock[];
}

export default function HandoutEditorPage() {
    const params = useParams();
    const router = useRouter();
    const id = params.id as string;
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [name, setName] = useState("");
    const [readFont, setReadFont] = useState(16);
    const [sections, setSections] = useState<LocalSection[]>([]);
    const [active, setActive] = useState(0);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [generateOpen, setGenerateOpen] = useState(false);
    const [genTitle, setGenTitle] = useState("本节练习");
    const [genSubject, setGenSubject] = useState("");
    const [genGrade, setGenGrade] = useState("");
    const [genCount, setGenCount] = useState(6);
    const [genIntro, setGenIntro] = useState(true);
    const [generating, setGenerating] = useState(false);
    // 讲义绑定科目（错题本 id）；选题弹窗据此只列该科目题目
    const [subjectId, setSubjectId] = useState<string>("");
    const [notebooks, setNotebooks] = useState<{ id: string; name: string; subjectKey: string }[]>([]);
    const fileRef = useRef<HTMLInputElement | null>(null);

    useEffect(() => {
        apiClient.get<{ subjects?: { id: string; name: string; subjectKey: string }[]; notebooks?: { id: string; name: string; subjectKey: string }[] }>("/api/notebooks")
            .then((data) => {
                const list = data.notebooks ?? data.subjects ?? [];
                setNotebooks(list.map((item) => ({ id: item.id, name: item.name, subjectKey: item.subjectKey })));
            })
            .catch(() => { /* 取不到科目列表时下拉为空，不影响编辑 */ });
    }, []);

    useEffect(() => {
        apiClient.get<HandoutDetailDto>(`/api/handouts/${id}`)
            .then((detail) => {
                setName(detail.name);
                setSubjectId(detail.subjectId ?? "");
                setSections(detail.sections.map((section) => ({
                    title: section.title,
                    blocks: section.blocks.map((block) => ({ type: block.type, content: block.content })),
                })));
            })
            .catch(() => toast.error("讲义加载失败"))
            .finally(() => setLoading(false));
    }, [id]);

    const current = sections[active];
    const stats = useMemo(() => ({
        sections: sections.length,
        blocks: sections.reduce((sum, section) => sum + section.blocks.length, 0),
        questions: sections.reduce((sum, section) => sum + section.blocks.filter((block) => block.type === "question").length, 0),
    }), [sections]);

    const updateBlocks = (updater: (blocks: LocalBlock[]) => LocalBlock[]) => {
        setSections((prev) => prev.map((section, index) => index === active ? { ...section, blocks: updater(section.blocks) } : section));
    };

    const addBlock = (block: LocalBlock) => updateBlocks((blocks) => [...blocks, block]);

    const moveBlock = (index: number, delta: number) => updateBlocks((blocks) => {
        const next = [...blocks];
        const target = index + delta;
        if (target < 0 || target >= next.length) return blocks;
        [next[index], next[target]] = [next[target], next[index]];
        return next;
    });

    const removeBlock = (index: number) => updateBlocks((blocks) => blocks.filter((_, i) => i !== index));

    const pickQuestion = (snapshot: QuestionSnapshot) => {
        addBlock({ type: "question", content: JSON.stringify(snapshot) });
        setPickerOpen(false);
    };

    const addImage = async (file: File) => {
        const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error("READ_FAILED"));
            reader.readAsDataURL(file);
        });
        addBlock({ type: "image", content: dataUrl });
    };

    const reload = async () => {
        const detail = await apiClient.get<HandoutDetailDto>(`/api/handouts/${id}`);
        setName(detail.name);
        setSections(detail.sections.map((section) => ({
            title: section.title,
            blocks: section.blocks.map((block) => ({ type: block.type, content: block.content })),
        })));
        setActive(Math.max(0, detail.sections.length - 1));
    };

    const generateSection = async () => {
        setGenerating(true);
        try {
            const result = await apiClient.post<{ questionCount: number; introGenerated: boolean }>(`/api/handouts/${id}/generate`, {
                sectionTitle: genTitle || undefined,
                subjectKey: genSubject || undefined,
                gradeSemester: genGrade || undefined,
                count: genCount,
                withIntro: genIntro,
            });
            await reload();
            setGenerateOpen(false);
            toast.success(`已生成章节：${result.questionCount} 道题${result.introGenerated ? " + 导语" : ""}`);
        } catch {
            toast.error("生成失败：题库里没有匹配的题目，或 AI 额度不足");
        } finally {
            setGenerating(false);
        }
    };

    const save = async () => {
        setSaving(true);
        try {
            await apiClient.patch(`/api/handouts/${id}`, {
                name,
                subjectId: subjectId || null,
                sections: sections.map((section) => ({
                    title: section.title,
                    blocks: section.blocks.map((block) => ({ type: block.type, content: block.content })),
                })),
            });
            toast.success("已保存");
        } catch {
            toast.error("保存失败");
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return <main className="flex min-h-[50vh] items-center justify-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />加载讲义…</main>;
    }

    // 移动端底部留出悬浮按钮（44px @ bottom-20）的位置，避免压住最后一个块的删除键
    return (
        <main className="mx-auto max-w-6xl px-4 pb-28 pt-6 md:px-8 md:pb-8">
            <div className="mb-4 flex flex-wrap items-center gap-2">
                <input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    className="h-10 min-w-[220px] flex-1 rounded-md border bg-background px-3 text-base font-medium"
                    aria-label="讲义名称"
                />
                <select
                    value={subjectId}
                    onChange={(event) => setSubjectId(event.target.value)}
                    className="h-10 rounded-md border bg-background px-2 text-sm"
                    aria-label="讲义科目"
                    title="选定科目后，添加题目时题库只列该科目的题"
                >
                    <option value="">未指定科目</option>
                    {notebooks.map((item) => (
                        <option key={item.id} value={item.id}>{item.name}</option>
                    ))}
                </select>
                <span className="text-xs text-muted-foreground">{stats.sections} 章 · {stats.blocks} 块 · {stats.questions} 题</span>
                <span className="flex items-center gap-1 text-xs text-muted-foreground" aria-label="阅读字号">
                    字号
                    <Button type="button" size="sm" variant="ghost" className="h-7 px-1.5" onClick={() => setReadFont((v) => Math.max(14, v - 1))}>A-</Button>
                    <span className="w-6 text-center">{readFont}</span>
                    <Button type="button" size="sm" variant="ghost" className="h-7 px-1.5" onClick={() => setReadFont((v) => Math.min(22, v + 1))}>A+</Button>
                </span>
                <Button onClick={() => void save()} disabled={saving}>
                    {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}保存
                </Button>
                <Button variant="outline" onClick={() => setGenerateOpen(true)}>
                    <Sparkles className="mr-1 h-4 w-4" />生成一章
                </Button>
                <Button variant="outline" asChild>
                    <a href={`/api/handouts/${id}/export`}><Download className="mr-1 h-4 w-4" />导出 JSON</a>
                </Button>
                <Button variant="outline" asChild>
                    <a href={`/api/handouts/${id}/docx`}><Download className="mr-1 h-4 w-4" />导出 Word</a>
                </Button>
                <Button variant="outline" onClick={() => router.push(`/handouts/${id}/print`)}>打印 / 导出 PDF</Button>
                <Button variant="outline" onClick={() => router.push("/handouts")}>返回列表</Button>
            </div>

            <div className="grid gap-3.5 md:grid-cols-[188px_minmax(0,1fr)] md:items-start">
                <aside className="space-y-1">
                    {sections.map((section, index) => (
                        <button
                            key={`${section.title}-${index}`}
                            type="button"
                            onClick={() => setActive(index)}
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm ${index === active ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted"}`}
                        >
                            <span className="truncate">{section.title || "未命名"}</span>
                            <span className="text-xs">{section.blocks.length}</span>
                        </button>
                    ))}
                    <Button
                        size="sm"
                        variant="outline"
                        className="w-full"
                        onClick={() => { setSections((prev) => [...prev, { title: `第${prev.length + 1}讲`, blocks: [] }]); setActive(sections.length); }}
                    >
                        <Plus className="mr-1 h-4 w-4" />新章节
                    </Button>
                </aside>

                <section className="min-w-0 space-y-3">
                    {current && (
                        <div className="flex flex-wrap items-center gap-2">
                            <input
                                value={current.title}
                                onChange={(event) => setSections((prev) => prev.map((section, index) => index === active ? { ...section, title: event.target.value } : section))}
                                className="h-9 min-w-[160px] flex-1 rounded-md border bg-background px-2 text-sm font-medium"
                                aria-label="章节标题"
                            />
                            <Button size="sm" variant="outline" onClick={() => setPickerOpen(true)}>插入题目</Button>
                            <Button size="sm" variant="outline" onClick={() => addBlock({ type: "text", content: "" })}>添加文本</Button>
                            <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}><FileUp className="mr-1 h-4 w-4" />图片</Button>
                            <Button size="sm" variant="outline" onClick={() => addBlock({ type: "pagebreak", content: "" })}><Scissors className="mr-1 h-4 w-4" />分页</Button>
                            <Button
                                size="sm"
                                variant="ghost"
                                className="text-muted-foreground hover:text-destructive"
                                onClick={() => {
                                    if (sections.length <= 1) { toast.info("至少保留一章"); return; }
                                    setSections((prev) => prev.filter((_, index) => index !== active));
                                    setActive(Math.max(0, active - 1));
                                }}
                            >
                                <Trash2 className="mr-1 h-4 w-4" />删章
                            </Button>
                            <input
                                ref={fileRef}
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(event) => {
                                    const file = event.target.files?.[0];
                                    event.target.value = "";
                                    if (file) void addImage(file);
                                }}
                            />
                        </div>
                    )}

                    {/* 对齐 document-paper：A4 宽 210mm、内边距 12/14mm、15px/1.6、4px 圆角 */}
                    <Card className="mx-auto w-full max-w-[210mm] rounded-[4px] shadow-[0_1px_3px_rgba(0,0,0,0.12),0_1px_2px_rgba(0,0,0,0.08)]">
                        <CardContent className="space-y-3 px-4 py-4 leading-[1.7] md:px-[14mm] md:py-[12mm]" style={{ fontSize: `${readFont}px` }}>
                            {current?.blocks.length === 0 && (
                                <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
                                    这一章还是空的：用上方「插入题目」从题库/错题本挑题，或「添加文本」写讲解。
                                </p>
                            )}
                            {current?.blocks.map((block, index) => (
                                <div key={`${block.type}-${index}`} className="border-b border-dashed border-[#e2e8f0] pb-3 last:border-b-0">
                                    <div className="mb-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                                        <span>{block.type === "text" ? "文本" : block.type === "question" ? "题卡" : block.type === "image" ? "图片" : "分页"}</span>
                                        {/* 移动端触摸目标 ≥36px（原 24px 极易误触），桌面端仍用紧凑 24px */}
                                        <span className="flex items-center gap-1.5 md:gap-1">
                                            <Button size="icon" variant="ghost" className="h-9 w-9 md:h-6 md:w-6" onClick={() => moveBlock(index, -1)} aria-label="上移"><ArrowUp className="h-4 w-4 md:h-3.5 md:w-3.5" /></Button>
                                            <Button size="icon" variant="ghost" className="h-9 w-9 md:h-6 md:w-6" onClick={() => moveBlock(index, 1)} aria-label="下移"><ArrowDown className="h-4 w-4 md:h-3.5 md:w-3.5" /></Button>
                                            <Button size="icon" variant="ghost" className="ml-1 h-9 w-9 text-muted-foreground hover:text-destructive md:ml-0 md:h-6 md:w-6" onClick={() => removeBlock(index)} aria-label="删除"><Trash2 className="h-4 w-4 md:h-3.5 md:w-3.5" /></Button>
                                        </span>
                                    </div>
                                    <BlockBody block={block} onChange={(content) => updateBlocks((blocks) => blocks.map((item, i) => i === index ? { ...item, content } : item))} />
                                </div>
                            ))}
                        </CardContent>
                    </Card>
                </section>
            </div>

            {generateOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal>
                    <div className="w-full max-w-md space-y-3 rounded-xl bg-background p-4 shadow-xl">
                        <h3 className="text-base font-semibold">生成一章</h3>
                        <p className="text-xs text-muted-foreground">按学科/年级从题库挑题组成新章节；导语由 AI 写（可关闭）。题库为空或没有匹配题目时会失败。</p>
                        <label className="block text-sm">章节名
                            <input value={genTitle} onChange={(event) => setGenTitle(event.target.value)} className="mt-1 h-9 w-full rounded-md border bg-background px-2 text-sm" />
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                            <label className="block text-sm">学科
                                <select value={genSubject} onChange={(event) => setGenSubject(event.target.value)} className="mt-1 h-9 w-full rounded-md border bg-background px-2 text-sm">
                                    <option value="">按讲义设置</option>
                                    <option value="math">数学</option>
                                    <option value="chinese">语文</option>
                                    <option value="english">英语</option>
                                    <option value="science">科学</option>
                                </select>
                            </label>
                            <label className="block text-sm">年级学期
                                <input value={genGrade} onChange={(event) => setGenGrade(event.target.value)} placeholder="四年级上册" className="mt-1 h-9 w-full rounded-md border bg-background px-2 text-sm" />
                            </label>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            <label className="block text-sm">题数
                                <input type="number" min={1} max={20} value={genCount} onChange={(event) => setGenCount(Math.max(1, Math.min(20, Number(event.target.value) || 1)))} className="mt-1 h-9 w-full rounded-md border bg-background px-2 text-sm" />
                            </label>
                            <label className="mt-6 flex items-center gap-2 text-sm">
                                <input type="checkbox" checked={genIntro} onChange={(event) => setGenIntro(event.target.checked)} />
                                让 AI 写导语
                            </label>
                        </div>
                        <div className="flex justify-end gap-2 pt-1">
                            <Button variant="ghost" onClick={() => setGenerateOpen(false)}>取消</Button>
                            <Button onClick={() => void generateSection()} disabled={generating}>
                                {generating ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1 h-4 w-4" />}生成
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            <QuestionPicker
                open={pickerOpen}
                onClose={() => setPickerOpen(false)}
                onPick={pickQuestion}
                defaultSubject={notebooks.find((item) => item.id === subjectId)?.subjectKey}
                subjectOptions={notebooks.map((item) => ({ key: item.subjectKey, name: item.name }))}
            />
        </main>
    );
}

/** 按块类型渲染（题卡/图片只读预览，文本可编辑） */
function BlockBody({ block, onChange }: { block: LocalBlock; onChange: (content: string) => void }) {
    if (block.type === "pagebreak") {
        return <div className="border-t border-dashed py-2 text-center text-xs text-muted-foreground">分页</div>;
    }
    if (block.type === "image") {
        return <img src={block.content} alt="讲义插图" className="max-h-72 rounded-md border object-contain" />;
    }
    if (block.type === "question") {
        let snapshot: QuestionSnapshot | null = null;
        try {
            snapshot = JSON.parse(block.content) as QuestionSnapshot;
        } catch {
            snapshot = null;
        }
        if (!snapshot) return <p className="text-sm text-destructive">题卡数据损坏</p>;
        return (
            <div className="space-y-2 text-sm">
                <MarkdownRenderer content={snapshot.stem} />
                {snapshot.answer && (
                    <p className="rounded-md bg-muted/40 p-2 text-xs"><span className="font-medium">答案：</span><MarkdownRenderer content={snapshot.answer} className="inline" /></p>
                )}
                {snapshot.analysis && (
                    <details className="rounded-md border p-2 text-xs">
                        <summary className="cursor-pointer text-muted-foreground">解析</summary>
                        <MarkdownRenderer content={snapshot.analysis} className="mt-1" />
                    </details>
                )}
            </div>
        );
    }
    // 文本块：默认源码编辑，可切「预览」按讲义排版看效果（对应 A4 纸的所见即所得）
    return <TextBlockBody content={block.content} onChange={onChange} />;
}

function TextBlockBody({ content, onChange }: { content: string; onChange: (content: string) => void }) {
    // 2026-12-20：默认直接显示排版后的正文（原来默认是 4 行高的源码框，看不清内容）；要看/改源码再点「编辑源码」
    const [editing, setEditing] = useState(false);
    const lines = content.split("\n").length;
    const rows = Math.min(48, Math.max(14, lines + 3));
    return (
        <div className="space-y-1.5">
            <div className="flex justify-end">
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-9 px-2 text-xs text-muted-foreground md:h-6 md:px-1.5 md:text-[11px]"
                    onClick={() => setEditing((value) => !value)}
                >
                    {editing ? "完成编辑 · 回到预览" : "编辑源码"}
                </Button>
            </div>
            {!editing ? (
                <div className="min-h-[4rem] rounded-md border bg-background px-4 py-3 text-[16px] leading-[1.85] [word-break:break-word]">
                    {content.trim() ? <MarkdownRenderer content={content} /> : <p className="text-sm text-muted-foreground">（空文本块）</p>}
                </div>
            ) : (
                <textarea
                    value={content}
                    onChange={(event) => onChange(event.target.value)}
                    rows={rows}
                    placeholder="写讲解文字（支持 Markdown）"
                    className="w-full resize-y rounded-md border bg-background p-3 font-mono text-sm leading-relaxed"
                />
            )}
        </div>
    );
}
