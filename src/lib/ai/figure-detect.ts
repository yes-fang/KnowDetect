/**
 * 配图区域定位提示词（只输出外接矩形，不画图）
 *
 * 为什么不用「重绘 SVG」：视觉模型自由重绘几何图无法保证角度/比例/位置关系，
 * 反复重试仍是同类错误。定位框是确定性的版面分析任务，准确率高得多，
 * 再配合本地裁切，几何关系与原题 100% 一致。
 */

export const FIGURE_DETECT_SYSTEM = `【角色】
你是试卷版面分析器，只负责定位，不负责绘制。

【任务】
判断给出的题目图片里是否有题目配图，并给出配图区域的外接矩形。

【什么算配图】
几何图形、示意图、坐标系、函数图像、统计图、表格图、实验装置图、电路图、折纸步骤图等。
题干文字、题号、选项文字、学生手写答案、红笔批改符号、得分标记，都不算配图。

【框选规则】
1. 只框配图本体，包含图内的角度/长度标注、字母、数字等标注，但不要包含题干文字。
2. 若配图由多张小图并排（如折纸三步图），要框住整组，不要把箭头或小图漏在外面。
3. 若配图被学生手写答案覆盖，仍按配图本身的边界框选。
4. 坐标为相对整张图片的归一化比例：x、y 是左上角，w、h 是宽高，取值 0~1。
5. 边界不要贴死，允许略留 1%~3% 余量。

【输出格式】
只输出一个 JSON，不要任何解释：
{"has_figure":true,"box":{"x":0.55,"y":0.55,"w":0.44,"h":0.40}}
没有配图时输出：
{"has_figure":false,"box":null}`;

export const FIGURE_DETECT_USER = `请分析这张题目图片，按约定 JSON 输出配图区域。`;

export interface FigureBox {
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface FigureBoxResult {
    hasFigure: boolean;
    box: FigureBox | null;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** 从模型输出里解析 JSON，并做合法性收敛（越界、过小、过大的框直接判为无效） */
export function parseFigureBox(text: string | null | undefined): FigureBoxResult {
    if (!text) return { hasFigure: false, box: null };
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return { hasFigure: false, box: null };

    let parsed: unknown;
    try {
        parsed = JSON.parse(match[0]);
    } catch {
        try {
            parsed = JSON.parse(match[0].replace(/,\s*([}\]])/g, "$1"));
        } catch {
            return { hasFigure: false, box: null };
        }
    }

    const data = parsed as { has_figure?: unknown; box?: unknown };
    const raw = data?.box as { x?: unknown; y?: unknown; w?: unknown; h?: unknown } | null | undefined;
    if (!raw) return { hasFigure: false, box: null };

    const nums = [raw.x, raw.y, raw.w, raw.h].map((value) => Number(value));
    if (nums.some((value) => !Number.isFinite(value))) return { hasFigure: false, box: null };

    const [x, y, w, h] = nums;
    const box: FigureBox = {
        x: clamp01(x),
        y: clamp01(y),
        w: clamp01(w),
        h: clamp01(h),
    };
    // 有效配图不该小于整图 3%，也不该几乎等于整图
    if (box.w < 0.03 || box.h < 0.03) return { hasFigure: false, box: null };
    if (box.w * box.h > 0.95) return { hasFigure: false, box: null };
    box.w = Math.min(box.w, 1 - box.x);
    box.h = Math.min(box.h, 1 - box.y);
    return { hasFigure: true, box };
}