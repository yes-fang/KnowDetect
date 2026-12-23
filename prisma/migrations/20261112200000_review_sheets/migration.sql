-- 上传的复习单记录：原图 + 逐题识别明细（收起/换设备都不丢）
CREATE TABLE "ReviewSheet" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "imageData" TEXT NOT NULL DEFAULT '',
    "imageMime" TEXT NOT NULL DEFAULT 'image/jpeg',
    "resultsJson" TEXT NOT NULL DEFAULT '[]',
    "pointsCount" INTEGER NOT NULL DEFAULT 0,
    "totalCount" INTEGER NOT NULL DEFAULT 0,
    "correctCount" INTEGER NOT NULL DEFAULT 0,
    "missingCount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'graded',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ReviewSheet_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "ReviewSheet_userId_createdAt_idx" ON "ReviewSheet"("userId", "createdAt");
