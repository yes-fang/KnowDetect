"use client";

import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api-client";
import { toast, confirmDialog } from "@/lib/feedback";

/**
 * 删除原题图片（用户 2026-11-20 p6ui2R：识别错的原图之前只能替换、删不掉）。
 * 删除后题目文字/配图不受影响，只是不再显示原图。
 */
export function DeleteOriginalImageButton({
    errorItemId,
    onDeleted,
}: {
    errorItemId: string;
    onDeleted: () => void;
}) {
    const [busy, setBusy] = useState(false);

    const handleClick = async () => {
        if (!(await confirmDialog("删除后原题图片不再显示，题目文字与配图不受影响。确定删除？"))) return;
        setBusy(true);
        try {
            await apiClient.delete(`/api/error-items/${errorItemId}/image`);
            toast.success("已删除原题图片");
            onDeleted();
        } catch {
            toast.error("删除失败，请稍后重试");
        } finally {
            setBusy(false);
        }
    };

    return (
        <Button variant="ghost" size="sm" onClick={handleClick} disabled={busy} className="text-destructive hover:text-destructive">
            {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Trash2 className="mr-1 h-4 w-4" />}
            删除原图
        </Button>
    );
}
