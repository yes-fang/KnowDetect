"use client";

/**
 * 打印页共享外壳（2026-11-17）。
 *
 * 背景：5 个打印入口各自手写「返回 + 打印按钮」和「姓名/日期」页眉，
 * 同一份 A4 版式要改 5 次。这里只收敛「工具条 + 页眉」这两块重复度最高的部分，
 * 正文排版仍由各页面自己决定（试卷/讲义/复习单的版式本来就不同）。
 *
 * print:hidden 由组件内部统一加，页面不用再记得写。
 */

import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface PrintToolbarProps {
    /** 返回链接；不传则不显示返回按钮 */
    backHref?: string;
    backLabel?: string;
    onPrint: () => void;
    printLabel?: string;
    disabled?: boolean;
    /** 中间提示文字，如「今天的 5 个知识点 · 9 道题」 */
    info?: string;
    /** 额外控件（复选、下拉、下载等） */
    children?: React.ReactNode;
    className?: string;
}

export function PrintToolbar({
    backHref,
    backLabel = "返回",
    onPrint,
    printLabel = "打印 / 另存 PDF",
    disabled = false,
    info,
    children,
    className,
}: PrintToolbarProps) {
    return (
        <div className={cn("mb-4 flex flex-wrap items-center justify-between gap-2 print:hidden", className)}>
            {backHref ? (
                <Link href={backHref}>
                    <Button variant="ghost" size="sm">
                        <ArrowLeft className="mr-1.5 h-4 w-4" />
                        {backLabel}
                    </Button>
                </Link>
            ) : (
                <span className="print:hidden" />
            )}
            {info ? <div className="text-xs text-muted-foreground">{info}</div> : null}
            <div className="flex flex-wrap items-center gap-2">
                {children}
                <Button size="sm" onClick={onPrint} disabled={disabled}>
                    <Printer className="mr-1.5 h-4 w-4" />
                    {printLabel}
                </Button>
            </div>
        </div>
    );
}

export interface PrintHeaderProps {
    title: string;
    /** 标题下的说明行（日期、题量、学科等） */
    subtitle?: React.ReactNode;
    /** 页眉信息行左侧，如「姓名：____」 */
    metaLeft?: React.ReactNode;
    /** 页眉信息行右侧，如「日期：…」 */
    metaRight?: React.ReactNode;
    className?: string;
}

export function PrintHeader({ title, subtitle, metaLeft, metaRight, className }: PrintHeaderProps) {
    return (
        <header className={cn("mb-4 border-b pb-3", className)}>
            <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                    <h1 className="text-lg font-bold">{title}</h1>
                    {subtitle ? <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p> : null}
                </div>
                {metaRight ? <p className="whitespace-nowrap text-xs">{metaRight}</p> : null}
            </div>
            {metaLeft ? <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">{metaLeft}</div> : null}
        </header>
    );
}