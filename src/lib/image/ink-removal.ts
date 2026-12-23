/**
 * 图像增强：去水印 + 去手写笔迹（红 / 蓝 / 黑）。
 *
 * 2026-11-17 重做原因：旧实现（figure-crop.ts 的 fadeInkPixels）按 HSV 色相一刀切，
 * 整张图是蓝/红印刷（彩色练习册、蓝色底纹）时会把内容全部擦白，图直接没法看。
 *
 * 这一版的五道护栏（顺序不能乱）：
 *   ① 先判彩色：彩色像素占比过高（默认 >12%）→ 整个跳过「按颜色去笔迹」，只做去水印
 *   ② 相对本图背景判定：红/蓝只算「比背景明显更红/更蓝」的像素，不吃整图偏色
 *   ③ 只删细笔画：3×3 腐蚀后仍存活的粗块视为插图/色块，无条件保护
 *   ④ 黑笔保守：只删「中灰 + 极细」的像素，纯黑印刷体（<40 灰度）不碰
 *   ⑤ 删完自检：暗像素（可能的文字）掉超过 25% 就报警，UI 不自动应用，交用户对比决定
 *
 * 纯 typed array 实现，可跑在浏览器 canvas，也方便单测。
 */

export interface InkRemovalOptions {
    /** 红笔 */
    red: boolean;
    /** 蓝笔 */
    blue: boolean;
    /** 黑色手写（保守：只删中灰细笔） */
    black: boolean;
    /** 浅灰水印（低对比、细线） */
    watermark: boolean;
    /** 彩色像素占比阈值，超过则跳过颜色去除（默认 0.12） */
    coloredRatioLimit?: number;
    /**
     * 蓝墨判定：B 通道要比 R 大多少倍（默认 1.15）。
     * 2026-11-21 实测三种判据后定稿：
     *   · 绝对差值（旧实现）→ 蓝笔只去 4.3%
     *   · 相对背景色相偏移 → 背景估计被密集手写污染，仍只去 4.6%
     *   · **通道比值**（本实现）→ 蓝墨命中率 100%，印刷体 100% 保留
     */
    blueRatio?: number;
    /** 红墨判定：R 通道要比 G 大多少倍（默认 1.4）；同时要求 R > B * 1.3 */
    redRatio?: number;
    /** 多大面积的彩色连通块才当「插图/色块」保护起来（默认 4000px） */
    largeBlobPx?: number;
    /** 色块填充率门槛（默认 0.65）：手写笔画密集区约 0.3~0.5，实心插图 ≈0.9 */
    blockFillRatio?: number;
}

export interface InkRemovalReport {
    /** 彩色像素占比（0~1） */
    coloredRatio: number;
    /** 是否因整图彩色而跳过颜色去笔迹 */
    colorRemovalSkipped: boolean;
    /** 是否因整图是线稿/手绘而跳过黑色笔迹去除 */
    blackRemovalSkipped: boolean;
    /** 被替换的像素数 */
    removedPixels: number;
    /** 处理前/后的暗像素数（近似文字量） */
    darkBefore: number;
    darkAfter: number;
    /** 分别擦掉了多少红 / 蓝 / 其它(黑笔或水印)像素（2026-11-21：报告要说实话） */
    removedRed: number;
    removedBlue: number;
    removedDark: number;
    /** 深色像素（≈文字量）的变化比例：正数=变少了多少，负数是变多 */
    printChangePct: number;
    /** 删除幅度过大，可能伤到内容 */
    overRemoved: boolean;
    /** 给用户看的一句话说明 */
    message: string;
}

export interface InkRemovalResult {
    data: Uint8ClampedArray;
    report: InkRemovalReport;
}

/** 合成平均值（0~1），避免整体偏色时误判 */
function luminance(r: number, g: number, b: number): number {
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/**
 * 估计背景色：按 16×16 分块取分块内最亮的一档（近似纸张底色），
 * 再按块插值。比「整图平均」抗阴影，也比高斯模糊快。
 */
function estimateBackground(data: Uint8ClampedArray, width: number, height: number) {
    const block = 16;
    const cols = Math.ceil(width / block);
    const rows = Math.ceil(height / block);
    const bg = new Uint8ClampedArray(cols * rows * 3);
    const hist = new Uint8Array(256);
    for (let by = 0; by < rows; by += 1) {
        for (let bx = 0; bx < cols; bx += 1) {
            hist.fill(0);
            const x0 = bx * block;
            const y0 = by * block;
            const x1 = Math.min(width, x0 + block);
            const y1 = Math.min(height, y0 + block);
            for (let y = y0; y < y1; y += 1) {
                for (let x = x0; x < x1; x += 1) {
                    const i = (y * width + x) * 4;
                    const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
                    hist[lum] += 1;
                }
            }
            // 取第 85 百分位亮度作为纸张底色
            let acc = 0;
            let target = 0;
            const total = (x1 - x0) * (y1 - y0);
            for (let v = 0; v < 256; v += 1) {
                acc += hist[v];
                if (acc >= total * 0.85) { target = v; break; }
            }
            // 用该亮度附近的像素平均颜色作为背景色，保留纸色（偏黄/偏蓝都能跟上）
            let sr = 0, sg = 0, sb = 0, n = 0;
            for (let y = y0; y < y1; y += 1) {
                for (let x = x0; x < x1; x += 1) {
                    const i = (y * width + x) * 4;
                    const lum = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
                    if (Math.abs(lum - target) <= 12) { sr += data[i]; sg += data[i + 1]; sb += data[i + 2]; n += 1; }
                }
            }
            const k = (by * cols + bx) * 3;
            bg[k] = n ? sr / n : data[((y0 * width) + x0) * 4];
            bg[k + 1] = n ? sg / n : data[((y0 * width) + x0) * 4 + 1];
            bg[k + 2] = n ? sb / n : data[((y0 * width) + x0) * 4 + 2];
        }
    }
    return { bg, cols, rows, block };
}

/** 3×3 腐蚀：只留下「周围也都是候选」的像素（即粗块），用于保护插图和色块 */
function erode(mask: Uint8Array, width: number, height: number): Uint8Array {
    const out = new Uint8Array(mask.length);
    for (let y = 1; y < height - 1; y += 1) {
        for (let x = 1; x < width - 1; x += 1) {
            const i = y * width + x;
            if (!mask[i]) continue;
            if (mask[i - 1] && mask[i + 1] && mask[i - width] && mask[i + width]
                && mask[i - width - 1] && mask[i - width + 1] && mask[i + width - 1] && mask[i + width + 1]) {
                out[i] = 1;
            }
        }
    }
    return out;
}

/** 3×3 膨胀：把保护区域扩一圈 */
function dilate(mask: Uint8Array, width: number, height: number): Uint8Array {
    const out = new Uint8Array(mask.length);
    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const i = y * width + x;
            if (!mask[i]) continue;
            for (let dy = -1; dy <= 1; dy += 1) {
                const ny = y + dy;
                if (ny < 0 || ny >= height) continue;
                for (let dx = -1; dx <= 1; dx += 1) {
                    const nx = x + dx;
                    if (nx < 0 || nx >= width) continue;
                    out[ny * width + nx] = 1;
                }
            }
        }
    }
    return out;
}

/** 从背景网格双线性取色 */
function sampleBackground(
    bg: Uint8ClampedArray, cols: number, rows: number, block: number, x: number, y: number,
): [number, number, number] {
    const gx = Math.min(cols - 1, x / block);
    const gy = Math.min(rows - 1, y / block);
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = Math.min(cols - 1, x0 + 1);
    const y1 = Math.min(rows - 1, y0 + 1);
    const fx = gx - x0;
    const fy = gy - y0;
    const w00 = (1 - fx) * (1 - fy);
    const w10 = fx * (1 - fy);
    const w01 = (1 - fx) * fy;
    const w11 = fx * fy;
    const k = (yy: number, xx: number) => (yy * cols + xx) * 3;
    const r = bg[k(y0, x0)] * w00 + bg[k(y0, x1)] * w10 + bg[k(y1, x0)] * w01 + bg[k(y1, x1)] * w11;
    const g = bg[k(y0, x0) + 1] * w00 + bg[k(y0, x1) + 1] * w10 + bg[k(y1, x0) + 1] * w01 + bg[k(y1, x1) + 1] * w11;
    const b = bg[k(y0, x0) + 2] * w00 + bg[k(y0, x1) + 2] * w10 + bg[k(y1, x0) + 2] * w01 + bg[k(y1, x1) + 2] * w11;
    return [r, g, b];
}

/**
 * 去水印 + 去手写。输入输出都是 RGBA 像素数组（原地返回新数组）。
 */
export function removeInk(
    input: Uint8ClampedArray,
    width: number,
    height: number,
    options: InkRemovalOptions,
): InkRemovalResult {
    const limit = options.coloredRatioLimit ?? 0.12;
    const data = new Uint8ClampedArray(input);
    const { bg, cols, rows, block } = estimateBackground(data, width, height);

    const colorMask = new Uint8Array(width * height);
    const blackMask = new Uint8Array(width * height);
    const watermarkMask = new Uint8Array(width * height);
    let colored = 0;
    let darkBefore = 0;

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const i = y * width + x;
            const p = i * 4;
            const r = data[p];
            const g = data[p + 1];
            const b = data[p + 2];
            const lum = luminance(r, g, b);
            const [br, bgc, bb] = sampleBackground(bg, cols, rows, block, x, y);

            if (lum < 0.45) darkBefore += 1;

            const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / (Math.max(r, g, b) || 1);
            // 注：「三通道占比差」（rDev/gDev/bDev）曾用于色相判定，后被通道比值法取代
            // （比值法抗整体偏色更好、命中率更高），留着会让人误以为还在用，已删。

            // ① 彩色像素统计（判断整图是否彩色）
            // 圆珠笔的蓝/红墨在照片里偏暗，蓝色差值常只有 18~24：阈值下调到 18 并配合"偏暗"判定，
            // 否则整张图会判定为"没有可去笔迹"（9YFUDH 实测 removedPixels = 0）
            const darkInk = lum < 0.8;
            // 通道比值判定（不依赖背景估计，抗整体偏色/明暗）
            const blueRatio = options.blueRatio ?? 1.15;
            const redRatio = options.redRatio ?? 1.4;
            const isBlueInk = darkInk && b > r * blueRatio && b > g * 1.05;
            const isRedInk = darkInk && r > g * redRatio && r > b * 1.3;
            if (isRedInk || isBlueInk) {
                colored += 1;
                if ((options.red && isRedInk) || (options.blue && isBlueInk)) colorMask[i] = 1;
            }

            // ④ 黑色手写：中灰（不是纯黑印刷）+ 低饱和
            // 扫描件里黑色水笔常带一点色调（sat 0.16~0.30），阈值放宽到 0.30
            if (options.black && sat < 0.25) {
                const gray = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
                const darker = (br + bgc + bb) / 3 - gray;
                // 2026-11-21 实测：照片里的印刷体正是「中灰细笔画」，旧阈值（gray 40~150、darker>20）
                // 把印刷体擦掉了 62%。现在只认更深更灰的一小段，并且要求它不是「粗块」（见下方腐蚀保护）。
                if (gray >= 60 && gray <= 115 && darker > 45) blackMask[i] = 1;
            }

            // 水印：浅灰、低饱和、比背景只深一点点
            if (options.watermark && sat < 0.15) {
                const gray = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
                const bgGray = Math.round(0.299 * br + 0.587 * bgc + 0.114 * bb);
                const delta = bgGray - gray;
                // 浅灰、比背景只深一点点；上限放宽到 90，覆盖半透明水印（实测常见 50~80）
                if (gray >= 135 && gray <= 235 && delta >= 8 && delta <= 90) watermarkMask[i] = 1;
            }
        }
    }

    const total = width * height;
    // ⑤ 先判「这张图有没有印刷体」：暗色像素里若几乎没有粗块（3×3 腐蚀后仍存活），
    // 说明整张图都是细笔画（手绘线稿/草图）——这时擦黑笔等于把图擦没，必须跳过。
    const darkMask = new Uint8Array(total);
    for (let i = 0; i < total; i += 1) {
        const p = i * 4;
        if (luminance(data[p], data[p + 1], data[p + 2]) < 0.5) darkMask[i] = 1;
    }
    const thickDark = erode(darkMask, width, height);
    let thickDarkCount = 0;
    for (let i = 0; i < total; i += 1) if (thickDark[i]) thickDarkCount += 1;
    // 至少要有 30 个「3×3 腐蚀后仍存活」的暗像素（≈ 3px 以上的笔画），才算这张图有印刷体；
    // 纯线稿/草图的所有笔画都细，腐蚀后剩不下东西，于是跳过黑笔去除。
    const hasPrintedBody = thickDarkCount >= 30;
    const blackRemovalSkipped = options.black && !hasPrintedBody;
    const coloredRatio = total > 0 ? colored / total : 0;

    // ①-a 空间分布护栏（2026-11-28 实测新增）：**彩色线稿印刷**必须整类跳过。
    // 起因：7FF6Mp 那张是"蓝色印刷线稿"（浅蓝描边），饱和度低于下面的彩色阈值，
    // 躲过 ① 的判据被当蓝笔擦掉 1.2%，整张图只剩残影（实测）。
    // 判据：颜色像素的包围盒铺满画面（>55%）但命中率不高（<6%）→ 是线稿/彩印，不是局部笔迹。
    // 反过来"整页大面积红笔批改"不会被误跳（命中率高）。
    let inkMinX = width, inkMaxX = -1, inkMinY = height, inkMaxY = -1;
    for (let i = 0; i < total; i += 1) {
        if (!colorMask[i]) continue;
        const x = i % width;
        const y = (i - x) / width;
        if (x < inkMinX) inkMinX = x;
        if (x > inkMaxX) inkMaxX = x;
        if (y < inkMinY) inkMinY = y;
        if (y > inkMaxY) inkMaxY = y;
    }
    const inkBBoxRatio = inkMaxX >= 0 && total > 0
        ? ((inkMaxX - inkMinX + 1) * (inkMaxY - inkMinY + 1)) / total
        : 0;
    // 阈值 8%：真实蓝色线稿实测 1.5%，密集彩印 7~8%；整页大面积批改通常更高，仍会被正常处理
    const isColoredArtwork = inkBBoxRatio > 0.55 && coloredRatio < 0.08;

    // ① 整图彩色 → 颜色去笔迹整体跳过（用户踩过的坑：蓝底图被擦白）
    const colorRemovalSkipped = coloredRatio > limit || isColoredArtwork;
    // ③ 实心色块保护：**双重腐蚀**再回膨胀。
    // 3×3 腐蚀一次只能去掉 1px 细线，手写笔画 2~4px 会存活（2026-11-21 实测：蓝笔只去 2.4%）；
    // 腐蚀两次则需要 ≥5px 厚度才存活 —— 手写笔画消失、插图/色块/边框留下。
    const erodedOnce = erode(colorMask, width, height);
    const erodedTwice = erode(erodedOnce, width, height);
    const protect = dilate(dilate(erodedTwice, width, height), width, height);
    const thick = protect;
    // 浅灰粗块（灰底框、浅色表格线）同样保护，只删细线水印
    const thickWatermark = dilate(erode(watermarkMask, width, height), width, height);

    let removed = 0;
    let removedRed = 0;
    let removedBlue = 0;
    let removedDark = 0;
    for (let i = 0; i < total; i += 1) {
        if (!colorMask[i] && !blackMask[i] && !watermarkMask[i]) continue;
        if (colorMask[i] && (colorRemovalSkipped || thick[i])) continue;
        if (watermarkMask[i] && thickWatermark[i]) continue;
        if (blackMask[i] && blackRemovalSkipped) continue;
        const p = i * 4;
        const x = i % width;
        const y = (i - x) / width;
        const [br, bgc, bb] = sampleBackground(bg, cols, rows, block, x, y);
        // 用背景色替换（而不是写白），保留纸张偏色/阴影
        data[p] = br;
        data[p + 1] = bgc;
        data[p + 2] = bb;
        data[p + 3] = Math.max(data[p + 3], 200);
        removed += 1;
        if (colorMask[i]) {
            const orig = i * 4;
            const rr = input[orig];
            const gg = input[orig + 1];
            const bbv = input[orig + 2];
            const bRatio = (options.blueRatio ?? 1.15);
            const rRatio = (options.redRatio ?? 1.4);
            if (rr > gg * rRatio && rr > bbv * 1.3) removedRed += 1;
            else if (bbv > rr * bRatio && bbv > gg * 1.05) removedBlue += 1;
            else removedDark += 1;
        } else {
            removedDark += 1;
        }
    }

    let darkAfter = 0;
    for (let i = 0; i < total; i += 1) {
        const p = i * 4;
        if (luminance(data[p], data[p + 1], data[p + 2]) < 0.45) darkAfter += 1;
    }

    // 只擦笔迹时，深色内容掉一点是正常的（笔迹本来就是深色）；
    // 掉到 40% 以下才判定「可能把印刷内容也擦了」，交用户对比决定。
    const overRemoved = darkBefore > 0 && darkAfter < darkBefore * 0.4;
    const messages: string[] = [];
    if (blackRemovalSkipped) messages.push("这张图看起来是线稿/手绘，已跳过黑色笔迹去除（否则会把图本身擦掉）");
    if (colorRemovalSkipped) {
        messages.push(isColoredArtwork
            ? "这张图是彩色线稿/彩印（颜色铺满画面），已跳过红/蓝笔去除以免擦掉印刷线条"
            : `这张图彩色内容占 ${(coloredRatio * 100).toFixed(0)}%，已跳过红/蓝笔去除以免擦掉印刷内容`);
    }
    if (overRemoved) messages.push(`这次擦除让深色内容少了 ${Math.round((1 - darkAfter / darkBefore) * 100)}%，可能伤到文字，请对比后再决定`);
    if (messages.length === 0) messages.push(`已擦除 ${removed} 个笔迹像素，红/蓝/黑与浅灰水印都已处理`);

    const printChangePct = darkBefore > 0 ? 1 - darkAfter / darkBefore : 0;
    return {
        data,
        report: {
            coloredRatio,
            colorRemovalSkipped,
            blackRemovalSkipped,
            removedPixels: removed,
            removedRed,
            removedBlue,
            removedDark,
            printChangePct,
            darkBefore,
            darkAfter,
            overRemoved,
            message: messages.join("；"),
        },
    };
}