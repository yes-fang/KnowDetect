-- 复习单多页：一次上传多张照片挂在同一条记录下
CREATE TABLE "ReviewSheetPage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sheetId" TEXT NOT NULL,
    "pageIndex" INTEGER NOT NULL,
    "imageData" TEXT NOT NULL DEFAULT '',
    "imageMime" TEXT NOT NULL DEFAULT 'image/jpeg',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReviewSheetPage_sheetId_fkey" FOREIGN KEY ("sheetId") REFERENCES "ReviewSheet" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "ReviewSheetPage_sheetId_pageIndex_key" ON "ReviewSheetPage"("sheetId", "pageIndex");
CREATE INDEX "ReviewSheetPage_sheetId_idx" ON "ReviewSheetPage"("sheetId");
