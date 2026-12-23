/**
 * 整页「画线部分」识别（英语发音题必需）。
 *
 * 为什么需要：PDF 文字层里根本没有下划线——下划线是图形层画出来的线；拍照 OCR 也只吐纯文本。
 * 于是「判断下列句子中单词画线部分的发音是否相同」这类题，最关键的画线信息在系统里直接丢了。
 *
 * 做法与配图检测一致：整页一次调用，让模型对照原图把画线部分补成 `<u>…</u>`，
 * 前端按 Markdown 渲染。硬约束是「一字不改，只加标记」——模型改写题干是不可接受的。
 */

export interface PageUnderlineQuestion {
    /** 题目 key（调用方自定义，需原样返回） */
    key: string;
    /** 题号（如 "3"） */
    label: string;
    /** 题干文本（会被截断后随请求发送） */
    text: string;
}

export interface PageUnderlineResult {
    key: string;
    /** 补好 <u> 标记的完整文本；模型返回不可信时回退为原文 */
    text: string;
}

export const PAGE_UNDERLINE_SYSTEM = `【角色】
你是试卷原文校对员，只做一件事：把题目里被画了横线的部分标记出来。

【任务】
给你一整页试卷图片，以及这一页每道题的文本。对照图片，找出文本中「在原图上被画了横线（下划线）」的部分，
把这段文字用 <u> 和 </u> 包起来，其余一个字都不改。

【硬规则】
1. 一字不改：不增字、不删字、不改标点、不合并句子、不翻译、不补全空格。
2. 只在原本画线处插入 <u>…</u>；没画线的题原样返回文本。
3. 画线可能覆盖：整个单词、单词的一部分（如 ch、th、ea、er）、单个字母、或连续几个单词。严格按图上实际长度。
4. 括号、圆圈、波浪线、着重号、加粗都不算下划线，不要标。
5. 看不清就按「没画线」处理：宁可漏标，绝不自己编。
6. 每道题都要返回，key 原样带回。

【输出】
严格 JSON，不要任何解释、不要代码块围栏：
{"items":[{"key":"0","text":"The <u>ch</u>ild is from <u>Chi</u>na."}]}`;

export function buildPageUnderlineUser(questions: PageUnderlineQuestion[]): string {
    return [
        "这一页的题目清单（key / 题号 / 当前文本）：",
        ...questions.map((question) => `- key=${question.key} 题号=${question.label || "?"}：${question.text}`),
        "",
        "请对照图片，逐题返回补好 <u> 标记的完整文本（JSON）。",
    ].join("\n");
}

/** 去掉 <u></u>，只留文字 */
export function stripUnderlineTags(text: string): string {
    return text.replace(/<\/?u>/gi, "");
}

/** 比对用：去标记、去所有空白，避免模型调空格被误判成改写 */
function normalizeForCompare(text: string): string {
    return stripUnderlineTags(text).replace(/\s+/g, "").trim();
}

/** <u> 必须成对，且不能嵌套自己 */
function hasBalancedUnderlineTags(text: string): boolean {
    const opens = (text.match(/<u>/gi) ?? []).length;
    const closes = (text.match(/<\/u>/gi) ?? []).length;
    if (opens !== closes) return false;
    let depth = 0;
    for (const match of text.matchAll(/<(\/?)u>/gi)) {
        depth += match[1] ? -1 : 1;
        if (depth < 0 || depth > 1) return false;
    }
    return depth === 0;
}

/**
 * 解析模型输出，并把「不可信」的结果回退成原文：
 * 去掉标记后的文字必须与原文完全一致（忽略空白），否则视为模型改写了题干，丢弃该题结果。
 */
export function parsePageUnderlines(raw: string, questions: PageUnderlineQuestion[]): PageUnderlineResult[] {
    const byKey = new Map<string, string>();
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start >= 0 && end > start) {
        try {
            const parsed = JSON.parse(raw.slice(start, end + 1)) as { items?: Array<{ key?: unknown; text?: unknown }> };
            for (const item of parsed.items ?? []) {
                if (typeof item?.key !== "string" || typeof item?.text !== "string") continue;
                byKey.set(item.key, item.text);
            }
        } catch {
            // 解析失败就全部回退原文
        }
    }

    return questions.map((question) => {
        const candidate = byKey.get(question.key);
        if (!candidate) return { key: question.key, text: question.text };
        const trimmed = candidate.trim();
        if (!hasBalancedUnderlineTags(trimmed)) return { key: question.key, text: question.text };
        if (normalizeForCompare(trimmed) !== normalizeForCompare(question.text)) {
            return { key: question.key, text: question.text };
        }
        return { key: question.key, text: trimmed };
    });
}
