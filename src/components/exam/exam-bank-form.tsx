"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { apiClient } from "@/lib/api-client";

/**
 * 题库出卷（D1）：按科目 / 单元 / 考点筛题，可自动抽题，也可手动勾选。
 * 与错题出卷并列，互不影响。
 */

interface Notebook {
    id: string;
    name: string;
    subjectKey: string;
}

interface FilterUnit {
    code: string;
    name: string;
    count: number;
    kps: { id: string; name: string; count: number }[];
}

interface FilterExamPoint {
    id: string;
    code: string;
    name: string;
    count: number;
}

interface BankQuestionRow {
    id: string;
    questionText: string;
    sourceLabel: string | null;
}

interface ExamBankFormProps {
    onCreated?: (paperId: string) => void;
}

interface WeakUnitOption {
    code: string;
    name: string;
    weakNames: string[];
    errorCount: number;
    available: number;
}

export function ExamBankForm({ onCreated }: ExamBankFormProps) {
    const [notebooks, setNotebooks] = useState<Notebook[]>([]);
    const [subjectKey, setSubjectKey] = useState("");
    const [units, setUnits] = useState<FilterUnit[]>([]);
    const [examPoints, setExamPoints] = useState<FilterExamPoint[]>([]);
    const [unitCode, setUnitCode] = useState("");
    const [examPointId, setExamPointId] = useState("");
    const [weakUnits, setWeakUnits] = useState<WeakUnitOption[]>([]);
    const [selectedUnitCodes, setSelectedUnitCodes] = useState<string[]>([]);
    const [count, setCount] = useState(10);
    const [title, setTitle] = useState("");

    const [manual, setManual] = useState(false);
    const [candidates, setCandidates] = useState<BankQuestionRow[]>([]);
    const [picked, setPicked] = useState<string[]>([]);
    const [loadingCandidates, setLoadingCandidates] = useState(false);

    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    useEffect(() => {
        apiClient.get<Notebook[] | { notebooks?: Notebook[]; subjects?: Notebook[] }>("/api/notebooks")
            .then((data) => {
                // /api/notebooks 直接返回数组；兼容旧的对象包法
                const raw = Array.isArray(data)
                    ? data
                    : (data.notebooks && data.notebooks.length > 0 ? data.notebooks : (data.subjects ?? []));
                const seen = new Set<string>();
                const list = raw
                    .filter((item) => item.subjectKey && !seen.has(item.subjectKey) && (seen.add(item.subjectKey), true))
                    .map((item) => ({ id: item.id, name: item.name, subjectKey: item.subjectKey }));
                setNotebooks(list);
            })
            .catch(() => { /* 科目列表取不到时留空 */ });
    }, []);

    useEffect(() => {
        apiClient.get<{ units: FilterUnit[]; examPoints: FilterExamPoint[] }>(`/api/bank/filter-options?subject=${encodeURIComponent(subjectKey)}`)
            .then((data) => {
                setUnits(data.units ?? []);
                setExamPoints(data.examPoints ?? []);
            })
            .catch(() => { setUnits([]); setExamPoints([]); });
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 换科目后重置筛选
        setUnitCode("");
        setExamPointId("");
        setPicked([]);
        setCandidates([]);
    }, [subjectKey]);

    // 薄弱点快选：错题知识点 → 教材单元（只在选了科目后拉取）
    useEffect(() => {
        if (!subjectKey) {
            setWeakUnits([]);
            setSelectedUnitCodes([]);
            return;
        }
        apiClient.get<{ units?: WeakUnitOption[] }>(`/api/bank/weak-units?subject=${encodeURIComponent(subjectKey)}`)
            .then((data) => setWeakUnits(data.units ?? []))
            .catch(() => setWeakUnits([]));
        setSelectedUnitCodes([]);
    }, [subjectKey]);

    const loadCandidates = async () => {
        setLoadingCandidates(true);
        setError(null);
        try {
            const query = new URLSearchParams({ pageSize: "20", page: "1" });
            if (subjectKey) query.set("subject", subjectKey);
            if (unitCode) query.set("unitCode", unitCode);
            if (examPointId) query.set("examPointId", examPointId);
            const data = await apiClient.get<{ questions?: BankQuestionRow[] }>(`/api/bank/questions?${query.toString()}`);
            setCandidates(data.questions ?? []);
            if ((data.questions ?? []).length === 0) setError("没有符合条件的题目，放宽筛选再试");
        } catch {
            setError("题目加载失败");
        } finally {
            setLoadingCandidates(false);
        }
    };

    const submit = async () => {
        setSubmitting(true);
        setError(null);
        setNotice(null);
        try {
            const body: Record<string, unknown> = {
                source: "bank",
                count: manual ? Math.max(1, picked.length) : count,
                title: title.trim() || undefined,
                bankFilter: {
                    subjectKey: subjectKey || undefined,
                    unitCode: selectedUnitCodes.length === 0 ? (unitCode || undefined) : undefined,
                    unitCodes: selectedUnitCodes.length > 0 ? selectedUnitCodes : undefined,
                    examPointId: examPointId || undefined,
                },
            };
            if (manual && picked.length > 0) body.bankQuestionIds = picked;
            const paper = await apiClient.post<{ id: string; questionCount: number }>("/api/exams", body);
            setNotice(`已生成试卷：${paper.questionCount} 题`);
            onCreated?.(paper.id);
        } catch {
            setError("出卷失败：题库里没有符合条件的题目");
        } finally {
            setSubmitting(false);
        }
    };

    const totalCandidates = useMemo(() => units.reduce((sum, unit) => sum + unit.count, 0), [units]);

    return (
        <div className="space-y-4 rounded-2xl border bg-card p-4">
            <div className="flex flex-wrap items-end gap-3">
                <div>
                    <Label htmlFor="bank-subject">科目</Label>
                    <select
                        id="bank-subject"
                        value={subjectKey}
                        onChange={(event) => setSubjectKey(event.target.value)}
                        className="mt-1 h-9 w-32 rounded-md border bg-background px-2 text-sm"
                    >
                        <option value="">全部</option>
                        {notebooks.map((item) => (
                            <option key={item.id} value={item.subjectKey}>{item.name}</option>
                        ))}
                    </select>
                </div>
                <div>
                    <Label htmlFor="bank-unit">单元</Label>
                    <select
                        id="bank-unit"
                        value={unitCode}
                        onChange={(event) => { setUnitCode(event.target.value); setSelectedUnitCodes([]); setPicked([]); }}
                        className="mt-1 h-9 w-48 rounded-md border bg-background px-2 text-sm"
                    >
                        <option value="">不限（{totalCandidates} 题）</option>
                        {units.map((unit) => (
                            <option key={unit.code} value={unit.code}>{unit.name}（{unit.count}）</option>
                        ))}
                    </select>
                </div>
                <div>
                    <Label htmlFor="bank-point">考点</Label>
                    <select
                        id="bank-point"
                        value={examPointId}
                        onChange={(event) => { setExamPointId(event.target.value); setPicked([]); }}
                        className="mt-1 h-9 w-52 rounded-md border bg-background px-2 text-sm"
                    >
                        <option value="">不限</option>
                        {examPoints.map((point) => (
                            <option key={point.id} value={point.id} disabled={point.count === 0}>
                                {point.name}（{point.count}）
                            </option>
                        ))}
                    </select>
                </div>
                <div>
                    <Label htmlFor="bank-count">题数</Label>
                    <Input
                        id="bank-count"
                        type="number"
                        min={1}
                        max={50}
                        value={count}
                        onChange={(event) => setCount(Math.max(1, Math.min(50, Number(event.target.value) || 1)))}
                        className="mt-1 h-9 w-20"
                    />
                </div>
                <div className="flex-1">
                    <Label htmlFor="bank-title">试卷名称</Label>
                    <Input
                        id="bank-title"
                        value={title}
                        onChange={(event) => setTitle(event.target.value)}
                        placeholder="留空自动命名"
                        className="mt-1 h-9"
                    />
                </div>
            </div>

            {weakUnits.length > 0 && (
                <div className="rounded-xl border border-dashed p-3">
                    <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">
                            薄弱点快选（来自错题本，选 1~2 个单元直接出卷）
                        </span>
                        {selectedUnitCodes.length > 0 && (
                            <button
                                type="button"
                                onClick={() => setSelectedUnitCodes([])}
                                className="text-xs text-muted-foreground underline"
                            >
                                清空
                            </button>
                        )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {weakUnits.map((unit) => {
                            const selected = selectedUnitCodes.includes(unit.code);
                            const disabled = unit.available === 0;
                            return (
                                <button
                                    key={unit.code}
                                    type="button"
                                    disabled={disabled}
                                    title={`薄弱知识点：${unit.weakNames.join("、")}`}
                                    onClick={() => {
                                        setUnitCode("");
                                        setExamPointId("");
                                        setPicked([]);
                                        setSelectedUnitCodes((prev) => {
                                            if (selected) return prev.filter((code) => code !== unit.code);
                                            if (prev.length >= 4) return prev;
                                            return [...prev, unit.code];
                                        });
                                    }}
                                    className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                                        disabled
                                            ? "cursor-not-allowed border-border text-muted-foreground/50"
                                            : selected
                                              ? "border-primary bg-primary text-primary-foreground"
                                              : "border-border hover:border-primary/60"
                                    }`}
                                >
                                    {unit.name} · 错 {unit.errorCount} · 可出 {unit.available}
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
                <Button
                    type="button"
                    size="sm"
                    variant={manual ? "default" : "outline"}
                    onClick={() => { setManual(!manual); if (!manual && candidates.length === 0) void loadCandidates(); }}
                >
                    手动挑题{manual ? `（已选 ${picked.length}）` : ""}
                </Button>
                <Button type="button" onClick={() => void submit()} disabled={submitting || (manual && picked.length === 0)}>
                    {submitting ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1 h-4 w-4" />}
                    {manual ? `用选中的 ${picked.length} 题出卷` : selectedUnitCodes.length > 0 ? `用薄弱点出 ${count} 题` : `自动抽 ${count} 题出卷`}
                </Button>
                {notice && <span className="text-sm text-primary">{notice}</span>}
                {error && <span className="text-sm text-destructive">{error}</span>}
            </div>

            {manual && (
                <div className="space-y-2 rounded-xl border p-3">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span>候选（最多 20 条，先用上方筛选缩小范围）</span>
                        <Button size="sm" variant="outline" onClick={() => void loadCandidates()} disabled={loadingCandidates}>
                            {loadingCandidates ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}刷新候选
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setPicked(candidates.map((row) => row.id))}>全选</Button>
                        <Button size="sm" variant="ghost" onClick={() => setPicked([])}>清空</Button>
                    </div>
                    <div className="max-h-64 space-y-1 overflow-y-auto">
                        {candidates.map((row) => {
                            const checked = picked.includes(row.id);
                            return (
                                <label key={row.id} className={`flex cursor-pointer items-start gap-2 rounded border p-2 text-sm ${checked ? "border-primary bg-primary/5" : ""}`}>
                                    <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => setPicked((prev) => (checked ? prev.filter((id) => id !== row.id) : [...prev, row.id]))}
                                        className="mt-1"
                                    />
                                    <span className="min-w-0 flex-1">
                                        <MarkdownRenderer content={row.questionText.slice(0, 160)} className="line-clamp-2" />
                                        {row.sourceLabel && <span className="text-xs text-muted-foreground">题号 {row.sourceLabel}</span>}
                                    </span>
                                </label>
                            );
                        })}
                        {candidates.length === 0 && !loadingCandidates && (
                            <p className="py-6 text-center text-sm text-muted-foreground">点「刷新候选」拉取题目</p>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
