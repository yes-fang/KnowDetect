/**
 * 薄弱知识点 → 可出卷单元 的映射。
 *
 * 错题挂的标签大多是知识点节点（KP-...-U3-N2）或没有 code 的自由标签；
 * 题库里真正有 approved 题的是「单元」级标签（KP-...-U3）。
 * 所以这里把每个薄弱标签归到它所属的单元，并按单元聚合错题权重。
 */

export interface WeakTagInput {
    id: string;
    name: string;
    subject: string;
    code: string | null;
    parentId: string | null;
    /** 这个标签上累计的错题数（来自错题标签关联或掌握度表） */
    errorCount: number;
}

export interface UnitTagInput {
    id: string;
    name: string;
    code: string | null;
    parentId: string | null;
}

export interface WeakUnit {
    code: string;
    name: string;
    /** 归到该单元的薄弱知识点名（保留原始粒度，前端展示用） */
    weakNames: string[];
    /** 该单元累计错题权重 */
    errorCount: number;
}

const UNIT_CODE = /-U\d+$/;
const KP_CODE = /-U\d+-N\d+$/;

/**
 * 把一个标签解析到它所属的单元（返回单元 code）。
 * - 单元自身：code 匹配 -U\d+$
 * - 知识点节点：向上找 parentId 对应的单元
 * - 没有 code 的自由标签：按同名标签找有 code 的版本；找不到则返回 null
 */
export function resolveUnitCode(
    tag: WeakTagInput,
    allTags: UnitTagInput[],
): string | null {
    if (tag.code && UNIT_CODE.test(tag.code)) return tag.code;
    if (tag.code && KP_CODE.test(tag.code)) {
        const parent = allTags.find((item) => item.id === tag.parentId);
        if (parent?.code && UNIT_CODE.test(parent.code)) return parent.code;
        return null;
    }
    // 无 code：按同名找有 code 的标签
    const sameName = allTags.find((item) => item.name === tag.name && item.code && UNIT_CODE.test(item.code));
    if (sameName?.code) return sameName.code;
    const sameNameKp = allTags.find((item) => item.name === tag.name && item.code && KP_CODE.test(item.code));
    if (sameNameKp) {
        const parent = allTags.find((item) => item.id === sameNameKp.parentId);
        if (parent?.code && UNIT_CODE.test(parent.code)) return parent.code;
    }
    return null;
}

/** 把薄弱标签聚合成单元列表（按错题权重降序）。 */
export function aggregateWeakUnits(
    weakTags: WeakTagInput[],
    allTags: UnitTagInput[],
): WeakUnit[] {
    const byCode = new Map<string, WeakUnit>();
    for (const tag of weakTags) {
        const code = resolveUnitCode(tag, allTags);
        if (!code) continue;
        const unitTag = allTags.find((item) => item.code === code);
        if (!unitTag) continue;
        const current = byCode.get(code) ?? {
            code,
            name: unitTag.name,
            weakNames: [],
            errorCount: 0,
        };
        if (!current.weakNames.includes(tag.name)) current.weakNames.push(tag.name);
        current.errorCount += Math.max(0, tag.errorCount);
        byCode.set(code, current);
    }
    return [...byCode.values()].sort((a, b) => b.errorCount - a.errorCount);
}
