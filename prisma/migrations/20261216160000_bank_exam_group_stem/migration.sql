-- ④ 题库粒度：题库与组卷快照都带大题前提（组卷单题抽出也带大前提）
ALTER TABLE "BankQuestion" ADD COLUMN "groupStem" TEXT;
ALTER TABLE "ExamQuestion" ADD COLUMN "groupStem" TEXT;
