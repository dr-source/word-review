<template>
  <div class="study-page">
    <!-- 当前学生 + 今日任务 -->
    <div class="student-bar">
      <div class="student-info">
        <span class="student-label">学生：</span>
        <strong class="student-name">{{ studentStore.currentName }}</strong>
        <el-tag size="small" type="info">{{ wordStore.scopeLabel }} {{ wordStore.scopeDoneCount }}/{{ wordStore.scopeSize }} 词</el-tag>
        <el-tag v-if="wordStore.shuffleMode" size="small" type="warning">乱序</el-tag>
      </div>
      <el-button size="small" text @click="router.push('/students')">切换学生</el-button>
    </div>

    <!-- 模式选择 -->
    <div class="mode-selector">
      <el-radio-group v-model="studyMode" size="small">
        <el-radio-button value="flashcard">📇 翻卡</el-radio-button>
        <el-radio-button value="quiz">📝 选择</el-radio-button>
        <el-radio-button value="spelling">✏️ 拼写</el-radio-button>
        <el-radio-button value="cloze">🧩 完形</el-radio-button>
      </el-radio-group>

      <el-button
        v-if="bookStore.bookList.length > 0"
        size="small"
        text
        @click="showBookSelector = true"
      >
        📚 {{ bookStore.currentBook.name || '选择词本' }}
      </el-button>
    </div>

    <!-- 学习范围：按单元切，或者整本按页翻；四种模式都跟着这个范围走 -->
    <div v-if="bookStore.currentBookId" class="scope-bar">
      <template v-if="unitGroups.length > 1">
        <button
          class="scope-tab"
          :class="{ active: wordStore.scope?.type === 'task' }"
          data-scope="today"
          @click="pickScope({ type: 'task' })"
        >
          今日任务
        </button>
        <button
          v-for="g in unitGroups"
          :key="g.key"
          class="scope-tab"
          :class="{ active: wordStore.scope?.type === 'unit' && scopeUnitKey === g.key }"
          :data-scope="g.key"
          :data-batch="batches[g.key]?.count > 1 ? batches[g.key].batch : null"
          @click="pickScope({ type: 'unit', unit: g.unit })"
        >
          {{ g.label }}<template v-if="batches[g.key]?.count > 1"> · 第 {{ batches[g.key].batch }}/{{ batches[g.key].count }} 批</template><span class="scope-count">{{ batches[g.key]?.batchSize ?? g.rows.length }}</span>
        </button>
      </template>
      <template v-else>
        <button
          class="scope-tab"
          :class="{ active: !currentPage }"
          data-scope="today"
          @click="pickScope({ type: 'task' })"
        >
          今日任务
        </button>
        <button class="scope-tab pager-btn" :disabled="!currentPage" @click="prevPage">◀ 上一页</button>
        <span class="scope-page">{{ pagerText }}</span>
        <button
          class="scope-tab pager-btn"
          :disabled="currentPage >= wordStore.scopePageCount"
          @click="nextPage"
        >
          下一页 ▶
        </button>
      </template>
    </div>
    <p v-if="wordStore.scopeBatch" class="scope-note">{{ scopeNote }}</p>

    <!-- 每日任务设置：四种模式共用同一批词 -->
    <el-card class="task-settings" shadow="never">
      <div class="task-row">
        <div class="task-item">
          <span class="task-label">每日任务量</span>
          <el-input-number
            :model-value="wordStore.dailySize"
            :min="5"
            :max="200"
            :step="1"
            size="small"
            @change="applyDailySize"
          />
          <span class="task-unit">词</span>
        </div>
        <div class="task-item shuffle-item">
          <span class="task-label">乱序抽查</span>
          <el-switch
            class="shuffle-switch"
            :model-value="wordStore.shuffleMode"
            inline-prompt
            active-text="已开"
            inactive-text="已关"
            @update:model-value="toggleShuffle"
          />
        </div>
        <div class="task-item shuffle-item">
          <span class="task-label">拼读音效</span>
          <el-switch
            class="shuffle-switch sound-switch"
            :model-value="soundOn"
            inline-prompt
            active-text="开"
            inactive-text="关"
            @update:model-value="toggleSound"
          />
        </div>
        <el-button size="small" @click="regenerate">重新生成今日任务</el-button>
      </div>
      <p class="task-tip">
        四种模式背的是同一个范围（今日任务 / 所选单元 / 所选页），顺序也一致；开启乱序后当天顺序固定，四种模式仍然对得上。
      </p>
    </el-card>

    <!-- 翻卡模式 -->
    <FlashcardMode
      v-if="studyMode === 'flashcard' && bookStore.currentBookId"
      :key="'flashcard-' + bookStore.currentBookId + '-' + taskKey"
      :book-id="bookStore.currentBookId"
    />

    <!-- 选择题模式 -->
    <QuizMode
      v-if="studyMode === 'quiz' && bookStore.currentBookId"
      :key="'quiz-' + bookStore.currentBookId + '-' + taskKey"
      :book-id="bookStore.currentBookId"
      @done="studyMode = 'flashcard'"
    />

    <!-- 拼写模式 -->
    <SpellingMode
      v-if="studyMode === 'spelling' && bookStore.currentBookId"
      :key="'spelling-' + bookStore.currentBookId + '-' + taskKey"
      :book-id="bookStore.currentBookId"
      @done="studyMode = 'flashcard'"
    />

    <!-- 完形填空：随机挖空，一般抽昨天/今天见过的词与易混淆词 -->
    <ClozeMode
      v-if="studyMode === 'cloze' && bookStore.currentBookId"
      :key="'cloze-' + bookStore.currentBookId + '-' + taskKey"
      :book-id="bookStore.currentBookId"
      @done="studyMode = 'flashcard'"
    />

    <el-empty v-if="!bookStore.currentBookId" description="请先选择词本">
      <el-button type="primary" @click="showBookSelector = true">选择词本</el-button>
    </el-empty>

    <!-- 每天背的这批词单独一页做成表格（带中文、音标、音节） -->
    <div v-if="bookStore.currentBookId" class="entry-row">
      <el-button class="entry-daily" @click="goDaily">
        📖 今日单词表（{{ wordStore.scopeWords.length }} 词 + 中文释义）
      </el-button>
      <el-button class="entry-exam" @click="router.push('/exam')">📄 100 词测试卷</el-button>
    </div>

    <!-- 词本选择弹窗 -->
    <el-dialog v-model="showBookSelector" title="选择词本" width="320px">
      <el-radio-group v-model="tempBookId" direction="vertical" style="width:100%;">
        <el-radio
          v-for="book in bookStore.bookList"
          :key="book.id"
          :value="book.id"
          style="margin-bottom:8px;"
        >
          {{ book.name }}
        </el-radio>
      </el-radio-group>
      <template #footer>
        <el-button @click="showBookSelector = false">取消</el-button>
        <el-button type="primary" @click="confirmBook">确认</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, nextTick } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useBookStore } from '../stores/bookStore'
import { useWordStore } from '../stores/wordStore'
import { useStudentStore } from '../stores/studentStore'
import { isSoundOn, setSoundOn } from '../composables/useSound'
import { groupByUnit, unitKey } from '../utils/units'
import FlashcardMode from '../components/FlashcardMode.vue'
import QuizMode from '../components/QuizMode.vue'
import SpellingMode from '../components/SpellingMode.vue'
import ClozeMode from '../components/ClozeMode.vue'

const router = useRouter()
const route = useRoute()
const bookStore = useBookStore()
const wordStore = useWordStore()
const studentStore = useStudentStore()
const studyMode = ref('flashcard')
const showBookSelector = ref(false)
const soundOn = ref(isSoundOn())
const tempBookId = ref('')
// 任务变化时让各模式组件重新挂载，立刻读到新的任务
const taskKey = ref(0)

/** 词本里有几个单元：一组（未分单元）就改用整本翻页 */
const unitGroups = computed(() => (wordStore.wordList.length ? groupByUnit(wordStore.wordList) : []))
/** 每个单元今天的批次：标签上显示这一批有几词、第几批 */
const batches = computed(() => {
  const map = {}
  for (const g of unitGroups.value) map[g.key] = wordStore.unitBatchInfo(g.unit)
  return map
})
/** 单元分批时的提示：今天背哪一批、明天还剩多少 */
const scopeNote = computed(() => {
  const b = wordStore.scopeBatch
  if (!b) return ''
  const head = `本单元共 ${b.total} 词 · 每天 ${b.size} 词 · 今天第 ${b.batch}/${b.count} 批（${b.words.length} 词）`
  return b.after ? `${head}，明天接着背剩余 ${b.after} 词` : `${head}，这是本单元最后一批`
})
const scopeUnitKey = computed(() => unitKey(wordStore.scope?.unit))
/** 0 = 今日任务，>0 = 整本第几页；翻页按钮沿用同一个口径 */
const currentPage = computed(() => (wordStore.scope?.type === 'page' ? wordStore.scopePage : 0))
const pagerText = computed(() => {
  if (!currentPage.value) {
    return `整本 ${wordStore.wordList.length} 词（每页 ${wordStore.dailySize} 词）`
  }
  return `第 ${currentPage.value} / ${wordStore.scopePageCount} 页 · ${wordStore.scopeSize} 词`
})

/** 当前范围写进 query，刷新/复制链接后还是同一个单元或同一页 */
function scopeQuery() {
  const s = wordStore.scope || {}
  if (s.type === 'unit') return { unit: s.unit === '' ? 'none' : s.unit }
  if (s.type === 'page') return { page: String(wordStore.scopePage) }
  return {}
}

function pickScope(next) {
  wordStore.setScope(next)
  router.replace({ path: '/study', query: scopeQuery() })
  taskKey.value++
}

function prevPage() {
  const p = currentPage.value
  if (p <= 1) {
    pickScope({ type: 'task' })
    return
  }
  pickScope({ type: 'page', page: p - 1 })
}

function nextPage() {
  const p = currentPage.value
  if (p >= wordStore.scopePageCount) return
  pickScope({ type: 'page', page: p + 1 })
}

function goDaily() {
  router.push({ path: '/daily-words', query: scopeQuery() })
}

/** 按 /study?unit=5 / /study?page=2 恢复范围，没有参数就回到今日任务 */
function applyQueryScope() {
  const q = route.query
  if (q.unit !== undefined && q.unit !== null) {
    wordStore.setScope({ type: 'unit', unit: q.unit === 'none' ? '' : q.unit })
  } else if (q.page !== undefined && q.page !== null) {
    wordStore.setScope({ type: 'page', page: Number(q.page) })
  } else {
    wordStore.resetScope()
    return false
  }
  return true
}

onMounted(async () => {
  if (!bookStore.bookList.length) await bookStore.loadBooks()
  if (!bookStore.currentBookId && bookStore.bookList.length) {
    bookStore.selectBook(bookStore.bookList[0].id)
  }
  if (bookStore.currentBookId) {
    await wordStore.loadWords(bookStore.currentBookId)
    wordStore.ensureDailyTask(bookStore.currentBookId)
  }
  // 范围要等词库读完才能从 URL 恢复（分页要按整本词数夹取），
  // 所以背记组件首挂载时可能还拿着今日任务：恢复完范围再让它重挂一次
  if (applyQueryScope()) taskKey.value++
  tempBookId.value = bookStore.currentBookId
})

function applyDailySize(size) {
  wordStore.setDailySize(size)
  wordStore.regenerateTask(bookStore.currentBookId)
  // 改每页词数后页数会变，把当前页夹回有效范围
  if (wordStore.scope?.type === 'page') {
    wordStore.setScope({ type: 'page', page: wordStore.scopePage })
    router.replace({ path: '/study', query: scopeQuery() })
  }
  taskKey.value++
}

function toggleShuffle(value) {
  wordStore.setShuffle(value)
  // 等开关自己的动画走完再重挂载背记组件，避免点一下像被弹回去
  nextTick(() => { taskKey.value++ })
}

function toggleSound(value) {
  soundOn.value = setSoundOn(value)
}

function regenerate() {
  wordStore.regenerateTask(bookStore.currentBookId)
  taskKey.value++
}

async function confirmBook() {
  if (tempBookId.value) {
    bookStore.selectBook(tempBookId.value)
    await wordStore.loadWords(tempBookId.value)
    wordStore.ensureDailyTask(tempBookId.value)
    // 换词本后单元/分页都不再对应当前词库，直接回今日任务
    wordStore.resetScope()
    router.replace({ path: '/study' })
    taskKey.value++
  }
  showBookSelector.value = false
}
</script>

<style scoped>
.study-page {
  max-width: 600px;
  margin: 0 auto;
}
.student-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 12px;
  padding: 10px 14px;
  background: white;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
}
.student-info {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.student-label {
  font-size: 13px;
  color: var(--color-text-muted);
}
.student-name {
  font-size: 15px;
  color: var(--color-primary);
}
.mode-selector {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
  flex-wrap: wrap;
  gap: 8px;
}
.task-settings {
  margin-bottom: 16px;
}
/* 学习范围：单元标签 / 整本翻页 */
.scope-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.scope-tab {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 34px;
  padding: 0 12px;
  font-size: 13px;
  color: var(--color-text-secondary);
  background: white;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  cursor: pointer;
}
.scope-tab.active {
  color: white;
  background: var(--color-primary);
  border-color: var(--color-primary);
}
.scope-tab:disabled {
  opacity: 0.45;
  cursor: default;
}
.scope-count {
  font-size: 11px;
  color: var(--color-text-muted);
}
.scope-tab.active .scope-count {
  color: rgba(255, 255, 255, 0.85);
}
.scope-page {
  font-size: 12px;
  color: var(--color-text-muted);
}
.scope-note {
  margin: -4px 0 12px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--color-text-muted);
}
.task-row {
  display: flex;
  align-items: center;
  gap: 20px;
  flex-wrap: wrap;
}
.task-item {
  display: flex;
  align-items: center;
  gap: 8px;
}
.task-label {
  font-size: 13px;
  color: var(--color-text-secondary);
}
.task-unit {
  font-size: 13px;
  color: var(--color-text-muted);
}
.task-tip {
  margin-top: 10px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--color-text-muted);
}
/* 手机上小开关不好点，放大轨道和滑块，并给整行留出触摸热区 */
.shuffle-item {
  min-height: 44px;
}
.shuffle-switch :deep(.el-switch__core) {
  min-width: 54px;
  height: 26px;
}
.shuffle-switch :deep(.el-switch__core .el-switch__action) {
  width: 20px;
  height: 20px;
}
.shuffle-switch :deep(.el-switch__inner) {
  font-size: 11px;
}
.entry-row {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 16px;
}

@media (max-width: 640px) {
  .mode-selector {
    flex-direction: column;
    align-items: stretch;
  }
  .mode-selector .el-radio-group {
    display: flex;
    width: 100%;
  }
  .mode-selector .el-radio-button {
    flex: 1;
  }
  .task-row {
    gap: 12px;
  }
  .entry-row {
    flex-direction: column;
  }
  .entry-row .el-button + .el-button {
    margin-left: 0;
  }
}
</style>
