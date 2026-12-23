/**
 * P1 结构化回填：从现有 questionText 反解出 options / blanks / figures。
 *
 * - 不调用 AI，纯函数，可重复执行（幂等）
 * - structureVer = 1 表示「由文本反解」，将来模型直接输出结构化时为 2
 * - 只补空字段，不覆盖已有值
 *
 * 用法：
 *   npx tsx scripts/backfill-question-structure.ts --dry
 *   npx tsx scripts/backfill-question-structure.ts
 */
import { prisma } from "@/lib/prisma";

const dry = process.argv.includes("--dry");

interface OptionNode { label: string; text: string }
interface BlankNode { index: number; width: "normal" | "wide" }
interface FigureNode { index: number; rect: { x: number; y: number; width: number; height: number } | null }

/** 从题干里抽选项：行首 A. / B. / C. / D. */
export function parseOptions(text: string): OptionNode[] {
    const out: OptionNode[] = [];
    const lines = (text ?? "").split("\n");
    for (const line of lines) {
        const m = line.match(/^\s*([A-D])\s*[.．、)）]\s*(.+)$/);
        if (m) out.push({ label: m[1], text: m[2].trim() });
    }
    // 去重（同一 label 只留第一条），并按 A→D 排序
    const seen = new Set<string>();
    return out
        .filter((o) => (seen.has(o.label) ? false : (seen.add(o.label), true)))
        .sort((a, b) => a.label.localeCompare(b.label));
}

/** 填空位：`（　　）` 记 normal，`____`（≥4 个下划线）记 wide */
export function parseBlanks(text: string): BlankNode[] {
    const out: BlankNode[] = [];
    const re = /（\s*）|\(\s{2,}\)|_{4,}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text ?? "")) !== null) {
        out.push({ index: out.length, width: m[0].startsWith("_") ? "wide" : "normal" });
    }
    return out;
}

/** 图锚点：题干里的 [图1] [图2]；坐标沿用该题 bbox（不精确切图，只标位置） */
export function parseFigures(text: string, bboxJson: string | null): FigureNode[] {
    const anchors = (text ?? "").match(/\[图(\d+)\]/g) ?? [];
    if (anchors.length === 0) return [];
    let rect: FigureNode["rect"] = null;
    if (bboxJson) {
        try {
            const b = JSON.parse(bboxJson) as { x: number; y: number; width: number; height: number };
            rect = { x: b.x, y: b.y, width: b.width, height: b.height };
        } catch {
            rect = null;
        }
    }
    return anchors.map((a, i) => ({ index: Number(a.replace(/\D/g, "")) || i + 1, rect }));
}

async function main() {
    const rows = await prisma.bankQuestion.findMany({
        select: { id: true, questionText: true, bboxJson: true, optionsJson: true, blanksJson: true, figuresJson: true },
    });

    let withOptions = 0, withBlanks = 0, withFigures = 0, changed = 0;
    const updates: { id: string; data: Record<string, unknown> }[] = [];

    for (const row of rows) {
        const options = parseOptions(row.questionText ?? "");
        const blanks = parseBlanks(row.questionText ?? "");
        const figures = parseFigures(row.questionText ?? "", row.bboxJson ?? null);
        if (options.length > 0) withOptions += 1;
        if (blanks.length > 0) withBlanks += 1;
        if (figures.length > 0) withFigures += 1;

        const data: Record<string, unknown> = {};
        if (!row.optionsJson && options.length > 0) data.optionsJson = JSON.stringify(options);
        if (!row.blanksJson && blanks.length > 0) data.blanksJson = JSON.stringify(blanks);
        if (!row.figuresJson && figures.length > 0) data.figuresJson = JSON.stringify(figures);
        if (Object.keys(data).length > 0) {
            data.structureVer = 1;
            updates.push({ id: row.id, data });
        }
    }

    console.log(`总数 ${rows.length}`);
    console.log(`可解析出选项 ${withOptions} 题 / 填空位 ${withBlanks} 题 / 图锚点 ${withFigures} 题`);
    console.log(`需要写入 ${updates.length} 条`);

    if (dry) {
        console.log("--dry：未写库");
        return;
    }
    let done = 0;
    for (const u of updates) {
        await prisma.bankQuestion.update({ where: { id: u.id }, data: u.data });
        done += 1;
        if (done % 300 === 0) console.log(`  已写入 ${done}/${updates.length}`);
    }
    console.log(`完成：写入 ${done} 条`);
}

main()
    .catch((error) => {
        console.error("失败：", error);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
