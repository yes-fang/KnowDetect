-- 2026-12-19 复习改版：手动生成会话 + 出题流水 + 曝光/覆盖
ALTER TABLE "KnowledgeMastery" ADD COLUMN "level" TEXT;
ALTER TABLE "KnowledgeMastery" ADD COLUMN "consecutiveCorrect" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "KnowledgeMastery" ADD COLUMN "attemptCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "KnowledgeMastery" ADD COLUMN "correctCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "KnowledgeMastery" ADD COLUMN "nextDue" DATETIME;
ALTER TABLE "KnowledgeMastery" ADD COLUMN "lastResult" TEXT;

CREATE TABLE "ReviewSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'mixed',
    "filterJson" TEXT,
    "status" TEXT NOT NULL DEFAULT 'generated',
    "itemCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" DATETIME
);
CREATE INDEX "ReviewSession_userId_createdAt_idx" ON "ReviewSession"("userId", "createdAt");

CREATE TABLE "ReviewItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sessionId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "sourceType" TEXT,
    "sourceId" TEXT,
    "knowledgePoint" TEXT NOT NULL,
    "subjectKey" TEXT,
    "snapshotJson" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "answeredAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReviewItem_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "ReviewSession" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "ReviewItem_sessionId_position_idx" ON "ReviewItem"("sessionId", "position");
CREATE INDEX "ReviewItem_sourceType_sourceId_idx" ON "ReviewItem"("sourceType", "sourceId");

CREATE TABLE "QuestionExposure" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "seenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "QuestionExposure_userId_sourceType_sourceId_idx" ON "QuestionExposure"("userId", "sourceType", "sourceId");

CREATE TABLE "KnowledgeCoverage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "knowledgeTagId" TEXT NOT NULL,
    "coveredAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "KnowledgeCoverage_userId_knowledgeTagId_key" ON "KnowledgeCoverage"("userId", "knowledgeTagId");
