-- 大题前提：同组小题共享的题干要求（如「一 选出与画线单词同类的一项。」）
ALTER TABLE "HomeworkItem" ADD COLUMN "groupStem" TEXT;
