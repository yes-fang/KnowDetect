/**
 * PDF 文字层质量检测（纯函数，无依赖）
 *
 * 场景：作业帮等导出物若字体没内嵌 ToUnicode，pdfjs 抽出来的中文会变成 Latin-1 区的乱码
 * （实测 `中ÿ象棋`、`每套ÿ格/元`、`选ë合适`、`照à计算`），而且分题会因此丢题。
 *
 * 对策：解析后先体检，坏就走「当扫描版处理」的看图路径，而不是把乱码当文本建批次。
 */

/** 乱码常见落在 Latin-1 补充区；这些是正常符号，不算坏 */
const ALLOWED_LATIN1 = new Set([
    "\u00b0", // °
    "\u00b1", // ±
    "\u00b2", // ²
    "\u00b3", // ³
    "\u00b5", // µ
    "\u00b7", // ·
    "\u00d7", // ×
    "\u00f7", // ÷
    "\u00a0", // 不换行空格
]);

/** 可疑字符占比阈值：超过 2% 判定文字层损坏 */
const SUSPECT_RATIO_THRESHOLD = 0.02;
/** 样本太小时不做判断（几行字的单据不该被判坏） */
const MIN_CHINESE_CHARS = 80;

export interface TextLayerHealth {
    /** 文字层是否损坏（乱码） */
    suspect: boolean;
    /** 可疑字符数 */
    suspectCount: number;
    /** 中文字符数 */
    chineseCount: number;
    /** 疑似乱码的样例片段（最多 3 处，便于日志与界面提示） */
    samples: string[];
}

/**
 * 判断文字层是否乱码。
 * 只看「中文语境里的 Latin-1 补充区字符」——纯英文 PDF（拉丁字母正常使用）不会被误判。
 */
export function checkTextLayerHealth(text: string): TextLayerHealth {
    let chineseCount = 0;
    let suspectCount = 0;
    const samples: string[] = [];

    for (let index = 0; index < text.length; index++) {
        const char = text[index];
        const code = char.charCodeAt(0);
        if (code >= 0x4e00 && code <= 0x9fff) {
            chineseCount++;
            continue;
        }
        if (code >= 0x80 && code <= 0xff && !ALLOWED_LATIN1.has(char)) {
            suspectCount++;
            if (samples.length < 3) {
                // 取乱码两侧各 6 个字符作为样例
                samples.push(text.slice(Math.max(0, index - 6), Math.min(text.length, index + 7)).replace(/\s+/g, " "));
            }
        }
    }

    const suspect = chineseCount >= MIN_CHINESE_CHARS && suspectCount / chineseCount > SUSPECT_RATIO_THRESHOLD;
    return { suspect, suspectCount, chineseCount, samples };
}

/**
 * 题号清单校验：从全文抽出「第 N 题 / N. / N、」题号，找最长递增链，
 * 与最终切出的题数比对，返回缺失的题号。
 *
 * 用途：长卷静默丢题（实测同一份 PDF 只切出 3 题、实际 9 题）没有任何提示，
 * 用户只能一条条核对。这里把「本该有几题、缺哪几题」算出来。
 */
export function checkQuestionNumberChain(text: string, actualLabels: string[]): { expected: number[]; missing: number[] } {
    const numbers: number[] = [];
    const TI = /^第\s*(\d{1,3})\s*题\s*$/gm;
    const PLAIN = /^(\d{1,3})\s*[.．、]\s*/gm;
    for (const pattern of [TI, PLAIN]) {
        pattern.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = pattern.exec(text)) !== null) {
            const value = Number(match[1]);
            if (Number.isFinite(value) && value >= 1 && value <= 200) numbers.push(value);
        }
    }
    if (numbers.length < 2) return { expected: [], missing: [] };

    // 最长递增链（允许跳号），作为「本该有的题号」
    const chain: number[] = [];
    for (const value of numbers) {
        if (chain.length === 0 || value > chain[chain.length - 1]) chain.push(value);
    }
    if (chain.length < 2) return { expected: [], missing: [] };

    const expected: number[] = [];
    for (let value = chain[0]; value <= chain[chain.length - 1]; value++) expected.push(value);

    const actual = new Set(actualLabels.map((label) => Number(String(label).replace(/[^\d]/g, ""))).filter((value) => Number.isFinite(value)));
    // 题数够且题号能对上就不报缺
    const missing = expected.filter((value) => !actual.has(value));
    if (missing.length === 0) return { expected, missing: [] };
    // 允许「题数比期望多」的情况（同一题号多问被拆成多条），只在明显缺题时报告
    if (actualLabels.length >= expected.length) return { expected, missing: [] };
    return { expected, missing };
}