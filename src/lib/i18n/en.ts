/** 英文界面文案（从 src/lib/translations.ts 拆分而来，纯移动，勿改文案） */
import { miscEn } from './parts/en/misc';
import { commonEn } from './parts/en/common';
import { reviewEn } from './parts/en/review';
import { homeworkEn } from './parts/en/homework';
import { statsEn } from './parts/en/stats';
import { bankEn } from './parts/en/bank';

/** 英文界面文案：按领域拆到 parts/en/，此处只做汇总 */
export const en = {
    ...miscEn,
    ...commonEn,
    ...reviewEn,
    ...homeworkEn,
    ...statsEn,
    ...bankEn,
};
