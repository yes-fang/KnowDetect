/**
 * 错因归因落盘（ErrorAttribution）。
 *
 * 这张表是按外部契约建好的（nosie 落盘口径），没有进 prisma schema，
 * 所以这里统一用原生 SQL 读写，避免为了它引入一次「表已存在但还要迁移」的麻烦。
 */

import { prisma } from "@/lib/prisma";

export interface AttributionRow {
    itemId: string;
    behavior: string | null;
    ecode: string | null;
    evidence: string;
    confidence: number;
    model?: string;
}

/** 批量写入/覆盖归因（按 itemId 主键）；单条失败不影响其它题 */
export async function saveAttributions(rows: AttributionRow[]): Promise<number> {
    if (rows.length === 0) return 0;
    const now = Date.now();
    let written = 0;
    for (const row of rows) {
        try {
            await prisma.$executeRaw`
                INSERT OR REPLACE INTO ErrorAttribution
                    (itemId, ecode, behavior, evidence, confidence, kpJson, model, createdAt, updatedAt)
                VALUES (${row.itemId}, ${row.ecode}, ${row.behavior}, ${row.evidence},
                        ${row.confidence}, ${""}, ${row.model ?? "ai"}, ${now}, ${now})`;
            written += 1;
        } catch {
            // 归因是增强信息，写失败不能阻断错题入库
        }
    }
    return written;
}
