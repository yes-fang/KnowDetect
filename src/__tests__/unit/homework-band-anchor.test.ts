import { describe, expect, it } from "vitest";
import { refineBandsByOcrAnchors } from "@/lib/homework/band-anchor";
import type { OcrLine } from "@/lib/import/label-bands";

const line = (text: string, y: number): OcrLine => ({ text, x: 0.05, y, w: 0.6, h: 0.02 });

describe("refineBandsByOcrAnchors（OCR 锚点校正纵向区间）", () => {
    it("用题干锚点定 top、下一个锚点定 bottom（0~1000 相对纸面）", () => {
        const lines = [
            line("甲乙两地相距600km。下图线段上依次标有a、b、c、d四个点", 0.30),
            line("王叔叔开车从甲地出发去乙地，每小时行驶108km", 0.36),
            line("一个平行四边形花圃相邻两边长分别是14米和12米", 0.42),
        ];
        const items = [
            { question: "甲乙两地相距600km。下图线段上依次标有a、b、c、d四个点，甲在左端，乙在右端。", top: 100, bottom: 200 },
            { question: "王叔叔开车从甲地出发去乙地，每小时行驶108km，3小时后到达服务区。", top: null, bottom: null },
            { question: "一个平行四边形花圃相邻两边长分别是14米和12米，如图把花圃平均分成4块", top: 500, bottom: 600 },
        ];
        const out = refineBandsByOcrAnchors(items, lines, { top: 0, bottom: 999 }, 1000);
        expect(out[0].anchored).toBe(true);
        expect(out[0].top).toBe(291); // 锚点 294（locateAnchor 上移 6‰）- 3 余量
        expect(out[0].bottom).toBe(352); // 下一个锚点 354 - 2
        expect(out[1].anchored).toBe(true);
        expect(out[1].top).toBe(356); // 与上一题 bottom(352) 留 4 余量，防重叠
        expect(out[1].bottom).toBe(412);
        expect(out[2].anchored).toBe(true);
        expect(out[2].bottom).toBe(1000); // 最后一题延到纸底
    });

    it("整页一个锚点都没有 → 保留模型区间（宁可不改）", () => {
        const out = refineBandsByOcrAnchors(
            [{ question: "完全不存在于OCR里的题干内容", top: 120, bottom: 340 }],
            [line("其它文字", 0.5)],
            { top: 0, bottom: 999 },
            1000,
        );
        expect(out[0]).toEqual({ top: 120, bottom: 340, anchored: false });
    });

    it("缺题号的题（OCR 整行漏读）夹进相邻锚点窗口，窗口内按题数均分", () => {
        // 第 1 页实测：OCR 漏读第 3、4 题，只读到 2 和 5
        const lines = [
            line("2. 上午8：30开始测试，60分钟后测试结束", 0.192),
            line("5. 已知A×□=432，那么（A×2）×□=", 0.284),
        ];
        const items = [
            { question: "上午8：30开始测试，60分钟后测试结束", no: "2", top: 190, bottom: 230 },
            { question: "10□9360000≈11亿，□里最小填", no: "3", top: 230, bottom: 255 },
            { question: "已知A×□=432，那么", no: "5", top: 280, bottom: 330 },
        ];
        const out = refineBandsByOcrAnchors(items, lines, { top: 0, bottom: 999 }, 1000);
        expect(out[0].anchored).toBe(true);
        expect(out[1].anchored).toBe(true); // 窗口均分（否则模型区间会压到别人的题上）
        expect(out[1].top as number).toBeGreaterThan(out[0].top as number);
        expect(out[1].bottom as number).toBeLessThan((out[0].bottom as number) + 80);
        expect(out[2].top as number).toBeGreaterThan(out[1].top as number);
        expect(out[1].bottom as number).toBeLessThanOrEqual(out[2].top as number);
    });

    it("左右并排的两题（动手操作 1/2、4/5）切左右半屏", () => {
        const lines = [
            { text: "1、过点A分别画出已知直线的垂线，并标出垂足M、N。", x: 0.09, y: 0.070, w: 0.4, h: 0.02 },
            { text: "2、过点A、B分别作对边的垂线。", x: 0.57, y: 0.069, w: 0.3, h: 0.02 },
            { text: "3、数一数下图中分别有几组互相平行", x: 0.09, y: 0.174, w: 0.5, h: 0.02 },
        ];
        const items = [
            { question: "过点A分别画出已知直线的垂线，并标出垂足M、N。", no: "1", top: 60, bottom: 170 },
            { question: "过点A、B分别作对边的垂线。", no: "2", top: 60, bottom: 170 },
            { question: "数一数下图中分别有几组互相平行和互相垂直的线段", no: "3", top: 170, bottom: 300 },
        ];
        const out = refineBandsByOcrAnchors(items, lines, { top: 0, bottom: 999, left: 0, right: 999 }, 1000, 1000);
        expect(out[0].left).toBe(0);
        expect(out[0].right).toBeLessThan(600);
        expect(out[1].left).toBeGreaterThan(200);
        expect(out[1].right).toBe(1000);
        expect(out[2].left).toBeUndefined();
    });

    it("OCR 为空 → 原样返回", () => {
        const out = refineBandsByOcrAnchors([{ question: "x", top: 10, bottom: 20 }], [], null, 1000);
        expect(out[0].anchored).toBe(false);
    });

    it("题号行优先：题干 OCR 认不全也能按「1. / 2.」题号行定段", () => {
        const lines = [
            line("1. 2025年末全国总人口", 0.12),
            line("2. 上午8:30开始测试", 0.22),
            line("3. 批发部上午售出187箱冰棍", 0.30),
        ];
        const out = refineBandsByOcrAnchors(
            [
                { question: "2025年末，全国总人口为1404890000人（OCR 认不全）", no: "1", top: 80, bottom: 190 },
                { question: "上午8:30开始测试，60分钟后测试结束", no: "2", top: 200, bottom: 280 },
                { question: "批发部上午售出187箱冰棍", no: "3", top: 300, bottom: 400 },
            ],
            lines,
            { top: 0, bottom: 999 },
            1000,
        );
        expect(out.every((b) => b.anchored)).toBe(true);
        expect(out[0].top).toBeLessThanOrEqual(120);
        expect(out[0].bottom).toBeLessThanOrEqual(220);
    });

    it("口算/竖式是栅格：按 4 列/竖式列位排布，不再纵向切成一整条", () => {
        const lines = [
            line("三、计算1.直接写出得数。", 0.757),
            line("72+49=12132×70=240", 0.777),
            line("2.列竖式计算。", 0.823),
            { text: "209×57=36913", x: 0.04, y: 0.846, w: 0.13, h: 0.02 },
            { text: "293×64=18752", x: 0.19, y: 0.849, w: 0.13, h: 0.02 },
        ];
        const items = [
            { question: "72+49=____", no: "1", top: 770, bottom: 790 },
            { question: "32×70=____", no: "2", top: 770, bottom: 790 },
            { question: "209×57＝____", no: "1", top: 840, bottom: 900 },
            { question: "293×64＝____", no: "2", top: 840, bottom: 900 },
        ];
        const out = refineBandsByOcrAnchors(items, lines, { top: 0, bottom: 999, left: 0, right: 1199 }, 1600, 1200);
        expect(out[0].anchored).toBe(true);
        expect(out[0].left).toBeDefined();
        expect(out[1].left as number).toBeGreaterThan(out[0].left as number); // 第 2 列在第 1 列右边
        expect(out[2].left).toBeDefined(); // 竖式也有列框
        expect(out[3].left as number).toBeGreaterThan(out[2].left as number);
    });

    it("模型 top 颠倒（第 2、3 题）时，窗口按输出顺序(index)而非模型 top 排", () => {
        const lines = [
            line("1. 第一题题干内容甲乙丙丁", 0.10),
            line("4. 第四题题干内容甲乙丙丁", 0.60),
        ];
        const items = [
            { question: "第一题题干内容甲乙丙丁", no: "1", top: 100, bottom: 150 },
            { question: "第二题（OCR 漏读）", no: "2", top: 600, bottom: 650 }, // 模型 top 错位
            { question: "第三题（OCR 漏读）", no: "3", top: 120, bottom: 160 }, // 模型 top 也错位
            { question: "第四题题干内容甲乙丙丁", no: "4", top: 600, bottom: 700 },
        ];
        const out = refineBandsByOcrAnchors(items, lines, { top: 0, bottom: 999 }, 1000);
        expect(out[1].top as number).toBeGreaterThan(out[0].top as number);
        expect(out[1].top as number).toBeLessThan(out[2].top as number);
        expect(out[2].bottom as number).toBeLessThanOrEqual(out[3].top as number);
    });
});
