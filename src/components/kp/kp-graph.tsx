"use client";

/**
 * 知识网 · 网状图谱（神经元式连接）
 * 纯 SVG + 自实现力导向布局（无第三方依赖）
 *
 * 设计要点：
 *  - 每个学科一张独立知识网（由页面按学科取数）
 *  - 尺寸/颜色只由「本节点错题数」决定：≥3 深红 / 1-2 橙 / 0 灰
 *  - 球与球强制避让（≥26px）、标签贪心避让，保证看得清
 *  - 默认「只看重点」：有错题的节点 + 祖先链 + 一跳先修邻居
 *  - 点击节点交给页面（右侧上：知识点 / 下：错题集合）
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Maximize2, Minus, Network, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

export interface GraphNode {
    id: string;
    name: string;
    subject: string;
    code: string | null;
    itemCount: number;
    rollup: number;
    rollupNodes: number;
    depth: number;
    pathNames: string[];
    prereqNames: string[];
    topType: { code: string; name: string; count: number } | null;
}

export interface GraphEdge {
    a: string;
    b: string;
    kind: "parent" | "prereq";
}

const LABEL_FONT = 12;
const MAX_LABEL_CHARS = 9;

interface Placed {
    node: GraphNode;
    x: number;
    y: number;
    r: number;
    fill: string;
    hot: boolean;
    showLabel: boolean;
    labelLines: string[];
    degree: number;
}

function labelLines(name: string) {
    if (name.length <= MAX_LABEL_CHARS) return [name];
    const first = name.slice(0, MAX_LABEL_CHARS);
    const rest = name.slice(MAX_LABEL_CHARS);
    return [first, rest.length > MAX_LABEL_CHARS ? `${rest.slice(0, MAX_LABEL_CHARS)}…` : rest];
}

/** 重点视图：有错题的节点 + 祖先链 + 一跳先修邻居 */
function focusSubset(nodes: GraphNode[], edges: GraphEdge[]) {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const keep = new Set<string>();
    const parentOf = new Map<string, string>();
    for (const edge of edges) if (edge.kind === "parent") parentOf.set(edge.b, edge.a);

    for (const node of nodes) {
        if (node.itemCount <= 0) continue;
        keep.add(node.id);
        let cursor = parentOf.get(node.id);
        let guard = 0;
        while (cursor && guard++ < 12) {
            keep.add(cursor);
            cursor = parentOf.get(cursor);
        }
    }
    for (const edge of edges) {
        if (edge.kind !== "prereq") continue;
        if (keep.has(edge.b) && byId.has(edge.a)) keep.add(edge.a);
        if (keep.has(edge.a) && byId.has(edge.b)) keep.add(edge.b);
    }
    return {
        nodes: nodes.filter((node) => keep.has(node.id)),
        edges: edges.filter((edge) => keep.has(edge.a) && keep.has(edge.b)),
    };
}

function buildLayout(nodes: GraphNode[], edges: GraphEdge[]) {
    const index = new Map<string, number>();
    nodes.forEach((node, i) => index.set(node.id, i));

    const n = nodes.length;
    const px = new Float64Array(n);
    const py = new Float64Array(n);
    const vx = new Float64Array(n);
    const vy = new Float64Array(n);

    const childCount = new Map<string, number>();
    const degree = new Map<string, number>();
    for (const edge of edges) {
        degree.set(edge.a, (degree.get(edge.a) ?? 0) + 1);
        degree.set(edge.b, (degree.get(edge.b) ?? 0) + 1);
        if (edge.kind === "parent") childCount.set(edge.a, (childCount.get(edge.a) ?? 0) + 1);
    }

    const maxItems = Math.max(1, ...nodes.map((node) => node.itemCount));
    const radiusOf = (node: GraphNode) => {
        if (node.itemCount > 0) return 8 + 18 * Math.sqrt(node.itemCount / maxItems);
        return Math.min(11, 5 + 1.9 * Math.sqrt(childCount.get(node.id) ?? 0));
    };

    // 初始：黄金角散开（单学科围绕中心）
    for (let i = 0; i < n; i++) {
        const angle = i * 2.399963;
        const radius = 90 + 22 * Math.sqrt(i);
        px[i] = Math.cos(angle) * radius;
        py[i] = Math.sin(angle) * radius;
    }

    const links: { s: number; t: number; len: number; w: number; kind: GraphEdge["kind"] }[] = [];
    for (const edge of edges) {
        const s = index.get(edge.a);
        const t = index.get(edge.b);
        if (s === undefined || t === undefined) continue;
        links.push({
            s,
            t,
            len: edge.kind === "prereq" ? 132 : 78,
            w: edge.kind === "prereq" ? 0.9 : 1.6,
            kind: edge.kind,
        });
    }

    const ITER = 520;
    for (let it = 0; it < ITER; it++) {
        const cooling = 1 - it / ITER;

        // 斥力：按半径算安全距离，保证球不挨着
        for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                let dx = px[i] - px[j];
                let dy = py[i] - py[j];
                let d2 = dx * dx + dy * dy;
                if (d2 < 0.01) {
                    dx = (Math.random() - 0.5) * 0.8;
                    dy = (Math.random() - 0.5) * 0.8;
                    d2 = dx * dx + dy * dy;
                }
                const d = Math.sqrt(d2);
                const reach = Math.max(40, radiusOf(nodes[i]) + radiusOf(nodes[j]) + 34);
                const f = Math.min((reach * reach * 2.6) / d2, 18);
                const ux = dx / d;
                const uy = dy / d;
                vx[i] += ux * f;
                vy[i] += uy * f;
                vx[j] -= ux * f;
                vy[j] -= uy * f;
            }
        }

        for (const link of links) {
            const dx = px[link.t] - px[link.s];
            const dy = py[link.t] - py[link.s];
            const d = Math.hypot(dx, dy) || 0.01;
            const f = (d - link.len) * 0.04 * link.w;
            const ux = dx / d;
            const uy = dy / d;
            vx[link.s] += ux * f;
            vy[link.s] += uy * f;
            vx[link.t] -= ux * f;
            vy[link.t] -= uy * f;
        }

        for (let i = 0; i < n; i++) {
            vx[i] -= px[i] * 0.0022;
            vy[i] -= py[i] * 0.0022;
            vx[i] *= 0.85;
            vy[i] *= 0.85;
            px[i] += vx[i] * cooling;
            py[i] += vy[i] * cooling;
        }
    }

    const placed: Placed[] = nodes.map((node, i) => {
        const r = radiusOf(node);
        const t = Math.min(1, Math.sqrt(node.itemCount / maxItems));
        const light = node.itemCount >= 3 ? 34 + 6 * (1 - t) : 52;
        const fill =
            node.itemCount >= 3
                ? `hsl(0 78% ${light}%)`
                : node.itemCount > 0
                  ? "hsl(32 92% 52%)"
                  : "var(--muted)";
        return {
            node,
            x: px[i],
            y: py[i],
            r,
            fill,
            hot: node.itemCount > 0,
            showLabel: false,
            labelLines: labelLines(node.name),
            degree: degree.get(node.id) ?? 0,
        };
    });

    // 硬避让：球与球至少留 26px
    for (let pass = 0; pass < 140; pass++) {
        let moved = false;
        for (let i = 0; i < placed.length; i++) {
            for (let j = i + 1; j < placed.length; j++) {
                const a = placed[i];
                const b = placed[j];
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const d = Math.hypot(dx, dy) || 0.01;
                const min = a.r + b.r + 26;
                if (d < min) {
                    const push = ((min - d) / d) * 0.5;
                    a.x -= dx * push;
                    a.y -= dy * push;
                    b.x += dx * push;
                    b.y += dy * push;
                    moved = true;
                }
            }
        }
        if (!moved) break;
    }

    // 横向拉宽，贴合宽画布
    {
        const xsNow = placed.map((p) => p.x);
        const ysNow = placed.map((p) => p.y);
        const wNow = Math.max(...xsNow) - Math.min(...xsNow) || 1;
        const hNow = Math.max(...ysNow) - Math.min(...ysNow) || 1;
        const target = 1.55;
        if (wNow / hNow < target) {
            const k = Math.min(2.1, (hNow * target) / wNow);
            for (const p of placed) p.x *= k;
        }
    }

    // 标签避让（球体 + 已放标签都是障碍）
    const obstacles = placed.map((p) => ({ x0: p.x - p.r, y0: p.y - p.r, x1: p.x + p.r, y1: p.y + p.r }));
    const overlap = (box: { x0: number; y0: number; x1: number; y1: number }) =>
        obstacles.some((o) => box.x0 < o.x1 && box.x1 > o.x0 && box.y0 < o.y1 && box.y1 > o.y0);

    const order = [...placed].sort(
        (a, b) => b.node.itemCount - a.node.itemCount || b.degree - a.degree || b.node.rollup - a.node.rollup
    );
    for (const p of order) {
        const longest = Math.max(...p.labelLines.map((line) => line.length));
        const width = longest * (LABEL_FONT + 0.6) + 8;
        const height = p.labelLines.length * (LABEL_FONT + 2) + 4;
        const box = { x0: p.x - width / 2, y0: p.y + p.r + 4, x1: p.x + width / 2, y1: p.y + p.r + 4 + height };
        if (overlap(box)) continue;
        p.showLabel = true;
        obstacles.push(box);
    }

    const xs = placed.map((p) => p.x);
    const ys = placed.map((p) => p.y);
    const pad = 92;
    const minX = Math.min(...xs) - pad;
    const minY = Math.min(...ys) - pad;
    const width = Math.max(...xs) + pad - minX;
    const height = Math.max(...ys) + pad - minY;

    return { placed, links, box: { x: minX, y: minY, w: width, h: height } };
}

interface KpGraphProps {
    nodes: GraphNode[];
    edges: GraphEdge[];
    loading?: boolean;
    selectedId: string | null;
    onSelect: (node: GraphNode | null) => void;
}

export function KpGraph({ nodes, edges, loading, selectedId, onSelect }: KpGraphProps) {
    const svgRef = useRef<SVGSVGElement | null>(null);
    const gRef = useRef<SVGGElement | null>(null);
    const drag = useRef<{ active: boolean; x: number; y: number }>({ active: false, x: 0, y: 0 });
    const [hovered, setHovered] = useState<string | null>(null);
    const [focusOnly, setFocusOnly] = useState(true);

    // 该学科没有任何错题时，重点视图会过滤成空——自动回退到完整知识网
    const hasErrors = useMemo(() => nodes.some((node) => node.itemCount > 0), [nodes]);
    const effectiveFocus = focusOnly && hasErrors;

    const subset = useMemo(
        () => (effectiveFocus ? focusSubset(nodes, edges) : { nodes, edges }),
        [nodes, edges, effectiveFocus]
    );

    const layout = useMemo(
        () => (subset.nodes.length ? buildLayout(subset.nodes, subset.edges) : null),
        [subset]
    );

    const neighbors = useMemo(() => {
        const map = new Map<string, Set<string>>();
        for (const edge of subset.edges) {
            if (!map.has(edge.a)) map.set(edge.a, new Set());
            if (!map.has(edge.b)) map.set(edge.b, new Set());
            map.get(edge.a)!.add(edge.b);
            map.get(edge.b)!.add(edge.a);
        }
        return map;
    }, [subset]);

    useEffect(() => {
        const svg = svgRef.current;
        const g = gRef.current;
        if (!svg || !g) return;
        let k = 1;
        let tx = 0;
        let ty = 0;
        const apply = () => g.setAttribute("transform", `translate(${tx} ${ty}) scale(${k})`);

        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            const rect = svg.getBoundingClientRect();
            const point = svg.createSVGPoint();
            point.x = event.clientX - rect.left;
            point.y = event.clientY - rect.top;
            const ctm = g.getScreenCTM();
            if (!ctm) return;
            const loc = point.matrixTransform(ctm.inverse());
            const factor = event.deltaY < 0 ? 1.12 : 0.89;
            const next = Math.min(4, Math.max(0.45, k * factor));
            tx += loc.x * (k - next);
            ty += loc.y * (k - next);
            k = next;
            apply();
        };

        const onPointerDown = (event: PointerEvent) => {
            if ((event.target as Element).closest("[data-node]")) return;
            drag.current = { active: true, x: event.clientX, y: event.clientY };
            svg.setPointerCapture(event.pointerId);
            svg.style.cursor = "grabbing";
        };
        const onPointerMove = (event: PointerEvent) => {
            if (!drag.current.active) return;
            const rect = svg.getBoundingClientRect();
            const scale = layout ? Math.min(rect.width / layout.box.w, rect.height / layout.box.h) : 1;
            tx += (event.clientX - drag.current.x) / (scale || 1);
            ty += (event.clientY - drag.current.y) / (scale || 1);
            drag.current.x = event.clientX;
            drag.current.y = event.clientY;
            apply();
        };
        const onPointerUp = () => {
            drag.current.active = false;
            svg.style.cursor = "grab";
        };

        svg.addEventListener("wheel", onWheel, { passive: false });
        svg.addEventListener("pointerdown", onPointerDown);
        svg.addEventListener("pointermove", onPointerMove);
        svg.addEventListener("pointerup", onPointerUp);
        svg.addEventListener("pointercancel", onPointerUp);
        apply();

        return () => {
            svg.removeEventListener("wheel", onWheel);
            svg.removeEventListener("pointerdown", onPointerDown);
            svg.removeEventListener("pointermove", onPointerMove);
            svg.removeEventListener("pointerup", onPointerUp);
            svg.removeEventListener("pointercancel", onPointerUp);
        };
    }, [layout]);

    const resetView = () => {
        const g = gRef.current;
        if (g) g.setAttribute("transform", "translate(0 0) scale(1)");
    };

    const zoomBy = (factor: number) => {
        const g = gRef.current;
        if (!g) return;
        const current = g.getAttribute("transform") ?? "";
        const match = /translate\(([-\d.]+) ([-\d.]+)\) scale\(([-\d.]+)\)/.exec(current);
        const k = match ? Number(match[3]) : 1;
        const tx = match ? Number(match[1]) : 0;
        const ty = match ? Number(match[2]) : 0;
        const next = Math.min(4, Math.max(0.45, k * factor));
        g.setAttribute("transform", `translate(${tx} ${ty}) scale(${next})`);
    };

    if (loading) return <EmptyState icon={Network} title="加载中…" />;
    if (!layout) return <EmptyState icon={Network} title="该学科还没有知识网节点" />;

    const activeId = selectedId ?? hovered;
    const activeSet = activeId ? new Set([activeId, ...(neighbors.get(activeId) ?? [])]) : null;
    const hotCount = subset.nodes.filter((node) => node.itemCount > 0).length;

    return (
        <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
                <div className="flex overflow-hidden rounded-lg border">
                    <button
                        type="button"
                        onClick={() => {
                            setFocusOnly(true);
                            onSelect(null);
                            resetView();
                        }}
                        className={cn(
                            "px-3 py-1.5 text-xs transition-colors",
                            focusOnly ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent"
                        )}
                    >
                        只看重点
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setFocusOnly(false);
                            onSelect(null);
                            resetView();
                        }}
                        className={cn(
                            "px-3 py-1.5 text-xs transition-colors",
                            !focusOnly ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent"
                        )}
                    >
                        全部 {nodes.length}
                    </button>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                        <span className="inline-block h-4 w-4 rounded-full bg-[hsl(0_78%_36%)]" />
                        ≥3 道错题
                    </span>
                    <span className="flex items-center gap-1.5">
                        <span className="inline-block h-3 w-3 rounded-full bg-[hsl(32_92%_52%)]" />
                        1–2 道
                    </span>
                    <span className="flex items-center gap-1.5">
                        <span className="inline-block h-2.5 w-2.5 rounded-full border border-border bg-muted" />
                        无错题
                    </span>
                    <span className="flex items-center gap-1.5">
                        <svg width="20" height="6">
                            <line x1="0" y1="3" x2="20" y2="3" stroke="currentColor" strokeWidth="1.2" strokeDasharray="4 3" />
                        </svg>
                        前置依赖
                    </span>
                </div>
                <span className="ml-auto hidden text-xs text-muted-foreground sm:inline">
                    {subset.nodes.length} 个节点（含 {hotCount} 个有错题）
                </span>
                {focusOnly && !hasErrors && (
                    <span className="text-xs text-amber-600 dark:text-amber-400">
                        该学科暂无错题，已显示完整知识网
                    </span>
                )}
            </div>

            <div className="relative overflow-hidden rounded-xl border bg-card">
                <div className="absolute right-2 top-2 z-10 flex flex-col gap-1">
                    <Button variant="secondary" size="icon" className="h-8 w-8" onClick={() => zoomBy(1.2)} aria-label="放大">
                        <Plus className="h-4 w-4" />
                    </Button>
                    <Button variant="secondary" size="icon" className="h-8 w-8" onClick={() => zoomBy(0.83)} aria-label="缩小">
                        <Minus className="h-4 w-4" />
                    </Button>
                    <Button variant="secondary" size="icon" className="h-8 w-8" onClick={resetView} aria-label="重置视图">
                        <Maximize2 className="h-4 w-4" />
                    </Button>
                </div>

                <svg
                    ref={svgRef}
                    viewBox={`${layout.box.x} ${layout.box.y} ${layout.box.w} ${layout.box.h}`}
                    className="h-[62vh] min-h-[440px] w-full touch-none select-none"
                    style={{ cursor: "grab" }}
                    role="img"
                    aria-label="知识网图谱"
                >
                    <g ref={gRef}>
                        {layout.links
                            .filter((link) => link.kind === "prereq")
                            .map((link, i) => {
                                const a = layout.placed[link.s];
                                const b = layout.placed[link.t];
                                const dim = activeSet && !(activeSet.has(a.node.id) && activeSet.has(b.node.id));
                                return (
                                    <line
                                        key={`pre-${i}`}
                                        x1={a.x}
                                        y1={a.y}
                                        x2={b.x}
                                        y2={b.y}
                                        stroke="currentColor"
                                        strokeWidth={1.1}
                                        strokeDasharray="5 4"
                                        className="text-foreground"
                                        opacity={dim ? 0.05 : 0.3}
                                    />
                                );
                            })}
                        {layout.links
                            .filter((link) => link.kind === "parent")
                            .map((link, i) => {
                                const a = layout.placed[link.s];
                                const b = layout.placed[link.t];
                                const dim = activeSet && !(activeSet.has(a.node.id) && activeSet.has(b.node.id));
                                return (
                                    <line
                                        key={`par-${i}`}
                                        x1={a.x}
                                        y1={a.y}
                                        x2={b.x}
                                        y2={b.y}
                                        stroke="currentColor"
                                        strokeWidth={1}
                                        className="text-foreground"
                                        opacity={dim ? 0.05 : 0.18}
                                    />
                                );
                            })}

                        {layout.placed.map((p) => {
                            const dim = activeSet ? !activeSet.has(p.node.id) : false;
                            const isActive = activeId === p.node.id;
                            // 聚焦其它节点时，不再画它们的标签，避免灰字挤成一片
                            const showLabel = p.showLabel && !dim;
                            return (
                                <g
                                    key={p.node.id}
                                    data-node="1"
                                    transform={`translate(${p.x} ${p.y})`}
                                    opacity={dim ? 0.2 : 1}
                                    style={{ cursor: "pointer" }}
                                    onMouseEnter={() => setHovered(p.node.id)}
                                    onMouseLeave={() => setHovered(null)}
                                    onClick={() => onSelect(selectedId === p.node.id ? null : p.node)}
                                >
                                    {p.hot && <circle r={p.r * 1.7} fill={p.fill} opacity={isActive ? 0.28 : 0.1} />}
                                    <circle
                                        r={p.r}
                                        fill={p.fill}
                                        stroke={p.hot ? "hsl(0 0% 100% / 0.45)" : "var(--border)"}
                                        strokeWidth={p.hot ? 1.2 : 1}
                                        strokeDasharray={p.hot ? undefined : "2 2"}
                                    />
                                    {isActive && (
                                        <circle r={p.r + 4} fill="none" stroke={p.fill} strokeWidth={1.8} opacity={0.95} />
                                    )}
                                    {p.node.itemCount > 0 && p.r >= 11 && (
                                        <text
                                            textAnchor="middle"
                                            dominantBaseline="central"
                                            fontSize={Math.min(13, p.r * 0.92)}
                                            fontWeight={700}
                                            fill="#fff"
                                        >
                                            {p.node.itemCount}
                                        </text>
                                    )}
                                    {showLabel &&
                                        p.labelLines.map((line, lineIndex) => (
                                            <text
                                                key={lineIndex}
                                                y={p.r + LABEL_FONT + 4 + lineIndex * (LABEL_FONT + 2)}
                                                textAnchor="middle"
                                                fontSize={LABEL_FONT}
                                                fontWeight={p.node.itemCount > 0 ? 600 : 400}
                                                fill={p.node.itemCount > 0 ? "var(--foreground)" : "var(--muted-foreground)"}
                                                stroke="var(--background)"
                                                strokeWidth={3}
                                                paintOrder="stroke"
                                            >
                                                {line}
                                            </text>
                                        ))}
                                </g>
                            );
                        })}
                    </g>
                </svg>
            </div>

            <p className="text-xs text-muted-foreground">
                球越大、颜色越深 = 该知识点错题越多，建议优先处理；灰色虚线圈为教材/单元聚合节点。
                点击任一知识点，右侧查看它的详情与全部错题；滚轮缩放、拖拽平移。
            </p>
        </div>
    );
}