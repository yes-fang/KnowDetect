-- 多空答案填写是否与顺序有关：ordered | unordered | unknown（NULL = 旧数据，按 ordered 处理）
ALTER TABLE "HomeworkItem" ADD COLUMN "answerMode" TEXT;
