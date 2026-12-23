import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { badRequest } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";

/**
 * POST /api/grade/guess
 *
 * 按录入内容猜「年级/学期」，只给建议值，用户可改（安全模式）。
 * 判据优先级：教材内容线索（教材目录关键词）> 该用户历史错题的年级分布。
 * 置信度低于 0.5 时返回 null，宁可不填也不瞎填。
 */

const schema = z.object({ text: z.string().max(40000) });

/** 人教版小学数学的强线索（出现在题干里基本能定年级） */
const PRIMARY_RULES: Array<{ grade: string; pattern: RegExp; weight: number }> = [
    { grade: "四年级上册", pattern: /三位数乘两位数|多位数乘两位数|因数末尾有0|积的变化规律/, weight: 3 },
    { grade: "四年级上册", pattern: /除数是两位数|商是两位数|试商|四舍五入试商/, weight: 3 },
    { grade: "四年级上册", pattern: /量角器|角的度量|平角|周角|钝角|锐角/, weight: 2 },
    { grade: "四年级上册", pattern: /公顷|平方千米/, weight: 3 },
    { grade: "四年级上册", pattern: /大数的认识|万级|亿级|写成用万作单位|省略万后面的尾数/, weight: 3 },
    { grade: "四年级上册", pattern: /平行四边形|梯形|垂直与平行/, weight: 2 },
    { grade: "四年级上册", pattern: /优化|沏茶|烙饼问题/, weight: 2 },
    { grade: "四年级下册", pattern: /小数的意义|小数的性质|小数加减|小数点移动/, weight: 3 },
    { grade: "四年级下册", pattern: /运算定律|乘法分配律|简便计算/, weight: 3 },
    { grade: "四年级下册", pattern: /三角形的内角和|三角形三边关系|三角形分类/, weight: 3 },
    { grade: "四年级下册", pattern: /平均数|复式条形统计图/, weight: 2 },
    { grade: "四年级下册", pattern: /平移|轴对称/, weight: 1 },
    { grade: "三年级下册", pattern: /面积单位|长方形面积|正方形面积/, weight: 2 },
    { grade: "三年级上册", pattern: /分数的初步认识|几分之一|几分之几/, weight: 2 },
    { grade: "五年级上册", pattern: /小数乘法|小数除法|简易方程|用字母表示数/, weight: 3 },
    { grade: "五年级下册", pattern: /因数与倍数|质数|合数|异分母分数|长方体和正方体/, weight: 3 },
    { grade: "六年级上册", pattern: /比的意义|按比分配|圆的认识|圆的面积|百分数/, weight: 3 },
    { grade: "六年级下册", pattern: /圆柱|圆锥|比例|负数/, weight: 3 },
];

export interface GradeGuessResponse {
    suggestion: string | null;
    confidence: number;
    reason: string;
}

export const POST = withUser(async (req: Request, { user }: AuthenticatedContext) => {
    let body: unknown;
    try {
        body = await req.json();
    } catch {
        return badRequest("GRADE_GUESS_INVALID_INPUT");
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) return badRequest("GRADE_GUESS_INVALID_INPUT");
    const text = parsed.data.text;

    // ① 内容线索打分
    const scores = new Map<string, number>();
    for (const rule of PRIMARY_RULES) {
        if (rule.pattern.test(text)) {
            scores.set(rule.grade, (scores.get(rule.grade) ?? 0) + rule.weight);
        }
    }
    const ranked = [...scores.entries()].sort((a, b) => b[1] - a[1]);
    const [topGrade, topScore] = ranked[0] ?? ["", 0];
    const secondScore = ranked[1]?.[1] ?? 0;

    // ② 历史分布（该用户已有错题的年级）
    let historyGrade: string | null = null;
    const history = await prisma.errorItem.groupBy({
        by: ["gradeSemester"],
        where: { userId: user.id, gradeSemester: { not: null } },
        _count: { gradeSemester: true },
        orderBy: { _count: { gradeSemester: "desc" } },
        take: 1,
    });
    if (history.length > 0) historyGrade = history[0].gradeSemester;

    // ③ 融合：内容线索占主导，历史只做兜底/加一分
    if (topGrade && topScore >= 3 && topScore - secondScore >= 2) {
        return NextResponse.json<GradeGuessResponse>({
            suggestion: topGrade,
            confidence: 0.85,
            reason: "题干命中了该年级的教材内容",
        });
    }
    if (topGrade && topScore >= 2) {
        return NextResponse.json<GradeGuessResponse>({
            suggestion: topGrade,
            confidence: 0.6,
            reason: "题干命中了该年级的教材内容（有多处线索冲突，建议核对）",
        });
    }
    if (historyGrade) {
        return NextResponse.json<GradeGuessResponse>({
            suggestion: historyGrade,
            confidence: 0.45,
            reason: "按你已有错题最常用的年级推测",
        });
    }
    return NextResponse.json<GradeGuessResponse>({ suggestion: null, confidence: 0, reason: "没有可用的线索" });
});