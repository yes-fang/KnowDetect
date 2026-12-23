import { describe, expect, it } from 'vitest';
import {
    COLUMN_GAP_PX,
    decideColumns,
    estimateTextWidthPx,
    halfWidthUnits,
} from '@/lib/question/column-decision';
import { chooseOptionColumns } from '@/lib/question/option-columns';

/**
 * 第 26 条：列数判定唯一实现。
 * 这三组断言就是「三处合一」的契约 —— 详情页、词表、打印都走同一套规则。
 */
describe('decideColumns 唯一实现', () => {
    it('4 个短选项：容器够宽时 4 个一行', () => {
        expect(decideColumns({ cellWidthsPx: [60, 60, 60, 60], containerPx: 600, maxColumns: 4 })).toBe(4);
    });

    it('4 个中等选项：放不下 4 个就退到 2×2', () => {
        // 4 个各 200px：4 列需要 200*4+30=830 > 600；2 列需要 200*2+10=410 ≤ 600
        expect(decideColumns({ cellWidthsPx: [200, 200, 200, 200], containerPx: 600, maxColumns: 4 })).toBe(2);
    });

    it('4 个长选项：2 列也放不下 → 各占一行', () => {
        expect(decideColumns({ cellWidthsPx: [350, 350, 350, 350], containerPx: 600, maxColumns: 4 })).toBe(1);
    });

    it('3 个短选项 + 手机 2 列上限：仍然 2 列（不能退化成 1 列）', () => {
        // 回归：候选列数曾被 maxColumns 截断成 [1,2]，导致 ZZX8Mz 从 2 列变 1 列
        expect(
            decideColumns({ cellWidthsPx: [45, 45, 45], containerPx: 250, maxColumns: 2, allowRaggedThree: true }),
        ).toBe(2);
    });

    it('手机最多 2 列：即使 4 个能并排也只给 2', () => {
        expect(decideColumns({ cellWidthsPx: [60, 60, 60, 60], containerPx: 600, maxColumns: 2 })).toBe(2);
    });

    it('3 个选项允许 2+1（选择题），词表不允许参差', () => {
        // 三个各 220px：3 列需要 220*3+20=680 > 600*0.8=480；2 列需要 220*2+10=450 ≤ 480
        expect(decideColumns({ cellWidthsPx: [220, 220, 220], containerPx: 600, maxColumns: 4, allowRaggedThree: true })).toBe(2);
        // 词表（不允许参差）：2 不能继承 3 个的档位 → 直接 1
        expect(decideColumns({ cellWidthsPx: [220, 220, 220], containerPx: 600, maxColumns: 4, allowRaggedThree: false })).toBe(1);
    });

    it('不含图片/负宽度的输入不炸', () => {
        expect(decideColumns({ cellWidthsPx: [], containerPx: 600, maxColumns: 4 })).toBe(1);
        expect(decideColumns({ cellWidthsPx: [NaN, 0], containerPx: 600, maxColumns: 4 })).toBe(1);
        expect(decideColumns({ cellWidthsPx: [100], containerPx: 0, maxColumns: 4 })).toBe(1);
    });

    it('间距计入判定：刚好差一个 gap 就降档', () => {
        // 两个各 295px：2 列需要 295*2+10=600 = 容器宽 → 放得下
        expect(decideColumns({ cellWidthsPx: [295, 295], containerPx: 600, maxColumns: 2 })).toBe(2);
        // 再加 1px 就放不下
        expect(decideColumns({ cellWidthsPx: [296, 296], containerPx: 600, maxColumns: 2 })).toBe(1);
        expect(COLUMN_GAP_PX).toBe(10);
    });

    it('三个入口共用同一决策（选择题入口与直接调用结果一致）', () => {
        const widths = [150, 150, 150];
        expect(chooseOptionColumns(widths, 480, 4)).toBe(
            decideColumns({ cellWidthsPx: widths, containerPx: 480, maxColumns: 4, allowRaggedThree: true }),
        );
    });

    it('字符估算与打印单位换算口径稳定', () => {
        expect(estimateTextWidthPx('AB')).toBe(16);
        expect(estimateTextWidthPx('中文')).toBe(30);
        expect(halfWidthUnits('AB')).toBe(2);
        expect(halfWidthUnits('中文')).toBe(4);
    });
});
