/**
 * 单元讲义规则拼装（2026-12-20）：题库知识卡 → 四段式 Markdown（不调 AI）。
 * 段：①本单元学什么 ②阅读理解重点方法 ③孩子易错点 ④复习建议
 */

import { prisma } from "@/lib/prisma";
import type { UnitAsset, UnitAssetSet } from "@/lib/review/unit-assets";
import { loadUnitAssets, mentionsForeignLesson } from "@/lib/review/unit-assets";

export interface HandoutBlockDraft {
    title: string;
    text: string;
}

export interface BuiltUnitHandout {
    unitId: string;
    unitTitle: string;
    blocks: HandoutBlockDraft[];
    assets: UnitAsset[];
    gaps: string[];
    errorCount: number;
}

const SECTION_LABEL: Record<string, string> = {
    method: "阅读方法",
    words: "字词",
    sentence: "句式与语言",
    text: "课文",
    writing: "习作",
    misc: "其他",
};

/** 旧教材课文（2026 新教材四上已删/挪），讲义里出现即删该行 */
const OLD_TEXTBOOK = ["走月亮", "呼风唤雨的世纪", "蝴蝶的家", "乌塔", "赠刘景文", "荷尽已无擎雨盖", "菊残犹有傲霜枝", "一年好景君须记", "最是橙黄橘绿时"];
const DROP_TOKENS = ["（书写框）", "（略）", "原题缺失", "页面为参考答案"];

const PINYIN_RE = "[a-zA-Zāáǎàōóǒòēéěèīíǐìūúǔùǖǘǚǜü]+";

/** 把「不要写成X / 不是X / 别…」这类否定提示改成正向表述（避免娃记住错的形式） */
function neutralizeNegative(line: string): string {
    let t = line;
    t = t.replace(/[，,]?\s*不要写成?[“"][^”"]{1,6}[”"]/g, "");
    t = t.replace(/[，,]?\s*不要写成?[^，。；）)]{1,12}/g, "");
    t = t.replace(/[，,]?\s*不是[^，。；）)]{1,8}/g, "");
    t = t.replace(/[，,]?\s*不要[^，。；）)]{0,12}/g, "");
    t = t.replace(/[，,]?\s*别(?:写成?|读成?)[^，。；）)]{1,12}/g, "");
    t = t.replace(/避免(写错别字|错别字)?/g, "把字形写对");
    t = t.replace(/注意注意/g, "注意");
    t = t.replace(/[，,]\s*([（)）])/g, "$1");
    t = t.replace(/，\s*。/g, "。");
    return t.trim();
}

/** 形近字小节整理：-X（a）—Y（b） 统一成 X（a）　Y（b），并去掉与上文重复的字组 */
function tidySimilarChars(lines: string[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of lines) {
        let line = raw.replace(/^[-·]\s*/, "");
        line = line.replace(/([\u4e00-\u9fa5])[（(]([^）)]{1,4})[）)]\s*[—\-–]\s*([\u4e00-\u9fa5])[（(]([^）)]{1,4})[）)]/g, "$1（$2）　$3（$4）");
        const chars = [...line.matchAll(/([\u4e00-\u9fa5])[（(]/g)].map((m) => m[1]);
        if (chars.length === 2 && chars.every((ch) => seen.has(ch))) continue;
        for (const ch of chars) seen.add(ch);
        out.push(line);
    }
    return out;
}

/** 清洗卡片正文：删旧教材行/占位符；合并「同一字多个读音」碎片（归多音字）；词表加宽空格 */
function cleanLines(text: string, multi: Map<string, { py: string; word: string }[]>): string[] {
    const out: string[] = [];
    for (const raw of text.split(/\r?\n/)) {
        let line = raw.trim().replace(/\*\*/g, "").replace(/^\*+|\*+$/g, "").trim();
        if (!line) continue;
        if (DROP_TOKENS.some((t) => line.includes(t))) continue;
        if (OLD_TEXTBOOK.some((t) => line.includes(t))) continue;
        if (/^[A-D][.．、]?\s*$/.test(line)) continue;            // 裸露的选项字母（A/B/C/D）
        if (/^\d+[.．、]\s*[A-D]\s*$/.test(line)) continue;        // 2. B
        if (/^\d+[.．、]\s*（\d+）[\s\S]*[A-D]/.test(line)) continue; // 3. （1）C（2）C
        if (/^\d+[.．、]?\s*[（(]\d+[）)]\s*[A-D]\s*$/.test(line)) continue;
        if (/^[@#📚🔍📖✏️]/.test(line)) line = line.replace(/^[@#📚🔍📖✏️\s]+/, "");

        // 同一字在一行里出现多个读音（如 薄(bó)薄弱 薄(báo)薄饼）→ 从字词清单里移除，归入多音字
        const tokens = line.split(/[ \t]+/).filter(Boolean);
        const byChar = new Map<string, { py: string; word: string }[]>();
        for (const token of tokens) {
            const m = token.match(new RegExp(`^([\\u4e00-\\u9fa5])[（(](${PINYIN_RE})[）)]\\S*$`));
            if (!m) continue;
            const [, ch, py] = m;
            const list = byChar.get(ch) ?? [];
            const word = token.replace(/^[^（(]*[（(]|\S*[）)].*$/g, "") || token;
            list.push({ py, word: token.replace(new RegExp(`^([\\u4e00-\\u9fa5])[（(]${PINYIN_RE}[）)]`), "$1") });
            byChar.set(ch, list);
        }
        const dupChars = [...byChar.entries()].filter(([, list]) => new Set(list.map((x) => x.py)).size >= 2);
        if (dupChars.length > 0) {
            for (const [ch, list] of dupChars) {
                multi.set(ch, [...(multi.get(ch) ?? []), ...list]);
            }
            const kept = tokens.filter((t) => {
                const m = t.match(new RegExp(`^([\\u4e00-\\u9fa5])[（(]`));
                return !(m && dupChars.some(([ch]) => ch === m[1]));
            });
            line = kept.join(" ");
            if (!line) continue;
        }

        // 词表加宽空格（≥3 个短词、无句末标点 → 用全角空格分隔，避免太挤）
        const parts = line.split(/[ \t]+/).filter(Boolean);
        const isWordList = parts.length >= 3
            && parts.every((t) => t.length <= 16 && !/[。！？；，]/.test(t))
            && !/[。！？；]/.test(line);
        if (isWordList) line = parts.join("　");
        out.push(neutralizeNegative(line));
    }
    return out;
}

/** 正文首行若是「会认字：」「会写字词：」这类小标题 → 用作小节标题并从正文去掉 */
function extractHeading(body: string): { heading: string | null; rest: string } {
    const KW = "会认字|会写字词|会写字|词语书写|重点词语|多音字|形近字|易错读音|近义词|反义词|词语积累|必背名句|必背古诗|日积月累|书写提示|课文梳理|课文理解|句子赏析|阅读方法|习作|考点";
    const lines = body.split(/\r?\n/);
    const first = (lines[0] ?? "").replace(/\*/g, "").replace(/^[@#📚🔍📖✏️\s]+/, "").trim();
    const m = first.match(new RegExp(`^(${KW})\\s*[：:]?\\s*(.*)$`));
    if (!m) return { heading: null, rest: body };
    const label = m[1];
    const cand = m[2].replace(/\*+/g, "").trim();
    const isKeyword = (text: string) => new RegExp(`^(${KW})$`).test(text);
    let heading = label;
    let restLines = lines.slice(1);
    if (isKeyword(cand)) {
        heading = cand;                       // 考点：必背古诗 → 必背古诗
    } else if (label === "考点" && cand) {
        heading = cand;                       // 考点：xxx → xxx
    } else if (m[2].trim()) {
        restLines = [m[2], ...restLines];     // 标签后面的内容保留在正文
    }
    return { heading, rest: restLines.join("\n") };
}

/** 去掉题干第一行（标题），返回正文 */
function bodyWithoutTitle(asset: UnitAsset): string {
    const lines = asset.body.trim().split(/\r?\n/);
    if (lines.length <= 1) return asset.body.trim();
    return lines.slice(1).join("\n").trim() || asset.body.trim();
}

function sourceLine(asset: UnitAsset): string {
    const where = asset.pageIndex != null ? `第${asset.pageIndex + 1}页` : "题库";
    return `> 来源：${where} · ${asset.title} · 题库 #${asset.id.slice(0, 8)}`;
}

/** 从卡片里建「词→正确读音」索引（用于把「不要读成X」改成 ✅/❌ 对比） */
function buildPinyinIndex(assets: UnitAsset[]): Map<string, string> {
    const index = new Map<string, string>();
    const py = "[a-zA-Zāáǎàōóǒòēéěèīíǐìūúǔùǖǘǚǜü]+";
    for (const asset of assets) {
        for (const line of asset.body.split(/\r?\n/)) {
            // 多音字格式：薄：bò（薄荷）
            for (const m of line.matchAll(new RegExp(`([\\u4e00-\\u9fa5])[：:]\\s*(${py})[（(]([\\u4e00-\\u9fa5]{1,4})[）)]`, "g"))) {
                index.set(m[3], m[2]);
            }
            // 词（音）格式：屹（yì）立 / 食盐（yán）
            for (const m of line.matchAll(new RegExp(`([\\u4e00-\\u9fa5]{1,4})[（(](${py})[）)]`, "g"))) {
                if (!index.has(m[1])) index.set(m[1], m[2]);
            }
            // 读音后跟例词：bò（薄荷）→ 薄荷
            for (const m of line.matchAll(new RegExp(`(${py})[（(]([\\u4e00-\\u9fa5]{1,4})[）)]`, "g"))) {
                if (!index.has(m[2])) index.set(m[2], m[1]);
            }
            // 字（音）后跟字：屹（yì）立 → 屹立
            for (const m of line.matchAll(new RegExp(`([\\u4e00-\\u9fa5])[（(](${py})[）)]([\\u4e00-\\u9fa5])`, "g"))) {
                index.set(m[1] + m[3], m[2]);
                if (!index.has(m[1])) index.set(m[1], m[2]);
            }
        }
    }
    return index;
}

/** 把「不要读成…」这类否定句改成 ✅/❌ 对比（正面呈现，避免娃记住错的那个） */
export function stylePitfall(sentence: string, index: Map<string, string>): string {
    const t = sentence.trim().replace(/^\d+[.、]\s*/, "");
    const py = "[a-zA-Zāáǎàōóǒòēéěèīíǐìūúǔùǖǘǚǜü]+";
    let m = t.match(new RegExp(`(?:不要)?把?[“"]([^”"]{1,8})[”"]的\\s*(${py})\\s*读成\\s*(${py})`));
    if (m) return `${m[1]}：${m[2]} ✅ ｜ ${m[3]} ❌`;
    m = t.match(new RegExp(`[“"]([^”"]{1,8})[”"]不要(?:误)?读成\\s*(${py})`));
    if (m) {
        const word = m[1];
        const correct = index.get(word) ?? index.get(word[0]) ?? "";
        return correct ? `${word}：${correct} ✅ ｜ ${m[2]} ❌` : `${word}：✅ 读对 ｜ ${m[2]} ❌`;
    }
    m = t.match(new RegExp(`[“"]([^”"]{1,6})[”"]和[“"]([^”"]{1,6})[”"]偏旁不同`));
    if (m) {
        const pa = index.get(m[1]) ?? "";
        const pb = index.get(m[2]) ?? "";
        return `形近字对比：${m[1]}${pa ? `（${pa} ✅）` : ""} ｜ ${m[2]}${pb ? `（${pb} ✅）` : ""}——偏旁相同、右半不同，写字时看清`;
    }
    m = t.match(/笔画繁多[^。]*如([^。]+)[。]?$/);
    if (m) return `书写练习（笔画多，慢写、写对）：${m[1].replace(/等$/, "")}`;
    if (/不要|别|勿|勿|误读|混淆/.test(t)) {
        const softened = neutralizeNegative(t);
        return softened ? `小提示：${softened}` : "";
    }
    return t;
}

/** 从 analysis 抽「3. 易错点 / 易错点：」后面那句 */
export function extractPitfall(analysis: string): string {
    const m = analysis.match(/易错点[：:]\s*(.+)/);
    if (!m) return "";
    return m[1].replace(/^\d+[.、]\s*/, "").trim().slice(0, 120);
}

/** 从 analysis 抽「2. 怎么用 / 怎么用：」 */
export function extractHowTo(analysis: string): string {
    const m = analysis.match(/怎么用[：:]\s*([\s\S]*?)(?=\n?\s*3[.、]\s*易错点|$)/);
    return m ? m[1].trim().slice(0, 400) : "";
}

function lessonCores(lessons: string[]): string[] {
    return lessons
        .map((l) => l.replace(/^\d+\s*/, "").replace(/^\*/, "").replace(/（.*?）/g, "").trim())
        .map((l) => l.split(/[：:（(]/)[0].trim())
        .filter((k) => k.length >= 2 && !/^(口语交际|习作|语文园地|单元复习|复习|识字)$/.test(k));
}

/** 查孩子的错题：题干命中本单元课文名/单元名关键词 */
async function loadUnitErrors(userId: string, unitTitle: string, lessons: string[]) {
    const cores = lessonCores(lessons);
    const unitCore = unitTitle.replace(/^第[一二三四五六七八九十]+单元\s*/, "").trim();
    const keys = [...new Set([...cores, unitCore.slice(0, 4)])].filter((k) => k.length >= 2);
    if (keys.length === 0) return [];
    const rows = await prisma.errorItem.findMany({
        where: { userId, OR: keys.map((k) => ({ questionText: { contains: k } })) },
        select: { id: true, shortId: true, questionText: true, answerText: true, wrongAnswerText: true },
        orderBy: { createdAt: "desc" },
        take: 5,
    });
    return rows;
}

/** 按空格切词，但不切开括号内的拼音（如「蔡桓侯(huán hóu)」） */
function splitWordTokens(line: string): string[] {
    const out: string[] = [];
    let cur = "";
    let depth = 0;
    for (const ch of line.trim()) {
        if (ch === "（" || ch === "(") depth += 1;
        if (ch === "）" || ch === ")") depth = Math.max(0, depth - 1);
        if ((ch === " " || ch === "　" || ch === "\t") && depth === 0) {
            if (cur) out.push(cur);
            cur = "";
        } else {
            cur += ch;
        }
    }
    if (cur) out.push(cur);
    return out;
}

/** 多行词表 → ```grid 围栏（列对齐；行内用全角空格分隔的词） */
export function toGridBlock(lines: string[], maxColsHint?: number): string | null {
    const tokens = lines
        .map((line) => line.replace(/^[-·]\s*/, "").trim())
        .filter(Boolean)
        .flatMap((line) => splitWordTokens(line));
    if (tokens.length < 4) return null;
    if (tokens.some((t) => t.length > 16)) return null;
    const shortWords = tokens.every((t) => t.length <= 4 && !/[（(]/.test(t));
    const maxCols = Math.max(2, Math.min(maxColsHint ?? (shortWords ? 6 : 4), tokens.length));
    const rows: string[][] = [];
    for (let i = 0; i < tokens.length; i += maxCols) rows.push(tokens.slice(i, i + maxCols));
    if (rows.length < 2) return null;
    return "```grid\n" + rows.map((r) => r.join(" | ")).join("\n") + "\n```";
}

/** 把一段行里的「连续词表行」渲染成 grid 块，其余原样（保留标题/说明） */
function renderTokenBlocks(lines: string[], seenTokens?: Set<string>): string {
    const out: string[] = [];
    let buf: string[] = [];
    const flush = () => {
        if (buf.length === 0) return;
        const filtered = seenTokens
            ? buf.map((line) => splitWordTokens(line).filter((t) => {
                  const key = t.trim();
                  if (!key) return false;
                  if (seenTokens.has(key)) return false;
                  seenTokens.add(key);
                  return true;
              }).join("　")).filter((line) => line.trim())
            : buf;
        const grid = filtered.length > 0 ? toGridBlock(filtered) : null;
        out.push(grid ?? filtered.join("\n"));
        buf = [];
    };
    let singleRun: string[] = [];
    const flushSingle = () => {
        if (singleRun.length >= 3) {
            const tokens = singleRun.map((t) => t.trim()).filter((t) => {
                if (!seenTokens) return true;
                if (seenTokens.has(t)) return false;
                seenTokens.add(t);
                return true;
            });
            if (tokens.length < 3) { out.push(...singleRun); singleRun = []; return; }
            const rows: string[][] = [];
            for (let i = 0; i < tokens.length; i += 6) rows.push(tokens.slice(i, i + 6));
            out.push("```grid\n" + rows.map((r) => r.join(" | ")).join("\n") + "\n```");
        } else if (singleRun.length > 0) {
            const lastIdx = out.length - 1;
            if (lastIdx >= 0 && out[lastIdx].startsWith("```grid")) {
                // 并入上一个 grid（按 6 列补齐一行）
                const gridLines = out[lastIdx].split("\n").slice(1, -1).map((r) => r.split(" | ").map((c) => c.trim()).filter(Boolean));
                const tokens = gridLines.flat();
                for (const t of singleRun) tokens.push(t.trim());
                const rows: string[][] = [];
                for (let i = 0; i < tokens.length; i += 6) rows.push(tokens.slice(i, i + 6));
                out[lastIdx] = "```grid\n" + rows.map((r) => r.join(" | ")).join("\n") + "\n```";
            } else {
                out.push(...singleRun);
            }
        }
        singleRun = [];
    };
    const expanded: string[] = [];
    for (const line of lines) {
        const m = line.match(/^(.*?)(多音字)[：:]\s*(.+)$/);
        if (m && m[1].trim().length > 0) {
            expanded.push(m[1].trim());
            expanded.push(`**${m[2]}**`);
            for (const seg of m[3].split(/[；;]/)) {
                if (seg.trim()) expanded.push(`- ${seg.trim()}`);
            }
        } else {
            expanded.push(line);
        }
    }
    lines = expanded;
    for (const line of lines) {
        if (/^\*\*/.test(line.trim())) { flush(); flushSingle(); out.push(line); continue; }
        const wasBullet = /^- /.test(line.trim());
        const tokens = splitWordTokens(line.replace(/^[-·]\s*/, ""));
        const isSingleToken = tokens.length === 1 && tokens[0].length <= 8 && !/。$|：$|[，,；;]/.test(tokens[0]);
        if (isSingleToken) { flush(); singleRun.push(tokens[0]); continue; }
        flushSingle();
        const rawTokens = splitWordTokens(line.replace(/^[-·]\s*/, ""));
        const wordToken = /^[\u4e00-\u9fa5]{1,8}(?:[（(][a-zA-Zāáǎàōóǒòēéěèīíǐìūúǔùǖǘǚǜü\s]+[）)])?$/;
        const isTokenList = (tokens.length >= 2 && tokens.every((t) => t.length <= 16) && !/。$|：$/.test(line.trim()))
            || (rawTokens.length >= 2 && rawTokens.every((t) => wordToken.test(t)) && !/[。：:，,]/.test(line.trim()));
        if (isTokenList) buf.push(line);
        else { flush(); out.push(wasBullet ? line : line); }
    }
    flushSingle();
    flush();
    return out.join("\n");
}

/** 教材「语文园地·词句段运用」补充内容（家长提供实拍图核对，U1） */
const EXTRA_SECTIONS: Record<string, string[]> = {
    "KP-P-CHN-TCB-4A-U1": [
        "**词句段运用（语文园地一）**",
        "读下面的词语，你想到了什么画面？",
        "- 人声鼎沸：广场上人山人海，欢声笑语，十分热闹。",
        "- 锣鼓喧天：一群人敲锣打鼓欢庆新店开业，或过新年时扭秧歌、舞狮子的画面。",
        "- 震耳欲聋：过春节人们燃放烟花爆竹，或雨天打雷，或球场上观众呐喊助威的画面。",
        "- 响彻云霄：拔河比赛时，大家都在为各自的队伍加油助威，呐喊声穿过云层直达高空。",
        "- 低声细语：教室的一角，几个同学在小声讨论着问题。",
        "- 窃窃私语：自习课上，两个好朋友头挨着头说悄悄话。",
        "- 鸦雀无声：同学们坐在阅览室里认真看书，四周非常安静。",
        "- 悄无声息：雪花从高空落下来，没有一点声音。",
        "**用加点词语描绘事物（例）**",
        "- 风：忽然，一阵风从操场那头窜过来。霎时，校园的彩旗哗啦啦地抖着，梧桐叶不停地翻身，草坪上的草使劲地摇头。",
        "- 烟花：烟花表演即将开始。忽然，“砰”的一声，一枚枚烟花冲上云霄，顿时整片夜空被点亮。",
        "- 雷雨：午后的天空说变就变，刚才还是烈日当空，转眼间乌云密布。忽然，亮起一道闪电，炸响一声巨雷，紧接着就下起了大雨。一会儿工夫，地上就水流成河了。",
        "- 小狗：小狗听到响声，顿时站起来，警惕地望着门口，过了一会儿才安静下来。",
    ],
};

function buildSection1(set: UnitAssetSet, multi: Map<string, { py: string; word: string }[]>, seen: Set<string>, seenTokens: Set<string>): string {
    const groups = new Map<string, UnitAsset[]>();
    for (const a of set.assets) {
        if (a.section === "method") continue;
        const list = groups.get(a.section) ?? [];
        list.push(a);
        groups.set(a.section, list);
    }
    if (groups.size === 0) return "## 一、本单元学什么（知识点清单）\n\n（本单元题库暂无知识点卡）";
    const fallbackTitle: Record<string, string> = { words: "词语与字词", sentence: "句子与书写", text: "课文理解", writing: "习作要点", misc: "补充素材" };
    const usedTitles = new Set<string>();
    const parts: string[] = ["## 一、本单元学什么（知识点清单）"];
    if (set.assets.length <= 3) {
        parts.push(`> ⚠️ 本单元题库可用卡片只有 ${set.assets.length} 张（素材不足），下面只列现有内容，缺的部分没有编造。`);
    }
    let idx = 0;
    for (const section of ["words", "sentence", "text", "writing", "misc"]) {
        const list = groups.get(section);
        if (!list || list.length === 0) continue;
        idx += 1;
        parts.push(`### ${idx}. ${SECTION_LABEL[section] ?? section}（${list.length} 张卡）`);
        const sources: string[] = [];
        for (const asset of list) {
            const { heading, rest } = extractHeading(asset.body);
            let title = (heading ?? asset.title).replace(/[：:]\s*$/, "").trim();
            // 首行像正文/被截断 → 用兜底标题
            if (title.length >= 16 || (title.length >= 12 && !/[。！？：:]$/.test(title))) {
                if (/ABAC|AABB|四字词语|近义词|反义词/.test(asset.body)) title = "词语积累";
                else if (/赏析/.test(asset.body)) title = "句子赏析";
                else if (/记叙了|讲述了|描写了|课文/.test(asset.body)) title = "课文理解";
                else if (/句式|修辞|比喻|拟人/.test(asset.body)) title = "句子练习";
                else title = `补充：${(asset.body.replace(/\s+/g, "").slice(0, 8) || "素材")}`;
            }
            let n = 2;
            const base = title;
            while (usedTitles.has(title)) title = `${base} ${n++}`;
            usedTitles.add(title);
            const firstLine = (asset.body.split(/\r?\n/)[0] ?? "").trim();
            const source = heading ? rest : (firstLine.length <= 12 ? bodyWithoutTitle(asset) : asset.body);
            const lines = cleanLines(source, multi).filter((line) => {
                const key = line.replace(/[\s\p{P}*·]/gu, "");
                if (key.length >= 12) {
                    if (seen.has(key)) return false;
                    seen.add(key);
                }
                return true;
            });
            if (title.startsWith("补充：")) continue;
            if (lines.length === 0) continue;
            if (lines.length <= 1 && /^——/.test(lines[0] ?? "")) continue;
            if (lines.length <= 1 && /^——/.test(lines[0] ?? "")) continue;
            if (lines.length <= 1 && (lines[0]?.length ?? 0) < 6) continue;
            const finalLines = /形近字/.test(title) ? tidySimilarChars(lines) : lines;
            parts.push(`**${title}**\n${renderTokenBlocks(finalLines, seenTokens).slice(0, 1800)}`);
            if (asset.pageIndex != null || asset.sourceLabel) sources.push(sourceLine(asset));
        }
        void sources; // 来源脚注不进正文（家长/审计可在 coverJson.assets 里追溯）
    }
    // 如果易错读音卡里合并出了多音字，而字词段没有「多音字」小节 → 补一小节
    if (multi.size > 0 && !set.assets.some((a) => /多音字/.test(a.title))) {
        const lines: string[] = ["**多音字（来自易错读音卡）**"];
        for (const [ch, list] of multi) {
            const uniq = new Map<string, string>();
            for (const item of list) uniq.set(item.py, item.word.replace(ch, ch));
            lines.push(`- ${ch}：${[...uniq.entries()].map(([py, w]) => `${py}（${w}）`).join("、")}`);
        }
        parts.push(lines.join("\n"));
    }
    const extras = EXTRA_SECTIONS[set.unitId];
    if (extras) {
        parts.push("---");
        parts.push(...extras);
    }
    return parts.join("\n\n");
}

/** 阅读理解答题公式（四年级通用；横线处课文内容现场填，不预设答案） */
const ANSWER_FORMULAS: { type: string; template: string; tip?: string }[] = [
    { type: "修辞赏析", template: "运用了【比喻】的修辞手法，把【甲】比作【乙】（拟人：把【甲】当作人来写），生动形象地写出了【对象＋特点】，表达了作者【情感】。", tip: "问法：这句话用了什么修辞？好在哪里？" },
    { type: "体会思想感情", template: "通过【关键词句／具体事例】，写出了【内容】，表达了作者【喜爱／赞美／思念／惋惜】的感情。", tip: "先找抒情句、反复出现的词" },
    { type: "概括主要内容", template: "本文记叙了【谁】在【什么情况下】做了【什么】，结果【怎样】，表现了【品质／道理】。", tip: "谁＋做什么＋结果" },
    { type: "联系上下文理解词语", template: "“【词语】”本义是【…】，在文中指【…】，写出了【…】，表现了【…】。", tip: "先解释本义，再说文中义" },
    { type: "句子／段落作用", template: "结构上【总起／过渡／总结／照应开头】，内容上【点明…／突出…／深化…】。", tip: "开头：总起+引出下文；中间：过渡；结尾：总结+点题" },
    { type: "体会人物品质", template: "从【动作／语言／神态／心理】描写中，可以看出【人物】是一个【品质】的人。", tip: "先摘描写，再概括品质" },
    { type: "说明方法", template: "运用了【打比方／列数字／作比较／举例子】的说明方法，【准确／具体／生动】地说明了【对象＋特点】。", tip: "说明文单元用" },
    { type: "提问策略", template: "我从【内容／写法／生活经验】的角度提问：【问题】；答案在文中【第X段／关键词句】。", tip: "第二单元专门练" },
];

/** 重点句子赏析：把「1. 句子赏析」卡的 (1)(2)(3) 原句与答案里的赏析配对 */
function buildAestheticLines(set: UnitAssetSet): string[] {
    const card = set.assets.find((a) => /赏析/.test(a.title) || /句子赏析/.test(a.body.slice(0, 40)));
    if (!card) return [];
    const quotes = new Map<string, string>();
    for (const m of card.body.matchAll(/\((\d+)\)\s*([^\n]+)/g)) {
        const no = m[1];
        const text = m[2].trim();
        if (text && !quotes.has(no)) quotes.set(no, text);
    }
    const answers = new Map<string, string>();
    for (const m of card.answerText.matchAll(/\((\d+)\)\s*([\s\S]*?)(?=\(\d+\)|$)/g)) {
        const no = m[1];
        const text = m[2].replace(/\s+/g, " ").trim();
        if (text) answers.set(no, text);
    }
    const out: string[] = [];
    for (const [no, quote] of quotes) {
        const ans = answers.get(no);
        if (!ans) continue;
        out.push(`- 原句：${quote.slice(0, 80)}\n  赏析：${ans.slice(0, 160)}`);
        if (out.length >= 4) break;
    }
    return out;
}

/** 从题库句子里抽「原句 + 赏析」示例（真实课文句子，不编） */
function buildFormulaExamples(set: UnitAssetSet): string[] {
    const out: string[] = [];
    for (const asset of set.assets) {
        const lines = asset.body.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        for (let i = 0; i < lines.length; i++) {
            if (!/赏析[：:]/.test(lines[i])) continue;
            const quote = i > 0 ? lines[i - 1] : "";
            const analysis = lines[i].replace(/^.*?赏析[：:]\s*/, "").slice(0, 120);
            if (!analysis) continue;
            const text = quote ? `“${quote.slice(0, 60)}” → ${analysis}` : analysis;
            if (!out.includes(text)) out.push(text);
            if (out.length >= 2) return out;
        }
    }
    return out;
}

function buildSection2(set: UnitAssetSet, multi: Map<string, { py: string; word: string }[]>): { text: string; gap: boolean } {
    const methods = set.assets.filter((a) => a.section === "method");
    if (methods.length === 0) {
        const parts = ["## 二、阅读理解重点方法", "> ⚠️ **本单元题库暂无独立的方法卡（缺口，不编造）。**\n> 可替代素材：本单元课文后的「交流平台」与课文梳理卡（见第一节「课文」小节）。"];
        parts.push("### 答题公式（按问法套用，【】里换成课文内容）");
        for (const f of ANSWER_FORMULAS) parts.push(`- **${f.type}**：${f.template}${f.tip ? `（${f.tip}）` : ""}`);
        return { gap: true, text: parts.join("\n\n") };
    }
    const parts = ["## 二、阅读理解重点方法"];
    methods.slice(0, 3).forEach((asset, i) => {
        const how = extractHowTo(asset.analysis);
        const pitfall = extractPitfall(asset.analysis);
        parts.push(`### 方法 ${i + 1}：${asset.title}`);
        const methodLines = cleanLines(bodyWithoutTitle(asset), multi).slice(0, 40);
        parts.push(methodLines.join("\n").slice(0, 1600));
        if (how) parts.push(`**怎么用**：${how}`);
        if (pitfall) parts.push(`**易错点**：${pitfall}`);
    });
    const aesthetic = buildAestheticLines(set);
    if (aesthetic.length > 0) {
        parts.push("### 重点句子赏析（原句 → 赏析）");
        parts.push(aesthetic.join("\n"));
    }
    // 答题公式：语文阅读题按问法套用（横线处填课文内容）
    parts.push("### 答题公式（按问法套用，【】里换成课文内容）");
    for (const f of ANSWER_FORMULAS) {
        parts.push(`- **${f.type}**：${f.template}${f.tip ? `（${f.tip}）` : ""}`);
    }
    const examples = buildFormulaExamples(set);
    if (examples.length > 0) {
        parts.push("**本单元句子示例（照公式说一遍）**");
        for (const ex of examples) parts.push(`- ${ex}`);
    }
    return { text: parts.join("\n\n"), gap: false };
}

async function buildSection3(userId: string, set: UnitAssetSet): Promise<{ text: string; errorCount: number }> {
    const index = buildPinyinIndex(set.assets);
    const parts = ["## 三、易错对比（✅ 正确读法 ｜ ❌ 常见错读）"];
    const errors = await loadUnitErrors(userId, set.unitTitle, set.lessons);
    if (errors.length > 0) {
        parts.push(`**孩子的错题（${errors.length} 条，来自错题本）**`);
        for (const e of errors) {
            const q = (e.questionText ?? "").replace(/\s+/g, " ").slice(0, 90);
            const line = [`- ${q}`];
            if (e.answerText) line.push(`  正确答案：${e.answerText.slice(0, 60)}`);
            if (e.wrongAnswerText) line.push(`  孩子当时答：${e.wrongAnswerText.slice(0, 60)}`);
            parts.push(line.join("\n"));
        }
    }
    const pitfalls: string[] = [];
    for (const asset of set.assets) {
        const raw = extractPitfall(asset.analysis);
        if (!raw) continue;
        const styled = stylePitfall(raw, index);
        if (styled && !pitfalls.includes(styled)) pitfalls.push(styled);
    }
    if (pitfalls.length > 0) {
        parts.push("**本单元最容易读错的（先自己读一遍，再对 ✅ 检查）**");
        for (const p of pitfalls.slice(0, 8)) parts.push(`- ${p}`);
    }
    if (errors.length === 0 && pitfalls.length === 0) {
        parts.push("（本单元暂无错题记录，题库解析里也没抽到易错点）");
    }
    return { text: parts.join("\n\n"), errorCount: errors.length };
}

/** 取一篇本单元题库的阅读理解（短文 + 小题 + 答案）做专项训练 */
async function loadReadingPassage(userId: string, tagIds: string[], set: UnitAssetSet) {
    if (tagIds.length === 0) return null;
    const links = await prisma.bankTagLink.findMany({ where: { tagId: { in: tagIds } }, select: { questionId: true } });
    const qids = [...new Set(links.map((l) => l.questionId))];
    if (qids.length === 0) return null;
    const rows = await prisma.bankQuestion.findMany({
        where: { userId, id: { in: qids }, subjectKey: "chinese", questionType: "reading" },
        select: { id: true, questionText: true, answerText: true },
    });
    const usable = rows
        .filter((r) => (r.answerText ?? "").trim().length >= 20 && !/仅提供阅读材料|仅呈现阅读文段|略（/.test(r.answerText ?? ""))
        .filter((r) => !OLD_TEXTBOOK.some((w) => (r.questionText ?? "").includes(w)))
        .filter((r) => !mentionsForeignLesson(r.questionText ?? "", set.unitId))
        .filter((r) => {
            const q = (r.questionText ?? "").trim();
            const a = (r.answerText ?? "").trim();
            if (q.length < 350) return false;
            if (/^[，。、；：）)]/.test(q)) return false;                       // 从半句开始
            if (!/\n\s*1[.．、]/.test(q) && !/1[.．、]\s*\S/.test(q.slice(-400))) return false; // 没有第1题
            const nums = new Set((a.match(/(^|\n)\s*(\d+)[.．、]/g) ?? []).map((x) => x.replace(/\D/g, "")));
            if (nums.size < 2) return false;                                   // 答案少于2条
            return true;
        })
        .sort((a, b) => (b.questionText?.length ?? 0) - (a.questionText?.length ?? 0));
    return usable[0] ?? null;
}

function buildSection4(set: UnitAssetSet, errorCount: number): string {
    const parts = ["## 四、复习建议"];
    const hasWords = set.assets.some((a) => a.section === "words");
    const hasMethod = set.assets.some((a) => a.section === "method");
    const hasRecite = set.assets.some((a) => /日积月累|必背|古诗|名言/.test(a.title));
    const items: string[] = [];
    if (errorCount > 0) items.push(`先看「三、孩子易错点」里的 ${errorCount} 道错题，遮住答案重做一遍，做对后再看下一题。`);
    items.push(`对照「一、本单元学什么」把本单元的课文再读 1 遍（${set.lessons.slice(0, 3).join("、") || "本单元课文"}），家长抽问 1 遍课文讲了什么。`);
    if (hasWords) items.push("用第一节的字词清单做 1 次听写/认读（约 10 分钟），错 1 个补写 3 遍。");
    if (hasMethod) items.push("用第二节的阅读方法，找 1 篇课外短文练 1 次（15 分钟），按方法步骤说一说。");
    else items.push("本单元方法卡缺失：先读课文后的「交流平台」，用自己的话说一说本单元的阅读方法。");
    if (hasRecite) items.push("把「日积月累 / 必背」内容背 1 遍，家长抽背 1 次。");
    items.push("复习完回到本页，把还说不清的标红，第二天只看红标项。");
    items.slice(0, 5).forEach((t, i) => parts.push(`${i + 1}. ${t}`));
    return parts.join("\n");
}

/** 题号单独成行（「1.」换行后接题干）→ 合并回同一行 */
function joinLoneNumbering(text: string): string {
    return text
        .replace(/(^|\n)\s*(\d{1,2})[.．、]\s*\n+\s*/g, "$1$2. ")
        .replace(/(^|\n)\s*[（(]\s*(\d{1,2})\s*[）)]\s*\n+\s*/g, "$1（$2）");
}

/** 生成一份单元讲义的 4 个 block */
export async function buildUnitHandout(userId: string, unitId: string): Promise<BuiltUnitHandout | null> {
    const set = await loadUnitAssets(userId, unitId);
    if (!set) return null;
    const multi = new Map<string, { py: string; word: string }[]>();
    const seen = new Set<string>();
    const seenTokens = new Set<string>();
    const section1 = buildSection1(set, multi, seen, seenTokens);
    const section2 = buildSection2(set, multi);
    const section3 = await buildSection3(userId, set);
    const section4 = buildSection4(set, section3.errorCount);
    const blocks: HandoutBlockDraft[] = [
        { title: "一、本单元学什么", text: section1 },
        { title: "二、阅读理解重点方法", text: section2.text },
        { title: "三、孩子易错点", text: section3.text },
        { title: "四、复习建议", text: section4 },
    ];
    // 跨块去重：①-④ 里重复出现的长行只保留第一次
    const seenLines = new Set<string>();
    for (let bi = 0; bi < blocks.length; bi++) {
        const outLines: string[] = [];
        let inGrid = false;
        for (const line of blocks[bi].text.split("\n")) {
            if (line.trim().startsWith("```")) { inGrid = !inGrid; outLines.push(line); continue; }
            if (inGrid) { outLines.push(line); continue; }
            const key = line.replace(/[^\w\u4e00-\u9fa5]/g, "");
            if (key.length >= 12) {
                if (seenLines.has(key)) continue;
                seenLines.add(key);
            }
            outLines.push(line);
        }
        blocks[bi] = { ...blocks[bi], text: outLines.join("\n") };
    }

    const reading = await loadReadingPassage(userId, set.tagIds, set);
    const extra: HandoutBlockDraft[] = [];
    if (reading) {
        const passage = (reading.questionText ?? "").trim();
        extra.push({
            title: "五、阅读理解专项",
            text: `## 五、阅读理解专项（练 1 篇，先自己做，答案在最后）\n\n${passage.slice(0, 2600)}`,
        });
        extra.push({
            title: "参考答案（阅读理解专项）",
            text: `## 参考答案（阅读理解专项）\n\n${(reading.answerText ?? "").trim().slice(0, 1200)}`,
        });
    }
    for (const b of [...blocks, ...extra]) b.text = joinLoneNumbering(b.text);
    return {
        unitId,
        unitTitle: set.unitTitle,
        blocks: [...blocks, ...extra],
        assets: set.assets,
        gaps: set.gap,
        errorCount: section3.errorCount,
    };
}
