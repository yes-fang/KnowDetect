"use client";

/**
 * 多题录入页的「选项图 · 手工框选」小部件。
 *
 * 独立组件，避免往 draft-item-card.tsx（多子组件的大文件）里塞 JSX。
 * 数据落在 draft item 的 optionImages: Record<label, dataURL>，
 * 渲染时由 StructuredQuestion 的 optionImages 属性优先显示图片。
 */
import { useState } from "react";
import { OptionCropper } from "@/components/question/option-cropper";
import { Button } from "@/components/ui/button";
import { OPTION_LETTERS } from "@/lib/question/option-parser";

export function OptionCropRow({
    images,
    pageUrl,
    onChange,
}: {
    images?: Record<string, string> | null;
    pageUrl: string | null;
    onChange: (next: Record<string, string>) => void;
}) {
    const [cropLabel, setCropLabel] = useState<string | null>(null);

    return (
        <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-muted-foreground">选项图：</span>
            {OPTION_LETTERS.map((label) => {
                const has = Boolean(images?.[label]);
                return (
                    <Button
                        key={label}
                        type="button"
                        size="sm"
                        variant={has ? "default" : "outline"}
                        className="h-6 px-2 text-[11px]"
                        disabled={!pageUrl}
                        onClick={() => setCropLabel(label)}
                        title={pageUrl ? `框选选项 ${label} 的图` : "这页没有原图，无法框选"}
                    >
                        {label}{has ? " ✓" : ""}
                    </Button>
                );
            })}
            {Object.keys(images ?? {}).length > 0 ? (
                <button
                    type="button"
                    className="text-[11px] text-muted-foreground underline-offset-2 hover:underline"
                    onClick={() => onChange({})}
                >
                    清除全部
                </button>
            ) : null}

            {cropLabel && pageUrl ? (
                <OptionCropper
                    imageUrl={pageUrl}
                    label={cropLabel}
                    onCancel={() => setCropLabel(null)}
                    onDone={(url: string) => {
                        const label = cropLabel;
                        setCropLabel(null);
                        if (!label) return;
                        onChange({ ...(images ?? {}), [label]: url });
                    }}
                />
            ) : null}
        </div>
    );
}
