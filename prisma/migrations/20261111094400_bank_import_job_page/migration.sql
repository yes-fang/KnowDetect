-- 补建题库导入作业/分页表。
--
-- 背景（2026-11-23 实测）：`20261110010000_homework_and_bank` 只建了
-- BankSource / BankQuestion / BankTagLink，没有建 BankImportJob / BankImportPage；
-- 而 `20261111094500_bank_page_verify_bbox` 直接 ALTER 这两张表。
-- 线上库是早期用 db push 建出来的所以没暴露，但任何「从迁移重建的空库」
-- 都会在 20261111094500 报 `no such table: BankImportPage`（P3018），
-- 导致集成测试无法建库。
--
-- 本迁移必须排在 20261111094500 之前（目录名 094400 < 094500），
-- 并且全部用 IF NOT EXISTS：线上库这两张表已存在（且已含后续新增列），执行即无操作。

CREATE TABLE IF NOT EXISTS "BankImportJob" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "fileType" TEXT NOT NULL DEFAULT 'scan',
  "totalPages" INTEGER NOT NULL,
  "donePages" INTEGER NOT NULL DEFAULT 0,
  "failedPages" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'running',
  "subjectKey" TEXT,
  "gradeSemester" TEXT,
  "lastError" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "BankImportJob_userId_createdAt_idx" ON "BankImportJob"("userId", "createdAt");

CREATE TABLE IF NOT EXISTS "BankImportPage" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "jobId" TEXT NOT NULL,
  "pageIndex" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "itemsCount" INTEGER NOT NULL DEFAULT 0,
  "error" TEXT,
  "textLayer" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BankImportPage_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "BankImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "BankImportPage_jobId_pageIndex_key" ON "BankImportPage"("jobId", "pageIndex");
CREATE INDEX IF NOT EXISTS "BankImportPage_jobId_status_idx" ON "BankImportPage"("jobId", "status");
