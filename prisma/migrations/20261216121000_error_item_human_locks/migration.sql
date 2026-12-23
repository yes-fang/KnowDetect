-- 人工校正锁：用户手工重框原题图 / 手工配图决定后，后台异步检测回写不得覆盖
ALTER TABLE "ErrorItem" ADD COLUMN "humanRegionLocked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ErrorItem" ADD COLUMN "humanFigureLocked" BOOLEAN NOT NULL DEFAULT false;
