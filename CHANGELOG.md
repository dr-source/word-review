# 📖 单词复习系统 — 变更日志

> 基于 Vue 3 + Element Plus + Supabase 的艾宾浩斯记忆曲线单词复习工具

---

## 功能总览

| 功能 | 说明 |
|------|------|
| ✅ 四种学习模式 | 翻卡背诵（正面只放英文音标，点一下＝发音＋翻面，背面看中文释义）、选择题（先选中再确认）、拼写（屏幕字母键盘 + 软件自动判分）、**完形填空**，抽查内容与顺序完全一致 |
| ✅ 艾宾浩斯复习 | 答对升一级，间隔 1→2→4→7→15→30→60 天滚动（模糊 30 分钟、不认识 5 分钟） |
| ✅ 三档评价 | 不认识 / 模糊 / 认识，精细控制记忆曲线 |
| ✅ 学生档案 | 每个学生一份独立记录（进度 / 错题 / 记录 / 任务），切换即换档案 |
| ✅ 错题本 | 答错的词自动进本，记错误次数、最近错误时间、**还需答对几次**；**跨天答对 2 次**才除名（同一天答对多次只算 1 次），在本期间一直出现在每日任务与测试卷里 |
| ✅ 每日任务 | 默认 **40 词**，**5～200 可调**，**八成新词 + 两成近期回顾**，均匀穿插，四模式共用同一批词；同批任务不放释义相同的词；**记错过的词一定会回头**——错词先占名额（按错误次数从多到少，最多占四成），单词表里带「错词复现」标签 |
| ✅ 中考词表 | 新装自动种入三本内置词本：「中考必背2000英语词汇」**2008 词**（2025 秋新课标中考词表，零依赖 docx 解析）、「中考英语核心高频688词汇表」、「**2025秋八上英语单词表**」538 词（零依赖 PDF 解析，带 Unit 1～8 单元号），随时切换 |
| ✅ 乱序抽查 | 当天固定乱序，四模式顺序一致，便于互相抽查（开关核心 54×26、整行 ≥44px，好按） |
| ✅ 今日单词表 | 每天这批词单独一页做成表格：英文 / 音标 / 音节 / 词性·释义 / 例句 / 发音（`syllable.js` 按音标切出的音节列），翻卡背面也直接显示中文释义；**带单元号的词本（八上）按 Unit 1～8 分表**，每组标出词数 |
| ✅ 按单元 / 按页背记 | 在单词表里点了哪个单元、翻到哪一页，「背记本单元 / 背记本页」就只背这个范围（四种模式都跟着走）；**单词表里的单元视图也按每日任务量分页**（每天 30 词、66 词 → 3 页 30/30/6，标签下方一排「◀ 上一页 / 第 1 / 3 页 · 30 词 / 下一页 ▶」，**表尾还有一条同样的翻页条**，一页看完想多刷直接点下一页，不用等第二天），标签与表头仍只写纯词数（`Unit 5` 66 词，不写「1/3、2/3」也不写 `20/66`）；进背记页后单元内同样按每日任务量分页，范围条写「第 1 / 3 页 · 30 词」，末页提示去做本单元测试卷。没有单元的中考 2000 / 688 词本可以按每日任务量翻页往后背，不用只背今天那批；页号与范围写进地址栏（`?unit=5&page=2` / `?page=2`），刷新或分享链接都落在原处 |
| ✅ 单元测试卷 | 一个单元刷完可以直接考一张：整单元单词**全部出题、不抽样**（Unit 5 → 66 题、满分 66 分，一题 1 分），打乱顺序看英文选中文；评级 100 Excellent / ≥95 Good / ≥90 Normal / <90 Come on；成绩带日期落盘，单词表表头显示「上次 60/66」、开始页与结果页回显历史最好成绩，可以「再考一次」 |
| ✅ 100 词测试卷 | 随机 100 词打乱顺序，一题 1 分，100=Excellent、≥95 Good、≥90 Normal、<90 Come on，交卷列错词；**开卷前优先收错题本里的词**，开始页写明这次收进几个错词 |
| ✅ 语境例句 | 688 词每词一句例句，中考词表能借到例句的词也补上，翻卡 / 选择 / 完形 / 单词表都能看到用法 |
| ✅ 音效与烟花 | Web Audio 现场合成的对/错/连对/完成音效，任务完成与交卷飘烟花，「拼读音效」开关可一键静音；**100 词测试卷交卷前选对选错都只响同一个中性短音**，学生没法靠声音听出对错再改答案 |
| ✅ 连对激励 | 连对 3/4/5/6/7/8/9+ 给 Good/Great/Brilliant/Wonderful/Fantastic/Excellent/Perfect，音效升调 + 小闪光；称号是**顶部浮层**（`pointer-events: none`），不挤动也不挡住选项 |
| ✅ 完成鼓励 | 当天任务做完，各模式与首页弹出「恭喜你，完成一天任务，继续坚持！」+ 随机附加句 + 烟花 |
| ✅ 个性化分析 | 写有学生名字的背记情况分析 + 高频错词表 |
| ✅ 键盘快捷键 | 空格显示答案，1/2/3 快速评价 |
| ✅ 云端共享 | Supabase 存储词本和单词，所有人数据同步 |
| ✅ 个人进度 | 学习记录、错题本、掌握等级按学生存在本地浏览器 |
| ✅ 批量导入 | 支持 Excel / CSV / TXT，自动识别列名 |
| ✅ 数据导出 | JSON 格式备份和恢复 |
| ✅ 管理员模式 | 单词管理默认隐藏，5 次点击标题解锁 |
| ✅ 响应式布局 | 手机底部导航、平板/桌面侧栏、翻卡触屏手势（答案显示后右滑认识 / 左滑不认识 / 下滑模糊） |
| ✅ 多标签页同步 | 同一台电脑开多个标签页，进度与今日任务以 `storage` 事件同步，今日任务以后写入者为准 |
| ✅ 自动自测 | 逻辑自测 + 端到端自测（无头浏览器真点真滑）都在仓库里，push / PR 由 CI 执行 |
| ✅ 本地缓存 | localStorage 缓存，首次加载后秒开 |
| ✅ PWA 支持 | 可添加到手机主屏幕（manifest.json） |

---

## 各阶段变更

### Phase 1：基础修复

| 问题 | 修复 |
|------|------|
| `<el-list>` 组件不存在 | 替换为 `<ul>` + scoped CSS |
| `<el-card title>` 无效 | 改为 `header` prop |
| Chart.js 内存泄漏 | 存实例变量，`onUnmounted` 销毁 |
| 无初始数据 | `initDefaultData()` 预置 25 个示例单词 |
| 首页待复习数总为 0 | 合并计算新词 + 待复习词 |
| 废弃 API | `readAsBinaryString` → `readAsArrayBuffer` |

### Phase 2：架构拆分

- 351 行单文件 App.vue → 路由 + Pinia + 组件化
- 5 个页面组件（首页/词本管理/背诵/错题本/统计）
- 5 个可复用组件（侧栏/翻卡/选择题/拼写/导入弹窗）
- 3 个 composable（Chart/语音/触摸手势）
- Vue Router 懒加载，按需加载页面 chunk

### Phase 3：UI Redesign

- 全局设计系统（CSS 变量：配色/圆角/阴影/间距）
- 首页仪表盘（进度圆环 + 统计卡片 + 掌握度分布条）
- 翻卡 3D 动画 + 三档评价按钮
- 页面切换过渡动画
- 响应式断点（手机 < 640px / 平板 640-1024px / 桌面 > 1024px）
- 手机底部 5 Tab 导航

### Phase 4：功能增强

| 功能 | 详情 |
|------|------|
| 选择题模式 | 看词选义，4 选项，自动判对错 |
| 拼写模式 | 看释义打字，自动判对错 + 发音 |
| 内置词典 | 300 常用词，输入时自动查词填充 |
| 每日学习追踪 | 自动记录每日学习数，连续天数统计 |
| 数据导入导出 | JSON 完整备份和恢复 |
| 搜索筛选 | 词本内搜索、掌握度标签 |
| 键盘快捷键 | 空格翻卡，1/2/3 快捷评价 |

### Phase 5：移动端 + PWA

- PWA manifest.json（添加到主屏幕）
- 响应式布局（底部导航、全宽卡片、触摸目标 44px+）
- 触摸滑动手势（左滑不认识、右滑认识、上滑发音）

### Supabase 云端化

- 词本和单词 → 云端 Supabase 存储，所有人共享
- 个人进度（掌握等级、错题本、学习记录）→ 本地 localStorage
- 首次打开从 localStorage 缓存秒开，后台自动刷新
- 增删操作实时更新词数，不依赖全量统计

### 管理员模式

- 默认隐藏"单词管理"页面
- 快速点击标题"📖 单词复习" 5 次解锁
- 侧栏底部显示"管理员"标签，点击退出
- 路由守卫防止直接 URL 访问

### Phase 6：学生档案 + 每日任务

| 问题 | 修复 |
|------|------|
| 翻卡背记的内容和选择/拼写抽查的不一致 | 三种模式统一从当日任务 `wordStore.taskWords` 取词：翻卡=看词背释义，选择=看英文认中文，拼写=看中文写英文；顺序同源，乱序开关当天固定 |
| 抽查范围没有边界 | 新增「每日任务」：默认 33 词（5~100 可调），到期复习优先 + 新词补齐，三种模式都只抽当天任务 |
| 多个学生的记录互相累加，错题本分不清是谁的 | 新增学生档案 `src/utils/profile.js`：全部记录键加 `wr_<学生id>_` 前缀隔离；侧栏与档案页可切换学生，切换后整页重载读取对应档案；旧全局数据首次运行迁入「默认学生」 |
| 分析结果没有针对性 | `statsStore.analysisReport` 逐条生成带学生名字的分析（掌握率、今日任务完成度、剩余新词天数、高频错词、等级分布、连续天数建议）；统计页顶部标注学生与词本，并新增高频错词表 |
| 复习间隔不符合遗忘曲线 | `EBBINGHAUS = [1,2,4,7,15,30,60]` 天：答对升一级取下一档；模糊 30 分钟、不认识 5 分钟；同一天重复答对不再升级；错词会被插回当天队列滚动出现 |
| 错题本看不到错误情况 | 错题本新增「错误次数」「最近错误」两列，标题带当前学生名 |
| 学完一词后首页/背诵页的「今日任务 X/33」不跟着变 | `wordStore` 把今日已学 id 放进 `ref` 并在打分、生成任务时刷新，`taskDoneCount` 由它派生，跨页面立即同步 |
| 学完新词再进统计页，今日已学仍显示旧数字 | `statsStore.loadStats` 每次刷新版本号，各统计项 computed 读取该版本建立依赖，二次进入必然重算 |

新增文件：`src/utils/profile.js`、`src/stores/studentStore.js`、`src/pages/StudentsPage.vue`
改动文件：`wordStore / bookStore / statsStore`、`FlashcardMode / QuizMode / SpellingMode`、`StudyPage / HomePage / StatsPage / WrongBookPage`、`AppSidebar / App.vue`、`main.js / router/index.js`、`storage.js / supabase.js / word.js`

### Phase 7：并发与触屏收尾

| 问题 | 修复 |
|------|------|
| 同一学生开两个标签页时，今日任务可能互相覆盖 | `ensureDailyTask` 写完立即回读，内存里始终是存储里的那一份；新增 `src/utils/sync.js` 监听 `storage` 事件，`App.vue` 收到别的标签页写入后调 `wordStore.syncFromStorage()`（进度 + 今日任务 + 每日任务量/乱序）与 `statsStore` 重算，今日任务**以后写入者为准**；学生档案键变化则整页重载，避免读到上一名学生的数据；正在背的这一轮队列不被打断 |
| 触屏滑动只是"文档里说有"，实际没有生效 | `useTouchSwipe` 重写为 `touchstart/touchmove/touchend` 三段判定（阈值 50px，方向需占优 1.2 倍，手势超过 1s 不计），绑到 `.flashcard-wrapper`；**答案未显示时四个方向都只翻面**，答案显示后右滑=认识、左滑=不认识、下滑=模糊、上滑不评分；`touchend` 后浏览器补发的 `click` 用 `justSwiped()` 吞掉，不会切到下一张就自动翻面 |
| 自测脚本在仓库外的临时目录，长期容易丢失 | 自测搬进 `tests/`：`logic.test.mjs`（逻辑，Node + 内存 localStorage）、`browser.test.mjs`（端到端，无头浏览器 + CDP 真点真滑，自带静态服务器）、`env.mjs` / `build-logic.mjs`（环境替身与打包）；新增 `npm run test:logic / test:e2e / test`；新增 `.github/workflows/test.yml`，push 与 PR 都跑 |

自测覆盖：逻辑自测 131 条断言（含「跨标签页：以后写入者为准，不丢更新」14 条），端到端自测 90 条断言（含双标签页同步 13 条、移动端触屏滑动 15 条 + 控制台无 error）。

修复的隐藏 bug：`useTouchSwipe` 在 `touchend` 里先把「刚滑动过」时间戳写好再触发回调，而 `onSwipeUp` 走的 `handleShowAnswer` 一进来就被这个时间戳拦掉，导致**上滑永远不翻面**；现在翻面与「忽略补发的 click」两条路径分开。

自测环境要求 **Node 22+**：端到端自测用 Node 内置 `WebSocket` 直连 CDP，Node 20 没有这个全局对象（CI 首次运行就是因此失败，现已把 `test.yml` 固定到 Node 22，并在脚本开头加版本守卫，版本过低时直接给出明确提示而不是 `WebSocket is not defined`）。CI 里失败时会把自测日志尾部写进 job summary 并上传截图，便于排查。

CI 排障另外暴露两处真问题：① `vite.config.js` 在 CI 上把 `base` 设成 `/word-review/`，而自测自带静态服务器挂在根路径，线上那份构建跑自测就会白屏——服务器现在从 `dist/index.html` 自动识别 base 前缀并挂在同一路径下；② 错题本与统计页的「最近错误」用不带 locale 的 `toLocaleDateString()`，在 en 环境浏览器里显示成 `10/18/2026`，现固定按 `zh-CN` 显示。

新增文件：`src/utils/sync.js`、`tests/env.mjs`、`tests/build-logic.mjs`、`tests/logic.test.mjs`、`tests/browser.test.mjs`、`.github/workflows/test.yml`
改动文件：`App.vue`、`FlashcardMode.vue`、`useTouchSwipe.js`、`wordStore.js`、`statsStore.js`、`profile.js`、`package.json`、`.gitignore`、`README.md`、`CHANGELOG.md`

### Phase 8：背记体验与题目质量

| 反馈 | 修复 |
|------|------|
| 乱序抽查那个滑动按钮不灵敏 | 开关放大到核心 54×26（`__action` 20px）、整行最小高度 44px；打开 `inline-prompt` 常显「已开/已关」；切换时把重挂载推迟到 `nextTick`，不再出现"点一下像被弹回去" |
| 背记部分要中英文都显示 | 翻卡**正面**同时显示英文、音标、中文释义，翻面后追加语境例句；不用先翻面才能看意思 |
| 688 个单词希望能整体显现、按天背记 | 背诵页新增「今日单词一览」：当天这批词（默认 33 词）整体摊开，英文 + 音标 + 释义 + 例句 + 发音按钮，回顾词带「回顾」标签，默认收起 |
| 选择题点一下就选中、错了不能撤销 | 改成「先选中 → 点确认才判对错」：再点同一项可取消（确认按钮随之置灰），没确认前不算答错、不计入错题本 |
| 选项重复、太容易靠排除法猜 | 新增 `src/utils/distractors.js`：干扰项优先同词性、释义长度接近、与正确答案互不包含，并对近期出现过的词降权；12 次抽题四选项全不相同、互不包含 |
| 第二天背的词和前一天大量重复 | 每日任务改为 **80% 新词 + 20% 近期回顾**（默认 33 词 ≈ 26 新 + 7 回顾，回顾取自近 3 天），新词与回顾词均匀穿插；`markRight / markHard / markWrong` 都写 `lastSeenAt` 作为回顾候选依据 |
| 完成一天任务需要鼓励 | 三种模式与首页在当天任务做完时展示固定主句「恭喜你，完成一天任务，继续坚持！」，再按日期挑一条附加句（含「棒棒哒！」「好棒！」），同一天固定不变；新增 `src/utils/encouragement.js` |
| 一个单词要在具体语境里 | 688 词全部补上语境例句（`defaultWords.json` 的 `sentence`），翻卡翻面、选择题反馈、拼写反馈、今日单词一览都会显示；种子版本升到 2，老数据首次运行按单词补例句，**不覆盖用户自己写的句子** |
| 有错但错题本里没体现 | `WrongBookPage` 进页面先加载词库（原来词库为空时错词 id 匹配不到单词，表格渲染成空） |

自测覆盖：逻辑自测 **149** 条断言（新增第 5 节「每日任务：八成新词 + 两成回顾」8 条、第 15 节「干扰项、语境例句与鼓励语」13 条），端到端自测 **124** 条断言（新增「乱序抽查开关可点、今日单词整体一览」13 条、「老版本种子词升级时补例句」4 条、「完成后弹鼓励语」8 条）。

已知边界：乱序开关的放大是在 CSS 层保证热区尺寸（自测断言了真实渲染尺寸 ≥54×26、整行 ≥44），真机手指手感仍需上手确认。

新增文件：`src/utils/distractors.js`、`src/utils/encouragement.js`
改动文件：`FlashcardMode / QuizMode / SpellingMode`、`StudyPage / HomePage / WrongBookPage`、`wordStore.js`、`localStore.js`、`defaultWords.json`、`tests/logic.test.mjs`、`tests/browser.test.mjs`、`README.md`、`CHANGELOG.md`

### Phase 9：中考词表 + 五种模式 + 音效烟花

| 反馈 | 做法 |
|------|------|
| 答错的表情太随便 | 答错的 😅 换成**思考表情 🤔**，配文「再想想，正确答案是：」+ 正确释义 |
| 一天任务完成想有点仪式感 | 新增 `Fireworks.vue`（纯 CSS/DOM 烟花，无依赖），翻卡 / 选择 / 拼写 / 完形完成当天任务、测试卷交卷都飘烟花，同时播完成音效 |
| 「看中文写英文」改成手写 | 新增 `HandwritingPad.vue`（canvas 手写板，按住写、一键清空），拼写模式默认手写：写完点「对答案」看标准答案再自评对/错；右上角可「⌨️ 改用键盘 / ✍️ 改用手写」。**不做 OCR**，手写靠自评，键盘模式仍是自动判对错（**Phase 10 把拼写改成屏幕字母键盘 + 程序自动判分，手写板已删除**） |
| 翻卡要边看边听发音，别单独点喇叭 | 点卡片一下＝`triggerSpeak()` + 翻面；喇叭按钮保留给只想听发音的场景 |
| 选择题抽查太简单 | `distractors.js` 重写：先按 `parsePos` 解析词性，**严格同词性优先**；再按释义共用汉字（`coreMean`）、拼写形近（编辑距离）、音标音近打分排序；跳过与正确答案释义互相包含的词；近期出现过的词降权。词性凑不齐才降级回全库 |
| 想教学生怎么背单词 | 新增 `syllable.js` + `SyllableMode.vue`：按音标切音节（元音核 → 最大音节首，`pl- / str- / tʃ` 不拆），标出重音音节，可逐音节听，长单词先记骨架（**Phase 10 把音节模式整个下掉了，`syllable.js` 保留给今日单词表的音节列与翻卡背面的音节串**） |
| 要有 100 词的卷子验收 | 新增 `exam.js` + `ExamPage.vue`（路由 `/exam`）：随机 100 词打乱、看英文选中文、一题 1 分、可翻页改答案；评级 100=Excellent / ≥95 Good / ≥90 Normal / <90 Come on，成绩页列错词并写入进度（对的升级、错的进错题本） |
| 把桌面那份中考词表导入 | 新增 `scripts/parse-docx-vocab.mjs`（零依赖 zip + XML 解析），生成 `src/utils/middleSchoolWords.json`：**2009** 条（docx 实际条数，非 2000），字段 `word / phonetic / mean / sentence`；`localStore` 种入词本「中考必背2000英语词汇」，独立版本键只种一次，不会把用户删掉的词塞回来 |
| 一天背多少要能自己设 | 每日任务默认 **40 词**（原 33），`setDailySize` 夹 **5～200**，「每日任务量」输入框当天立即生效；8:2 配比随之变成 40 ≈ 32 新 + 8 回顾 |
| 同一批任务出现 a / an 这种同义词 | `ensureDailyTask` 加**同义去重**：一批任务里不放 `coreMean` 相同的词，凑不够才按原规则放宽兜底 |
| 要类似完形填空 | 新增 `cloze.js` + `ClozeMode.vue`：出题池顺序为今天这批词 → 近 3 天见过的词 → 全库兜底，点选项即判，最多 12 题；`maskSentence` 支持 `study → studied / studies` 这类变形，句子里没有目标词就不硬挖 |
| 选择题要有对错音效 | 新增 `useSound.js`：Web Audio 现场合成，不引入任何版权音频；答对上行双音、答错低沉短音、完成一串琶音，「拼读音效」开关可全局静音 |
| 连对要有激励，音效不同 + 小闪光 | 新增 `streak.js` + `StreakFlash.vue`：连对 3/4/5/6/7/8/9+ → Good / Great / Brilliant / Wonderful / Fantastic / Excellent / Perfect，档位越高音高越高，页头常显 `🔥 N 连对`，达标弹闪光 |
| 翻卡里不要中文 | 翻卡正反面都不再出现中文释义，背面改为显示**音节串 + 语境例句**；中文统一收到新页面「今日单词表」（`/daily-words`，`el-table`：序号 / 单词 / 音标 / 音节 / 词性·释义 / 例句 / 🔊）（**Phase 10 起翻卡背面重新显示中文释义**） |
| 拼写部分不要音标 | 拼写模式去掉音标提示，只给中文释义 |

自测覆盖：逻辑自测 **206** 条断言（新增第 16 节音节 12 条、第 17 节连对与评级 20 条、第 18 节测试卷抽词 7 条、第 19 节词表完整性与种入幂等 10 条），端到端自测 **338** 条断言（今日单词表整表可读、四种模式都能出题、连对 3 题给 Good 闪光、100 词测试卷全对得 Excellent、测试卷答对/答错声音不同、错词隔 3 题复现、翻卡无中文但有点击发音与音节串；第 15 节按需求逐条断言：🤔 思考表情、完成放烟花、字母键盘拼写自动判分、点卡即发音、干扰项同词性、任务量可调、100 词测试卷评级、完形、音效开关、连对 7 档称号）。

已知边界：① 词表来自 docx，源文件只有 2009 条（文件名写 2000 是取整），另有几十条释义因原文两栏排版被串在一起，属源头数据问题；② 拼写没有手写识别，也没有物理键盘输入：靠屏幕上的字母键（26 个字母 + ⌫）输入，字母填满后由程序自动判对错，学生没有自评的口子；③ 中考词表里约 566 个词能借到例句，完形只能在这些词里出，其余词在其他模式下正常用；④ 音效是 Web Audio 合成的近似音色，不是开心消消乐的原始素材（避免版权）。

新增文件：`src/utils/middleSchoolWords.json`、`src/utils/syllable.js`、`src/utils/streak.js`、`src/utils/exam.js`、`src/utils/cloze.js`、`src/utils/sentences.js`、`src/composables/useSound.js`、`src/components/Fireworks.vue`、`src/components/HandwritingPad.vue`、`src/components/StreakFlash.vue`、`src/components/ClozeMode.vue`、`src/components/SyllableMode.vue`、`src/pages/DailyWordsPage.vue`、`src/pages/ExamPage.vue`、`scripts/parse-docx-vocab.mjs`
改动文件：`FlashcardMode / QuizMode / SpellingMode / AppSidebar`、`StudyPage`、`router/index.js`、`wordStore.js`、`bookStore.js`、`localStore.js`、`profile.js`、`distractors.js`、`useSpeech.js`、`tests/logic.test.mjs`、`tests/browser.test.mjs`、`README.md`、`CHANGELOG.md`

### Phase 10：背记细节打磨（本轮）

| 需求 | 实现 |
|------|------|
| 翻卡翻过来要能看到中文 | 背面新增中文释义 `.back-mean`（在音节串之后、例句之前），有例句就顺带显示例句；去掉原来「没例句 → 去今日单词表看释义」的占位提示 |
| 拼写要软件判对错，不能让学生自评钻空子 | `SpellingMode.vue` 整体重写：字母填满即由程序裁决，对/错不再由学生自己点，删掉「写对了 / 写错了」自评按钮与「对答案」流程 |
| 音节部分去掉 | 删 `src/components/SyllableMode.vue` 与学习页的第 5 个标签，模式变成 **4 种：翻卡 / 选择 / 拼写 / 完形**；`syllable.js` 保留——今日单词表的「音节」列与翻卡背面的音节串仍在用它 |
| 测试卷对错声音要不同，错的时候一听就知道 | 该行为上一轮已存在（`ExamPage.pick()`：对＝`playCorrect(0)`，三个 triangle 波上行音 + 一个高八度 sine 点缀；错＝`playWrong()`，两个 sawtooth 波下行音），本轮补端到端断言：stub `AudioContext` 记录振荡器波形与频率，断言两条序列确实不同 |
| 拼写去掉手写和物理键盘输入，单独做一块只有字母的键盘 | 删 `src/components/HandwritingPad.vue`；自绘字母键盘只留 QWERTY 三行共 26 个字母键 + 一个 `⌫ 删除` 键，卡片里不显示音标，也不弹系统键盘 |
| 拼写和选择里答错的词后面要能再出现 | 错词插到队列第 3 题之后（`RETRY_POS = 3`），用 `requeued` Set 保证每个词只补一次，不会无限循环；反馈里写明「这个词稍后还会再出现一次」 |

词库清洗：`middleSchoolWords.json` 原有 7 条把词性词混进单词字段的脏数据（`can modal` / `could modal` / `may modal` / `must modal` / `should modal` / `shall model` / `will modal`）已改成纯单词；改后 `may` 与原有的 `May`（n. 5月）大小写撞车，于是删掉 `May` 那条、把「5月」并进 `may` 的释义——总数 **2009 → 2008**，唯一词也是 2008，无重复。

自测覆盖：逻辑自测 **206** 条断言（条数未变），端到端自测 **338** 条断言（原 327，新增翻卡背面中文释义、字母键盘自动判分、拼错误词隔 3 题复现、测试卷对错音效不同等），全绿。

删除文件：`src/components/SyllableMode.vue`、`src/components/HandwritingPad.vue`
改动文件：`FlashcardMode.vue`、`SpellingMode.vue`、`QuizMode.vue`、`StudyPage.vue`、`src/utils/middleSchoolWords.json`、`tests/browser.test.mjs`、`README.md`、`CHANGELOG.md`

---

### Phase 11：八上词本 + 测试卷静音 + 连对浮层（本轮）

| 需求 | 实现 |
|------|------|
| 导入「2025秋八上英语单词表.pdf」当新词本 | 新增零依赖解析脚本 `scripts/parse-pdf-vocab.mjs`（自己扫 PDF 对象、`zlib.inflateSync` 解 FlateDecode、ToUnicode CMap 还原中文、按 `Tm` 坐标还原版式），产出 `src/utils/grade8Words.json` **538 词**；`localStore.js` 按「只种一次」的方式种成第三本词本「2025秋八上英语单词表」，在「📚 词本」里可随时切换 |
| 测试卷对错声音要一样（交卷前听不出对错） | 上一轮理解反了（当时做成了对/错两种声音），本轮改回来：新增 `playTap()`——单个 0.09 秒的 sine 中性短音，`ExamPage.pick()` 无论选对选错都只播它，交卷后才由评级与烟花给反馈 |
| 连对鼓励字体会把选项挤下去，导致点错 | `StreakFlash.vue` 从文档流里搬出来：整条称号改成 `position: fixed` 的浮层（顶部居中、`z-index: 2000`、`pointer-events: none`、`user-select: none`），出现/消失不再改变选项位置，也不吃点击；≤480px 加了一档贴顶的小尺寸样式。选择、完形共用同一个组件，两边一起修好 |

PDF 解析踩过的坑（都写进脚本注释了）：每页是双栏且**奇偶页版心镜像**（左栏 x 在 79/51 之间切换），所以分割线按页内的页码 run 现算；run 是碎片，词间空格靠**真实字体宽度**（`/FirstChar` + `/Widths` + TJ 字距调整）算出来，阈值 `SPACE_GAP = 1.1px`；`0x1d` 是 `fl` 连字（不修 `flour` 会变 `our`）；条目会跨栏跨页，所以先攒全局单流行再切条目。

已知边界：538 词里 94 条没有音标——`stand up` / `nothing but` 这类短语原书就没印音标；`steamed chicken soup` 原书只标了 `/stiːmd/`。

自测覆盖：逻辑自测 **206 → 223** 条断言（新增八上词表完整性、三本词本可切换、每日任务量 5～200 夹取），端到端自测 **338 → 341** 条断言（测试卷对错同音、连对浮层 `position: fixed` / `pointer-events: none` / 不与选项相交 / 摘掉浮层后卡片位置不动），全绿。

改动文件：`src/composables/useSound.js`、`src/pages/ExamPage.vue`、`src/components/StreakFlash.vue`、`src/utils/localStore.js`、`src/utils/grade8Words.json`（新增）、`scripts/parse-pdf-vocab.mjs`（新增）、`tests/logic.test.mjs`、`tests/browser.test.mjs`、`README.md`、`CHANGELOG.md`

---

### Phase 12：错词必现 + 八上分单元（本轮）

| 需求 | 实现 |
|------|------|
| 记过的单词错了，后面抽查时还要出现 | 每日任务取词改成「错词先占位」：错题本里的词最多占一期的四成（`WRONG_RATIO = 0.4`，有错词时至少留 1 个），用完这个配额才轮到期复习、新词；今日单词表里这些行标「错词复现」标签。100 词测试卷同样先把错词按错误次数排进卷子，开始页写明「错题本里还有 N 个词没记牢，会优先收进这次的卷子里」 |
| ——顺带把「出本」的门槛写清楚 | `profile.js` 新增 `PASS_DAYS = 2`：错词要**跨天**答对 2 次才移出错题本，同一天连对几次都只算 1 次（靠 `lastRightDate` 判定）；错题本新增「还需答对」列，直接写还差几次 |
| 八年级每日单词表按单元呈现 | `scripts/parse-pdf-vocab.mjs` 同时解析每条词所属的 Unit（1–8），`grade8Words.json` 共 542 条 / 538 个词；新增 `src/utils/units.js`（`unitLabel` / `groupByUnit`），今日单词表按 Unit 1–8 分成若干张表并标词数，数字升序、未分单元排最后。中考词表与默认词库没有单元信息，仍是一张「未分单元」表 |
| 想看哪个单元就点哪个，不用从 Unit 1 往下翻 | 词本带单元号时，单词表顶部有一排标签「今日任务 / Unit 1 … Unit 8」，每格标词数；点某格直接显示**整本书该单元的全部词**（八上 Unit 5 = 66 词），今天任务里的词补「今日」标签，副标题写「Unit 5 · 66 词（整本，其中今天任务含 N 词）」。默认仍停在「今日任务」，标签栏在首屏内、不用滚动；没单元号的词本不显示标签栏 |

顺手修掉的 bug：`localStore.ensureBook()` 在两个标签页同时首次打开时会各建一本词本，留下一本 0 词的空书（端到端自测里表现为「重排任务」那节抽到 0 个词）。改成每次重读词本列表、按已存 id 或**同名**复用，新建后立刻写回；顺带让 `seedDefaultWords()` 不再用自己手里的旧列表覆盖别处刚写进去的书。

自测覆盖：逻辑自测 **223 → 279** 条断言（错词必现配额、跨天答对 2 次才出本、同一天多次只算 1 次、单元分组顺序、`pickUnitGroup` 选不存在的单元退回全部、种子并发不建空书），端到端自测 **341 → 405** 条断言（乱序重排任务后 3 个错词全部回到今日任务并带「错词复现」标签、「还需答对 2 次 → 答对一次降到 1 次」、100 题不重复且错词都被考到、八上单词表按 Unit 分表、标签栏「今日任务 + Unit 1–8」都在首屏、点 Unit 5 显示整本该单元的 66 词而不是今天那批里的一部分、切回今日任务恢复 200 行），全绿。

改动文件：`src/utils/profile.js`、`src/stores/wordStore.js`、`src/utils/exam.js`、`src/utils/localStore.js`、`src/utils/units.js`（新增）、`src/utils/grade8Words.json`、`src/pages/DailyWordsPage.vue`、`src/pages/ExamPage.vue`、`src/pages/WrongBookPage.vue`、`scripts/parse-pdf-vocab.mjs`、`tests/logic.test.mjs`、`tests/browser.test.mjs`、`README.md`、`CHANGELOG.md`

---

### Phase 13：按单元背记 / 抽查 + 无单元词本翻页（本轮）

| 需求 | 实现 |
|------|------|
| 点了某个单元能看该单元的词，但「开始背诵 / 抽查」永远从第一单元开始 | 取词范围从「今日任务」升级成 store 级的 `scope`（`wordStore.setScope({ type: 'unit' \| 'page' \| 'task' })`）。四种模式都改读 `wordStore.scopeWords`（单元 = 该单元**整本全部词**，不再按每日任务量截断），进度与提示文案统一走 `scopeLabel`，所以翻卡 / 选择 / 拼写 / 完形不会再各背各的 |
| 翻到相应单元后，背记和抽查也要对应当前单元 | 单词表里切到 Unit 5，右上角按钮变成「背记本单元」，单元表头也有同名入口，点进去带 `?unit=5`；背记页新增范围条「今日任务 / Unit 1 … Unit 8」，一点就换范围并写进地址栏。刷新、从收藏进入、把链接发给别人，`applyQueryScope()` 都会恢复同一个单元。背记组件挂载在词库读完之后才拿到范围，恢复完范围会再挂载一次，避免首词还落在今日任务里（`StudyPage.vue` 里 `if (applyQueryScope()) taskKey.value++`） |
| 中考高频 / 2000 词汇只能背设置当天那批，想多背几天 | 没有单元号的词本改用「整本按每日任务量切页」：单词表顶部出现「今日任务 / ◀ 上一页 / 下一页 ▶」（`pageCount = ⌈整本词数 ÷ 每日任务量⌉`），翻到第 2 页就是词库第 41–80 词，按钮变「背记本页」并带 `?page=2`；背记页范围条同样能直接翻页，翻到第 1 页再往前就回今日任务。今天任务里的词仍带「今日」标签，便于对照 |
| ——顺带 | `units.js` 新增 `unitKey()` 归一化单元号（`''` / `null` 统一成 `'none'`），取词与分组用同一口径；换词本时范围自动归零回今日任务；改每日任务量后当前页会夹回有效范围 |

自测覆盖：逻辑自测 **279 → 326** 条断言（单元范围取整本全部词、分页切片不重不漏、乱序下同一范围顺序固定且四模式一致、空范围退回今日任务、换词本范围归零、无单元词本只有「未分单元」一个范围），端到端自测 **405 → 446** 条断言（从单词表点 Unit 5 进背记：进度写 `Unit 5 x/66`、首词就是 Unit 5 第一个词、选择与拼写同样在 66 词内出题、切回今日任务地址栏不带参数、直接进 `#/study?unit=5` 仍落在 Unit 5、从背记页回单词表选中的还是 Unit 5；2000 词本翻页：第 1 页 = 前 40 词、第 2 页 = 41–80 词、「今日」标签逐词对得上今天任务、`?page=2` 进来背的就是第 2 页、背记页翻页后首词变成第 3 页第一个、一路退回今日任务），全绿。

改动文件：`src/utils/units.js`、`src/stores/wordStore.js`、`src/components/FlashcardMode.vue`、`src/components/QuizMode.vue`、`src/components/SpellingMode.vue`、`src/components/ClozeMode.vue`、`src/pages/StudyPage.vue`、`src/pages/DailyWordsPage.vue`、`tests/logic.test.mjs`、`tests/browser.test.mjs`、`README.md`、`CHANGELOG.md`

---

### Phase 14：单元按每日词数分批，第二天接着背剩余

| 问题 | 修复 |
|------|------|
| 每日任务量设成 20 词，点 Unit 5 却是整单元 66 词一口气背完，「每天背多少」在单元范围里失效 | 单元词按词库顺序切成每天一批：`dailySize = 20`、Unit 5 共 66 词 → 4 批（20/20/20/6）。`unitBatchOf()` 只返回今天这一批，`scopeWords` 跟着走，翻卡 / 选择 / 拼写 / 完形都只出这 20 词 |
| 第二天还得手点、心里数着背到哪了 | 批次落在 `wr_<学生id>_unit_batches`（`{词本: {单元: {date, batch, size}}}`）。当天沿用已定下的那一批（当天背完也不跳，免得一口气刷完整个单元）；跨天或改了每日词数就取 `firstIncompleteBatch()` —— 从第一个还有词没学过的批开始，学过的批不重来，没学完的批留在原批接着背，整单元学完停在最后一批不回绕 |
| 单元表里看不出「今天只背这些」 | 单元标签计数改成 `20/66`，表头写「Unit 5 · 第 1/4 批」、词数写这一批的 20 词，按钮变「背记本批 20 词」，副标题写「本单元共 66 词，每天 20 词，明天接着背剩余 46 词」；背记页范围条同样标「第 1/4 批」并加一行提示，写清这一批几词、明天还剩多少 |
| ——兼容 | 一天背得完的单元（每天 200 词时 66 词就是一批）文案与改动前完全一致：`Unit 5`、`66`、「背记本单元」；无单元词本不分批，仍按每日量翻页 |

自测覆盖：逻辑自测 **326 → 354** 条断言（66 词切 2 批 / 4 批的批数与边界、当天学完不跳批、跨天进下一批、这一批没学完第二天还留在这一批、改每日词数回到第一个没学完的批、整单元学完停在最后一批且最后一批 6 词、无单元词本不分批），端到端自测 **446 → 471** 条断言（每日 20 词下单词表标签 `20/66`、表头「第 1/4 批」、单元表只列 20 行且就是单元前 20 词、按钮「背记本批 20 词」、四种模式进度都写 `Unit 5 · 第 1/4 批 x/20`、提示行写明天剩 46 词；第二天把这一批 20 词标成学过再重载：自动进第 2/4 批 20 词、首词是第 21 个词、提示行改成剩余 26 词、单词表第 21–40 词），全绿。

改动文件：`src/utils/profile.js`、`src/stores/wordStore.js`、`src/pages/StudyPage.vue`、`src/pages/DailyWordsPage.vue`、`tests/logic.test.mjs`、`tests/browser.test.mjs`、`README.md`、`CHANGELOG.md`

---

### Phase 15：单元整本列全 + 背记页按每日量翻页 + 单元测试卷

| 需求 | 实现 |
|------|------|
| 单词表里的「1/3」「2/3」「第 1/4 批」看着别扭，想跟 Unit 1 / Unit 2 一样整单元列全 | Phase 14 的单元分批整套删掉（`unitBatchOf` / `firstIncompleteBatch` / `wr_<学生id>_unit_batches` 一并移除）。点 Unit 5 就是该单元全部 66 词一张表，标签写 `Unit 5`、表头 `Unit 5` + `66 词`，与 Unit 1 / Unit 2 完全一致 |
| 每天设了任务量，但想多做一点时不该被卡住等第二天 | 「每天背多少」改成只作用在背记页：单元内按每日任务量分页（`ceil(66/20) = 4` 页），范围条写 `第 1 / 4 页 · 20 词`，前后有「◀ 上一页 / 下一页 ▶」，今天这页背完直接点下一页就进第 2 页；页号写进地址栏 `?unit=5&page=2`，刷新 / 收藏 / 分享都落在同一页；跨天进来若这一页还有没背过的词就留在这一页；改每日词数后页数重算并把页号夹回有效范围；翻到末页提示「本单元已是最后一页，可以去做 Unit 5 测试卷看看掌握情况」并给出卷子入口 |
| 翻卡页「认识 / 模糊 / 不认识」有时候点了没反应 | 四个原因逐个修：① 原来有个 `ratingLocked` 动画锁，切词动画期间点击被静默丢掉 —— 锁删掉，改成「答案翻开才允许评分、评完立刻收起答案」；② `showAnswer` 的重复翻转会让按钮区消失，`handleRating` 开头改成幂等（`if (!word || !showAnswer.value) return`，随后立即 `showAnswer = false`），一个事件里连点两次只算一次、不会把下一个词顺手评掉；③ 队列里只剩这个词时「不认识 / 模糊」会把它原位插回，看起来像点了没反应 —— 改成队列还有别的词才重排，且每个词只重排一次；④ `profile.write()` 抛异常会中断评分流程 —— 加 try/catch 并把失败打到控制台，写不进本地存储也照样跳到下一个词 |
| 一个单元刷完了，想知道学生掌握得怎么样 | 新增**单元测试卷**：单词表每个单元表头有「📄 单元测试」，背记页末页也有入口。整单元单词全部出题、不抽样（Unit 5 → 66 题、满分 66 分、一题 1 分），打乱顺序看英文选中文；评级按百分比（100 Excellent / ≥95 Good / ≥90 Normal / <90 Come on）；交卷列出本单元错词、可「再考一次」；成绩带日期落盘到 `wr_<学生id>_unit_exams`，记最近成绩与最好成绩，单词表表头显示「上次 60/66」，开始页写「上次 2025-xx-xx 考了 60/66」，结果页显示历史最好 |
| ——顺带 | `DailyWordsPage` 的 query 解析改成 **unit 优先**：背记页带过来的 `?unit=5&page=2` 里 page 是背记页的第几页，不是整本翻页的页号，原来先看 page 会回错范围 |

自测覆盖：逻辑自测 **354 → 380** 条断言（单元翻页：每天 40 词 → Unit 5 分 2 页、第 1 页 40 词 / 第 2 页 26 词首尾相接不重不漏、`{unit, page}` 当天就进第 2 页、跨天接没背完的页、改每日词数后页数重算、页号越界夹回、标签不再出现「第几批」；单元卷：整单元 66 词全出、缺单词或缺释义不入卷、66/66 与 63/66 与 60/66 与 59/66 的评级边界、成绩落盘且低分不覆盖最好、不同单元分开记），端到端自测 **471 → 523** 条断言（单词表里 9 个单元标签、Unit 1 = 75 词 / Unit 5 = 66 词、点 Unit 5 整单元 66 行且表头 `Unit 5` / `66 词` / 没有分批标记、背记页 `第 1 / 4 页 · 20 词` 且翻到第 4 页是 6 词、末页提示与「Unit 5 测试卷（66 词）」入口、点下一页当天就翻、前 20 词标学过后重载自动落第 2 页；翻卡评分三个按钮都换词、连点只算一次、本地存储抛错仍前进、最后一词不原地重放；单元卷 66 题全对 `66 / 66` Excellent、错 6 题 `60 / 66` Normal、成绩落盘字段校验、表头与开始页回显）、`npm run build` 通过。

改动文件：`src/stores/wordStore.js`、`src/utils/profile.js`、`src/utils/exam.js`、`src/components/FlashcardMode.vue`、`src/pages/StudyPage.vue`、`src/pages/DailyWordsPage.vue`、`src/pages/ExamPage.vue`、`tests/logic.test.mjs`、`tests/browser.test.mjs`、`README.md`、`CHANGELOG.md`

---

### Phase 16：单词表单元视图也翻页 + 单元测试入口常显

用户反馈的两张截图：一张是八上单词表的今日任务视图，只有一张表、**没有「上一页 / 下一页」**；另一张是他想要的样子（688 词本的「◀ 上一页 / 每页 30 词 / 下一页 ▶」）。同时问「八年级一个单元刷完想要一个测试卷也没有，是我这边没更新吗」。

先查了线上：`gh-pages` 的部署提交就是 Phase 15 那次（`deploy: 3744513...`），**线上已是最新**。看不到不是因为没更新，而是形态不符：翻页条当初只做在背记页（`.scope-pager`），单词表的单元视图是整单元一张表、要一直往下滚；单元测试按钮原先是 `v-if="activeUnit !== 'today'"`，只有点进某个单元才出现。

| 需求 | 实现 |
|------|------|
| 单词表的单元视图也要能「下一页」，不必滚长表、也不必等第二天 | 单元视图按每日任务量切片：`unitPageCount = ceil(整单元词数 / 每日任务量)`、当前页 `unitPageRows`。标签下方一排「◀ 上一页 / 第 1 / 3 页 · 30 词（每页 30 词） / 下一页 ▶」，后面跟「背记本页」和「📄 单元测试」；表格底部再加一条同样的翻页条（只有多于一页时出现），滚到表尾也能翻。页号写进地址栏 `?unit=5&page=2`，刷新、收藏、发链接都落在同一页；换单元 / 换词本 / 改每日词数时页号重置或夹回有效范围 |
| 标签和表头别被卷进分页 | 单元标签仍是纯词数（`Unit 1` 75 词 / `Unit 5` 66 词），表头与副标题写整单元词数（`Unit 5 · 整本 66 词 · 第 1 / 3 页`），不写「1/3、2/3」也不写 `20/66`；按钮文案随页数变：「背记本页」（多页）/「背记本单元」（单页） |
| 想多刷一点，点下一页就行 | 一页看完直接点「下一页」看第 2 页，再点「背记本页」进去就只背这一页；从背记页点「回单词表」落在同一页，不会跳回第 1 页 |
| 单元刷完了想考一张，别藏在单元里 | 「📄 单元测试」改成每个单元表头右侧常显（`v-if="unitTabs.length > 1"`），**在「今日任务」视图下也一直看得见**，不点进单元也能直接开卷；翻页条上另有同一入口，背记页末页的提示与按钮照旧，共三处 |

自测覆盖：逻辑自测 **380** 条断言（本轮未改动逻辑层，翻页状态只在页面组件里），端到端自测 **523 → 538** 条断言（第 19 节整节重写：9 个标签且 Unit 1 = 75 词 / Unit 5 = 66 词、标签里不出现「批」字；今日任务视图下每个单元表头都有「📄 单元测试」而「背记本单元」不出现；点 Unit 5 一页 20 词、翻页条写 `第 1 / 4 页 · 20 词`、副标题写 `Unit 5 · 整本 66 词`；点「下一页」进第 2 页、表尾翻页条连点到第 4 页剩 6 词且两端 disabled、再点回第 1 页；从背记页回单词表仍停在第 3 页；原有背记页四页翻页、末页卷子入口、前 20 词学过自动落第 2 页等断言全部保留）、`npm run build` 通过。

改动文件：`src/pages/DailyWordsPage.vue`、`tests/browser.test.mjs`、`README.md`、`CHANGELOG.md`

---

### Phase 17：单元测试卷入口挪到学生停留的位置（本轮）

用户这次说的是「没有每个单元测试卷，其他有了，单元测试卷放哪里了」。功能其实一直在（Phase 15 就做完了、Phase 16 又让它在「今日任务」视图下常显），线上也是最新构建，问题是**三处入口全藏在学生不会停的地方**：

- 表尾那条翻页条当初刻意只放「上一页 / 第几页 / 下一页」，学生滚到表尾想开卷时手里什么都没有；
- 背记页的「📄 本单元测试卷」排在四种练习模式卡片下方的最底部，要滚很远才看得见；
- 翻卡模式背完一页会进完成页，那里只有一枚「再背一遍」。

这一轮不动取词逻辑，只把入口搬到学生在的位置，并把描边按钮改成实心主色（`--color-primary`），让它一眼看得出是能点的按钮。

| 位置 | 改法 |
|------|------|
| 单词表表尾翻页条 | 外层条件从「多于一页才出现」改成「只要按单元分表就出现」，里面新增一枚「📄 Unit 5 测试卷（66 词）」；翻页三件组仍只在多页时渲染。滚到表尾不用再滚回表头找 |
| 背记页范围翻页条 | 新增「📄 本单元测试卷（66 词）」，**只要范围是某个单元就常显**，不必等到本单元最后一页；末页提示文案同步改成「点上面「本单元测试卷」看看掌握情况」 |
| 翻卡完成页 | 新增主色大按钮「📄 做 Unit 5 测试卷（66 词）」，「再背一遍」降为次要按钮；只有范围是单元时才出现 |
| 单词表单元表头 | 原来的「📄 单元测试」由描边改成实心主色，与新增的几枚保持一致 |

自测覆盖：逻辑自测 **380** 条断言（本轮未改逻辑层），端到端自测 **538 → 546** 条断言（第 19 节追加一段，三条新入口逐条点：表尾 `.pager-exam-bottom` 文案为 `Unit 5 测试卷（66 词）`、点进去落在 `Unit 5 单元测试卷` 且 `第 1 / 66 题`；背记页 `/study?unit=5` 第 2 / 4 页上 `.scope-unit-exam` 就是 `本单元测试卷（66 词）`、点进去同一个卷；`/study?unit=5&page=4` 把 6 个词全评「认识」后完成页 `.finish-unit-exam` 为 `Unit 5 测试卷（66 词）`、点进去同一个卷；原有两处 `.scope-pager .pager-btn` 的 disabled 断言用 `:not(.scope-unit-exam)` 排除新按钮）、`npm run build` 通过、`npm test` 546 / 0 失败。

改动文件：`src/pages/DailyWordsPage.vue`、`src/pages/StudyPage.vue`、`src/components/FlashcardMode.vue`、`tests/browser.test.mjs`、`README.md`、`CHANGELOG.md`

---

| 技术 | 用途 |
|------|------|
| Vue 3 (Composition API) | UI 框架 |
| Vite 5 | 构建工具 |
| Element Plus 2.x | 组件库 |
| Pinia 3 | 状态管理 |
| Vue Router 4 | 路由 |
| Chart.js 4 | 图表 |
| Supabase | 云端数据库 |
| Web Speech API | 单词发音 |
| Web Audio API | 对 / 错 / 连对 / 完成音效（现场合成，无音频文件） |
| XLSX | Excel 导入 |

## 文件结构

```
src/
  App.vue                  # 布局壳 + 底部导航
  main.js                  # 入口
  router/index.js          # 路由 + 守卫
  stores/
    authStore.js           # 管理员模式
    bookStore.js           # 词本状态 + 缓存
    wordStore.js           # 单词状态 + 每日任务 + 学习调度
    statsStore.js          # 统计数据 + 个性化分析
    studentStore.js        # 学生档案（切换 / 汇总）
  pages/
    HomePage.vue           # 首页仪表盘
    StudentsPage.vue       # 学生档案（新建 / 改名 / 删除 / 切换）
    BookManagePage.vue     # 词本管理（管理员）
    StudyPage.vue          # 背诵页面（四种模式 + 任务量 / 乱序 / 音效开关）
    DailyWordsPage.vue     # 今日单词表（表格 + 中文释义）
    ExamPage.vue           # 100 词测试卷（评级 + 错词表）
    WrongBookPage.vue      # 错题本
    StatsPage.vue          # 学习统计 + 图表
  components/
    AppSidebar.vue         # 侧栏导航
    FlashcardMode.vue      # 翻卡模式（点一下＝发音＋翻面，背面含中文释义）
    QuizMode.vue           # 选择题模式（连对激励 + 音效）
    SpellingMode.vue       # 拼写模式（26 字母键盘，字母填满自动判分）
    ClozeMode.vue          # 完形填空
    Fireworks.vue          # 完成任务 / 交卷烟花
    StreakFlash.vue        # 连对闪光
    ImportDialog.vue       # 批量导入弹窗
  composables/
    useChart.js            # Chart.js 生命周期
    useSpeech.js           # TTS 封装
    useSound.js            # Web Audio 音效（对 / 错 / 连对 / 完成）
    useTouchSwipe.js       # 触摸手势（翻卡左右 / 上下滑动）
  utils/
    profile.js             # 学生档案 + 按学生隔离的本地存储（wr_<学生id>_*）
    sync.js                # 跨标签页：存储键判定 + storage 事件监听
    supabase.js            # Supabase 客户端
    storage.js             # localStorage 封装 + 艾宾浩斯间隔常量
    localStore.js          # 未配置 Supabase 时的本地词本存储 + 种子词版本升级
    distractors.js         # 干扰项：严格同词性 + 易混淆打分
    encouragement.js       # 完成任务鼓励语（主句 + 按日期挑附加句）
    syllable.js            # 按音标切音节（今日单词表 / 翻卡背面用）
    streak.js              # 连对标号档位（3 Good … 9 Perfect）
    exam.js                # 测试卷抽词与评级
    units.js               # 单元分组与标签（Unit 1–8 / 未分单元）
    cloze.js               # 完形挖空（含词形变化）
    sentences.js           # 例句库（给没有例句的词借一句）
    word.js                # 单词数据工具
    dictionary.js          # 内置词典（300 词）
    defaultWords.json      # 默认词库（688 词，含音标 / 释义 / 语境例句）
    middleSchoolWords.json # 中考必背2000英语词汇（2008 词，docx 解析生成）
    grade8Words.json       # 2025秋八上单词表（542 条，含 Unit 1–8）
  styles/
    variables.css          # 设计系统变量
scripts/
  parse-docx-vocab.mjs     # 零依赖解析 docx 词表 → middleSchoolWords.json
  parse-pdf-vocab.mjs      # 零依赖解析 PDF 词表（含 Unit）→ grade8Words.json
tests/
  logic.test.mjs           # 逻辑自测（Node + 内存 localStorage，380 条断言）
  build-logic.mjs          # 把逻辑自测打包成单文件（Vite 处理 src/ 的 import）
  browser.test.mjs         # 端到端自测（无头 Chrome/Edge + CDP，546 条断言）
  env.mjs                  # 逻辑自测的浏览器环境替身
.github/workflows/
  deploy.yml               # push main 后构建并发布 gh-pages
  test.yml                 # 逻辑 + 端到端自测
```
