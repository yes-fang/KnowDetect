"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { LayoutDashboard, LogOut, Menu, X } from "lucide-react";
import { EulaUpgradeDialog } from "@/components/eula/eula-upgrade-dialog";
import { ImportTasksIndicator } from "@/components/import-tasks/import-tasks-indicator";
import { ImportTasksNavBadge } from "@/components/import-tasks/import-tasks-nav-badge";
import { SettingsDialog } from "@/components/settings-dialog";
import { TelemetryNoticeBanner } from "@/components/telemetry-notice-banner";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { APP_BRAND, NAV_GROUPS, isBarePath } from "@/lib/app-navigation";
import { useEulaGate } from "@/lib/hooks/use-eula-gate";
import { usePageTelemetry } from "@/lib/hooks/use-page-telemetry";
import { useSetupRedirect } from "@/lib/hooks/use-setup-redirect";
import { useOnboardingRedirect } from "@/lib/hooks/use-onboarding-redirect";
import { cn } from "@/lib/utils";

/**
 * 全局导航外壳：
 * - 桌面：左侧固定导航栏（220px）+ 右侧内容
 * - 手机：顶部标题栏 + 抽屉式侧栏（与桌面同一套导航项）
 * 导航项顺序就是 NAV_ITEMS 的顺序：录入错题 / 批改作业 / 错题本 / 复习 / 试卷 / 题库 / 统计 / 知识网
 */
export function AppShell({ children }: { children: React.ReactNode }) {
    const pathname = usePathname() || "/";
    const [drawerOpen, setDrawerOpen] = useState(false);
    const { t } = useLanguage();
    const { data: session, status } = useSession();
    const isAdmin = session?.user?.role === "admin";
    const isBare = isBarePath(pathname);
    useSetupRedirect(isAdmin && !isBare);
    useOnboardingRedirect(status === "authenticated" && !isBare);
    usePageTelemetry(pathname, status === "authenticated");
    // 协议升级后管理员必须重新同意；/setup 等无导航页面同样拦截，普通用户不受影响
    const eulaGate = useEulaGate(isAdmin && status === "authenticated");
    const gate = eulaGate.pending && eulaGate.status
        ? <EulaUpgradeDialog status={eulaGate.status} onAccept={eulaGate.accept} />
        : null;

    if (isBare || status === "unauthenticated") {
        return <>{children}{gate}</>;
    }

    const userName = session?.user?.name || session?.user?.email || "";

    /** 导航项（桌面侧栏与移动抽屉共用） */
    const navList = (
        <nav className="flex flex-col gap-3 px-2 pb-2">
            {isAdmin && (
                <Link
                    href="/admin"
                    onClick={() => setDrawerOpen(false)}
                    className={cn(
                        "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                        pathname.startsWith("/admin")
                            ? "bg-accent text-accent-foreground"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    )}
                    aria-current={pathname.startsWith("/admin") ? "page" : undefined}
                >
                    <LayoutDashboard className="h-4 w-4 shrink-0" />
                    <span className="truncate">工作台</span>
                </Link>
            )}
            {NAV_GROUPS.map((group) => (
                <div key={group.key}>
                    <p className="px-3 pb-1 pt-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground/70">
                        {t.navGroup[group.key]}
                    </p>
                    <div className="flex flex-col gap-0.5">
                        {group.items.map((item) => {
                            const active = item.match(pathname);
                            const Icon = item.icon;
                            return (
                                <Link
                                    key={item.key}
                                    href={item.href}
                                    onClick={() => setDrawerOpen(false)}
                                    className={cn(
                                        "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                                        active
                                            ? "bg-accent text-accent-foreground"
                                            : "text-muted-foreground hover:bg-muted hover:text-foreground"
                                    )}
                                    aria-current={active ? "page" : undefined}
                                >
                                    <Icon className="h-4 w-4 shrink-0" />
                                    <span className="truncate">{t.nav[item.key]}</span>
                                    {item.key === "importTasks" && <ImportTasksNavBadge />}
                                </Link>
                            );
                        })}
                    </div>
                </div>
            ))}
        </nav>
    );

    /** 底部操作区（识别任务 / 主题 / 设置 / 管理员 / 退出） */
    const actionArea = (
        <div className="border-t px-2 py-2">
            <div className="flex items-center justify-between gap-1 px-1 py-1">
                {/* 识别任务入口只在侧栏导航项上保留一处（手机顶栏仍保留图标入口） */}
                <div className="flex items-center gap-0.5">
                    <ThemeToggle />
                    <SettingsDialog />
                    <Button
                        variant="ghost"
                        size="icon"
                        className="rounded-full text-muted-foreground hover:text-destructive"
                        onClick={() => signOut({ callbackUrl: "/login" })}
                        title={t.app.logout}
                    >
                        <LogOut className="h-5 w-5" />
                    </Button>
                </div>
            </div>
            {userName && (
                <div className="flex items-center gap-2 px-2 pb-1 pt-1.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                        {userName.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">{userName}</span>
                </div>
            )}
        </div>
    );

    const brand = (
        <Link href={isAdmin ? "/admin" : "/import"} className="flex items-center gap-2 px-4 py-4" onClick={() => setDrawerOpen(false)}>
            <Image src={APP_BRAND.iconSrc} alt="" width={32} height={32} className="rounded-lg" priority unoptimized />
            <span className="text-base font-semibold tracking-tight">{t.pageTitle.base}</span>
        </Link>
    );

    return (
        <div className="min-h-screen md:grid md:grid-cols-[220px_minmax(0,1fr)]">
            {/* 桌面侧栏 */}
            <aside className="hidden border-r bg-card/40 md:sticky md:top-0 md:flex md:h-screen md:flex-col print:hidden">
                {brand}
                <div className="min-h-0 flex-1 overflow-y-auto pb-2">{navList}</div>
                {actionArea}
            </aside>

            <div className="flex min-h-screen min-w-0 flex-col">
                {/* 手机顶栏 */}
                <header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b bg-card/80 px-3 backdrop-blur-md supports-[backdrop-filter]:bg-card/70 md:hidden print:hidden">
                    <Button
                        variant="ghost"
                        size="icon"
                        className="rounded-full"
                        onClick={() => setDrawerOpen(true)}
                        aria-label="菜单"
                    >
                        <Menu className="h-5 w-5" />
                    </Button>
                    <Link href={isAdmin ? "/admin" : "/import"} className="flex min-w-0 items-center gap-2">
                        <Image src={APP_BRAND.iconSrc} alt="" width={26} height={26} className="rounded-md" priority unoptimized />
                        <span className="truncate text-sm font-semibold">{t.pageTitle.base}</span>
                    </Link>
                    <div className="ml-auto flex items-center gap-0.5">
                        <ImportTasksIndicator />
                        <ThemeToggle />
                    </div>
                </header>

                <TelemetryNoticeBanner enabled={isAdmin && status === "authenticated" && !eulaGate.pending} />
                <main className="min-w-0 flex-1">{children}</main>
            </div>

            {gate}

            {/* 手机抽屉 */}
            <div className={cn("fixed inset-0 z-50 md:hidden print:hidden", drawerOpen ? "" : "pointer-events-none")}>
                <div
                    className={cn(
                        "absolute inset-0 bg-black/40 transition-opacity",
                        drawerOpen ? "opacity-100" : "opacity-0"
                    )}
                    onClick={() => setDrawerOpen(false)}
                    aria-hidden
                />
                <aside
                    className={cn(
                        "absolute inset-y-0 left-0 flex w-64 max-w-[80vw] flex-col bg-card shadow-xl transition-transform duration-200",
                        drawerOpen ? "translate-x-0" : "-translate-x-full"
                    )}
                >
                    <div className="flex items-center justify-between pr-2">
                        {brand}
                        <Button variant="ghost" size="icon" className="rounded-full" onClick={() => setDrawerOpen(false)} aria-label="关闭">
                            <X className="h-5 w-5" />
                        </Button>
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto pb-2">{navList}</div>
                    {actionArea}
                </aside>
            </div>
        </div>
    );
}