/** 中文界面文案（从 src/lib/translations.ts 拆分而来，纯移动，勿改文案） */
import { miscZh } from './parts/zh/misc';
import { commonZh } from './parts/zh/common';
import { reviewZh } from './parts/zh/review';
import { homeworkZh } from './parts/zh/homework';
import { statsZh } from './parts/zh/stats';
import { bankZh } from './parts/zh/bank';

/** 中文界面文案：按领域拆到 parts/zh/，此处只做汇总 */
export const zh = {
    ...miscZh,
    ...commonZh,
    ...reviewZh,
    ...homeworkZh,
    ...statsZh,
    ...bankZh,
};
