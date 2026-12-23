/**
 * 单元讲义素材（2026-12-20）：从题库 BankQuestion 里筛出「知识卡 / 方法卡」
 * 规则来自 .local/analysis/03-replication-plan.md（R1–R5 + 六类分类 + 3-gram 去重）。
 */

import { prisma } from "@/lib/prisma";
import { matchTags, readCurriculum } from "@/lib/review/plan";

export type AssetSection = "method" | "words" | "text" | "writing" | "sentence" | "misc";

export interface UnitAsset {
    id: string;
    section: AssetSection;
    title: string;
    body: string;
    analysis: string;
    answerText: string;
    pageIndex: number | null;
    sourceLabel: string | null;
    chars: number;
}

export interface UnitAssetSet {
    unitId: string;
    unitTitle: string;
    lessons: string[];
    tagNames: string[];
    tagIds: string[];
    assets: UnitAsset[];
    /** 各段是否有素材 */
    gap: AssetSection[];
}

/** R1：习题特征 —— 有这些就不是知识卡（是让娃做的题） */
const EXERCISE_PATTERNS: RegExp[] = [
    /_{2,}/,
    /（\s*）/,
    /[（(]\s*\d+\s*分\s*[）)]/,
    /\[\s*\]/,
    /下面的句子|下列句子|下面的词语|下列词语|下面词语|下面的汉字|下列汉字/,
    /按要求|连一连|排一排|排列顺序|选一选|选词填空|填一填|看拼音写词语|看拼音，写词语|根据课本内容填空|照样子|仿写|改写|改为|改成|缩句|扩句|修改病句|加偏旁|换偏旁|写一写|写句子|画一画|打“√”|画出|读一读|长话短说|体会每组|每组中的两个句子|比一比/, 
];

/** R2：OCR 残句 / 答案页混入 */
const OCR_RESIDUE: RegExp[] = [/原题缺失|页面为参考答案|参考答案，原题干/, /\\begin\{cases\}/, /\|\s*\|\s*\|\s*\|/];

/** 分类关键词（优先级从上到下） */
const CLASSIFY_RULES: { section: AssetSection; keys: RegExp }[] = [
    { section: "method", keys: /阅读方法|阅读要素|阅读策略|提问策略|交流平台|批注|用法/ },
    { section: "words", keys: /易错读音|多音字|形近字|会认字|会写字|词语书写|词语积累|近义词|反义词|成语|名言|古诗|必背|默写|日积月累|书写提示|重点词语|词语|字词/ },
    { section: "text", keys: /课文梳理|课文理解|主旨|主要内容|人物|情节|课文/ },
    { section: "writing", keys: /习作|作文|写作|写话/ },
    { section: "sentence", keys: /句式|修辞|病句|标点|设问|反问|比喻|拟人|关联词|省略号|句子/ },
];

/** 段内排序：按标题关键词（越靠前越先讲） */
const ORDER_KEYS: { re: RegExp; rank: number }[] = [
    { re: /会认字|认字/, rank: 1 },
    { re: /易错读音|读音/, rank: 2 },
    { re: /多音字/, rank: 3 },
    { re: /形近字/, rank: 4 },
    { re: /会写字|词语书写|重点词语|词语/, rank: 5 },
    { re: /词语积累|成语|近义词|反义词/, rank: 6 },
    { re: /句式|句子|修辞|标点|关联词/, rank: 7 },
    { re: /课文/, rank: 8 },
    { re: /日积月累|必背|古诗|名言|默写/, rank: 9 },
];

function cleanTitle(text: string): string {
    const first = (text.trim().split(/\r?\n/)[0] ?? "").trim();
    let title = first
        .replace(/\*\*/g, "")
        .replace(/^[0-9一二三四五六七八九十]+[、.．:：]\s*/, "")
        .replace(/^[\s*·@#📚🔍📖✏️✅❌]+/, "")
        .replace(/\s+/g, " ")
        .trim();
    if (/顾课文|回顾课文/.test(title)) title = "交流平台（回顾课文）";
    return title.slice(0, 24) || "知识卡";
}

function classify(text: string): AssetSection {
    const head = text.slice(0, 60);
    for (const rule of CLASSIFY_RULES) {
        if (rule.keys.test(head)) return rule.section;
    }
    for (const rule of CLASSIFY_RULES) {
        if (rule.keys.test(text)) return rule.section;
    }
    return "misc";
}

function orderRank(asset: UnitAsset): number {
    for (const key of ORDER_KEYS) {
        if (key.re.test(asset.title)) return key.rank;
    }
    return 99;
}

const SECTION_ORDER: AssetSection[] = ["method", "words", "sentence", "text", "writing", "misc"];

/** 把「一个卡里含多个 一、二、三…小节」的大全卡拆成多张小卡（形近字/近义词等） */
function expandAggregates(list: UnitAsset[]): UnitAsset[] {
    const out: UnitAsset[] = [];
    for (const asset of list) {
        const lines = asset.body.split(/\r?\n/);
        const sections: { title: string; lines: string[] }[] = [];
        let current: { title: string; lines: string[] } | null = null;
        const preamble: string[] = [];
        for (const line of lines) {
            const m = line.match(/^[一二三四五六七八九十]+、\s*(.+)$/);
            if (m) {
                current = { title: m[1].trim(), lines: [] };
                sections.push(current);
            } else if (current) {
                current.lines.push(line);
            } else {
                preamble.push(line);
            }
        }
        if (sections.length >= 3) {
            for (const sec of sections) {
                const body = `${sec.title}\n${sec.lines.join("\n")}`.trim();
                if (body.length < 8) continue;
                out.push({ ...asset, title: sec.title.slice(0, 20), body, section: classify(`${sec.title} ${sec.lines.slice(0, 2).join(" ")}`), chars: body.length });
            }
        } else {
            out.push(asset);
        }
    }
    return out;
}

/** 同名小节合并（形近字 两份 → 并集去重） */
function mergeSameTitle(list: UnitAsset[]): UnitAsset[] {
    const groups = new Map<string, UnitAsset[]>();
    for (const asset of list) {
        const key = asset.title.replace(/[：:]\s*$/, "").trim();
        const arr = groups.get(key) ?? [];
        arr.push(asset);
        groups.set(key, arr);
    }
    const out: UnitAsset[] = [];
    for (const [, arr] of groups) {
        if (arr.length === 1) {
            out.push(arr[0]);
            continue;
        }
        arr.sort((a, b) => b.body.length - a.body.length);
        const base = arr[0];
        const lines: string[] = [];
        const seenLines = new Set<string>();
        for (const item of arr) {
            for (const line of item.body.split(/\r?\n/).slice(1)) {
                const key = line.replace(/\s/g, "");
                if (!key || seenLines.has(key)) continue;
                seenLines.add(key);
                lines.push(line);
            }
        }
        const body = `${base.title}\n${lines.join("\n")}`;
        out.push({ ...base, body, analysis: arr.map((a) => a.analysis).sort((a, b) => b.length - a.length)[0] ?? "", answerText: arr.map((a) => a.answerText).sort((a, b) => b.length - a.length)[0] ?? "", chars: body.length });
    }
    return out;
}

/** 3-gram 集合（去空白/标点/星号） */
function trigrams(text: string): Set<string> {
    const norm = text.replace(/[\s\p{P}\p{S}*·]/gu, "");
    const out = new Set<string>();
    for (let i = 0; i + 2 < norm.length; i++) out.add(norm.slice(i, i + 3));
    return out;
}

function jaccard(a: Set<string>, b: Set<string>): number {
    if (a.size === 0 || b.size === 0) return 0;
    let inter = 0;
    for (const x of a) if (b.has(x)) inter += 1;
    return inter / (a.size + b.size - inter);
}

export function isExercise(text: string): boolean {
    const head = text.slice(0, 200);
    if (EXERCISE_PATTERNS.some((re) => re.test(head))) return true;
    // 选择题特征：出现 ≥2 个「单独成行的选项字母」或 A./B. 选项行
    const lines = text.split(/\r?\n/).map((l) => l.trim());
    const bareLetters = lines.filter((l) => /^[A-D][.．、]?$/.test(l)).length;
    const optionLines = lines.filter((l) => /^[A-D][.．、)]\s*\S/.test(l)).length;
    const numberedLetters = lines.filter((l) => /^\d+[.、]\s*[A-D]\s*$/.test(l)).length;
    if (bareLetters >= 2 || optionLines >= 2 || numberedLetters >= 2) return true;
    // 句式练习/缩句扩句卡（不是知识卡）
    if (/缩句|扩句|改为“|改写成|仿写句子|用一连串动词/.test(text)) return true;
    // 缩句示例卡：多条「（n）长句 + 短句」成对出现
    const numbered = lines.filter((l) => /^（\d+）|^\(\d+\)/.test(l)).length;
    const shortNoEnd = lines.filter((l) => l.length > 0 && l.length <= 22 && !/[。！？：:]$/.test(l)).length;
    if (numbered >= 2 && shortNoEnd >= 2) return true;
    // 缩句示例：每条「（n）长句」后面紧跟一个明显更短的句子
    let pairs = 0;
    for (let i = 0; i < lines.length - 1; i++) {
        if (!/^（\d+）|^\(\d+\)/.test(lines[i])) continue;
        const cur = lines[i].length;
        const next = lines[i + 1].length;
        if (next > 0 && next <= Math.max(12, Math.floor(cur / 2)) && next <= 25) pairs += 1;
    }
    if (pairs >= 2) return true;
    return false;
}

export function isOcrResidue(text: string): boolean {
    return OCR_RESIDUE.some((re) => re.test(text));
}

/** 取一个单元的全部知识卡资产（只读，不改库） */
/** 四上各单元古诗归属（用于把错挂到别单元的古诗卡剔掉） */
const POEM_UNIT: Record<string, string> = {
    暮江吟: "U3", 题西林壁: "U3", 雪梅: "U3",
    出塞: "U8", 凉州词: "U8", 夏日绝句: "U8",
    鹿柴: "U1", 嫦娥: "U4", 别董大: "U7",
};

function poemMismatch(text: string, unitId: string): boolean {
    const m = unitId.match(/U(\d+)$/);
    const unitSuffix = m ? `U${m[1]}` : "";
    for (const [poem, owner] of Object.entries(POEM_UNIT)) {
        if (text.includes(poem) && owner !== unitSuffix) return true;
    }
    return false;
}

/** 解析全部单元的课文名（去编号/星号，含「古诗三首：A/B/C」拆分），用于识别串单元内容 */
function buildLessonIndex(): { byUnit: Map<string, Set<string>>; all: Map<string, string> } {
    const byUnit = new Map<string, Set<string>>();
    const all = new Map<string, string>();
    const cur = readCurriculum("chinese");
    if (!cur) return { byUnit, all };
    const units = cur.nodes.filter((n) => n.level === 1);
    const GENERIC = /^(口语交际|习作|语文园地|单元复习|复习|识字|交流平台|词句段运用|日积月累|书写提示|习作例文)/;
    for (const unit of units) {
        const set = new Set<string>();
        const lessons = cur.nodes.filter((n) => n.level > 1 && n.parentId === unit.nodeId);
        for (const l of lessons) {
            let core = l.title.replace(/^\d+\s*/, "").replace(/^\*/, "").trim();
            if (GENERIC.test(core)) continue;
            // 「古诗三首：出塞/凉州词/夏日绝句」→ 拆分
            const parts = core.split(/[：:]/);
            if (parts.length > 1) {
                const tail = parts[1].split(/[\/、]/).map((x) => x.trim()).filter((x) => x.length >= 2);
                for (const p of tail) { set.add(p); if (!all.has(p)) all.set(p, unit.nodeId); }
            }
            const head = parts[0].trim();
            if (head.length >= 2) { set.add(head); if (!all.has(head)) all.set(head, unit.nodeId); }
        }
        byUnit.set(unit.nodeId, set);
    }
    return { byUnit, all };
}

let _lessonIndex: ReturnType<typeof buildLessonIndex> | null = null;
function getLessonIndex() {
    if (!_lessonIndex) _lessonIndex = buildLessonIndex();
    return _lessonIndex;
}

/** 卡片正文是否提到「别的单元」的课文（串单元污染） */
export function mentionsForeignLesson(text: string, unitId: string): boolean {
    const { byUnit, all } = getLessonIndex();
    const own = byUnit.get(unitId) ?? new Set<string>();
    for (const [lesson, owner] of all) {
        if (owner === unitId) continue;
        if (own.has(lesson)) continue;
        if (text.includes(lesson)) return true;
    }
    return false;
}

/** 练习答案卡特征（【示例】、√×、画去…） */
export function isAnswerKeyCard(text: string): boolean {
    return /【示例】|参考答案|画去|[√×]\s*$|^\d+[.、]\s*画|改写成|写成“[^”]+”/.test(text) || /(^|\n)\s*[（(]?\d+[）)]?\s*[×√]/.test(text);
}

export async function loadUnitAssets(userId: string, unitId: string): Promise<UnitAssetSet | null> {
    const curriculum = readCurriculum("chinese");
    if (!curriculum) return null;
    const unit = curriculum.nodes.find((n) => n.nodeId === unitId && n.level === 1);
    if (!unit) return null;
    const lessons = curriculum.nodes
        .filter((n) => n.level > 1 && n.parentId === unit.nodeId)
        .sort((a, b) => a.order - b.order)
        .map((n) => n.title);

    // 只取有题链接的语文标签
    const linkedTagIds = await prisma.$queryRaw<{ tagId: string }[]>`
        SELECT DISTINCT l.tagId as tagId FROM BankTagLink l
        JOIN KnowledgeTag kt ON kt.id = l.tagId WHERE kt.subject = 'chinese'
    `;
    const linkedSet = new Set(linkedTagIds.map((r) => r.tagId));
    const tags = (await prisma.knowledgeTag.findMany({ where: { subject: "chinese" }, select: { id: true, name: true } })).filter((t) => linkedSet.has(t.id));
    const matched = matchTags(unit.title, lessons, tags);
    const tagNames = matched.map((id) => tags.find((t) => t.id === id)?.name ?? "").filter(Boolean);

    let candidates: { id: string; questionText: string; answerText: string | null; analysis: string | null; pageIndex: number | null; sourceLabel: string | null }[] = [];
    if (matched.length > 0) {
        const links = await prisma.bankTagLink.findMany({ where: { tagId: { in: matched } }, select: { questionId: true } });
        const qids = [...new Set(links.map((l) => l.questionId))];
        candidates = await prisma.bankQuestion.findMany({
            where: { userId, id: { in: qids }, subjectKey: "chinese", questionType: { in: ["other", "solution"] } },
            select: { id: true, questionText: true, answerText: true, analysis: true, pageIndex: true, sourceLabel: true },
        });
    }

    const picked: UnitAsset[] = [];
    for (const q of candidates) {
        const text = q.questionText ?? "";
        if (isExercise(text) || isOcrResidue(text) || poemMismatch(text, unitId)) continue;
        if (isAnswerKeyCard(text) || mentionsForeignLesson(text, unitId)) continue;
        // 新教材已删课文 / 明确属于别单元的课文
        if (/西门豹|呼风唤雨/.test(text)) continue;
        if (/梅兰芳/.test(text) && !/U8$/.test(unitId)) continue;
        const analysis = q.analysis ?? "";
        const answer = (q.answerText ?? "").trim();
        const okAnalysis = analysis.includes("考什么");
        const okAnswer = /^(无|略|见原文|（无)/.test(answer) && text.length > 25;
        if (!okAnalysis && !okAnswer) continue;
        const section = classify(text);
        picked.push({
            id: q.id,
            section,
            title: cleanTitle(text),
            body: text,
            analysis,
            answerText: (q.answerText ?? "").trim(),
            pageIndex: q.pageIndex,
            sourceLabel: q.sourceLabel,
            chars: text.length,
        });
    }

    // 丢弃纯汇总卡（考点梳理/单元重点）：整篇重复，难拆
    if (picked.length > 6) {
        for (let i = picked.length - 1; i >= 0; i--) {
            if (/考点梳理|单元重点$|单元知识/.test(picked[i].title)) picked.splice(i, 1);
        }
    }
    // 含多个「一、二、三…」小节的大全卡 → 拆成小卡；同名小节合并
    const expanded = mergeSameTitle(expandAggregates(picked));
    picked.length = 0;
    picked.push(...expanded);

    // 去重：同标题 或 3-gram Jaccard > 0.75 → 留 analysis 更长的
    const sortedByLen = [...picked].sort((a, b) => (b.analysis.length + b.body.length) - (a.analysis.length + a.body.length));
    const kept: UnitAsset[] = [];
    const keptGrams: { asset: UnitAsset; grams: Set<string> }[] = [];
    for (const asset of sortedByLen) {
        const grams = trigrams(asset.body);
        const dup = keptGrams.some((k) => k.asset.title === asset.title || jaccard(k.grams, grams) > 0.75);
        if (dup) continue;
        kept.push(asset);
        keptGrams.push({ asset, grams });
    }

    kept.sort((a, b) => {
        const sa = SECTION_ORDER.indexOf(a.section);
        const sb = SECTION_ORDER.indexOf(b.section);
        if (sa !== sb) return sa - sb;
        const ra = orderRank(a);
        const rb = orderRank(b);
        if (ra !== rb) return ra - rb;
        return (a.pageIndex ?? 999) - (b.pageIndex ?? 999);
    });

    const gap = (["method", "words", "text"] as AssetSection[]).filter((s) => !kept.some((a) => a.section === s));
    return { unitId, unitTitle: unit.title, lessons, tagNames, tagIds: matched, assets: kept, gap };
}
