<p align="center">
  <img src="public/icons/icon.png" width="128" height="128" alt="KnowDetect 应用图标">
</p>

# KnowDetect（AI 全科侦探）

**简体中文** | [English](README.en.md)

面向 K12 家庭的 AI 全科学习与错题管理系统：拍作业、拍题目或导入题库文件，由 AI 完成分题、识别、批改和讲解，围绕错题本形成「录入 → 归因 → 练习 → 复习 → 组卷打印」闭环。支持语文、数学、英语、科学等学科，适合孩子日常作业、错题整理、单元复习与家长辅导。

## ✨ 主要功能

### 作业批改与错题录入

- **📷 拍照批改作业**：拍整页作业或试卷，AI 自动分题、逐题判断对错、统计正确率，只把错题留在本页；可查看原题图片、逐题核对，并当场生成订正单、错题归档和打印稿。
- **📥 多种录入方式**：单题拍照、长截图自动分题、多题框选、剪贴板粘贴（Ctrl/⌘+V）、文字输入；支持从 PDF、Word（.docx）、Excel（.xlsx）、CSV、JSON 导入题目。
- **🧩 AI 分题定位**：整页照片或长截图先在原图上定位每道题的区域，确认后再裁剪识别；支持一页多题拆分、跨页题目拼接、逐题校对，照片题可在原图上调整框选区域。
- **🔍 AI 识别与解析**：识别题干、学生作答、参考答案和解析，判断学科，按知识点库打标签并评定 1–5 星难度；可开启「导入前人工确认」，先在校对页修改再保存。
- **🖼️ 图片处理**：按文件内容识别真实格式，支持 JPG、PNG、WebP、HEIC/HEIF；自动处理照片旋转方向，裁剪使用原图并限制输出尺寸与体积，避免题目小字模糊。
- **🔁 自动判重**：按题干相似度判断是否已有同题，超过阈值不重复录入，只在原题下记录一次作答。
- **🎓 年级规则**：可按账户设置固定年级或由 AI 根据题目识别年级；手工选择优先，图片、文字和批量导入统一生效。
- **🆔 题目 ID**：每道题有短 ID，可复制并在错题本中直接定位；打印的错题和试卷标有来源 ID，方便回填结果。

### 题目内容与讲解

- **∑ LaTeX 公式**：题干、答案和解析支持 `$...$`、`$$...$$`、`\(...\)`、`\[...\]`，编辑时可在源代码和预览之间切换；检测到公式错误可让 AI 修复写法。
- **🖼️ 题目配图**：识别时由 AI 用 SVG 重绘配图，详情页、打印和试卷共用；可调整配图显示比例和位置，也可查看、替换拍照原图。
- **⭐ 难度星级**：导入时由 AI 评定 1–5 星难度，支持手动修改；难度同时用于组卷筛选和加练选题。
- **🏷️ 知识点标签**：按学段和学科维护知识点库，题目由 AI 从对应学科的知识点中选标签；支持自定义标签，整本错题本可让 AI 重新识别知识点和难度。
- **🎬 SVG 动画讲解**：AI 按解题思路生成分步骤 SVG 动画，支持播放/暂停、拖动进度、重播和全屏；文字与界面语言一致。
- **🔊 语音讲解**：点击播放器喇叭启用语音，画面等语音读完再进入下一步；可选浏览器本地语音或云端 TTS，语速可调。
- **📐 GeoGebra 动态演示**：数学、物理题可由 AI 生成交互式 GeoGebra 图形（默认关闭，可在设置中开启）。
- **🧠 说题单**：错题可生成可打印的「说题单」，把解题思路拆成提示卡/空白卡，适合孩子口头讲题和家长检查。

### 错题本与复习闭环

- **📚 错题本管理**：按年级、学期、学科、掌握状态、知识点、难度和卷别筛选；支持批量操作、两题相似度比较和题目 ID 定位。
- **🔄 举一反三（题库优先）**：生成同知识点变式题时，优先从已审核题库中按知识点、题型和难度匹配题目，匹配不到再调用 AI 生成；节省额度，答案更可控。
- **🎯 按难度抽题**：组卷难度档 `easy / medium / hard / harder` 映射到 1–5 星，并按 ±1 星容差筛选；不足时逐级放宽到同题型/同学科，避免抽不到题。
- **📈 掌握度跟踪**：根据变式练习、复习单和试卷作答历史更新题目与知识点掌握度；记录复习安排与阶段状态。
- **📅 复习单与今日复习**：按间隔计划生成复习单和今日复习列表；完成核对时写入题级练习记录（幂等，重复提交不重复计数）并更新掌握度。
- **✍️ 加练与变式**：基于原题生成同知识点变式题；同类型加练优先选择不高于原题难度的题目，题库题按曝光轮转并避免重复。
- **🕸️ 知识网**：每个学科一张知识网，从知识点直接查看详情、相关错题和统计，方便定位薄弱环节。
- **📊 统计分析**：错题数量、掌握率、作答趋势和学科分布，支持按时间范围和学科筛选。

### 题库、组卷与讲义

- **🗂️ 题库管理**：独立题库，支持题目录入、PDF 批量导入与拆题、待确认队列、题目校对、知识点和题型标注、题库搜索。
- **📄 PDF 题库导入**：批量导入教辅/试卷 PDF，按页拆分题目，识别题干、选项、答案和解析，导入后可人工确认或批量审核。
- **📝 组卷**：按错题本、知识点、题型、掌握情况或题库抽题；支持 A/B 平行卷、按题型分大题、逐题分值和总分统计。
- **🖨️ 打印与答题卡**：生成 A4 打印试卷、答题卡和复习单，可导出 PDF；错题也可直接筛选打印题目、答案、解析、知识点或原图。
- **📖 讲义**：把题库或错题按章节整理成讲义并导出打印，适合单元复习和打印练习。
- **📤 导入导出**：错题可按 JSON、Excel、Word 导出，Excel 列与题库导入模板一致，支持往返导入。
- **🧾 后台任务**：识别、AI 生成、动画语音、批量标注、组卷等耗时事务在后台继续执行，离开页面不会中断；拍照识别结果在「识别任务」中持久保存。

### 管理与部署

- **🔐 多用户与管理后台**：支持注册、登录和用户数据隔离；管理员可开关注册、限制每日 AI 次数和并发、查看调用与 token 用量、启用/禁用或删除用户。
- **⚙️ AI 配置**：管理员在「设置 → AI 设置」选择 AI 提供商，填写 Base URL、API Key 和模型，保存到配置文件后立即生效；也可通过 `.env` 配置默认值。支持 MiniMax、MiniMax Code OAuth、智谱 GLM、DeepSeek、Kimi、千问 Qwen、阶跃星辰 StepFun、火山引擎（按量/Agent/Coding/免费）、Anthropic、Azure OpenAI、OpenAI 兼容接口、Google Gemini 等。
- **🔊 语音配置**：TTS 可选浏览器本地语音或云端语音（MiniMax、千问、智谱、阶跃星辰、火山引擎、OpenAI 等，复用对应渠道 Key）。
- **💾 数据备份与恢复**：在设置中导出/导入数据备份，包含错题本、错题、标签、练习记录、试卷和偏好；账户凭据和 AI 配置不在备份中。
- **🔑 首次初始化**：全新安装不预置固定管理员密码；启动后通过日志中的初始化链接（或数据目录 `config/setup-token`）创建管理员账号，再进入安装向导配置 AI 和创建错题本。
- **🛡️ AI 数据授权**：首次使用 AI 功能前会展示数据授权说明，列出将发送给第三方 AI 服务商的数据，同意后才发送；可随时撤回。
- **🧭 数据存储与隐私**：数据保存在本机 SQLite 数据库和配置目录；本仓库不内置第三方遥测地址，默认不会向外部发送使用统计，管理员可在设置中管理相关开关。
- **🐞 调试日志**：管理员可开启调试模式并导出 JSON 日志，导出时自动去除 API Key、密码和令牌。
- **💻 多端部署**：Web（PC / 手机 / PWA）、Docker 部署文件、桌面端、飞牛 OS 与 Android 打包源码；也可直接用 Node.js 运行源码。

## 🖼️ 界面预览

| 错题本 | 录入题目 |
| --- | --- |
| ![错题本](doc/screenshots/notebook.png) | ![录入题目](doc/screenshots/upload.png) |

| 题目详情与讲解 | 组卷与打印 |
| --- | --- |
| ![题目详情与讲解](doc/screenshots/question-detail.png) | ![组卷与打印](doc/screenshots/exam.png) |

| SVG 动画讲解 | 学习统计 |
| --- | --- |
| ![SVG 动画讲解](doc/screenshots/svg-animation.png) | ![学习统计](doc/screenshots/practice-stats.png) |

更多界面截图见 `doc/screenshots/`；部署、AI 配置、使用指南和常见问题见 `doc/` 与 `doc/wiki/`。

## 🚀 快速开始

### 方式一：源码运行

环境要求：Node.js 22+（推荐 24）、npm。

```bash
npm ci
npx prisma generate
cp .env.example .env        # 按需填写 AI 提供商配置；生产环境务必修改 NEXTAUTH_SECRET
npx prisma migrate deploy
npx prisma db seed
npm run build
npm start
```

开发模式：

```bash
npm run dev                 # http://localhost:3000
```

首次启动后，打开启动日志中的初始化链接（或读取数据目录下的 `setup-token`）创建管理员，然后按向导配置 AI 渠道并创建第一个错题本。

### 方式二：Docker 部署

仓库提供 `Dockerfile` 与 `docker-compose.yml`，可自行构建镜像：

```bash
docker build -t knowdetect .
docker run -d --name knowdetect -p 3000:3000 \
  -v "$(pwd)/data:/app/data" \
  -v "$(pwd)/config:/app/config" \
  -e NEXTAUTH_SECRET="$(openssl rand -base64 32)" \
  -e AUTH_TRUST_HOST=true \
  knowdetect
```

> 部署时请持久化 `data/`（SQLite 数据库）和 `config/`（应用配置与 AI Key），并在生产环境设置随机的 `NEXTAUTH_SECRET`。

### 方式三：安装包与多端

仓库包含 `packaging/` 下的桌面端、飞牛 OS、Android 打包源码以及 npm 包装脚本，可按 `doc/INSTALL_PACKAGES.md` 自行构建；也可以直接使用 Web 版添加到手机主屏幕（PWA）。

## ⚙️ AI 与服务配置

### 网页配置（推荐）

1. 管理员登录 → 右上角设置图标 → **AI 设置**。
2. 选择 AI 提供商，填写 Base URL、API Key（或使用 MiniMax Code 网页登录）、模型名。
3. 点击「测试连接」验证可用后保存，配置写入 `config/app-config.json`（或 `CONFIG_DIR` 指定目录），立即生效。
4. 同一页面可配置语音讲解（TTS）提供商；普通用户的个人偏好单独保存。

### 环境变量（`.env`）

主要环境变量见 `.env.example`：

| 变量 | 说明 |
| --- | --- |
| `DATABASE_URL` | SQLite 数据库地址，默认 `file:./dev.db` |
| `NEXTAUTH_SECRET` | 会话加密密钥，生产必须改为随机值 |
| `AUTH_TRUST_HOST` | Docker/PaaS 环境设为 `true`，从请求头推断 URL |
| `CONFIG_DIR` | `app-config.json` 所在目录，默认 `./config` |
| `AI_PROVIDER` | AI 提供商：`minimax`、`glm`、`deepseek`、`kimi`、`qwen`、`stepfun`、`volcengine*`、`anthropic`、`azure`、`openai`、`gemini`、`minimax-code` 等 |
| `*_API_KEY` / `*_BASE_URL` / `*_MODEL` | 各 AI 提供商的 Key、接口地址和模型，留空使用默认值 |
| `TTS_MODE` | `browser`（默认）或云端语音提供商 |
| `ALLOW_REGISTRATION` | 是否允许新用户注册，默认 `false` |
| `AI_DAILY_LIMIT` / `AI_CONCURRENCY_LIMIT` | 普通用户每日 AI 次数上限 / 同模型并发上限 |
| `TELEMETRY_DISABLED` | 设为 `true` 强制关闭全部遥测记录与外发 |
| `LOG_LEVEL` / `DEBUG_DB` | 日志级别 / SQL 调试日志 |

网页中保存的设置优先于环境变量。

## 🧪 开发与测试

```bash
npx tsc --noEmit            # TypeScript 类型检查
npm run test:unit           # 单元测试
npm run test:integration    # 集成测试
npm run test:review         # 复习/判题回归测试
npm run lint                # ESLint
npm run test:e2e            # Playwright 端到端测试
npm run knip                # 未使用文件/导出自检
```

## 🔧 技术栈

- 框架：Next.js（App Router）+ React + TypeScript
- 样式与组件：Tailwind CSS + Radix UI
- 数据库：Prisma + SQLite
- 认证：NextAuth
- 测试：Vitest（单元 / 集成）、Playwright（E2E）
- 部署：Node.js、Docker，以及桌面端 / 飞牛 OS / Android 打包源码

## 📚 更多文档

- `doc/wiki/`：快速开始、部署、AI 配置、使用指南、练习与试卷、设置与用户、备份恢复、常见问题
- `doc/QUESTION_FORMAT.md`：题目 JSON 格式
- `doc/MARKDOWN_GUIDE.md`：Markdown 与公式说明
- `doc/HTTPS_SETUP.md`：HTTPS 与摄像头/屏幕截图配置
- `doc/INSTALL_PACKAGES.md`：桌面端、飞牛 OS、Android、npm 打包说明
- `doc/PRIVACY.md`、`doc/EULA.md`：隐私与使用协议
- `doc/BACKGROUND_TASKS.md`、`doc/TABLE_RECOGNITION.md`：后台任务与表格识别说明

## 🤖 给 WorkBuddy / AI Agent 的安装与更新

- 首次安装：`npm run agent:install`（安装依赖、生成 Prisma、迁移数据库、构建；保留 `data/` 与 `config/`）
- 更新：先 `git pull --ff-only`，再执行 `npm run agent:update`（不会删除错题库 `data/` 和 AI 配置 `config/`）
- 全新安装会自动创建默认管理员：用户名 `admin` / 密码 `admin`（登录框支持「邮箱 / 用户名」）；首次登录必须修改密码，随后进入 `/onboarding` 引导页填写姓名、学段、当前年级/学期，选择教材范围（内置大纲仅在四年级上册可选；其他年级可选择暂不使用大纲），并创建至少一个错题本
- 本机已安装并登录 WorkBuddy 时，引导页会自动检测 WorkBuddy 自带的 `codebuddy` CLI（Windows 桌面版路径如 `C:\Program Files\WorkBuddy\resources\app.asar.unpacked\cli\bin\codebuddy`，支持 `versions\<版本>` 布局；用本机 Node 运行），可直接使用 WorkBuddy 内置模型与积分，无需填写 API Key；也可在「设置 → AI 设置」选择 `WorkBuddy CLI（本机）`。Note：KnowDetect 服务必须和 WorkBuddy 桌面端装在同一台电脑上，并保持 WorkBuddy 已登录

## 📄 许可与来源

本项目基于 MIT 许可的开源错题本项目二次开发，原项目版权声明与许可全文保留在 [LICENSE](LICENSE)。本项目继续以 MIT 许可发布；转载请注明来源并保留 LICENSE 中的版权声明。
