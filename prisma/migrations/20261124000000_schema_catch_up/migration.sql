-- 补齐「迁移历史落后于 schema.prisma」的差额。
--
-- 背景（2026-11-23 实测）：多张表/列只存在于 schema 或只用 db push 加到过线上，
-- 迁移历史里没有，于是任何「从迁移重建的空库」都会缺它们，
-- 集成测试因此报 ErrorItem.optionsJson 不存在 / admin 接口 500。
-- 本迁移把差额定型下来：7 个 ADD COLUMN + Handout/HandoutSection/HandoutBlock/DeletionLog。
--
-- 线上库已经不缺这些列与表，因此该迁移在线上用 `prisma migrate resolve --applied`
-- 标记为已应用（不要执行），否则 ADD COLUMN 会因重复列而失败。

ALTER TABLE "ErrorItem" ADD COLUMN "figuresJson" TEXT;
ALTER TABLE "ErrorItem" ADD COLUMN "optionsJson" TEXT;
ALTER TABLE "ErrorItem" ADD COLUMN "reviewedAt" DATETIME;
ALTER TABLE "ExamQuestion" ADD COLUMN "figuresJson" TEXT;
ALTER TABLE "ExamQuestion" ADD COLUMN "optionsJson" TEXT;
ALTER TABLE "ImportTask" ADD COLUMN "figureImageData" TEXT;
ALTER TABLE "ImportTask" ADD COLUMN "figuresJson" TEXT;
CREATE TABLE "Handout" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "subjectId" TEXT,
    "gradeSemester" TEXT,
    "coverJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Handout_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "HandoutSection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "handoutId" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '新章节',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "HandoutSection_handoutId_fkey" FOREIGN KEY ("handoutId") REFERENCES "Handout" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "HandoutBlock" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sectionId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "content" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "HandoutBlock_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "HandoutSection" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "DeletionLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "shortId" TEXT,
    "subjectKey" TEXT,
    "questionText" TEXT,
    "source" TEXT NOT NULL,
    "note" TEXT,
    "questionCount" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "Handout_userId_updatedAt_idx" ON "Handout"("userId", "updatedAt");
CREATE INDEX "HandoutSection_handoutId_sortOrder_idx" ON "HandoutSection"("handoutId", "sortOrder");
CREATE INDEX "HandoutBlock_sectionId_sortOrder_idx" ON "HandoutBlock"("sectionId", "sortOrder");
CREATE INDEX "DeletionLog_userId_createdAt_idx" ON "DeletionLog"("userId", "createdAt");
