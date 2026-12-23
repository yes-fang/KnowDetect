-- 批改作业
CREATE TABLE "HomeworkBatch" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'uploading',
  "subjectKey" TEXT,
  "gradeSemester" TEXT,
  "imageCount" INTEGER NOT NULL DEFAULT 0,
  "totalCount" INTEGER NOT NULL DEFAULT 0,
  "correctCount" INTEGER NOT NULL DEFAULT 0,
  "wrongCount" INTEGER NOT NULL DEFAULT 0,
  "pendingCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL
);
CREATE INDEX "HomeworkBatch_userId_createdAt_idx" ON "HomeworkBatch"("userId", "createdAt");

CREATE TABLE "HomeworkItem" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "batchId" TEXT NOT NULL,
  "shortId" TEXT,
  "order" INTEGER NOT NULL DEFAULT 0,
  "subjectKey" TEXT,
  "questionText" TEXT,
  "answerText" TEXT,
  "studentAnswer" TEXT,
  "recognizeOk" BOOLEAN NOT NULL DEFAULT true,
  "verdict" TEXT NOT NULL DEFAULT 'unknown',
  "confidence" REAL NOT NULL DEFAULT 0,
  "figureSvg" TEXT,
  "figureImageUrl" TEXT,
  "regionJson" TEXT,
  "confirmed" BOOLEAN NOT NULL DEFAULT false,
  "errorItemId" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "HomeworkItem_batchId_order_idx" ON "HomeworkItem"("batchId", "order");

-- 题库
CREATE TABLE "BankSource" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "type" TEXT NOT NULL DEFAULT 'textbook',
  "note" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "BankSource_userId_idx" ON "BankSource"("userId");

CREATE TABLE "BankQuestion" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "subjectKey" TEXT,
  "gradeSemester" TEXT,
  "questionText" TEXT NOT NULL,
  "answerText" TEXT,
  "analysis" TEXT,
  "questionType" TEXT,
  "difficulty" INTEGER,
  "figureSvg" TEXT,
  "figureImageUrl" TEXT,
  "fingerprint" TEXT,
  "sourceId" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL
);
CREATE INDEX "BankQuestion_userId_subjectKey_idx" ON "BankQuestion"("userId", "subjectKey");
CREATE INDEX "BankQuestion_fingerprint_idx" ON "BankQuestion"("fingerprint");

CREATE TABLE "BankTagLink" (
  "questionId" TEXT NOT NULL,
  "tagId" TEXT NOT NULL,
  PRIMARY KEY ("questionId", "tagId")
);
CREATE INDEX "BankTagLink_tagId_idx" ON "BankTagLink"("tagId");
