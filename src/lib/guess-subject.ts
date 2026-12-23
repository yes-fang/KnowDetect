/** 小学作业的学科粗判（按题干关键词打分），用于批改作业入库时补上学科 */

export type SubjectKey = "math" | "chinese" | "english" | "science";

/**
 * 语文题特有的题型词。
 * 旧表只有「阅读/短文/古诗/词语…」，实测会漏掉大量真实语文作业：
 * 「⑦《暮江吟》【唐】白居易」「①立了秋，____」「倔（jiān jiàng）硬」
 * 这类题一个数学词都不命中，返回 null → subjectId 为空 → 错题本任何学科视图里都看不到（静默丢数据）。
 * 注意：不要用「《》」当语文标记——数学情境题也带书名号（《武BOT》转发68万次），会误判。
 */
const CHINESE_TYPED_WORDS = [
    "字音", "注音", "选自", "名曰", "解释意思", "组词", "成语", "谚语", "格言", "诗句", "诗人",
    "默写", "背诵", "日积月累", "课文内容", "照样子", "缩句", "扩句", "比喻", "拟人", "反问",
    "部首", "偏旁", "笔顺", "标点", "名言", "名句", "警句", "俗语", "文学家", "多音",
];

const RULES: { key: SubjectKey; words: string[]; weight: number }[] = [
    {
        key: "english",
        words: ["english", "yes", "no", "how", "what", "is ", "are ", "am ", "the ", "letter", "word"],
        weight: 3,
    },
    {
        key: "english",
        words: ["发音", "读音", "单词", "字母", "同音", "音标", "听力", "补全对话", "英"],
        weight: 3,
    },
    {
        key: "chinese",
        words: [
            "阅读", "短文", "古诗", "课文", "拼音", "词语", "造句", "作文", "多音字", "近义词", "反义词",
            "描写", "段落", "作者", "文言",
            ...CHINESE_TYPED_WORDS,
        ],
        weight: 3,
    },
    {
        key: "science",
        words: ["实验", "空气", "声音", "植物", "动物", "电路", "溶解", "蒸发", "测量", "观察记录", "科学"],
        weight: 3,
    },
    {
        key: "math",
        words: [
            "计算", "竖式", "脱式", "得数", "面积", "周长", "角", "多少", "剩下", "平均", "倍",
            "千米", "千克", "元", "吨", "厘米", "米", "小时", "分钟",
            // 几何（四年级「平行与垂直」单元）：题干常无数字无符号，不补词会被纯文字兜底误判成语文
            "平行", "垂直", "相交", "直线", "射线", "线段", "直角", "锐角", "钝角", "平角", "周角",
            "量角器", "三角尺", "垂线", "垂足", "梯形", "平行四边形", "三角形", "长方形", "正方形",
            "对称", "平移", "旋转", "数对", "条形统计图", "折线统计图", "扇形统计图", "度数",
        ],
        weight: 2,
    },
];

/** 数学符号密集也算数学 */
function symbolScore(text: string): number {
    const hits = (text.match(/[×÷±≈＝=<>°√²]/g) ?? []).length;
    return Math.min(6, hits);
}

/** 去掉开头题号（「（11）」「1.」「①」「第12题」）——判断「有没有数字」时不能把题号算进去 */
const LEADING_LABEL = /^(?:第\s*[0-9]+\s*题|[（(]\s*[0-9]+\s*[）)]|[0-9]+[.、．]|[①-⑳])\s*/;

/** 去掉行内空白后的题号前缀（题干常以全角空格缩进） */
function stripLeadingLabel(text: string): string {
    let current = text.trim();
    // 连续剥：既可能先是题号再是圈号，也可能反过来
    for (let i = 0; i < 3; i += 1) {
        const next = current.replace(LEADING_LABEL, "");
        if (next === current) break;
        current = next;
    }
    return current;
}

/**
 * 纯文字兜底：小学四科里，去掉题号后**既没有数字也没有运算符号**、且没命中英语/科学词，
 * 只可能是语文（古诗、谚语、字音、选自、解释意思…这类题一个数字都没有）。
 * 不设这条时这类题返回 null，而 subjectId 为 null 的错题不属于任何学科视图 → 用户在错题本里看不到它。
 */
function looksLikeChineseText(text: string, scores: Record<SubjectKey, number>): boolean {
    if (scores.english > 0 || scores.science > 0) return false;
    const body = stripLeadingLabel(text);
    if (/[0-9０-９]/.test(body)) return false;
    if (/[×÷±≈＝=<>°√²]/.test(body)) return false;
    const hanCount = (body.match(/[\u4e00-\u9fff]/g) ?? []).length;
    return hanCount >= 6;
}

export function guessSubjectKey(text: string | null | undefined): SubjectKey | null {
    const content = (text ?? "").toLowerCase();
    if (content.trim().length === 0) return null;

    const scores: Record<SubjectKey, number> = { math: 0, chinese: 0, english: 0, science: 0 };
    for (const rule of RULES) {
        for (const word of rule.words) {
            if (content.includes(word.toLowerCase())) scores[rule.key] += rule.weight;
        }
    }
    scores.math += symbolScore(content);

    const ranked = (Object.keys(scores) as SubjectKey[]).sort((a, b) => scores[b] - scores[a]);
    const [top, second] = ranked;
    if (scores[top] === 0) {
        return looksLikeChineseText(content, scores) ? "chinese" : null;
    }
    // 差距太小则不硬判，交给用户（能走到这里说明至少命中了一个词）
    if (scores[top] - scores[second] < 2) return null;
    return top;
}
