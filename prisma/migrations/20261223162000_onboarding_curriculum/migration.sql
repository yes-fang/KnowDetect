-- 首次登录引导：完成时间与教材范围选择
ALTER TABLE "User" ADD COLUMN "onboardingCompletedAt" DATETIME;
ALTER TABLE "User" ADD COLUMN "curriculumMode" TEXT;

-- 存量账号视为已完成引导，不打断已在使用中的实例；新注册账号为 NULL，登录后进入引导。
UPDATE "User"
SET "onboardingCompletedAt" = CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
WHERE "onboardingCompletedAt" IS NULL;

-- 存量账号延续当前内置四年级上册复习计划；新用户由引导页明确选择。
UPDATE "User" SET "curriculumMode" = 'builtin_4a' WHERE "curriculumMode" IS NULL;
