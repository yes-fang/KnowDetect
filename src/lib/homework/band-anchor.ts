/**
 * 用 OCR 把「模型给的纵向区间」校正成可靠区间（2026-12-19 第二轮：按实测真实作业页返工）。
 *
 * 定位顺序（每道题）：
 *   ① 题号行（OCR 行首「1.」「2、」「（3）」+ 题号数字对应，按 y 排序切段）
 *   ② 题干文字锚点（findTextAnchorMulti，复用录入链路）
 *   ③ 都没有 → 把模型区间「夹」进相邻锚点之间的窗口，窗口里多题按题数均分
 *      —— 实测第 1 页 OCR 把第 3、4 题整行都漏读了，原来直接沿用模型区间会重叠/越界。
 *   ④ 左右并排（第 2 页实测：动手操作 1/2、4/5 并排）：上边界几乎同行的两题按 x 中点切半，
 *      返回 left/right（相对纸面千分比），框选/裁图只取半边，避免把旁边那题裁进来。
 */

import { findTextAnchorMulti } from "@/lib/import/homework-split";
import { extractArithmetic } from "@/lib/homework/arith-check";
import type { OcrLine } from "@/lib/import/label-bands";

export interface BandItem {
    question: string;
    /** 题号（如「12」「1(1)」）；有就优先按题号行对齐 */
    no?: string;
    top: number | null;
    bottom: number | null;
}

export interface RefinedBand {
    top: number | null;
    bottom: number | null;
    /** 是否用 OCR 锚点（题号行/题干/锚点窗口）定过；未锚定的不要拿去裁图采信 */
    anchored: boolean;
    /** 左右并排时：相对纸面的千分比横向区间（缺省 = 整幅宽） */
    left?: number;
    right?: number;
}

/** 题号行：行首「1. / 2、 / 12．」或「(3) / （3）」 */
const LABEL_RE = /^\s*[（(]?\s*(\d{1,2})\s*(?:[.．、](?!\d)|[)）])/;

function labelNumber(text: string | undefined): number | null {
    const m = (text ?? "").match(LABEL_RE);
    if (!m) return null;
    const n = Number(m[1]);
    return Number.isFinite(n) && n > 0 && n <= 60 ? n : null;
}

interface LabelLine {
    num: number;
    y: number;
    x: number;
}

/** 题号行：行首是题号、x 靠左或右栏左侧、行短（长行多半是题干里出现「（1）」） */
export function collectLabelLines(lines: OcrLine[]): LabelLine[] {
    const out: LabelLine[] = [];
    for (const line of lines ?? []) {
        const text = (line?.text ?? "").trim();
        if (!text) continue;
        const num = labelNumber(text);
        if (num === null) continue;
        // 双栏卷右栏的题号 x≈0.5~0.6，放宽到 0.62；行长 ≤14 已能挡住正文里的「（1）」
        if ((line.x ?? 1) > 0.62) continue;
        // 不再限制行长：真实作业里题号常和题干同一行（如「1、过点A分别画出…」。长行靠 (?!\d) 与「行首」双重约束挡住小数/正文）
        out.push({ num, y: line.y, x: line.x ?? 0 });
    }
    return out.sort((a, b) => a.y - b.y);
}

interface Anchor {
    y: number;
    x: number;
    /** 是否来自题号行（左右并排判定只认题号行，避免题干锚点误配） */
    fromLabel: boolean;
}

/** OCR 行坐标是整图 0~1；paper 是像素坐标；imageWidth 用于把 x 换算成「相对纸面宽度」的千分比 */
export function refineBandsByOcrAnchors(
    items: BandItem[],
    lines: OcrLine[],
    paper: { top: number; bottom: number; left?: number; right?: number } | null,
    imageHeight: number,
    imageWidth?: number,
): RefinedBand[] {
    if (!lines || lines.length === 0 || imageHeight <= 0) {
        return items.map((item) => ({ top: item.top, bottom: item.bottom, anchored: false }));
    }
    const paperTop = (paper?.top ?? 0) / imageHeight;
    const paperBottom = (paper?.bottom ?? imageHeight - 1) / imageHeight;
    const span = Math.max(0.02, paperBottom - paperTop);
    const toImageY = (pct: number | null) => (pct === null ? 0.5 : paperTop + (pct / 1000) * span);
    const toPct = (imageY: number) =>
        Math.max(0, Math.min(1000, Math.round(((imageY - paperTop) / span) * 1000)));

    const W = imageWidth && imageWidth > 0 ? imageWidth : 0;
    const paperLeftFrac = W > 0 ? (paper?.left ?? 0) / W : 0;
    const paperRightFrac = W > 0 ? (paper?.right ?? W - 1) / W : 1;
    const paperWFrac = Math.max(0.05, paperRightFrac - paperLeftFrac);
    const xToPaperPct = (x: number) =>
        Math.max(0, Math.min(1000, Math.round(((x - paperLeftFrac) / paperWFrac) * 1000)));

    const labels = collectLabelLines(lines);
    const usedLabels = new Set<number>();
    const usedText = new Set<number>();

    // ① 题号行 → ② 题干锚点 → ③ null（稍后夹进锚点窗口）
    const anchors: (Anchor | null)[] = items.map((item) => {
        const nearY = toImageY(item.top);
        // item.no 可能只是「1」「1(2)」这类纯数字（不一定带分隔符），先取其中数字
        const noDigits = item.no ? Number((item.no.match(/\d{1,2}/) ?? [""])[0]) : NaN;
        const wantNum = Number.isFinite(noDigits) ? noDigits : labelNumber(item.question);
        if (wantNum !== null) {
            let bestIdx = -1;
            let bestDist = Infinity;
            for (let idx = 0; idx < labels.length; idx += 1) {
                const label = labels[idx];
                if (usedLabels.has(idx) || label.num !== wantNum) continue;
                const dist = Math.abs(label.y - nearY);
                // 只认「离模型 top 不太远」的题号（12% 页高）：同号题在多段出现也能按位置区分
                if (dist > 0.12 || dist >= bestDist) continue;
                bestIdx = idx;
                bestDist = dist;
            }
            if (bestIdx >= 0) {
                usedLabels.add(bestIdx);
                const picked = labels[bestIdx];
                return { y: Math.max(0, picked.y - 0.006), x: picked.x, fromLabel: true };
            }
        }
        const hit = findTextAnchorMulti([item.question ?? ""], lines, nearY, usedText);
        if (hit) {
            const norm = (s: string) => (s ?? "").replace(/\s+/g, "");
            const head = norm(item.question ?? "").slice(0, 10);
            const line =
                head.length >= 4
                    ? lines.find((l) => norm(l.text ?? "").includes(head.slice(0, 4)))
                    : undefined;
            return { y: hit.top, x: line?.x ?? 0.1, fromLabel: false };
        }
        return null;
    });

    const anchoredList = anchors
        .map((a, index) => (a ? { index, y: a.y, x: a.x } : null))
        .filter((v): v is { index: number; y: number; x: number } => v !== null);

    const gridBox: ({ left: number; right: number } | null)[] = items.map(() => null);

    // ④（先算）左右并排：两个「题号行」几乎同一行、且左右分开 → 配成一对
    const sidePartner = new Map<number, number>();
    if (W > 0) {
        const labelAnchors = items
            .map((item, index) => (anchors[index]?.fromLabel ? { index, ...(anchors[index] as Anchor) } : null))
            .filter((v): v is { index: number; y: number; x: number; fromLabel: boolean } => v !== null)
            .sort((a, b) => a.y - b.y);
        for (let i = 0; i < labelAnchors.length; i += 1) {
            for (let j = i + 1; j < labelAnchors.length; j += 1) {
                const a = labelAnchors[i];
                const b = labelAnchors[j];
                if (sidePartner.has(a.index) || sidePartner.has(b.index)) continue;
                if (Math.abs(a.y - b.y) > 0.02) continue; // 同一行（2% 页高内）
                if (Math.abs(a.x - b.x) < 0.25) continue; // 同一栏
                sidePartner.set(a.index, b.index);
                sidePartner.set(b.index, a.index);
            }
        }
    }

    const topPct: (number | null)[] = anchors.map((a) => (a ? Math.max(0, toPct(a.y) - 3) : null));
    const bottomPct: (number | null)[] = items.map(() => null);

    for (let i = 0; i < items.length; i += 1) {
        const a = anchors[i];
        if (!a) continue;
        const sideBySide = sidePartner.has(i);
        let nextY: number | null = null;
        for (const other of anchoredList) {
            if (other.index === i) continue;
            if (other.y <= a.y + 0.02) continue;
            // 并排题的下边界＝下一「行」的起点（任意栏）；普通题只取同栏，避免跨栏
            if (!sideBySide && Math.abs(other.x - a.x) > 0.25) continue;
            if (nextY === null || other.y < nextY) nextY = other.y;
        }
        const top = topPct[i] as number;
        let bottom = nextY !== null ? toPct(nextY) - 2 : 1000;
        if (bottom <= top + 8) bottom = Math.min(1000, top + 40);
        bottomPct[i] = bottom;
    }

    // ③ 没锚定的题：夹进相邻锚点之间的窗口；窗口里多题按题数均分。
    //    2026-12-19 实测：模型给的 top 本身会错位/颠倒（第 1 页第 2、3 题），
    //    所以窗口与顺序都按「模型输出顺序（index）」来定，不再信模型 top。
    const unanchoredIndexes = items.map((_, index) => index).filter((index) => anchors[index] === null);
    if (unanchoredIndexes.length > 0 && anchoredList.length > 0) {
        const anchoredByIndex = [...anchoredList].sort((a, b) => a.index - b.index);
        const buckets = new Map<string, number[]>();
        for (const index of unanchoredIndexes) {
            const prev = [...anchoredByIndex].reverse().find((a) => a.index < index);
            const next = anchoredByIndex.find((a) => a.index > index);
            const key = `${prev ? prev.index : -1}|${next ? next.index : -1}`;
            const list = buckets.get(key) ?? [];
            list.push(index);
            buckets.set(key, list);
        }
        for (const [key, indexes] of buckets) {
            const [prevIdx, nextIdx] = key.split("|").map(Number);
            const prev = anchoredByIndex.find((a) => a.index === prevIdx);
            const next = anchoredByIndex.find((a) => a.index === nextIdx);
            const winTop = prev ? toPct(prev.y) + 2 : 0;
            const winBottom = next ? toPct(next.y) - 2 : 1000;
            if (winBottom <= winTop + 10) continue;
            indexes.sort((a, b) => a - b);
            const height = Math.floor((winBottom - winTop) / indexes.length);
            indexes.forEach((index, k) => {
                topPct[index] = winTop + k * height;
                bottomPct[index] = winTop + (k + 1) * height - 2;
            });
        }
    }

    // ⑤ 口算/竖式是「栅格」排版（一行好几道），纵向切段会把整行都框进去。
    //    这里单独按 OCR 标题定位「直接写出得数」「列竖式计算」两块，再按 4 列/竖式列位排布。
    const isArith = items.map((item) => extractArithmetic(item.question) !== null);
    if (isArith.some(Boolean)) {
        const headingY = (re: RegExp): number | null => {
            const hits = (lines ?? []).filter((l) => re.test(l.text ?? "")).map((l) => l.y).sort((a, b) => a - b);
            return hits.length > 0 ? hits[0] : null;
        };
        const yKousuan = headingY(/直接写出得数/);
        const yShushi = headingY(/列竖式/);
        const arithIdx = items.map((_, i) => i).filter((i) => isArith[i]);
        const shushiIdx = yShushi !== null
            ? arithIdx.filter((i) => (topPct[i] ?? toPct(toImageY(items[i].top))) >= toPct(yShushi) - 10)
            : arithIdx.slice(Math.max(0, arithIdx.length - 5));
        const kousuanIdx = arithIdx.filter((i) => !shushiIdx.includes(i));

        if (kousuanIdx.length > 0) {
            const blockTop = yKousuan !== null ? toPct(yKousuan) + 6 : (topPct[kousuanIdx[0]] ?? 750);
            const blockBottom = yShushi !== null ? toPct(yShushi) - 4 : 1000;
            const rows = Math.max(1, Math.ceil(kousuanIdx.length / 4));
            const rowH = Math.max(8, Math.floor((blockBottom - blockTop) / rows));
            kousuanIdx.forEach((index, k) => {
                const row = Math.floor(k / 4);
                const col = k % 4;
                topPct[index] = blockTop + row * rowH;
                bottomPct[index] = Math.min(1000, blockTop + (row + 1) * rowH - 2);
                gridBox[index] = { left: 20 + col * 190, right: 20 + col * 190 + 180 };
            });
        }

        if (shushiIdx.length > 0) {
            const blockTop = yShushi !== null ? toPct(yShushi) + 6 : (topPct[shushiIdx[0]] ?? 820);
            const cols: number[] = [];
            if (yShushi !== null) {
                for (const l of lines ?? []) {
                    if (l.y <= yShushi) continue;
                    const t = (l.text ?? "").trim();
                    if (!/^\d{2,4}\s*[×x]\s*\d{1,3}/.test(t)) continue;
                    if ((l.x ?? 1) > 0.9) continue;
                    cols.push(l.x as number);
                }
            }
            const xs = cols.length === shushiIdx.length ? cols.sort((a, b) => a - b) : [];
            shushiIdx.forEach((index, k) => {
                topPct[index] = blockTop;
                bottomPct[index] = 1000;
                if (xs.length > 0) {
                    const x0 = Math.max(0, xToPaperPct(xs[k]) - 30);
                    const x1 = Math.min(1000, xToPaperPct(xs[k]) + 200);
                    gridBox[index] = { left: x0, right: Math.max(x0 + 120, x1) };
                } else {
                    const w = Math.floor(1000 / shushiIdx.length);
                    gridBox[index] = { left: k * w, right: Math.min(1000, (k + 1) * w) };
                }
            });
        }
    }

    // ⑥ 最终收敛：按「模型输出顺序(index)」保证区间不重叠（并排题/栅格题除外）。
    //    实测：个别题的题干锚点会吸到邻题那一行（第 1 页第 10 题落进第 9 题范围），
    //    或窗口切片与前一条的 bottom 交叠，这里统一往下推、再用下一条 top 截掉多余部分。
    {
        const skip = (i: number) => sidePartner.has(i) || gridBox[i] !== null;
        for (let i = 1; i < items.length; i += 1) {
            if (skip(i) || skip(i - 1)) continue;
            const prevTop = topPct[i - 1];
            const prevBottom = bottomPct[i - 1];
            const curTop = topPct[i];
            if (prevTop === null || prevBottom === null || curTop === null) continue;
            if (curTop < prevBottom + 2) {
                const shiftedTop = prevBottom + 4;
                topPct[i] = shiftedTop;
                const currentBottom = bottomPct[i] ?? shiftedTop + 20;
                bottomPct[i] = Math.max(shiftedTop + 16, currentBottom);
            }
        }
        for (let i = 0; i < items.length - 1; i += 1) {
            if (skip(i) || skip(i + 1)) continue;
            const curTop = topPct[i];
            const nextTop = topPct[i + 1];
            const curBottom = bottomPct[i];
            if (curTop === null || nextTop === null || curBottom === null) continue;
            if (nextTop > curTop + 6) bottomPct[i] = Math.min(curBottom, nextTop - 2);
        }
    }

    return items.map((item, index) => {
        const hasAnchor = anchors[index] !== null;
        const hasWindow = !hasAnchor && topPct[index] !== null && bottomPct[index] !== null;
        const band: RefinedBand = {
            top: topPct[index] ?? item.top,
            bottom: bottomPct[index] ?? item.bottom,
            anchored: hasAnchor || hasWindow,
        };
        const clampBand = (b: RefinedBand): RefinedBand => {
            const top = Math.max(0, Math.min(1000, b.top ?? 0));
            let bottom = Math.max(0, Math.min(1000, b.bottom ?? 1000));
            if (bottom <= top + 8) bottom = Math.min(1000, top + 20);
            return { ...b, top, bottom };
        };
        const g = gridBox[index];
        if (g) {
            band.left = g.left;
            band.right = g.right;
            band.anchored = true;
            return clampBand(band);
        }
        const partner = sidePartner.get(index);
        if (partner !== undefined) {
            const a = anchors[index] as Anchor;
            const b = anchors[partner] as Anchor;
            const mid = xToPaperPct((a.x + b.x) / 2);
            if (a.x < b.x) {
                band.left = 0;
                band.right = Math.min(1000, mid + 15);
            } else {
                band.left = Math.max(0, mid - 15);
                band.right = 1000;
            }
        }
        return clampBand(band);
    });
}
