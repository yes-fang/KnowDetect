import type { LucideIcon } from "lucide-react";
import { BarChart3, BookOpen, BookOpenCheck, CalendarCheck, ClipboardCheck, FileText, Library, ListChecks, Network, PlusCircle } from "lucide-react";
import type { translations } from "@/lib/translations";

/** 导航项 key：对应 translations 中 t.nav 的翻译 key */
export type NavKey = keyof typeof translations.en.nav;

export interface NavItem {
    key: NavKey;
    href: string;
    icon: LucideIcon;
    match: (pathname: string) => boolean;
}

/** 登录、注册与打印页不显示导航 */
export const BARE_PATHS: RegExp[] = [/^\/login/, /^\/register/, /^\/setup/, /^\/onboarding/, /^\/print-preview/, /^\/exams\/[^/]+\/print/, /^\/handouts\/[^/]+\/print/, /^\/review\/print/];

/** 底部导航与顶部导航共用的导航项列表（桌面按此顺序；常用项靠前） */
export const NAV_ITEMS: NavItem[] = [
    { key: "home", href: "/import", icon: PlusCircle, match: (p) => p === "/import" || p === "/" },
    { key: "homework", href: "/homework", icon: ClipboardCheck, match: (p) => p.startsWith("/homework") },
    { key: "importTasks", href: "/import-tasks", icon: ListChecks, match: (p) => p.startsWith("/import-tasks") || p.startsWith("/import-batches") },
    {
        key: "notebooks",
        href: "/notebooks",
        icon: BookOpen,
        match: (p) => p.startsWith("/notebooks") || p.startsWith("/error-items") || p.startsWith("/practice"),
    },
    { key: "review", href: "/review", icon: CalendarCheck, match: (p) => p.startsWith("/review") },
    { key: "exams", href: "/exams", icon: FileText, match: (p) => p.startsWith("/exams") },
    { key: "bank", href: "/bank", icon: Library, match: (p) => p.startsWith("/bank") },
    { key: "stats", href: "/stats", icon: BarChart3, match: (p) => p.startsWith("/stats") || p.startsWith("/tags") },
    { key: "kp", href: "/kp", icon: Network, match: (p) => p.startsWith("/kp") },
    { key: "handouts", href: "/handouts", icon: BookOpenCheck, match: (p) => p.startsWith("/handouts") },
];

/**
 * 侧栏分组（借鉴智能题库的「录题 / 题库与资源 / 工具」三段式）：
 * 录入 → 题库与错题 → 学习与复习。分组只影响导航呈现，路由与权限不变。
 */
export interface NavGroup {
    /** 分组 key：对应 i18n 的 t.navGroup[key] */
    key: "input" | "library" | "study";
    /** 该组的导航项（按顺序） */
    items: NavItem[];
}

const byKey = (key: NavKey): NavItem => NAV_ITEMS.find((item) => item.key === key)!;

export const NAV_GROUPS: NavGroup[] = [
    { key: "input", items: [byKey("home"), byKey("homework"), byKey("importTasks")] },
    { key: "library", items: [byKey("notebooks"), byKey("bank"), byKey("exams")] },
    { key: "study", items: [byKey("review"), byKey("kp"), byKey("handouts"), byKey("stats")] },
];


/** 品牌配置：fork 项目可替换图标路径 */
export const APP_BRAND = { iconSrc: "/icons/icon.png" } as const;

/** 当前路径是否不显示导航 */
export function isBarePath(pathname: string): boolean {
    return BARE_PATHS.some((pattern) => pattern.test(pathname));
}

/** 返回第一个 match 的导航项 key；无匹配返回 null */
export function findActiveNavKey(pathname: string): NavKey | null {
    const item = NAV_ITEMS.find((nav) => nav.match(pathname));
    return item ? item.key : null;
}
