"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import { toast } from "@/lib/feedback";

interface ShortIdBadgeProps {
    shortId?: string | null;
    className?: string;
}

/** 复制文本到剪贴板：安全上下文用 Clipboard API，否则回退到隐藏 textarea + execCommand（HTTP 内网也能用） */
async function copyToClipboard(text: string): Promise<boolean> {
    try {
        if (typeof navigator !== "undefined" && navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch {
        // 落到下面的回退方案
    }
    try {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.top = "-1000px";
        textarea.style.left = "-1000px";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.focus();
        textarea.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(textarea);
        return ok;
    } catch {
        return false;
    }
}

/** 显示题目短 ID，点击复制 */
export function ShortIdBadge({ shortId, className = "" }: ShortIdBadgeProps) {
    const { t } = useLanguage();
    const [copied, setCopied] = useState(false);

    if (!shortId) return null;

    const handleCopy = async (event: React.MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        const ok = await copyToClipboard(shortId);
        if (ok) {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
            toast.success(t.shortId.copied);
        } else {
            // 极端情况下浏览器阻止了写剪贴板：明确告诉用户手动复制，而不是静默失败
            toast.error(`${t.shortId.copy}失败，请手动复制：${shortId}`);
        }
    };

    return (
        <button
            type="button"
            onClick={handleCopy}
            title={copied ? t.shortId.copied : t.shortId.copy}
            className={`inline-flex items-center gap-1 rounded-md border bg-muted/50 px-2 py-0.5 font-mono text-xs text-muted-foreground hover:text-foreground transition-colors ${className}`}
        >
            <span>{t.shortId.label}</span>
            <span className="font-semibold text-foreground">{shortId}</span>
            {copied ? <Check className="h-3 w-3 text-green-600" /> : <Copy className="h-3 w-3" />}
        </button>
    );
}