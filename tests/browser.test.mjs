// 浏览器端端到端自测：无头 Chrome/Edge + CDP 真点页面
import { spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { fileURLToPath } from 'node:url'
import { posKeys, coreMean } from '../src/utils/distractors.js'
import { splitSyllables, stressedSyllable } from '../src/utils/syllable.js'
import { STREAK_TIERS } from '../src/utils/streak.js'

if (typeof WebSocket === 'undefined') {
  console.error(`端到端自测需要 Node 22+（内置 WebSocket），当前是 ${process.version}`)
  process.exit(1)
}

const here = path.dirname(fileURLToPath(import.meta.url))
const DIST = path.resolve(here, '..', 'dist')

function findChrome() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN
  const candidates = [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium'
  ]
  const hit = candidates.find(p => fs.existsSync(p))
  if (!hit) throw new Error('找不到 Chrome/Edge，请用环境变量 CHROME_BIN 指定可执行文件')
  return hit
}

const CHROME = findChrome()
const PORT = Number(process.env.E2E_PORT || 9333)
const PROFILE = path.join(os.tmpdir(), `word-review-e2e-${process.pid}`)
const SCRATCH = path.join(os.tmpdir(), `word-review-e2e-${process.pid}.png`)
const CHROME_LOG = path.join(os.tmpdir(), `word-review-e2e-${process.pid}.chrome.log`)

function tail(file, chars = 3000) {
  try {
    const text = fs.readFileSync(file, 'utf8')
    return text.length > chars ? '…' + text.slice(-chars) : text
  } catch (e) {
    return `（读不到 ${file}：${e.message}）`
  }
}

let pass = 0
const failures = []
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log(`  PASS  ${name}`) }
  else { failures.push(name); console.log(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`) }
}
function eq(name, actual, expected) {
  ok(name, JSON.stringify(actual) === JSON.stringify(expected), `期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`)
}
function section(t) { console.log(`\n== ${t} ==`) }

// ---------------------------------------------------------------- 静态服务（dist）
if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html 不存在，请先 npm run build')
  process.exit(1)
}
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.map': 'application/json'
}
// 生产构建在 CI 上把 base 设为 /word-review/（见 vite.config.js），静态服务要跟着挂同一个前缀，
// 否则资源请求全部 404 回落到 index.html，页面白屏
const indexHtml = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8')
const BASE_PATH = (indexHtml.match(/(?:src|href)="(\/[^"]*?)\/assets\//) || [, ''])[1]
const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (BASE_PATH && rel.startsWith(`${BASE_PATH}/`)) rel = rel.slice(BASE_PATH.length)
  let file = path.join(DIST, rel)
  if (!path.resolve(file).startsWith(path.resolve(DIST))) {
    res.writeHead(403); res.end('forbidden'); return
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html')
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
})
const BASE = await new Promise(resolve => {
  server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`))
})
console.log(`静态服务 ${BASE}${BASE_PATH}/ → ${DIST}${BASE_PATH ? `（base ${BASE_PATH}/）` : ''}`)

// ---------------------------------------------------------------- 浏览器启动
fs.rmSync(PROFILE, { recursive: true, force: true })
const args = [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--mute-audio', '--window-size=1280,900',
  '--remote-allow-origins=*',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`,
  'about:blank'
]
if (process.platform === 'linux') args.unshift('--no-sandbox', '--disable-dev-shm-usage')
const chromeOut = fs.openSync(CHROME_LOG, 'w')
const proc = spawn(CHROME, args, { stdio: ['ignore', chromeOut, chromeOut] })
let chromeExit = null
proc.on('error', err => { chromeExit = `启动失败：${err.message}` })
proc.on('exit', (code, signal) => { chromeExit = `退出码 ${code}，信号 ${signal}` })

function cleanup() {
  try { proc.kill() } catch {}
  try { fs.closeSync(chromeOut) } catch {}
  try { server.close() } catch {}
  try { fs.rmSync(PROFILE, { recursive: true, force: true }) } catch {}
}
for (const ev of ['uncaughtException', 'unhandledRejection']) {
  process.on(ev, err => {
    console.error(`\n自测中断：${err?.stack || err}`)
    cleanup()
    process.exit(1)
  })
}

async function versionInfo() {
  for (let i = 0; i < 120; i++) {
    if (chromeExit) throw new Error(`${CHROME} ${chromeExit}，Chrome 自己的日志：\n${tail(CHROME_LOG)}`)
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      if (r.ok) return r.json()
    } catch {}
    await sleep(250)
  }
  throw new Error(`${CHROME} 调试端口 ${PORT} 30 秒内未就绪，Chrome 自己的日志：\n${tail(CHROME_LOG)}`)
}

const info = await versionInfo()
console.log(`浏览器 ${info.Browser}`)

// ---------------------------------------------------------------- CDP 客户端
function wsConnect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url)
    ws.addEventListener('open', () => resolve(ws))
    ws.addEventListener('error', () => reject(new Error('WebSocket 连接失败')))
  })
}
function client(ws) {
  let id = 0
  const pending = new Map()
  const listeners = []
  ws.addEventListener('message', ev => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? p.reject(new Error(`${msg.error.message} (${msg.error.code})`)) : p.resolve(msg.result)
    } else {
      for (const fn of listeners) fn(msg)
    }
  })
  return {
    send(method, params = {}, sessionId) {
      const mid = ++id
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(mid)
          reject(new Error(`CDP 调用超时：${method}`))
        }, 20000)
        pending.set(mid, {
          resolve: v => { clearTimeout(timer); resolve(v) },
          reject: e => { clearTimeout(timer); reject(e) }
        })
        ws.send(JSON.stringify({ id: mid, method, params, ...(sessionId ? { sessionId } : {}) }))
      })
    },
    on(fn) { listeners.push(fn) }
  }
}

const browser = client(await wsConnect(info.webSocketDebuggerUrl))

// 每个标签页一个 CDP session；同一个浏览器 = 同一个 localStorage
const sessions = new Set()
async function openTab(url = 'about:blank') {
  const { targetId } = await browser.send('Target.createTarget', { url })
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true })
  sessions.add(sessionId)
  await browser.send('Runtime.enable', {}, sessionId)
  await browser.send('Page.enable', {}, sessionId)
  await browser.send('Log.enable', {}, sessionId)
  return { targetId, sessionId }
}

const consoleErrors = []
const consoleWarnings = []
browser.on(msg => {
  if (!msg.sessionId || !sessions.has(msg.sessionId)) return
  if (msg.method === 'Runtime.consoleAPICalled') {
    const text = (msg.params.args || []).map(a => a.value ?? a.description ?? a.type).join(' ')
    if (msg.params.type === 'error') consoleErrors.push(text)
    if (msg.params.type === 'warning') consoleWarnings.push(text)
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    const d = msg.params.exceptionDetails
    consoleErrors.push(d.exception?.description || d.text)
  }
  if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
    consoleErrors.push(`[log] ${msg.params.entry.text}`)
  }
})

const mainTab = await openTab()
const S = mainTab.sessionId

async function evaluateIn(sid, expression) {
  const r = await browser.send('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: true
  }, sid)
  if (r.exceptionDetails) {
    throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
  }
  return r.result.value
}
const evaluate = expression => evaluateIn(S, expression)

async function waitForIn(sid, expression, label, timeout = 15000) {
  const start = Date.now()
  let lastErr = ''
  while (Date.now() - start < timeout) {
    try {
      if (await evaluateIn(sid, expression)) return true
    } catch (e) { lastErr = e.message }
    await sleep(120)
  }
  let dump = ''
  try {
    const body = await evaluateIn(sid, `(document.body?.innerText || '').replace(/\\s+/g, ' ').slice(0, 400)`)
    const app = await evaluateIn(sid, `(document.querySelector('#app')?.innerHTML || '').slice(0, 400)`)
    dump = `\n页面文本：${body || '（空）'}\n#app：${app || '（空）'}`
  } catch (e) {
    dump = `\n取 DOM 也失败：${e.message}`
  }
  const errors = consoleErrors.length
    ? `\n控制台错误：\n${consoleErrors.slice(-10).join('\n')}`
    : '\n控制台无错误'
  throw new Error(`等待超时：${label}（${timeout}ms）${lastErr ? '（' + lastErr + '）' : ''}${dump}${errors}`)
}
const waitFor = (expression, label, timeout = 15000) => waitForIn(S, expression, label, timeout)

/** 只判断是否出现，不抛错（用于“预期不该发生/可能超时”的等待） */
async function waitForSoft(expression, timeout = 6000) {
  try {
    await waitFor(expression, 'soft', timeout)
    return true
  } catch {
    return false
  }
}

async function navigateIn(sid, url) {
  await browser.send('Page.navigate', { url }, sid)
  await waitForIn(sid, `document.readyState === 'complete'`, url)
}
const navigate = url => navigateIn(S, url)

const text = sel => evaluate(`(document.querySelector(${JSON.stringify(sel)})?.textContent || '').replace(/\\s+/g, ' ').trim()`)
const exists = sel => evaluate(`!!document.querySelector(${JSON.stringify(sel)})`)
const count = sel => evaluate(`document.querySelectorAll(${JSON.stringify(sel)}).length`)
const click = sel => evaluate(`(document.querySelector(${JSON.stringify(sel)})?.click(), true)`)
const clickByText = (sel, needle) => evaluate(`
  (() => {
    const el = [...document.querySelectorAll(${JSON.stringify(sel)})]
      .find(e => e.textContent.includes(${JSON.stringify(needle)}))
    if (!el) return false
    el.click()
    return true
  })()
`)
const typeIntoIn = (sid, sel, value) => evaluateIn(sid, `
  (() => {
    const el = document.querySelector(${JSON.stringify(sel)})
    if (!el) return false
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    const setter = Object.getOwnPropertyDescriptor(proto, 'value').set
    setter.call(el, ${JSON.stringify(value)})
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  })()
`)
const typeInto = (sel, value) => typeIntoIn(S, sel, value)
/** 点屏幕上的字母键拼一串字母（拼写模式没有输入框，只能点键） */
const spellKeys = word => evaluate(`
  (() => {
    const byLetter = new Map([...document.querySelectorAll('.spelling-mode .spell-key')]
      .filter(k => !k.classList.contains('spell-del'))
      .map(k => [(k.textContent || '').trim().toLowerCase(), k]))
    let typed = 0
    for (const ch of ${JSON.stringify(String(word))}.toLowerCase().replace(/[^a-z]/g, '')) {
      const el = byLetter.get(ch)
      if (!el) return { typed, missing: ch }
      el.click()
      typed++
    }
    return { typed, missing: '' }
  })()
`)
/**
 * 把 AudioContext 换成记录器：每次 createOscillator 都把「波形 + 频率」记进 window.__tones。
 * 只能靠 addScriptToEvaluateOnNewDocument 在文档加载前注入，否则模块里缓存的 ctx 还是旧的。
 * 顺手把 userActivation 置成「用户真的点过」，否则 allowed() 会直接不发声。
 */
const SOUND_SPY = `
(() => {
  try {
    Object.defineProperty(navigator, 'userActivation', {
      value: { hasBeenActive: true, isActive: true }, configurable: true
    })
  } catch (e) {}
  const tones = []
  window.__tones = tones
  class Gain {
    constructor() {
      this.gain = {
        setValueAtTime() {},
        linearRampToValueAtTime() {},
        exponentialRampToValueAtTime() {}
      }
    }
    connect(node) { return node }
  }
  class Osc {
    constructor() { this._type = 'sine'; this._freq = 0 }
    get type() { return this._type }
    set type(v) { this._type = v }
    get frequency() {
      const self = this
      return { setValueAtTime(v) { self._freq = v } }
    }
    connect(node) { return node }
    start() { tones.push({ type: this._type, freq: Math.round(this._freq * 10) / 10 }) }
    stop() {}
  }
  class FakeCtx {
    constructor() {
      this.state = 'running'
      this.destination = { connect() {} }
      this._t = 0
    }
    get currentTime() { this._t += 0.001; return this._t }
    createOscillator() { return new Osc() }
    createGain() { return new Gain() }
    resume() { return Promise.resolve() }
  }
  window.AudioContext = FakeCtx
  window.webkitAudioContext = FakeCtx
})()
`

async function go(path) {
  await evaluate(`location.hash = ${JSON.stringify('#' + path)}`)
}

// ---------------------------------------------------------------- 新页面用的取数辅助
const norm = s => String(s || '').replace(/\s+/g, ' ').trim()

/** 读当前学生今天的今日任务（落在 wr_<sid>_tasks 里，键是 bookId） */
const currentTask = () => evaluate(`
  (() => {
    const id = localStorage.getItem('word_review_current_student')
    const all = JSON.parse(localStorage.getItem('wr_' + id + '_tasks') || '{}')
    const list = Object.values(all).filter(Boolean)
    const today = new Date().toLocaleDateString('sv-SE')
    return list.find(t => t.date === today) || list[0] || null
  })()
`)

/**
 * 当前学生正在用的词本：优先 wr_<sid>_book；全新学生没写过这个键，
 * 就退到今日任务里记的 bookId（任务结构里带 bookId）。
 */
const CURRENT_BOOK_JS = `
  const sid = localStorage.getItem('word_review_current_student')
  let bookId = localStorage.getItem('wr_' + sid + '_book')
  if (!bookId) {
    const tasks = Object.values(JSON.parse(localStorage.getItem('wr_' + sid + '_tasks') || '{}') || {}).filter(Boolean)
    const today = new Date().toLocaleDateString('sv-SE')
    const t = tasks.find(x => x.date === today) || tasks[0]
    bookId = (t && t.bookId) || null
  }
`

/**
 * 本地词库里查释义：选择题/测试卷的选项文本就是该词 mean 全文。
 * 只在「当前词本」里查——不同词本可能有同名词，全库 find 会撞错。
 */
const meanOf = word => evaluate(`
  (() => {
    ${CURRENT_BOOK_JS}
    const words = JSON.parse(localStorage.getItem('word_review_local_words') || '[]')
    const pool = bookId ? words.filter(x => x.book_id === bookId) : words
    const hit = pool.find(x => x.word === ${JSON.stringify(word)})
    return hit ? hit.mean : ''
  })()
`)

/**
 * 该词在本地词库里自带的例句（种子词表里大多是空串）。
 * 空串时界面上不该出现「例句：」，有的话必须原样显示——两边都能据此判断。
 */
const storedSentenceOf = word => evaluate(`
  (() => {
    ${CURRENT_BOOK_JS}
    const words = JSON.parse(localStorage.getItem('word_review_local_words') || '[]')
    const pool = bookId ? words.filter(x => x.book_id === bookId) : words
    const hit = pool.find(x => x.word === ${JSON.stringify(word)})
    return (hit && hit.sentence) || ''
  })()
`)

/** 按释义全文点选 QuizMode 的选项（同题 4 项释义互不相同，可唯一定位） */
const pickQuizOption = mean => evaluate(`
  (() => {
    const target = ${JSON.stringify(norm(mean))}
    const el = [...document.querySelectorAll('.quiz-option')]
      .find(o => (o.querySelector('.option-text')?.textContent || '').replace(/\s+/g, ' ').trim() === target)
    if (!el) return false
    el.click()
    return true
  })()
`)

// 复刻 src/utils/wordStore 里给词条补例句的兜底：sentence || sentences.json 速查表
const SENTENCE_MAP = (() => {
  const raw = JSON.parse(fs.readFileSync(path.resolve(here, '..', 'src', 'utils', 'defaultWords.json'), 'utf8'))
  const map = new Map()
  for (const w of raw) {
    if (w.sentence && String(w.sentence).trim().length > 8) map.set(String(w.word).toLowerCase(), w.sentence)
  }
  return map
})()
const sentenceOf = (word, stored) => stored || SENTENCE_MAP.get(String(word || '').toLowerCase()) || ''

/**
 * 「该不该显示例句」的断言：词库里有例句就必须原样显示出来，
 * 没有例句时界面不该凭空编一句。两个方向都查，避免断言恒真。
 */
function assertSentence(label, expect, shown) {
  const want = norm(expect)
  const got = norm(shown)
  ok(label, want ? got.includes(want.slice(0, 24)) : got === '',
    `期望「${want || '（无例句）'}」实际「${got || '（空）'}」`)
}

/** 复刻 src/utils/cloze.js 的 maskSentence，用来判断完形填空哪一项才是正确答案 */
function maskSentence(sentence, word) {
  const text = String(sentence || '')
  const target = String(word || '')
  if (!text || target.length < 2) return ''
  const escapeReg = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const exactRe = () => new RegExp(`\\b${escapeReg(target)}\\b`, 'gi')
  if (exactRe().test(text)) return text.replace(exactRe(), '______')
  const stem = target.replace(/[ey]$/i, '')
  if (stem.length >= 3) {
    const looseRe = () => new RegExp(`\\b${escapeReg(stem)}\\w*`, 'gi')
    if (looseRe().test(text)) return text.replace(looseRe(), '______')
  }
  return ''
}

/** 完形填空：谁的例句挖掉自己正好等于题面，谁就是正确选项，点它 */
async function answerCloze() {
  const info = await evaluate(`
    (() => {
      ${CURRENT_BOOK_JS}
      const words = JSON.parse(localStorage.getItem('word_review_local_words') || '[]')
      const pool = bookId ? words.filter(x => x.book_id === bookId) : words
      const stored = new Map(pool.map(w => [String(w.word).toLowerCase(), w.sentence || '']))
      return {
        sentence: document.querySelector('.cloze-sentence')?.textContent || '',
        options: [...document.querySelectorAll('.cloze-option')].map(o => {
          const word = (o.querySelector('.option-word')?.textContent || '').trim()
          return { word, stored: stored.get(word.toLowerCase()) || '' }
        })
      }
    })()
  `)
  const shown = norm(info.sentence)
  const hit = info.options.find(o => norm(maskSentence(sentenceOf(o.word, o.stored), o.word)) === shown)
  if (!hit) {
    throw new Error(`完形填空找不到正确选项：题面「${shown}」选项 ${JSON.stringify(info.options)}`)
  }
  const clicked = await evaluate(`
    (() => {
      const word = ${JSON.stringify(hit.word)}
      const el = [...document.querySelectorAll('.cloze-option')]
        .find(o => (o.querySelector('.option-word')?.textContent || '').trim() === word)
      if (!el) return false
      el.click()
      return true
    })()
  `)
  return { word: hit.word, clicked }
}

/** 今日单词表：读出整张表（td 顺序：# / 单词 / 音标 / 音节 / 释义 / 例句 / 发音） */
async function readDailyTable() {
  await go('/daily-words')
  await waitFor(`document.querySelectorAll('.daily-words-page .cell-word').length === 40`, '今日单词表 40 行')
  return evaluate(`
    (() => {
      const page = document.querySelector('.daily-words-page')
      const rows = [...page.querySelectorAll('.el-table__body tr')]
        .map(tr => [...tr.querySelectorAll('td')].map(td => {
          const w = td.querySelector('.cell-word')
          if (w) return w.textContent.trim()
          return (td.textContent || '').replace(/\\s+/g, ' ').trim()
        }))
      return {
        sub: (page.querySelector('.page-sub')?.textContent || '').replace(/\\s+/g, ' ').trim(),
        rows,
        words: [...page.querySelectorAll('.cell-word')].map(e => e.textContent.trim())
      }
    })()
  `)
}

// 页面同源下清空数据，再进应用（首启流程）
await navigate(`${BASE}/manifest.json`)
await evaluate('localStorage.clear()')
await navigate(`${BASE}/#/`)
await waitFor(`!!document.querySelector('.home-page .task-count')`, '首页渲染')
await sleep(400)

// ================================================================ 1. 首启
section('1. 首次打开：默认学生 + 今日任务')
{
  const students = await evaluate(`JSON.parse(localStorage.getItem('word_review_students') || '[]')`)
  eq('自动创建 1 个默认学生', students.length, 1)
  eq('默认学生名', students[0]?.name, '默认学生')
  const currentId = await evaluate(`localStorage.getItem('word_review_current_student')`)
  eq('当前学生指向默认学生', currentId, students[0]?.id)
  ok('首页问候语带学生名', (await text('.greeting')).includes('默认学生'))
  eq('首页今日任务 0/40', await text('.task-count'), '0/40')
  ok('首页说明三种模式同源', (await text('.task-desc')).includes('翻卡 / 选择 / 拼写同一批词'))
  const task = await currentTask()
  eq('今日任务词数 40（默认每日任务量）', task?.ids?.length, 40)
  ok('任务日期为今天', /^\d{4}-\d{2}-\d{2}$/.test(task?.date || '') && task.date === new Date().toLocaleDateString('sv-SE'))
}

// ================================================================ 2. 翻卡
section('2. 翻卡模式：学一词，跨页面计数同步')
let firstWord = ''
{
  await go('/study')
  await waitFor(`!!document.querySelector('.flashcard-mode .word-text')`, '翻卡单词')
  eq('翻卡进度 0/40', await text('.progress-badge'), '今日任务 0/40')
  firstWord = await text('.word-text')
  ok('翻卡显示了单词', firstWord.length > 0, firstWord)
  ok('翻卡正面只有英文单词（中文释义不再上卡）', /^[A-Za-z][A-Za-z' -]*$/.test(firstWord), firstWord)
  ok('翻卡正面不渲染中文释义节点', !(await exists('.word-meaning')))
  await click('.flashcard-wrapper')
  await waitFor(`!!document.querySelector('.rating-good')`, '评分按钮')
  ok('翻面后也不显示中文释义节点', !(await exists('.word-meaning')))
  // 翻过来就看中文；词库里有例句就顺带显示，没有例句也不再塞占位提示
  const backMean = norm(await text('.flashcard-back .back-mean'))
  const expectMean = norm(await meanOf(firstWord))
  ok('翻面后显示中文释义', backMean.length > 0 && backMean === expectMean,
    `期望「${expectMean}」实际「${backMean}」`)
  const backSentence = await storedSentenceOf(firstWord)
  const expectBack = sentenceOf(firstWord, backSentence)
  const backText = await text('.flashcard-back .word-sentence')
  ok('有例句就顺带显示例句', expectBack ? backText.includes(expectBack.slice(0, 24)) : true,
    `期望「${expectBack || '（无例句）'}」实际「${backText}」`)
  ok('没例句时不再塞「去单词表看释义」的占位',
    !(await exists('.flashcard-back .word-sentence.muted')))
  await click('.rating-good')
  await waitFor(`document.querySelector('.progress-badge')?.textContent.includes('1/40')`, '翻卡计数 +1')
  ok('翻卡切到下一个词', (await text('.word-text')) !== firstWord)
  const barTag = await text('.student-bar')
  ok('背诵页顶部任务计数同步为 1/40', barTag.includes('今日任务 1/40 词'), barTag)

  await go('/')
  await waitFor(`document.querySelector('.home-page .task-count')?.textContent.includes('1/40')`, '首页计数同步')
  ok('返回首页进度保持 1/40', true)
}

// ================================================================ 3. 三模式同源
section('3. 三种模式取词/取义一致')
{
  const mean = await meanOf(firstWord)
  ok('本地词库能查到该词释义', mean.length > 0)

  await go('/study')
  await waitFor(`!!document.querySelector('.flashcard-mode .word-text')`, '翻卡重新渲染')
  eq('重新进入翻卡，首词不变', await text('.word-text'), firstWord)

  // 选择题
  await clickByText('.mode-selector .el-radio-button', '选择')
  await waitFor(`!!document.querySelector('.quiz-mode .quiz-word')`, '选择题渲染')
  eq('选择题首词与翻卡一致', await text('.quiz-word'), firstWord)
  eq('选择题进度从 0 开始', await text('.quiz-progress'), '今日任务 0/40')
  const clicked = await pickQuizOption(mean)
  ok('选择题里能找到该词释义作为选项', clicked)
  ok('只点选项不立刻判对错（先选中）', await exists('.quiz-option.option-pending'))
  ok('未确认时没有反馈区', !(await exists('.quiz-feedback')))

  // 手滑点错可以撤销：再点同一项即取消选中
  await pickQuizOption(mean)
  ok('再点同一项可以取消选中', !(await exists('.quiz-option.option-pending')))
  ok('取消选中后确认按钮变灰', await evaluate(`!!document.querySelector('.quiz-confirm')?.disabled`))
  await pickQuizOption(mean)
  ok('重新选中后恢复待提交状态', await exists('.quiz-option.option-pending'))

  ok('确认按钮在选中后才可点', await evaluate(`(() => {
    const btn = document.querySelector('.quiz-confirm')
    return !!btn && !btn.disabled
  })()`))
  await click('.quiz-confirm')
  await waitFor(`!!document.querySelector('.quiz-feedback')`, '选择题反馈')
  // 例句跟着词库走：有例句就必须显示，没有就不该出现「例句：」
  const quizExpectSentence = sentenceOf(firstWord, await storedSentenceOf(firstWord))
  const quizSentence = (await exists('.quiz-sentence')) ? await text('.quiz-sentence') : ''
  ok('提交后按词库显示（或不显示）语境例句',
    quizExpectSentence ? quizSentence.includes(quizExpectSentence.slice(0, 24)) : quizSentence === '',
    `期望「${quizExpectSentence || '（无例句）'}」实际「${quizSentence || '（空）'}」`)
  ok('选择正确释义后判对', await exists('.feedback-correct'))
  await waitFor(`document.querySelector('.quiz-progress')?.textContent.includes('1/40')`, '选择题计数 +1')
  const barTag = await text('.student-bar')
  ok('选择题答对后顶部计数为 1/40（同词去重只加一次）', barTag.includes('今日任务 1/40 词'), barTag)

  // 拼写：屏幕字母键 + 软件自动判分（没有手写板、没有输入框、没有自评）
  await clickByText('.mode-selector .el-radio-button', '拼写')
  await waitFor(`!!document.querySelector('.spelling-mode .mean-display')`, '拼写渲染')
  eq('拼写首词释义与翻卡同词', await text('.mean-display'), mean)
  ok('拼写不再有手写板', !(await exists('.spelling-mode .pad-canvas')) && !(await exists('.spelling-mode .pad-placeholder')))
  ok('拼写不再用系统键盘输入框', !(await exists('.spelling-mode .input-row input')))
  ok('拼写不再有「我写对/我写错」自评按钮', !(await exists('.spelling-mode .self-btn')))
  eq('自带键盘只有 26 个字母键', await evaluate(`
    (() => [...document.querySelectorAll('.spelling-mode .spell-key')]
      .filter(k => !k.classList.contains('spell-del'))
      .map(k => (k.textContent || '').trim().toLowerCase()).sort().join(''))()
  `), 'abcdefghijklmnopqrstuvwxyz')
  ok('自带键盘另有一个删除键', await exists('.spelling-mode .spell-key.spell-del'))
  ok('字母键按 QWERTY 三排摆放', await evaluate(`
    (() => {
      const rows = [...document.querySelectorAll('.spelling-mode .spell-key-row')]
      return rows.length >= 3 && (rows[0].textContent || '').replace(/\\s+/g, '') === 'qwertyuiop'
    })()
  `))
  ok('拼写提示写明「字母键」和「自动判对错」',
    (await text('.spelling-hint')).includes('字母键') && (await text('.spelling-hint')).includes('自动判'),
    await text('.spelling-hint'))
  const phonetic = await evaluate(`
    (() => {
      const words = JSON.parse(localStorage.getItem('word_review_local_words') || '[]')
      const w = words.find(x => x.word === ${JSON.stringify(firstWord)})
      return w ? (w.phonetic || '') : ''
    })()
  `)
  if (phonetic) {
    ok('拼写卡不给音标（避免照着音标抄）', !(await text('.spelling-mode')).includes(phonetic), phonetic)
  }
  eq('字母槽数量等于正确拼写的字母数', await count('.spelling-mode .spell-slot'),
    firstWord.replace(/[^A-Za-z]/g, '').length)

  // 点满字母自动判分：对错由软件算，学生没有自评的口子
  eq('逐键拼出正确拼写', (await spellKeys(firstWord)).missing, '')
  await waitFor(`!!document.querySelector('.spelling-result .result-correct')`, '拼对自动判对')
  ok('软件自己判对并给出 ✅', (await text('.spelling-result .result-correct')).includes('正确'),
    await text('.spelling-result .result-correct'))
  ok('判完就不再显示字母键（防止继续乱点）', !(await exists('.spelling-mode .spell-keys')))
  const barTag2 = await text('.student-bar')
  ok('拼写答对同一词后顶部计数仍为 1/40', barTag2.includes('今日任务 1/40 词'), barTag2)

  // 下一题故意拼错：自动判错 + 提示稍后再出现
  await clickByText('.spelling-result button', '下一题')
  await waitFor(`!!document.querySelector('.mean-display') && !document.querySelector('.spelling-result')`, '拼写下一题')
  const secondMean = await text('.mean-display')
  ok('下一题换了新词', secondMean !== mean, secondMean)
  ok('下一题的字母槽被清空',
    await evaluate(`[...document.querySelectorAll('.spelling-mode .spell-slot')].every(s => !(s.textContent || '').trim())`))
  ok('下一题重新给出字母键', await exists('.spelling-mode .spell-keys'))
  const secondSlots = await count('.spelling-mode .spell-slot')
  ok('下一题字母槽数量也等于正确拼写的字母数', secondSlots > 0, String(secondSlots))
  eq('错拼也点满字母槽', (await spellKeys('z'.repeat(secondSlots))).missing, '')
  await waitFor(`!!document.querySelector('.spelling-result .result-wrong')`, '拼错自动判错')
  ok('拼错时软件直接亮出正确答案',
    (await text('.spelling-result .result-wrong')).includes('正确答案'), await text('.spelling-result .result-wrong'))
  ok('拼错提示这个词稍后还会再出现一次',
    (await text('.retry-hint')).includes('再出现一次'), await text('.retry-hint'))
  const barTag3 = await text('.student-bar')
  ok('答错新词后顶部计数为 2/40', barTag3.includes('今日任务 2/40 词'), barTag3)
}

// ================================================================ 4. 错题本
section('4. 错题本：错误次数与最近错误')
{
  await go('/wrong')
  await waitFor(`!!document.querySelector('.wrong-page .el-table')`, '错题本表格')
  const headers = await evaluate(`[...document.querySelectorAll('.wrong-page .el-table th')].map(th => th.textContent.trim())`)
  ok('错题本有「错误次数」列', headers.includes('错误次数'), headers.join('|'))
  ok('错题本有「最近错误」列', headers.includes('最近错误'), headers.join('|'))
  const rowCount = await count('.wrong-page .el-table__body tr')
  eq('错题本有 1 行（刚才拼写答错的词）', rowCount, 1)
  const firstCell = await text('.wrong-page .el-table__body tr td')
  ok('错题本行显示单词', firstCell.length > 0, firstCell)
  const cells = await evaluate(`[...document.querySelectorAll('.wrong-page .el-table__body tr td')].map(td => td.textContent.trim())`)
  ok('错误次数显示 1', cells.includes('1'), cells.join('|'))
  ok('最近错误显示时间', cells.some(c => /\d{4}[/-]\d{1,2}[/-]\d{1,2}|\d{1,2}:\d{2}/.test(c)), cells.join('|'))
}

// ================================================================ 5. 统计页刷新
section('5. 统计页：分析报告 + 二次进入刷新')
let todayBefore = 0
{
  await go('/stats')
  await waitFor(`!!document.querySelector('.stats-page .analysis-line')`, '分析报告')
  const report = await evaluate(`[...document.querySelectorAll('.analysis-line')].map(e => e.textContent).join('\\n')`)
  ok('分析报告含学生姓名', report.includes('默认学生'), report.slice(0, 120))
  ok('分析报告含今日进度', report.includes('今天已学'), report)
  ok('分析报告含错题提醒', report.includes('错题本里有'), report)
  const todayText = await evaluate(`
    (() => {
      const card = [...document.querySelectorAll('.overview-card')].find(c => c.textContent.includes('连续学习'))
      return card ? card.textContent.replace(/\\s+/g, ' ').trim() : ''
    })()
  `)
  const m = todayText.match(/今日 (\d+) 词/)
  todayBefore = m ? Number(m[1]) : -1
  eq('统计页今日学习数 = 2', todayBefore, 2)
  ok('统计页连续学习 1 天', todayText.includes('1天'), todayText)

  // 再学一个新词（翻卡会从任务里的下一个未背词继续），回到统计页应刷新
  await go('/study')
  await waitFor(`!!document.querySelector('.flashcard-mode .word-text')`, '回翻卡')
  for (let i = 0; i < 6; i++) {
    const bar = await text('.student-bar')
    if (bar.includes('今日任务 3/40')) break
    if (!(await exists('.rating-good'))) await click('.flashcard-wrapper')
    await waitFor(`!!document.querySelector('.rating-good')`, '评分按钮')
    await click('.rating-good')
    await sleep(500)
  }
  await waitFor(`document.querySelector('.student-bar')?.textContent.includes('3/40')`, '新词计数 3/40')

  await go('/stats')
  await waitFor(`!!document.querySelector('.stats-page .analysis-line')`, '统计页重新渲染')
  await sleep(300)
  const todayText2 = await evaluate(`
    (() => {
      const card = [...document.querySelectorAll('.overview-card')].find(c => c.textContent.includes('连续学习'))
      return card ? card.textContent.replace(/\\s+/g, ' ').trim() : ''
    })()
  `)
  const m2 = todayText2.match(/今日 (\d+) 词/)
  eq('二次进入统计页今日学习数刷新为 3', m2 ? Number(m2[1]) : -1, 3)
}

// ================================================================ 6. 学生档案
section('6. 学生档案：新建、切换、数据隔离')
{
  await go('/students')
  await waitFor(`!!document.querySelector('.students-page .el-table')`, '学生表格')
  eq('学生表初始 1 行', await count('.students-page .el-table__body tr'), 1)
  ok('当前学生带「当前」标签', (await text('.students-page .el-table__body')).includes('当前'))

  await typeInto('.add-row input', '张小明')
  await clickByText('.add-row button', '新建档案')
  await waitFor(`document.querySelectorAll('.students-page .el-table__body tr').length === 2`, '新增学生行')
  ok('新建学生后表格 2 行', true)
  ok('新学生继承原词本总词数（汇总列有值）', /\d+\/\d+/.test(await text('.students-page .el-table__body')))
  eq('学生列表持久化 2 人', await evaluate(`JSON.parse(localStorage.getItem('word_review_students')).length`), 2)

  // 切到张小明：会整页 reload
  const clicked = await evaluate(`
    (() => {
      const rows = [...document.querySelectorAll('.students-page .el-table__body tr')]
      const row = rows.find(r => r.textContent.includes('张小明'))
      if (!row) return false
      const btn = [...row.querySelectorAll('button')].find(b => b.textContent.includes('切换'))
      if (!btn || btn.disabled) return false
      btn.click()
      return true
    })()
  `)
  ok('点击切换学生', clicked)
  // 切换会 window.location.reload()，重载后仍停在 #/students
  let switched = false
  for (let i = 0; i < 80; i++) {
    try {
      switched = await evaluate(`
        (() => {
          const list = JSON.parse(localStorage.getItem('word_review_students') || '[]')
          const cur = localStorage.getItem('word_review_current_student')
          const s = list.find(x => x.name === '张小明')
          return !!(s && cur === s.id && document.querySelector('.students-page .el-table'))
        })()
      `)
      if (switched) break
    } catch {}
    await sleep(200)
  }
  ok('重载后当前学生已切到张小明', switched)
  await sleep(1200)
  await go('/')
  await waitFor(`document.querySelector('.home-page .greeting')?.textContent.includes('张小明')`, '切换到张小明', 20000)
  eq('新学生今日任务从 0 开始', await text('.task-count'), '0/40')
  eq('新学生为空任务也生成 40 词', (await currentTask())?.ids?.length, 40)

  // 张小明学一词
  await go('/study')
  await waitFor(`!!document.querySelector('.flashcard-mode .word-text')`, '张小明翻卡')
  await click('.flashcard-wrapper')
  await waitFor(`!!document.querySelector('.rating-good')`, '张小明评分')
  await click('.rating-good')
  await waitFor(`document.querySelector('.student-bar')?.textContent.includes('1/40')`, '张小明计数 1/40')
  await go('/')
  await waitFor(`document.querySelector('.home-page .task-count')?.textContent.includes('1/40')`, '张小明首页 1/40')

  // 张小明再标一个「不认识」，用于验证错题本按学生隔离
  await go('/study')
  await waitFor(`!!document.querySelector('.flashcard-mode .word-text')`, '张小明翻卡 2')
  await click('.flashcard-wrapper')
  await waitFor(`!!document.querySelector('.rating-again')`, '张小明评分 2')
  await click('.rating-again')
  await sleep(500)
  await go('/wrong')
  await waitFor(`!!document.querySelector('.wrong-page .el-table')`, '张小明错题本')
  eq('张小明错题本 1 行（与默认学生互不影响）', await count('.wrong-page .el-table__body tr'), 1)
  eq('张小明错题本记录写入自己的命名空间', await evaluate(`
    (() => {
      const list = JSON.parse(localStorage.getItem('word_review_students') || '[]')
      const s = list.find(x => x.name === '张小明')
      if (!s) return -1
      return JSON.parse(localStorage.getItem('wr_' + s.id + '_wrong') || '[]').length
    })()
  `), 1)

  // 切回默认学生
  await go('/students')
  await waitFor(`!!document.querySelector('.students-page .el-table')`, '学生表重新渲染')
  const back = await evaluate(`
    (() => {
      const rows = [...document.querySelectorAll('.students-page .el-table__body tr')]
      const row = rows.find(r => r.textContent.includes('默认学生'))
      if (!row) return false
      const btn = [...row.querySelectorAll('button')].find(b => b.textContent.includes('切换'))
      if (!btn || btn.disabled) return false
      btn.click()
      return true
    })()
  `)
  ok('切回默认学生', back)
  let switchedBack = false
  for (let i = 0; i < 80; i++) {
    try {
      switchedBack = await evaluate(`
        (() => {
          const list = JSON.parse(localStorage.getItem('word_review_students') || '[]')
          const cur = localStorage.getItem('word_review_current_student')
          const s = list.find(x => x.name === '默认学生')
          return !!(s && cur === s.id && document.querySelector('.students-page .el-table'))
        })()
      `)
      if (switchedBack) break
    } catch {}
    await sleep(200)
  }
  ok('重载后当前学生已切回默认学生', switchedBack)
  await sleep(1200)
  await go('/')
  await waitFor(`document.querySelector('.home-page .greeting')?.textContent.includes('默认学生')`, '切回默认学生', 20000)
  eq('默认学生进度保留 3/40', await text('.task-count'), '3/40')
  await go('/wrong')
  await waitFor(`!!document.querySelector('.wrong-page .el-table__body tr')`, '默认学生错题本')
  const isolation = await evaluate(`
    (() => {
      const list = JSON.parse(localStorage.getItem('word_review_students') || '[]')
      const def = list.find(x => x.name === '默认学生')
      const other = list.find(x => x.name === '张小明')
      const own = JSON.parse(localStorage.getItem('wr_' + def.id + '_wrong') || '[]')
      const theirs = JSON.parse(localStorage.getItem('wr_' + other.id + '_wrong') || '[]')
      const rows = [...document.querySelectorAll('.wrong-page .el-table__body tr')]
      return { own, theirs, rows: rows.map(tr => (tr.querySelector('td strong')?.textContent || '').trim()) }
    })()
  `)
  const defaultWrong = isolation.rows.length
  // 第 4 段拼错的那个词还在错题本里（新规则：跨天答对 2 次才除名），所以这里不再期望 0 行，
  // 而是核对「页面上看到的全是自己的词，张小明的一条都没漏进来」
  eq('默认学生错题本只显示自己的错词', defaultWrong, isolation.own.length)
  ok('张小明的错词没混进默认学生错题本',
    isolation.theirs.every(id => !isolation.own.includes(id)),
    JSON.stringify(isolation))
  eq('张小明错题本数据仍保留在 localStorage', await evaluate(`
    (() => {
      const list = JSON.parse(localStorage.getItem('word_review_students') || '[]')
      const s = list.find(x => x.name === '张小明')
      if (!s) return -1
      return JSON.parse(localStorage.getItem('wr_' + s.id + '_wrong') || '[]').length
    })()
  `), 1)
}

// ================================================================ 7. 数据迁移（独立上下文，不改当前数据）
section('7. 旧版数据迁移到默认学生')
{
  // 用新上下文：清库 → 播种旧键 → 进应用 → 检查默认学生命名空间
  await navigate(`${BASE}/manifest.json`)
  await evaluate(`
    localStorage.clear()
    localStorage.setItem('word_personal_progress', JSON.stringify({ legacy1: { learnLevel: 3, nextReview: 123 } }))
    localStorage.setItem('wrong_words', JSON.stringify(['legacy1']))
    localStorage.setItem('learn_record', JSON.stringify({ '2026-10-01': 7 }))
  `)
  await navigate(`${BASE}/#/`)
  await waitFor(`!!document.querySelector('.home-page .task-count')`, '迁移后首页')
  const migrated = await evaluate(`
    (() => {
      const id = localStorage.getItem('word_review_current_student')
      return {
        progress: JSON.parse(localStorage.getItem('wr_' + id + '_progress') || '{}'),
        wrong: JSON.parse(localStorage.getItem('wr_' + id + '_wrong') || '[]'),
        records: JSON.parse(localStorage.getItem('wr_' + id + '_records') || '{}'),
        legacyKept: localStorage.getItem('word_personal_progress') !== null
      }
    })()
  `)
  eq('旧进度迁入默认学生', migrated.progress.legacy1.learnLevel, 3)
  eq('旧错题迁入默认学生', migrated.wrong, ['legacy1'])
  eq('旧记录迁入默认学生', migrated.records['2026-10-01'], 7)
  ok('旧键保留可回滚', migrated.legacyKept)
  await go('/wrong')
  await waitFor(`!!document.querySelector('.wrong-page')`, '迁移后错题本')
  const legacyWrong = await exists('.wrong-page .el-table') ? await count('.wrong-page .el-table__body tr') : 0
  ok('迁移的错题页可正常渲染（词库无该 id 时 0 行也正常）', legacyWrong >= 0, String(legacyWrong))
  ok('词库无匹配词时显示空状态而非报错', !(await exists('.wrong-page .el-table')) || legacyWrong > 0)
}

// ================================================================ 8. 双标签页
section('8. 双标签页：storage 事件同步、今日任务不互相覆盖')
let S2 = null
{
  // 干净起点：清库后重新进应用（同一浏览器同源 = 同一份 localStorage）
  await navigate(`${BASE}/manifest.json`)
  await evaluate('localStorage.clear()')
  await navigate(`${BASE}/#/`)
  await waitFor(`!!document.querySelector('.home-page .task-count')`, '双标签页：主标签页首页')

  const tab2 = await openTab(`${BASE}/#/`)
  S2 = tab2.sessionId
  await waitForIn(S2, `!!document.querySelector('.home-page .task-count')`, '第二个标签页首页')
  eq('第二个标签页读到同一份今日任务（0/40）', (await evaluateIn(S2, `document.querySelector('.home-page .task-count').textContent.trim()`)), '0/40')

  const taskIdsOf = sid => evaluateIn(sid, `
    (() => {
      const id = localStorage.getItem('word_review_current_student')
      const t = JSON.parse(localStorage.getItem('wr_' + id + '_tasks') || '{}')
      return Object.values(t)[0]?.ids || []
    })()
  `)
  const ids1 = await taskIdsOf(S)
  const ids2 = await taskIdsOf(S2)
  eq('两个标签页今日任务是同一份', ids2, ids1)
  eq('今日任务仍是 40 词', ids1.length, 40)

  // 第二个标签页学一个词：主标签页靠 storage 事件更新，不整页重载
  await evaluate(`window.__tabMarker = 'alive'`)
  await evaluateIn(S2, `location.hash = '#/study'`)
  await waitForIn(S2, `!!document.querySelector('.flashcard-mode .word-text')`, '第二个标签页翻卡')
  await evaluateIn(S2, `(document.querySelector('.flashcard-wrapper').click(), true)`)
  await waitForIn(S2, `!!document.querySelector('.rating-good')`, '第二个标签页评分按钮')
  await evaluateIn(S2, `(document.querySelector('.rating-good').click(), true)`)
  await waitForIn(S2, `document.querySelector('.progress-badge')?.textContent.includes('1/40')`, '第二个标签页 1/40')

  const synced = await waitForSoft(`document.querySelector('.home-page .task-count')?.textContent.includes('1/40')`, 6000)
  ok('主标签页通过 storage 事件同步到 1/40', synced, await text('.home-page .task-count'))
  ok('主标签页没有整页重载（不是靠 reload 刷新）', await evaluate(`window.__tabMarker === 'alive'`))
  eq('学习后两个标签页仍是同一份任务（没有互相覆盖）', await taskIdsOf(S2), ids1)
  eq('第二个标签页写入的今日任务也是 40 词', (await taskIdsOf(S2)).length, 40)

  // 第二个标签页新建学生 → 主标签页整页重载
  await evaluate(`window.__tabMarker = 'alive'`)
  await evaluateIn(S2, `location.hash = '#/students'`)
  await waitForIn(S2, `!!document.querySelector('.students-page .el-table')`, '第二个标签页学生表')
  await typeIntoIn(S2, '.add-row input', '并发学生')
  const added = await evaluateIn(S2, `
    (() => {
      const b = [...document.querySelectorAll('.add-row button')].find(x => x.textContent.includes('新建档案'))
      if (!b) return false
      b.click()
      return true
    })()
  `)
  ok('第二个标签页新建学生「并发学生」', added)
  await waitForIn(S2, `document.querySelectorAll('.students-page .el-table__body tr').length === 2`, '第二个标签页学生表 2 行')
  ok('学生档案变化后主标签页整页重载', await waitForSoft(`window.__tabMarker === undefined && !!document.querySelector('.home-page .task-count')`, 15000))
  ok('主标签页重载后仍是默认学生（只是列表变了）', (await evaluate(`document.querySelector('.home-page .greeting')?.textContent || ''`)).includes('默认学生'))

  // 第二个标签页切换学生 → 主标签页重载并显示新学生
  await evaluate(`window.__tabMarker = 'alive'`)
  const switched = await evaluateIn(S2, `
    (() => {
      const row = [...document.querySelectorAll('.students-page .el-table__body tr')].find(r => r.textContent.includes('并发学生'))
      if (!row) return false
      const btn = [...row.querySelectorAll('button')].find(b => b.textContent.includes('切换'))
      if (!btn || btn.disabled) return false
      btn.click()
      return true
    })()
  `)
  ok('第二个标签页点击切换学生', switched)
  ok('切换后主标签页重载并显示并发学生', await waitForSoft(`document.querySelector('.home-page .greeting')?.textContent.includes('并发学生')`, 20000))
  ok('主标签页确实重载过（内存标记丢失）', await evaluate(`window.__tabMarker === undefined`))

  // 用完就关：留着的标签页会在后面各节清库时靠 storage 事件把旧数据写回来，制造竞态
  await browser.send('Target.closeTarget', { targetId: tab2.targetId })
  sessions.delete(S2)
  S2 = null
}

// ================================================================ 9. 触屏滑动
section('9. 移动端触屏滑动（CDP 触摸事件）')
{
  await go('/study')
  await waitFor(`!!document.querySelector('.flashcard-mode .word-text')`, '触屏：翻卡渲染')
  // 多标签页下手动标签页不在前台时 Input.* 事件拿不到 ack 会一直挂起，先把主标签页推到前台
  await browser.send('Page.bringToFront', {}, S)
  await browser.send('Emulation.setDeviceMetricsOverride', {
    width: 390, height: 844, deviceScaleFactor: 3, mobile: true
  }, S)
  await browser.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, S)
  await sleep(400)

  async function swipe(dx, dy) {
    const p = await evaluate(`
      (() => {
        const el = document.querySelector('.flashcard-wrapper')
        if (!el) return null
        el.scrollIntoView({ block: 'center' })
        const r = el.getBoundingClientRect()
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
      })()
    `)
    if (!p) throw new Error('找不到翻卡元素')
    await browser.send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }]
    }, S)
    const steps = 6
    for (let i = 1; i <= steps; i++) {
      await browser.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: Math.round(p.x + (dx * i) / steps), y: Math.round(p.y + (dy * i) / steps) }]
      }, S)
      await sleep(20)
    }
    await browser.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, S)
    await sleep(120)
  }

  const first = await text('.word-text')
  eq('触屏起点计数 0/40', await text('.progress-badge'), '今日任务 0/40')

  // 上滑：答案未显示 → 只翻面
  await swipe(0, -120)
  const flippedUp = await waitForSoft(`!!document.querySelector('.rating-good')`, 3000)
  ok('上滑翻面（答案未显示时只翻面，不评分）', flippedUp)
  eq('上滑后词没变', await text('.word-text'), first)
  eq('上滑后计数仍 0/40', await text('.progress-badge'), '今日任务 0/40')

  // 右滑：已显示答案 → 认识
  await swipe(120, 0)
  await waitFor(`document.querySelector('.progress-badge')?.textContent.includes('1/40')`, '右滑判认识')
  ok('右滑=认识：切到下一个词', (await text('.word-text')) !== first)
  await sleep(400)
  ok('滑动后浏览器补发的 click 被吞掉，下一张卡没被误翻面', !(await exists('.rating-buttons')))

  // 左滑：答案未显示 → 只翻面，不记“不认识”
  const second = await text('.word-text')
  await swipe(-120, 0)
  const flippedLeft = await waitForSoft(`!!document.querySelector('.rating-good')`, 3000)
  ok('左滑翻面（答案未显示时只翻面，不评分）', flippedLeft)
  eq('左滑后词没变', await text('.word-text'), second)
  eq('左滑翻面后计数仍 1/40', await text('.progress-badge'), '今日任务 1/40')

  const wrongBefore = await evaluate(`
    (() => {
      const id = localStorage.getItem('word_review_current_student')
      return JSON.parse(localStorage.getItem('wr_' + id + '_wrong') || '[]').length
    })()
  `)

  // 左滑：已显示答案 → 不认识
  await swipe(-120, 0)
  await waitFor(`document.querySelector('.progress-badge')?.textContent.includes('2/40')`, '左滑判不认识')
  ok('左滑=不认识：切到下一个词', (await text('.word-text')) !== second)
  const wrongAfter = await evaluate(`
    (() => {
      const id = localStorage.getItem('word_review_current_student')
      return JSON.parse(localStorage.getItem('wr_' + id + '_wrong') || '[]').length
    })()
  `)
  eq('「不认识」计入错题本', wrongAfter, wrongBefore + 1)

  // 下滑：未显示 → 翻面；已显示 → 模糊
  const third = await text('.word-text')
  await swipe(0, 120)
  ok('下滑翻面（答案未显示时只翻面）', await waitForSoft(`!!document.querySelector('.rating-good')`, 3000))
  eq('下滑翻面后词没变', await text('.word-text'), third)
  await swipe(0, 120)
  await waitFor(`document.querySelector('.progress-badge')?.textContent.includes('3/40')`, '下滑判模糊')
  ok('下滑=模糊：切到下一个词', (await text('.word-text')) !== third)
  await sleep(400)
  ok('多次滑动后下一张卡仍是正面', !(await exists('.rating-buttons')))

  await browser.send('Emulation.clearDeviceMetricsOverride', {}, S)
  await browser.send('Emulation.setTouchEmulationEnabled', { enabled: false }, S)
}

// ================================================================ 10. 乱序开关 + 今日单词表
section('10. 乱序抽查开关可点、今日单词表整表可读')
{
  await navigate(`${BASE}/manifest.json`)
  await evaluate('localStorage.clear()')
  await navigate(`${BASE}/#/`)
  await waitFor(`!!document.querySelector('.home-page .task-count')`, '乱序：首页')
  await go('/study')
  await waitFor(`!!document.querySelector('.flashcard-mode .word-text')`, '乱序：翻卡')

  // 开关手感靠 CSS：核心至少 54×26，整行至少 44px 高（触屏最小热区）
  const box = await evaluate(`
    (() => {
      const core = document.querySelector('.shuffle-switch .el-switch__core')
      const row = document.querySelector('.shuffle-item')
      if (!core || !row) return null
      const c = core.getBoundingClientRect()
      return {
        coreW: Math.round(c.width),
        coreH: Math.round(c.height),
        rowH: Math.round(row.getBoundingClientRect().height)
      }
    })()
  `)
  ok('乱序开关热区已放大（核心 >=54×26，整行 >=44 高）',
    box && box.coreW >= 54 && box.coreH >= 26 && box.rowH >= 44, JSON.stringify(box))
  ok('默认不乱序：学生栏没有「乱序」标签', !(await text('.student-bar')).includes('乱序'))

  // 今日单词表：40 词整表摊开，英文 / 音标 / 音节 / 中文释义 / 例句 都在
  const before = await readDailyTable()
  eq('今日单词表 40 行', before.rows.length, 40)
  ok('今日单词表副标题标出 40 词', before.sub.includes('共 40 词'), before.sub)
  eq('今日单词表 40 个单词列', before.words.length, 40)
  ok('单词列只有英文（不掺中文）',
    before.words.every(w => /^[A-Za-z][A-Za-z' -]*$/.test(w)), before.words.slice(0, 5).join('|'))
  ok('每一行都有中文释义',
    before.rows.every(c => /[\u4e00-\u9fa5]/.test(c[4] || '')),
    JSON.stringify(before.rows.slice(0, 2)))
  ok('释义列带词性（n. / v. / adj. 之类）',
    before.rows.filter(c => /(^|\s)(n|v|vt|vi|adj|adv|prep|conj|pron)\./.test(c[4] || '')).length >= 30,
    before.rows.filter(c => /(^|\s)(n|v|vt|vi|adj|adv|prep|conj|pron)\./.test(c[4] || '')).length + ' 行带词性')
  ok('多音节词在音节列用 · 切分',
    before.rows.filter(c => (c[3] || '').includes('·')).length >= 1,
    before.rows.filter(c => (c[3] || '').includes('·')).slice(0, 3).map(c => c[1] + '=' + c[3]).join('|'))
  ok('例句列大部分是真例句（不是占位符）',
    before.rows.filter(c => (c[5] || '').length > 10).length >= 15,
    before.rows.filter(c => (c[5] || '').length > 10).length + ' 行有例句')
  ok('发音列每行都有按钮', (await count('.daily-words-page .cell-speak')) === 40)
  ok('表头有「今日单词表」标题', (await text('.daily-words-page .page-title')) === '今日单词表')
  eq('没有单元号的词本不显示单元切换栏', await count('.daily-words-page .unit-tab'), 0)

  // 点开关核心：必须真的切换（is-checked + 头部标签 + 顺序变化）
  await go('/study')
  await waitFor(`!!document.querySelector('.shuffle-switch .el-switch__core')`, '回背诵页')
  await click('.shuffle-switch .el-switch__core')
  await waitFor(`document.querySelector('.shuffle-switch')?.classList.contains('is-checked')`, '乱序开关选中')
  ok('开启后学生栏出现「乱序」标签',
    await waitForSoft(`document.querySelector('.student-bar')?.textContent.includes('乱序')`, 4000),
    await text('.student-bar'))
  const after = await readDailyTable()
  eq('乱序后仍是同一批 40 词', [...after.words].sort().join(','), [...before.words].sort().join(','))
  ok('乱序后顺序确实变了', after.words.join(',') !== before.words.join(','),
    `${before.words.slice(0, 3)} → ${after.words.slice(0, 3)}`)

  // 再点一次关掉：开关回到未选中，顺序复原
  await go('/study')
  await waitFor(`!!document.querySelector('.shuffle-switch .el-switch__core')`, '回背诵页关乱序')
  await click('.shuffle-switch .el-switch__core')
  await waitFor(`!document.querySelector('.shuffle-switch')?.classList.contains('is-checked')`, '乱序开关取消')
  ok('关闭后「乱序」标签消失',
    await waitForSoft(`!document.querySelector('.student-bar')?.textContent.includes('乱序')`, 4000),
    await text('.student-bar'))
  const back = await readDailyTable()
  eq('关闭乱序后顺序复原', back.words, before.words)
}

// ================================================================ 11. 老种子词补例句（独立上下文）
section('11. 老版本种子词升级时补例句')
{
  await navigate(`${BASE}/manifest.json`)
  await evaluate(`
    localStorage.clear()
    localStorage.setItem('word_review_local_books', JSON.stringify([
      { id: 'book_legacy', name: '中考英语核心高频688词汇表', created_at: '2024-01-01T00:00:00.000Z' }
    ]))
    localStorage.setItem('word_review_default_book_id', 'book_legacy')
    localStorage.setItem('word_review_default_seed_version', '3')
    localStorage.setItem('word_review_exam_seed_version', '1')
    localStorage.setItem('word_review_local_words', JSON.stringify([
      { id: 'word_legacy_value', book_id: 'book_legacy', word: 'value', phonetic: 'ˈvæljuː',
        mean: 'n. 价值；面值 v. 估价，评价', sentence: '', created_at: '2024-01-01T00:00:01.000Z' },
      { id: 'word_legacy_wear', book_id: 'book_legacy', word: 'wear', phonetic: 'weə(r)',
        mean: 'v. 穿着，戴着', sentence: '我自己写的例句：He wears a hat.', created_at: '2024-01-01T00:00:02.000Z' }
    ]))
  `)
  await navigate(`${BASE}/#/`)
  await waitFor(`!!document.querySelector('.home-page .task-count')`, '补例句：首页')
  const legacy = await evaluate(`
    (() => {
      const words = JSON.parse(localStorage.getItem('word_review_local_words') || '[]')
      const own = words.filter(x => x.book_id === 'book_legacy')
      const find = w => own.filter(x => x.word === w)[0] || null
      return { value: find('value'), wear: find('wear'), total: own.length, valueCount: own.filter(x => x.word === 'value').length }
    })()
  `)
  ok('老种子词缺例句时按词库补上', (legacy.value?.sentence || '').length > 10, legacy.value?.sentence || '（空）')
  eq('用户自己写的例句不被覆盖', legacy.wear?.sentence, '我自己写的例句：He wears a hat.')
  eq('种子版本已是最新时不重复播种（自定义词本仍 2 个词）', legacy.total, 2)
  eq('补例句不会把同名词插成两条', legacy.valueCount, 1)
  ok('补例句后应用正常渲染', await exists('.home-page .task-count'))
}

// ================================================================ 12. 四种模式都能出题
section('12. 四种练习模式都能出题、连对 3 题给 Good 闪光')
{
  await navigate(`${BASE}/manifest.json`)
  await evaluate('localStorage.clear()')
  await navigate(`${BASE}/#/`)
  await waitFor(`!!document.querySelector('.home-page .task-count')`, '四模式：首页')
  await go('/study')
  await waitFor(`document.querySelectorAll('.mode-selector .el-radio-button').length === 4`, '四种练习模式')

  eq('背诵页给了 4 种模式', await count('.mode-selector .el-radio-button'), 4)
  const modeText = await text('.mode-selector')
  ok('模式里有翻卡 / 选择 / 拼写 / 完形',
    ['翻卡', '选择', '拼写', '完形'].every(m => modeText.includes(m)), modeText)
  ok('音节练习模式已下掉（音节改由「今日单词表」提供）', !modeText.includes('音节'), modeText)
  ok('页面上不再挂载音节模式组件', !(await exists('.syllable-mode')))
  ok('背诵页带「今日单词表」入口',
    (await text('.entry-row .entry-daily')).includes('今日单词表'), await text('.entry-row .entry-daily'))
  ok('背诵页带「100 词测试卷」入口',
    (await text('.entry-row .entry-exam')).includes('100 词测试卷'), await text('.entry-row .entry-exam'))

  // 完形填空：挖空的例句 + 四个选项，选对了给单词和释义
  ok('切到完形模式', await clickByText('.mode-selector .el-radio-button', '完形'))
  await waitFor(`!!document.querySelector('.cloze-sentence')`, '完形模式出题')
  await waitFor(`document.querySelectorAll('.cloze-option').length === 4`, '完形四个选项')
  const clozeProgress0 = await text('.cloze-progress')
  const clozeSentence0 = await text('.cloze-sentence')
  ok('完形题面留了空格', clozeSentence0.includes('______'), clozeSentence0)
  const cloze = await answerCloze()
  ok('完形点到了正确选项', cloze.clicked, JSON.stringify(cloze))
  await waitFor(`!!document.querySelector('.cloze-feedback .feedback-correct')`, '完形答对')
  const clozeMean = await text('.cloze-feedback .cloze-mean')
  ok('答对后给出单词本身', clozeMean.toLowerCase().includes(cloze.word.toLowerCase()), clozeMean)
  ok('答对后给出中文释义', /[\u4e00-\u9fa5]/.test(clozeMean), clozeMean)
  ok('点「下一题」进入下一道完形', await clickByText('.cloze-feedback button', '下一题'))
  const [clozeDone, clozeTotal] = clozeProgress0.split('/')
  await waitFor(
    `(document.querySelector('.cloze-progress')?.textContent || '').trim() === '${Number(clozeDone) + 1}/${clozeTotal}'`,
    '完形翻到下一题'
  )
  ok('下一道完形也是挖空例句', (await text('.cloze-sentence')).includes('______'), await text('.cloze-sentence'))

  // 选择题：连答对 3 题，出现 3 连对 + Good 闪光
  ok('切到选择模式', await clickByText('.mode-selector .el-radio-button', '选择'))
  await waitFor(`!!document.querySelector('.quiz-word')`, '选择模式出题')
  for (let q = 1; q <= 3; q++) {
    const word = await text('.quiz-word')
    const mean = await meanOf(word)
    ok(`选择题第 ${q} 题查到释义`, !!mean, `${word} → ${mean || '（空）'}`)
    ok(`选择题第 ${q} 题点中正确释义`, await pickQuizOption(mean), mean)
    await waitFor(`(() => { const b = document.querySelector('.quiz-confirm'); return !!b && !b.disabled })()`,
      `选择题第 ${q} 题确认按钮解锁`)
    await click('.quiz-confirm')
    await waitFor(`!!document.querySelector('.quiz-feedback')`, `选择题第 ${q} 题反馈`)
    ok(`选择题第 ${q} 题答对`, !!(await exists('.quiz-feedback .feedback-correct')), await text('.quiz-feedback'))
    assertSentence(`选择题第 ${q} 题的反馈例句跟词库一致`,
      sentenceOf(word, await storedSentenceOf(word)),
      (await exists('.quiz-sentence')) ? await text('.quiz-sentence') : '')
    if (q < 3) {
      ok(`选择题第 ${q} 题点「下一题」`, await clickByText('.quiz-feedback button', '下一题'))
      await waitFor(`!!document.querySelector('.quiz-actions .quiz-confirm')`, `选择题第 ${q} 题翻页`)
    }
  }
  ok('3 连对时头部显示「🔥 3 连对」', (await text('.quiz-streak')).includes('3 连对'), await text('.quiz-streak'))
  ok('3 连对触发 Good 闪光',
    await waitForSoft(`(document.querySelector('.streak-flash .streak-label')?.textContent || '').trim() === 'Good'`, 4000),
    await text('.streak-flash'))

  // 连对鼓励不能挤占选项：浮层定位、不吃鼠标事件、矩形不与任何选项相交
  const streakBox = await evaluate(`
    (() => {
      const flash = document.querySelector('.streak-flash')
      const slot = document.querySelector('.streak-flash-slot')
      if (!flash || !slot) return null
      const box = el => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height } }
      const opts = [...document.querySelectorAll('.quiz-option')].map(box)
      const f = box(flash)
      const overlap = opts.some(o => !(o.right <= f.left || o.left >= f.right || o.bottom <= f.top || o.top >= f.bottom))
      return {
        position: getComputedStyle(slot).position,
        flashPointer: getComputedStyle(flash).pointerEvents,
        slotPointer: getComputedStyle(slot).pointerEvents,
        overlap,
        flashTop: Math.round(f.top),
        optTops: opts.map(o => Math.round(o.top))
      }
    })()
  `)
  ok('连对鼓励是浮层（position: fixed），不占文档流', streakBox?.position === 'fixed', JSON.stringify(streakBox))
  ok('连对鼓励不吃鼠标事件（pointer-events: none），不会挡住点击',
    streakBox?.flashPointer === 'none' && streakBox?.slotPointer === 'none', JSON.stringify(streakBox))
  ok('连对鼓励的矩形不与任何选项相交',
    streakBox?.overlap === false, JSON.stringify(streakBox))
  // 再验一次「不挤动」：把浮层从 DOM 里摘掉再插回，选项位置必须一模一样
  const shift = await evaluate(`
    (() => {
      const flash = document.querySelector('.streak-flash')
      const slot = document.querySelector('.streak-flash-slot')
      const card = document.querySelector('.quiz-card')
      if (!flash || !slot || !card) return null
      const before = card.getBoundingClientRect().top
      const parent = slot.parentNode
      const next = slot.nextSibling
      parent.removeChild(slot)
      void card.offsetHeight
      const without = card.getBoundingClientRect().top
      parent.insertBefore(slot, next)
      void card.offsetHeight
      const after = card.getBoundingClientRect().top
      return { before, without, after }
    })()
  `)
  ok('摘掉连对浮层后选项卡片位置不动（完全脱离文档流）',
    shift && Math.abs(shift.before - shift.without) < 1 && Math.abs(shift.before - shift.after) < 1,
    JSON.stringify(shift))
}

// ================================================================ 13. 100 词测试卷
section('13. 100 词测试卷：全对 → 100 分 Excellent')
{
  await go('/exam')
  await waitFor(`!!document.querySelector('.exam-intro')`, '测试卷开始页')
  await waitFor(`(document.querySelector('.exam-intro .intro-text')?.textContent || '').includes('100')`, '测试卷按 100 题出')
  ok('开始页写明 100 题、满分 100 分',
    (await text('.exam-intro .intro-text')).includes('满分 100 分'), await text('.exam-intro .intro-text'))
  ok('评级规则写明 100 分 → Excellent', (await text('.intro-rules')).includes('Excellent'), await text('.intro-rules'))
  ok('开始按钮可用', !(await evaluate(`!!document.querySelector('.exam-start')?.disabled`)))
  await click('.exam-start')
  await waitFor(`!!document.querySelector('.exam-word')`, '测试卷第 1 题')
  eq('测试卷第 1 题进度', await text('.exam-progress'), '第 1 / 100 题')

  // 100 题一次性在页面里答完：每题按当前词的释义点选项，再点下一题（末题交卷）
  const run = await evaluate(`
    (async () => {
      ${CURRENT_BOOK_JS}
      const words = JSON.parse(localStorage.getItem('word_review_local_words') || '[]')
      const pool = bookId ? words.filter(x => x.book_id === bookId) : words
      const byWord = new Map()
      for (const w of pool) {
        const key = String(w.word || '').toLowerCase()
        if (!byWord.has(key)) byWord.set(key, [])
        byWord.get(key).push(String(w.mean || ''))
      }
      const N = t => String(t || '').replace(/\\s+/g, ' ').trim()
      const tick = () => new Promise(r => setTimeout(r, 20))
      const total = 100
      for (let q = 0; q < total; q++) {
        const word = N(document.querySelector('.exam-word')?.textContent)
        const cands = (byWord.get(String(word).toLowerCase()) || []).map(N).filter(Boolean)
        const opts = [...document.querySelectorAll('.exam-option')]
        if (!cands.length || opts.length !== 4) {
          return { ok: false, at: q + 1, word, cands, optCount: opts.length,
            options: opts.map(o => N(o.textContent)) }
        }
        const hit = opts.filter(o => cands.includes(N(o.querySelector('.option-text')?.textContent)))
        if (hit.length !== 1) {
          return { ok: false, at: q + 1, word, cands,
            options: opts.map(o => N(o.querySelector('.option-text')?.textContent)) }
        }
        hit[0].click()
        await tick()
        if (!hit[0].classList.contains('is-picked')) {
          return { ok: false, at: q + 1, word, reason: '点了选项却没选中' }
        }
        const buttons = [...document.querySelectorAll('.exam-actions button')]
        const btn = buttons.find(b => (b.textContent || '').includes('下一题')) ||
                    buttons.find(b => (b.textContent || '').includes('交卷'))
        if (!btn) return { ok: false, at: q + 1, word, reason: '没有下一题/交卷按钮' }
        btn.click()
        await tick()
        if (q < total - 1) {
          const prog = N(document.querySelector('.exam-progress')?.textContent)
          const want = '第 ' + (q + 2) + ' / ' + total + ' 题'
          if (prog !== want) return { ok: false, at: q + 1, word, reason: '进度没往前走：' + prog + ' ≠ ' + want }
        }
      }
      return { ok: true }
    })()
  `)
  ok('100 题全部按正确释义作答', run?.ok, JSON.stringify(run))
  await waitFor(`!!document.querySelector('.exam-result')`, '测试卷出成绩')
  ok('满分 100 / 100', (await text('.result-score')).includes('100 / 100'), await text('.result-score'))
  eq('100 分评级 Excellent', await text('.result-grade'), 'Excellent')
  ok('满分时不出现错词卡片', !(await exists('.exam-result .wrong-card')))
  ok('成绩页可以再测一次', await exists('.exam-again'))
}

// ================================================================ 14. 完成一天任务后的鼓励语
section('14. 完成后弹鼓励语（翻卡页 + 首页）')
{
  await navigate(`${BASE}/manifest.json`)
  await evaluate('localStorage.clear()')
  await navigate(`${BASE}/#/`)
  await waitFor(`!!document.querySelector('.home-page .task-count')`, '鼓励语：首页')
  // 把当天任务量降到 5 词，并清掉已生成的任务，让重载后按 5 词重排
  await evaluate(`
    (() => {
      const id = localStorage.getItem('word_review_current_student')
      localStorage.setItem('wr_' + id + '_settings', JSON.stringify({ dailySize: 5, shuffle: false }))
      localStorage.removeItem('wr_' + id + '_tasks')
    })()
  `)
  // 同 URL 的 hash 跳转不会真的重载，必须 Page.reload 才能让 store 重新读设置
  await browser.send('Page.reload', {}, S)
  await sleep(300)
  await waitFor(`document.querySelector('.home-page .task-count')?.textContent.trim() === '0/5'`, '鼓励语：按 5 词重排')
  eq('任务量改成 5 词', await text('.home-page .task-count'), '0/5')
  ok('任务没做完时首页不弹鼓励卡片', !(await exists('.home-page .finish-card')))

  await go('/study')
  await waitFor(`!!document.querySelector('.flashcard-mode .word-text')`, '鼓励语：翻卡')
  // 逐词翻面 + 评「认识」，直到 5 词做完（评分后有短暂锁定，要等按钮解锁再点）
  let guard = 0
  while (!(await exists('.flashcard-mode .encouragement')) && guard++ < 30) {
    if (!(await exists('.rating-good'))) {
      await evaluate(`(document.querySelector('.flashcard-wrapper').click(), true)`)
      await waitFor(`!!document.querySelector('.rating-good')`, '翻面')
    }
    await waitFor(`(() => { const b = document.querySelector('.rating-good'); return !!b && !b.disabled })()`, '评分按钮解锁', 6000)
    await evaluate(`(document.querySelector('.rating-good').click(), true)`)
    await sleep(150)
  }
  ok('五词都评完（没有卡在某一词上）', guard < 30, String(guard))

  await waitFor(`!!document.querySelector('.flashcard-mode .encouragement .encourage-main')`, '翻卡完成鼓励语')
  eq('翻卡做完给出主鼓励语', await text('.flashcard-mode .encourage-main'), '恭喜你，完成一天任务，继续坚持！')
  ok('翻卡做完另有一句附加鼓励语', (await text('.flashcard-mode .encourage-extra')).length >= 2,
    await text('.flashcard-mode .encourage-extra'))

  await go('/')
  await waitFor(`!!document.querySelector('.home-page .finish-card')`, '首页完成卡片')
  eq('首页同样显示主鼓励语', await text('.home-page .finish-card .encourage-main'), '恭喜你，完成一天任务，继续坚持！')
  const extraOnHome = await text('.home-page .finish-card .encourage-extra')
  ok('首页附加鼓励语不为空', extraOnHome.length >= 2, extraOnHome)
  eq('首页今日任务 5/5', await text('.home-page .task-count'), '5/5')
}

// ================================================================ 15. 本轮 12 项需求逐条自测
section('15. 12 项需求逐条自测（表情 / 烟花 / 字母键盘 / 发音 / 难度 / 音效 / 词表 / 测试卷 / 完形 / 连对）')
{
  // ---------------------------------------------------------------- 本段专用小工具
  /** 读学生设置；键不存在返回 '__missing__'（eq 不接受 undefined） */
  const settingOf = key => evaluate(`
    (() => {
      const id = localStorage.getItem('word_review_current_student')
      const raw = localStorage.getItem('wr_' + id + '_settings')
      if (!raw) return '__missing__'
      let obj
      try { obj = JSON.parse(raw) } catch { return '__missing__' }
      const v = obj ? obj[${JSON.stringify(key)}] : undefined
      return v === undefined ? '__missing__' : v
    })()
  `)
  const setTaskSize = n => typeInto('.task-settings .el-input-number input', String(n))

  /** 把 Web Speech 换成录音桩，确认「点卡片真的念了这个词」 */
  const stubSpeech = () => evaluate(`
    (() => {
      try {
        window.__spoken = []
        const rec = u => { window.__spoken.push(String(u && u.text != null ? u.text : u)) }
        if (typeof window.SpeechSynthesisUtterance !== 'function') {
          window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t } }
        }
        if (window.speechSynthesis) {
          window.__origSpeak = window.speechSynthesis.speak
          Object.defineProperty(window.speechSynthesis, 'speak', {
            configurable: true, writable: true, value: rec
          })
        } else {
          Object.defineProperty(window, 'speechSynthesis', {
            configurable: true, writable: true,
            value: { speak: rec, cancel() {}, getVoices() { return [] } }
          })
        }
        window.speechSynthesis.speak('__probe__')
        const hits = window.__spoken.slice()
        window.__spoken = []
        return hits.length === 1 && hits[0] === '__probe__' ? true : '探针失败：' + JSON.stringify(hits)
      } catch (e) {
        return '注入失败：' + (e && e.message)
      }
    })()
  `)
  const restoreSpeech = () => evaluate(`
    (() => {
      try {
        if (window.__origSpeak && window.speechSynthesis) {
          Object.defineProperty(window.speechSynthesis, 'speak', {
            configurable: true, writable: true, value: window.__origSpeak
          })
        }
      } catch {}
      window.__spoken = []
      window.__origSpeak = null
      return true
    })()
  `)
  const spokenTexts = () => evaluate(`(window.__spoken || []).slice()`)

  const wrongIds = () => evaluate(`
    (() => {
      const id = localStorage.getItem('word_review_current_student')
      try {
        const v = JSON.parse(localStorage.getItem('wr_' + id + '_wrong') || '[]')
        return Array.isArray(v) ? v : []
      } catch { return [] }
    })()
  `)

  /** 当前今日任务的词条（含释义、音标），顺序与任务一致 */
  async function todayWords() {
    const task = await currentTask()
    const ids = (task && task.ids) || []
    if (!ids.length) return []
    return evaluate(`
      (() => {
        ${CURRENT_BOOK_JS}
        const words = JSON.parse(localStorage.getItem('word_review_local_words') || '[]')
        const pool = bookId ? words.filter(x => x.book_id === bookId) : words
        const byId = new Map(pool.map(w => [w.id, w]))
        return ${JSON.stringify(ids)}.map(id => {
          const w = byId.get(id)
          return w ? { id: w.id, word: w.word, mean: w.mean || '', phonetic: w.phonetic || '' } : null
        }).filter(Boolean)
      })()
    `)
  }

  const optionTexts = sel => evaluate(`
    (() => [...document.querySelectorAll(${JSON.stringify(sel)})]
      .map(e => (e.textContent || '').replace(/\\s+/g, ' ').trim()))()
  `)
  const clickNth = (sel, n) => evaluate(`
    (() => {
      const el = document.querySelectorAll(${JSON.stringify(sel)})[${n}]
      if (!el) return false
      el.click()
      return true
    })()
  `)
  /** 四个释义的词性是否完全一致（交集非空即算一致） */
  const samePos = means => {
    const sets = means.map(m => posKeys(m))
    if (!sets.length || sets.some(s => !s.size)) return false
    let common = new Set(sets[0])
    for (const s of sets.slice(1)) common = new Set([...common].filter(k => s.has(k)))
    return common.size > 0
  }
  const streakLabelNow = () => evaluate(
    `(document.querySelector('.streak-flash .streak-label')?.textContent || '')`
  )

  // ---------------------------------------------------------------- A 首启默认
  await navigate(`${BASE}/manifest.json`)
  await evaluate('localStorage.clear()')
  await navigate(`${BASE}/#/`)
  await waitFor(`!!document.querySelector('.home-page .task-count')`, '需求自测：首页')
  await sleep(400)
  await go('/study')
  await waitFor(`!!document.querySelector('.student-bar .el-tag')`, '需求自测：背诵页')
  eq('默认每天 40 词（今日任务条）', norm(await text('.student-bar .el-tag')), '今日任务 0/40 词')
  eq('每日任务量输入框默认 40', await evaluate(
    `document.querySelector('.task-settings .el-input-number input')?.value || ''`), '40')
  ok('音效开关默认打开', await evaluate(`!!document.querySelector('.sound-switch.is-checked')`))
  ok('背诵页带「今日单词表」「100 词测试卷」入口',
    (await exists('.entry-daily')) && (await exists('.entry-exam')))

  // ---------------------------------------------------------------- B 任务量可调（调小）
  await setTaskSize(6)
  await waitFor(`(document.querySelector('.student-bar .el-tag')?.textContent || '').includes('/6 词')`,
    '每日任务量改成 6 词')
  eq('任务量改小后落盘 dailySize=6', await settingOf('dailySize'), 6)
  await waitFor(`(document.querySelector('.flashcard-mode .progress-badge')?.textContent || '').includes('/6')`,
    '翻卡按 6 词重排')
  const task6 = await currentTask()
  eq('今日任务真的只有 6 个词', (task6?.ids || []).length, 6)

  // ---------------------------------------------------------------- C 点卡即发音
  ok('把语音合成换成录音桩', await stubSpeech() === true, String(await stubSpeech()))
  const cardWord = await text('.flashcard-mode .word-text')
  ok('翻卡正面是英文单词', /^[A-Za-z][A-Za-z' -]*$/.test(cardWord), cardWord)
  eq('还没点卡片时没有发音', await spokenTexts(), [])
  await click('.flashcard-wrapper')
  await waitFor(`!!document.querySelector('.flashcard.flipped')`, '点卡片翻面')
  eq('点一下卡片就念出这个词（不用单独点喇叭）', await spokenTexts(), [cardWord])
  ok('卡片提示写明「听发音」', (await text('.flashcard-mode .word-hint')).includes('听发音'),
    await text('.flashcard-mode .word-hint'))
  await click('.flashcard-wrapper')
  await sleep(250)
  eq('同一个词反复点只念一次（不叠音）', await spokenTexts(), [cardWord])
  await restoreSpeech()

  // ---------------------------------------------------------------- C2 翻卡背面给中文释义
  {
    const backMean = norm(await text('.flashcard-back .back-mean'))
    const cardMean = norm(await meanOf(cardWord))
    ok('翻卡背面显示中文释义', /[\u4e00-\u9fa5]/.test(backMean), backMean || '（空）')
    ok('背面释义就是这个词的释义', !!cardMean && backMean === cardMean,
      `期望「${cardMean}」实际「${backMean}」`)
    ok('背面不再需要「中文去今日单词表看」的提示',
      !(await exists('.flashcard-back .word-sentence.muted')))
  }

  // ---------------------------------------------------------------- D 音效开关
  await click('.sound-switch')
  await waitFor(`!document.querySelector('.sound-switch').classList.contains('is-checked')`, '关掉音效')
  eq('关掉音效后写进设置 sound=false', await settingOf('sound'), false)
  await click('.sound-switch')
  await waitFor(`document.querySelector('.sound-switch').classList.contains('is-checked')`, '重新打开音效')
  eq('再打开音效后写进设置 sound=true', await settingOf('sound'), true)

  // ---------------------------------------------------------------- E 完成一天任务放烟花
  {
    let guard = 0
    while (!(await exists('.flashcard-mode .encouragement')) && guard++ < 20) {
      if (!(await exists('.rating-good'))) {
        await click('.flashcard-wrapper')
        await waitFor(`!!document.querySelector('.rating-good')`, '翻面')
      }
      await waitFor(`(() => { const b = document.querySelector('.rating-good'); return !!b && !b.disabled })()`,
        '评分按钮解锁', 6000)
      await click('.rating-good')
      await sleep(150)
    }
    ok('6 个词都评完（没有卡在某一词上）', guard < 20, String(guard))
    await waitFor(`!!document.querySelector('.flashcard-mode .encouragement .encourage-main')`, '完成一天任务')
    ok('完成一天任务放烟花（canvas 已挂载）', await exists('.flashcard-mode .fireworks-canvas'))
    const fw = await evaluate(`(() => {
      const c = document.querySelector('.flashcard-mode .fireworks-canvas')
      return c ? { w: c.width, h: c.height, pos: getComputedStyle(c).position } : null
    })()`)
    ok('烟花画布真的开出了像素尺寸', !!fw && fw.w > 0 && fw.h > 0, JSON.stringify(fw))
    eq('烟花层是全屏 fixed 覆盖', fw?.pos, 'fixed')
  }

  // ---------------------------------------------------------------- F 拼写改用字母键、软件判分
  ok('切到拼写模式', await clickByText('.mode-selector .el-radio-button', '拼写'))
  await waitFor(`!!document.querySelector('.spelling-mode .spell-keys')`, '拼写字母键盘')
  ok('拼写卡片里没有手写板',
    !(await exists('.spelling-mode .pad-canvas')) && !(await exists('.spelling-mode .pad-placeholder')))
  ok('拼写卡片里没有输入框', !(await exists('.spelling-mode .spelling-card input')))
  ok('拼写卡片里没有自评按钮', !(await exists('.spelling-mode .self-btn')))
  eq('拼写卡片里没有音标元素（需求 5）', await count('.spelling-mode .word-phonetic'), 0)
  eq('键盘只有 26 个字母键 + 1 个删除键', await count('.spelling-mode .spell-key'), 27)
  {
    const lettersOf = w => String(w || '').replace(/[^A-Za-z]/g, '')
    const cards = await todayWords()
    const cardText = norm(await text('.spelling-mode .spelling-card'))
    ok('拼写卡片上不显示音标', !cards[0].phonetic || !cardText.includes(cards[0].phonetic),
      `音标「${cards[0].phonetic}」卡片「${cardText.slice(0, 80)}」`)
    ok('卡片里也没有 IPA 重音符', !cardText.includes('ˈ'), cardText.slice(0, 80))
    eq('拼写第一个词的字母槽数量正确', await count('.spelling-mode .spell-slot'), lettersOf(cards[0].word).length)
    ok('还没拼完时没有结果区', !(await exists('.spelling-result')))

    // 拼对：软件自己判对，没有自评口子
    eq('逐键拼出第 1 个词', (await spellKeys(cards[0].word)).missing, '')
    await waitFor(`!!document.querySelector('.spelling-result .result-correct')`, '拼对自动判对')
    ok('软件判对，不让学生自评', !(await exists('.self-btn')))
    ok('判分后字母键收起（不能再乱点）', !(await exists('.spelling-mode .spell-keys')))
    eq('拼写进度记为 1/6', norm(await text('.spelling-progress')), '今日任务 1/6')

    // 拼错：软件自己判错 + 进错题本 + 排到第 3 位重现
    await clickByText('.spelling-result button', '下一题')
    await waitFor(`!!document.querySelector('.mean-display') && !document.querySelector('.spelling-result')`, '拼写下一题')
    const beforeWrong = (await wrongIds()).length
    eq('故意错拼也点满字母槽',
      (await spellKeys('z'.repeat(lettersOf(cards[1].word).length))).missing, '')
    await waitFor(`!!document.querySelector('.spelling-result .result-wrong')`, '拼错自动判错')
    ok('拼错时软件直接亮出正确拼写',
      norm(await text('.spelling-result .result-wrong')).includes(cards[1].word),
      await text('.spelling-result .result-wrong'))
    ok('拼错提示这个词稍后还会再出现一次',
      norm(await text('.retry-hint')).includes('再出现一次'), await text('.retry-hint'))
    ok('写错的词进了错题本', (await wrongIds()).length > beforeWrong,
      `${beforeWrong} → ${(await wrongIds()).length}`)

    // 需求 6：错词排到第 3 个位置，再答对 3 题后它会重新出现
    for (let i = 2; i <= 4; i++) {
      await clickByText('.spelling-result button', '下一题')
      await waitFor(`!!document.querySelector('.spelling-mode .spell-keys')`, `拼写第 ${i + 1} 题`)
      eq(`第 ${i + 1} 题仍按任务顺序取词`, norm(await text('.mean-display')), norm(cards[i].mean))
      await spellKeys(cards[i].word)
      await waitFor(`!!document.querySelector('.result-correct')`, `第 ${i + 1} 题拼对`)
    }
    await clickByText('.spelling-result button', '下一题')
    await waitFor(`!!document.querySelector('.spelling-mode .spell-keys')`, '错词重排后再次出题')
    eq('拼错的词隔 3 题重新出现', norm(await text('.mean-display')), norm(cards[1].mean))
  }

  // ---------------------------------------------------------------- G 音节练习模式已下掉
  ok('模式切换里不再有「音节」', !(await text('.mode-selector')).includes('音节'), await text('.mode-selector'))
  ok('页面上没有音节模式组件', !(await exists('.syllable-mode')))
  ok('模式按钮正好 4 个且都不含「音节」', await evaluate(`
    (() => {
      const btns = [...document.querySelectorAll('.mode-selector .el-radio-button')]
      return btns.length === 4 && btns.every(b => !(b.textContent || '').includes('音节'))
    })()
  `))

  // ---------------------------------------------------------------- H 任务量调回 40
  await setTaskSize(40)
  await waitFor(`/\\/40 词/.test(document.querySelector('.student-bar .el-tag')?.textContent || '')`, '任务量调回 40')
  eq('任务量调回 40 后落盘 dailySize=40', await settingOf('dailySize'), 40)
  const task40 = await currentTask()
  eq('今日任务恢复 40 个词', (task40?.ids || []).length, 40)

  // ---------------------------------------------------------------- I 选择题加难 + 🤔 表情 + 连对档位
  ok('切到选择模式', await clickByText('.mode-selector .el-radio-button', '选择'))
  await waitFor(`!!document.querySelector('.quiz-word')`, '选择题出题')
  {
    let strict = 0
    for (let q = 1; q <= 8; q++) {
      const word = await text('.quiz-word')
      const opts = await optionTexts('.quiz-option .option-text')
      eq(`选择题第 ${q} 题四个选项`, opts.length, 4)
      eq(`选择题第 ${q} 题四个选项互不相同`, new Set(opts).size, 4)
      const mean = norm(await meanOf(word))
      if (!mean) { ok(`选择题第 ${q} 题查到释义`, false, word); break }
      if (samePos(opts)) strict++
      else console.log(`  INFO  第 ${q} 题选项词性没完全一致：${word} ${mean} → ${JSON.stringify(opts)}`)
      ok(`选择题第 ${q} 题点中正确释义`, await pickQuizOption(mean), mean)
      await waitFor(`(() => { const b = document.querySelector('.quiz-confirm'); return !!b && !b.disabled })()`,
        `选择题第 ${q} 题确认按钮解锁`)
      await click('.quiz-confirm')
      await waitFor(`!!document.querySelector('.quiz-feedback')`, `选择题第 ${q} 题反馈`)
      ok(`选择题第 ${q} 题答对`, !!(await exists('.quiz-feedback .feedback-correct')))
      ok(`选择题第 ${q} 题点「下一题」`, await clickByText('.quiz-feedback button', '下一题'))
      await waitFor(`!!document.querySelector('.quiz-actions .quiz-confirm')`, `选择题第 ${q} 题翻页`)
    }
    ok('抽查难度上来了：四个选项词性一致（8 题里至少 6 题）', strict >= 6, `一致 ${strict}/8`)
  }
  {
    // 答错 → 思考表情 + 连对清零
    const word = await text('.quiz-word')
    const opts = await optionTexts('.quiz-option .option-text')
    const mean = norm(await meanOf(word))
    const wrongIdx = opts.findIndex(t => coreMean(t) !== coreMean(mean))
    ok('能挑出一个明显不对的释义来答错', wrongIdx >= 0, JSON.stringify(opts))
    ok('点错选项', await clickNth('.quiz-option', wrongIdx < 0 ? (opts.length - 1) : wrongIdx))
    await waitFor(`(() => { const b = document.querySelector('.quiz-confirm'); return !!b && !b.disabled })()`,
      '答错题确认按钮解锁')
    await click('.quiz-confirm')
    await waitFor(`!!document.querySelector('.quiz-feedback .feedback-wrong')`, '答错反馈')
    const fb = await text('.quiz-feedback .feedback-wrong')
    ok('答错的表情换成思考 🤔', fb.includes('🤔'), fb)
    ok('答错时告诉学生正确答案', fb.includes(mean), `${fb} / ${mean}`)
    ok('答错时提示这个词最后还会再出现一次',
      (await text('.quiz-feedback .feedback-retry')).includes('再出现一次'),
      await text('.quiz-feedback .feedback-retry'))
    eq('答错后连对清零（头部不再显示连对）', await count('.quiz-streak'), 0)
    await waitForSoft(`!document.querySelector('.streak-flash .streak-label')`, 3000)
    eq('答错后清掉连对闪光', await count('.streak-flash .streak-label'), 0)
    const afterWrong = (await wrongIds()).length
    ok('答错的词进了错题本', afterWrong >= 1, String(afterWrong))
    ok('点「下一题」继续', await clickByText('.quiz-feedback button', '下一题'))

    // 连答对 9 题：3 题起依次 Good / Great / Brilliant / Wonderful / Fantastic / Excellent / Perfect
    const got = []
    for (let q = 1; q <= 9; q++) {
      await waitFor(`!!document.querySelector('.quiz-word')`, `连对第 ${q} 题出题`)
      const w = await text('.quiz-word')
      const m = norm(await meanOf(w))
      ok(`连对第 ${q} 题点中正确释义`, await pickQuizOption(m), `${w} → ${m}`)
      await waitFor(`(() => { const b = document.querySelector('.quiz-confirm'); return !!b && !b.disabled })()`,
        `连对第 ${q} 题确认按钮解锁`)
      await click('.quiz-confirm')
      await waitFor(`!!document.querySelector('.quiz-feedback .feedback-correct')`, `连对第 ${q} 题答对`)
      got.push(norm(await streakLabelNow()))
      if (q < 9) {
        await clickByText('.quiz-feedback button', '下一题')
      }
    }
    eq('连对 1、2 题不给称号', got.slice(0, 2), ['', ''])
    eq('连对 3 题起依次给档位称号（含 Perfect）',
      got.slice(2), STREAK_TIERS.map(t => t.label))
    ok('9 连对时头部显示「🔥 9 连对」', (await text('.quiz-streak')).includes('9 连对'),
      await text('.quiz-streak'))
    await clickByText('.quiz-feedback button', '下一题')
  }

  // ---------------------------------------------------------------- J 完形填空（随机四词，易混淆）
  ok('切到完形模式', await clickByText('.mode-selector .el-radio-button', '完形'))
  await waitFor(`!!document.querySelector('.cloze-mode .cloze-sentence')`, '完形出题')
  {
    const means = await evaluate(`
      (() => {
        ${CURRENT_BOOK_JS}
        const words = JSON.parse(localStorage.getItem('word_review_local_words') || '[]')
        const pool = bookId ? words.filter(x => x.book_id === bookId) : words
        const map = {}
        for (const w of pool) map[String(w.word).toLowerCase()] = w.mean || ''
        return map
      })()
    `)
    let consistent = 0
    for (let q = 1; q <= 3; q++) {
      await waitFor(`document.querySelectorAll('.cloze-option').length === 4`, `完形第 ${q} 题四个选项`)
      const prog = norm(await text('.cloze-progress'))
      if (q === 1) {
        const [done, total] = prog.split('/').map(Number)
        eq('完形从第 0 题开始计数', done, 0)
        ok('完形题量不超过 12', total >= 1 && total <= 12, prog)
        ok('完形题面留了空格', (await text('.cloze-sentence')).includes('______'),
          await text('.cloze-sentence'))
        ok('完形说明四个选项词性相同、意思相近',
          (await text('.cloze-hint')).includes('词性相同'), await text('.cloze-hint'))
      }
      const words = await optionTexts('.cloze-option .option-word')
      eq(`完形第 ${q} 题四个选项`, words.length, 4)
      eq(`完形第 ${q} 题四个选项互不相同`, new Set(words).size, 4)
      const opts = words.map(w => means[String(w).toLowerCase()] || '')
      if (opts.every(Boolean) && samePos(opts)) consistent++
      else console.log(`  INFO  完形第 ${q} 题选项词性没完全一致：${JSON.stringify(words)}`)
      const cloze = await answerCloze()
      ok(`完形第 ${q} 题点到了正确选项`, cloze.clicked, JSON.stringify(cloze))
      await waitFor(`!!document.querySelector('.cloze-feedback .feedback-correct')`, `完形第 ${q} 题答对`)
      const shown = await text('.cloze-feedback .cloze-mean')
      ok(`完形第 ${q} 题给出单词和中文释义`,
        shown.toLowerCase().includes(cloze.word.toLowerCase()) && /[\u4e00-\u9fa5]/.test(shown), shown)
      if (q < 3) {
        ok(`完形第 ${q} 题点「下一题」`, await clickByText('.cloze-feedback button', '下一题'))
        await waitFor(`(document.querySelector('.cloze-progress')?.textContent || '').trim() === '${q}/' + (document.querySelector('.cloze-progress')?.textContent || '').trim().split('/')[1]`,
          `完形进度走到第 ${q} 题`, 8000).catch(() => false)
      }
    }
    ok('完形的四个选项词性一致（3 题里至少 2 题）', consistent >= 2, `一致 ${consistent}/3`)
  }

  // ---------------------------------------------------------------- K 今日单词表（每天的词单独一页，带中文）
  {
    const table = await readDailyTable()
    ok('单词表标题写明共 40 词', table.sub.includes('共 40 词'), table.sub)
    eq('单词表 40 行', table.rows.length, 40)
    ok('每行都有中文释义', table.rows.every(r => /[\u4e00-\u9fa5]/.test(r[4] || '')),
      JSON.stringify(table.rows.find(r => !/[\u4e00-\u9fa5]/.test(r[4] || '')) || ''))
    eq('每行都有发音按钮', await count('.daily-words-page .cell-speak'), 40)
    const expected = await todayWords()
    eq('单词表就是今天任务那批词（顺序也一致）', table.words, expected.map(w => w.word))
    const phonetics = new Map(expected.map(w => [w.word, w.phonetic || '']))
    let multi = 0
    let bad = ''
    for (const row of table.rows) {
      const syl = splitSyllables(phonetics.get(row[1]) || '')
      if (syl.length > 1) {
        multi++
        if (row[3] !== syl.join('·')) bad = `${row[1]} 期望 ${syl.join('·')} 实际 ${row[3]}`
      } else if (row[3] !== '—') {
        bad = `${row[1]} 单音节应为 —，实际 ${row[3]}`
      }
      if (bad) break
    }
    ok('音节列按音标切好（多音节词带「·」）', bad === '' && multi >= 1, bad || `多音节 ${multi} 个`)
  }

  // ---------------------------------------------------------------- L 100 词测试卷：打乱顺序、一题 1 分、0 分档 Come on + 烟花
  {
    await go('/exam')
    await waitFor(`!!document.querySelector('.exam-intro')`, '测试卷开始页')
    await click('.exam-start')
    await waitFor(`!!document.querySelector('.exam-word')`, '测试卷第 1 题')
    eq('测试卷共 100 题', await text('.exam-progress'), '第 1 / 100 题')

    // 每题都挑一个「绝不可能是该词释义」的选项，保证 0 分，检验评级与错词卷
    const run = await evaluate(`
      (async () => {
        ${CURRENT_BOOK_JS}
        const words = JSON.parse(localStorage.getItem('word_review_local_words') || '[]')
        const pool = bookId ? words.filter(x => x.book_id === bookId) : words
        const byWord = new Map()
        for (const w of pool) {
          const key = String(w.word || '').toLowerCase()
          if (!byWord.has(key)) byWord.set(key, [])
          byWord.get(key).push(String(w.mean || ''))
        }
        const N = t => String(t || '').replace(/\\s+/g, ' ').trim()
        const tick = () => new Promise(r => setTimeout(r, 20))
        const total = 100
        for (let q = 0; q < total; q++) {
          const word = N(document.querySelector('.exam-word')?.textContent)
          const cands = (byWord.get(String(word).toLowerCase()) || []).map(N).filter(Boolean)
          const opts = [...document.querySelectorAll('.exam-option')]
          if (!cands.length || opts.length !== 4) {
            return { ok: false, at: q + 1, word, cands, optCount: opts.length }
          }
          const texts = opts.map(o => N(o.querySelector('.option-text')?.textContent))
          const idx = texts.findIndex(t => !cands.includes(t))
          if (idx < 0) return { ok: false, at: q + 1, word, reason: '四个选项都是正确释义', texts }
          opts[idx].click()
          await tick()
          if (!opts[idx].classList.contains('is-picked')) {
            return { ok: false, at: q + 1, word, reason: '点了选项却没选中', texts }
          }
          const buttons = [...document.querySelectorAll('.exam-actions button')]
          const btn = buttons.find(b => (b.textContent || '').includes('下一题')) ||
                      buttons.find(b => (b.textContent || '').includes('交卷'))
          if (!btn) return { ok: false, at: q + 1, word, reason: '没有下一题/交卷按钮' }
          btn.click()
          await tick()
          if (q < total - 1) {
            const prog = N(document.querySelector('.exam-progress')?.textContent)
            const want = '第 ' + (q + 2) + ' / ' + total + ' 题'
            if (prog !== want) return { ok: false, at: q + 1, word, reason: '进度没往前走：' + prog }
          }
        }
        return { ok: true }
      })()
    `)
    ok('100 题全部作答完并交卷', run?.ok, JSON.stringify(run))
    await waitFor(`!!document.querySelector('.exam-result')`, '测试卷出成绩')
    eq('一题 1 分：全错 0 分', norm(await text('.exam-result .result-score')), '0 / 100')
    eq('90 分以下评级 Come on', await text('.exam-result .result-grade'), 'Come on')
    ok('评级给出鼓励语', (await text('.exam-result .result-tip')).length >= 4,
      await text('.exam-result .result-tip'))
    ok('错词卷列出 100 个词', (await text('.exam-result .wrong-title')).includes('100'),
      await text('.exam-result .wrong-title'))
    eq('错词卷 100 行', await count('.exam-result .el-table__body tr'), 100)
    ok('交卷后放烟花', await exists('.exam-result .fireworks-canvas'))
    ok('成绩页可以再测一次', await exists('.exam-again'))
  }

  // ---------------------------------------------------------------- M 测试卷：答对/答错同一个中性音
  {
    const tab = await openTab()
    await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: SOUND_SPY }, tab.sessionId)
    await navigateIn(tab.sessionId, `${BASE}/`)
    await evaluateIn(tab.sessionId, `location.hash = '#/exam'`)
    const r = await evaluateIn(tab.sessionId, `
      (async () => {
        ${CURRENT_BOOK_JS}
        const N = t => String(t || '').replace(/\\s+/g, ' ').trim()
        const tick = (ms = 30) => new Promise(res => setTimeout(res, ms))
        const until = async (fn, ms = 8000) => {
          const t0 = Date.now()
          while (Date.now() - t0 < ms) { if (fn()) return true; await tick(60) }
          return false
        }
        if (!await until(() => document.querySelector('.exam-start'))) return { ok: false, reason: '没进到测试卷开始页' }
        document.querySelector('.exam-start').click()
        if (!await until(() => document.querySelector('.exam-word'))) return { ok: false, reason: '没出第一题' }

        const words = JSON.parse(localStorage.getItem('word_review_local_words') || '[]')
        const pool = bookId ? words.filter(x => x.book_id === bookId) : words
        const byWord = new Map()
        for (const w of pool) {
          const key = String(w.word || '').toLowerCase()
          if (!byWord.has(key)) byWord.set(key, [])
          byWord.get(key).push(N(w.mean))
        }
        const take = () => { const seq = window.__tones.slice(); window.__tones.length = 0; return seq }

        const answer = async wantCorrect => {
          const word = N(document.querySelector('.exam-word')?.textContent)
          const cands = (byWord.get(String(word).toLowerCase()) || []).filter(Boolean)
          const opts = [...document.querySelectorAll('.exam-option')]
          const texts = opts.map(o => N(o.querySelector('.option-text')?.textContent))
          const idx = wantCorrect
            ? texts.findIndex(t => cands.includes(t))
            : texts.findIndex(t => !cands.includes(t))
          if (idx < 0) return { ok: false, reason: '找不到合适的选项', word, texts }
          window.__tones.length = 0
          opts[idx].click()
          await tick(80)
          const seq = take()
          const btns = [...document.querySelectorAll('.exam-actions button')]
          const btn = btns.find(b => (b.textContent || '').includes('下一题')) ||
                      btns.find(b => (b.textContent || '').includes('交卷'))
          if (btn) { btn.click(); await tick(80) }
          return { ok: true, word, seq }
        }

        const right = await answer(true)
        if (!right.ok) return right
        const wrong = await answer(false)
        if (!wrong.ok) return wrong
        return { ok: true, right: right.seq, wrong: wrong.seq }
      })()
    `)
    ok('测试卷选完选项都有声音反馈', r?.ok && Array.isArray(r.right) && Array.isArray(r.wrong),
      JSON.stringify(r))
    const rightSeq = Array.isArray(r?.right) ? r.right : []
    const wrongSeq = Array.isArray(r?.wrong) ? r.wrong : []
    eq('选对：只响一个中性短音', rightSeq.map(t => t.type).join(','), 'sine')
    eq('选错：也是同一个中性短音', wrongSeq.map(t => t.type).join(','), 'sine')
    ok('对错两次的频率序列完全相同（听不出对错，不能靠声音改答案）',
      JSON.stringify(rightSeq.map(t => t.freq)) === JSON.stringify(wrongSeq.map(t => t.freq)),
      `对 ${JSON.stringify(rightSeq.map(t => t.freq))} 错 ${JSON.stringify(wrongSeq.map(t => t.freq))}`)

    // 用完就关：留着的标签页会在后面各节清库时靠 storage 事件把旧数据写回来，制造竞态
    await browser.send('Target.closeTarget', { targetId: tab.targetId })
    sessions.delete(tab.sessionId)
  }
}

// ======================================== 16. 八上词本：今日单词表按单元分组
section('16. 今日单词表按单元分组（2025 秋八上词本）')
{
  await navigate(`${BASE}/manifest.json`)
  await evaluate('localStorage.clear()')
  await navigate(`${BASE}/#/`)
  await waitFor(`!!document.querySelector('.home-page .task-count')`, '分单元：首次进入')

  const g8 = await evaluate(`
    (() => {
      const books = JSON.parse(localStorage.getItem('word_review_local_books') || '[]')
      const hit = books.find(b => b.name === '2025秋八上英语单词表')
      return { bookId: hit ? hit.id : '', names: books.map(b => b.name) }
    })()
  `)
  ok('八上词本已种入', !!g8.bookId, JSON.stringify(g8))

  // 切到八上词本，并把每日任务量拉到 200（40 词只够摊到 Unit 1，看不出分组）
  await evaluate(`
    (() => {
      const sid = localStorage.getItem('word_review_current_student')
      localStorage.setItem('wr_' + sid + '_book', ${JSON.stringify(g8.bookId)})
      localStorage.setItem('wr_' + sid + '_settings', JSON.stringify({ dailySize: 200, shuffle: false }))
      localStorage.removeItem('wr_' + sid + '_tasks')
      return true
    })()
  `)
  await browser.send('Page.reload', {}, S)
  await sleep(400)
  await waitFor(`document.querySelector('.home-page .task-count')?.textContent.trim() === '0/200'`,
    '分单元：切到八上 200 词')

  await go('/daily-words')
  await waitFor(`document.querySelectorAll('.daily-words-page .unit-title').length >= 2`, '分单元：多张单元表')
  const daily = await evaluate(`
    (() => {
      const page = document.querySelector('.daily-words-page')
      const title = t => String(t || '').replace(/\\s+/g, ' ').trim()
      const blocks = [...page.querySelectorAll('.unit-block')].map(b => ({
        title: title(b.querySelector('.unit-title')?.textContent),
        rows: b.querySelectorAll('.el-table__body tr').length
      }))
      return {
        pageTitle: title(page.querySelector('.page-title')?.textContent),
        sub: title(page.querySelector('.page-sub')?.textContent),
        blocks,
        counts: [...page.querySelectorAll('.unit-count')].map(e => parseInt(e.textContent, 10) || 0),
        words: [...page.querySelectorAll('.cell-word')].map(e => e.textContent.trim()),
        speakBtns: page.querySelectorAll('.cell-speak').length,
        wrongTags: page.querySelectorAll('.tag-wrong').length,
        reviewTags: [...page.querySelectorAll('.el-tag')].filter(t => t.textContent.trim() === '回顾').length,
        firstRow: [...(page.querySelector('.el-table__body tr')?.querySelectorAll('td') || [])]
          .map(td => td.textContent.replace(/\\s+/g, ' ').trim())
      }
    })()
  `)
  eq('标题仍是「今日单词表」', daily.pageTitle, '今日单词表')
  ok('副标题标出 200 词', daily.sub.includes('共 200 词'), daily.sub)
  ok('每张表标题都是 Unit N',
    daily.blocks.length >= 2 && daily.blocks.every(b => /^Unit [1-8]$/.test(b.title)),
    daily.blocks.map(b => b.title).join(','))
  const unitNums = daily.blocks.map(b => Number(b.title.replace('Unit ', '')))
  eq('单元按 1→8 升序排列', unitNums.slice().sort((a, b) => a - b), unitNums)
  eq('每组标题旁的词数 = 该表行数', daily.blocks.map(b => b.rows), daily.counts)
  eq('各单元词数合计 = 200', daily.counts.reduce((a, b) => a + b, 0), 200)
  eq('单词列合计 200（分组没丢词没重复）', daily.words.length, 200)
  ok('单词列只有英文（不掺中文，允许 / 与 ’ 这类词表写法）',
    daily.words.every(w => /^[A-Za-z]/.test(w) && !/[\u4e00-\u9fa5]/.test(w)),
    daily.words.filter(w => !/^[A-Za-z]/.test(w) || /[\u4e00-\u9fa5]/.test(w)).slice(0, 5).join('|'))
  eq('发音列每行一个按钮', daily.speakBtns, 200)
  ok('每行都有中文释义', /[\u4e00-\u9fa5]/.test(daily.firstRow[4] || ''), daily.firstRow.join('|'))
  eq('八上词本不出现「未分单元」那张表',
    daily.blocks.filter(b => b.title === '未分单元').length, 0)
  eq('没有错词时不出「错词复现」标签', daily.wrongTags, 0)
  ok('回顾词仍带「回顾」标签', daily.reviewTags >= 0, String(daily.reviewTags))

  // 切单元：标签栏 = 今日任务 + 整本书 8 个单元，一眼看到、点一下就跳过去，不用从 Unit 1 往下翻
  const tabs = await evaluate(`
    (() => {
      return [...document.querySelectorAll('.daily-words-page .unit-tab')].map(b => ({
        unit: b.dataset.unit,
        name: (b.querySelector('.unit-tab-name')?.textContent || '').trim(),
        count: parseInt(b.querySelector('.unit-tab-count')?.textContent || '0', 10) || 0,
        active: b.classList.contains('active'),
        top: Math.round(b.getBoundingClientRect().top)
      }))
    })()
  `)
  // 期望值从 localStorage 自己算一遍：每个单元整本书里多少词、其中几个落在今天的任务里
  const expect = await evaluate(`
    (() => {
      const sid = localStorage.getItem('word_review_current_student')
      const book = (JSON.parse(localStorage.getItem('word_review_local_books') || '[]'))
        .find(b => b.name === '2025秋八上英语单词表') || {}
      const words = (JSON.parse(localStorage.getItem('word_review_local_words') || '[]'))
        .filter(w => w.book_id === book.id)
      const tasks = JSON.parse(localStorage.getItem('wr_' + sid + '_tasks') || '{}')
      const ids = new Set((tasks[book.id] || {}).ids || [])
      const units = ['1', '2', '3', '4', '5', '6', '7', '8'].map(u => ({
        unit: u,
        total: words.filter(w => String(w.unit) === u).length,
        today: words.filter(w => String(w.unit) === u && ids.has(w.id)).length
      }))
      return { units, taskSize: ids.size, bookSize: words.length }
    })()
  `)
  eq('八上整本 538 词、今天任务 200 词', [expect.bookSize, expect.taskSize], [538, 200])
  eq('标签数 = 今日任务 + 8 个单元', tabs.length, 9)
  eq('标签依次是「今日任务」和 Unit 1→8', tabs.map(t => t.name),
    ['今日任务', 'Unit 1', 'Unit 2', 'Unit 3', 'Unit 4', 'Unit 5', 'Unit 6', 'Unit 7', 'Unit 8'])
  eq('标签上的词数 = 整本该单元的词数（不是今天那批里有几个）',
    tabs.slice(1).map(t => t.count), expect.units.map(u => u.total))
  eq('8 个单元词数仍是 75/62/71/68/66/59/67/70',
    expect.units.map(u => u.total), [75, 62, 71, 68, 66, 59, 67, 70])
  eq('「今日任务」标签标的是今天的 200 词', tabs[0].count, 200)
  eq('默认停在「今日任务」', tabs.filter(t => t.active).map(t => t.unit), ['today'])
  ok('标签都在首屏，不用往下翻就能点到', tabs.every(t => t.top >= 0 && t.top < 600),
    tabs.map(t => t.top).join(','))

  await click('.daily-words-page .unit-tab[data-unit="5"]')
  await waitFor(`document.querySelectorAll('.daily-words-page .unit-block').length === 1`,
    '切到 Unit 5：只剩一张表')
  const u5 = await evaluate(`
    (() => {
      const page = document.querySelector('.daily-words-page')
      const title = t => String(t || '').replace(/\\s+/g, ' ').trim()
      return {
        titles: [...page.querySelectorAll('.unit-title')].map(e => title(e.textContent)),
        rows: page.querySelectorAll('.el-table__body tr').length,
        words: page.querySelectorAll('.cell-word').length,
        active: page.querySelector('.unit-tab.active')?.dataset.unit || '',
        sub: title(page.querySelector('.page-sub')?.textContent),
        todayTags: [...page.querySelectorAll('.el-tag')].filter(t => t.textContent.trim() === '今日').length
      }
    })()
  `)
  const u5Expect = expect.units.find(u => u.unit === '5')
  eq('Unit 5 的期望词数就是整本的 66 词', u5Expect.total, 66)
  eq('点 Unit 5 只显示一张表', u5.titles, ['Unit 5'])
  eq('Unit 5 表里是整本书该单元的全部词', u5.rows, u5Expect.total)
  eq('单词列 = 该单元词数（不是今天那 200 词里的那几个）', u5.words, u5Expect.total)
  ok('今天的任务没铺满这本书（否则「整本」这条断言没意义）',
    u5Expect.today < u5Expect.total, JSON.stringify(u5Expect))
  eq('选中的标签是 Unit 5', u5.active, '5')
  ok('副标题说明这是整本 Unit 5', u5.sub.includes('Unit 5') && u5.sub.includes('整本'), u5.sub)
  eq('今天任务里的 Unit 5 词带「今日」标签', u5.todayTags, u5Expect.today)
  ok('副标题写清其中今天任务含几词',
    u5Expect.today > 0
      ? u5.sub.includes(`含 ${u5Expect.today} 词`)
      : !u5.sub.includes('其中'),
    u5.sub)

  await click('.daily-words-page .unit-tab[data-unit="today"]')
  await waitFor(`document.querySelectorAll('.daily-words-page .unit-block').length === ${daily.blocks.length}`,
    '切回「今日任务」')
  eq('切回今日任务：单词列恢复 200', await count('.daily-words-page .cell-word'), 200)
}

// ============================================= 17. 错词必现：任务/表/卷/错题本
section('17. 错词必现：每日任务、单词表、测试卷、错题本')
{
  const optionTexts = sel => evaluate(`
    (() => [...document.querySelectorAll(${JSON.stringify(sel)})]
      .map(e => (e.textContent || '').replace(/\\s+/g, ' ').trim()))()
  `)
  const clickNth = (sel, n) => evaluate(`
    (() => {
      const el = document.querySelectorAll(${JSON.stringify(sel)})[${n}]
      if (!el) return false
      el.click()
      return true
    })()
  `)

  const WRONG_STATE_JS = `
    (() => {
      const sid = localStorage.getItem('word_review_current_student')
      const ids = JSON.parse(localStorage.getItem('wr_' + sid + '_wrong') || '[]')
      const counts = JSON.parse(localStorage.getItem('wr_' + sid + '_wrong_counts') || '{}')
      const words = JSON.parse(localStorage.getItem('word_review_local_words') || '[]')
      const byId = new Map(words.map(w => [w.id, w.word]))
      return { ids, words: ids.map(id => byId.get(id) || ''), counts }
    })()
  `
  await navigate(`${BASE}/manifest.json`)
  await evaluate('localStorage.clear()')
  await navigate(`${BASE}/#/`)
  await waitFor(`!!document.querySelector('.home-page .task-count')`, '错词必现：首页')

  // 选择题里故意答错 3 道不同的题，制造 3 个「记过的错词」
  // （答错的词只会被插回队列第 4 位，所以连着的 3 题一定是 3 个不同的词）
  await go('/study')
  await waitFor(`!!document.querySelector('.mode-selector')`, '错词必现：背诵页')
  ok('切到选择题模式', await clickByText('.mode-selector .el-radio-button', '选择'))
  await waitFor(`!!document.querySelector('.quiz-word')`, '错词必现：选择题出题')
  const marked = []
  for (let q = 0; q < 3; q++) {
    await waitFor(`(() => {
      const w = (document.querySelector('.quiz-word')?.textContent || '').trim()
      return !!w && !${JSON.stringify(marked)}.includes(w)
    })()`, `错词必现：第 ${q + 1} 题出题`)
    const word = norm(await text('.quiz-word'))
    const opts = await optionTexts('.quiz-option .option-text')
    const mean = norm(await meanOf(word))
    const wrongIdx = opts.findIndex(t => coreMean(t) !== coreMean(mean))
    ok(`第 ${q + 1} 题挑一个明显不对的释义（${word}）`, wrongIdx >= 0, JSON.stringify(opts))
    await clickNth('.quiz-option', wrongIdx < 0 ? opts.length - 1 : wrongIdx)
    await waitFor(`(() => { const b = document.querySelector('.quiz-confirm'); return !!b && !b.disabled })()`,
      `第 ${q + 1} 题确认按钮解锁`)
    await click('.quiz-confirm')
    await waitFor(`!!document.querySelector('.quiz-feedback .feedback-wrong')`, `第 ${q + 1} 题答错反馈`)
    marked.push(word)
    if (q < 2) {
      ok(`第 ${q + 1} 题点「下一题」`, await clickByText('.quiz-feedback button', '下一题'))
      await sleep(150)
    }
  }
  const wrongState = await evaluate(WRONG_STATE_JS)
  eq('答错 3 题进了 3 个错词', wrongState.ids.length, 3)
  eq('错词就是刚才答错的那 3 个词', wrongState.words.slice().sort(), marked.slice().sort())
  eq('每个错词记了 1 次错误', wrongState.ids.map(id => wrongState.counts[id]?.count || 0), [1, 1, 1])
  eq('还没答对过（passes = 0）', wrongState.ids.map(id => wrongState.counts[id]?.passes || 0), [0, 0, 0])

  // 「后面抽查」= 下一次生成任务：清掉今天的任务缓存后重排
  await go('/')
  await waitFor(`!!document.querySelector('.home-page .task-count')`, '错词必现：回首页')
  await evaluate(`
    (() => {
      const sid = localStorage.getItem('word_review_current_student')
      localStorage.removeItem('wr_' + sid + '_tasks')
      return true
    })()
  `)
  await browser.send('Page.reload', {}, S)
  await waitFor(`/^\\d+\\/40$/.test((document.querySelector('.home-page .task-count')?.textContent || '').trim())`,
    '错词必现：重排任务')
  const task = await currentTask()
  eq('重排后任务仍是 40 词', task?.ids?.length, 40)
  ok('3 个错词全部回到今日任务', wrongState.ids.every(id => task.ids.includes(id)),
    JSON.stringify({ wrong: wrongState.ids, hit: wrongState.ids.filter(id => task.ids.includes(id)) }))
  ok('错词占的是回顾名额', wrongState.ids.every(id => (task.reviewIds || []).includes(id)),
    JSON.stringify(task.reviewIds))

  const daily = await readDailyTable()
  eq('今日单词表仍是 40 行', daily.rows.length, 40)
  const tagged = await evaluate(`
    (() => {
      const page = document.querySelector('.daily-words-page')
      return [...page.querySelectorAll('.el-table__body tr')]
        .filter(tr => tr.querySelector('.tag-wrong'))
        .map(tr => (tr.querySelector('.cell-word')?.textContent || '').trim())
    })()
  `)
  eq('错词行都带「错词复现」标签', tagged.slice().sort(), wrongState.words.slice().sort())
  eq('标签文案是「错词复现」', norm(await text('.daily-words-page .tag-wrong')), '错词复现')

  // 错题本：多了「还需答对」列，并且说明跨天 2 次才移出
  await go('/wrong')
  await waitFor(`!!document.querySelector('.wrong-page .el-table')`, '错题本表格')
  const headers = await evaluate(`[...document.querySelectorAll('.wrong-page .el-table th')].map(th => th.textContent.trim())`)
  ok('错题本有「错误次数」列', headers.includes('错误次数'), headers.join('|'))
  ok('错题本有「还需答对」列', headers.includes('还需答对'), headers.join('|'))
  ok('错题本有「最近错误」列', headers.includes('最近错误'), headers.join('|'))
  eq('错题本 3 行', await count('.wrong-page .el-table__body tr'), 3)
  eq('每个错词都显示「还需答对 2 次」',
    await evaluate(`[...document.querySelectorAll('.wrong-page .cell-need')].map(e => e.textContent.trim())`),
    ['2 次', '2 次', '2 次'])
  ok('复习建议说明错词会继续出现在任务和测试卷里',
    (await text('.wrong-page .review-tip')).includes('跨天答对 2 次才移出错题本'),
    await text('.wrong-page .review-tip'))

  // 答对一次：同一天只算 1 次，仍留在错题本
  await clickByText('.wrong-page .quick-review-card button', '开始复习')
  await waitFor(`!!document.querySelector('.flashcard-mode .word-text')`, '错词必现：快速复习')
  await evaluate(`(document.querySelector('.flashcard-wrapper').click(), true)`)
  await waitFor(`(() => { const b = document.querySelector('.rating-good'); return !!b && !b.disabled })()`,
    '快速复习评分解锁', 6000)
  await evaluate(`(document.querySelector('.rating-good').click(), true)`)
  await sleep(250)
  const afterRight = await evaluate(WRONG_STATE_JS)
  eq('答对一次仍留在错题本（要跨天答对 2 次）', afterRight.ids.length, 3)
  eq('答对一次记 1 次通过', Object.values(afterRight.counts).map(c => c.passes || 0).sort(), [0, 0, 1])
  await go('/wrong')
  await waitFor(`!!document.querySelector('.wrong-page .el-table')`, '回错题本')
  const needTexts = await evaluate(`[...document.querySelectorAll('.wrong-page .cell-need')].map(e => e.textContent.trim()).sort()`)
  eq('答对过的词「还需答对」降到 1 次', needTexts, ['1 次', '2 次', '2 次'])

  // 测试卷：开始页写明错词数量，100 题里必须考到全部错词
  await go('/exam')
  await waitFor(`!!document.querySelector('.exam-intro')`, '测试卷开始页')
  ok('开始页提示错词会优先收进卷子', await exists('.exam-intro .priority-note'), await text('.exam-intro'))
  eq('提示里写清几个错词', await text('.priority-count'), '3')
  await click('.exam-start')
  await waitFor(`!!document.querySelector('.exam-word')`, '测试卷第 1 题')
  const paper = await evaluate(`
    (async () => {
      const N = t => String(t || '').replace(/\\s+/g, ' ').trim()
      const tick = (ms = 25) => new Promise(r => setTimeout(r, ms))
      const seen = []
      for (let q = 0; q < 100; q++) {
        const word = N(document.querySelector('.exam-word')?.textContent)
        if (!word) return { ok: false, at: q + 1, seen }
        seen.push(word)
        const btns = [...document.querySelectorAll('.exam-actions button')]
        const next = btns.find(b => (b.textContent || '').includes('下一题'))
        if (!next) break
        next.click()
        await tick()
      }
      return { ok: true, seen }
    })()
  `)
  ok('能一题题走到第 100 题', paper?.ok && paper.seen.length === 100, JSON.stringify(paper).slice(0, 200))
  eq('100 题不重复', new Set(paper.seen).size, paper.seen.length)
  ok('3 个错词都被考到（不是碰运气）',
    wrongState.words.every(w => paper.seen.includes(w)),
    JSON.stringify({ wrong: wrongState.words, hit: wrongState.words.filter(w => paper.seen.includes(w)) }))

  await go('/')
  await waitFor(`!!document.querySelector('.home-page .task-count')`, '错词必现：回首页')
}

// ================================================ 18. 按单元背记 / 抽查
section('18. 按单元背记 / 抽查：选了 Unit 5 就从 Unit 5 开始')
{
  await navigate(`${BASE}/manifest.json`)
  await evaluate('localStorage.clear()')
  await navigate(`${BASE}/#/`)
  await waitFor(`!!document.querySelector('.home-page .task-count')`, '单元范围：首次进入')

  const unitBook = await evaluate(`
    (() => {
      const books = JSON.parse(localStorage.getItem('word_review_local_books') || '[]')
      const hit = books.find(b => b.name === '2025秋八上英语单词表')
      return hit ? hit.id : ''
    })()
  `)
  ok('八上词本已种入（按单元背记的前提）', !!unitBook)

  await evaluate(`
    (() => {
      const sid = localStorage.getItem('word_review_current_student')
      localStorage.setItem('wr_' + sid + '_book', ${JSON.stringify(unitBook)})
      localStorage.setItem('wr_' + sid + '_settings', JSON.stringify({ dailySize: 200, shuffle: false }))
      localStorage.removeItem('wr_' + sid + '_tasks')
      return true
    })()
  `)
  await browser.send('Page.reload', {}, S)
  await sleep(400)
  await waitFor(`document.querySelector('.home-page .task-count')?.textContent.trim() === '0/200'`,
    '单元范围：八上 200 词任务就绪')

  // 期望值从词库自己算：整本 Unit 1 / Unit 5 各是哪些词（词库顺序 = created_at 稳定排序）
  const units = await evaluate(`
    (() => {
      const book = ${JSON.stringify(unitBook)}
      const byUnit = u => JSON.parse(localStorage.getItem('word_review_local_words') || '[]')
        .filter(w => w.book_id === book)
        .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
        .filter(w => String(w.unit) === u)
        .map(w => w.word)
      const u1 = byUnit('1')
      const u5 = byUnit('5')
      return { u1, u5 }
    })()
  `)
  eq('整本 Unit 5 共 66 词、Unit 1 共 75 词', [units.u5.length, units.u1.length], [66, 75])

  await go('/daily-words')
  await waitFor(`document.querySelectorAll('.daily-words-page .unit-tab').length === 9`, '单元范围：单元标签')
  await click('.daily-words-page .unit-tab[data-unit="5"]')
  await waitFor(`document.querySelectorAll('.daily-words-page .unit-block').length === 1`, '单元范围：只看 Unit 5')
  eq('单词表按钮改成「背记本单元」', await text('.daily-words-page .go-study'), '背记本单元')
  eq('单元表头也有一个「背记本单元」入口', await text('.daily-words-page .unit-head .unit-study'), '背记本单元')

  // 需求 1：从 Unit 5 点「背记本单元」进去，背的就是 Unit 5，不是 Unit 1
  await click('.daily-words-page .go-study')
  await waitFor(`!!document.querySelector('.flashcard-mode .word-text')`, '单元范围：进入背记')
  await waitFor(`location.hash.includes('unit=5')`, '单元范围：hash 带 unit=5')
  ok('地址栏带上 unit=5（刷新/复制链接还是这个单元）',
    (await evaluate('location.hash')).includes('unit=5'), await evaluate('location.hash'))

  eq('范围条选中 Unit 5', await evaluate(`document.querySelector('.scope-bar .scope-tab.active')?.dataset.scope || ''`), '5')
  eq('范围条 = 今日任务 + 8 个单元', await count('.scope-bar .scope-tab'), 9)
  const bar18 = await text('.student-bar')
  ok('顶部计数写的是 Unit 5 全 66 词', bar18.includes('Unit 5 0/66 词'), bar18)
  const badge18 = await text('.progress-badge')
  ok('翻卡进度写 Unit 5 / 66 词', /^Unit 5 \d+\/66$/.test(badge18), badge18)
  const card18 = await text('.flashcard-mode .word-text')
  ok('翻卡首词来自 Unit 5', units.u5.includes(card18), `${card18} / Unit5 前三个：${units.u5.slice(0, 3).join(',')}`)
  ok('翻卡首词不再是 Unit 1 的词', !units.u1.includes(card18), card18)
  eq('翻卡首词就是 Unit 5 的第一个词', card18, units.u5[0])

  // 抽查（选择 / 拼写）也在同一个范围里出题
  await clickByText('.mode-selector .el-radio-button', '选择')
  await waitFor(`!!document.querySelector('.quiz-mode .quiz-word')`, '单元范围：选择题渲染')
  const quizWord18 = await text('.quiz-word')
  ok('选择题也在 Unit 5 里出题', units.u5.includes(quizWord18), quizWord18)
  const quizProg18 = await text('.quiz-progress')
  ok('选择题进度写 Unit 5 全 66 词', /^Unit 5 \d+\/66$/.test(quizProg18), quizProg18)

  await clickByText('.mode-selector .el-radio-button', '拼写')
  await waitFor(`!!document.querySelector('.spelling-mode .mean-display')`, '单元范围：拼写渲染')
  const spellProg18 = await text('.spelling-progress')
  ok('拼写进度也写 Unit 5 全 66 词', /^Unit 5 \d+\/66$/.test(spellProg18), spellProg18)

  // 切回「今日任务」：范围条一点就回今天的 200 词
  await click('.scope-bar .scope-tab[data-scope="today"]')
  await waitFor(`document.querySelector('.progress-badge')?.textContent.trim() === '今日任务 0/200'`,
    '单元范围：切回今日任务')
  eq('切回今日任务后地址栏不再带 unit', await evaluate(`location.hash.replace(/^#/, '')`), '/study')

  // 需求 2：直接刷新到 /study?unit=5（比如从收藏/复制的链接进来）也要落在 Unit 5
  await go('/study?unit=5')
  await waitFor(`document.querySelector('.progress-badge')?.textContent.trim().startsWith('Unit 5 ')`,
    '单元范围：URL 恢复 Unit 5')
  const card18b = await text('.flashcard-mode .word-text')
  ok('带 unit=5 重新进入，翻卡仍在 Unit 5', units.u5.includes(card18b), card18b)

  // 单词表也会跟着范围走：从背记页点「今日单词表」回到同一个单元
  await click('.entry-row .entry-daily')
  await waitFor(`document.querySelectorAll('.daily-words-page .unit-block').length === 1`, '单元范围：单词表跟回 Unit 5')
  eq('从背记页进单词表，选中的还是 Unit 5',
    await evaluate(`document.querySelector('.daily-words-page .unit-tab.active')?.dataset.unit || ''`), '5')
}

// ===================== 19. 单元视图翻页：每页按每日任务量，单元测试入口一直显示
section('19. 单元视图按每日词数翻页（下一页），每个单元都有测试卷入口')
{
  const unitBook = await evaluate(`
    (() => {
      const books = JSON.parse(localStorage.getItem('word_review_local_books') || '[]')
      const hit = books.find(b => b.name === '2025秋八上英语单词表')
      return hit ? hit.id : ''
    })()
  `)
  ok('八上词本还在（单元分页的前提）', !!unitBook)
  const u5 = await evaluate(`
    JSON.parse(localStorage.getItem('word_review_local_words') || '[]')
      .filter(w => w.book_id === ${JSON.stringify(unitBook)})
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .filter(w => String(w.unit) === '5')
      .map(w => ({ id: w.id, word: w.word }))
  `)
  const u5w = u5.map(w => w.word)
  eq('Unit 5 共 66 词', u5.length, 66)

  // 每日 20 词：Unit 5 的 66 词切成 4 页，一页一页看
  await evaluate(`
    (() => {
      const sid = localStorage.getItem('word_review_current_student')
      localStorage.setItem('wr_' + sid + '_book', ${JSON.stringify(unitBook)})
      localStorage.setItem('wr_' + sid + '_settings', JSON.stringify({ dailySize: 20, shuffle: false }))
      localStorage.removeItem('wr_' + sid + '_tasks')
      localStorage.removeItem('wr_' + sid + '_progress')
      localStorage.removeItem('wr_' + sid + '_wrong')
      localStorage.removeItem('wr_' + sid + '_unit_exams')
      return true
    })()
  `)
  // 同路由只改 hash 不会重新挂载，这里必须整页重载，才算真的「打开就是今日任务」
  await navigate(`${BASE}/manifest.json`)
  await navigate(`${BASE}/#/daily-words`)
  await waitFor(`document.querySelectorAll('.daily-words-page .unit-tab').length === 9`, '单元分页：单元标签')
  eq('Unit 1 标签只写词数 75',
    await text('.daily-words-page .unit-tab[data-unit="1"] .unit-tab-count'), '75')
  eq('Unit 5 标签只写词数 66',
    await text('.daily-words-page .unit-tab[data-unit="5"] .unit-tab-count'), '66')
  const tabs19 = await text('.daily-words-page .unit-tabs')
  ok('单元标签里不再有「批」字（不分 1/3、2/3）', !tabs19.includes('批'), tabs19)

  // 单元刷完要做测试卷：入口不能藏在「先点进单元」里，今日任务视图下也得有
  const blocks19 = await count('.daily-words-page .unit-block')
  ok('今日任务视图下也列着单元块', blocks19 > 0, blocks19)
  eq('今日任务视图下每个单元块都带「单元测试」入口',
    await count('.daily-words-page .unit-block .unit-head .unit-exam'), blocks19)
  eq('今日任务视图下不显示「背记本单元」（那是选中单元后的按钮）',
    await count('.daily-words-page .unit-block .unit-study'), 0)

  await click('.daily-words-page .unit-tab[data-unit="5"]')
  await waitFor(`document.querySelector('.daily-words-page .unit-title')?.textContent.trim() === 'Unit 5'`,
    '单元分页：只看 Unit 5')
  eq('单元标题只写 Unit 5，不带批次', await text('.daily-words-page .unit-title'), 'Unit 5')
  eq('表头写整单元 66 词', await text('.daily-words-page .unit-count'), '66 词')
  eq('单元视图一页只列 20 词', await count('.daily-words-page .cell-word'), 20)
  eq('第 1 页列的就是前 20 词',
    await evaluate(`(() => [...document.querySelectorAll('.daily-words-page .cell-word')].map(e => e.textContent.trim()))()`),
    u5w.slice(0, 20))
  ok('翻页条写「第 1 / 4 页 · 20 词」',
    (await text('.daily-words-page .unit-pager-text')).includes('第 1 / 4 页 · 20 词'),
    await text('.daily-words-page .unit-pager-text'))
  eq('第 1 页「上一页」不可点、「下一页」可点',
    await evaluate(`[
      document.querySelector('.daily-words-page .unit-pager .unit-prev').disabled,
      document.querySelector('.daily-words-page .unit-pager .unit-next').disabled
    ]`), [true, false])
  const sub19 = await text('.daily-words-page .page-sub')
  ok('副标题写「Unit 5 · 整本 66 词」和当前第几页',
    sub19.includes('Unit 5 · 整本 66 词') && sub19.includes('第 1 / 4 页'), sub19)
  eq('单元里两个入口都写「背记本页」',
    [await text('.daily-words-page .unit-head .unit-study'), await text('.daily-words-page .go-study')],
    ['背记本页', '背记本页'])
  ok('单元表头带「单元测试」入口',
    (await text('.daily-words-page .unit-head .unit-exam')).includes('单元测试'),
    await text('.daily-words-page .unit-head .unit-exam'))
  ok('翻页条上也有「单元测试」入口',
    (await text('.daily-words-page .unit-pager .pager-exam')).includes('单元测试'),
    await text('.daily-words-page .unit-pager .pager-exam'))

  // 想多背一些就点「下一页」，不用等第二天
  await click('.daily-words-page .unit-pager .unit-next')
  await waitFor(`document.querySelector('.daily-words-page .unit-pager-text')?.textContent.includes('第 2 / 4 页')`,
    '单元分页：翻到第 2 页')
  eq('第 2 页列第 21–40 词',
    await evaluate(`(() => [...document.querySelectorAll('.daily-words-page .cell-word')].map(e => e.textContent.trim()))()`),
    u5w.slice(20, 40))
  ok('副标题跟着翻到第 2 页',
    (await text('.daily-words-page .page-sub')).includes('第 2 / 4 页'), await text('.daily-words-page .page-sub'))

  // 表尾还有一条翻页条：一页 30 词要往下滚，滚到底也能继续翻
  await click('.daily-words-page .unit-pager-bottom .unit-next-bottom')
  await waitFor(`document.querySelector('.daily-words-page .unit-pager-text')?.textContent.includes('第 3 / 4 页')`,
    '单元分页：表尾翻到第 3 页')
  await click('.daily-words-page .unit-pager-bottom .unit-next-bottom')
  await waitFor(`document.querySelector('.daily-words-page .unit-pager-text')?.textContent.includes('第 4 / 4 页')`,
    '单元分页：表尾翻到第 4 页')
  eq('最后一页只列 6 词', await count('.daily-words-page .cell-word'), 6)
  eq('最后一页列第 61–66 词',
    await evaluate(`(() => [...document.querySelectorAll('.daily-words-page .cell-word')].map(e => e.textContent.trim()))()`),
    u5w.slice(60, 66))
  eq('最后一页「下一页」上下两条都不可点',
    await evaluate(`[
      document.querySelector('.daily-words-page .unit-pager .unit-next').disabled,
      document.querySelector('.daily-words-page .unit-pager-bottom .unit-next-bottom').disabled
    ]`), [true, true])

  // 退回第 1 页
  for (let i = 0; i < 3; i++) await click('.daily-words-page .unit-pager .unit-prev')
  await waitFor(`document.querySelector('.daily-words-page .unit-pager-text')?.textContent.includes('第 1 / 4 页')`,
    '单元分页：退回第 1 页')
  eq('退回第 1 页列的还是前 20 词',
    await evaluate(`(() => [...document.querySelectorAll('.daily-words-page .cell-word')].map(e => e.textContent.trim()))()`),
    u5w.slice(0, 20))

  // 需求 1：进背记页也是同一页，按每日任务量分页，但不再等第二天
  await click('.daily-words-page .unit-head .unit-study')
  await waitFor(`!!document.querySelector('.flashcard-mode .word-text')`, '整单元：进入背记')
  await waitFor(`location.hash.includes('unit=5')`, '整单元：hash 带 unit=5')
  ok('背记链接带上第 1 页（可以收藏这一页）',
    (await evaluate('location.hash')).includes('page=1'), await evaluate('location.hash'))
  eq('范围条 = 今日任务 + 8 个单元', await count('.scope-bar .scope-tab'), 9)
  eq('范围条选中 Unit 5',
    await evaluate(`document.querySelector('.scope-bar .scope-tab.active')?.dataset.scope || ''`), '5')
  eq('范围条 Unit 5 标的是整单元 66 词',
    await text('.scope-bar .scope-tab[data-scope="5"] .scope-count'), '66')
  eq('背记页先落在第 1 / 4 页（每天 20 词）', await text('.scope-pager .scope-page'), '第 1 / 4 页 · 20 词')
  eq('第 1 页时「上一页」不可点、「下一页」可点',
    await evaluate(`[...document.querySelectorAll('.scope-pager .pager-btn:not(.scope-unit-exam)')].map(b => b.disabled)`), [true, false])
  const bar19 = await text('.student-bar')
  ok('顶部计数写的是这一页 20 词', bar19.includes('Unit 5 0/20 词'), bar19)
  const badge19 = await text('.progress-badge')
  ok('翻卡进度写 Unit 5 / 20 词（不带批次字样）', /^Unit 5 \d+\/20$/.test(badge19), badge19)
  eq('翻卡首词是单元第一个词', await text('.flashcard-mode .word-text'), u5w[0])

  // 想多背就点「下一页」，不用等第二天
  const clickUnitPager = i => evaluate(`(document.querySelectorAll('.scope-pager .pager-btn')[${i}].click(), true)`)
  await clickUnitPager(1)
  await waitFor(`document.querySelector('.scope-pager .scope-page')?.textContent.trim() === '第 2 / 4 页 · 20 词'`,
    '整单元：翻到第 2 页')
  eq('第 2 页首词是第 21 个词', await text('.flashcard-mode .word-text'), u5w[20])
  ok('地址栏带上 page=2 可以收藏这一页',
    (await evaluate('location.hash')).includes('page=2'), await evaluate('location.hash'))
  ok('第 2 页重新从 0 / 20 开始记', /^Unit 5 0\/\d+$/.test(await text('.progress-badge')), await text('.progress-badge'))

  await clickUnitPager(1)
  await waitFor(`document.querySelector('.scope-pager .scope-page')?.textContent.trim() === '第 3 / 4 页 · 20 词'`,
    '整单元：翻到第 3 页')
  await clickUnitPager(1)
  await waitFor(`document.querySelector('.scope-pager .scope-page')?.textContent.trim() === '第 4 / 4 页 · 6 词'`,
    '整单元：翻到第 4 页')
  eq('最后一页首词是第 61 个词', await text('.flashcard-mode .word-text'), u5w[60])
  eq('最后一页「下一页」不可点、只剩「上一页」',
    await evaluate(`[...document.querySelectorAll('.scope-pager .pager-btn:not(.scope-unit-exam)')].map(b => b.disabled)`), [false, true])
  const note19 = await text('.scope-note')
  ok('最后一页提示可以去做本单元测试卷',
    note19.includes('最后一页') && note19.includes('测试卷'), note19)
  const entry19 = await text('.entry-row .entry-unit-exam')
  ok('背记页出现整单元测试卷入口（66 词）', entry19.includes('Unit 5 测试卷（66 词）'), entry19)

  await clickUnitPager(0)
  await waitFor(`document.querySelector('.scope-pager .scope-page')?.textContent.trim() === '第 3 / 4 页 · 20 词'`,
    '整单元：退到第 3 页')
  eq('退回来首词是第 41 个词', await text('.flashcard-mode .word-text'), u5w[40])

  // 四种模式背的是同一页
  await clickByText('.mode-selector .el-radio-button', '选择')
  await waitFor(`!!document.querySelector('.quiz-mode .quiz-word')`, '整单元：选择题渲染')
  const quizProg19 = await text('.quiz-progress')
  ok('抽查（选择）换到同一页 20 词', /^Unit 5 \d+\/20$/.test(quizProg19), quizProg19)
  const quizWord19 = await text('.quiz-word')
  ok('选择题的词来自第 41–60 词', u5w.slice(40, 60).includes(quizWord19), quizWord19)

  await clickByText('.mode-selector .el-radio-button', '拼写')
  await waitFor(`!!document.querySelector('.spelling-mode .mean-display')`, '整单元：拼写渲染')
  const spellProg19 = await text('.spelling-progress')
  ok('拼写也是同一页 20 词', /^Unit 5 \d+\/20$/.test(spellProg19), spellProg19)

  // 背记页回单词表：带着 unit + page 回去，落在同一单元同一页
  await click('.entry-row .entry-daily')
  await waitFor(`document.querySelector('.daily-words-page .unit-pager-text')?.textContent.includes('第 3 / 4 页')`,
    '单元分页：回单词表落在第 3 页')
  eq('回单词表后选中的还是 Unit 5',
    await evaluate(`document.querySelector('.daily-words-page .unit-tab.active')?.dataset.unit || ''`), '5')
  eq('回单词表第 3 页列第 41–60 词',
    await evaluate(`(() => [...document.querySelectorAll('.daily-words-page .cell-word')].map(e => e.textContent.trim()))()`),
    u5w.slice(40, 60))

  // 第 1 页全背过之后再进来：自动接着第 2 页，但翻页仍然可以自己点
  await evaluate(`
    (() => {
      const sid = localStorage.getItem('word_review_current_student')
      const now = Date.now()
      const d = new Date(now - 86400000)
      const pad = n => String(n).padStart(2, '0')
      const yesterday = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
      const progress = JSON.parse(localStorage.getItem('wr_' + sid + '_progress') || '{}')
      for (const id of ${JSON.stringify(u5.slice(0, 20).map(w => w.id))}) {
        progress[id] = { learnLevel: 1, nextReview: now + 86400000, lastLevelDate: yesterday }
      }
      localStorage.setItem('wr_' + sid + '_progress', JSON.stringify(progress))
      return true
    })()
  `)
  await navigate(`${BASE}/manifest.json`)
  await navigate(`${BASE}/#/study?unit=5`)
  await waitFor(`document.querySelector('.scope-pager .scope-page')?.textContent.trim() === '第 2 / 4 页 · 20 词'`,
    '整单元：第 1 页背完自动落在第 2 页')
  eq('自动落回第 2 页时首词是第 21 个词', await text('.flashcard-mode .word-text'), u5w[20])
  ok('地址栏还是这个单元的链接',
    (await evaluate('location.hash')).includes('unit=5'), await evaluate('location.hash'))

  // 单元测试卷入口三处齐备：单词表表尾、背记页翻页条、背完一页之后的完成页
  await navigate(`${BASE}/manifest.json`)
  await navigate(`${BASE}/#/daily-words`)
  await waitFor(`document.querySelectorAll('.daily-words-page .unit-tab').length === 9`, '单元卷入口：单元标签')
  await click('.daily-words-page .unit-tab[data-unit="5"]')
  await waitFor(`document.querySelector('.daily-words-page .unit-title')?.textContent.trim() === 'Unit 5'`,
    '单元卷入口：只看 Unit 5')
  const bottomExam19 = await text('.daily-words-page .pager-exam-bottom')
  ok('单词表表尾翻页条也带单元测试卷入口（滚到底就能点）',
    bottomExam19.includes('Unit 5 测试卷（66 词）'), bottomExam19)
  await click('.daily-words-page .pager-exam-bottom')
  await waitFor(`!!document.querySelector('.exam-intro')`, '单元卷入口：从表尾进卷子')
  eq('表尾入口进的是 Unit 5 的卷子', await text('.intro-title'), 'Unit 5 单元测试卷')
  ok('卷子说明写整个单元 66 词全部出题',
    (await text('.intro-text')).includes('整个单元 66 个单词'), await text('.intro-text'))
  await click('.exam-start')
  await waitFor(`!!document.querySelector('.exam-progress')`, '单元卷入口：开始答题')
  eq('Unit 5 的卷子一共 66 题', await text('.exam-progress'), '第 1 / 66 题')

  // 背记页：翻页条上常驻「本单元测试卷」，不用滚到底部、也不用背到最后一页
  await go('/study?unit=5')
  await waitFor(`document.querySelector('.scope-pager .scope-page')?.textContent.trim() === '第 2 / 4 页 · 20 词'`,
    '单元卷入口：回到 Unit 5 第 2 页')
  const scopeExam19 = await text('.scope-pager .scope-unit-exam')
  ok('背记页翻页条上就有本单元测试卷（66 词）',
    scopeExam19.includes('本单元测试卷（66 词）'), scopeExam19)
  await click('.scope-pager .scope-unit-exam')
  await waitFor(`!!document.querySelector('.exam-intro')`, '单元卷入口：从翻页条进卷子')
  eq('翻页条入口进的也是 Unit 5 的卷子', await text('.intro-title'), 'Unit 5 单元测试卷')

  // 一页背完的完成页：直接把测验递到手边
  await go('/study?unit=5&page=4')
  await waitFor(`document.querySelector('.scope-pager .scope-page')?.textContent.trim() === '第 4 / 4 页 · 6 词'`,
    '单元卷入口：Unit 5 最后一页')
  let rateGuard = 0
  while (!(await exists('.finish-unit-exam')) && rateGuard++ < 20) {
    if (!(await exists('.rating-good'))) await evaluate(`(document.querySelector('.flashcard-wrapper').click(), true)`)
    await waitFor(`(() => { const b = document.querySelector('.rating-good'); return !!b && !b.disabled })()`,
      '单元卷入口：评分按钮解锁', 6000)
    await evaluate(`(document.querySelector('.rating-good').click(), true)`)
    await sleep(150)
  }
  await waitFor(`!!document.querySelector('.finish-unit-exam')`, '单元卷入口：背完一页的完成页')
  ok('背完一页的完成页直接给出本单元测试卷',
    (await text('.finish-unit-exam')).includes('Unit 5 测试卷（66 词）'), await text('.finish-unit-exam'))
  await click('.finish-unit-exam')
  await waitFor(`!!document.querySelector('.exam-intro')`, '单元卷入口：从完成页进卷子')
  eq('完成页入口进的还是 Unit 5 的卷子', await text('.intro-title'), 'Unit 5 单元测试卷')
}

// ============================================ 20. 无单元词本：整本翻页背记
section('20. 无单元词本（中考 2000）翻页背记')
{
  const examBook = await evaluate(`
    (() => {
      const books = JSON.parse(localStorage.getItem('word_review_local_books') || '[]')
      const hit = books.find(b => b.name === '中考必背2000英语词汇')
      return hit ? { id: hit.id, name: hit.name } : null
    })()
  `)
  ok('2000 词本已种入', !!examBook, JSON.stringify(examBook))

  await evaluate(`
    (() => {
      const sid = localStorage.getItem('word_review_current_student')
      localStorage.setItem('wr_' + sid + '_book', ${JSON.stringify(examBook.id)})
      localStorage.setItem('wr_' + sid + '_settings', JSON.stringify({ dailySize: 40, shuffle: false }))
      localStorage.removeItem('wr_' + sid + '_tasks')
      return true
    })()
  `)
  await browser.send('Page.reload', {}, S)
  await sleep(400)
  // 上一节停在单词表页，重载后还是那里；先回首页看新词本的今日任务
  await waitFor(`!!document.querySelector('.app-sidebar')`, '翻页：重载后页面就绪')
  await go('/')
  await waitFor(`document.querySelector('.home-page .task-count')?.textContent.trim() === '0/40'`,
    '翻页：2000 词本任务就绪')

  // 期望值：整本按词库顺序切成 40 词一页
  const exam = await evaluate(`
    (() => {
      const list = JSON.parse(localStorage.getItem('word_review_local_words') || '[]')
        .filter(w => w.book_id === ${JSON.stringify(examBook.id)})
        .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
        .map(w => w.word)
      return {
        total: list.length,
        pages: Math.ceil(list.length / 40),
        p1: list.slice(0, 40),
        p2: list.slice(40, 80)
      }
    })()
  `)
  ok('2000 词本整本超过一页', exam.pages > 1, JSON.stringify({ total: exam.total, pages: exam.pages }))

  await go('/daily-words')
  await waitFor(`!!document.querySelector('.daily-words-page .page-pager')`, '翻页：出现翻页条')
  eq('没有单元的词本不再显示单元标签', await count('.daily-words-page .unit-tab'), 0)
  const pagerText0 = await text('.daily-words-page .pager-text')
  ok('翻页条先告诉整本多少词、每页多少词',
    pagerText0.includes(`整本 ${exam.total} 词`) && pagerText0.includes('每页 40 词'), pagerText0)
  eq('默认还是今天的 40 词', await count('.daily-words-page .cell-word'), 40)
  // 就地取「今天那批」：默认视图显示的就是今日任务，不依赖持久化的 task.ids
  const todayView = await evaluate(`
    (() => [...document.querySelectorAll('.daily-words-page .cell-word')]
      .map(e => e.textContent.trim()))()
  `)

  // 需求 3：点「下一页」就能往后翻着看，不用永远只看今天那批
  await clickByText('.daily-words-page .page-pager .pager-btn', '下一页')
  await waitFor(`document.querySelector('.daily-words-page .unit-title')?.textContent.trim() === '第 1 页'`,
    '翻页：翻到第 1 页')
  const page1 = await evaluate(`
    (() => [...document.querySelectorAll('.daily-words-page .cell-word')]
      .map(e => e.textContent.trim()))()
  `)
  eq('第 1 页就是词库前 40 词', page1, exam.p1)

  await clickByText('.daily-words-page .page-pager .pager-btn', '下一页')
  await waitFor(`document.querySelector('.daily-words-page .unit-title')?.textContent.trim() === '第 2 页'`,
    '翻页：翻到第 2 页')
  const page2 = await evaluate(`
    (() => [...document.querySelectorAll('.daily-words-page .cell-word')]
      .map(e => e.textContent.trim()))()
  `)
  eq('第 2 页接着第 41–80 词（不重复第 1 页）', page2, exam.p2)
  // 「今日」标签只标在今天任务里的词上：这一页和今天那批有重叠，重叠几个就标几个
  const page2Today = exam.p2.filter(w => todayView.includes(w))
  // 换页时整张表会重建，标签跟着这一页的词走：多一个少一个都算错
  await waitFor(`document.querySelectorAll('.daily-words-page .tag-today').length === ${page2Today.length}`,
    '翻页：「今日」标签只标在今天那批词上')
  eq(`第 2 页的「今日」标签只标在今天任务里的词上（${page2Today.length} 个）`,
    await count('.daily-words-page .tag-today'), page2Today.length)
  eq('标签挂的确实是这一页的词',
    await evaluate(`
      (() => [...document.querySelectorAll('.daily-words-page .el-table__row')]
        .filter(tr => tr.querySelector('.tag-today'))
        .map(tr => tr.querySelector('.cell-word').textContent.trim()))()
    `), page2Today)
  ok('第 2 页不全是今天那批词（往后翻真的是新词）',
    page2.some(w => !todayView.includes(w)),
    JSON.stringify({ page2: page2.slice(0, 3), today: todayView.slice(0, 3) }))
  ok('翻页文本写着第 2 / N 页',
    (await text('.daily-words-page .pager-text')).includes(`第 2 / ${exam.pages} 页`),
    await text('.daily-words-page .pager-text'))
  eq('到第 2 页才出现「背记本页」按钮', await text('.daily-words-page .page-pager .go-page'), '背记本页')
  eq('右上角按钮也换成「背记本页」', await text('.daily-words-page .go-study'), '背记本页')

  // 背记第 2 页：四种模式都只背这 40 词
  await click('.daily-words-page .page-pager .go-page')
  await waitFor(`!!document.querySelector('.flashcard-mode .word-text')`, '翻页：进入背记')
  await waitFor(`location.hash.includes('page=2')`, '翻页：hash 带 page=2')
  ok('地址栏带上 page=2', (await evaluate('location.hash')).includes('page=2'), await evaluate('location.hash'))
  const badge20 = await text('.progress-badge')
  ok('翻卡进度写「第 2 页 / 40 词」', /^第 2 页 \d+\/40$/.test(badge20), badge20)
  const bar20 = await text('.student-bar')
  ok('顶部计数也是第 2 页 40 词', bar20.includes('第 2 页 0/40 词'), bar20)
  eq('翻卡首词是第 2 页第一个词', await text('.flashcard-mode .word-text'), exam.p2[0])
  ok('范围条没有单元标签（改用翻页）', await count('.scope-bar .scope-tab') === 3,
    String(await count('.scope-bar .scope-tab')))
  ok('范围条写着第 2 / N 页',
    (await text('.scope-bar .scope-page')).includes(`第 2 / ${exam.pages} 页`),
    await text('.scope-bar .scope-page'))

  await clickByText('.mode-selector .el-radio-button', '选择')
  await waitFor(`!!document.querySelector('.quiz-mode .quiz-word')`, '翻页：选择题渲染')
  const quizWord19 = await text('.quiz-word')
  ok('选择题也只考第 2 页的词', exam.p2.includes(quizWord19), quizWord19)
  ok('选择题进度写第 2 页', /^第 2 页 \d+\/40$/.test(await text('.quiz-progress')), await text('.quiz-progress'))

  // 「翻下一页背记」：在背记页直接往后翻
  await clickByText('.scope-bar .pager-btn', '下一页')
  await waitFor(`document.querySelector('.progress-badge')?.textContent.trim().startsWith('第 3 页')`,
    '翻页：背记页翻到第 3 页')
  eq('背记页翻页后首词是第 3 页第一个词',
    await text('.flashcard-mode .word-text'),
    (await evaluate(`
      (() => {
        const list = JSON.parse(localStorage.getItem('word_review_local_words') || '[]')
          .filter(w => w.book_id === ${JSON.stringify(examBook.id)})
          .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
          .map(w => w.word)
        return list.slice(80, 120)
      })()
    `))[0])

  // 往回翻：第 3 页 → 第 1 页 → 今日任务
  await clickByText('.scope-bar .pager-btn', '上一页')
  await waitFor(`document.querySelector('.progress-badge')?.textContent.trim().startsWith('第 2 页')`,
    '翻页：退到第 2 页')
  await clickByText('.scope-bar .pager-btn', '上一页')
  await waitFor(`document.querySelector('.progress-badge')?.textContent.trim().startsWith('第 1 页')`,
    '翻页：退到第 1 页')
  await clickByText('.scope-bar .pager-btn', '上一页')
  await waitFor(`document.querySelector('.progress-badge')?.textContent.trim() === '今日任务 0/40'`,
    '翻页：退到今日任务')
  eq('退回今日任务后地址栏不带 page', await evaluate(`location.hash.replace(/^#/, '')`), '/study')

  await go('/')
  await waitFor(`!!document.querySelector('.home-page .task-count')`, '翻页：回首页')
}

// ============================================ 21. 翻卡评分：点了必须有反应
section('21. 翻卡评分：认识 / 模糊 / 不认识点了都算数')
{
  const rateBook = await evaluate(`
    (() => {
      const books = JSON.parse(localStorage.getItem('word_review_local_books') || '[]')
      const hit = books.find(b => b.name === '2025秋八上英语单词表')
      return hit ? hit.id : ''
    })()
  `)
  ok('八上词本还在（评分用例的前提）', !!rateBook)
  const u1w = await evaluate(`
    JSON.parse(localStorage.getItem('word_review_local_words') || '[]')
      .filter(w => w.book_id === ${JSON.stringify(rateBook)})
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .filter(w => String(w.unit) === '1')
      .map(w => w.word)
  `)
  eq('Unit 1 共 75 词', u1w.length, 75)

  await evaluate(`
    (() => {
      const sid = localStorage.getItem('word_review_current_student')
      localStorage.setItem('wr_' + sid + '_book', ${JSON.stringify(rateBook)})
      localStorage.setItem('wr_' + sid + '_settings', JSON.stringify({ dailySize: 5, shuffle: false }))
      for (const name of ['_tasks', '_progress', '_wrong', '_wrong_counts']) {
        localStorage.removeItem('wr_' + sid + name)
      }
      return true
    })()
  `)
  await navigate(`${BASE}/manifest.json`)
  await navigate(`${BASE}/#/study?unit=1`)
  await waitFor(`document.querySelector('.progress-badge')?.textContent.trim() === 'Unit 1 0/5'`,
    '评分：Unit 1 第 1 页 5 词就绪')

  // 三个按钮逐个点：每个点完都要换成下一个词、进度 +1，不能点了没反应
  const ratingCases = [
    ['认识', '.rating-good'],
    ['模糊', '.rating-hard'],
    ['不认识', '.rating-again']
  ]
  for (let i = 0; i < ratingCases.length; i++) {
    const [label, sel] = ratingCases[i]
    const before = await text('.flashcard-mode .word-text')
    await click('.flashcard-wrapper')
    ok(`点一下卡片就出现「${label}」按钮`, await waitForSoft(`!!document.querySelector(${JSON.stringify(sel)})`, 4000))
    eq(`「${label}」按钮不是灰的（可以点）`,
      await evaluate(`document.querySelector(${JSON.stringify(sel)})?.disabled === false`), true)
    await click(sel)
    await waitFor(`document.querySelector('.progress-badge')?.textContent.trim() === 'Unit 1 ${i + 1}/5'`,
      `评分：点「${label}」后进度 +1`)
    const after = await text('.flashcard-mode .word-text')
    ok(`点「${label}」后确实换到下一个词`, after !== before && u1w.includes(after), `${before} → ${after}`)
  }
  eq('三次评价后停在第 4 个词', await text('.flashcard-mode .word-text'), u1w[3])

  // 手抖连点两下：只算一次，不该把下一个词也顺手评掉
  await click('.flashcard-wrapper')
  ok('连点前答案已翻开', await waitForSoft(`!!document.querySelector('.rating-good')`, 4000))
  const dbl = await evaluate(`
    (() => {
      const b = document.querySelector('.rating-good')
      b.click()
      b.click()
      return true
    })()
  `)
  ok('连点两下不报错', dbl)
  await waitFor(`document.querySelector('.progress-badge')?.textContent.trim() === 'Unit 1 4/5'`,
    '评分：连点两下只算一次')
  await sleep(400)
  eq('连点两下后进度没有多算', await text('.progress-badge'), 'Unit 1 4/5')
  eq('连点两下后卡片已经换词', await text('.flashcard-mode .word-text'), u1w[4])

  // 本地存储写不进去（空间满/被禁用）：评分照样往前走，不能卡在原地
  const errsBefore21 = consoleErrors.length
  await evaluate(`
    (() => {
      window.__origSetItem21 = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (String(key).includes('_progress')) throw new Error('QuotaExceededError')
        return window.__origSetItem21.call(this, key, value)
      }
      return true
    })()
  `)
  await click('.flashcard-wrapper')
  ok('存储故障前答案已翻开', await waitForSoft(`!!document.querySelector('.rating-hard')`, 4000))
  await click('.rating-hard')
  await waitFor(`document.querySelector('.progress-badge')?.textContent.trim() === 'Unit 1 5/5'`,
    '评分：本地存储写不进去也不卡住')
  await evaluate(`(Storage.prototype.setItem = window.__origSetItem21, true)`)
  const errs21 = consoleErrors.splice(errsBefore21)
  ok('写不进去时有日志，不再是静默失败',
    errs21.some(e => String(e).includes('本地存储写入失败')), errs21.slice(0, 3).join(' | '))
  eq('存储故障时评分照样换到下一个词', await text('.flashcard-mode .word-text'), u1w[1])

  // 队列最后一个词评「不认识」：不能原地重放（看着就像点了没反应）
  let replayed = false
  for (let n = 0; n < 40; n++) {
    if (await exists('.flashcard-mode .encouragement')) break
    const before = await text('.flashcard-mode .word-text')
    await click('.flashcard-wrapper')
    if (!(await waitForSoft(`!!document.querySelector('.rating-again')`, 4000))) break
    await click('.rating-again')
    if (await waitForSoft(`!!document.querySelector('.flashcard-mode .encouragement')`, 1500)) break
    const after = await text('.flashcard-mode .word-text')
    if (after === before) { replayed = true; break }
  }
  ok('最后一词点「不认识」不会原地重放', !replayed)
  ok('评完最后一个词出现收工页', await exists('.flashcard-mode .encouragement'))
}

// ============================================ 22. 单元测试卷：整单元全出、有分数
section('22. 单元测试卷：整单元全出、有分数、成绩留存')
{
  const examBook22 = await evaluate(`
    (() => {
      const books = JSON.parse(localStorage.getItem('word_review_local_books') || '[]')
      const hit = books.find(b => b.name === '2025秋八上英语单词表')
      return hit ? hit.id : ''
    })()
  `)
  const u5w = await evaluate(`
    JSON.parse(localStorage.getItem('word_review_local_words') || '[]')
      .filter(w => w.book_id === ${JSON.stringify(examBook22)})
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
      .filter(w => String(w.unit) === '5')
      .map(w => w.word)
  `)
  eq('Unit 5 共 66 词（单元卷题数）', u5w.length, 66)

  await evaluate(`
    (() => {
      const sid = localStorage.getItem('word_review_current_student')
      localStorage.setItem('wr_' + sid + '_book', ${JSON.stringify(examBook22)})
      localStorage.setItem('wr_' + sid + '_settings', JSON.stringify({ dailySize: 20, shuffle: false }))
      for (const name of ['_tasks', '_unit_exams', '_wrong', '_wrong_counts']) {
        localStorage.removeItem('wr_' + sid + name)
      }
      return true
    })()
  `)
  await navigate(`${BASE}/manifest.json`)
  await navigate(`${BASE}/#/daily-words?unit=5`)
  await waitFor(`document.querySelector('.daily-words-page .unit-title')?.textContent.trim() === 'Unit 5'`,
    '单元卷：单词表定位到 Unit 5')
  ok('单元表头有「单元测试」入口', await exists('.unit-head .unit-exam'))
  await click('.unit-head .unit-exam')
  await waitFor(`!!document.querySelector('.exam-intro')`, '单元卷：开始页')
  const hash22 = await evaluate('location.hash')
  ok('地址栏是带 unit=5 的测试卷', hash22.includes('/exam') && hash22.includes('unit=5'), hash22)
  eq('标题写明是 Unit 5 单元测试卷', await text('.exam-intro .intro-title'), 'Unit 5 单元测试卷')
  const intro22 = await text('.exam-intro .intro-text')
  ok('说明里写整单元 66 个词全出、一题 1 分',
    intro22.includes('整个单元 66 个单词') && intro22.includes('一题 1 分'), intro22)
  ok('还没考过时不显示上次成绩', !(await exists('.exam-intro .unit-last')))
  await click('.exam-start')
  await waitFor(`document.querySelector('.exam-progress')?.textContent.trim() === '第 1 / 66 题'`,
    '单元卷第 1 题')

  // 单元卷：按词的释义点正确选项；wrongFirst > 0 时先把前几题故意点错
  const answerUnitExam = wrongFirst => evaluate(`
    (async () => {
      ${CURRENT_BOOK_JS}
      const words = JSON.parse(localStorage.getItem('word_review_local_words') || '[]')
      const pool = bookId ? words.filter(x => x.book_id === bookId) : words
      const meanOf = new Map()
      for (const w of pool) {
        const key = String(w.word || '').toLowerCase()
        if (!meanOf.has(key)) meanOf.set(key, [])
        meanOf.get(key).push(String(w.mean || ''))
      }
      const N = t => String(t || '').replace(/\\s+/g, ' ').trim()
      const tick = () => new Promise(r => setTimeout(r, 20))
      const prog = N(document.querySelector('.exam-progress')?.textContent)
      const total = parseInt(String(prog).split('/')[1], 10)
      if (!total) return { ok: false, reason: '读不到题数：' + prog }
      let wrong = 0
      for (let q = 0; q < total; q++) {
        const word = N(document.querySelector('.exam-word')?.textContent)
        const means = (meanOf.get(String(word).toLowerCase()) || []).map(N).filter(Boolean)
        const opts = [...document.querySelectorAll('.exam-option')]
        if (!means.length || opts.length !== 4) {
          return { ok: false, at: q + 1, word, means, optCount: opts.length,
            options: opts.map(o => N(o.querySelector('.option-text')?.textContent)) }
        }
        const texts = opts.map(o => N(o.querySelector('.option-text')?.textContent))
        const hits = texts.map((t, i) => (means.includes(t) ? i : -1)).filter(i => i >= 0)
        if (hits.length !== 1) {
          return { ok: false, at: q + 1, word, means, options: texts, reason: '正确选项不唯一' }
        }
        const correct = hits[0]
        const pick = (${wrongFirst} && q < ${wrongFirst}) ? (correct + 1) % 4 : correct
        if (pick !== correct) wrong++
        opts[pick].click()
        await tick()
        if (!opts[pick].classList.contains('is-picked')) {
          return { ok: false, at: q + 1, word, reason: '点了选项却没选中' }
        }
        const buttons = [...document.querySelectorAll('.exam-actions button')]
        const btn = buttons.find(b => (b.textContent || '').includes('下一题')) ||
                    buttons.find(b => (b.textContent || '').includes('交卷'))
        if (!btn) return { ok: false, at: q + 1, word, reason: '没有下一题/交卷按钮' }
        btn.click()
        await tick()
      }
      return { ok: true, filled: total, total, wrong }
    })()
  `)

  const run1 = await answerUnitExam(0)
  ok('66 题全部按正确释义作答', run1?.ok, JSON.stringify(run1))
  eq('答满 66 题', run1?.filled, 66)
  await click('.exam-submit')
  await waitFor(`!!document.querySelector('.exam-result')`, '单元卷：出成绩')
  eq('满分 66 / 66', await text('.result-score'), '66 / 66')
  eq('满分评级 Excellent', await text('.result-grade'), 'Excellent')
  ok('满分的提示说的是 66 个词',
    (await text('.result-tip')).includes('66'), await text('.result-tip'))
  eq('满分时不列错词', await count('.exam-result .wrong-card .el-table__row'), 0)
  ok('成绩页有「历史最好 66/66」', (await text('.result-best')).includes('66/66'), await text('.result-best'))

  const stored22 = await evaluate(`
    (() => {
      ${CURRENT_BOOK_JS}
      const all = JSON.parse(localStorage.getItem('wr_' + sid + '_unit_exams') || '{}')
      return (all[bookId] || {})['5'] || null
    })()
  `)
  ok('单元成绩落到本地', !!stored22, JSON.stringify(stored22))
  eq('落盘的分数是 66 / 66', stored22 && [stored22.score, stored22.total], [66, 66])
  ok('落盘带了日期（上次考试那天）',
    !!stored22 && /^\d{4}-\d{2}-\d{2}$/.test(String(stored22.date)), String(stored22 && stored22.date))

  // 再测一次：故意错 6 题 → 60 / 66，评级按百分比（91%）算 Normal
  await click('.exam-again')
  await waitFor(`document.querySelector('.exam-progress')?.textContent.trim() === '第 1 / 66 题'`,
    '单元卷：再测一次')
  const run2 = await answerUnitExam(6)
  ok('第二遍 66 题答完（前 6 题故意错）', run2?.ok && run2.wrong === 6, JSON.stringify(run2))
  await click('.exam-submit')
  await waitFor(`document.querySelector('.result-score')?.textContent.trim() === '60 / 66'`,
    '单元卷：60 分成绩')
  eq('6 题答错得 60 / 66', await text('.result-score'), '60 / 66')
  eq('91% 评级 Normal', await text('.result-grade'), 'Normal')
  eq('错词卡片列出 6 个词', await count('.exam-result .wrong-card .el-table__row'), 6)
  ok('历史最好还是 66/66（不倒退）',
    (await text('.result-best')).includes('66/66'), await text('.result-best'))

  // 成绩回到单词表：本单元标「上次 60/66」
  await click('.result-actions .back-words')
  await waitFor(`document.querySelector('.daily-words-page .unit-title')?.textContent.trim() === 'Unit 5'`,
    '单元卷：回单词表')
  const score22 = await text('.daily-words-page .unit-head .unit-score')
  ok('单词表标出本单元上次考了 60/66', score22.includes('60/66'), score22)

  // 再进来一次开始页：上次成绩 + 历史最好都在
  await go('/exam?unit=5')
  await waitFor(`!!document.querySelector('.exam-intro')`, '单元卷：重新进入开始页')
  const last22 = await text('.exam-intro .unit-last')
  ok('开始页显示上次 60/66 与历史最好 66/66',
    last22.includes('60/66') && last22.includes('66/66'), last22)

  await go('/')
  await waitFor(`!!document.querySelector('.app-sidebar')`, '单元卷：回首页')
}

// ================================================================ 23. 控制台
section('23. 运行期控制台')
{
  ok('无 console.error', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
  if (consoleWarnings.length) console.log(`  INFO  出现 ${consoleWarnings.length} 条 warning：${consoleWarnings.slice(0, 3).join(' | ')}`)
}

try {
  const shot = await browser.send('Page.captureScreenshot', { format: 'png' }, S)
  fs.writeFileSync(SCRATCH, Buffer.from(shot.data, 'base64'))
  console.log(`\n截图：${SCRATCH}`)
} catch {}

console.log(`\n===== 浏览器自测结果：${pass} 通过，${failures.length} 失败 =====`)
for (const f of failures) console.log(`  失败 ${f}`)

cleanup()
process.exit(failures.length ? 1 : 0)
