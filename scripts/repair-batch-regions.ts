/**
 * 重算某个图片批次里每道题的框（用 OCR 题号行 + 模型高度比例）。
 *
 * 场景：批次是用旧逻辑分出来的，框偏了；不想让用户重新导入时，直接原地修草稿。
 * 用法：
 *   DATABASE_URL="file:/path/to/knowdetect-app/data/knowdetect.db" \
 *   npx tsx scripts/repair-batch-regions.ts <batchId> [--dry]
 */
import { PrismaClient } from "@prisma/client";
import { ocrImage } from "@/lib/import/ocr-client";
import { locateBandsByLabel } from "@/lib/import/label-bands";
import { snapTopsByAnchors } from "@/lib/import/snap-bands";

interface DraftItem {
    key: string;
    label: string | null;
    regions: Array<{ x: number; y: number; width: number; height: number }>;
}

async function main() {
    const [batchId] = process.argv.slice(2);
    const dry = process.argv.includes("--dry");
    if (!batchId) {
        console.error("用法：npx tsx scripts/repair-batch-regions.ts <batchId> [--dry]");
        process.exit(1);
    }
    const prisma = new PrismaClient();
    const batch = await prisma.importBatch.findUnique({
        where: { id: batchId },
        select: { id: true, source: true, draft: true, imageData: true, version: true },
    });
    if (!batch?.draft) {
        console.error("批次不存在或没有草稿");
        process.exit(1);
    }
    if (batch.source !== "image" || !batch.imageData) {
        console.error("只支持图片批次");
        process.exit(1);
    }
    const draft = JSON.parse(batch.draft) as { items: DraftItem[] };
    const items = draft.items;

    const ocr = await ocrImage(batch.imageData);
    if (!ocr) {
        console.error("OCR 服务不可用");
        process.exit(1);
    }
    const bands = locateBandsByLabel(items.map((item) => item.label), ocr.lines);
    const modelHeights = items.map((item) => Math.max(0.02, item.regions[0]?.height ?? 0.1));
    const { tops } = snapTopsByAnchors(modelHeights, bands.map((band) => (band ? band.y : null)));

    let changed = 0;
    items.forEach((item, index) => {
        const top = tops[index];
        if (top === null) return;
        const nextTop = tops[index + 1];
        const bottom = typeof nextTop === "number" ? nextTop : Math.min(0.99, top + 0.12);
        const region = { x: 0, y: Number(top.toFixed(4)), width: 1, height: Number(Math.max(0.02, bottom - top).toFixed(4)) };
        const before = item.regions[0];
        const changedThis = !before || Math.abs(before.y - region.y) > 0.002 || Math.abs(before.height - region.height) > 0.002;
        if (changedThis) {
            console.log(`  第${index + 1}条 label=${item.label}: ${before ? `${before.y.toFixed(3)}–${(before.y + before.height).toFixed(3)}` : "无框"} → ${region.y.toFixed(3)}–${(region.y + region.height).toFixed(3)}`);
            item.regions = [region];
            changed += 1;
        }
    });
    console.log(`锚点 ${bands.filter(Boolean).length}/${items.length}，需要改 ${changed} 条`);
    if (dry || changed === 0) return;
    await prisma.importBatch.update({
        where: { id: batchId },
        data: { draft: JSON.stringify(draft), version: { increment: 1 }, updatedAt: new Date() },
    });
    console.log("已写回草稿");
    await prisma.$disconnect();
}

main().catch(async (error) => {
    console.error("失败:", error?.message ?? error);
    process.exit(1);
});