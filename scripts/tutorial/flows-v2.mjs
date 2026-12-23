/**
 * 教程流程 v2：录入错题拆成 4 条独立链路，每步带「选项 → 结果」对照表。
 * options: [[按钮或选项, 点下去的结果], ...]
 * 除 01 章外，各章可单独重拍：node capture.mjs 03-录入-拍照上传
 */
const LOGIN_TIPS = '内网 http://<NAS内网IP>:8801/login；外网用 cloudflared 隧道地址（会变，取 knowdetect-app/tunnel.log 最后一条）';

const MATH_BOOK = 'cmwolesa8001gnekn9rif6agy';
const ITEM = 'cmw8t82lo004lyvrqj8oop5u1';
const HOMEWORK = 'cmwowbhk7000bju8uot1xct3g';
const SHEET = 'cmwjatuf7000i13vug470bc7v';
const BANKQ = 'cmwdhrsxd007w14ayzr3q7s5k';
const IMG = process.env.IMG;

const openCrop = async (page) => {
    await page.goto('http://127.0.0.1:8802/import', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    await page.locator('input[type=file][accept="image/*"]').first().setInputFiles(IMG);
    await page.waitForTimeout(2500);
};
const inDialog = (page, text) => page.locator(`[role=dialog] button:has-text("${text}")`).first();

export const FLOWS = [
    {
        id: '01-登录与工作台',
        title: '登录与工作台总览',
        goal: '能用账号进系统，并认清左侧三组导航。',
        intro: '所有流程的起点。',
        steps: [
            {
                t: '打开登录页', url: '/login', fresh: true,
                highlight: ['input[name="email"]', 'input[name="password"]', 'button[type="submit"]'],
                do: '打开登录地址，填邮箱和密码，点「登录」。',
                expect: '标题「AI全科侦探」，两个输入框可用，登录按钮是实心主色。',
                pitfall: `地址不对会一直转圈：${LOGIN_TIPS}`,
            },
            {
                t: '工作台：三个基准数字', url: '/import',
                highlight: [{ text: '道错题' }, { text: '今日待复习' }],
                do: '看页面最上方三张数字卡片。',
                expect: '错题本 4 个 / 道错题 122 / 今日待复习 122。',
                pitfall: '错题本数量异常变多，是空壳错题本（0 题）造成的。',
            },
            {
                t: '左侧三组导航', url: '/import',
                highlight: [{ text: '学习与复习' }, { text: '题库与错题' }],
                do: '看左侧菜单。',
                expect: '录入（录入错题/批改作业/识别任务）→ 题库与错题（错题本/题库/试卷）→ 学习与复习（复习/知识网/讲义/统计）。',
                pitfall: '手机上收进左上角「菜单」。',
            },
            {
                t: '设置面板', url: '/import',
                before: async (page) => {
                    await page.locator('button:has-text("设置")').first().click();
                    await page.waitForTimeout(1200);
                },
                highlight: [{ text: '设置' }],
                do: '点右上角齿轮。',
                expect: '弹出设置面板：主题、AI 模型与用量。',
                pitfall: 'AI 欠费会返回 429（不是限流）。',
                options: [
                    ['主题（自动/浅色/深色）', '立刻切换界面配色，只影响本机显示，不写库'],
                    ['AI 模型与用量', '看当前模型和今天消耗；换模型后新录的题才用新模型'],
                    ['关闭', '面板收起，改动已保存'],
                ],
            },
        ],
    },
    {
        id: '02-录入-四个入口',
        title: '录入错题 · 四个入口怎么选',
        goal: '先看清「录入错题」页有四种方式，各自通向不同的链路。',
        intro: '这一页是录入的总入口。四个页签不是同一条路的不同样子，而是四条完全不同的链路——选错了会进错池子（错题本 vs 题库）。',
        steps: [
            {
                t: '四个页签（拍照 / 手动 / 题库文件 / 直接录入）',
                url: '/import',
                highlight: [{ text: '拍照上传' }, { text: '手动输入' }, { text: '导入题库文件' }, { text: '直接录入' }],
                do: '看页面上方四个页签，先选一个。',
                expect: '默认停在「拍照上传」。四个页签下面那块区域会整块换掉。',
                pitfall: '「导入题库文件」进的是**题库**（BankQuestion），不是孩子错题本；想录孩子做错的题不要选它。',
                options: [
                    ['拍照上传', '进入图片链路：选图 → 裁剪对话框 → 服务器识别 → 校对 → 保存到错题本（第 3 章）'],
                    ['手动输入', '进入文本链路：粘贴题目文字 → AI 解题 → 校对与保存（第 4 章）'],
                    ['导入题库文件', '进入批量链路：上传 docx/xlsx/csv/json/pdf → 按批次导入**题库**（第 6 章）'],
                    ['直接录入', '进入纯手工表单：自己填题干/答案/解析，不调 AI 直接保存（第 5 章）'],
                ],
            },
            {
                t: '右侧「识别范围」与「识别小贴士」',
                url: '/import',
                highlight: ['select#target-notebook', '#grade-semester'],
                do: '先在这里选学科（必填），需要时填年级学期。',
                expect: '「学段学科（课程）」是必选；不选就按内容自动判断。「年级 / 学期」可空，但填了才能匹配知识点和单元。',
                pitfall: '小学只有四科：语文/数学/英语/科学。物理化学生物都归「科学」，不是判错。',
                options: [
                    ['学段学科 = 具体某科', '识别结果直接归入该科错题本，AI 不再自己判断学科'],
                    ['学段学科 = 不指定', '由 AI 按题干内容判断学科，判错就会进错本'],
                    ['年级/学期 填了', '能匹配知识点与单元，方便后续按知识点复习'],
                    ['年级/学期 留空', '知识点标签可能为空，复习与统计会缺一块'],
                ],
            },
        ],
    },
    {
        id: '03-录入-拍照上传',
        title: '录入错题 · 拍照上传（9 步走完，含 3 种裁剪模式）',
        goal: '把一张作业照片走完全程：选图 → 裁剪 → 识别 → 校对 → 入错题本。',
        intro: '这是最复杂的一条链路，也是你最常走的。关键分岔在「裁剪图片」对话框：三种模式决定 AI 怎么看待这张图。',
        steps: [
            {
                t: '上传区的五个入口',
                url: '/import',
                highlight: [{ text: '拍照' }, { text: '相册' }, { text: '从文件选择' }, { text: '从剪贴板粘贴' }, { text: '屏幕截图' }],
                do: '看虚线框里的五个小按钮，或直接把图拖进虚线框。',
                expect: '五个按钮 + 一条「支持 Ctrl/⌘+V 直接粘贴」提示。JPG/PNG/WebP/HEIC/HEIF 都能用。',
                pitfall: '一次拖多张会进「多题录入」批量面板，和单张走的是两条不同后续。',
                options: [
                    ['拍照', '手机上直接调起相机拍照；电脑上没有相机时点了没反应'],
                    ['相册', '从手机相册选（可多选），多选就进批量面板'],
                    ['从文件选择', '弹系统文件框，选电脑/手机里的图片文件'],
                    ['从剪贴板粘贴', '读剪贴板里的截图；剪贴板没有图片时会提示无内容'],
                    ['屏幕截图', '浏览器截屏授权（需浏览器支持），截完直接进裁剪'],
                    ['直接拖拽 / Ctrl+V', '和「从文件选择」「从剪贴板粘贴」等价，最省事'],
                ],
            },
            {
                t: '选完图立刻弹「裁剪图片」对话框',
                url: '/import',
                wait: 800,
                before: openCrop,
                waitAfter: 500,
                highlight: ['[role=dialog]'],
                do: '图一进来就会弹这个框，先别急着确认。',
                expect: '顶部是三种模式切换；左下有缩放/旋转；底部按钮随模式变化。',
                pitfall: '这个框不点「确认/识别/导入」就不会上传，关掉等于没传。',
                options: [
                    ['缩小 / 100% / 放大', '只看缩放，不改图，也不改变要上传的内容'],
                    ['旋转图片（顺时针 90°）', '拍歪了用这个转正；转的是原图，影响最终裁切结果'],
                    ['单题裁剪', '默认模式，一根框圈住一整道题（第 3 步）'],
                    ['自动分题', '让 AI 自己找题目边界，适合一整页有多道题（第 4 步）'],
                    ['手工框选', '自己画框，一个框一道题，最可控（第 5 步）'],
                ],
            },
            {
                t: '模式① 单题裁剪（默认）',
                url: '/import',
                before: async (page) => {
                    await openCrop(page);
                    await inDialog(page, '单题裁剪').click().catch(() => {});
                    await page.waitForTimeout(800);
                },
                highlight: ['[role=dialog]'],
                do: '拖选框圈住**一道题**（含题干和选项），需要时先旋转。',
                expect: '提示「拖动选框调整裁剪区域，滚轮或双指可缩放图片」，底部三个按钮：取消 / 下一段在另一张 / 确认。',
                pitfall: '框太小会漏掉题干下半段（识别出来就是残题）；框太大会把隔壁题也带进去。',
                options: [
                    ['确认', '按框裁切 → 上传 → 服务器识别 → 出现在「识别中」卡片，最后变「待校对」'],
                    ['下一段在另一张', '保留这段，接着让你传下一张（同一份作业分两张拍时用）'],
                    ['取消', '丢弃这次选图，什么都不会上传'],
                ],
            },
            {
                t: '模式② 自动分题（一页多题时用）',
                url: '/import',
                before: async (page) => {
                    await openCrop(page);
                    await inDialog(page, '自动分题').click().catch(() => {});
                    await page.waitForTimeout(1200);
                },
                highlight: ['[role=dialog]'],
                do: '一张图里有多道题、又不想一题一题框时选它。',
                expect: '提示「可先框出试卷区域（默认整张图）。AI 自动找出每道题及其位置，确认后才逐题解析。」按钮只有：取消 / 自动识别题目。',
                pitfall: '这一步会**多消耗一次 AI 调用**（找边界），且分题不准时会把两题并成一题或把一题切两半。',
                options: [
                    ['自动识别题目', 'AI 先找出每道题的位置 → 给你确认 → 再逐题解析，最后多题一起进校对'],
                    ['取消', '退出，不识别'],
                ],
            },
            {
                t: '模式③ 手工框选（最可控）',
                url: '/import',
                before: async (page) => {
                    await openCrop(page);
                    await inDialog(page, '手工框选').click().catch(() => {});
                    await page.waitForTimeout(1200);
                },
                highlight: ['[role=dialog]'],
                do: '在图上拖动，为每道题画一个框。',
                expect: '提示「在图片上拖动，为每道题画一个框；一个框对应一道题。已框选 0 题」，底部按钮变成：取消 / 导入 0 道题。',
                pitfall: '框选数量显示 0 时「导入」按钮是灰的；画歪了可以删框重画。',
                options: [
                    ['在图上拖动', '画出一个框，计数 +1（已框选 N 题）'],
                    ['导入 N 道题', '把 N 个框分别裁开、逐题上传识别，最后一起进校对'],
                    ['取消', '丢弃全部框，退出'],
                ],
            },
            {
                t: '点「确认」之后：上传卡片（阶段耗时）',
                url: '/import',
                before: async (page) => {
                    await openCrop(page);
                    await inDialog(page, '单题裁剪').click().catch(() => {});
                    await page.waitForTimeout(600);
                    await inDialog(page, '确认').click();
                    await page.waitForTimeout(3500);
                },
                highlight: [{ text: '识别中' }, { text: '丢弃' }],
                do: '看页面下方新出现的卡片。',
                expect: '卡片写着「已上传，服务器正在识别，可以离开此页面继续使用应用。」并列出各阶段耗时：读取 / 转换 / 裁剪 / 压缩 / 接收。',
                pitfall: '「用时 1.3s」只是**上传前处理**的耗时，不是识别耗时；识别在服务器排队，可能要几十秒。',
                options: [
                    ['丢弃', '取消这次识别，任务从列表消失，不会入库'],
                    ['查看识别任务', '跳到「识别任务」页，离开本页也不会丢'],
                    ['（什么都不做）', '识别完这张卡片会自己变成「待校对」，错题数不变'],
                ],
            },
            {
                t: '识别完成：去「识别任务」页看待校对',
                url: '/import-tasks',
                wait: 2500,
                highlight: [{ text: '待校对' }, { text: '继续校对' }],
                do: '识别完（或在别处等着）回来看这个列表。',
                expect: '任务按「待校对 / 校对后保存 / 新」分组；待校对那条能点「继续校对」，摘要里能看到识别出的题干。',
                pitfall: '停在「识别中」超过 2 分钟，通常是 AI 渠道超时/欠费；失败的任务会留在列表里并显示原因，不会自动消失。',
                options: [
                    ['继续校对', '进入校对页，逐题改题干/答案后保存（下一步）'],
                    ['丢弃', '删掉这次识别结果，不入库'],
                    ['多题录入', '同一次上传里识别出多道题时，这里进批量校对'],
                ],
            },
            {
                t: '校对页：逐项确认再入库',
                url: '/import-tasks/78369a720f534aa6938c54f1b27a1ccd',
                wait: 3500,
                highlight: [{ text: '校对与保存' }, { text: '保存到错题本' }],
                do: '左边对原图，右边改字段。',
                expect: '字段依次是：选择错题本 / 题型 / 年级学期 / 所属卷等级 / 难度 / 题目内容 / 知识点 / 参考答案 / 解析思路 / 错因分析 / 作答状态 / 错误解答原文。',
                pitfall: '这一步是**人工确认的唯一关口**：不点保存就永远不入库。判对判错也在这里改。',
                options: [
                    ['保存到错题本', '写入错题本，顶部错题数 +1，回到录入页'],
                    ['取消', '放弃这次识别结果（等同丢弃）'],
                    ['🔄 重新解题', '按你改过的题目内容让 AI 重新生成答案和解析（再花一次 AI）'],
                    ['改题型/年级/卷等级/难度', '只影响这条记录的标签，不影响识别质量'],
                    ['知识点（回车添加）', '打知识点标签，后续复习与统计按它分组'],
                    ['作答状态（未判断/做错了/不会做…）', '决定它是不是「错题」，也影响错因统计'],
                ],
            },
            {
                t: '保存后：直接跳到这道题的详情页',
                before: async (page) => {
                    await page.locator('button:has-text("保存到错题本")').first().click().catch(() => {});
                    await page.waitForTimeout(5000);
                },
                highlight: [{ text: '错题详情' }, { text: '题目 ID' }],
                do: '保存完不用找，页面自己跳走。',
                expect: '跳到「错题详情」：显示这道题的题目 ID、学科、题型、难度，下面有「举一反三 / 复习中 / 删除」，以及这道题在错题本里的位置（如 1 / 17）。',
                pitfall: '它**不会**回到录入页，也不会在顶部显示错题数——要看总数得去「错题本」。保存失败时会停在校对页并弹红字，不会跳走。',
            },
        ],
    },
    {
        id: '04-录入-手动输入',
        title: '录入错题 · 手动输入文字（AI 解题）',
        goal: '没有照片、只有题面文字时走这条：贴文字 → AI 解答 → 校对保存。',
        intro: '和拍照的区别：这里喂给 AI 的是文字，不是图。适合老师发的电子题、你自己打字的题。',
        steps: [
            {
                t: '文本输入面板',
                url: '/import',
                before: async (page) => {
                    await page.locator('[role=tab]:has-text("手动输入")').first().click();
                    await page.waitForTimeout(1200);
                },
                highlight: ['textarea'],
                do: '把题目文字粘进「题目内容」框。',
                expect: '一个多行输入框，支持 Markdown 和 LaTeX（$x^2$）；下面有三个按钮：从文件导入 / AI 解题 / 「含多道未编号的题？用 AI 分题」。',
                pitfall: '支持 Ctrl+Enter 直接提交；多道题混在一起又没编号时，别直接点「AI 解题」，先用「AI 分题」。',
                options: [
                    ['AI 解题', '把这段文字交给 AI：判题型、给答案、写解析、打知识点 → 进「校对与保存」'],
                    ['含多道未编号的题？用 AI 分题', '先花一次 AI 找题目边界，让你确认后再逐题解析'],
                    ['从文件导入', '只接受 txt / md 文本文件（选图片会提示「不支持的文件类型」）'],
                    ['Ctrl+Enter', '等同点「AI 解题」'],
                ],
            },
            {
                t: 'AI 解题进行中',
                url: '/import',
                before: async (page) => {
                    await page.locator('textarea').first().fill('小明买了 3 支笔，每支 5 元，付了 20 元，应找回多少元？');
                    await page.locator('button:has-text("AI 解题")').first().click();
                    await page.waitForTimeout(3000);
                },
                highlight: [{ text: '阶段估算' }],
                do: '等，不要重复点。',
                expect: '按钮变「AI 正在解题...」，上方出现「等待 AI 返回分析结果...」，显示阶段估算百分比和已用时计时器。',
                pitfall: '百分比是**按阶段估算**的，会长时间停在 50%——这不是卡死；实测一次 20~40 秒。',
            },
            {
                t: '校对与保存（和拍照链路同一套界面）',
                before: async (page) => {
                    await page.waitForFunction(() => /校对与保存/.test(document.body.innerText), null, { timeout: 150000 }).catch(() => {});
                    await page.waitForTimeout(2000);
                },
                highlight: [{ text: '校对与保存' }, { text: '保存到错题本' }],
                do: '检查 AI 给的答案/解析，改字段，然后保存。',
                expect: '右侧是「题目内容 / 参考答案 / 解析思路」的源码+预览；下面有「题目预览 / 答案预览 / 解析预览」。',
                pitfall: 'AI 答案不一定对；填空题多个空要用逗号分隔，否则被判成一空。',
                options: [
                    ['保存到错题本', '入库，错题数 +1'],
                    ['取消', '丢弃这次结果'],
                    ['🔄 重新解题', '按你改过的题面重新让 AI 算一遍'],
                    ['源代码 / 预览', '切换编辑模式与渲染效果，公式用 LaTeX 写'],
                ],
            },
        ],
    },
    {
        id: '05-录入-直接录入',
        title: '录入错题 · 直接录入（不调 AI，纯手工）',
        goal: '题目和答案你都知道时，最快的一条路：填完直接保存。',
        intro: '这条链路完全不调 AI，所以没有等待、不花额度，也不会自己编答案。',
        steps: [
            {
                t: '手工表单的全部字段',
                url: '/import',
                before: async (page) => {
                    await page.locator('[role=tab]:has-text("直接录入")').first().click();
                    await page.waitForTimeout(1200);
                },
                highlight: [{ text: '直接录入错题内容' }],
                do: '按字段填。带 * 的必填。',
                expect: '选择错题本* / 年级学期 / 所属卷等级 / 题目内容* / 参考答案 / 解析思路 / 错误解答原文 / 错因分析 / 作答状态 / 知识点。',
                pitfall: '「选择错题本」是必填——它决定这道题进哪个本，选错就要去错题本里改归属。',
                options: [
                    ['直接保存（或 Ctrl+Enter）', '直接写库，不进校对页、不调 AI，错题数 +1'],
                    ['重置', '清空整个表单'],
                    ['预览（每个字段旁）', '看这段 Markdown/LaTeX 渲染成什么样'],
                    ['作答状态（未判断/做错了/不会做…）', '决定它算不算错题、以及错因归类'],
                    ['知识点（回车添加）', '可手打，也可从标准标签库选'],
                ],
            },
            {
                t: '保存结果',
                before: async (page) => {
                    const tas = page.locator('textarea');
                    await tas.nth(0).fill('小红有 12 颗糖，分给 3 个同学，每人分几颗？').catch(() => {});
                    await tas.nth(1).fill('12 ÷ 3 = 4（颗），每人分 4 颗。').catch(() => {});
                    await page.waitForTimeout(400);
                    await page.locator('button:has-text("直接保存")').first().click().catch(() => {});
                    await page.waitForTimeout(3000);
                },
                highlight: [{ text: '道错题' }],
                do: '保存后看顶部数字。',
                expect: '错题数 +1，表单被清空，可以接着录下一道。',
                pitfall: '必填没填时会红字提示，不会静默失败。',
            },
        ],
    },
    {
        id: '06-录入-导入题库文件',
        title: '录入错题 · 导入题库文件（批量，进的是题库不是错题本）',
        goal: '搞清楚这个入口到底往哪导，别拿它录孩子错题。',
        intro: '这条链路走的是**题库批量导入**，题目进的是 BankQuestion（题库），不是孩子的错题本。要看题、组卷用它；要记孩子错题不要用它。',
        steps: [
            {
                t: '面板：支持格式与模板',
                url: '/import',
                before: async (page) => {
                    await page.locator('[role=tab]:has-text("导入题库文件")').first().click();
                    await page.waitForTimeout(1200);
                },
                highlight: [{ text: '导入题库文件' }, { text: '下载 CSV 模板' }],
                do: '看这个页签里的说明。',
                expect: '支持 .docx / .xlsx / .csv / .json / .pdf；下面两个模板下载：Excel 模板、CSV 模板。',
                pitfall: 'PDF 走的是「按页拆解+抽题」，docx/xlsx/csv 走的是「按行读字段」，两者后续流程不同。',
                options: [
                    ['下载 Excel 模板', '下载 .xlsx 模板，按列填题目'],
                    ['下载 CSV 模板', '下载 .csv 模板（字段见下一步）'],
                    ['从文件导入', '选文件 → 解析 → 进题库批量导入的预览与确认流程（第 11 章「题库」）'],
                ],
            },
            {
                t: 'CSV 模板有哪几列（实测表头）',
                url: '/import',
                before: async (page) => {
                    await page.locator('[role=tab]:has-text("导入题库文件")').first().click();
                    await page.waitForTimeout(800);
                },
                highlight: [{ text: '支持 .docx' }],
                do: '照着模板列名填，不要自己改名。',
                expect: '实测表头 15 列：题干、选项A、选项B、选项C、选项D、答案、解析、知识点、难度、题型、学科、年级学期、来源、大题、题号。',
                pitfall: '列名一改就认不出来；选项不是每列都必填，选择题才需要 A-D。',
            },
        ],
    },
    {
        id: '07-错题本',
        title: '错题本：查看、筛选、单题详情、练习、打印',
        goal: '能从错题本里找到一道题，看清题干/答案/配图/知识点，并打印。',
        intro: '错题本按学科分本；题库是总库，错题本是孩子做错过的题。',
        steps: [
            {
                t: '错题本列表', url: '/notebooks',
                highlight: [{ text: '我的错题本' }, { text: '新建错题本' }],
                do: '点左侧「错题本」。',
                expect: '四张卡片：英语 13 / 数学 74 / 科学 16 / 语文 19 题。',
                pitfall: '出现 0 题的同名本是空壳，可删。',
                options: [
                    ['点某张卡片', '进入该科错题列表'],
                    ['新建错题本', '建一个新本（一般不需要，导入会自动建）'],
                ],
            },
            {
                t: '题目列表与筛选', url: `/notebooks/${MATH_BOOK}`,
                highlight: [{ text: '道错题' }, { text: '筛选' }],
                do: '点「数学」。',
                expect: '标题下写「小学 · 数学 · 共 74 道错题」，下面是搜索框 + 筛选 + 卡片列表。',
                pitfall: '筛选条件叠加太多会筛空，先清知识点再筛题型。',
                options: [
                    ['搜索框', '按题干或知识点关键字过滤'],
                    ['筛选（年级/章节/知识点）', '按归属条件过滤'],
                    ['A卷/B卷/其他、题型标签', '按卷别与题型过滤，可叠加'],
                    ['导出打印', '把当前筛选结果做成打印稿'],
                    ['扫描重复 / 比较相似度', '找重复题、找相似题（用于清理）'],
                    ['多选', '进入批量选择，可批量删除/批量打印'],
                ],
            },
            {
                t: '单题详情', url: `/error-items/${ITEM}`, wait: 2500,
                highlight: [{ text: '题目' }],
                do: '点列表里任一题。',
                expect: '题目卡片（题干+配图）、答案、解析、知识点标签、掌握状态；右上可编辑。',
                pitfall: '删配图是立刻落库的，删了要重新生成。',
            },
            {
                t: '练习（举一反三）', url: `/practice?id=${ITEM}`, wait: 2500,
                highlight: [{ text: '智能练习' }],
                do: '在题详情或错题本里点「练习」。',
                expect: '生成同类变式题，写完答案可判分，结果写入复习排期。',
                pitfall: '没录成绩就不会重排复习日期。',
            },
            {
                t: '打印预览', url: '/print-preview',
                highlight: [{ text: '打印' }],
                do: '选好题后点「打印预览」。',
                expect: 'A4 排版，选项分栏、长选项单独缩进、配图不出界。',
                pitfall: '打印页没有左侧导航是正常的。',
            },
        ],
    },
    {
        id: '08-批改作业',
        title: '批改作业：拍作业 → 判对错 → 只看错题 → 出订正单',
        goal: '把一整页作业拍进来，系统判对错，只把错的留成错题。',
        intro: '和「录入错题」的区别：录错题是你已经知道错了；批改作业是让系统判哪些错了。',
        steps: [
            {
                t: '作业列表与状态', url: '/homework',
                highlight: [{ text: '上传作业' }, { text: '待确认' }],
                do: '点左侧「批改作业」。',
                expect: '每次上传一条记录：科目、页数、题数、对/错/待确认数量。',
                pitfall: '状态一直「待确认」是正常的——判对的题不入库也不自动确认。',
                options: [
                    ['上传作业', '拍/选作业照片，进入批改流程'],
                    ['点某条记录', '进入批改结果页（逐题看判定）'],
                ],
            },
            {
                t: '作业详情：逐题看判定', url: `/homework/${HOMEWORK}`, wait: 2500,
                highlight: [{ text: '存疑' }],
                do: '点某条作业。',
                expect: '顶部「共 7 题」，可按 全部/错/存疑/对 切换；每题显示识别文本与判定，右栏「纠错」可改。',
                pitfall: '「存疑」= AI 拿不准，需要你点「对/错」分流；不点就一直留着。',
                options: [
                    ['全部 / 错 / 存疑 / 对', '切筛选，只看某一类'],
                    ['纠错', '改题干与正确答案'],
                    ['判定为对 / 判定为错', '手动分流存疑题，分流后错题才入库'],
                    ['确认并入库（N）', '把判定为错的题写进错题本'],
                    ['取消批订', '整批放弃'],
                ],
            },
            {
                t: '学情分析', url: `/homework/${HOMEWORK}/analysis`, wait: 2000,
                highlight: [{ text: '分析表' }],
                do: '在作业里点「学情分析」。',
                expect: '按 错/存疑/对 分档，按知识点汇总；右上可「打印订正单」。',
                pitfall: '知识点空说明没匹配到单元，先补年级学期再重算。',
            },
            {
                t: '订正单打印', url: `/homework/${HOMEWORK}/print`, wait: 2000,
                highlight: [{ text: '订正' }],
                do: '点「打印订正单」。',
                expect: '只输出错题，留出作答空间。',
                pitfall: '出现「对」的题说明改过判定但没重算计数。',
            },
        ],
    },
    {
        id: '09-复习',
        title: '知识点复习：每日推送、复习单、打印与回收',
        goal: '按知识点复习，打印复习单给孩子做，做完拍回来判分。',
        intro: '复习按知识点组织：看讲解 + 回看典型错题，连续两次「懂了」且不再错才算掌握。',
        steps: [
            {
                t: '复习首页', url: '/review',
                highlight: [{ text: '打印今天的复习单' }, { text: '上传做完的复习单' }],
                do: '点左侧「复习」。',
                expect: '顶部是今天要复习的知识点与题目；下面是我上传的复习单历史。',
                pitfall: '同一知识点排过一次进 5 天冷却，不会天天推。',
                options: [
                    ['打印今天的复习单', '生成 A4 复习单，含知识点标注与作答区'],
                    ['上传做完的复习单', '拍照上传，自动识别作答并判分'],
                    ['点历史某一条', '看那份单的题、知识点、作答结果'],
                ],
            },
            {
                t: '复习单详情', url: `/review/sheets/${SHEET}`, wait: 2500,
                highlight: [{ text: '答对' }],
                do: '点历史里的某份复习单。',
                expect: '列出这张单的题与作答结果，可看原图与明细。',
                pitfall: '「N 题没认出作答」= 手写没识别出来，要人工补判。',
            },
            {
                t: '打印复习单', url: '/review/print', wait: 2000,
                highlight: [{ text: '复习' }],
                do: '点「打印今天的复习单」。',
                expect: 'A4 版面，每题带知识点与作答区。',
                pitfall: '打印空白先看今天有没有待复习内容。',
            },
            {
                t: '上传做完的复习单', url: '/review',
                highlight: [{ text: '上传做完的复习单' }],
                do: '拍做完的复习单上传。',
                expect: '识别作答 → 判对错 → 结果写回知识点，影响掌握状态与下次排期。',
                pitfall: '原图保留 90 天，过期无法复核。',
            },
        ],
    },
    {
        id: '10-试卷',
        title: '试卷：从错题或题库出卷、打印',
        goal: '生成一份可打印试卷，分清「原题直出」和「举一反三」。',
        intro: '两个来源（错题本 / 题库）× 两种模式（原题直出 / 举一反三）。',
        steps: [
            {
                t: '出卷页与来源', url: '/exams',
                highlight: [{ text: '从错题出卷' }, { text: '从题库出卷' }],
                do: '点左侧「试卷」。',
                expect: '表单：来源、错题本多选、知识点、卷等级、题型、模式、题量。',
                pitfall: '「未设置」题型 = 题型为空的题，选它会把缺题型的题抽进来。',
                options: [
                    ['从错题出卷', '只从孩子错过的题里抽'],
                    ['从题库出卷', '从全部 5614 道题里抽（含没做过的）'],
                    ['题型/卷等级/知识点', '收窄抽题范围，勾太多会抽不出题'],
                ],
            },
            {
                t: '模式：原题直出 vs 举一反三', url: '/exams',
                highlight: [{ text: '举一反三' }],
                do: '看「模式」。',
                expect: '原题直出＝原样出；举一反三＝优先取题库里同知识点的其他题。',
                pitfall: '题库同知识点题不够时会自动退回原题，题量少于你要的。',
            },
            {
                t: '生成试卷', url: '/exams',
                highlight: [{ text: '生成试卷' }],
                do: '点「生成试卷」。',
                expect: '生成后跳到试卷详情，列出每题与来源，可改题、调顺序。',
                pitfall: '生成空卷多半是条件太窄，先放宽一个。',
            },
            {
                t: '打印试卷', url: '/exams',
                highlight: [{ text: '打印' }],
                do: '在试卷详情点「打印」。',
                expect: 'A4 排版，选项不截断，配图不越界。',
                pitfall: '只有 approved 的题能进卷。',
            },
        ],
    },
    {
        id: '11-题库',
        title: '题库：批量导入、待确认、手工录入、单题详情',
        goal: '把教辅 PDF 或单题灌进题库，分清「待确认」和「已确认」。',
        intro: '题库是全库（5614 题：数学 2165 / 语文 1750 / 英语 1364 / 科学 335），与错题本是两个池子。',
        steps: [
            {
                t: '题库总览与分科计数', url: '/bank', wait: 2000,
                highlight: [{ text: '全部题目' }, { text: '批量导入 PDF' }],
                do: '点左侧「题库」。',
                expect: '四个页签：批量导入 PDF / 待确认 / 录入题库 / 全部题目；下面分学科计数。',
                pitfall: '「全部题目」不按状态过滤，所以比可组卷的多。',
                options: [
                    ['批量导入 PDF', '上传教辅 PDF → 按页拆题 → 进待确认'],
                    ['待确认', '逐题确认后才进 approved（可组卷）'],
                    ['录入题库', '单题手工录入'],
                    ['全部题目', '浏览/搜索全库，含 pending'],
                ],
            },
            {
                t: '批量导入 PDF', url: '/bank/import', wait: 2000,
                highlight: [{ text: 'PDF' }],
                do: '点「批量导入 PDF」。',
                expect: '上传 PDF → 按页拆解、抽题、抽答案，进度可见。',
                pitfall: '答案页会被识别成占位题，导入后要集中清理。',
            },
            {
                t: '待确认', url: '/bank/review', wait: 2000,
                highlight: [{ text: '待确认' }],
                do: '点「待确认」。',
                expect: '逐题显示题干/答案/配图；确认后进 approved。',
                pitfall: '不确认就不进组卷池。当前 2469 条 pending。',
            },
            {
                t: '手工录入', url: '/bank/new', wait: 2000,
                highlight: [{ text: '题库' }],
                do: '点「录入题库」。',
                expect: '可写题干、选项、答案、解析、知识点，也可贴图。',
                pitfall: '选项按 A. B. C. D. 写，系统靠这个解析成选项列。',
            },
            {
                t: '单题详情', url: `/bank/questions/${BANKQ}`, wait: 2500,
                highlight: [{ text: '题干' }],
                do: '在「全部题目」里点任一题。',
                expect: '题干、答案（AI 自解）、解析、知识点、原题切图（可看整页）。',
                pitfall: '题庄同步的题没有原卷版面，只能看内嵌图；不等于不可用。',
                options: [
                    ['放大看 / 看整页', '对照原书核对切图准不准'],
                    ['框选此项（A-D）', '给选项手工框图，框到哪就是哪'],
                    ['删除这题', '从题库删除（不可恢复）'],
                ],
            },
        ],
    },
    {
        id: '12-讲义',
        title: '讲义：把题库或错题按章节排成打印稿',
        goal: '生成按章节组织的讲义，打印给孩子。',
        intro: '试卷是「考」，讲义是「讲」。',
        steps: [
            {
                t: '讲义列表与两个入口', url: '/handouts',
                highlight: [{ text: '新建讲义' }, { text: '从错题生成' }],
                do: '点左侧「讲义」。',
                expect: '两个按钮 + 已有讲义列表（每份显示章数、块数、日期）。',
                pitfall: '空态不代表功能坏。',
                options: [
                    ['新建讲义', '从零搭结构（章节 + 题目块）'],
                    ['从错题生成（最近 15 题）', '一键把最近 15 道错题排成讲义'],
                    ['导入 JSON', '导入已有的讲义结构'],
                ],
            },
            {
                t: '从错题一键生成', url: '/handouts',
                before: async (page) => {
                    await page.locator('button:has-text("从错题生成")').first().click().catch(() => {});
                    await page.waitForTimeout(4000);
                },
                highlight: [{ text: '错题复习' }],
                do: '点「从错题生成」。',
                expect: '列表里多出一条「错题复习」（1 章 · 15 块），点进去可编辑与打印。',
                pitfall: '错题不足 15 题按实际数量生成。',
            },
            {
                t: '讲义打印', url: '/handouts',
                highlight: [{ text: '讲义' }],
                do: '讲义详情里点「打印」。',
                expect: 'A4 排版，章节标题居中，题目带作答留白。',
                pitfall: '原题缺图则讲义也缺图。',
            },
        ],
    },
    {
        id: '13-知识网',
        title: '知识网：看知识结构与薄弱点',
        goal: '看清知识点怎么连起来，以及哪些点错题最多。',
        intro: '151 个知识点、30 条先修关系。',
        steps: [
            {
                t: '知识网总览', url: '/kp', wait: 2500,
                highlight: [{ text: '知识点' }, { text: '先修关系' }],
                do: '点左侧「知识网」。',
                expect: '顶部四个数字：知识点 151 / 先修关系 30 / 已挂错题标签 124 / 已归因错题 149。',
                pitfall: '节点太多用「只看重点」过滤。',
                options: [
                    ['放大 / 缩小 / 重置视图', '调整画布，不改数据'],
                    ['只看重点', '只显示错题多的节点'],
                    ['全部 / ≥3 道错题 / 1–2 道 / 无错题', '按错题数过滤节点'],
                    ['点某个节点', '看该知识点详情与它的全部错题'],
                ],
            },
            {
                t: '切换学科', url: '/kp', wait: 2000,
                highlight: [{ text: '数学' }],
                do: '点学科按钮。',
                expect: '数学 43 / 语文 52 / 英语 25 / 科学 31，切换后图重绘。',
                pitfall: '某学科 0 节点＝该学科还没建知识树。',
            },
            {
                t: '学情诊断', url: '/kp', wait: 1500,
                highlight: [{ text: '学情诊断' }],
                do: '点「学情诊断」。',
                expect: '按错题密度排出薄弱知识点，可跳到该点错题列表。',
                pitfall: '按错题数算，不按分数；错题少不等于掌握好。',
            },
        ],
    },
    {
        id: '14-统计',
        title: '统计与标签：错题趋势、知识点覆盖',
        goal: '看错题分布随时间变化，以及标签使用情况。',
        intro: '统计回答「哪科、哪块、哪段时间错得多」。',
        steps: [
            {
                t: '统计总览', url: '/stats', wait: 2500,
                highlight: [{ text: '统计' }],
                do: '点左侧「统计」。',
                expect: '按学科/时间的错题趋势与知识点分布，可切筛选。',
                pitfall: '空壳错题本不参与统计。',
            },
            {
                t: '筛选条件', url: '/stats',
                highlight: [{ text: '全部' }],
                do: '切学科/时间段。',
                expect: '图表与数字同步变化。',
                pitfall: '筛空先看时间范围。',
            },
            {
                t: '知识点标签管理', url: '/tags', wait: 2000,
                highlight: [{ text: '标签' }],
                do: '切到「标签」。',
                expect: '列出标签、使用次数、所属学科，可改名或合并。',
                pitfall: '改名/合并会影响已挂的题目。',
            },
        ],
    },
    {
        id: '15-管理后台',
        title: '管理后台：用户、用量与系统状态',
        goal: '知道在哪看用户、AI 用量、系统配置。',
        intro: '只有 admin 能进。',
        steps: [
            {
                t: '后台首页', url: '/admin', wait: 2500,
                highlight: [{ text: '工作台' }],
                do: '点左上角 logo。',
                expect: '学科错题分布、题库题量 5614、导入批次、考点条目、标签关联。',
                pitfall: '别在这里做批量删除。',
            },
            {
                t: '用户列表与用量', url: '/admin',
                highlight: [{ text: '用户列表' }],
                do: '往下看「用户列表」。',
                expect: '每个账号的邮箱、错题本数、错题数、练习数、角色、注册时间。',
                pitfall: '改角色立刻影响该账号权限。',
            },
            {
                t: '单用户详情', url: '/admin',
                highlight: [{ text: 'Admin' }],
                do: '点某行的眼睛图标。',
                expect: '该账号的错题本、题量、AI 调用记录。',
                pitfall: '这里的删除是永久删除且不级联，删前先备份库。',
            },
        ],
    },
];
