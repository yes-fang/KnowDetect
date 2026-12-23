-- 知识点级复习状态表（复习按知识点推送，不刷题）
CREATE TABLE "KnowledgeMastery" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "subjectKey" TEXT,
    "knowledgePoint" TEXT NOT NULL,
    "errorCount" INTEGER NOT NULL DEFAULT 0,
    "selfOkStreak" INTEGER NOT NULL DEFAULT 0,
    "mastered" BOOLEAN NOT NULL DEFAULT false,
    "lastSelfOkAt" DATETIME,
    "lastNewErrorAt" DATETIME,
    "lastReviewedAt" DATETIME,
    "explainText" TEXT,
    "explainAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "KnowledgeMastery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "KnowledgeMastery_userId_mastered_idx" ON "KnowledgeMastery"("userId", "mastered");
CREATE UNIQUE INDEX "KnowledgeMastery_userId_knowledgePoint_key" ON "KnowledgeMastery"("userId", "knowledgePoint");
