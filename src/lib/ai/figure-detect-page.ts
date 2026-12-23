/**
 * 整页配图定位提示词（一页一次调用，而不是每题一次）
 *
 * 为什么整页一次：
 * ① 调用数从「页内题数」降到 1；
 * ② 模型能看到整页版面，知道「如图」指的是哪个图、图在题号上方还是下方；
 * ③ 没图的页直接返回空，零成本。
 *
 * 只输出外接矩形，不重绘：几何关系与原题 100% 一致（重绘会把角度/比例画错）。
 */

export interface PageFigureQuestion {
    /** 题目 key（调用方自定义，需原样返回） */
    key: string;
    /** 题号（如 "3"） */
    label: string;
    /** 题干前若干字，帮助模型定位 */
    text: string;
}

export interface PageFigureBox {
    x: number;
    y: number;
    w: number;
    h: number;
}

/**
 * 版面里的视觉区域类型（多模型收敛 2026-12-16）：
 * - illustration：题目自带的配图（几何图/统计图/实验装置图…）→ 是「配图」
 * - drawing_area：空白的画图框/作答区（如「画一张全家福」右侧的空框）→ 是「学生作答的地方」，不是配图
 * - student_drawing：学生已经画在框里的内容 → 也不是题目配图
 * - photo：题目里插入的照片 → 算配图
 */
export type PageVisualKind = "illustration" | "drawing_area" | "student_drawing" | "photo";

export interface PageVisualRegion {
    kind: PageVisualKind;
    box: PageFigureBox | null;
}

export interface PageFigureResult {
    key: string;
    /** 只有「真配图」（illustration/photo）才为 true；空画图框 drawing_area 为 false */
    hasFigure: boolean;
    box: PageFigureBox | null;
    /** 本页检测到的视觉区域（含作答区），按检测结果返回 */
    visualRegions?: PageVisualRegion[];
}

export const PAGE_FIGURE_SYSTEM = `【角色】
你是试卷版面分析器，只做定位，不绘制、不改写题目。

【任务】
给定一整页试卷图片和这一页上的题目清单（key + 题号 + 题干开头），
逐题判断「这道题有没有配图」，并给出配图区域的外接矩形。

【什么算配图】
几何图形、示意图、坐标系、函数图像、统计图、表格图、实验装置图、电路图、折纸步骤图、三角尺拼角图等。
题干文字、题号、选项文字、填空横线、学生手写答案、红笔批改符号、得分标记、页眉页脚，都不算配图。

【什么不算配图 —— 作答区/画图框】
空白的大方框、画图框（例如「画一张全家福，并写一写」右侧留的空框）、作图区、学生自己画的图：
这是**学生作答的地方**，不是题目配图。请用 kind 标记：
- illustration：题目自带的配图（几何图/统计图/实验装置图等）
- drawing_area：空白的画图框 / 作答区
- student_drawing：学生已经画在框里的图
- photo：题目里的照片
只有 illustration / photo 才写 has_figure=true；drawing_area / student_drawing 一律 has_figure=false，
并在 visual_regions 里列出它的框和 kind（方便程序知道「这里有作答区」）。

【框选规则】
1. 只框配图本体（含图内标注的字母/数字/角度），不要框题干文字、不要框选项。
2. 配图常见位置：题干下方、题干右侧、**以及题号上方**（排版截断时图会画在小问号上面）。
   判断归属时以「这一页上属于该题的版面范围」为准，不要因为图在题号上方就漏掉。
3. 一题有多个小图（如四个小题各一张图）时，用一个能框住全部小图的外接矩形。
4. 坐标相对整张图片归一化：x、y 为左上角，w、h 为宽高，取值 0~1。
5. 边界留 1%~3% 余量，不要贴死；但**不要包含半行题干文字**——图紧贴文字时从文字行下方开始框。
6. 一题只返回一个框；同页多题有图时按 key 分开返回。
7. 拿不准时：宁可不框（has_figure=false），也不要框进大段文字——裁错图比不裁更糟。

【输出格式】
只输出 JSON，不要解释：
{"items":[{"key":"q3","has_figure":true,"kind":"illustration","box":{"x":0.05,"y":0.07,"w":0.9,"h":0.28},"visual_regions":[{"kind":"illustration","box":{"x":0.05,"y":0.07,"w":0.9,"h":0.28}}]}]}
没有配图的题：{"key":"q5","has_figure":false,"box":null,"visual_regions":[]}
有画图框但无配图的题：{"key":"q7","has_figure":false,"box":null,"visual_regions":[{"kind":"drawing_area","box":{"x":0.5,"y":0.3,"w":0.4,"h":0.3}}]}
清单里每一道题都要出现一次。`;

export function buildPageFigureUser(questions: PageFigureQuestion[]): string {
    const lines = questions
        .map((question) => `- key=${question.key} 题号=${question.label} 题干开头：${question.text.slice(0, 40)}`)
        .join("\n");
    return `这一页包含下列题目：\n${lines}\n\n请按约定 JSON 逐题输出配图区域。`;
}

const VISUAL_KINDS: PageVisualKind[] = ["illustration", "drawing_area", "student_drawing", "photo"];
const isVisualKind = (value: unknown): value is PageVisualKind =>
    typeof value === "string" && (VISUAL_KINDS as string[]).includes(value);
/** 只有 illustration / photo 才算「题目配图」；drawing_area / student_drawing 是作答区 */
const isRealFigureKind = (kind: PageVisualKind | null | undefined): boolean => kind === "illustration" || kind === "photo";

function parseVisualRegions(raw: unknown): PageVisualRegion[] {
    if (!Array.isArray(raw)) return [];
    const out: PageVisualRegion[] = [];
    for (const entry of raw) {
        if (!entry || typeof entry !== "object") continue;
        const record = entry as Record<string, unknown>;
        const kind = isVisualKind(record.kind) ? record.kind : null;
        if (!kind) continue;
        out.push({ kind, box: normalizeBox(record.box) });
    }
    return out;
}

/** 宽松解析：容忍 ```json 包裹、多余文字、字段名大小写差异 */
export function parsePageFigureBoxes(raw: string, questions: PageFigureQuestion[]): PageFigureResult[] {
    const text = raw.replace(/```json/gi, "```").split("```").join("\n");
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start < 0 || end <= start) return questions.map((question) => ({ key: question.key, hasFigure: false, box: null, visualRegions: [] }));

    let parsed: unknown;
    try {
        parsed = JSON.parse(text.slice(start, end + 1));
    } catch {
        return questions.map((question) => ({ key: question.key, hasFigure: false, box: null, visualRegions: [] }));
    }
    const list = Array.isArray((parsed as { items?: unknown }).items)
        ? (parsed as { items: unknown[] }).items
        : Array.isArray(parsed) ? parsed as unknown[] : [];

    const byKey = new Map<string, PageFigureResult>();
    for (const entry of list) {
        if (!entry || typeof entry !== "object") continue;
        const record = entry as Record<string, unknown>;
        const key = typeof record.key === "string" ? record.key : "";
        if (!key) continue;
        const box = normalizeBox(record.box);
        const kind = isVisualKind(record.kind) ? record.kind : null;
        let visualRegions = parseVisualRegions(record.visual_regions ?? record.visualRegions);
        // 模型只在顶层给了 kind+box（没给 visual_regions 数组）→ 回退成一条视觉区域
        if (visualRegions.length === 0 && kind !== null && box !== null) {
            visualRegions = [{ kind, box }];
        }
        // 空画图框/学生画的图 → 不是配图（即使模型误写了 has_figure=true）
        const claimedFigure = record.has_figure === true || record.hasFigure === true;
        const drawingOnly = kind !== null && !isRealFigureKind(kind);
        const hasFigure = claimedFigure && box !== null && !drawingOnly;
        byKey.set(key, {
            key,
            hasFigure,
            box: hasFigure ? box : null,
            visualRegions,
        });
    }
    return questions.map((question) => byKey.get(question.key) ?? { key: question.key, hasFigure: false, box: null, visualRegions: [] });
}

function normalizeBox(value: unknown): PageFigureBox | null {
    if (!value || typeof value !== "object") return null;
    const record = value as Record<string, unknown>;
    const read = (candidate: unknown): number | null => (typeof candidate === "number" && Number.isFinite(candidate) ? candidate : null);
    const x = read(record.x);
    const y = read(record.y);
    const w = read(record.w) ?? read(record.width);
    const h = read(record.h) ?? read(record.height);
    if (x === null || y === null || w === null || h === null) return null;
    // 统一到 0~1，并夹掉越界
    const norm = (v: number) => Math.min(1, Math.max(0, v > 1.5 ? v / 100 : v));
    const box = { x: norm(x), y: norm(y), w: norm(w), h: norm(h) };
    if (box.w <= 0.01 || box.h <= 0.01) return null;
    if (box.x + box.w > 1.02) box.w = 1 - box.x;
    if (box.y + box.h > 1.02) box.h = 1 - box.y;
    return box.w > 0.01 && box.h > 0.01 ? box : null;
}

/**
 * 双栏页：局部图（按该题 region 裁出的图）检测到的 box → 整页坐标（0-1），并夹回 region 内。
 * 用于「先按栏/题区域裁局部图再检测」——模型只在局部图上判断，避免整页双栏时把图转述成文字。
 * 退化/越界到 0 尺寸 → null（调用方按「未检出配图」处理）。
 */
export function mapLocalBoxToPage(
    localBox: PageFigureBox,
    region: { x: number; y: number; w: number; h: number },
): PageFigureBox | null {
    if (!localBox || !region) return null;
    if (!(localBox.w > 0) || !(localBox.h > 0)) return null;
    if (!(region.w > 0) || !(region.h > 0)) return null;
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    const x1 = clamp(region.x + localBox.x * region.w);
    const y1 = clamp(region.y + localBox.y * region.h);
    const x2 = clamp(region.x + (localBox.x + localBox.w) * region.w);
    const y2 = clamp(region.y + (localBox.y + localBox.h) * region.h);
    const w = x2 - x1;
    const h = y2 - y1;
    if (w <= 0.005 || h <= 0.005) return null;
    return { x: x1, y: y1, w, h };
}