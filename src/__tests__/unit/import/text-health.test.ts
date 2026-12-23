import { describe, expect, it } from "vitest";
import { checkQuestionNumberChain, checkTextLayerHealth } from "@/lib/import/file-parsers/pdf/text-health";

describe("checkTextLayerHealth", () => {
    it("识别字体没内嵌 ToUnicode 的乱码（Latin-1 混在中文里）", () => {
        // 实测样本：作业帮 PDF 经 gs 重新嵌入字体后丢 ToUnicode
        const garbled = "学校购买了一些棋类。种类 中ÿ象棋 每套ÿ格/元 128 数量/套 45 用4000元X围棋,选ë合适的估算方法 小江的爸爸1V钟能录入140个字,照à计算";
        const health = checkTextLayerHealth(garbled.repeat(6));
        expect(health.suspect).toBe(true);
        expect(health.suspectCount).toBeGreaterThan(0);
        expect(health.samples.length).toBeGreaterThan(0);
    });

    it("正常中文（含 ×÷° 等符号）不误判", () => {
        const normal = "一块玻璃摔碎成四块，应带第（ ）块去。26×48＝1248，角度是 60°，面积 560m²。".repeat(6);
        expect(checkTextLayerHealth(normal).suspect).toBe(false);
    });

    it("纯英文文档不误判", () => {
        const english = "Read the passage and answer the questions below. ".repeat(10);
        expect(checkTextLayerHealth(english).suspect).toBe(false);
    });

    it("样本太短不做判断", () => {
        expect(checkTextLayerHealth("中ÿ象棋").suspect).toBe(false);
    });
});

describe("checkQuestionNumberChain", () => {
    it("缺题时给出缺失题号", () => {
        const text = "第1题\n题干\n第2题\n题干\n第3题\n题干\n第5题\n题干\n第6题\n题干";
        const result = checkQuestionNumberChain(text, ["1", "2", "3", "5", "6"]);
        expect(result.expected).toEqual([1, 2, 3, 4, 5, 6]);
        expect(result.missing).toEqual([4]);
    });

    it("题号齐全时不报缺题", () => {
        const text = "第1题\n题干\n第2题\n题干\n第3题\n题干";
        expect(checkQuestionNumberChain(text, ["1", "2", "3"]).missing).toEqual([]);
    });

    it("实际条数多于题号时不误报（同题多问被拆开）", () => {
        const text = "第1题\n题干\n第2题\n题干";
        expect(checkQuestionNumberChain(text, ["1", "2", "2", "2"]).missing).toEqual([]);
    });
});