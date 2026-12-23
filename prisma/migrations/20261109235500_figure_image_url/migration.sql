-- 配图改为可保存原图裁切结果（优先于 AI 重绘 SVG 显示）
ALTER TABLE "ErrorItem" ADD COLUMN "figureImageUrl" TEXT;
