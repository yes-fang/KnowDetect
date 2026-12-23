/**
 * 题库质量闸门（P0-M1，2026-12-14）
 *
 * 统一校验入口：所有入库/编辑/导入的题目都必须过 computeQualityIssues()，
 * 得到 qualityStatus + qualityIssues。学生端取题一律用 studentVisibleWhere()，
 * 保证隔离题（QUARANTINED/DEPRECATED）不会进入练习、组卷、举一反三。
 *
 * 状态语义：
 *  - PENDING_AUDIT  新导入待校验（未跑校验规则）
 *  - PUBLISHED      通过硬闸门，可进入练习/组卷/举一反三
 *  - QUARANTINED    硬阻断：无法正常作答（缺选项/缺答案/必配图缺失）
 *  - NEEDS_REVIEW   有质量疑点但可作答（无大碍的元数据缺失）
 *  - DEPRECATED     作废（人工/导入确认，不再投递）
 */

export const QUALITY_STATUS = {
  PENDING_AUDIT: "PENDING_AUDIT",
  PUBLISHED: "PUBLISHED",
  QUARANTINED: "QUARANTINED",
  NEEDS_REVIEW: "NEEDS_REVIEW",
  DEPRECATED: "DEPRECATED",
} as const;

export type QualityStatus = (typeof QUALITY_STATUS)[keyof typeof QUALITY_STATUS];

export const QUALITY_RULE_VERSION = 1;

/** 题干明确依赖配图的关键词：缺图则不可作答 */
const FIGURE_MARKERS = [
  "如图",
  "见图",
  "下图",
  "图示",
  "右图",
  "左图",
  "看图",
  "观察图",
];

export interface QuestionQualityInput {
  questionText?: string | null;
  questionType?: string | null;
  answerText?: string | null;
  optionsJson?: string | null;
  figuresJson?: string | null;
  figureSvg?: string | null;
  figureImageUrl?: string | null;
  status?: string | null; // approved | pending（题库自身状态）
}

export interface QualityResult {
  status: QualityStatus;
  issues: string[];
}

function hasFigureAssets(q: QuestionQualityInput): boolean {
  return Boolean(
    (q.figuresJson && q.figuresJson !== "" && q.figuresJson !== "[]") ||
      (q.figureSvg && q.figureSvg !== "") ||
      (q.figureImageUrl && q.figureImageUrl !== "")
  );
}

function mentionsFigure(q: QuestionQualityInput): boolean {
  const text = q.questionText ?? "";
  return FIGURE_MARKERS.some((m) => text.includes(m));
}

function isChoiceQuestion(q: QuestionQualityInput): boolean {
  const t = (q.questionType ?? "").toLowerCase();
  return t.includes("choice") || t.includes("选择");
}

/** 是否选项齐全：选择题需要至少 2 个有效选项 */
function hasValidOptions(q: QuestionQualityInput): boolean {
  if (!q.optionsJson || q.optionsJson === "" || q.optionsJson === "[]") return false;
  try {
    const opts = JSON.parse(q.optionsJson) as Array<{ label?: string; text?: string }>;
    if (!Array.isArray(opts)) return false;
    const valid = opts.filter((o) => o && (typeof o.label === "string" || typeof o.text === "string"));
    return valid.length >= 2;
  } catch {
    return false;
  }
}

/**
 * 逐条计算质量状态。规则按「影响作答能力」分级：
 *  - 硬阻断（QUARANTINED）：选择题无有效选项、缺答案、题干要求看图但没有图资源
 *  - 待审核（NEEDS_REVIEW）：questionType 缺失（可作答，但依赖题型的下游需按能力过滤）
 *  - 其余正常 → PUBLISHED
 */
export function computeQualityIssues(q: QuestionQualityInput): QualityResult {
  const issues: string[] = [];

  // 1. 依赖配图但无图资源（硬阻断）
  if (mentionsFigure(q) && !hasFigureAssets(q)) {
    issues.push("missing_figure");
  }

  // 2. 选择题缺有效选项（硬阻断）
  if (isChoiceQuestion(q) && !hasValidOptions(q)) {
    issues.push("missing_options");
  }

  // 3. 缺答案（解析可缺，答案必须。计算题等可以没有长解析但不能没有标准答案）
  const answer = (q.answerText ?? "").trim();
  if (!answer) {
    issues.push("missing_answer");
  }

  if (issues.length > 0) {
    return { status: QUALITY_STATUS.QUARANTINED, issues };
  }

  // 4. 题型缺失 → NEEDS_REVIEW（可作答，仅元数据疑点）
  if (!q.questionType || q.questionType.trim() === "") {
    return { status: QUALITY_STATUS.NEEDS_REVIEW, issues: ["missing_type"] };
  }

  return { status: QUALITY_STATUS.PUBLISHED, issues: [] };
}

/** 学生端可见条件：qualityStatus=PUBLISHED（需求明确只投合格题；NEEDS_REVIEW 由具体功能判断） */
export function studentVisibleWhere(): { qualityStatus: string } {
  return { qualityStatus: QUALITY_STATUS.PUBLISHED };
}

/** 与题库自身 status（approved/pending）合并的学生可见条件 */
export function studentVisibleWhereFull(): { status: string; qualityStatus: string } {
  return { status: "approved", qualityStatus: QUALITY_STATUS.PUBLISHED };
}