"use client";

import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { VERDICT_META } from "@/lib/homework/verdict-meta";
import type { HomeworkEditDraft } from "@/lib/homework/types";

export interface HomeworkItemEditFormProps {
    draft: HomeworkEditDraft;
    savingEdit: boolean;
    onUpdateDraft: (updater: (prev: HomeworkEditDraft) => HomeworkEditDraft) => void;
    onCancel: () => void;
    onSave: () => void;
}

/** 纠错面板：改判定 + 手改题干/他的答案/正确答案 */
export function HomeworkItemEditForm({ draft, savingEdit, onUpdateDraft, onCancel, onSave }: HomeworkItemEditFormProps) {
    return (
        <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
            <div className="flex items-center gap-1">
                <span className="mr-1 text-xs text-muted-foreground">判定</span>
                {(["correct", "wrong", "unknown"] as const).map((value) => (
                    <Button
                        key={value}
                        size="sm"
                        variant={draft.verdict === value ? "default" : "outline"}
                        className="h-7 px-2 text-xs"
                        onClick={() => onUpdateDraft((prev) => ({ ...prev, verdict: value }))}
                    >
                        {VERDICT_META[value].label}
                    </Button>
                ))}
            </div>
            <div>
                <label className="mb-0.5 block text-xs text-muted-foreground">题干（题目里的字）</label>
                <textarea
                    className="min-h-20 w-full rounded-md border bg-background p-2 text-sm"
                    value={draft.questionText}
                    onChange={(event) => onUpdateDraft((prev) => ({ ...prev, questionText: event.target.value }))}
                    placeholder="题干"
                />
            </div>
            <div>
                <label className="mb-0.5 block text-xs text-muted-foreground">他的答案（学生作答）</label>
                <input
                    className="w-full rounded-md border bg-background p-2 text-sm"
                    value={draft.studentAnswer}
                    onChange={(event) => onUpdateDraft((prev) => ({ ...prev, studentAnswer: event.target.value }))}
                    placeholder="他的答案"
                />
            </div>
            <div>
                <label className="mb-0.5 block text-xs text-muted-foreground">正确答案（改这里就能改错答案；保存后自动重判）</label>
                <textarea
                    className="min-h-16 w-full rounded-md border bg-background p-2 text-sm"
                    value={draft.answerText}
                    onChange={(event) => onUpdateDraft((prev) => ({ ...prev, answerText: event.target.value }))}
                    placeholder="正确答案"
                />
            </div>
            <p className="text-[11px] text-muted-foreground">只改「他的答案 / 正确答案」时不用动上面的判定：保存后会按新内容自动重新判定对错。</p>
            <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={onCancel}>取消</Button>
                <Button size="sm" disabled={savingEdit} onClick={onSave}>
                    {savingEdit && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                    保存
                </Button>
            </div>
        </div>
    );
}