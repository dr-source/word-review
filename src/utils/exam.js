import { unitKey } from './units'

/** 100 词测试卷：抽词、打乱、算分与评级 */
export const EXAM_SIZE = 100

/**
 * 一题 1 分，按百分比分档：100% Excellent，95% 以上 Good，90% 以上 Normal，其余 Come on。
 * total 是卷面满分，用来把提示里的词数说准（单元卷题量不是 100）。
 */
export function examGrade(score, total = 100) {
  const pct = Math.max(0, Math.min(100, Math.round(Number(score) || 0)))
  const n = Math.max(1, Math.round(Number(total) || 100))
  if (pct >= 100) return { label: 'Excellent', score: pct, tip: `满分！${n} 个词一个没漏` }
  if (pct >= 95) return { label: 'Good', score: pct, tip: '非常接近满分，再稳一点就 Perfect' }
  if (pct >= 90) return { label: 'Normal', score: pct, tip: '基础不错，把错词再过一遍' }
  const wrong = Math.max(1, n - Math.round((pct / 100) * n))
  return { label: 'Come on', score: pct, tip: `别急，这 ${wrong} 个错词先背熟再来` }
}

/** 单元测试卷的出题池：整个单元里能出题的词，一题不少地全上 */
export function unitExamPool(words, unit) {
  const key = unitKey(unit)
  return (words || []).filter(w => w && w.word && w.mean && unitKey(w.unit) === key)
}

function shuffle(arr, rand) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

/**
 * 抽 count 个可出题的词（有释义），顺序随机；词不够就有多少出多少。
 * opts.priorityIds 里的词（错题本）优先占位，保证记过的错词一定会被考到。
 */
export function pickExamWords(words, count = EXAM_SIZE, rand = Math.random, opts = {}) {
  const pool = (words || []).filter(w => w && w.word && w.mean)
  const size = Math.max(1, Number(count) || EXAM_SIZE)
  const priorityIds = new Set(opts.priorityIds || [])
  const must = []
  const rest = []
  for (const w of pool) {
    if (priorityIds.size && priorityIds.has(w.id)) must.push(w)
    else rest.push(w)
  }
  shuffle(must, rand)
  shuffle(rest, rand)
  const picked = must.slice(0, size)
  if (picked.length < size) picked.push(...rest.slice(0, size - picked.length))
  // 再洗一次，错词不固定占卷首
  return shuffle(picked, rand)
}
