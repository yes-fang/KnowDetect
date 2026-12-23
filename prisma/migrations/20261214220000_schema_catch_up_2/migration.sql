-- 补齐「迁移历史落后于 schema.prisma」第三批差额（fresh 建库用）。
-- 背景（2026-12-14 实测）：prisma migrate deploy 从零建库后 BankQuestion 只有 16 列
-- （缺 status/optionsJson/figuresJson 等 10 列 + M1 quality 四列）、缺 OutboxEvent 表、
-- 缺 ReviewPrintSheet 表、缺 ReviewSchedule 唯一索引与 scheduledFor 索引，
-- 集成测试查询这些表/列时报 no such column / no such table。
-- 线上库早前用 db push / 手工 ALTER 加过其中一部分（10 列 + ReviewPrintSheet + ReviewSchedule 索引 已存在），
-- 但 quality 四列与 OutboxEvent 表线上也没有。因此：
--   · 测试/全新库：本迁移正常执行，全部补齐；
--   · 线上库：先在脚本里手工 ALTER 加 quality 四列 + 建 OutboxEvent 表，
--     再 `prisma migrate resolve --applied 20261214220000_schema_catch_up_2` 标记已应用（不要执行本迁移）。

-- 1) BankQuestion 历史缺失列（线上已有，SQLite ADD COLUMN 重复会报错 → 线上必须 resolve 跳过）
ALTER TABLE "BankQuestion" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'approved';
ALTER TABLE "BankQuestion" ADD COLUMN "importJobId" TEXT;
ALTER TABLE "BankQuestion" ADD COLUMN "pageIndex" INTEGER;
ALTER TABLE "BankQuestion" ADD COLUMN "sourceImageUrl" TEXT;
ALTER TABLE "BankQuestion" ADD COLUMN "sourceLabel" TEXT;
ALTER TABLE "BankQuestion" ADD COLUMN "optionsJson" TEXT;
ALTER TABLE "BankQuestion" ADD COLUMN "blanksJson" TEXT;
ALTER TABLE "BankQuestion" ADD COLUMN "figuresJson" TEXT;
ALTER TABLE "BankQuestion" ADD COLUMN "structureVer" INTEGER;
ALTER TABLE "BankQuestion" ADD COLUMN "answerSource" TEXT DEFAULT 'ai';

-- 2) M1 质量闸门四列（线上也缺，上线脚本单独手工 ALTER）
ALTER TABLE "BankQuestion" ADD COLUMN "qualityStatus" TEXT NOT NULL DEFAULT 'PENDING_AUDIT';
ALTER TABLE "BankQuestion" ADD COLUMN "qualityIssues" TEXT;
ALTER TABLE "BankQuestion" ADD COLUMN "qualityCheckedAt" DATETIME;
ALTER TABLE "BankQuestion" ADD COLUMN "qualityRuleVersion" INTEGER;
CREATE INDEX "BankQuestion_userId_subjectKey_qualityStatus_idx" ON "BankQuestion"("userId", "subjectKey", "qualityStatus");

-- 3) M2 OutboxEvent 表（线上也缺，上线脚本单独建）
CREATE TABLE "OutboxEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT,
    "eventType" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "processedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "OutboxEvent_eventType_processedAt_idx" ON "OutboxEvent"("eventType", "processedAt");
CREATE INDEX "OutboxEvent_userId_createdAt_idx" ON "OutboxEvent"("userId", "createdAt");

-- 4) ReviewPrintSheet 表（12-12 用户报障修复，线上已有 → resolve 跳过）
CREATE TABLE "ReviewPrintSheet" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "quota" INTEGER NOT NULL DEFAULT 5,
    "itemsJson" TEXT NOT NULL DEFAULT '[]',
    "usedSheetId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReviewPrintSheet_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ReviewPrintSheet_userId_createdAt_idx" ON "ReviewPrintSheet"("userId", "createdAt");

-- 5) ReviewSchedule 唯一约束与到期索引（11-17 物化复习，线上已有 → resolve 跳过）
CREATE UNIQUE INDEX "ReviewSchedule_errorItemId_key" ON "ReviewSchedule"("errorItemId");
CREATE INDEX "ReviewSchedule_scheduledFor_idx" ON "ReviewSchedule"("scheduledFor");