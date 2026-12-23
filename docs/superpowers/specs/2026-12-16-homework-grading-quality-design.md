# 批改作业质量修复 · 设计稿 v0.1

> 2026-12-16 · 来源：多模型讨论收敛（GPT助手 + Gemini专家，群聊 10:36–10:37）+ 用户实测反馈
> 用户决定：**第 1 项（双栏 + 多空判分）+ 第 2 项（人工校正重框）都做**，合成一个「批改作业质量」项目推进。
> 按 superpowers 流程：本文档批准前不写产品代码（HARD-GATE）。

---

## 1. 要解决的问题（为什么做）

用户实测发现三个真实缺陷：

| # | 现象 | 根因 |
|---|---|---|
| A | 一页双栏排版的数学作业，框选横跨左右两栏（系统第 8 题框同时盖住左栏第 6 题小问）；配图（计数器/几何图）被 AI 识别成文字描述、不出配图 | 框选只有纵向 `top/bottom`，无横向栏信息；配图检测是「整页一次」，双栏版面把模型搞混 |
| B | 一题多空（写一写可能的七位数），正确答案 4 个、学生作答 3 对 1 错（错的那空顺序不同），系统按「顺序位置对齐」→ 4 空全标红「4空与答案不同」 | `answer-compare.ts` / `answer-parts.ts` 都是**位置对齐**，不识别「集合型多空（顺序无关）」 |
| C | 确认入库弹窗里「重框原题图 / 整页直入 / 手动框选配图 / 确认无图」按钮是占位 toast，点了没真功能 | 上轮做了布局版，`RegionEditorDialog` + confirm `overrides[]` + `humanLocked` 未接入 |

## 2. 目标 / 非目标 / 反目标

**目标**：
- 双栏页面：框、裁图、配图三处都用「该题真实的二维区域」，不横跨中缝
- 集合型多空：顺序无关的答案集合，3 对 1 错就标「3 对 1 错」，不整体误判
- 确认入库前：原题图、配图都能**手工校正**，校正结果入库后生效

**非目标**（本轮不做）：
- 不做「一页完美分栏识别」的通用版面分析——只解决「左右两栏」这个最常见形态，`uncertain` 时走回退
- 不改作文/开放题判定（那是另一套 unknown 流程）
- 不做预检缓存（弹窗 loading 优化，另开）

**反目标**（做了就算失败）：
- **禁止**让 AI 输出精确 left/right 坐标定框（模型 bbox 不可复现、易裁偏，`multi-model-discussion` 技能已记教训）
- **禁止**仅凭「填空题外观」就把判分改成无序（会误伤按顺序填的题）
- **禁止**渲染层静默补业务题干/猜题意（沿用 `ai-quanke-detective` 红线）

## 3. 约束

- Next.js + SQLite 单机，无 Redis/Postgres
- `regionJson` 现行格式 `{page, top, bottom}`（相对纸面千分比 0-1000），**前端画框（`paper-overlay.ts`）与后端裁图（`cropRegionToJpeg`）同源**，改一处必须同步另一处
- OCR 行带 `x/w/y/h`（归一化 0-1），可做横向几何
- 配图检测 = `detectFigureBoxesPage`（整页一次），已有按框裁图的消费者逻辑可复用
- 手工校正的框选组件 = `RegionEditorDialog`（react-image-crop，`DraftRegion` 0-1 相对坐标）
- 数据安全硬规则：改库先备份、验收用临时镜像账号、写库加 `PRAGMA busy_timeout`

## 4. 方案（approaches：考虑过什么、为什么这么选）

### 4.1 双栏识别

**方案 X1（不采用）：让 AI 输出 left/right**
让模型在分题时直接给每题横向范围。
- 风险：模型归一化坐标偏移幻觉、不可复现；`multi-model-discussion` 技能已记录「LLM bbox 不可靠」教训。**否决**。

**方案 X2（不采用）：整页当成 2 个独立「伪页」**
按中缝切开，左半当 page 0、右半当 page 1。
- 会破坏题号连续性（左栏第 3 题 → 右栏第 4 题），且跨栏大图（如整页标题、跨栏表格）没法归属。**否决**。

**方案 X3（采用）：OCR 几何聚类检测栏构 + regionJson 加横向字段**
- **栏构检测**：统计整页 OCR 行的水平中心 x 分布 → 双峰聚类 + 中央留白带 → `single | two_column | uncertain`。聚类结果只是证据，不硬裁。
- **栏界**：左栏右边界 = 两峰谷底 x；右栏左边界 = 谷底 x 附近（考虑页边距/装订阴影，不固定 50%）。
- **每题归属与横向区间**：按题号顺序、垂直邻近、缩进把 OCR 行归到某栏；该题 left/right = 所属栏界 ∩ 该题文字行实际横向范围（min/max），不写成固定 0–50%。
- **regionJson 扩展**（向后兼容，旧数据无这些字段 = 单栏行为不变）：
  ```ts
  {
    page: number; top: number; bottom: number;   // 原字段
    column?: "left" | "right" | "full";          // full = 跨栏（标题/整页内容）
    left?: number; right?: number;                // 相对纸面宽度的千分比 0-1000
  }
  ```
- **不确定时**：`column: "uncertain"`？——不，命中 uncertain 时**不写 column**，按旧行为（横跨全宽）并让前端显示「布局不确定，请人工确认」。

**配图检测配套**：检测到双栏时，不再把整页图丢给 `detectFigureBoxesPage`，而是**先按栏/题区域裁出局部图再检测**，提示词明确「计数器/几何图/图表/数轴都要出可裁 bbox，不要转述成文字描述」；局部 bbox 映射回整页坐标，校验落在该题区域内，才作为配图。**模型的文字转述不算检测结果**（无 bbox → `failed` 重试 / 人工框选）。

### 4.2 多空判分（集合型顺序无关）

**方案 Y1（不采用）：启发式「出现集合关键词就无序」**
题干含「哪些/可能/写一写」就按无序比。
- 误伤风险大（「依次写出下列各数」含「写出」但要求有序）。**否决**。

**方案 Y2（不采用）：所有多空都按多重集匹配**
- 会破坏标签空（「孙悟空：神通广大」）、步骤题（先算加再算乘）。**否决**。

**方案 Y3（采用）：显式 `answerMode`，默认 ordered，unordered 走多重集**
- 新增题型语义字段 `answerMode: "ordered" | "unordered" | "unknown"`，来源 = **AI 解题时输出**（`homework-solve.ts` 的 TYPE/FORMAT 已有先例，属「弱信号 + parser 容错」，不改 schema 加布尔列，存进 `regionJson` 之外的…——需要决定存哪里，见 4.4）。
- 判定逻辑（服务端 `answer-compare.ts`）：
  - `ordered`（默认，含 legacy）：现有行为不变
  - `unordered`：**多重集匹配**——学生每个值在正确答案里找「未被匹配的等价项」，一对一；可重复项按计数，不按位置。示例：正确 `{8030754,8037054,8037504,8370504}`、学生 `{8370754,8037504,8037054,8030754}` → 3 匹配、8370754 未匹配 → **3 对 1 错**，verdict=wrong（不是 unknown、不是全错 0 对），展示层标出 3 绿 1 红。
  - 标签空 / 步骤题必须有 label 或保持 ordered，绝不悄悄退化为 unordered。
- 展示层（`answer-parts.ts`）同样支持 unordered：按多重集匹配逐空标 match/mismatch，不按位置。
- 题干无法可靠判定模式时：走 `ordered` 并显示「答案顺序规则待确认」，提供人工改判入口，**不自动改判**。

### 4.3 人工校正（确认入库前能重框）

**现状**：弹窗（`HomeworkImportReviewModal`）布局已上线；重框按钮是 toast 占位。

**方案 Z（采用）**：
- 点「重框原题图」/「手动框选配图」→ 打开 **`RegionEditorDialog`**（复用，react-image-crop，最多 4 框），底图=该题所在的整页原图（或当前裁图/配图区域），用户拖拽红框选区域。
- 坐标转换：`RegionEditorDialog` 的 `DraftRegion` 是整图 0-1 相对坐标；保存时换算成纸面千分比 `left/right/top/bottom` 写进 override。
- **数据流**：弹窗「确认导入」时，confirm POST body 增加：
  ```ts
  overrides?: Array<{
    itemId: string;
    overrideRegionJson?: string;        // 用户重框后的 {page,top,bottom,column?,left?,right?}
    forceFallback?: boolean;            // 整页直入 → cropStatus=FALLBACK + originalImageUrl=整页
    figureBoxes?: {x:number;y:number;w:number;h:number}[];  // 相对整页 0-1
    hasFigure?: boolean;                // 手工「确认无图」= false，手工框选 = true
  }>
  ```
- **人工锁**：ErrorItem 加 `humanLocked`（或 `humanEditVersion`）——用户对某字段做过人工校正就写 1，后台消费者回写前检查；locked 则丢弃异步检测结果（防 sdnTB3 那种「旧任务覆盖人工修改」）。**按字段区分原题框 / 配图锁**（避免只重框原题却锁死配图检测）。
- 整页直入语义：`originalImageUrl` = 整页原图 + `cropStatus=FALLBACK`；前端明确标注「整页回退」，绝不伪装成单题精准裁图。

### 4.4 `answerMode` 存哪里（关键决定）

选项：
- A. 存 `HomeworkItem`（每次批改重新算）→ 循环依赖：判分要 answerMode，但 answerMode 又是解题产物。可行（解题已落库再判）。
- B. 存 `ErrorItem`（入库后）→ 判分发生在入库前（批改时），来不及。**否决**。
- C. 不存库，判分时现场由 `questionText` + AI 输出带在 `analysis` 里 → 不可靠。
- **决定：A**。`HomeworkItem` 加 `answerMode String?`（`ordered|unordered|unknown`），AI 解题 `homework-solve.ts` 输出 `### ANSWERMODE` 小节，parser 归一；缺失/非法 → `unknown` → 判定按 ordered 走（保守）。迁移：`prisma/schema.prisma` `HomeworkItem.answerMode`。

## 5. 已定出的处理方式（they decided）

来源 = 多模型讨论收敛（群里 GPT助手 + Gemini专家 一致）：

- 栏构检测信号：中央留白带优先，x 分布聚类为辅；合并输出 `single/two_column/uncertain`
- 双栏下裁图：优先「该题所在栏的完整纵向区间」，保留题号/题干/小问/笔迹；栏也不确定才整页
- 配图：做题区域局部检测，禁止「文字转述当检测结果」；无有效 bbox → 保留「AI 未检出」+ 人工框选入口
- 多空：`answerMode` 默认 ordered；unordered 多重集一对一匹配；标签空/步骤题绝不退化；无法判定时保有序 + 人工确认
- 人工校正：复用 RegionEditorDialog；overrides[] 进 confirm；人工锁按字段生效；整页直入 = FALLBACK + 整页图 + 显式标注

## 6. 留给实现者决定的

- 双峰聚类的具体实现（k-means vs 峰值检测）与阈值——用当前 OCR 数据调，先跑 5 张双栏样张
- `RegionEditorDialog` 弹窗里底图用「整页」还是「当前裁图」——默认整页（人工框选要有上下文），实现时看交互顺滑度
- `answerMode` 的 UI 显隐：错题本详情展示「答对 n/m」时的具体文案
- 人工锁字段名/粒度：倾向 `humanRegionLocked`、`humanFigureLocked` 两个可选字段（替代单一 humanLocked），实现时可简化

## 7. 验收标准（做完怎么算对）

1. 双栏数学页：框不跨中缝；裁图只含该题所在栏；配图能出计数器/几何图 bbox
2. 「写一写可能的七位数」：学生 3 对 1 错 → 判定 wrong + 展示「3 对 1 错」（红圈只有 8370754）
3. 确认入库弹窗：点重框 → 真弹出框选器；框完入库后错题本原图 = 新框区域
4. 「确认无图」→ 入库后配图 = 无，后台异步检测不覆盖
5. 旧数据/无 answerMode/无 column：行为与现在完全一致（向后兼容）
6. 全量单测 `VITEST_EXIT=0`、`BUILD_EXIT=0`；真实批次走一遍 != 只跑单测