# 智能题库 UI 规格提取（用于 AI全科侦探 迭代）

来源：`/path/to/docs/04-研究与调研/智能题库调研/book-structuring-webext-0.0.32`
（浏览器扩展 v0.0.32，Vue3 + Naive UI + UnoCSS，CSS 在 `assets/*.css`，页面/组件在 `chunks/*.js`）

所有数值都是从编译产物 CSS 里逐条捞出来的，不是估计。

---

## 1. 设计语言（全局 token）

| 项 | 值 | 出处 |
|---|---|---|
| 主色 | `#3b82f6`（蓝） | `--primary-color` |
| 文字主色 | `#1e293b` / `#334155` | present/taboo 系列规则 |
| 次要文字 | `#64748b` | document-paper、recognition 展开块 |
| 弱文字/占位 | `#94a3b8` / `#999` | 同上 |
| 分隔线 | `#e2e8f0`（细）/ `#94a3b859`（虚线） | document-paper `__question` |
| 浅底 | `#f8fafc` / `#f1f5f9` | recognition-paper-expand / hover |
| 圆角 | `4px`(49 处) / `6px`(35) / `8px`(45) | 全站统计 |
| 正文 | `15px / line-height 1.6` | `.document-paper` |
| 常规 UI 字 | `12px`(124 处) / `13px`(49) / `11px`(45) | 全站统计 |
| 标题 | `1.25rem/700`；小节 `1rem/600` | document-paper `__title`/`__section-title` |
| 阴影 | `0 1px 3px rgba(0,0,0,.12), 0 1px 2px rgba(0,0,0,.08)` | `.document-paper` |

**要点：他们是「小字号 + 小圆角 + 细边框 + slate 灰阶」的文档型密度，不是大圆角大留白的卡片型。** 我之前的 `rounded-xl` 大卡片方向是错的。

---

## 2. 关键版面（逐块实测值）

### 2.1 A4 纸张（题卡/试卷/结果的主容器）
```css
.document-paper {
  max-width: 210mm;          /* A4 宽，不是 1200px 之类 */
  padding: 12mm 14mm;
  font-size: 15px; line-height: 1.6;
  border-radius: 4px;
  box-shadow: 0 1px 3px rgba(0,0,0,.12), 0 1px 2px rgba(0,0,0,.08);
}
.document-paper__question { margin-bottom:.875rem; padding-bottom:.5rem;
  border-bottom:1px dashed #94a3b859; }        /* 题与题之间虚线分隔，不用卡片 */
.document-paper__question-actions { justify-content:flex-end; gap:.25rem; opacity:.85 }
.document-paper img { max-width:min(100%,280px); max-height:120px; border-radius:4px }
.document-paper-toolbar { max-width:210mm; margin-inline:auto; padding:.5rem .25rem }
```

### 2.2 编辑面板的左右结构（题卡编辑）
```css
.question-card-prefix-panel {
  display:grid; grid-template-columns:188px minmax(0,1fr);
  gap:14px; height:100%; min-height:0;
}
```
（左侧 188px = 题号/前缀导航，右侧 = 内容区；`min-height:0` 保证内部滚动）

### 2.3 侧边栏（编辑器内的目录栏）
```css
.full-tiptap-side-rail { width:140px; max-height:min(560px,60vh);
  border-left:1px solid var(--border); transition:width .2s }
.full-tiptap-side-rail.is-collapsed { width:36px }   /* 收起只留 36px 竖条 */
.full-tiptap-side-rail__title { font-size:12px; font-weight:600 }
.full-tiptap-toc-item__btn { font-size:12px; line-height:1.4; padding:4px 0 }
.full-tiptap-toc-item__page { font-size:11px; tabular-nums; min-width:1.25em }
```

### 2.4 预览上限（全局统一）
```css
max-height: min(560px, 60vh);     /* 弹层/预览统一封顶，别超过一屏 60% */
max-height: min(560px, 72vh);     /* 需要更高时用 72vh */
```

### 2.5 紧凑卡片（列表/表单）
```css
.n-card-header { padding: 8px 12px }
.n-card__content { padding: 10px 12px }
.tiptap { min-height: 4rem }
.children-editor-collapse .n-collapse-item__header { font-size:13px }
scroll-margin-top: 4.5rem;        /* 锚点跳转时避开吸顶栏 */
```

### 2.6 识别结果展开块（类似我们的「题干/答案/解析」分区）
```css
.recognition-paper-expand {
  background:#f8fafc; border:1px solid #e2e8f0cc; border-radius:6px;
  padding:.625rem .75rem; font-size:.8125rem(13px); line-height:1.5;
}
.recognition-paper-expand__label { color:#64748b; font-size:.6875rem(11px); font-weight:600 }
.recognition-paper-expand__value { color:#334155 }
行与行之间：border-top:1px dashed #e2e8f0cc; padding-top:.5rem
```

---

## 3. 页面级结构（从 chunk 名与 CSS 反推）

| 页面 | chunk | 结构要点 |
|---|---|---|
| 截图识别工作区 | `page-screenshot-recognition-*.js/.css` | 裁切用 cropper（`vpc-root`：`width/height 100%`，图片 `max-height:100%`）；识别结果用「纸张文档」渲染（document-paper），结果详情用 13px 紧凑展开块 |
| 题卡编辑 | `QuestionEditDrawer-*.js/.css` | 抽屉 + `188px/1fr` 面板；子题卡片 `_sub-question-card` 头 8/12、体 10/12；折叠头 13px；`scroll-margin-top:4.5rem` |
| 缩略图条 | `ThumbnailStrip-*.js/.css` | 横向缩略条（我们现在缺这一层） |
| PDF 切题 | `pdf-split-*.js` | 画框 → 逐框出题卡 |
| 试卷列表 | `papers-*.js/.css` | 列表页（表格/卡片混排，未展开细读） |
| 组卷 | `compose-*.js` | 选题 → 组卷 |
| 讲义 | `handout-template-*.js`、`volume-*.js` | 册/章 + Tiptap 纸张编辑 |

---

## 4. 我们该抄什么、不该抄什么

**抄（结构与密度）**
1. A4 纸张隐喻：结果/题卡用 `210mm` 纸 + `12mm 14mm` 内边距 + `15px/1.6`，题间用**虚线分隔**而不是一张张卡片。
2. `188px + 1fr` 的编辑面板：左侧窄导航（题号），右侧内容，`gap:14px`。
3. 全局预览封顶 `min(560px,60vh)`，别让图片撑爆一屏。
4. 小字号（12/13px）+ 小圆角（4/6/8px）+ 细边框的密度感。
5. 折叠栏 `140px ↔ 36px`，收起时竖排文字。
6. 锚点跳转配 `scroll-margin-top: 4.5rem`，避免被吸顶工具栏盖住。

**不抄**
- 他们的册/章/卷三级内容体系（我们是错题 + 题库 + 讲义三层，不需要照搬）。
- Tiptap 那套 100+ 个标题模板（讲义模板）——成本远超收益。
- 会员/额度、第三方题库站点入口等商业模块。

---

## 5. 落到我们四个页面的改造清单

| 我们的页面 | 现状问题 | 按规格要改成 |
|---|---|---|
| 录入错题（多题录入） | 预览偏小、右栏偏宽、卡片大圆角 | 画布 `1fr` + 右栏 `460px`；画布白纸 `4px` 圆角 + 细阴影；右栏题卡改 `8/12` 内边距、13px 正文、缩略图 `max-height:120px` |
| 批改作业结果页 | 单条卡片流，答案/解析平铺 | 右栏改「A4 纸」结果卡：`210mm` 限宽、`15px/1.6`、题间虚线；答案块用 13px 紧凑展开块 |
| 题库/错题本列表 | 大卡片 + 大留白 | 行式列表：12px 主字 + 11px 次要、行高 44–48px、hover `#f8fafc`、分隔线 `#e2e8f0` |
| 讲义编辑 | 块列表偏松 | `188px` 章节导航 + 内容区；纸张预览 `210mm` |

---

## 6. 验收方式（每页都要过）
1. 截图（1440×900 + 390×844 两档）。
2. 用视觉模型按「密度 / 对齐 / 重叠 / 留白 / 层级」打分（0–10）。
3. 低于 7 分按反馈改，改完重新截图复评。
