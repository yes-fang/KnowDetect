import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * 知识点级复习：以「知识点」为单位推送复习内容，不逐题刷题。
 *
 * 掌握判定（用户拍板）：连续两次自评「懂了」，且此后该知识点没有新增错题。
 */

export interface KnowledgeRow {
    knowledgePoint: string;
    subjectKey: string | null;
    errorCount: number;
    selfOkStreak: number;
    mastered: boolean;
    lastSelfOkAt: Date | null;
    lastNewErrorAt: Date | null;
    lastReviewedAt: Date | null;
    explainText: string | null;
    explainAt: Date | null;
    // 两轮闭环状态机（2026-12-22）
    stage?: string | null;
    stageDueAt?: Date | null;
    score?: number | null;
    level?: string | null;
}

/** 错题里的 knowledgePoints 是 JSON 字符串数组，容错解析并去重 */
export function parseKnowledgePoints(raw: string | null | undefined): string[] {
    if (!raw) return [];
    try {
        const value: unknown = JSON.parse(raw);
        if (!Array.isArray(value)) return [];
        const out = new Set<string>();
        for (const entry of value) {
            if (typeof entry === "string" && entry.trim().length > 0) out.add(entry.trim());
        }
        return [...out];
    } catch {
        return [];
    }
}

export function computeMastered(streak: number, lastSelfOkAt: Date | null, lastNewErrorAt: Date | null): boolean {
    if (streak < 2 || !lastSelfOkAt) return false;
    if (!lastNewErrorAt) return true;
    // 自评「懂了」之后不能再有新错题，才算掌握
    return lastSelfOkAt.getTime() >= lastNewErrorAt.getTime();
}

/**
 * 从错题聚合出知识点，并把最新状态落到 KnowledgeMastery。
 * 每次进复习页调用一次，保证错题增减后知识点清单与掌握状态跟着变。
 */
export async function syncKnowledgeMastery(userId: string): Promise<void> {
    const [items, subjects, existing] = await Promise.all([
        prisma.errorItem.findMany({
            where: { userId },
            select: { knowledgePoints: true, subjectId: true, createdAt: true },
        }),
        prisma.subject.findMany({ where: { userId }, select: { id: true, subjectKey: true, name: true } }),
        prisma.knowledgeMastery.findMany({ where: { userId } }),
    ]);

    const subjectLabel = new Map(subjects.map((s) => [s.id, s.subjectKey ?? s.name ?? null]));
    const aggregated = new Map<string, { count: number; last: Date | null; subjectKey: string | null }>();

    for (const item of items) {
        const points = parseKnowledgePoints(item.knowledgePoints);
        for (const kp of points) {
            const current = aggregated.get(kp) ?? {
                count: 0,
                last: null as Date | null,
                subjectKey: item.subjectId ? subjectLabel.get(item.subjectId) ?? null : null,
            };
            current.count += 1;
            if (!current.last || item.createdAt > current.last) current.last = item.createdAt;
            aggregated.set(kp, current);
        }
    }

    const known = new Map(existing.map((row) => [row.knowledgePoint, row]));

    // 只有真正变化的知识点才写库。以前每次进页面都逐条 upsert 41 行，
    // 每次写都要 fsync，直接把复习页拖到 7 秒。
    const ops: Prisma.PrismaPromise<unknown>[] = [];
    for (const [knowledgePoint, value] of aggregated) {
        const row = known.get(knowledgePoint);
        const mastered = computeMastered(row?.selfOkStreak ?? 0, row?.lastSelfOkAt ?? null, value.last);
        const sameCount = row?.errorCount === value.count;
        const sameLast = (row?.lastNewErrorAt?.getTime() ?? null) === (value.last?.getTime() ?? null);
        const sameMastered = row?.mastered === mastered;
        if (row && sameCount && sameLast && sameMastered) continue;

        if (row) {
            ops.push(
                prisma.knowledgeMastery.update({
                    where: { id: row.id },
                    data: { subjectKey: value.subjectKey, errorCount: value.count, lastNewErrorAt: value.last, mastered },
                }),
            );
        } else {
            ops.push(
                prisma.knowledgeMastery.create({
                    data: {
                        userId,
                        knowledgePoint,
                        subjectKey: value.subjectKey,
                        errorCount: value.count,
                        lastNewErrorAt: value.last,
                        mastered,
                    },
                }),
            );
        }
    }

    // 错题全被删掉的知识点：移除，避免长期占着推送位
    const stale = existing.filter((row) => !aggregated.has(row.knowledgePoint));
    if (stale.length > 0) {
        ops.push(
            prisma.knowledgeMastery.deleteMany({
                where: { userId, knowledgePoint: { in: stale.map((row) => row.knowledgePoint) } },
            }),
        );
    }

    if (ops.length > 0) {
        await prisma.$transaction(ops);
    }
}

/**
 * 定向刷新：只重算给定的几个知识点（retag 后调用）。
 *
 * 为什么不用 syncKnowledgeMastery：那是全量重建，批量重打标签时会 O(n²)。
 * 这里扫一遍错题（数据量小），只对涉及的 knowledgePoint 做 upsert/delete，
 * errorCount 用真实聚合值，不盲目 +1（M2 交付标准 S6）。
 */
export async function refreshKnowledgePoints(userId: string, knowledgePoints: string[]): Promise<void> {
    const names = [...new Set(knowledgePoints.map((name) => name.trim()).filter(Boolean))];
    if (names.length === 0) return;
    const wanted = new Set(names);

    const [items, subjects, existing] = await Promise.all([
        prisma.errorItem.findMany({
            where: { userId },
            select: { knowledgePoints: true, subjectId: true, createdAt: true },
            // 排序让 subjectKey 聚合确定：同一知识点名若跨学科出现，取最近一条错题的学科（不是随机首条）
            orderBy: { createdAt: "desc" },
        }),
        prisma.subject.findMany({ where: { userId }, select: { id: true, subjectKey: true, name: true } }),
        prisma.knowledgeMastery.findMany({ where: { userId, knowledgePoint: { in: names } } }),
    ]);

    const subjectLabel = new Map(subjects.map((s) => [s.id, s.subjectKey ?? s.name ?? null]));
    const aggregated = new Map<string, { count: number; last: Date | null; subjectKey: string | null }>();
    for (const item of items) {
        for (const kp of parseKnowledgePoints(item.knowledgePoints)) {
            if (!wanted.has(kp)) continue;
            const current = aggregated.get(kp) ?? {
                count: 0,
                last: null as Date | null,
                subjectKey: item.subjectId ? subjectLabel.get(item.subjectId) ?? null : null,
            };
            current.count += 1;
            if (!current.last || item.createdAt > current.last) current.last = item.createdAt;
            aggregated.set(kp, current);
        }
    }

    const known = new Map(existing.map((row) => [row.knowledgePoint, row]));
    const ops: Prisma.PrismaPromise<unknown>[] = [];
    for (const name of names) {
        const value = aggregated.get(name);
        const row = known.get(name);
        if (!value || value.count === 0) {
            // 该知识点下已经没有错题：删掉，避免幽灵知识点占推送位
            if (row) ops.push(prisma.knowledgeMastery.delete({ where: { id: row.id } }));
            continue;
        }
        const mastered = computeMastered(row?.selfOkStreak ?? 0, row?.lastSelfOkAt ?? null, value.last);
        if (row) {
            ops.push(
                prisma.knowledgeMastery.update({
                    where: { id: row.id },
                    data: { subjectKey: value.subjectKey, errorCount: value.count, lastNewErrorAt: value.last, mastered },
                }),
            );
        } else {
            ops.push(
                prisma.knowledgeMastery.create({
                    data: {
                        userId,
                        knowledgePoint: name,
                        subjectKey: value.subjectKey,
                        errorCount: value.count,
                        lastNewErrorAt: value.last,
                        mastered,
                    },
                }),
            );
        }
    }
    if (ops.length > 0) await prisma.$transaction(ops);
}

/**
 * 给所有有错题的用户同步一次知识点状态。每日凌晨由定时任务调用。
 * 返回同步了哪些用户、共多少个知识点，便于任务日志核对。
 */
export async function syncAllUsers(): Promise<{ users: number; points: number }> {
    const owners = await prisma.errorItem.findMany({ select: { userId: true }, distinct: ["userId"] });
    let points = 0;
    for (const { userId } of owners) {
        await syncKnowledgeMastery(userId);
        points += await prisma.knowledgeMastery.count({ where: { userId } });
    }
    return { users: owners.length, points };
}

export interface KnowledgeOverview {
    /** 全部知识点（未掌握在前） */
    items: KnowledgeRow[];
    /** 今日推送（未掌握里排最前的 N 个） */
    today: KnowledgeRow[];
    stats: { total: number; mastered: number; pending: number };
}

/**
 * 读取复习概览。
 *
 * 性能约定（用户要求）：页面读取**不做**全量重算写库，知识点状态由每天凌晨的定时任务
 * 统一同步（见 syncAllUsers）。只有表里一条都没有（首次使用、或换账号）时才同步一次兜底，
 * 否则新用户进来会看到空白。
 */
/** CST（UTC+8）当天零点的时间戳毫秒 */
const CST_OFFSET_MS = 8 * 3600_000;
const DAY_MS = 86_400_000;

/** 知识点冷却天数：前几天复习过的先不排，优先没做过的（用户 2026-11-16 拍板 5 天） */
export const REVIEW_COOLDOWN_DAYS = 5;

/** 该时间戳是否落在「昨天」（按 CST 自然日） */
export function isYesterdayCst(timestamp: number, nowMs: number): boolean {
    const startOfToday = Math.floor((nowMs + CST_OFFSET_MS) / DAY_MS) * DAY_MS - CST_OFFSET_MS;
    const startOfYesterday = startOfToday - DAY_MS;
    return timestamp >= startOfYesterday && timestamp < startOfToday;
}

/**
 * 该时间戳是否落在「最近 N 天」内（按 CST 自然日，含今天）。
 *
 * 用于复习冷却：孩子前几天刚做过的知识点，先不要急着再排进来。
 * 例：reviewedAt 落在今天、昨天……今天往前数第 (days-1) 天，都算在冷却期内。
 */
export function isWithinRecentDaysCst(timestamp: number, nowMs: number, days: number): boolean {
    if (days <= 0) return false;
    const startOfToday = startOfTodayCst(nowMs);
    const windowStart = startOfToday - (days - 1) * DAY_MS;
    return timestamp >= windowStart;
}

/** CST 当天零点 */
function startOfTodayCst(nowMs: number): number {
    return Math.floor((nowMs + CST_OFFSET_MS) / DAY_MS) * DAY_MS - CST_OFFSET_MS;
}

/**
 * 从历史复习单里解析「出过的题」：题目指纹 → 最近一次出现时间（毫秒）。
 *
 * 用途：题目级冷却——近期出过的题先不急着再出，错题池里的题全部轮过一遍后才重复。
 * 只读最近 60 份复习单（足够覆盖 5 天冷却窗口），避免数据量增大后拖慢复习页。
 */
export async function getRecentlyShownFingerprints(userId: string): Promise<Map<string, number>> {
    const sheets = await prisma.reviewSheet.findMany({
        where: { userId },
        select: { resultsJson: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 60,
    });
    const shown = new Map<string, number>();
    for (const sheet of sheets) {
        let parsed: unknown;
        try {
            parsed = JSON.parse(sheet.resultsJson || "[]");
        } catch {
            continue;
        }
        if (!Array.isArray(parsed)) continue;
        const shownAt = sheet.createdAt.getTime();
        for (const entry of parsed) {
            const text = (entry as { questionText?: unknown })?.questionText;
            if (typeof text !== "string") continue;
            const fingerprint = questionFingerprint(text);
            if (!fingerprint) continue;
            const previous = shown.get(fingerprint);
            if (previous === undefined || shownAt > previous) shown.set(fingerprint, shownAt);
        }
    }
    return shown;
}

export async function getKnowledgeOverview(userId: string, dailyQuota: number): Promise<KnowledgeOverview> {
    let rows = await prisma.knowledgeMastery.findMany({
        where: { userId },
        orderBy: [{ lastReviewedAt: "asc" }, { mastered: "asc" }, { errorCount: "desc" }],
    });
    if (rows.length === 0) {
        await syncKnowledgeMastery(userId);
        rows = await prisma.knowledgeMastery.findMany({
            where: { userId },
            orderBy: [{ lastReviewedAt: "asc" }, { mastered: "asc" }, { errorCount: "desc" }],
        });
    }

    const items: KnowledgeRow[] = rows.map((row) => ({
        knowledgePoint: row.knowledgePoint,
        subjectKey: row.subjectKey,
        errorCount: row.errorCount,
        selfOkStreak: row.selfOkStreak,
        mastered: row.mastered,
        lastSelfOkAt: row.lastSelfOkAt,
        lastNewErrorAt: row.lastNewErrorAt,
        lastReviewedAt: row.lastReviewedAt,
        explainText: row.explainText,
        explainAt: row.explainAt,
        stage: row.stage ?? null,
        stageDueAt: row.stageDueAt ?? null,
        score: row.score ?? null,
        level: row.level ?? null,
    }));

    // 只排「还有错题」的知识点：错题删掉后 KnowledgeMastery 不会自动清，
    // 不筛的话队列里会排进 0 道题的幽灵知识点，打印单上直接消失（踩过：5 个知识点只印出 2 个）。
    const liveItems = await prisma.errorItem.findMany({
        where: { userId },
        select: { knowledgePoints: true, questionText: true },
    });
    const liveKnowledgePoints = new Set<string>();
    // 每个知识点下真实的题干指纹：用来保证「今天排的知识点各有一道不重复的题」。
    // 踩过：一道题同时挂「把字句被字句」和「句式转换」两个知识点，跨知识点去重后
    // 后者一道题都没有，打印单上直接少一个板块（5 个知识点只印出 4 个）。
    const fingerprintsByPoint = new Map<string, string[]>();
    for (const item of liveItems) {
        const fingerprint = questionFingerprint(item.questionText);
        for (const point of parseKnowledgePoints(item.knowledgePoints)) {
            liveKnowledgePoints.add(point);
            if (!fingerprint) continue;
            const list = fingerprintsByPoint.get(point) ?? [];
            if (!list.includes(fingerprint)) list.push(fingerprint);
            fingerprintsByPoint.set(point, list);
        }
    }

    // 【用户 2026-11-15 明确要求】不要连续两天安排同一个知识点。
    // 【用户 2026-11-16 追加】冷却期扩到 5 天；且「错题池里近期没出过的题」优先，全部轮过一遍才重复。
    // 依据 KnowledgeMastery.lastReviewedAt（孩子提交复习反馈/批改复习单时写入）
    // 与 ReviewSheet.resultsJson（复习单里实际出过的题）。
    const nowMs = Date.now();
    const shownMap = await getRecentlyShownFingerprints(userId);
    const recentlyShown = new Set<string>();
    for (const [fingerprint, shownAt] of shownMap) {
        if (isWithinRecentDaysCst(shownAt, nowMs, REVIEW_COOLDOWN_DAYS)) recentlyShown.add(fingerprint);
    }

    // 可排 = 未掌握 + 还有错题 + 不在知识点冷却期（5 天内复习过的先不排）
    const eligible = items.filter((row) => {
        if (row.mastered) return false;
        if (!liveKnowledgePoints.has(row.knowledgePoint)) return false;
        if (row.lastReviewedAt && isWithinRecentDaysCst(row.lastReviewedAt.getTime(), nowMs, REVIEW_COOLDOWN_DAYS)) return false;
        return true;
    });

    // 优先「从没复习过」的知识点（lastReviewedAt 为空）；全部复习过一轮后，再轮冷却期外的。
    const tierA = eligible.filter((row) => !row.lastReviewedAt);
    const tierB = eligible.filter((row) => row.lastReviewedAt);
    const quota = Math.max(1, dailyQuota);
    const dayIndex = Math.floor((nowMs + 8 * 3600 * 1000) / 86_400_000);
    /** 用「当天序号 × 配额」错位，保证每天换一批；列表本身已按最久没做优先 */
    const rotate = (list: KnowledgeRow[]) => {
        if (list.length <= quota) return list;
        const shift = (dayIndex * quota) % list.length;
        return [...list.slice(shift), ...list.slice(0, shift)];
    };
    const ordered = [...rotate(tierA), ...rotate(tierB)];

    // 第一轮：只挑「近期没出过、且今天没被前面知识点占用」的题，优先满足「错题池轮遍」
    const usedFingerprints = new Set<string>();
    const today: KnowledgeRow[] = [];
    for (const row of ordered) {
        if (today.length >= quota) break;
        const fingerprints = fingerprintsByPoint.get(row.knowledgePoint) ?? [];
        const fresh = fingerprints.filter((fingerprint) => !recentlyShown.has(fingerprint) && !usedFingerprints.has(fingerprint));
        if (fresh.length === 0) continue;
        fresh.forEach((fingerprint) => usedFingerprints.add(fingerprint));
        today.push(row);
    }
    // 兜底：可排的点不够（错题池都轮遍了），才允许重复近期题，避免复习单空着
    if (today.length < quota) {
        for (const row of ordered) {
            if (today.length >= quota) break;
            if (today.some((picked) => picked.knowledgePoint === row.knowledgePoint)) continue;
            const fingerprints = fingerprintsByPoint.get(row.knowledgePoint) ?? [];
            const fresh = fingerprints.filter((fingerprint) => !usedFingerprints.has(fingerprint));
            if (fresh.length === 0) continue;
            fresh.forEach((fingerprint) => usedFingerprints.add(fingerprint));
            today.push(row);
        }
    }
    return {
        items,
        today,
        // 已掌握要按 mastered 字段数，不能用 total - pending：
        // pending 会剔掉「无错题」「冷却期内复习过」的知识点，减出来的差会被误算成已掌握（踩过：显示已掌握 47，实际只有 1）。
        stats: { total: items.length, mastered: items.filter((row) => row.mastered).length, pending: eligible.length },
    };
}

export interface KnowledgeExample {
    id: string;
    shortId: string | null;
    questionText: string | null;
    answerText: string | null;
    wrongAnswerText: string | null;
    questionType: string | null;
    figureSvg: string | null;
    figureImageUrl: string | null;
    figuresJson?: string | null;
    figureScale?: number | null;
    figureAlign?: string | null;
    originalImageUrl?: string | null;
}

/** 题干只有「第23题」这种（AI 只抓到题号、内容在原图里）的题排后面 */
function sortExamples(list: KnowledgeExample[]): KnowledgeExample[] {
    const hasRealText = (item: KnowledgeExample) => (item.questionText ?? "").trim().length >= 10;
    return [...list.filter(hasRealText), ...list.filter((item) => !hasRealText(item))];
}

/**
 * 一次查出全部错题并按知识点分组，供「典型错题」使用。
 * 以前每个知识点各查一遍全表（还带原图 data URL），5 个知识点 = 5 次大查询，
 * 是复习页慢的主因之一。
 */
/**
 * 题干指纹：优先用「数字集合」——同一道题无论写成 $23\times11$、23×11 还是 23 × 11，
 * 数字集合完全一致；LaTeX 写法差异不会影响比对。
 * 数字不足 5 个时退回文本归一化（去 LaTeX、标点、题号）。
 */
export function questionFingerprint(text: string | null | undefined): string {
    const raw = text ?? "";
    const nums = (raw.match(/\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n)));
    if (nums.length >= 5) return `N:${[...nums].sort().join(",")}`;
    return `T:${raw
        .replace(/\\[a-zA-Z]+/g, "")      // 	imes \quad rac 等命令
        .replace(/[$_{}^\\]/g, "")       // LaTeX 符号
        .replace(/\s+/g, "")
        .replace(/[，。、；：？！,.;:?!（）()【】\[\]"'“”‘’]/g, "")
        .replace(/^(第?\d+题|\d+[.．、])/g, "")
        .slice(0, 200)}`;
}

export async function getKnowledgeExamplesBatch(
    userId: string,
    knowledgePoints: string[],
    perPoint = 2,
    options: { withOriginalImage?: boolean } = {},
): Promise<Map<string, KnowledgeExample[]>> {
    const result = new Map<string, KnowledgeExample[]>();
    if (knowledgePoints.length === 0) return result;

    const items = await prisma.errorItem.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        select: {
            id: true,
            shortId: true,
            questionText: true,
            answerText: true,
            wrongAnswerText: true,
            knowledgePoints: true,
            questionType: true,
            figureSvg: true,
            figureImageUrl: true,
            figuresJson: true,
            figureScale: true,
            figureAlign: true,
            ...(options.withOriginalImage ? { originalImageUrl: true } : {}),
        },
    });

    const wanted = new Set(knowledgePoints);
    // 【2026-11-17】归属顺序必须与「今日知识点顺序」一致：
    // 复习页按选取顺序为每个知识点预留指纹，若这里按题干标签数组顺序归属，
    // 同一道多标签题会被「后选中的知识点」抢走，导致先选中的知识点屏幕上有点、
    // 出题时 0 道，打印页再把空知识点过滤掉 → 屏幕 8 个、打印 7 个。
    const kpOrder = new Map(knowledgePoints.map((kp, index) => [kp, index]));
    const grouped = new Map<string, KnowledgeExample[]>();
    for (const item of items) {
        // 一道题只归「今日知识点里序号最靠前的一个」，与概览选取顺序对齐。
        // 其余知识点在题目上以标签形式展示（见 review/print 的 knowledgePoints 标注）。
        const kp = parseKnowledgePoints(item.knowledgePoints)
            .filter((point) => wanted.has(point))
            .sort((a, b) => (kpOrder.get(a) ?? 0) - (kpOrder.get(b) ?? 0))[0];
        if (!kp) continue;
        const list = grouped.get(kp) ?? [];
        const fp = questionFingerprint(item.questionText);
        if (fp && list.some((existing) => questionFingerprint(existing.questionText) === fp)) continue;
        list.push(item as KnowledgeExample);
        grouped.set(kp, list);
    }
    // 跨知识点全局去重：一道错题常挂多个知识点标签（如「多音字」+「字词复习」），
    // 如果每个知识点各抽一次，同一道题会在复习单上出现两三遍。
    const used = new Set<string>();
    // 【2026-11-16 用户追加】错题池轮遍再重复：近期复习单里出过的题排到后面，先把没出过的题轮一遍。
    const shownMap = await getRecentlyShownFingerprints(userId);
    const nowMs = Date.now();
    const recentlyShown = new Set<string>();
    for (const [fingerprint, shownAt] of shownMap) {
        if (isWithinRecentDaysCst(shownAt, nowMs, REVIEW_COOLDOWN_DAYS)) recentlyShown.add(fingerprint);
    }
    for (const kp of knowledgePoints) {
        const list = grouped.get(kp) ?? [];
        const ordered = sortExamples(list);
        const fresh = ordered.filter((item) => {
            const fp = questionFingerprint(item.questionText);
            return !fp || !recentlyShown.has(fp);
        });
        const stale = ordered.filter((item) => {
            const fp = questionFingerprint(item.questionText);
            return !!fp && recentlyShown.has(fp);
        });
        const picked: KnowledgeExample[] = [];
        for (const item of [...fresh, ...stale]) {
            if (picked.length >= perPoint) break;
            const fp = questionFingerprint(item.questionText);
            if (fp && used.has(fp)) continue;
            if (fp) used.add(fp);
            picked.push(item);
        }
        result.set(kp, picked);
    }
    return result;
}

/** 单个知识点的典型错题（内部复用批量版本，避免重复写查询） */
export async function getKnowledgeExamples(
    userId: string,
    knowledgePoint: string,
    limit = 3,
    options: { withOriginalImage?: boolean } = {},
): Promise<KnowledgeExample[]> {
    const map = await getKnowledgeExamplesBatch(userId, [knowledgePoint], limit, options);
    return map.get(knowledgePoint) ?? [];
}
