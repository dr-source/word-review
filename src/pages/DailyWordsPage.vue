<template>
  <div class="daily-words-page">
    <div class="page-head">
      <div class="head-text">
        <h2 class="page-title">今日单词表</h2>
        <p class="page-sub">
          {{ today }} · {{ viewSub }}
        </p>
      </div>
      <div class="head-actions">
        <el-button size="small" class="go-study" @click="goStudy">{{ studyLabel }}</el-button>
        <el-button size="small" type="primary" class="go-exam" @click="router.push('/exam')">100 词测试卷</el-button>
      </div>
    </div>

    <div v-if="unitTabs.length > 1" class="unit-tabs">
      <button
        v-for="t in unitTabs"
        :key="t.key"
        type="button"
        class="unit-tab"
        :class="{ active: activeUnit === t.key }"
        :data-unit="t.key"
        @click="pickUnit(t.key)"
      >
        <span class="unit-tab-name">{{ t.label }}</span>
        <span class="unit-tab-count">{{ t.count }}</span>
      </button>
    </div>

    <!-- 选中单元：按每日任务量一页一页看，想多背就点下一页，不用等第二天 -->
    <div v-if="unitGroup" class="page-pager unit-pager">
      <button
        type="button"
        class="pager-btn unit-prev"
        :disabled="unitPage <= 1"
        @click="prevUnitPage"
      >
        ◀ 上一页
      </button>
      <span class="pager-text unit-pager-text">{{ unitPagerText }}</span>
      <button
        type="button"
        class="pager-btn unit-next"
        :disabled="unitPage >= unitPageCount"
        @click="nextUnitPage"
      >
        下一页 ▶
      </button>
      <button type="button" class="pager-btn go-page" @click="goStudy">{{ activeUnitLabel }}</button>
      <button type="button" class="pager-btn pager-exam" @click="goUnitExam(unitGroup.unit)">
        📄 单元测试
      </button>
    </div>

    <!-- 没有单元的词本（中考高频 688 / 2000）：整本按每日任务量分页，可以往后翻着背 -->
    <div v-if="unitTabs.length <= 1 && wordStore.wordList.length" class="page-pager">
      <button
        type="button"
        class="pager-chip"
        :class="{ active: !activePage }"
        @click="activePage = 0"
      >
        今日任务
      </button>
      <button type="button" class="pager-btn" :disabled="!activePage" @click="prevPage">◀ 上一页</button>
      <span class="pager-text">{{ pagerText }}</span>
      <button
        type="button"
        class="pager-btn"
        :disabled="activePage >= pageCount"
        @click="nextPage"
      >
        下一页 ▶
      </button>
      <button v-if="activePage" type="button" class="pager-btn go-page" @click="goStudy">背记本页</button>
    </div>

    <div class="table-wrap">
      <template v-if="visibleGroups.length">
        <div v-for="g in visibleGroups" :key="g.key" class="unit-block">
          <div class="unit-head">
            <span class="unit-title">{{ g.label }}</span>
            <span class="unit-count">{{ g.total || g.rows.length }} 词</span>
            <span v-if="examScoreOf(g.key)" class="unit-score">
              上次 {{ examScoreOf(g.key).score }}/{{ examScoreOf(g.key).total }}
            </span>
            <div class="unit-actions" v-if="unitTabs.length > 1">
              <el-button type="primary" size="small" class="unit-exam" @click="goUnitExam(g.unit)">📄 单元测试</el-button>
              <el-button v-if="activeUnit !== 'today'" size="small" class="unit-study" @click="goStudy">{{ activeUnitLabel }}</el-button>
            </div>
          </div>
          <p v-if="activeUnit !== 'today' && unitDone[g.key] && g.rows.length" class="unit-done-tip">
            本单元已背完，去做张单元测试卷看看掌握情况。
          </p>
          <el-table
            :key="tableKey(g)"
            :data="g.rows"
            stripe
            border
            size="small"
            style="width: 100%"
          >
            <el-table-column type="index" label="#" width="52" align="center" />
            <el-table-column label="单词" min-width="130">
              <template #default="{ row }">
                <div class="cell-word-row">
                  <span class="cell-word">{{ row.word }}</span>
                  <el-tag v-if="row.today && !isTodayView" size="small" class="tag-today">今日</el-tag>
                  <el-tag v-if="row.review" size="small" type="warning">回顾</el-tag>
                  <el-tag v-if="row.wrong" size="small" type="danger" class="tag-wrong">错词复现</el-tag>
                </div>
              </template>
            </el-table-column>
            <el-table-column label="音标" min-width="130">
              <template #default="{ row }">{{ row.phonetic || '—' }}</template>
            </el-table-column>
            <el-table-column label="音节" min-width="130">
              <template #default="{ row }">{{ row.syllable || '—' }}</template>
            </el-table-column>
            <el-table-column label="词性 · 释义" min-width="230">
              <template #default="{ row }">{{ row.mean }}</template>
            </el-table-column>
            <el-table-column label="例句" min-width="240">
              <template #default="{ row }">
                <span class="cell-sentence">{{ row.sentence || '—' }}</span>
              </template>
            </el-table-column>
            <el-table-column label="发音" width="70" align="center">
              <template #default="{ row }">
                <el-button size="small" text class="cell-speak" @click="speak(row.word)">🔊</el-button>
              </template>
            </el-table-column>
          </el-table>
          <!-- 表尾再放一条翻页条：一页 30 词要往下滚，滚到底也能直接翻、直接做单元卷 -->
          <div v-if="unitGroup" class="page-pager unit-pager unit-pager-bottom">
            <template v-if="unitPageCount > 1">
              <button
                type="button"
                class="pager-btn unit-prev-bottom"
                :disabled="unitPage <= 1"
                @click="prevUnitPage"
              >
                ◀ 上一页
              </button>
              <span class="pager-text">{{ unitPagerText }}</span>
              <button
                type="button"
                class="pager-btn unit-next-bottom"
                :disabled="unitPage >= unitPageCount"
                @click="nextUnitPage"
              >
                下一页 ▶
              </button>
            </template>
            <button
              type="button"
              class="pager-btn pager-exam pager-exam-bottom"
              @click="goUnitExam(unitGroup.unit)"
            >
              📄 {{ unitGroup.label }} 测试卷（{{ unitTotal }} 词）
            </button>
          </div>
        </div>
      </template>
      <el-empty v-else description="今天还没有单词，先到「开始背诵」生成任务" />
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useBookStore } from '../stores/bookStore'
import { useWordStore } from '../stores/wordStore'
import { useSpeech } from '../composables/useSpeech'
import { syllableLine, splitSyllables } from '../utils/syllable'
import { sentenceFor } from '../utils/sentences'
import { getUnitExams, todayStr } from '../utils/profile'
import { groupByUnit, unitKey } from '../utils/units'

const router = useRouter()
const route = useRoute()
const bookStore = useBookStore()
const wordStore = useWordStore()
const { speak } = useSpeech()

const today = todayStr()

const taskIds = computed(() => new Set(wordStore.task?.ids || []))
const reviewIds = computed(() => new Set(wordStore.task?.reviewIds || []))

/** 一条表行：今日任务和整本列表共用同一种形状，标签靠 today/review/wrong 区分 */
function buildRow(w) {
  return {
    id: w.id,
    word: w.word,
    phonetic: w.phonetic || '',
    mean: w.mean || '',
    // 没有例句就是空，翻卡/完形按句子的方式统一兜底
    sentence: w.sentence || sentenceFor(w.word) || '',
    // 一个音节就不用切开，免得看着像没切
    syllable: splitSyllables(w.phonetic).length > 1 ? syllableLine(w.phonetic) : '',
    unit: w.unit || '',
    today: taskIds.value.has(w.id),
    review: reviewIds.value.has(w.id),
    wrong: !!w.wrong
  }
}

/** 今天这批词 */
const todayRows = computed(() => wordStore.taskWords.map(buildRow))
/** 整本书的全部词：切到某个单元时能直接看到该单元的所有单词，而不只是今天排到的 */
const bookRows = computed(() => wordStore.wordList.map(buildRow))

/** 按单元分表展示；没有单元号的词本退化成一张「未分单元」表 */
const todayGroups = computed(() => groupByUnit(todayRows.value))
const bookGroups = computed(() => groupByUnit(bookRows.value))

/** 单元切换：'today' 看今天的任务，其余是整本书某个单元，点了就只看那一张表 */
const activeUnit = ref('today')
/** 各单元上次的测试成绩：{ [单元 key]: { score, total, best } } */
const unitExams = ref({})
function refreshUnitExams() {
  const bookId = bookStore.currentBookId
  unitExams.value = bookId ? (getUnitExams()[bookId] || {}) : {}
}
function examScoreOf(key) {
  return unitExams.value[key] || null
}
/** 整本词里该单元是否全背过：背完就提示去做单元测试卷 */
const unitDone = computed(() => {
  const map = {}
  for (const w of wordStore.wordList) {
    const key = unitKey(w.unit)
    const studied = (w.learnLevel || 0) > 0 || (w.nextReview || 0) > 0
    map[key] = (map[key] === undefined || map[key]) && studied
  }
  return map
})
/** 无单元词本的页码：0 = 今日任务，>0 = 整本第几页（每页 dailySize 词） */
const activePage = ref(0)
/** 单元视图的页码：从 1 开始，每页 dailySize 词，想多背就往后翻 */
const unitPage = ref(1)
const unitTabs = computed(() => (
  bookGroups.value.length > 1
    ? [
        { key: 'today', label: '今日任务', count: todayRows.value.length },
        ...bookGroups.value.map(g => ({ key: g.key, label: g.label, count: g.rows.length }))
      ]
    : []
))

const pageCount = computed(() => Math.max(
  1,
  Math.ceil(wordStore.wordList.length / Math.max(1, wordStore.dailySize))
))
const pageRows = computed(() => {
  const p = activePage.value
  if (!p) return []
  const size = Math.max(1, wordStore.dailySize)
  return wordStore.wordList.slice((p - 1) * size, p * size).map(buildRow)
})
const isTodayView = computed(() => activeUnit.value === 'today' && !activePage.value)

/** 选中单元的那一组词（今日任务视图下为 null） */
const unitGroup = computed(() => {
  if (activeUnit.value === 'today' || activePage.value) return null
  return bookGroups.value.find(g => g.key === activeUnit.value) || null
})
const unitTotal = computed(() => (unitGroup.value ? unitGroup.value.rows.length : 0))
const unitPageCount = computed(() => Math.max(
  1,
  Math.ceil(unitTotal.value / Math.max(1, wordStore.dailySize))
))
/** 本页要列的词：整单元切成每页 dailySize 词 */
const unitPageRows = computed(() => {
  if (!unitGroup.value) return []
  const size = Math.max(1, wordStore.dailySize)
  const start = (unitPage.value - 1) * size
  return unitGroup.value.rows.slice(start, start + size)
})
const unitPagerText = computed(
  () => `第 ${unitPage.value} / ${unitPageCount.value} 页 · ${unitPageRows.value.length} 词（每页 ${wordStore.dailySize} 词）`
)

const visibleGroups = computed(() => {
  if (activePage.value) {
    return [{ key: 'page', label: `第 ${activePage.value} 页`, rows: pageRows.value }]
  }
  if (activeUnit.value === 'today') return todayGroups.value
  // 选中某个单元：按每日任务量一页一页看，表头仍写整单元词数
  const g = unitGroup.value
  if (!g) return []
  return [{ ...g, rows: unitPageRows.value, total: g.rows.length }]
})

/** 单元视图的按钮文案：一页一页背就说「背记本页」 */
const activeUnitLabel = computed(() => (unitPageCount.value > 1 ? '背记本页' : '背记本单元'))

const pagerText = computed(() => {
  if (!activePage.value) {
    return `整本 ${wordStore.wordList.length} 词（每页 ${wordStore.dailySize} 词）`
  }
  return `第 ${activePage.value} / ${pageCount.value} 页 · ${pageRows.value.length} 词`
})

const studyLabel = computed(() => {
  if (activePage.value) return '背记本页'
  if (activeUnit.value !== 'today') return activeUnitLabel.value
  return '去背记'
})

/** 当前视图对应的背记范围 query，点「去背记」时带到 /study */
function scopeQuery() {
  if (activePage.value) return { page: String(activePage.value) }
  if (activeUnit.value !== 'today') return { unit: activeUnit.value, page: String(unitPage.value) }
  return {}
}

function goStudy() {
  router.push({ path: '/study', query: scopeQuery() })
}

/** el-table 就地换 data 会留下上一页的标签节点，切范围时整表重建最省事 */
function tableKey(g) {
  return `${g.key}-${activePage.value || activeUnit.value}-${unitPage.value}`
}

function pickUnit(key) {
  activePage.value = 0
  activeUnit.value = key
  unitPage.value = 1
}

function prevPage() {
  if (activePage.value <= 1) { activePage.value = 0; return }
  activePage.value -= 1
}

function nextPage() {
  if (activePage.value >= pageCount.value) return
  activePage.value += 1
}

function prevUnitPage() {
  if (unitPage.value <= 1) return
  unitPage.value -= 1
}

function nextUnitPage() {
  if (unitPage.value >= unitPageCount.value) return
  unitPage.value += 1
}

/** 非「今日任务」时，副标题要说明：这是整本书该单元的词，现在看到第几页 */
const viewSub = computed(() => {
  if (activePage.value) {
    return `第 ${activePage.value} / ${pageCount.value} 页 · ${pageRows.value.length} 词（每页 ${wordStore.dailySize} 词）`
  }
  if (activeUnit.value === 'today' || !visibleGroups.value.length) {
    return `共 ${todayRows.value.length} 词（每天 ${wordStore.dailySize} 词，可在「开始背诵」里调整）`
  }
  const g = visibleGroups.value[0]
  const hit = (unitGroup.value?.rows || g.rows).filter(r => r.today).length
  const pageText = unitPageCount.value > 1 ? ` · 第 ${unitPage.value} / ${unitPageCount.value} 页` : ''
  return `${g.label} · 整本 ${g.total || g.rows.length} 词${pageText}（每页 ${wordStore.dailySize} 词${hit ? `，今天任务含 ${hit} 词` : ''}）`
})

/** 单元测试卷：带上单元号，测试卷页面按整个单元出题 */
function goUnitExam(unit) {
  router.push({ path: '/exam', query: { unit: unit || 'none' } })
}

// 换词本后整本书的单元变了，原来选中的单元可能不存在了，退回「今日任务」
watch(bookGroups, list => {
  if (activeUnit.value !== 'today' && !list.some(g => g.key === activeUnit.value)) {
    activeUnit.value = 'today'
  }
})
watch(() => bookStore.currentBookId, () => {
  activeUnit.value = 'today'
  activePage.value = 0
  unitPage.value = 1
  refreshUnitExams()
})
// 每日任务量改了或换词本，页码可能超出范围，夹回来
watch([pageCount, () => wordStore.wordList.length], () => {
  if (activePage.value > pageCount.value) activePage.value = pageCount.value
})
watch(unitPageCount, () => {
  if (unitPage.value > unitPageCount.value) unitPage.value = unitPageCount.value
  if (unitPage.value < 1) unitPage.value = 1
})

onMounted(async () => {
  if (!bookStore.bookList.length) await bookStore.loadBooks()
  if (!bookStore.currentBookId && bookStore.bookList.length) {
    bookStore.selectBook(bookStore.bookList[0].id)
  }
  if (bookStore.currentBookId) {
    await wordStore.loadWords(bookStore.currentBookId)
    wordStore.ensureDailyTask(bookStore.currentBookId)
  }
  refreshUnitExams()
  // 从背记页带过来的范围（/daily-words?unit=5&page=2、?page=2）直接定位到对应的表。
  // unit 优先：单元视图下的 page 是该单元的第几页，不是整本翻页的页号。
  const q = route.query
  if (q.unit !== undefined && q.unit !== null) {
    const key = String(q.unit)
    activeUnit.value = bookGroups.value.some(g => g.key === key) ? key : 'today'
    if (activeUnit.value !== 'today' && q.page !== undefined && q.page !== null) {
      unitPage.value = Math.min(
        unitPageCount.value,
        Math.max(1, Math.round(Number(q.page) || 1))
      )
    }
  } else if (q.page !== undefined && q.page !== null) {
    activePage.value = Math.min(pageCount.value, Math.max(1, Math.round(Number(q.page) || 1)))
  }
})
</script>

<style scoped>
.daily-words-page { max-width: 1100px; margin: 0 auto; }
.page-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.page-title { font-size: 20px; font-weight: 700; color: var(--color-text); }
.page-sub { margin-top: 4px; font-size: 12px; color: var(--color-text-muted); }
.head-actions { display: flex; gap: 8px; }
.unit-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 10px;
}
.unit-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: white;
  color: var(--color-text-secondary);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: color .15s, border-color .15s, background .15s;
}
.unit-tab:hover { border-color: var(--color-primary); color: var(--color-primary); }
.unit-tab.active {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: white;
}
.unit-tab-count {
  font-size: 11px;
  font-weight: 600;
  color: var(--color-text-muted);
}
.unit-tab.active .unit-tab-count { color: rgba(255, 255, 255, .85); }
/* 无单元词本的整本翻页条 */
.page-pager {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 10px;
}
.pager-chip,
.pager-btn {
  display: inline-flex;
  align-items: center;
  padding: 6px 12px;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  background: white;
  color: var(--color-text-secondary);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.pager-chip.active {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: white;
}
.pager-btn:hover:not(:disabled) { border-color: var(--color-primary); color: var(--color-primary); }
.pager-btn:disabled { opacity: .45; cursor: default; }
.pager-text { font-size: 12px; color: var(--color-text-muted); }
/* 单元视图的翻页条：页数说明要一眼看清，单元测试入口要实心抓眼 */
.unit-pager .pager-text { color: var(--color-text-secondary); font-weight: 600; }
.unit-pager .pager-exam {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: white;
}
.unit-pager .pager-exam:hover:not(:disabled) { color: white; filter: brightness(1.06); }
.unit-pager-bottom { margin: 8px 0 4px 10px; }
.unit-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 6px;
}
.unit-actions :deep(.el-button + .el-button) { margin-left: 0; }
.unit-score { font-size: 12px; color: var(--color-primary); font-weight: 600; }
.unit-done-tip {
  margin: 0 10px 6px;
  padding: 6px 10px;
  border-radius: var(--radius-md);
  background: rgba(74, 108, 247, .08);
  color: var(--color-text-secondary);
  font-size: 12px;
}
.table-wrap {
  background: white;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  padding: 4px;
  overflow-x: auto;
}
.cell-word-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.cell-word { font-size: 15px; font-weight: 700; color: var(--color-text); }
.unit-block + .unit-block { margin-top: 14px; }
.unit-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 8px 10px 6px;
}
.unit-title { font-size: 15px; font-weight: 700; color: var(--color-text); }
.unit-count { font-size: 12px; color: var(--color-text-muted); }
.tag-wrong { margin-left: 0; }
.tag-today {
  border-style: dashed;
}
.cell-sentence { font-size: 12px; color: var(--color-text-secondary); font-style: italic; line-height: 1.5; }
.cell-speak { font-size: 16px; }
@media (max-width: 640px) {
  .page-head { flex-direction: column; align-items: stretch; }
  .head-actions { justify-content: flex-end; }
  .unit-tabs { flex-wrap: nowrap; overflow-x: auto; padding-bottom: 4px; }
  .unit-tab { flex: 0 0 auto; }
}
</style>
