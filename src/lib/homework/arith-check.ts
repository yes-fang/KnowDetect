/**
 * 算式确定性校验（2026-12-19）。
 *
 * 背景：口算/竖式这类「纯算式」题，模型会看错数字或算错（同一题多轮答案会变），
 * 而这类题的正确结果是**可以本地确定的**——直接按题面 `a op b` 真算一遍即可。
 * 只处理「整道题就是一个算式」的情形（拆分后的一条一算式），其余一律不碰。
 */

const OP_MAP: Record<string, "+" | "-" | "×" | "÷"> = {
    "+": "+",
    "＋": "+",
    "-": "-",
    "－": "-",
    "−": "-",
    "—": "-",
    "×": "×",
    "*": "×",
    x: "×",
    X: "×",
    "÷": "÷",
    "／": "÷",
    "/": "÷",
};

export interface ArithExpr {
    a: number;
    b: number;
    op: "+" | "-" | "×" | "÷";
    /** 题面用 ≈（估算题）：判定用 10% 容差，且不覆盖“标准答案”文本 */
    approx: boolean;
    /** 精确值；除不尽 / 除零时 null */
    value: number | null;
}

function normalizeNumber(raw: string): number | null {
    const cleaned = (raw ?? "")
        .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
        .replace(/[，,]/g, "")
        .replace(/^[≈约]+/, "")
        .trim();
    const m = cleaned.match(/-?\d+(?:\.\d+)?/);
    if (!m) return null;
    const n = Number(m[0]);
    return Number.isFinite(n) ? n : null;
}

/** 把「整道题就是一个算式」的题干解析出来；带任何前后文字的返回 null */
export function extractArithmetic(question: string): ArithExpr | null {
    const approx = /[≈]/.test(question ?? "");
    let text = (question ?? "")
        .replace(/\s+/g, "")
        .replace(/(?:_{1,}|＿{1,}|□|○|◯|\(\s*\)|（\s*）)+$/g, "")
        .replace(/[=＝≈]{1,2}$/g, "");
    const m = text.match(/^(\d+(?:\.\d+)?)([+\-－−—×*xX÷／/])(\d+(?:\.\d+)?)$/);
    if (!m) return null;
    const a = Number(m[1]);
    const b = Number(m[3]);
    const op = OP_MAP[m[2]];
    if (!op || !Number.isFinite(a) || !Number.isFinite(b)) return null;
    let value: number | null = null;
    if (op === "+") value = a + b;
    else if (op === "-") value = a - b;
    else if (op === "×") value = a * b;
    else if (op === "÷") value = b !== 0 && Number.isInteger(a / b) ? a / b : null;
    return { a, b, op, approx, value };
}

/**
 * 从「答案文本」里取结果数值。
 * 学生常把过程写进来：`293×64=18752（竖式：1172+1758=1875…` —— 直接取第一个数字会取到 293！
 * 规则：有「=」取第一个等号之后的第一段数字（等号前是算式、等号后是结果）；有「答：」取其后；否则取整段第一个数字。
 */
function answerValue(raw: string | null | undefined, expr: ArithExpr): number | null {
    const text = raw ?? "";
    const eq = text.search(/[=＝]/);
    let segment = text;
    if (eq >= 0) segment = text.slice(eq + 1);
    else if (text.includes("答")) segment = text.slice(text.indexOf("答") + 1);
    const first = normalizeNumber(segment);
    if (first !== null) return first;
    // 兜底：忽略算式里出现过的两个操作数，取剩余数字里最靠后的一个
    const nums = (text.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number).filter((n) => Number.isFinite(n));
    const rest = nums.filter((n) => n !== expr.a && n !== expr.b);
    return rest.length > 0 ? rest[rest.length - 1] : null;
}

/** 学生/模型答案里的数值是否与算式结果一致（估算题允许 10% 容差） */
export function matchesArithmetic(expr: ArithExpr, answer: string | null | undefined): boolean | null {
    if (expr.value === null) return null;
    const got = answerValue(answer, expr);
    if (got === null) return null;
    if (expr.approx) return Math.abs(got - expr.value) / Math.max(1, Math.abs(expr.value)) <= 0.1;
    return Math.abs(got - expr.value) < 1e-6;
}

export interface ArithItemLike {
    question: string;
    no?: string;
    type?: string | null;
    correctAnswer: string;
    studentAnswer?: string | null;
    verdict?: string;
    confidence?: number;
    analysis?: string;
}

/**
 * 对整页的题逐条做算式校验：能算出确定结果且模型答案对不上 → 纠正标准答案；再按学生作答重判。
 * 返回被纠正的条数。只改「算式题」，其它题原样不动。
 */
export function applyArithmeticCheck<T extends ArithItemLike>(items: T[]): number {
    let fixed = 0;
    for (const item of items) {
        if (item.type === "subjective") continue;
        const expr = extractArithmetic(item.question);
        if (!expr || expr.value === null) continue;

        const modelOk = matchesArithmetic(expr, item.correctAnswer);
        const studentOk = matchesArithmetic(expr, item.studentAnswer);
        if (modelOk === null && studentOk === null) continue;

        const notes: string[] = [];
        // ① 模型答案与算式不符 → 用算式结果纠正（估算题不改答案文本，只改判定）
        if (modelOk === false) {
            if (!expr.approx && Number.isInteger(expr.value)) {
                notes.push(`【算式校验】按题面 ${expr.a}${expr.op}${expr.b}=${expr.value}，原答案「${item.correctAnswer.slice(0, 30)}」有误 → 更正`);
                item.correctAnswer = String(expr.value);
            } else {
                notes.push(`【算式校验】按题面 ${expr.a}${expr.op}${expr.b}=${expr.value}，原答案「${item.correctAnswer.slice(0, 30)}」偏差超出容差`);
            }
        }
        // ② 按确定结果重判学生作答
        if (studentOk !== null) {
            const newVerdict = studentOk ? "correct" : "wrong";
            if (item.verdict !== newVerdict) {
                notes.push(`【算式校验】学生作答判${newVerdict === "correct" ? "对" : "错"}（原判${item.verdict === "correct" ? "对" : item.verdict === "wrong" ? "错" : "存疑"}）`);
                item.verdict = newVerdict;
                item.confidence = 0.99;
            }
        }
        if (notes.length > 0) {
            item.analysis = `${notes.join("\n")}\n${item.analysis ?? ""}`.trim();
            fixed += 1;
        }
    }
    return fixed;
}
