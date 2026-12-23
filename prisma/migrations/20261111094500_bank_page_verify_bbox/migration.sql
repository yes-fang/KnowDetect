-- 题库导入：数量校验（OCR 题号数 vs 模型抽出数）与每题原图坐标
ALTER TABLE "BankImportPage" ADD COLUMN "ocrCount" INTEGER;
ALTER TABLE "BankImportPage" ADD COLUMN "extractedCount" INTEGER;
ALTER TABLE "BankImportPage" ADD COLUMN "verifyJson" TEXT;
ALTER TABLE "BankImportPage" ADD COLUMN "degraded" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BankQuestion" ADD COLUMN "bboxJson" TEXT;
