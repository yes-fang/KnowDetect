-- 配图检测状态：pending（排队中）| ready（有配图，figureImageUrl/figuresJson 已写）| none（检测完成无图）| failed（检测失败可重试）| NULL（旧数据未评估）
ALTER TABLE "ErrorItem" ADD COLUMN "figureStatus" TEXT;
