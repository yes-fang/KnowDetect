# 题库质检 · 已完成（2026-11-25 13:51）

## 最终结果（3456 题全量判完）
| 处置 | 题数 | 占比 |
|---|---:|---:|
| keep 可保留 | 2294 | 66% |
| split 需拆分 | 584 | 17% |
| review 需人工复核 | 337 | 10% |
| archive 建议归档 | 201 | 6% |
| merge 需合并 | 30 | 1% |
| fix-figure 需补图 | 10 | 0.3% |

## 产物位置
- 审计库：`data/bank-audit.db`（表 ai_full_result，含 disposition 原始 + disposition_final 修正 + model）
- 报告与 CSV：`/path/to/knowdetect-docs/题库质检-20261125/`
- 脚本：`run-rules-audit.py`（A）、`sample-teacher-audit.py`（B）、`full-teacher-audit.py`（C）、`apply-corrections.py`（修正）、`make-c-report.py`（报告）

## 重要口径
- 模型混合：glm-5.2 判 1364 条（首夜）+ group/never-stuck 判 2092 条（余额耗尽后）
- 两处纠正：配图按字段事实纠正（178→10）、带选项重判 171 条
- 全程只标记不删，主库只读

## 事故教训（已写进技能）
1. zhipu 余额耗尽返回 429，不是限流；脚本必须识别 fatal 立即停
2. AI 看不到图，配图维度必须用字段事实裁决
3. 871 题选项在 optionsJson，判断前必须喂给模型

## 处置 1、2 已执行（2026-11-25 14:52）
- 归档 201 条：status → pending（退出可组卷 approved 池）；approved 1047 → 996，总数不变 3456
- 配图纠正：2 条有图改回 keep，8 条转 review（其中 6 条是把 □ 填空框误认成图）
- 备份：knowdetect-app/data/.backup-disposition-20261125_145250.db
- 快照/回滚：snapshots/disposition-20261125_145250.json
  回滚命令：python3 apply-disposition.py --rollback snapshots/disposition-20261125_145250.json
- 校验：quick_check ok ｜ /login 200 ｜ approved 996 / pending 2460 / total 3456

## 待处置
- split 584（single_choice 268 / fill_blank 150 / true_false 39 / solution 28 / calculation 23 / 其他 96）
- review 337（缺答案 101 / 内容缺失 69 / 缺选项 53 / 截断 19 / 其他 103）

## 拆分执行结果（2026-11-25 19:26）
- 处理原题 509 条 → 生成新题 2026 条（平均 4 条/原题）
- 题库总数 3456 → 5482；approved 996 → 987；pending 2460 → 4495
- 新题全部 pending，未进组卷池；原题转 pending 未删
- 核验：quick_check ok / 空题干 0 / 空答案 0 / 同组重复 0
- 回滚：`python3 rollback-split.py --dry` 看，`--apply` 执行
- 未处理：44 条判定不拆、3 条 JSON 截断、约 18 条阅读/完形/写作

## 拆出题补图（2026-11-25 20:0x）
- 34 条「题干要图但拆出后无图」的小问，已从原记录复制 bbox/pageIndex/figureImageUrl
- 复核：要图小问 43 条 → 全部有图（43 条内嵌 base64，0 条依赖源页裁切，失效 0）
- 回滚：`python3 copy-figure-to-split.py --rollback`
- 预览：`reports/拆分对照预览-50条.md` / `.html`（纯单列，窄屏不截断）
- 预览生成器：`make-split-preview.py`（可改 TARGET_ITEMS / SEED）

## 全批确认（2026-11-25 21:29）
- 2026 条新拆题 → approved；approved 987 → 3013；pending 4495 → 2469；总数 5482
- 备份：.backup-approve-20261125_212901.db
- 回滚：`python3 approve-split.py --rollback`
- 核验：quick_check ok / approved 缺答案 32 条（全是原有作文·画图类开放题，非拆出题）
- 交接文档：workspace/session-handoff/knowdetect-2026-11-25.md
