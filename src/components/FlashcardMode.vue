<template>
  <div class="flashcard-mode">
    <div v-if="currentWord" class="study-container">
      <div class="study-header">
        <div class="progress-info">
          <span class="progress-badge">{{ wordStore.scopeLabel }} {{ studiedCount }}/{{ totalCount }}</span>
          <span class="progress-text review-tag" v-if="isReview">回顾</span>
          <span class="progress-text" v-else-if="currentWord.learnLevel === 0">新词</span>
          <span class="progress-text" v-else>复习</span>
          <span class="progress-text" v-if="wordStore.shuffleMode">乱序</span>
        </div>
        <span class="queue-hint" v-if="queue.length">还剩 {{ queue.length }} 词</span>
      </div>
      <el-progress :percentage="progressPercent" :stroke-width="6" :show-text="false" color="#4A6CF7" class="study-progress-bar" />
      <div
        class="flashcard-wrapper"
        @click="handleShowAnswer"
        @touchstart.passive="swipe.onTouchStart"
        @touchmove.passive="swipe.onTouchMove"
        @touchend.passive="swipe.onTouchEnd"
      >
        <div class="flashcard" :class="{ flipped: showAnswer, 'no-animate': noAnimation }">
          <div class="flashcard-inner">
            <div class="flashcard-front">
              <h1 class="word-text">{{ currentWord.word }}</h1>
              <p class="word-phonetic" v-if="currentWord.phonetic">{{ currentWord.phonetic }}</p>
              <p class="word-hint">点一下卡片：听发音 + 看中文释义</p>
            </div>
            <div class="flashcard-back">
              <p class="back-word">{{ currentWord.word }}</p>
              <p class="word-phonetic" v-if="currentWord.phonetic">{{ currentWord.phonetic }}</p>
              <p class="word-syllable" v-if="syllables">{{ syllables }}</p>
              <p class="back-mean" v-if="currentWord.mean">{{ currentWord.mean }}</p>
              <p v-if="currentWord.sentence" class="word-sentence">"{{ currentWord.sentence }}"</p>
            </div>
          </div>
        </div>
      </div>
      <div class="study-actions">
        <div class="speech-row">
          <el-button size="small" circle @click="speak(currentWord.word)"><el-icon><Microphone /></el-icon></el-button>
          <span class="speech-label">美音</span>
          <el-button size="small" circle @click="speak(currentWord.word, true)"><el-icon><Microphone /></el-icon></el-button>
          <span class="speech-label">英音</span>
        </div>
        <transition name="slide-up">
          <div v-if="showAnswer" class="rating-buttons">
            <el-button class="rating-btn rating-again" @click="handleRating('again')">
              <span class="rating-key">1</span><span class="rating-text">不认识</span><span class="rating-desc">稍后再出现</span>
            </el-button>
            <el-button class="rating-btn rating-hard" @click="handleRating('hard')">
              <span class="rating-key">2</span><span class="rating-text">模糊</span><span class="rating-desc">降低等级</span>
            </el-button>
            <el-button class="rating-btn rating-good" @click="handleRating('good')">
              <span class="rating-key">3</span><span class="rating-text">认识</span><span class="rating-desc">提升等级</span>
            </el-button>
          </div>
        </transition>
      </div>
    </div>
    <el-empty v-else-if="loading" description="加载中..." />
    <template v-else-if="totalCount > 0">
      <Fireworks :active="showFireworks" />
      <el-empty :description="`${wordStore.scopeLabel}已全部完成 🎉`">
        <div class="encouragement">
          <p class="encourage-main">{{ encouragement }}</p>
          <p class="encourage-extra">{{ extra }}</p>
        </div>
        <el-button v-if="unitExamUnit !== null" type="primary" class="finish-unit-exam" @click="goUnitExam">
          📄 做{{ wordStore.scopeLabel }} 测试卷（{{ scopeWordCount }} 词）
        </el-button>
        <el-button :type="unitExamUnit !== null ? 'default' : 'primary'" @click="restart">再背一遍</el-button>
      </el-empty>
    </template>
    <el-empty v-else description="今天还没有待背的单词">
      <el-button type="primary" @click="restart">{{ wordStore.scope?.type === 'task' ? '生成今日任务' : '重新开始' }}</el-button>
      <el-button @click="router.push('/books')">去添加单词</el-button>
    </el-empty>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { useWordStore } from '../stores/wordStore'
import { useSpeech } from '../composables/useSpeech'
import { useTouchSwipe } from '../composables/useTouchSwipe'
import { playFinish } from '../composables/useSound'
import Fireworks from './Fireworks.vue'
import { MAIN_ENCOURAGEMENT, pickExtra } from '../utils/encouragement'
import { todayStr } from '../utils/profile'
import { syllableLine } from '../utils/syllable'
import { unitKey } from '../utils/units'

const props = defineProps({ bookId: { type: [Number, String], default: 0 } })
const router = useRouter()
const wordStore = useWordStore()
const { speak } = useSpeech()

// 手机端手势：右滑认识、左滑不认识、下滑模糊、上滑翻面
const swipe = useTouchSwipe({
  onSwipeRight: () => swipeRate('good'),
  onSwipeLeft: () => swipeRate('again'),
  onSwipeDown: () => swipeRate('hard'),
  onSwipeUp: () => { if (!showAnswer.value) revealAnswer() }
})

const queue = ref([])
const currentWord = ref(null)
const showAnswer = ref(false)
const studiedCount = ref(0)
const totalCount = ref(0)
const loading = ref(false)
const noAnimation = ref(false)
const showFireworks = ref(false)
let seenIds = new Set()
let requeued = new Set()
// 同一个词反复点只发一次音，避免叠音
let spokenId = null

const progressPercent = computed(() => {
  if (!totalCount.value) return 0
  return Math.min(100, Math.round((studiedCount.value / totalCount.value) * 100))
})

const encouragement = MAIN_ENCOURAGEMENT
const extra = pickExtra(todayStr())
const isReview = computed(() => {
  const s = wordStore.scope?.type
  if (s === 'unit' || s === 'page') return false
  const reviewIds = wordStore.task?.reviewIds || []
  return !!currentWord.value && reviewIds.includes(currentWord.value.id)
})

// 背面按音标把单词切成音节，配合「音节背记」模式一起看
const syllables = computed(() => {
  const word = currentWord.value
  if (!word || !word.phonetic) return ''
  const line = syllableLine(word.phonetic)
  return line.includes('·') ? line : ''
})

/** 背完一个单元就地把整单元测试卷递到手上；不是单元范围就没有这一项 */
const unitExamUnit = computed(() => (wordStore.scope?.type === 'unit' ? wordStore.scope.unit ?? '' : null))
/** 卷子考的是整个单元，不是当前这一页 */
const scopeWordCount = computed(() => {
  if (wordStore.scope?.type !== 'unit') return 0
  const key = unitKey(wordStore.scope.unit)
  return wordStore.wordList.filter(w => unitKey(w.unit) === key).length
})
function goUnitExam() {
  router.push({ path: '/exam', query: { unit: wordStore.scope?.unit || 'none' } })
}

watch(() => props.bookId, async (id) => { if (id) await startStudy() }, { immediate: true })
onMounted(() => window.addEventListener('keydown', handleKeydown))
onUnmounted(() => window.removeEventListener('keydown', handleKeydown))

async function startStudy() {
  if (!props.bookId) return
  loading.value = true
  await wordStore.loadWords(props.bookId)

  // 错题本“开始复习”进来时只背错题，否则背当天任务
  const onlyWrong = wordStore.studyFilter === 'wrong'
  wordStore.studyFilter = ''
  let source
  if (onlyWrong) {
    source = wordStore.wordList.filter(w => w.wrong)
  } else {
    wordStore.ensureDailyTask(props.bookId)
    // 范围由 store 决定：今日任务 / 某单元 / 整本第几页，四个模式共用
    source = wordStore.scopeWords
  }

  queue.value = source.map(w => ({ ...w }))
  totalCount.value = queue.value.length
  studiedCount.value = 0
  seenIds = new Set()
  requeued = new Set()
  noAnimation.value = true
  nextWord()
  loading.value = false
  setTimeout(() => { noAnimation.value = false }, 120)
}

function restart() {
  if (!totalCount.value) wordStore.regenerateTask(props.bookId)
  showFireworks.value = false
  startStudy()
}

function nextWord() {
  showAnswer.value = false
  spokenId = null
  currentWord.value = queue.value.shift() || null
}
function revealAnswer() {
  showAnswer.value = true
}
function handleShowAnswer() {
  // 滑动结束后浏览器还会补一个 click，忽略掉，避免刚切到下一个词就自动翻面
  if (swipe.justSwiped()) return
  // 点一下卡片就发音：一边翻一边听，不用再单独点喇叭
  triggerSpeak()
  revealAnswer()
}

/** 同一个词反复点只发一次音，避免叠音 */
function triggerSpeak() {
  const word = currentWord.value
  if (!word || spokenId === word.id) return
  spokenId = word.id
  speak(word.word)
}

/** 滑动评价：答案还没显示时只翻面，防止滑一下就被误评分 */
function swipeRate(type) {
  if (!showAnswer.value) { triggerSpeak(); revealAnswer(); return }
  handleRating(type)
}

function handleRating(type) {
  const word = currentWord.value
  // 评分只在答案翻开后有效。评完立刻收起答案并切到下一个词，
  // 所以连点/重复点第二次就被这里挡住，不会把下一个词也顺手评掉。
  if (!word || !showAnswer.value) return
  showAnswer.value = false

  try {
    if (type === 'again') wordStore.markWrong(word.id)
    else if (type === 'hard') wordStore.markHard(word.id)
    else wordStore.markRight(word.id)
  } catch (e) {
    // 本地存储写不进去也不要卡住背记流程，提示一下继续下一个词
    console.error('[flashcard] 记录评分失败', e)
    ElMessage.warning('本地存储写入失败，可能是空间不足')
  }

  if (!seenIds.has(word.id)) {
    seenIds.add(word.id)
    studiedCount.value = Math.min(totalCount.value, studiedCount.value + 1)
  }

  // 不认识的词插到第 4 个（后面第 3 个之后），模糊的词插到第 9 个，
  // 每个词只重排一次，避免无限循环；顺序与任务保持一致。
  // 队列里没别的词了就不再插回：否则同一个词原地重放，看着像“点了没反应”。
  if (type !== 'good' && !requeued.has(word.id) && queue.value.length) {
    requeued.add(word.id)
    const offset = type === 'again' ? 3 : 8
    const pos = Math.min(offset, queue.value.length)
    queue.value.splice(pos, 0, word)
  }

  // 禁用动画，直接切到下一个单词的正面
  noAnimation.value = true
  nextWord()
  if (!currentWord.value) {
    ElMessage.success(MAIN_ENCOURAGEMENT)
    // 一天的任务收工：放烟花 + 收尾音效
    showFireworks.value = true
    playFinish()
  }
  setTimeout(() => { noAnimation.value = false }, 250)
}

function handleKeydown(e) {
  if ((e.key === ' ' || e.key === 'Enter') && !showAnswer.value) { e.preventDefault(); handleShowAnswer() }
  if (showAnswer.value) {
    if (e.key === '1') handleRating('again')
    if (e.key === '2') handleRating('hard')
    if (e.key === '3') handleRating('good')
  }
}
</script>

<style scoped>
.flashcard-mode { width: 100%; }
.study-container { width: 100%; }
.study-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; gap: 8px; flex-wrap: wrap; }
.progress-info { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.progress-badge { font-size: 14px; font-weight: 600; color: var(--color-text); }
.progress-text { font-size: 12px; color: var(--color-text-muted); background: #F1F5F9; padding: 2px 8px; border-radius: 9999px; }
.progress-text.review-tag { color: #B45309; background: #FEF3C7; }
.queue-hint { font-size: 12px; color: var(--color-text-muted); }
.study-progress-bar { margin-bottom: 24px; }
.flashcard-wrapper { perspective: 1200px; margin-bottom: 24px; cursor: pointer; touch-action: pan-y; }
.flashcard { height: 320px; transition: transform 0.5s cubic-bezier(0.4,0,0.2,1); transform-style: preserve-3d; }
.flashcard.no-animate { transition: none; }
.flashcard.flipped { transform: rotateY(180deg); }
.flashcard-inner { position: relative; width: 100%; height: 100%; transform-style: preserve-3d; }
.flashcard-front, .flashcard-back {
  position: absolute; inset: 0; backface-visibility: hidden;
  border-radius: var(--radius-xl); background: white;
  border: 1px solid var(--color-border); box-shadow: var(--shadow-md);
  display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 28px;
  overflow-y: auto;
}
.flashcard-back { transform: rotateY(180deg); }
.word-text { font-size: 42px; font-weight: 700; color: var(--color-text); margin-bottom: 10px; letter-spacing: 2px; }
.back-word { font-size: 24px; font-weight: 700; color: var(--color-text); margin-bottom: 8px; }
.word-hint { font-size: 13px; color: var(--color-text-muted); margin-top: 14px; }
.word-phonetic { font-size: 17px; color: var(--color-text-muted); margin-bottom: 10px; }
.word-syllable { font-size: 15px; color: var(--color-primary); letter-spacing: 1px; margin-bottom: 10px; font-family: 'Segoe UI', system-ui, sans-serif; }
.word-sentence { font-size: 14px; color: var(--color-text-secondary); font-style: italic; text-align: center; line-height: 1.6; }
.back-mean { font-size: 20px; font-weight: 600; color: var(--color-text); text-align: center; line-height: 1.6; margin-bottom: 10px; }
.study-actions { text-align: center; }
.speech-row { display: flex; align-items: center; justify-content: center; gap: 6px; margin-bottom: 20px; }
.speech-label { font-size: 12px; color: var(--color-text-muted); margin-right: 12px; }
.rating-buttons { display: flex; gap: 10px; justify-content: center; }
.rating-btn {
  display: flex; flex-direction: column; align-items: center; gap: 2px;
  padding: 14px 18px !important; height: auto !important;
  border-radius: var(--radius-lg) !important; border: 2px solid transparent !important;
  min-width: 110px; transition: all var(--transition-normal);
}
.rating-btn:hover { transform: translateY(-2px); box-shadow: var(--shadow-md); }
.rating-key { font-size: 11px; opacity: 0.6; font-weight: 500; }
.rating-text { font-size: 15px; font-weight: 600; }
.rating-desc { font-size: 10px; opacity: 0.7; }
.rating-again { background: #FEF2F2 !important; color: #DC2626 !important; border-color: #FCA5A5 !important; }
.rating-hard { background: #FFFBEB !important; color: #D97706 !important; border-color: #FCD34D !important; }
.rating-good { background: #F0FDF4 !important; color: #16A34A !important; border-color: #86EFAC !important; }
.slide-up-enter-active { transition: all 0.3s ease-out; }
.slide-up-leave-active { transition: all 0.2s ease-in; }
.slide-up-enter-from { opacity: 0; transform: translateY(20px); }
.slide-up-leave-to { opacity: 0; transform: translateY(-10px); }
.encouragement { margin-bottom: 16px; }
.encourage-main { font-size: 17px; font-weight: 600; color: var(--color-primary); line-height: 1.6; }
.encourage-extra { margin-top: 6px; font-size: 14px; color: var(--color-text-muted); }
@media (max-width: 640px) {
  .flashcard { height: 270px; }
  .flashcard-front, .flashcard-back { padding: 16px; }
  .word-text { font-size: 32px; }
  .back-word { font-size: 20px; }
  .back-mean { font-size: 17px; }
  .rating-buttons { gap: 6px; }
  .rating-btn { min-width: 90px; padding: 10px 12px !important; }
  .rating-text { font-size: 13px; }
  .rating-desc { display: none; }
}
</style>
