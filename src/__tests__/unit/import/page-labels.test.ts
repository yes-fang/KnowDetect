import { describe, expect, it } from "vitest";
import { chunkLabels, labelFromLine, labelsFromText, pageQuestionLabels } from "@/lib/import/page-labels";

const line = (text: string, y: number, h = 0.02) => ({ text, x: 0.05, y, w: 0.6, h });

describe("pageQuestionLabels 数题号", () => {
    it("识别「第N题」与「N.」两种写法", () => {
        expect(labelFromLine("第3题")).toBe("3");
        expect(labelFromLine("3.")).toBe("3");
        expect(labelFromLine("3、计算下面各题")).toBe("3");
        expect(labelFromLine("（3）求面积")).toBe("3");
        expect(labelFromLine("A.头部")).toBeNull();
        // 小数/算式不能被当成题号（1.5 的 1. 后面紧跟数字）
        expect(labelFromLine("1.5 × 8 = 12")).toBeNull();
        expect(labelFromLine("3.")).toBe("3");
    });

    it("一段真正的题号序列（作业帮 PDF 第2页实测形态）", () => {
        const lines = [
            line("第1题", 0.02),
            line("学校购买了一些棋类.", 0.05),
            line("第2题", 0.30),
            line("下面是某班同学的身高统计表", 0.34),
            line("第3题", 0.60),
            line("计算下面各题", 0.64),
        ];
        const labels = pageQuestionLabels(lines);
        expect(labels.map((entry) => entry.label)).toEqual(["1", "2", "3"]);
        expect(labels[0].height).toBeGreaterThan(0.2);
        expect(labels[2].y + labels[2].height).toBeCloseTo(0.994, 2);
    });

    it("页眉里重复出现的题号不会打断序列", () => {
        const lines = [
            line("第1题", 0.10),
            line("题干一", 0.14),
            line("第2题", 0.40),
            line("题干二", 0.44),
            line("第1题", 0.90), // 页脚/答案区的重复题号
        ];
        const labels = pageQuestionLabels(lines);
        expect(labels.map((entry) => entry.label)).toEqual(["1", "2"]);
    });

    it("没有题号的页返回空数组（交给整页单次抽取兜底）", () => {
        expect(pageQuestionLabels([line("一些散落的文字", 0.2)])).toEqual([]);
    });

    it("文字层里题号不从 1 开始也能数（第2页 第7题…第11题）", () => {
        const text = ["第7题", "小江的爸爸…", "第8题", "学校购买了一些棋类.", "第9题", "第10题", "第11题"].join("\n");
        expect(labelsFromText(text)).toEqual(["7", "8", "9", "10", "11"]);
    });

    it("文字层比 OCR 更可靠：优先用它作为校验基准", () => {
        // 实测：同一页 OCR 数出 5 个，文字层是 6 个（第1题…第6题）
        const text = Array.from({ length: 6 }, (_, index) => `第${index + 1}题\n题干`).join("\n");
        expect(labelsFromText(text)).toHaveLength(6);
    });

    it("分批：按每批 n 个切分，最后一批可以不满", () => {
        const labels = pageQuestionLabels([
            line("1. 第一题", 0.05), line("2. 第二题", 0.15), line("3. 第三题", 0.25),
            line("4. 第四题", 0.35), line("5. 第五题", 0.45),
        ]);
        const chunks = chunkLabels(labels, 2);
        expect(chunks.map((chunk) => chunk.length)).toEqual([2, 2, 1]);
    });
});