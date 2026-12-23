-- 错题原图裁切状态：SUCCESS（按题裁）/ FALLBACK（回退整页）/ NULL（旧数据未评估）
ALTER TABLE "ErrorItem" ADD COLUMN "cropStatus" TEXT;

-- 说明：cropStatus NULL = 历史数据（未评估）；SUCCESS = 按题裁（cropRegionToJpeg）；FALLBACK = 回退整页（cropPageToJpeg）
-- 前端读到 FALLBACK 可提示「该题切图失败，已显示整页原图」；NULL 按旧数据展示即可。
