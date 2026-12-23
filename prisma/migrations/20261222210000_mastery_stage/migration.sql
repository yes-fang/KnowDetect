-- AlterTable
ALTER TABLE "KnowledgeMastery" ADD COLUMN "origAttempt" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "KnowledgeMastery" ADD COLUMN "origCorrect" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "KnowledgeMastery" ADD COLUMN "variantAttempt" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "KnowledgeMastery" ADD COLUMN "variantCorrect" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "KnowledgeMastery" ADD COLUMN "stabilityDays" REAL NOT NULL DEFAULT 7;
ALTER TABLE "KnowledgeMastery" ADD COLUMN "lastCorrectAt" DATETIME;
ALTER TABLE "KnowledgeMastery" ADD COLUMN "score" REAL;
ALTER TABLE "KnowledgeMastery" ADD COLUMN "stage" TEXT;
ALTER TABLE "KnowledgeMastery" ADD COLUMN "stageDueAt" DATETIME;
