/**
 * 题库导入的题级闸门：判断一条文本"是不是题目"。
 *
 * 实测教训（2026-11-15 题库体检）：
 *   2201 条题库里有 109 条是从「卷末答案页」抽出来的假题，例如
 *     `（本页为参考答案页，原题题干和选项未显示）答案：B`
 *     `本页答案条目（原题干见试卷）：6 1 4 2 3 5`
 *   这类条目录进题库既不能做题也不能组卷，必须挡在入库之前。
 *
 * 同时踩过的坑（不要重复）：
 *   判断题干里有没有 `1.` `2.` 来识别"多题被合并"是错误的 ——
 *   `Ⅲ. 选出每组单词中不同类的一项。 （ ）1. A.aunt… （ ）2. …` 是正常大题，
 *   大惊小怪会把 64 道好题当垃圾删掉。这里只认「答案页/占位」这类铁证。
 */

export type QuestionRejectReason =
  | "empty"        // 空文本
  | "too-short"    // 短到不可能是独立题目
  | "placeholder"  // 答案页/封面/目录的占位说明
  | "answer-key"   // 一串答案（1.B 2.A 3.C）而不是题目
  | "listening";   // 听力题：没有配套音频，录进题库做不了（用户明确要求不导入）

export interface QuestionVerdict {
  ok: boolean;
  reason?: QuestionRejectReason;
}

/** 占位说明：模型把"本页是答案页/封面"写成了题干的典型句式 */
const PLACEHOLDER_PATTERNS: RegExp[] = [
  /^\s*[（(]?\s*本页/,                 // 「（本页为参考答案页…」「本页答案条目…」
  /^\s*[（(]\s*参考答案/,               // 「（参考答案，原题干未显示）」
  /原题干?未显示/,                      // 「原题题干未显示」「原题干未显示」
  /原题干?见试卷/,                      // 「原题干见试卷」
  /答案页条目/,                         // 「对应答案页条目：13」
  /本页为目录|^（本页为封面/,
  /^\s*[（(]?\s*本页为/,
];

/**
 * 听力题：题目本身只是"听录音选答案"，音频不在题库里，录了也用不上。
 * 只认明确的听力指令，避免误伤（语文"听写"有文字题干，不算）。
 */
const LISTENING_PATTERNS: RegExp[] = [
  /听录音/,
  /听音(频|材料|选|标|连|判断|写)/,
  /听句子|听短文|听对话|听问句|听两遍|听三遍/,
  /听力(部分|理解|题)/,
  /\bListen and\b|\bListen to the\b/i,
];

/** 答案页条目常见形态：`第六单元自主检测 三、D`（卷名 + 大题号 + 极短答案） */
const SECTION_LABEL = /[一二三四五六七八九十]{1,3}\s*[、．]/;
const SECTION_TITLE = /(检测|测试|练习|试卷|单元|期中|期末)/;
const INSTRUCTION = /听|选|填|判断|看|读|写|连|画|改|翻|回|答|完成|根据|下列|下面|要求|把|给|用|计算|解|求|证明|翻译/;

/** 去掉数字/字母/标点后用于判断"有没有实义内容" */
function stripSymbols(text: string): string {
  return text.replace(/[A-DＡ-Ｄ0-9\s.．、，,；;：:()（）[\]【】_\-—…·/"'“”]/g, "");
}

/**
 * 判断一段文本是不是「答案串」而不是题目。
 * 实测教训：英语卷的答案页会被抽成一堆 `1. B  2. A  3. C`，录进题库毫无用处。
 */
export function looksLikeAnswerKey(text: string): boolean {
  const t = (text ?? "").trim();
  if (!t) return true;
  // 只有短到 6 字以下才算空壳；「计算：25×4=」这类真题 9 字，必须放过
  if (t.length < 6) return true;
  if (PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(t))) return true;
  // 形如 1.B 2.A 3.C / 1-D 2-C / 1、A 2、B 连续出现 3 次以上
  if (/(?:\d{1,2}\s*[.．、\-]?\s*[A-DＡ-Ｄ√×✓✗][\s，,；;]?){3,}/.test(t)) return true;
  // 以「答案」开头的整段
  if (/^\s*(参考)?答案/.test(t)) return true;
  // 去掉数字/字母/标点后几乎没有实义汉字，却又出现多个选项字母
  const rest = stripSymbols(t);
  const letters = (t.match(/[A-DＡ-Ｄ]/g) ?? []).length;
  if (rest.length < 12 && letters >= 4) return true;
  // 没有指令句、也没有填空/选项/括号，却是一串「1. 短答 2. 短答 …」→ 这是答案清单
  const hasInstruction = /听|选|填|判断|看|读|写|连|画|改|翻|回|答|完成|根据|下列|下面|要求|把|给|用/.test(t.slice(0, 40));
  if (!hasInstruction && !/[_＿]{2,}|（\s*）|\(\s*\)|A[.．、]/.test(t)) {
    const parts = t.split(/\s*\d{1,2}\s*[.．、]\s*/).filter((part) => part.trim());
    if (parts.length >= 3) {
      const avg = parts.reduce((sum, part) => sum + part.trim().length, 0) / parts.length;
      if (avg <= 12) return true;
    }
  }
  return false;
}

/** 卷名 + 大题号 + 答案式内容，且没有指令句/问句/括号/填空 → 判定为答案页条目 */
function isSectionAnswerEntry(text: string): boolean {
  if (!SECTION_TITLE.test(text) || !SECTION_LABEL.test(text)) return false;
  if (INSTRUCTION.test(text)) return false;
  if (/[？?（(]|_{2,}|＿/.test(text)) return false;
  // 短条目（≤30 字）直接算；更长的必须是「1. … 2. …」这种多条答案或带"示例"字样
  if (text.length <= 30) return true;
  if (/示例|参考|答案/.test(text)) return true;
  const numbered = text.split(/\s*\d{1,2}\s*[.．、]\s*/).filter((part) => part.trim().length > 0);
  return numbered.length >= 3;
}

/** 带原因的判断，便于入库时统计「因何被拦」 */
export function assessQuestionText(text: string): QuestionVerdict {
  const t = (text ?? "").trim();
  if (!t) return { ok: false, reason: "empty" };
  if (t.length < 8) return { ok: false, reason: "too-short" };
  if (PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(t))) return { ok: false, reason: "placeholder" };
  if (LISTENING_PATTERNS.some((pattern) => pattern.test(t))) return { ok: false, reason: "listening" };
  if (looksLikeAnswerKey(t)) return { ok: false, reason: "answer-key" };
  if (isSectionAnswerEntry(t)) return { ok: false, reason: "answer-key" };
  return { ok: true };
}
