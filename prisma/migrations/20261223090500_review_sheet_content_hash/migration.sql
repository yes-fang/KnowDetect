-- 复习单幂等键（代码审查 F3）：同一批图片重复提交只生成一张单、不重复累计掌握度
ALTER TABLE "ReviewSheet" ADD COLUMN "contentHash" TEXT;

CREATE UNIQUE INDEX "ReviewSheet_userId_contentHash_key" ON "ReviewSheet"("userId", "contentHash");
