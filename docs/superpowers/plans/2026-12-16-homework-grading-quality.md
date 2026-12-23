# 批改作业质量修复 · 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 修掉用户实测的三大缺陷：双栏页框选跨栏、集合型多空判错、入库前不能重框原题图/配图。

**Architecture:** ① OCR 几何检测栏构 + regionJson 扩 `column/left/right`（向后兼容）→ 框、裁图、配图三处共用同一份二维区域；② `HomeworkItem.answerMode`（AI 解题输出，弱信号默认 unknown→按 ordered）+ 无序多重集判分；③ confirm 接 `overrides[]` + `ErrorItem.humanRegionLocked/humanFigureLocked` 人工锁，弹窗接 `RegionEditorDialog`。

**Tech Stack:** Next.js (App Router) + Prisma/SQLite + react-image-crop + sharp + 本地 OCR(8805)。

**Spec:** `docs/superpowers/specs/2026-12-16-homework-grading-quality-design.md`

## Global Constraints

- `regionJson` 相对纸面千分比 0-1000；`paper-overlay.ts`（前端画框）与 `homework-crop.ts`（后端裁图）必须同源
- 旧数据无 `column/left/right/answerMode` → 行为与现在完全一致（向后兼容）
- 不让 AI 输出精确 left/right 坐标；配图检测无 bbox 不算检测到
- 禁止「填空外观」重排判分：只有 `answerMode === "unordered"` 才走无序
- 改库前备份；验收用临时镜像账号；写库 `PRAGMA busy_timeout=30000`
- 测试命令：`VITEST_EXIT=0`（`npx vitest run src/__tests__/unit --reporter=dot`）、`tsc`、`BUILD_EXIT=0`

## Review Focus

1. 双栏页只有 2-3 行 OCR 文字（图多字少）→ 栏构检测不得把单栏误判为两栏
2. `answerMode` 缺失/乱写 → 一律按 ordered，不得悄悄退化为 unordered
3. 同值重复的多空（如「0、0、5」）→ 多重集必须按计数匹配，不得去重后误判对
4. 手工重框后管理员改判/重跑批改 → 不得丢 overrides / 被自动检测覆盖
5. 旧批次（无 column）→ 前端画框/裁图尺寸不变

---

### Task 1: `answerMode` 字段 + 解题输出 + 落库

**Files:**
- Modify: `prisma/schema.prisma`（HomeworkItem 加 `answerMode String?`）
- Create: `prisma/migrations/20261216120000_homework_item_answer_mode/migration.sql`
- Modify: `src/lib/ai/homework-solve.ts`
- Modify: `src/lib/homework-group.ts`
- Modify: `src/app/api/homework/[id]/page/route.ts`
- Modify: `src/app/api/homework/[id]/route.ts` + `src/lib/homework/types.ts`

**Interfaces:**
- `MarkdownSolution.answerMode?: string` — `"ordered" | "unordered" | "unknown"`
- `MergedItem.answerMode?: string`
- `HomeworkItem`（types.ts）：`answerMode?: string | null`

- [ ] **Step 1: schema + migration**
  - `HomeworkItem` 加 `answerMode String?`
  - migration.sql: `ALTER TABLE "HomeworkItem" ADD COLUMN "answerMode" TEXT;`
- [ ] **Step 2: solver 提示词加 `### ANSWERMODE` 小节**
  ```
  ### ANSWERMODE
  答案是否与填写顺序有关：ordered（按空依次对位）｜unordered（答案是一组结果、顺序不限，如「写一写可能的数」「哪些」）｜unknown（不确定）
  ```
- [ ] **Step 3: parser** — `SECTION_RE` 加 `ANSWERMODE`；buf 加 `ANSWERMODE: []`；out 加 `answerMode: normalizeSolutionEnum(buf.ANSWERMODE.join(" "), ["ordered","unordered","unknown"] as const)`
- [ ] **Step 4: mergeByGroup** — MergedItem 加 answerMode：取第一条非 unknown（`list.map(e=>e.solution.answerMode).find(v=>v && v!=="unknown") ?? "unknown"`）
- [ ] **Step 5: page/route.ts 落库** — create data 加 `answerMode: item.answerMode ?? null`
- [ ] **Step 6: GET /api/homework/:id select 加 `answerMode: true`；types.ts HomeworkItem 加 `answerMode?: string | null`**
- [ ] **Step 7: 单测** — `src/__tests__/unit/homework-answer-mode.test.ts`：parser 三态 + 缺失→unknown + merge 取非 unknown
- [ ] **Step 8: 跑测** `npx vitest run src/__tests__/unit/homework-answer-mode.test.ts`

### Task 2: 无序多重集判分（`answer-compare.ts` + `answer-parts.ts`）

**Files:**
- Modify: `src/lib/answer-compare.ts`
- Modify: `src/lib/answer-parts.ts`
- Modify: `src/app/api/homework/[id]/page/route.ts`（compareAnswers 第 4 参数）
- Modify: `src/components/homework/homework-item-detail.tsx`（compareAnswerParts 传 answerMode）

**Interfaces:**
- `compareAnswers(correctRaw, studentRaw, questionText?, answerMode?: string | null): CompareResult`
- `compareAnswerParts(correctRaw, studentRaw, options?: { answerMode?: string | null }): AnswerPart[]`

- [ ] **Step 1: 无序分支** — `answerMode === "unordered"` 时：`splitValues(correctRaw)` / `splitValues(studentRaw)` 拆值；多重集（按计数）一对一匹配，等价用 `valueNumber` 相等或 `normalize` 相等或 `sameAnswerStrict`；整组全匹配且数量相等 → `{verdict:"correct",confidence:0.9}`；有匹配但未全匹配 → `{verdict:"wrong",confidence:0.85}`；0 匹配 → 继续走原逻辑（可能 unknown）
  - 判定前必须 normalize 去掉学生作答里的序号前缀（复用 splitSegments 逻辑或 splitValues）
- [ ] **Step 2: 展示层无为** — `compareAnswerParts` 加 options：unordered 时跳过「按顺序补齐」，改为「每个学生段在未用的 correct 段里找 valuesMatch 的」→ match/mismatch
- [ ] **Step 3: 调用点** — page/route.ts 第 116 行 `compareAnswers(solution.answer, solution.studentAnswer, solution.question, solution.answerMode)`；第 225 行补抽后重判传 `item.answerMode ?? null`；homework-item-detail.tsx `compareAnswerParts(item?.answerText, item?.studentAnswer, { answerMode: item?.answerMode })`
- [ ] **Step 4: 单测** — `homework-answer-unordered.test.ts`：`"8030754、8037054、8037504、8370504"` vs `"8370754、8037504、8037054、8030754"` → wrong + parts 3 match 1 mismatch（mismatch 的 text 是 8370754）；全对 → correct；ordered 时示例不变（回归）
- [ ] **Step 5: 跑测** `npx vitest run src/__tests__/unit/homework-answer-unordered.test.ts`

### Task 3: 双栏检测 `column-detect.ts`

**Files:**
- Create: `src/lib/homework/column-detect.ts`
- Test: `src/__tests__/unit/homework-column-detect.test.ts`

**Interfaces:**
```ts
export type ColumnLayoutKind = "single" | "two_column" | "uncertain";
export interface ColumnLayout { kind: ColumnLayoutKind; splitX: number | null } // splitX: 0-1 相对整图宽
export function detectColumnLayout(lines: OcrLine[]): ColumnLayout
```

- [ ] **Step 1: 写测试** — 合成三组行：① 全宽单栏（x 0.1~0.9 均匀）→ single；② 双栏（左簇 center 0.15-0.45，右簇 0.55-0.85，中间无行）→ two_column 且 0.45<splitX<0.55；③ 行数 <4 → uncertain；④ 全宽标题行(w>0.6)不影响判定
- [ ] **Step 2: 实现** — 过滤 `w > 0.6` 的行（标题/整行表格）；<4 行 → uncertain；20 桶中心 x 直方图；左右半各找峰；峰间找最小谷（桶均值）→ 谷占比 ≤10% 且两峰各 ≥25% 行 → two_column（splitX = 谷中心），否则 single
- [ ] **Step 3: 跑测** 期望全 PASS
- [ ] **Step 4: 真样张校准** — 用双栏批次 `cmxpi28yp000013mpy9ftjkm3` 的页图 OCR（顶点需调阈值），确保 two_column；用单栏批次 `cmxph1k2f000cr0okybswm9yr` 确认 single

### Task 4: regionJson 二维扩展（overlay + crop 同源）

**Files:**
- Modify: `src/lib/homework-crop.ts`（`CropRegion` 加 `column?: "left"|"right"|"full"`, `left?: number`, `right?: number`；`cropRegionToJpeg` 横向按 left/right 裁）
- Modify: `src/lib/homework/paper-overlay.ts`（`CropRegion` 同步；新增 `regionToRect(region, paper) → {top,bottom,left,right}` 全 0-1）
- Modify: `src/components/homework/homework-paper-view.tsx`（画框改用矩形）
- Test: `src/__tests__/unit/homework-region-rect.test.ts`

- [ ] **Step 1: 单测** — `regionToRect`：无 left/right → 全宽；有 left=30,right=470 → left 0.03, right 0.47（纸面换算后）
- [ ] **Step 2: cropRegionToJpeg 支持横向** — `paperW = paper.right-paper.left`；`x1 = paper.left + round(region.left/1000*paperW)`（缺省 0→paper.left）、`x2 = paper.left + round(region.right/1000*paperW)`（缺省 1000→paper.right）；`width=max(1, x2-x1)`
- [ ] **Step 3: paper-overlay.regionToRect** — 具体：`left = paperLeft + (region.left ?? 0)/1000*paperW` …（paperLeft/paperWidth 需传入 pageBox——看现有 regionToBand 签名，扩成传 `paperLeftRatio/paperWidthRatio`）
- [ ] **Step 4: HomeworkPaperView 改用 regionToRect 画红框**（原 regionToBand 的单维 top/bottom 保留给旧数据）
- [ ] **Step 5: 跑测**

### Task 5: 双栏时每题写 column/left/right（page/route.ts）

**Files:**
- Modify: `src/app/api/homework/[id]/page/route.ts`
- Modify: `src/lib/homework/import-preview.ts` / `import-crop.ts`（确认裁图走二维已自动生效，无需改）

**Interfaces:** 新增 helper `assignColumns(items, lines, layout)`（放 `column-detect.ts`）：
```ts
export interface ItemColumnHint { column: "left"|"right"|"full"; left: number; right: number } // 0-1000 相对纸面宽（近似按整图 x*1000）
export function assignItemColumns(
  items: {top:number|null; bottom:number|null}[],
  lines: OcrLine[],
  layout: ColumnLayout,
  paperTopRatio?: number, paperSpanRatio?: number,   // 纸面 y 换算（0-1 整图）
  paperLeftRatio?: number, paperWidthRatio?: number, // 纸面 x 换算（0-1 整图）
): (ItemColumnHint | null)[]
```

- [ ] **Step 1: 写测试** — 双栏两题：左题 OCR 行在左半 → column=left, left≈min x, right≈max x（相对纸面）；右题 → right；无行的题 → null
- [ ] **Step 2: 实现** — 按 item 的 top/bottom（0-1000 相对纸面 → 相对整图 y 需 paperTop/paperSpan！改用「行 y 与 item 纵向区间 相对比例重叠」判定归属：行中心落在 band 内）；把命中的行按 `center < splitX` 分左右；`column`= 多数的边，left/right = 该栏内行 x min/(max(x+w))；横跨 splitX 的宽行（>0.6）忽略
- [ ] **Step 3: page/route.ts 接入** — `detectColumnLayout(ocr.lines)` 只在 `two_column` 时给 regionJson 加 `column/left/right`
- [ ] **Step 4: regionJson 写库** — `{page, top, bottom, ...(column?{column,left,right}:{})}`
- [ ] **Step 5: 跑测**

### Task 6: 双栏配图局部检测

**Files:**
- Modify: `src/lib/ai/figure-detect-page.ts` 或 `src/lib/attribution/outbox-consumer.ts`（processFigureEvents 处）

- [ ] **Step 1: 看现有 `detectFigureBoxesPage(imageDataUrl)` 与消费者调用点**，
- [ ] **Step 2: 当 `regionJson.column` 存在（双栏）时**：先 `sharp` 裁出该题 region 局部图（复用 `cropRegionToJpeg`），把局部图送 figure 检测，bbox（相对局部图 0-1）映射回整页（x 加偏移）；新 helper `detectFiguresInRegion(pageBuf, region)`
- [ ] **Step 3: 校验 bbox 落在该题区域** 否则丢弃；无 bbox → 保持 figureStatus 非 ready
- [ ] **Step 4: 跑测**

### Task 7: confirm `overrides[]` + 人工锁

**Files:**
- Modify: `prisma/schema.prisma` → ErrorItem 加 `humanRegionLocked Boolean @default(false)`、`humanFigureLocked Boolean @default(false)`
- Create: migration `20261216121000_error_item_human_locks/migration.sql`
- Modify: `src/app/api/homework/[id]/confirm/route.ts`
- Modify: `src/lib/attribution/outbox-consumer.ts`（回写前查锁）

**Interfaces:**
```ts
// confirm POST body 新增
overrides?: Array<{
  itemId: string;
  overrideRegionJson?: string;
  forceFallback?: boolean;
  figureBoxes?: Array<{ x: number; y: number; w: number; h: number }>; // 整图 0-1
  hasFigure?: boolean;
}>
```

- [ ] **Step 1: schema + migration**
- [ ] **Step 2: confirm route** — body 解析 overrides；对每个 itemId：用了 overrideRegionJson → 那题裁图用新 region（即 `cropQuestionImageForImport(overrideRegion...)`），并写 `humanRegionLocked: true`；forceFallback → `cropStatus=FALLBACK`，原图=整页；hasFigure===false → `figureStatus=none` + `humanFigureLocked=true`；figureBoxes 非空 → 用该 boxes 直接裁配图 → `figureStatus=ready` + `humanFigureLocked=true`
- [ ] **Step 3: 消费者** — processFigureEvents 回写 `figureStatus/figureImageUrl` 前 `if (errorItem.humanFigureLocked) skip`
- [ ] **Step 4: 单测** — overrides 映射函数纯函数抽取 `applyImportOverrides(...)` 测 4 种组合
- [ ] **Step 5: 跑测**

### Task 8: 弹窗接 RegionEditorDialog

**Files:**
- Modify: `src/components/homework/homework-import-review-modal.tsx`
- Modify: `src/app/api/homework/[id]/import-preview/route.ts`（返回每题 pageIndex + 是否需要 pageDataUrl；加上 `pageCount`/已有 page 路由 `/api/homework/:id/pages/:index`）

- [ ] **Step 1: 数据** — 弹窗拿页面图 URL（`/api/homework/:id/pages/:index`）
- [ ] **Step 2: 状态** — `overrides: Map<itemId, {...}>` + `editing: {itemId, mode: "region"|"figure"} | null`
- [ ] **Step 3: 按钮接线** — 重框原题图 → `RegionEditorDialog`（底图=整页，初始 region=当前；保存 → `overrideRegionJson` + 状态改「已手工重框」）；整页直入 → `forceFallback=true`；手动框选配图 → 弹 `RegionEditorDialog`（最多 4 框）→ `figureBoxes` + `hasFigure=true`；确认无图 → `hasFigure=false`
- [ ] **Step 4: 确认导入** — POST confirm 带 overrides（只发有改动的项）
- [ ] **Step 5: UI 校验** — 改完跑 `verify_html.py` 不适用（真组件）；用 tsc + build

### Task 9: 验收与上线

- [ ] **Step 1: `npx tsc --noEmit`** → 0
- [ ] **Step 2: 全量单测** → `VITEST_EXIT=0`
- [ ] **Step 3: `npx next build`** → `BUILD_EXIT=0`
- [ ] **Step 4: 备份库 → 迁移** → `golive.sh`（先扫 `/proc/*/fd` 无进程占 db）→ 新 pid
- [ ] **Step 5: 真机验收（临时镜像账号）** — ① 双栏批次 `cmxpi28yp000013mpy9ftjkm3`：看 regionJson 是否带 column/left/right、框不跨栏；② 判分：跑「写一写七位数」用例确认 3 对 1 错；③ 弹窗重框：用 `RegionEditorDialog` 改一题 → 确认导入 → 错题本原图是新区域；④ 「确认无图」→ figureStatus=none 且不被覆盖
- [ ] **Step 6: 清理临时账号/文件 + 汇报（含 `stat` 核验）**
