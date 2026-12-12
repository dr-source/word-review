import './env.mjs'

import { createPinia, setActivePinia } from 'pinia'
import * as profile from '../src/utils/profile.js'
import { useWordStore } from '../src/stores/wordStore.js'
import { useStatsStore } from '../src/stores/statsStore.js'
import { useBookStore } from '../src/stores/bookStore.js'
import { useStudentStore } from '../src/stores/studentStore.js'
import { pickDistractors, coreMean, parsePos } from '../src/utils/distractors.js'
import { splitSyllables, syllableLine, stressedSyllable } from '../src/utils/syllable.js'
import { STREAK_TIERS, streakTier, streakLabel } from '../src/utils/streak.js'
import { EXAM_SIZE, examGrade, pickExamWords, unitExamPool } from '../src/utils/exam.js'
import { maskSentence } from '../src/utils/cloze.js'
import { LocalStore, EXAM_BOOK_NAME, GRADE8_BOOK_NAME } from '../src/utils/localStore.js'
import { sentenceFor } from '../src/utils/sentences.js'
import { groupByUnit, pickUnitGroup, unitLabel, unitKey } from '../src/utils/units.js'
import middleSchoolWords from '../src/utils/middleSchoolWords.json' with { type: 'json' }
import grade8Words from '../src/utils/grade8Words.json' with { type: 'json' }
import {
  MAIN_ENCOURAGEMENT, EXTRA_ENCOURAGEMENTS, pickExtra, encouragementLine
} from '../src/utils/encouragement.js'

let pass = 0
const fails = []
function ok(cond, name, extra = '') {
  if (cond) { pass++; console.log(`  PASS  ${name}`) }
  else { fails.push(name + (extra ? ` — ${extra}` : '')); console.log(`  FAIL  ${name}${extra ? ' — ' + extra : ''}`) }
}
function eq(actual, expected, name) {
  ok(JSON.stringify(actual) === JSON.stringify(expected), name, `期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`)
}
function section(t) { console.log(`\n== ${t} ==`) }

const DAY = 86400000
const today = () => profile.todayStr()
const yesterday = () => profile.todayStr(new Date(Date.now() - DAY))

function reset() {
  localStorage.clear()
  setActivePinia(createPinia())
}

async function boot(bookMatch = '中考必背2000') {
  const bookStore = useBookStore()
  await bookStore.loadBooks()
  const book = bookStore.bookList.find(b => b.name.includes(bookMatch)) || bookStore.bookList[0]
  bookStore.selectBook(book.id)
  const wordStore = useWordStore()
  await wordStore.loadWords(book.id)
  return { bookStore, wordStore }
}

// ---------------------------------------------------------------- 1. 学生档案
section('1. 学生档案基础操作')
reset()
{
  const s1 = profile.ensureDefaultStudent()
  eq(profile.listStudents().length, 1, '首次运行自动创建 1 名学生')
  eq(s1.name, '默认学生', '默认学生姓名正确')
  eq(profile.currentStudentId(), s1.id, '默认学生被设为当前学生')

  let dupErr = ''
  try { profile.addStudent('默认学生') } catch (e) { dupErr = e.message }
  ok(dupErr.includes('同名'), '重名学生被拒绝', dupErr)

  const s2 = profile.addStudent('张小明')
  eq(profile.listStudents().length, 2, '新建学生成功')
  profile.renameStudent(s2.id, '张小明2')
  eq(profile.findStudent(s2.id).name, '张小明2', '改名生效')

  let emptyErr = ''
  try { profile.renameStudent(s2.id, '   ') } catch (e) { emptyErr = e.message }
  ok(emptyErr.includes('不能为空'), '空名字被拒绝', emptyErr)

  // 至少保留一名学生
  profile.removeStudent(s1.id)
  let lastErr = ''
  try { profile.removeStudent(s2.id) } catch (e) { lastErr = e.message }
  ok(lastErr.includes('至少'), '最后一名学生不可删除', lastErr)
  eq(profile.listStudents().length, 1, '删除后只剩 1 名学生')
}

// ------------------------------------------------------------ 2. 旧数据迁移
section('2. 旧版全局数据迁移（首次运行）')
reset()
{
  const legacyProgress = { w1: { learnLevel: 3, nextReview: 123 } }
  const legacyWrong = ['w1', 'w2']
  const legacyRecords = { '2026-10-01': 10, '2026-10-02': 5 }
  localStorage.setItem('word_personal_progress', JSON.stringify(legacyProgress))
  localStorage.setItem('wrong_words', JSON.stringify(legacyWrong))
  localStorage.setItem('learn_record', JSON.stringify(legacyRecords))

  const stu = profile.ensureDefaultStudent()
  eq(profile.readStudentData(stu.id, 'progress'), legacyProgress, '旧进度迁入默认学生')
  eq(profile.readStudentData(stu.id, 'wrong'), legacyWrong, '旧错题迁入默认学生')
  eq(profile.readStudentData(stu.id, 'records'), legacyRecords, '旧学习记录迁入默认学生')
  eq(profile.readStudentData(stu.id, 'wrong_counts').w1, { count: 1, lastAt: profile.readStudentData(stu.id, 'wrong_counts').w1.lastAt }, '错误次数按 1 次补齐')
  ok(localStorage.getItem('word_personal_progress') !== null, '旧键保留未删除（可回滚）')

  // 已有学生后再 ensure，不应重复迁移/覆盖
  profile.saveProgress('w9', { learnLevel: 5 })
  profile.ensureDefaultStudent()
  eq(profile.getProgress().w9.learnLevel, 5, '已有学生时重复 ensure 不覆盖数据')
  eq(profile.listStudents().length, 1, '不会重复创建学生')
}

// -------------------------------------------------------------- 3. 学生隔离
section('3. 学生之间数据互不干扰')
reset()
{
  const a = profile.ensureDefaultStudent()
  const b = profile.addStudent('李四')

  profile.saveProgress('wordA', { learnLevel: 2 })
  profile.addWrong('wordA')
  profile.trackStudy('wordA')
  const aProgress = JSON.stringify(profile.getProgress())

  profile.setCurrentStudent(b.id)
  eq(profile.getProgress(), {}, '切到新学生后进度为空')
  eq(profile.getWrongIds(), [], '切到新学生后错题本为空')
  eq(profile.getTodayStudiedIds(), [], '切到新学生后今日学习为空')
  eq(profile.getSettings().dailySize, 40, '新学生默认每日任务 40 词')

  profile.saveProgress('wordB', { learnLevel: 1 })
  profile.trackStudy('wordB')

  profile.setCurrentStudent(a.id)
  eq(JSON.stringify(profile.getProgress()), aProgress, '切回学生 A 进度原样保留')
  eq(profile.getWrongIds(), ['wordA'], '学生 A 错题本不受影响')
  eq(profile.getTodayStudiedIds(), ['wordA'], '学生 A 今日学习不受影响')

  // 删除学生 B 清空其前缀键，不影响 A
  profile.removeStudent(b.id)
  const leaked = Object.keys(Object.fromEntries(Array.from({ length: localStorage.length }, (_, i) => [localStorage.key(i), 1])))
    .filter(k => k.startsWith(`wr_${b.id}_`))
  eq(leaked, [], '删除学生后其命名空间键全部清理')
  profile.setCurrentStudent(a.id)
  eq(profile.getProgress().wordA.learnLevel, 2, '删除他人后自己的数据仍在')

  // 本段落还没载入词本，汇总只应有错题/今日数据（词数段落 10 再验）
  const s = useStudentStore()
  const sumA = s.summarize(a.id)
  eq(sumA.wrong, 1, '学生档案汇总读到学生 A 的错题数')
  eq(sumA.today, 1, '学生档案汇总读到学生 A 今日学习数')
  eq(s.summarize(b.id).wrong, 0, '已删除的学生汇总为空')
}

// ---------------------------------------------------------- 4. 每日任务生成
section('4. 每日任务')
reset()
{
  const { bookStore, wordStore } = await boot()
  const bookId = bookStore.currentBookId
  eq(wordStore.rawWords.length > 300, true, `内置词库已载入（${wordStore.rawWords.length} 词）`)

  const t1 = wordStore.ensureDailyTask(bookId)
  eq(t1.ids.length, 40, '默认每日任务 40 词')
  eq(t1.date, today(), '任务日期为今天')
  eq(wordStore.taskSize, 40, 'taskSize = 40')

  const t2 = wordStore.ensureDailyTask(bookId)
  eq(t2.ids, t1.ids, '同一天重复调用返回同一批词（不重新生成）')

  const s = useStudentStore()
  eq(s.summarize(profile.currentStudentId()).today, 0, '档案页今日学习初始为 0')

  // 第二天：伪造旧日期任务，应重新生成
  profile.saveTask(bookId, { ...t1, date: '2000-01-01' })
  const t3 = wordStore.ensureDailyTask(bookId)
  eq(t3.date, today(), '隔天后重新生成今日任务')
  ok(t3.ids.length === 40, '新任务仍为 40 词')

  // 39 个词已学，任务仍应补到 40 个新词
  for (const w of wordStore.rawWords.slice(0, 39)) profile.saveProgress(w.id, { learnLevel: 1, nextReview: Date.now() + 30 * DAY })
  profile.saveTask(bookId, { ...t3, date: '2000-01-01' })
  const t4 = wordStore.ensureDailyTask(bookId)
  eq(t4.ids.length, 40, '已学词不会挤掉任务总量')

  // 每日任务上限/下限
  eq(wordStore.setDailySize(3), 5, '每日任务数下限 5')
  eq(wordStore.setDailySize(500), 200, '每日任务数上限 200')
  eq(wordStore.setDailySize(20), 20, '每日任务数可设 20')
  const t5 = wordStore.regenerateTask(bookId)
  eq(t5.ids.length, 20, '改数量后重新生成任务生效')
  wordStore.setDailySize(40)
}

// ---------------------------------------- 5. 每日任务 = 八成新词 + 两成回顾
section('5. 每日任务：八成新词 + 两成回顾')
reset()
{
  const { bookStore, wordStore } = await boot()
  const bookId = bookStore.currentBookId
  const words = wordStore.rawWords
  const now = Date.now()

  // 昨天学过、还没到期的 5 个词 → 回顾候选
  const recentIds = words.slice(200, 205).map(w => w.id)
  recentIds.forEach((id, i) => {
    profile.saveProgress(id, {
      learnLevel: 1,
      nextReview: now + 3 * DAY,
      lastLevelDate: yesterday(),
      lastSeenAt: now - DAY + i * 60000
    })
  })
  // 3 个早该复习的词，故意乱序写入到期时间
  const dueIds = [words[50].id, words[10].id, words[30].id]
  profile.saveProgress(words[50].id, { learnLevel: 2, nextReview: now - 1000, lastSeenAt: now - 2 * DAY })
  profile.saveProgress(words[10].id, { learnLevel: 3, nextReview: now - 5000, lastSeenAt: now - 2 * DAY })
  profile.saveProgress(words[30].id, { learnLevel: 1, nextReview: now - 3000, lastSeenAt: now - 2 * DAY })

  const task = wordStore.regenerateTask(bookId)
  eq(task.ids.length, 40, '每日任务仍是 40 词')
  ok(Array.isArray(task.reviewIds), '任务记录了回顾词清单')
  eq(task.reviewIds.length, 8, '回顾词约占两成（40 × 0.2 = 8）')
  ok(task.reviewIds.every(id => task.ids.includes(id)), '回顾词都排在今日任务里')
  ok(dueIds.every(id => task.reviewIds.includes(id)), '早该复习的词优先进回顾名额')
  const freshCount = task.ids.filter(id => !(profile.getProgress()[id] || {}).learnLevel).length
  eq(freshCount, 32, '八成名额留给没学过的生词')
  const firstReviewAt = task.ids.findIndex(id => task.reviewIds.includes(id))
  ok(firstReviewAt > 0, '回顾词穿插在新词中间，不堆在开头', `首次出现在第 ${firstReviewAt + 1} 个`)

  // 很久没学、离到期还远的词不该占今天的名额（保证第二天是一批新词）
  const futureId = words[100].id
  profile.saveProgress(futureId, { learnLevel: 5, nextReview: now + 50 * DAY, lastSeenAt: now - 10 * DAY })
  const task2 = wordStore.regenerateTask(bookId)
  ok(!task2.ids.includes(futureId), '离到期还远的旧词不进今天的任务')
}

// --------------------------------------------------------- 6. 艾宾浩斯调度
section('6. 艾宾浩斯复习间隔')
reset()
{
  const { wordStore } = await boot()
  const id = wordStore.rawWords[1].id
  const p0 = profile.getProgress()[id] || {}

  wordStore.markRight(id)
  let p = profile.getProgress()[id]
  eq(p.learnLevel, 1, '第一次答对升到 Lv.1')
  ok(Math.abs(p.nextReview - (Date.now() + 1 * DAY)) < 5000, 'Lv.1 间隔 ≈ 1 天', `${Math.round((p.nextReview - Date.now()) / 1000)}s`)

  wordStore.markRight(id)
  p = profile.getProgress()[id]
  eq(p.learnLevel, 1, '同一天重复答对不升级（避免一遍就“掌握”）')
  ok(Math.abs(p.nextReview - (Date.now() + 1 * DAY)) < 5000, '同日重复答对仍按 1 天安排')

  // 模拟昨天答对过 → 今天再对升到 Lv.2，间隔 2 天
  profile.saveProgress(id, { lastLevelDate: yesterday() })
  wordStore.markRight(id)
  p = profile.getProgress()[id]
  eq(p.learnLevel, 2, '隔天答对升到 Lv.2')
  ok(Math.abs(p.nextReview - (Date.now() + 2 * DAY)) < 5000, 'Lv.2 间隔 ≈ 2 天')

  // 逐级推进，检查 1/2/4/7/15/30/60 天
  const expectedDays = [3, 4, 5, 6, 7]
  for (const lv of expectedDays) {
    profile.saveProgress(id, { lastLevelDate: yesterday() })
    wordStore.markRight(id)
    p = profile.getProgress()[id]
    const days = { 3: 4, 4: 7, 5: 15, 6: 30, 7: 60 }[lv]
    eq(p.learnLevel, lv, `升到 Lv.${lv}`)
    ok(Math.abs(p.nextReview - (Date.now() + days * DAY)) < 5000, `Lv.${lv} 间隔 ≈ ${days} 天`)
  }

  profile.saveProgress(id, { lastLevelDate: yesterday() })
  wordStore.markRight(id)
  p = profile.getProgress()[id]
  eq(p.learnLevel, 7, '等级封顶 Lv.7')
  ok(Math.abs(p.nextReview - (Date.now() + 60 * DAY)) < 5000, '封顶后继续按 60 天滚动')
}

// -------------------------------------------------- 7. 模糊 / 不认识 / 错题本
section('7. 模糊、不认识与错题本')
reset()
{
  const { bookStore, wordStore } = await boot()
  wordStore.ensureDailyTask(bookStore.currentBookId)
  const target = wordStore.taskWords[0]
  const id = target.id

  wordStore.markHard(id)
  let p = profile.getProgress()[id]
  eq(p.learnLevel, 0, '模糊不提升等级')
  ok(Math.abs(p.nextReview - (Date.now() + 30 * 60000)) < 5000, '模糊 30 分钟后重现')
  eq(profile.getWrongIds(), [id], '模糊进错题本')
  eq(profile.getWrongCounts()[id].count, 1, '错误次数 +1')

  wordStore.markWrong(id)
  p = profile.getProgress()[id]
  eq(p.learnLevel, 0, '不认识等级归零')
  ok(Math.abs(p.nextReview - (Date.now() + 5 * 60000)) < 5000, '不认识 5 分钟后重现')
  eq(profile.getWrongCounts()[id].count, 2, '错误次数累加为 2')

  wordStore.markRight(id)
  eq(profile.getWrongIds(), [id], '答对一次还留在错题本（要跨天答对 2 次）')
  eq(profile.getWrongCounts()[id].passes, 1, '答对进度记 1 次')
  eq(profile.getWrongCounts()[id].count, 2, '错误次数保留')

  wordStore.markRight(id)
  eq(profile.getWrongCounts()[id].passes, 1, '同一天重复答对只算一次')

  // 把上次答对日期改成昨天，模拟第二天再答对一次
  {
    const key = profile.scopedKey('wrong_counts')
    const counts = JSON.parse(localStorage.getItem(key))
    counts[id].lastRightDate = profile.todayStr(new Date(Date.now() - DAY))
    localStorage.setItem(key, JSON.stringify(counts))
  }
  wordStore.markRight(id)
  eq(profile.getWrongIds(), [], '跨天答对 2 次后移出错题本')
  eq(profile.getWrongCounts()[id].count, 2, '移出错题本后错误次数保留')

  const wrongItem = wordStore.wrongWordList.find(w => w.id === id)
  eq(wrongItem, undefined, '错题列表不再含该词')

  wordStore.markWrong(id)
  const item2 = wordStore.wrongWordList.find(w => w.id === id)
  eq(item2.wrongCount, 3, '错题本显示累计错误次数')
  eq(item2.need, 2, '再次答错后需重新跨天答对 2 次')
  ok(item2.lastWrongAt > 0, '错题本显示最近错误时间')
}

// ---------------------------------------------------- 8. 三模式同一批词 & 顺序
section('8. 三种模式取词一致')
reset()
{
  const { bookStore, wordStore } = await boot()
  const bookId = bookStore.currentBookId
  wordStore.setShuffle(false)
  const task = wordStore.regenerateTask(bookId)
  const order = wordStore.taskWords.map(w => w.id)
  eq(order, task.ids, '不乱序时顺序 = 任务顺序')

  // 三个模式都是对 taskWords 做同样过滤后的结果（单词缺释义/拼写字段才剔除）
  const flash = wordStore.taskWords
  const quiz = wordStore.taskWords.filter(w => w.mean)
  const spelling = wordStore.taskWords.filter(w => w.word)
  eq(quiz.map(w => w.id), flash.map(w => w.id), '选择题取词 = 翻卡取词（默认词库都有释义）')
  eq(spelling.map(w => w.id), flash.map(w => w.id), '拼写取词 = 翻卡取词')
  eq(new Set(flash.map(w => w.mean)).size, flash.length, '任务内释义不重复（选择题不会出现同义选项）')

  wordStore.setShuffle(true)
  const a = wordStore.taskWords.map(w => w.id)
  const b = wordStore.taskWords.map(w => w.id)
  eq(a, b, '乱序在同一天内稳定（两次读取一致）')
  eq(a.slice().sort(), order.slice().sort(), '乱序不改变词的集合，只改顺序')
  ok(JSON.stringify(a) !== JSON.stringify(order), '乱序确实打乱了顺序')
  wordStore.setShuffle(false)
}

// ------------------------------------------------------- 9. 学习记录 / 连续天数
section('9. 学习记录与连续天数')
reset()
{
  profile.ensureDefaultStudent()
  eq(profile.trackStudy('w1'), 1, '首次记录返回 1')
  eq(profile.trackStudy('w1'), 1, '同一天同词只算一次')
  eq(profile.trackStudy('w2'), 2, '第二个词计数为 2')
  eq(profile.getRecords()[today()], 2, '按日期记录当天词数')

  const rec = {}
  for (let i = 0; i < 4; i++) rec[profile.todayStr(new Date(Date.now() - i * DAY))] = 5
  eq(profile.calcStreak(rec), 4, '连续 4 天')
  rec['2000-01-01'] = 3
  eq(profile.calcStreak(rec), 4, '断档不累计')
  eq(profile.calcStreak({}), 0, '无记录为 0')
  eq(profile.calcStreak({ '2000-01-01': 1 }), 0, '很久以前的学习不算当前连续')
  const onlyYesterday = {}
  onlyYesterday[profile.todayStr(new Date(Date.now() - DAY))] = 3
  eq(profile.calcStreak(onlyYesterday), 1, '昨天学过今天还没学，连续天数仍算 1')
}

// -------------------------------------------------------- 10. 分析与统计
section('10. 个性化分析 & 统计')
reset()
{
  const { bookStore, wordStore } = await boot()
  const bookId = bookStore.currentBookId
  const stats = useStatsStore()
  const name = profile.currentStudent()?.name || '未选择学生'
  await stats.loadStats(bookId)
  ok(stats.analysisReport.join('').includes(name), '分析中包含当前学生姓名', name)
  eq(stats.totalWords, wordStore.rawWords.length, '统计总词数 = 词本词数')

  // 学 10 词 → 掌握 10、掌握率 10/总
  for (const w of wordStore.rawWords.slice(0, 10)) wordStore.markRight(w.id)
  await stats.loadStats(bookId)
  eq(stats.learnedWords, 10, '已掌握 = 10')
  eq(stats.masteryRate, Math.round((10 / stats.totalWords) * 100), '掌握率计算正确')
  eq(stats.levelDistribution[1], 10, '等级分布 Lv.1 = 10')
  ok(stats.analysisReport.join('').includes('今天已学'), '分析包含今日学习进度')

  // 错词排序
  const w1 = wordStore.rawWords[20].id
  const w2 = wordStore.rawWords[21].id
  wordStore.markWrong(w1); wordStore.markWrong(w1); wordStore.markWrong(w2)
  await stats.loadStats(bookId)
  eq(stats.topWrongWords[0].id, w1, '高频错词按次数排序')
  ok(stats.analysisReport.join('').includes('错得最多'), '分析包含最高频错词')

  // 学生列表汇总
  const s = useStudentStore()
  const sum = s.summarize(profile.currentStudentId())
  eq(sum.learned, 10, '档案汇总已掌握 = 10')
  eq(sum.total, stats.totalWords, '档案汇总总词数一致')
  eq(sum.wrong, 2, '档案汇总错题 = 2')
}

// ------------------------------------------- 11. 响应式：今日任务完成数会更新
section('11. 今日任务完成数随手学更新（UI 计数器）')
reset()
{
  const { bookStore, wordStore } = await boot()
  wordStore.ensureDailyTask(bookStore.currentBookId)
  const before = wordStore.taskDoneCount
  eq(before, 0, '初始今日任务完成 0')
  wordStore.markRight(wordStore.taskWords[0].id)
  eq(wordStore.taskDoneCount, 1, '答对一词后今日任务完成数 +1')
  wordStore.markRight(wordStore.taskWords[1].id)
  eq(wordStore.taskDoneCount, 2, '再答对一词后 +1')
}

// ------------------------------------- 12. 响应式：再次进入统计页数据要刷新
section('12. 再次进入统计页数据刷新')
reset()
{
  const { bookStore, wordStore } = await boot()
  const bookId = bookStore.currentBookId
  const stats = useStatsStore()
  wordStore.ensureDailyTask(bookId)
  await stats.loadStats(bookId)
  const t0 = stats.todayUnique
  const rate0 = stats.taskDoneRate
  wordStore.markRight(wordStore.taskWords[0].id)
  wordStore.markRight(wordStore.taskWords[1].id)
  await stats.loadStats(bookId)
  eq(stats.todayUnique, t0 + 2, '重新 loadStats 后今日学习数刷新')
  ok(stats.taskDoneRate > rate0, '今日任务完成率刷新')
  eq(stats.streakDays, 1, '连续天数刷新为 1')
}

// -------------------------------------------------------------- 13. 边界
section('13. 边界与健壮性')
reset()
{
  profile.ensureDefaultStudent()
  ok(JSON.stringify(profile.getProgress()) === '{}', '无数据时进度为空对象')
  eq(profile.getWrongIds(), [], '无数据时错题为空数组')
  eq(profile.intervalMs(1), DAY, 'intervalMs(1) = 1 天')
  eq(profile.intervalMs(7), 60 * DAY, 'intervalMs(7) = 60 天')
  eq(profile.intervalMs(99), 60 * DAY, '超范围等级按 60 天')
  eq(profile.intervalMs(0), DAY, '等级 0 按 1 天')
  eq(profile.todayStr(new Date(2026, 0, 5)), '2026-01-05', '日期补零格式正确')
  eq(profile.scopedKey('progress', 'stu_x'), 'wr_stu_x_progress', '命名空间键格式正确')

  // 损坏的 localStorage 不应抛错
  localStorage.setItem(profile.scopedKey('progress'), '{坏掉的 json')
  eq(profile.getProgress(), {}, '损坏数据回退为空对象不崩溃')

  const { wordStore } = await boot()
  eq(wordStore.taskWords.length, 0, '没有任务时 taskWords 为空数组')
}

// ------------------------------------------- 14. 跨标签页并发（模拟另一个标签页写 localStorage）
section('14. 跨标签页：以后写入者为准，不丢更新')
reset()
{
  const { bookStore, wordStore } = await boot()
  const bookId = bookStore.currentBookId
  wordStore.ensureDailyTask(bookId)
  const localIds = [...wordStore.task.ids]
  ok(localIds.length === 40, '本页先生成 40 词任务', String(localIds.length))

  // 另一个标签页同时生成了今日任务（这里用顺序颠倒表示“另一份”）
  const otherTask = { date: today(), ids: [...localIds].reverse(), size: localIds.length, bookId }
  profile.saveTask(bookId, otherTask)
  wordStore.syncFromStorage()
  eq(wordStore.task.ids, otherTask.ids, '别的标签页写入今日任务后，本页收敛到存储里的那份')
  eq(wordStore.taskWords.map(w => w.id), otherTask.ids, 'taskWords 跟随收敛后的任务顺序')

  const cached = wordStore.ensureDailyTask(bookId)
  eq(cached.ids, otherTask.ids, '当日任务已存在时 ensureDailyTask 不再覆盖别的标签页写入')

  // 进度：别的标签页先答对一个词，本页再答对另一个词，两边都要在
  const [a, b, c] = otherTask.ids
  profile.saveProgress(a, { learnLevel: 2, nextReview: Date.now() + DAY })
  profile.trackStudy(a) // 另一个标签页的 markRight 会同时写进度和今日已学
  wordStore.markRight(b)
  const progress = profile.getProgress()
  eq(progress[a]?.learnLevel, 2, '别的标签页写的进度不被本页覆盖')
  ok(!!progress[b], '本页新答对的词也写入了进度')
  ok(!!progress[a] && !!progress[b], '两次写入并存，没有丢更新')

  // 今日已学：别的标签页学过 a，本页同步后应看到；再学 c 时不能丢掉 a
  wordStore.syncFromStorage()
  ok(wordStore.studiedIds.includes(a), '同步后能看到别的标签页今天学过的词')
  eq(wordStore.taskDoneCount, 2, '今日任务完成数按并集统计（a + b）')
  wordStore.markRight(c)
  const studied = profile.getTodayStudiedIds()
  ok([a, b, c].every(id => studied.includes(id)), '本页再学一词不会冲掉别的标签页的记录')
  eq(wordStore.taskDoneCount, 3, '完成数更新为 3')

  // 设置：别的标签页改了每日词数与乱序，本页同步跟随
  profile.saveSettings({ dailySize: 20, shuffle: true })
  wordStore.syncFromStorage()
  eq(wordStore.dailySize, 20, '同步后每日词数跟随别的标签页')
  eq(wordStore.shuffleMode, true, '同步后乱序开关跟随别的标签页')

  // 别的标签页留下的过期任务（不是今天）不应被当成今日任务
  profile.saveTask(bookId, { date: yesterday(), ids: [a], size: 1, bookId })
  wordStore.syncFromStorage()
  eq(wordStore.task, null, '同步到过期任务时清空内存里的今日任务')
}

// -------------------------------------------- 15. 干扰项难度、语境例句与鼓励语
section('15. 干扰项、语境例句与鼓励语')
reset()
{
  const { wordStore } = await boot()
  const pool = wordStore.wordList
  ok(pool.length > 300, `整个词库可供出题（${pool.length} 词）`)

  // 取一个释义较长的词做正确答案，抽 12 次，每次都要凑齐 3 个合格干扰项
  const correct = pool.find(w => w.mean && coreMean(w.mean).length >= 4) || pool[0]
  const correctPos = parsePos(correct.mean)
  let rounds = 0
  let posRounds = 0
  for (let i = 0; i < 12; i++) {
    const opts = pickDistractors(correct, pool, { count: 3 })
    if (opts.length !== 3) continue
    const all = [correct, ...opts]
    const cores = all.map(o => coreMean(o.mean))
    const wordsUniq = new Set(all.map(o => String(o.word).toLowerCase()))
    const meansUniq = new Set(cores)
    const overlap = cores.some(a => cores.some(b => a !== b && (a.includes(b) || b.includes(a))))
    if (wordsUniq.size === 4 && meansUniq.size === 4 && !overlap) rounds++
    if (correctPos.length && opts.some(o => parsePos(o.mean).some(p => correctPos.includes(p)))) posRounds++
  }
  eq(rounds, 12, '12 次抽题：4 个选项词不同、释义不同且互不包含')
  if (correctPos.length) {
    eq(posRounds, 12, `干扰项优先同词性（正确词词性 ${correctPos.join('/')}）`)
  }

  const opts = pickDistractors(correct, pool, { count: 3 })
  ok(opts.every(o => o.id !== correct.id), '干扰项不等于正确答案')
  ok(opts.every(o => o.mean), '干扰项都带释义（可安全展示）')
  eq(pickDistractors(correct, pool, { count: 3, recent: opts.map(o => coreMean(o.mean)) }).length, 3,
    '带上「最近出现过」清单也照样凑齐 3 个')

  // 完形填空要靠例句：2009 词本里能借到例句的约占三成，数量得够撑起一次练习
  const withSentence = wordStore.wordList.filter(w => w.sentence)
  ok(withSentence.length > 300, `中考词本里有例句的词够用完形（${withSentence.length} 词）`)
  ok(withSentence.every(w => w.sentence === sentenceFor(w.word) || w.sentence.length > 8), '例句要么自带要么来自例句库')
  eq(maskSentence('I want to study English.', 'study'), 'I want to ______ English.', '完形挖空：整词替换')
  eq(maskSentence('She studied hard last night.', 'study'), 'She ______ hard last night.', '完形挖空：变形按词干匹配')
  eq(maskSentence('No match here.', 'banana'), '', '句子里没有这个词时不硬挖')

  // 例句：688 词本自带例句，全部都有且各不相同
  const { wordStore: coreStore } = await boot('688')
  const noSentence = coreStore.rawWords.filter(w => !w.sentence || w.sentence.trim().length < 8)
  eq(noSentence.length, 0, `688 词本每个单词都有语境例句（共 ${coreStore.rawWords.length} 词）`)
  eq(new Set(coreStore.rawWords.map(w => w.sentence)).size, coreStore.rawWords.length, '例句各不相同，没有套模板')

  // 鼓励语
  ok(MAIN_ENCOURAGEMENT.includes('完成一天任务'), '主鼓励语是「完成一天任务」那句', MAIN_ENCOURAGEMENT)
  ok(EXTRA_ENCOURAGEMENTS.includes('棒棒哒！') && EXTRA_ENCOURAGEMENTS.includes('好棒！'), '附加语含「棒棒哒！」「好棒！」')
  ok(EXTRA_ENCOURAGEMENTS.includes(pickExtra('2026-01-01')), '附加语取自预设列表')
  eq(pickExtra('2026-01-01'), pickExtra('2026-01-01'), '同一天挑到的附加语固定不变')
  ok(encouragementLine('2026-01-01').includes(MAIN_ENCOURAGEMENT), '整句鼓励语包含主句')
}

// ------------------------------------------------------- 16. 按音标划分音节
section('16. 按音标划分音节')
reset()
{
  eq(splitSyllables('əˈkɒmplɪʃ'), ['ə', 'ˈkɒm', 'plɪʃ'], 'accomplish 切成 3 个音节')
  eq(syllableLine('ˈdɪkʃənri'), 'ˈdɪk·ʃən·ri', '音节之间用「·」连接')
  eq(stressedSyllable('ˈdɪkʃənri'), 0, '重音符所在音节下标正确')
  eq(stressedSyllable('əˈkɒmplɪʃ'), 1, '重音落在第二个音节')
  eq(splitSyllables(''), [], '空音标返回空数组')
  eq(splitSyllables('   '), [], '纯空格音标返回空数组')
  eq(splitSyllables('nʌt'), ['nʌt'], '单音节词不拆')
  eq(splitSyllables('streŋθ'), ['streŋθ'], '没有可拆辅音丛时不拆')

  const clean = s => String(s || '').replace(/[/[\]\s.,;:·\-–—()]/g, '')
  const bad = middleSchoolWords.filter(w => w.phonetic && clean(syllableLine(w.phonetic)) !== clean(w.phonetic))
  eq(bad.length, 0, `全库 ${middleSchoolWords.filter(w => w.phonetic).length} 条音标拼回后与原串一致`,
    bad.slice(0, 5).map(w => `${w.word}: ${w.phonetic} → ${syllableLine(w.phonetic)}`).join(' | '))
  const multi = middleSchoolWords.filter(w => w.phonetic && splitSyllables(w.phonetic).length > 1)
  ok(multi.length > 1000, `大多数词能拆成多音节（${multi.length} 词）`)
}

// -------------------------------------------------------- 17. 连对与评级
section('17. 连对称号与测试卷评级')
reset()
{
  eq(streakLabel(0), '', '0 连对没有称号')
  eq(streakLabel(2), '', '2 连对还没到激励线')
  eq(streakLabel(3), 'Good', '3 连对 Good')
  eq(streakLabel(4), 'Great', '4 连对 Great')
  eq(streakLabel(5), 'Brilliant', '5 连对 Brilliant')
  eq(streakLabel(6), 'Wonderful', '6 连对 Wonderful')
  eq(streakLabel(7), 'Fantastic', '7 连对 Fantastic')
  eq(streakLabel(8), 'Excellent', '8 连对 Excellent')
  eq(streakLabel(9), 'Perfect', '9 连对 Perfect')
  eq(streakLabel(12), 'Perfect', '超过 9 连对保持 Perfect')
  eq(STREAK_TIERS.map(t => t.at), [3, 4, 5, 6, 7, 8, 9], '激励档位从 3 连对起逐级递增')
  eq(streakTier(3), { at: 3, label: 'Good' }, 'streakTier 返回命中的档位')

  eq(EXAM_SIZE, 100, '测试卷 100 题')
  eq(examGrade(100).label, 'Excellent', '100 分 Excellent')
  eq(examGrade(95).label, 'Good', '95 分 Good')
  eq(examGrade(99).label, 'Good', '99 分 Good')
  eq(examGrade(90).label, 'Normal', '90 分 Normal')
  eq(examGrade(94).label, 'Normal', '94 分 Normal')
  eq(examGrade(89).label, 'Come on', '89 分 Come on')
  eq(examGrade(0).label, 'Come on', '0 分 Come on')
  eq(examGrade(120).score, 100, '超界分数夹到 100')
  ok(examGrade(100).tip.length > 4, '每个档位都带鼓励语')
}

// ------------------------------------------------------- 18. 测试卷抽词
section('18. 测试卷抽词')
reset()
{
  const { wordStore } = await boot()
  const list = wordStore.wordList
  const paper = pickExamWords(list, EXAM_SIZE)
  eq(paper.length, 100, '抽满 100 题')
  eq(new Set(paper.map(w => w.id)).size, 100, '100 题的词不重复')
  ok(paper.every(w => w.word && w.mean), '每道题都有词和释义')
  ok(paper.every(w => list.some(x => x.id === w.id)), '抽到的词都来自当前词本')
  eq(pickExamWords(list, 5).length, 5, '可以只抽 5 题')
  eq(pickExamWords(list.slice(0, 3), 100).length, 3, '词不够时有多少出多少')
  const shuffled = new Set(Array.from({ length: 5 }, () => pickExamWords(list, 100).map(w => w.id).join()))
  ok(shuffled.size > 1, '每次抽题顺序都不一样')
}

// ------------------------------------------------- 19. 词本完整性 & 只种一次
section('19. 中考词本完整性与种入幂等')
reset()
{
  ok(middleSchoolWords.length >= 2000, `docx 导入的词条数 ${middleSchoolWords.length}`)
  ok(middleSchoolWords.every(w => w.word && String(w.word).trim()), '每条都有单词')
  ok(middleSchoolWords.every(w => w.mean && String(w.mean).trim()), '每条都有中文释义')
  eq(new Set(middleSchoolWords.map(w => String(w.word).toLowerCase())).size, middleSchoolWords.length, '没有重复单词')
  const noPhonetic = middleSchoolWords.filter(w => !w.phonetic || !String(w.phonetic).trim())
  ok(noPhonetic.length < 20, `缺音标的词少于 20 条（实际 ${noPhonetic.length} 条）`,
    noPhonetic.slice(0, 5).map(w => w.word).join(','))
  ok(middleSchoolWords.filter(w => w.sentence && w.sentence.length > 8).length < 20,
    '种入的词条不带例句，交给例句库补')
}

reset()
{
  const { bookStore, wordStore } = await boot()
  const examBook = bookStore.bookList.find(b => b.name === EXAM_BOOK_NAME)
  ok(examBook, `新装默认词本叫「${EXAM_BOOK_NAME}」`)
  eq(wordStore.wordList.length, middleSchoolWords.length, '当前词本就是整份中考词表')
  eq(LocalStore.loadWords(examBook.id).length, middleSchoolWords.length, '词条按整份词表种入')

  // 再次加载词本不应该重复种入
  await bookStore.loadBooks()
  eq(LocalStore.loadWords(examBook.id).length, middleSchoolWords.length, '重复加载词本不会重复种入')
  eq(LocalStore.loadAllWords().filter(w => w.book_id === examBook.id).length, middleSchoolWords.length,
    '同一词本里没有重复词条')

  // 删掉一个词后再次加载，确认没有重复种入
  const first = LocalStore.loadWords(examBook.id)[0]
  LocalStore.deleteWord(first.id)
  eq(LocalStore.loadWords(examBook.id).length, middleSchoolWords.length - 1, '删词后数量减一')
  await bookStore.loadBooks()
  eq(LocalStore.loadWords(examBook.id).length, middleSchoolWords.length - 1,
    '种子词表只种一次，不会把用户删掉的词塞回来')
}

// ------------------------------------------------- 20. 2025 秋八上词本（PDF 导入）
section('20. 2025 秋八上英语单词表：完整性与可切换')
reset()
{
  ok(grade8Words.length >= 500, `PDF 导入的词条数 ${grade8Words.length}`)
  ok(grade8Words.every(w => w.word && String(w.word).trim()), '每条都有单词')
  ok(grade8Words.every(w => w.mean && String(w.mean).trim()), '每条都有中文释义')
  eq(new Set(grade8Words.map(w => String(w.word).toLowerCase())).size, grade8Words.length, '没有重复单词')
  ok(grade8Words.every(w => /^[A-Za-z]/.test(w.word)), '每条都以字母开头（没有把音标/页码当词头）',
    grade8Words.filter(w => !/^[A-Za-z]/.test(w.word)).slice(0, 5).map(w => w.word).join(','))
  const glued = grade8Words.filter(w => /(adj|adv|verb|noun|pron|prep|conj)$/.test(w.word))
  eq(glued.length, 0, `没有「单词+词性」粘连（${glued.slice(0, 5).map(w => w.word).join(',')}）`)
  const noPhonetic = grade8Words.filter(w => !w.phonetic || !String(w.phonetic).trim())
  ok(noPhonetic.length < grade8Words.length * 0.25,
    `缺音标的词不超过四分之一（实际 ${noPhonetic.length} 条）`,
    noPhonetic.slice(0, 5).map(w => w.word).join(','))
}

reset()
{
  const { bookStore, wordStore } = await boot(GRADE8_BOOK_NAME)
  const g8Book = bookStore.bookList.find(b => b.name === GRADE8_BOOK_NAME)
  ok(g8Book, `词本列表里有「${GRADE8_BOOK_NAME}」`)
  eq(bookStore.bookList.length, 3, `内置三本词本（${bookStore.bookList.map(b => b.name).join(' / ')}）`)
  eq(wordStore.wordList.length, grade8Words.length, '切到八上词本后词数就是整份词表')
  eq(LocalStore.loadWords(g8Book.id).length, grade8Words.length, '词条按整份词表种入')

  // 每天任务量可调，且上下限被夹在 5~200
  wordStore.setDailySize(30)
  eq(wordStore.dailySize, 30, '每日任务量能调到 30')
  wordStore.setDailySize(40)
  eq(wordStore.dailySize, 40, '每日任务量能调到 40')
  wordStore.setDailySize(999)
  eq(wordStore.dailySize, 200, '超出上限被夹到 200')
  wordStore.setDailySize(1)
  eq(wordStore.dailySize, 5, '低于下限被夹到 5')

  await bookStore.loadBooks()
  eq(LocalStore.loadWords(g8Book.id).length, grade8Words.length, '重复加载词本不会重复种入')
  const first = LocalStore.loadWords(g8Book.id)[0]
  LocalStore.deleteWord(first.id)
  await bookStore.loadBooks()
  eq(LocalStore.loadWords(g8Book.id).length, grade8Words.length - 1,
    '八上词表也只种一次，不会把用户删掉的词塞回来')
}

// ------------------------------------------------ 21. 今日单词表按单元分组
section('21. 今日单词表按单元分组')
{
  eq(unitLabel('3'), 'Unit 3', '单元号渲染成「Unit 3」')
  eq(unitLabel(3), 'Unit 3', '纯数字单元号也能渲染')
  eq(unitLabel(''), '未分单元', '空单元号归到「未分单元」')
  eq(unitLabel(undefined), '未分单元', '缺字段归到「未分单元」')

  const groups = groupByUnit([
    { id: 'a', unit: '3' },
    { id: 'b', unit: '' },
    { id: 'c', unit: '1' },
    { id: 'd', unit: '10' },
    { id: 'e', unit: '3' }
  ])
  eq(groups.map(g => g.unit), ['1', '3', '10', ''], '单元号按数字升序，未分单元排最后')
  eq(groups.map(g => g.label), ['Unit 1', 'Unit 3', 'Unit 10', '未分单元'], '每组带标题')
  eq(groups[1].rows.map(r => r.id), ['a', 'e'], '同一单元的词归到一组')
  eq(groups.map(g => g.rows.length), [1, 2, 1, 1], '每组带自己的词数')
  eq(new Set(groups.map(g => g.key)).size, groups.length, '分组 key 不重复')
  eq(groupByUnit([]), [], '空表返回空分组')
  eq(groupByUnit(undefined), [], '未传数据也不报错')

  // 单元切换：点哪个单元就看哪张表，不用从 Unit 1 往下翻
  eq(pickUnitGroup(groups, 'all'), groups, '选「全部」时所有单元表都在')
  eq(pickUnitGroup(groups, ''), groups, '没选单元时等于全部')
  eq(pickUnitGroup(groups, '3').map(g => g.label), ['Unit 3'], '选 Unit 3 就只拿 Unit 3 那张表')
  eq(pickUnitGroup(groups, '3')[0].rows.map(r => r.id), ['a', 'e'], '切过去的表里就是那个单元的词')
  eq(pickUnitGroup(groups, '10').map(g => g.label), ['Unit 10'], '高单元号也能直接切过去')
  eq(pickUnitGroup(groups, 'none').map(g => g.label), ['未分单元'], '「未分单元」也能单独切过去')
  eq(pickUnitGroup(groups, '99').length, groups.length, '选中不存在的单元就退回全部，不给空表')
  eq(pickUnitGroup([], '3'), [], '没有任何分组时切哪个单元都是空')

  const badUnit = grade8Words.filter(w => !/^[1-8]$/.test(String(w.unit || '')))
  eq(badUnit.length, 0, '八上每条词都带 Unit 1–8',
    badUnit.slice(0, 5).map(w => `${w.word}:${w.unit}`).join(','))
  eq([...new Set(grade8Words.map(w => String(w.unit)))].sort(),
    ['1', '2', '3', '4', '5', '6', '7', '8'], '八个单元都有词')
}

reset()
{
  const { bookStore, wordStore } = await boot(GRADE8_BOOK_NAME)
  eq(wordStore.wordList.filter(w => w.unit).length, grade8Words.length, '单元号从词库透传到 wordList')
  const task = wordStore.ensureDailyTask(bookStore.currentBookId)
  const rows = task.ids
    .map(id => wordStore.wordList.find(w => w.id === id))
    .filter(Boolean)
    .map(w => ({ unit: w.unit }))
  eq(rows.length, 40, '今日任务仍是 40 词')
  const taskGroups = groupByUnit(rows)
  ok(rows.every(r => r.unit), '八上的今日任务每词都带单元号（不会出现「未分单元」那张表）')
  ok(taskGroups.every(g => /^Unit [1-8]$/.test(g.label)), '每张表的标题都是「Unit N」',
    taskGroups.map(g => g.label).join(','))
  eq(taskGroups.reduce((n, g) => n + g.rows.length, 0), 40, '分组后词数合计不变（没有丢词）')
  // 整本书按单元分组 = 8 张表，合计仍是整份词表
  const allGroups = groupByUnit(wordStore.wordList)
  eq(allGroups.map(g => g.label), ['Unit 1', 'Unit 2', 'Unit 3', 'Unit 4', 'Unit 5', 'Unit 6', 'Unit 7', 'Unit 8'],
    '整份八上词表正好分成 8 张单元表')
  eq(allGroups.reduce((n, g) => n + g.rows.length, 0), grade8Words.length, '8 张表合计 = 整份词表词数')
  // 单元切换：整本书里直接跳到任意一个单元
  eq(allGroups.map(g => g.rows.length), [75, 62, 71, 68, 66, 59, 67, 70], '各单元词数')
  const unit5 = pickUnitGroup(allGroups, '5')
  eq(unit5.length, 1, '切到 Unit 5 只拿一张表')
  eq(unit5[0].label, 'Unit 5', '切过去的表标题是 Unit 5')
  eq(unit5[0].rows.length, 66, 'Unit 5 的 66 个词都在（不用从 Unit 1 翻下来）')
  eq(pickUnitGroup(allGroups, '8')[0].rows.length, 70, 'Unit 8 也能直接切过去')
}

// ------------------------------------------------- 22. 错词必现：每日任务
section('22. 错词必现：每日任务里优先复现')
reset()
{
  const { bookStore, wordStore } = await boot()
  const bookId = bookStore.currentBookId
  const wrongIds = wordStore.rawWords.slice(300, 305).map(w => w.id)
  wrongIds.forEach(id => wordStore.markWrong(id))

  const task = wordStore.ensureDailyTask(bookId, true)
  eq(task.ids.length, 40, '有错词时任务量仍是 40')
  ok(wrongIds.every(id => task.ids.includes(id)), '记过的错词都会在今日任务里再出现')
  ok(wrongIds.every(id => task.reviewIds.includes(id)), '错词占的是回顾名额')
  eq(task.reviewIds.slice(0, wrongIds.length).slice().sort(), wrongIds.slice().sort(),
    '错词排在回顾清单最前面（先复习错的）')
  const extra = wordStore.wrongWordList.filter(w => !wrongIds.includes(w.id))
  eq(extra.length, 0, '错题本里只有这 5 个词')
}

reset()
{
  const { bookStore, wordStore } = await boot()
  const bookId = bookStore.currentBookId
  const many = wordStore.rawWords.slice(400, 440).map(w => w.id)
  many.forEach(id => wordStore.markWrong(id))

  const task = wordStore.ensureDailyTask(bookId, true)
  eq(task.ids.length, 40, '错词很多时任务量仍是 40')
  eq(task.reviewIds.length, 16, '错词最多占四成（40 × 0.4 = 16）')
  ok(task.reviewIds.every(id => many.includes(id)), '这 16 个名额全给错词')
  const freshCount = task.ids.filter(id => !many.includes(id)).length
  eq(freshCount, 24, '剩下六成还是新词（不会被错词挤掉）')
}

// ------------------------------------------------- 23. 测试卷优先收录错词
section('23. 测试卷优先收录错词')
reset()
{
  const { wordStore } = await boot()
  const list = wordStore.wordList
  const priorityIds = list.slice(100, 108).map(w => w.id)

  const rounds = 10
  const papers = Array.from({ length: rounds }, () => pickExamWords(list, 20, Math.random, { priorityIds }))
  ok(papers.every(p => p.length === 20), '优先收错词时仍抽满 20 题')
  ok(papers.every(p => new Set(p.map(w => w.id)).size === 20), '20 题不重复')
  ok(papers.every(p => priorityIds.every(id => p.some(w => w.id === id))),
    `${rounds} 卷每卷都把 8 个错词考到`)
  ok(papers.every(p => p.every(w => w.word && w.mean)), '每道题都有词和释义')

  const tooMany = list.slice(0, 30).map(w => w.id)
  const p3 = pickExamWords(list, 10, Math.random, { priorityIds: tooMany })
  eq(p3.length, 10, '错词比题量还多时只出题量那么多')
  ok(p3.every(w => tooMany.includes(w.id)), '这 10 题全是错词')
  eq(pickExamWords(list, 20).length, 20, '不传错词清单时行为照旧')
}

reset()
{
  const { wordStore } = await boot()
  const ids = wordStore.rawWords.slice(500, 503).map(w => w.id)
  ids.forEach(id => wordStore.markWrong(id))
  const priorityIds = wordStore.wrongWordList.map(w => w.id)
  eq(priorityIds.slice().sort(), ids.slice().sort(), '错题本能直接当测试卷的优先清单')
  const paper = pickExamWords(wordStore.wordList, 30, Math.random, { priorityIds })
  ok(ids.every(id => paper.some(w => w.id === id)), '从错题本抽出的清单每卷都覆盖到')
}

// ------------------------------------------- 24. 学习范围：单元 / 分页
section('24. 学习范围：单元 / 分页')
reset()
{
  eq(unitKey(''), 'none', '空单元号归一成 none')
  eq(unitKey('   '), 'none', '纯空格也算没单元号')
  eq(unitKey(undefined), 'none', '缺字段算没单元号')
  eq(unitKey(null), 'none', 'null 算没单元号')
  eq(unitKey(' 5 '), '5', '单元号去空格')
  eq(unitKey(3), '3', '纯数字单元号转成字符串')
}

reset()
{
  const { bookStore, wordStore } = await boot(GRADE8_BOOK_NAME)
  wordStore.setShuffle(false)
  wordStore.setDailySize(40)
  wordStore.ensureDailyTask(bookStore.currentBookId)

  // 默认范围 = 今日任务，老 API 不受影响
  eq(wordStore.scope.type, 'task', '默认范围是今日任务')
  eq(wordStore.scopeLabel, '今日任务', '默认范围标签')
  eq(wordStore.scopeWords.map(w => w.id), wordStore.taskWords.map(w => w.id),
    '默认范围就是今日任务的那批词（顺序也一致）')
  eq(wordStore.scopeSize, wordStore.taskSize, '默认范围词数 = 任务词数')
  eq(wordStore.taskSize, 40, '每日 40 词时今日任务仍是 40 词')

  // 切到 Unit 5：整单元按每日任务量分页，标签只写单元名，不再标「第 1/2 批」
  const unit5Ids = wordStore.wordList.filter(w => unitKey(w.unit) === '5').map(w => w.id)
  wordStore.setScope({ type: 'unit', unit: '5' })
  eq(wordStore.scope.type, 'unit', '范围切到单元')
  eq(wordStore.scopeLabel, 'Unit 5', '单元标签就是 Unit 5，不带批次')
  eq(unit5Ids.length, 66, '八上 Unit 5 共 66 词')
  eq(wordStore.scopeUnitPageCount, 2, '每天 40 词 → Unit 5 分 2 页')
  eq(wordStore.scopeSize, 40, 'Unit 5 第 1 页 = 每日任务量 40 词')
  ok(wordStore.scopeWords.every(w => unitKey(w.unit) === '5'), '范围内每个词都属于 Unit 5',
    wordStore.scopeWords.filter(w => unitKey(w.unit) !== '5').slice(0, 3).map(w => w.word).join(','))
  eq(wordStore.scopeWords.map(w => w.id), unit5Ids.slice(0, 40), '第 1 页就是该单元词库顺序的前 40 词')
  eq(new Set(wordStore.scopeWords.map(w => w.id)).size, 40, '单元范围内没有重复词')
  ok(wordStore.scopeWords.map(w => w.id).join() !== wordStore.taskWords.map(w => w.id).join(),
    '单元范围不等于今日任务（抽查不会总从第一章开始）')

  // 完成数跟着范围算
  const taskIdSet = new Set(wordStore.task?.ids || [])
  const outside = wordStore.scopeWords.find(w => !taskIdSet.has(w.id))
  ok(!!outside, 'Unit 5 这一页里有今天任务之外的词')
  wordStore.markRight(outside.id)
  eq(wordStore.scopeDoneCount, 1, '单元范围内的完成数 +1')
  eq(wordStore.taskDoneCount, 0, '这个词不在今日任务里，任务完成数不变')

  // 未分单元的 key 也能单独切
  wordStore.setScope({ type: 'unit', unit: '  ' })
  eq(wordStore.scopeLabel, '未分单元', '空单元号切到「未分单元」')

  // 分页：整本按每日任务量切页
  wordStore.setScope({ type: 'unit', unit: '5' })
  wordStore.resetScope()
  eq(wordStore.scopeLabel, '今日任务', 'resetScope 回到今日任务')
  const size = wordStore.dailySize
  wordStore.setScope({ type: 'page', page: 1 })
  const p1 = wordStore.scopeWords.map(w => w.id)
  eq(p1.length, size, '第 1 页正好一页词')
  eq(p1, wordStore.wordList.slice(0, size).map(w => w.id), '第 1 页是词库开头那一批')
  eq(wordStore.scopeLabel, '第 1 页', '分页范围标签')
  wordStore.setScope({ type: 'page', page: 2 })
  const p2 = wordStore.scopeWords.map(w => w.id)
  eq(p2.length, size, '第 2 页也是一整页')
  eq(p2, wordStore.wordList.slice(size, size * 2).map(w => w.id), '第 2 页接着第 1 页往下排')
  eq(p2.filter(id => p1.includes(id)).length, 0, '第 1、2 页没有重复词')
  eq([...p1, ...p2], wordStore.wordList.slice(0, size * 2).map(w => w.id), '两页合起来是词库前两页')
  eq(wordStore.scopePageCount, Math.ceil(wordStore.wordList.length / size), '总页数按整本词数算')
  eq(wordStore.scopePage, 2, '当前页号跟着范围走')
  ok(wordStore.scopePageCount > 1, '整本词数多于一页（能往后翻）')

  // 越界与非法参数都夹回有效范围
  wordStore.setScope({ type: 'page', page: 999 })
  eq(wordStore.scopePage, wordStore.scopePageCount, '页码超过末页就停在末页')
  ok(wordStore.scopeSize > 0, '末页不是空页')
  wordStore.setScope({ type: 'page', page: 0 })
  eq(wordStore.scopePage, 1, '页码小于 1 就回到第 1 页')
  wordStore.setScope({ type: 'page' })
  eq(wordStore.scopePage, 1, '没给页码时默认第 1 页')
  wordStore.setScope({ type: 'nonsense' })
  eq(wordStore.scope.type, 'task', '未知范围退回今日任务')
  wordStore.setScope(null)
  eq(wordStore.scope.type, 'task', '空范围退回今日任务')

  // 乱序开着时，同一范围的词一个不少、顺序稳定
  wordStore.setShuffle(true)
  wordStore.setScope({ type: 'unit', unit: '5' })
  const shuffled = wordStore.scopeWords.map(w => w.id)
  eq(shuffled.length, 40, '乱序下 Unit 5 第 1 页还是 40 词')
  eq(new Set(shuffled).size, 40, '乱序下不重不漏')
  eq(wordStore.scopeWords.map(w => w.id), shuffled, '乱序下同一范围顺序固定（四种模式对得上）')
  wordStore.setScope({ type: 'unit', unit: '5', page: 2 })
  eq(wordStore.scopeWords.map(w => w.id), wordStore.wordsOfUnit('5', 2).map(w => w.id),
    '乱序下翻到第 2 页，词序同样固定')
  wordStore.resetScope()
  eq(wordStore.scopeWords.map(w => w.id).length, 40, '乱序下今日任务仍是当天那 40 词')
  wordStore.setShuffle(false)

  // 换词本：范围回到今日任务，不会拿着上一个词本的单元号
  wordStore.setScope({ type: 'unit', unit: '5' })
  const other = bookStore.bookList.find(b => b.name.includes('中考必背2000'))
  bookStore.selectBook(other.id)
  await wordStore.loadWords(other.id)
  eq(wordStore.scope.type, 'task', '换词本后范围重置为今日任务')

  // 无单元词本：单元号为空时拿整本，「未分单元」表就是全书
  ok(wordStore.wordList.every(w => !unitKey(w.unit) || unitKey(w.unit) === 'none'),
    '中考 2000 词没有单元号')
  wordStore.setScope({ type: 'unit', unit: '' })
  eq(wordStore.scopeLabel, '未分单元', '无单元词本只有「未分单元」一个范围')
  eq(wordStore.scopeSize, wordStore.wordList.length, '「未分单元」= 整本词数（能整本背）')
  wordStore.setScope({ type: 'page', page: 3 })
  eq(wordStore.scopeWords.length, wordStore.dailySize, '无单元词本第 3 页也是一整页')
  wordStore.setScope({ type: 'unit', unit: '' })
  eq(wordStore.wordsOfUnit('').length, wordStore.wordList.length, '无单元词本就是整本一个单元页')
  eq(wordStore.scopeUnitPageCount, 1, '无单元词本只有一页（翻页靠整本分页）')
  eq(wordStore.scopeSize, wordStore.wordList.length, '「未分单元」整本都能背')
}

// --------------------------------------- 25. 单元翻页：当天能多做，跨天接着来
section('25. 单元翻页：当天可以多看一页，第二天接着没背完的')
reset()
{
  const { bookStore, wordStore } = await boot(GRADE8_BOOK_NAME)
  const bookId = bookStore.currentBookId
  const all = wordStore.wordList.filter(w => unitKey(w.unit) === '5').map(w => w.id)

  wordStore.setShuffle(false)
  wordStore.setDailySize(40)
  wordStore.ensureDailyTask(bookId)
  wordStore.setScope({ type: 'unit', unit: '5' })

  eq(all.length, 66, '八上 Unit 5 共 66 词')
  eq(wordStore.scopeUnitPageCount, 2, '每天 40 词 → Unit 5 分 2 页')
  eq(wordStore.scopeUnitPage, 1, '没背过的单元从第 1 页开始')
  eq(wordStore.scopeSize, 40, '第 1 页 = 每日任务量 40 词')
  eq(wordStore.scopeLabel, 'Unit 5', '标签只写单元名，不写第几批')
  eq(wordStore.wordsOfUnit('5', 2).map(w => w.id), all.slice(40), '第 2 页是剩下的 26 词')

  // 想多做：点「下一页」立刻进第 2 页，不用等第二天
  wordStore.setScope({ type: 'unit', unit: '5', page: 2 })
  eq(wordStore.scopeUnitPage, 2, '点下一页当天就进第 2 页')
  eq(wordStore.scopeSize, 26, '第 2 页 26 词')
  eq(wordStore.scopeWords.map(w => w.id), all.slice(40), '第 2 页词序接着第 1 页，不重不漏')
  eq(wordStore.scopeLabel, 'Unit 5', '翻页后标签仍是 Unit 5')
  wordStore.setScope({ type: 'unit', unit: '5', page: 99 })
  eq(wordStore.scopeUnitPage, 2, '页号超过末页就停在末页')

  // 第 1 页没背完就重新进来：还落在第 1 页
  wordStore.setScope({ type: 'unit', unit: '5' })
  eq(wordStore.scopeUnitPage, 1, '第 1 页没背完，重进仍停在第 1 页')
  ok(!wordStore.scopeUnitStudied, '没背完的单元不算已背完')

  // 第 1 页背完：重进直接接第 2 页，背过的不重来
  all.slice(0, 40).forEach(id => wordStore.markRight(id))
  wordStore.setScope({ type: 'unit', unit: '5' })
  eq(wordStore.scopeUnitPage, 2, '第 1 页背完，重进落到第 2 页')
  eq(wordStore.scopeSize, 26, '落到第 2 页就是 26 词')

  // 整单元背完：停在最后一页，不要回绕到第 1 页
  all.slice(40).forEach(id => wordStore.markRight(id))
  wordStore.setScope({ type: 'unit', unit: '5' })
  eq(wordStore.scopeUnitPage, 2, '整单元背完停在最后一页')
  ok(wordStore.scopeUnitStudied, '整单元背完后 scopeUnitStudied 为真')
}

reset()
{
  const { bookStore, wordStore } = await boot(GRADE8_BOOK_NAME)
  const bookId = bookStore.currentBookId
  const all = wordStore.wordList.filter(w => unitKey(w.unit) === '5').map(w => w.id)

  wordStore.setShuffle(false)
  wordStore.setDailySize(20)
  wordStore.ensureDailyTask(bookId)
  wordStore.setScope({ type: 'unit', unit: '5' })
  eq(wordStore.scopeUnitPageCount, 4, '每天 20 词 → 66 词分 4 页')
  eq(wordStore.scopeUnitPage, 1, '从第 1 页开始')
  eq(wordStore.scopeSize, 20, '第 1 页 20 词')
  eq(wordStore.wordsOfUnit('5', 4).length, 6, '末页是剩下的 6 词')

  // 只背了这一页的前 12 个：重进还留在第 1 页
  all.slice(0, 12).forEach(id => wordStore.markRight(id))
  wordStore.setScope({ type: 'unit', unit: '5' })
  eq(wordStore.scopeUnitPage, 1, '这页没背完，重进还在第 1 页')
  eq(wordStore.scopeSize, 20, '还在第 1 页就是 20 词')

  // 每日任务量改了：页数跟着变，当前页夹回有效范围
  wordStore.setDailySize(40)
  eq(wordStore.scopeUnitPageCount, 2, '改成每天 40 词 → 2 页')
  eq(wordStore.scopeUnitPage, 1, '当前页夹在有效范围内')
  eq(wordStore.scopeSize, 40, '第 1 页跟着变成 40 词')

  // 整个单元背完：停在末页，不越界
  wordStore.setDailySize(20)
  all.forEach(id => wordStore.markRight(id))
  wordStore.setScope({ type: 'unit', unit: '5' })
  eq(wordStore.scopeUnitPage, 4, '整单元背完就停在最后一页')
  eq(wordStore.scopeUnitPageCount, 4, '页数仍是 4 页')
  eq(wordStore.scopeSize, 6, '最后一页是剩下的 6 词')
  eq(wordStore.scopeLabel, 'Unit 5', '末页标签还是 Unit 5')
}

section('26. 单元测试卷：整单元出题 + 成绩留档')
reset()
{
  const { bookStore } = await boot(GRADE8_BOOK_NAME)
  const bookId = bookStore.currentBookId
  const wordStore = useWordStore()
  const pool = unitExamPool(wordStore.wordList, '5')
  eq(pool.length, 66, 'Unit 5 单元卷整单元 66 词全出')
  ok(pool.every(w => unitKey(w.unit) === '5'), '单元卷只考本单元的词')
  eq(unitExamPool(wordStore.wordList, ' 5 ').length, 66, '单元号带空格也能匹配')
  eq(unitExamPool(wordStore.wordList, '').length, 0, '八上词本没有未分单元的词')
  eq(unitExamPool([], '5').length, 0, '空词本出不了单元卷')
  eq(unitExamPool([...pool, { id: 'x', word: 'bad', mean: '' }, { id: 'y', word: '', mean: '无' }], '5').length, 66,
    '缺单词或缺释义的词不进卷子')
  eq(examGrade((66 / 66) * 100, 66).label, 'Excellent', '66/66 满分 → Excellent')
  ok(examGrade(100, 66).tip.includes('66'), '满分提示写出单元词数')
  eq(examGrade((63 / 66) * 100, 66).label, 'Good', '63/66 → Good')
  eq(examGrade((60 / 66) * 100, 66).label, 'Normal', '60/66 → Normal')
  eq(examGrade((59 / 66) * 100, 66).label, 'Come on', '59/66 → Come on')
  eq(profile.getUnitExams(), {}, '一开始没有单元成绩')
  const first = profile.saveUnitExam(bookId, '5', { score: 52, total: 66 })
  eq([first.score, first.total, first.best], [52, 66, 52], '记下这次分数与满分')
  profile.saveUnitExam(bookId, '5', { score: 40, total: 66 })
  eq(profile.getUnitExams()[bookId]['5'].score, 40, '再考一次覆盖最近成绩')
  eq(profile.getUnitExams()[bookId]['5'].best, 52, '最好成绩不被低分覆盖')
  eq(profile.saveUnitExam(bookId, '5', { score: 66, total: 66 }).best, 66, '考满分刷新最好成绩')
  profile.saveUnitExam(bookId, '6', { score: 30, total: 59 })
  eq(Object.keys(profile.getUnitExams()[bookId]).sort(), ['5', '6'], '不同单元分开记')
}

console.log(`\n===== 逻辑自测结果：${pass} 通过，${fails.length} 失败 =====`)
if (fails.length) {
  fails.forEach((f, i) => console.log(`  失败 ${i + 1}. ${f}`))
  process.exitCode = 1
}
