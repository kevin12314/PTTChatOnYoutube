import { FrameState } from './PttState.js'
import RecieveData from '../MessagePosterData/RecieveData.js'
import { parseComment } from '../Tasks/Handlers/GetComment.js'

// PTT live mode (實況): after 'v' the server prints new comments of the article
// below its last page and scrolls the screen once it is full.
export const liveStatusReg = / 實況中 \d{2,}:\d{2} \[\+(\d+)\]/
const bannerReg = /^\s*實 況 開 始\s*$/
const serviceDownReg = /實況服務暫時無法使用/
const partialCommentReg = /^(→ |推 |噓 )(.+?): ?(.*)$/

const ENTER_TIMEOUT = 5000
const COUNT_MISMATCH_GRACE = 2500
const QUIT_INTERVAL = 1500
const MIN_OVERLAP_ROWS = 3
const BACKOFF_BASE = 60 * 1000
const BACKOFF_MAX = 10 * 60 * 1000
const STABLE_SESSION = 2 * 60 * 1000
// Every comment prompt (type key, text, confirm, notices) ends on an empty
// answer, and live mode ignores both keys; the board list does not.
const CANCEL_KEYS = '\b'.repeat(60) + '\n'
const CANCEL_INTERVAL = 1500
const CANCEL_TRIES = 3
const CANCEL_TIMEOUT = 10 * 1000

/**
 * Finds the rows added since the last screen. Rows scroll up by some shift; the
 * rows still shown must match and at least a few of them must remain. When more
 * than one shift fits, only the one adding `expected` rows is taken.
 * @param {string[]} oldRows content rows of the last screen
 * @param {string[]} newRows content rows of this screen
 * @param {number} expected rows the status bar count suggests
 * @returns {string[]|null} added non-blank rows, or null when it cannot tell
 */
export function alignLiveRows (oldRows, newRows, expected) {
  const length = rows => {
    let n = rows.length
    while (n > 0 && rows[n - 1] === '') n--
    return n
  }
  const oldLen = length(oldRows)
  const newLen = length(newRows)
  const minKeep = Math.min(MIN_OVERLAP_ROWS, oldLen)
  const candidates = []
  for (let shift = 0; oldLen - shift >= Math.max(minKeep, 1); shift++) {
    const keep = oldLen - shift
    if (keep > newLen) continue
    let same = true
    for (let i = 0; i < keep && same; i++) same = newRows[i] === oldRows[i + shift]
    if (same) candidates.push(newRows.slice(keep, newLen).filter(row => row !== ''))
  }
  if (candidates.length === 1) return candidates[0]
  const fit = candidates.filter(rows => rows.length === expected)
  return fit.length === 1 ? fit[0] : null
}

function sameComment (a, b) {
  const text = s => s.replace(/\s+/g, ' ').trim()
  return a.type === b.type && a.id === b.id && text(a.content) === text(b.content) &&
    a.date.getTime() === b.date.getTime()
}

/**
 * @typedef {import("./Ptt").Ptt} Ptt
 * @this {Ptt}
 */
export function PttLive () {
  const ptt = this
  const live = {
    phase: 'off', // off | entering | active | posting | cancelling | stuck
    target: null, // { board, key, title, date, baseEndLine }
    // Comments delivered while live, kept until a re-read from baseEndLine
    // tells which of its comments are already shown.
    received: [],
    receivedFor: null,
    reload: null, // { board, key } to read again from the top
    failures: 0,
    backoffUntil: 0,
    activeSince: 0,
    lastQuit: 0,
    enterTimer: null,
    lastRows: [],
    baseCount: 0,
    rowsSeen: 0,
    mismatchSince: 0,
    warned: false,
    postDisabled: false, // X did not open a prompt in this article
    cancel: null, // { tries, lastAt, timer } while cancelling a timed-out comment
    postAnswered: false // the timed-out comment was already confirmed with 'y'
  }

  function setPhase (phase) {
    const wasActive = live.phase !== 'off'
    if (live.phase === 'active' && phase === 'off' && Date.now() - live.activeSince > STABLE_SESSION) live.failures = 0
    live.phase = phase
    if (phase !== 'entering') {
      window.clearTimeout(live.enterTimer)
      live.enterTimer = null
    }
    if (wasActive && phase === 'off') ptt.msg.PostMessage('liveState', { active: false })
  }

  function backoff () {
    live.failures++
    live.backoffUntil = Date.now() + Math.min(BACKOFF_BASE * 2 ** (live.failures - 1), BACKOFF_MAX)
  }

  function fail (msg) {
    setPhase('off')
    backoff()
    ptt.msg.PostMessage('alert', { type: 1, msg })
  }

  // The screen no longer tells which comments arrived: leave and let the next
  // re-read from the last confirmed article line fill the gap.
  function resync (reason) {
    if (reportMode) console.log('live resync:', reason)
    setPhase('off')
    backoff()
    live.quit()
    ptt.msg.PostMessage('alert', { type: 1, msg: '實況同步中斷（' + reason + '），改為重新讀取推文。' })
  }

  function deliver (comments) {
    if (comments.length === 0) return
    live.received.push(...comments)
    const data = new RecieveData()
    data.board = live.target.board
    data.key = live.target.key
    data.title = live.target.title
    data.date = live.target.date
    // Only re-reads confirm article lines; keep the base for the next one.
    data.endLine = live.target.baseEndLine
    data.comments = comments
    ptt.msg.PostMessage('newComment', data)
  }

  /** @returns {object[]|null} comments, or null if a row is not a comment */
  function parseRows (rows) {
    const comments = []
    for (const row of rows) {
      let comment = parseComment(row, ptt.postData.postTime)
      if (!comment) {
        // Live text is cut at 128 bytes, which can drop the time.
        const partial = partialCommentReg.exec(row)
        if (!partial) return null
        comment = { type: partial[1], id: partial[2], content: partial[3].replace(/\s+$/g, ''), date: new Date(Date.now()) }
      }
      comments.push(comment)
    }
    return comments
  }

  function readScreen () {
    ptt.match(liveStatusReg)
    const rows = ptt.state.screen.map(row => row.replace(/\s+$/g, ''))
    let statusIndex = rows.length - 1
    while (statusIndex >= 0 && !liveStatusReg.test(rows[statusIndex])) statusIndex--
    if (statusIndex < 0) return null
    return { rows: rows.slice(0, statusIndex), count: +liveStatusReg.exec(rows[statusIndex])[1] }
  }

  function start (screen) {
    let banner = -1
    for (let i = screen.rows.length - 1; i >= 0 && banner < 0; i--) {
      if (bannerReg.test(screen.rows[i])) banner = i
    }
    // Catch-up output pushed the banner away: where it began is unknown.
    if (banner < 0) return resync('無法確認起點')
    const comments = parseRows(screen.rows.slice(banner + 1).filter(row => row !== ''))
    if (!comments) return resync('出現非推文內容')
    setPhase('active')
    live.activeSince = Date.now()
    live.lastRows = screen.rows
    live.baseCount = screen.count
    live.rowsSeen = 0
    live.mismatchSince = 0
    ptt.msg.PostMessage('liveState', { active: true })
    ptt.msg.PostMessage('alert', { type: 2, msg: '已進入實況模式，新推文會即時顯示。' })
    deliver(comments)
  }

  function follow (screen) {
    const received = screen.count - live.baseCount
    const added = alignLiveRows(live.lastRows, screen.rows, received - live.rowsSeen)
    if (!added) return resync('畫面無法比對')
    const comments = parseRows(added)
    if (!comments) return resync('出現非推文內容')
    live.lastRows = screen.rows
    live.rowsSeen += added.length
    deliver(comments)
    // Rows and the count can be drawn in different updates; only a lasting
    // difference means rows were missed or split.
    if (live.rowsSeen === received) live.mismatchSince = 0
    else if (!live.mismatchSince) live.mismatchSince = Date.now()
    else if (Date.now() - live.mismatchSince > COUNT_MISMATCH_GRACE) resync('推文數不符')
  }

  // Text of the last confirmed article line, as GetComment places lines.
  function readAnchor (endLine) {
    const footer = ptt.match(/目前顯示: 第 (\d+)~(\d+) 行/)
    if (!footer) return null
    const startLine = +footer[1]
    const row = endLine - startLine + (startLine < 5 && ptt.postData.haveNormalInsideTitle ? 1 : 0)
    if (row < 0 || row >= ptt.state.screen.length - 1) return null
    return ptt.state.screen[row].replace(/\s+$/g, '')
  }

  live.isActive = () => live.phase !== 'off'

  /** @returns {boolean} whether a timed-out comment still owns the screen */
  live.isRecovering = () => live.phase === 'cancelling' || live.phase === 'stuck'

  function finishCancel (outcome) {
    window.clearTimeout(live.cancel && live.cancel.timer)
    live.cancel = null
    // After 'y' the comment was probably posted; saying it was cancelled
    // would invite posting it twice.
    const result = live.postAnswered
      ? '推文結果未確認，請先確認聊天室是否出現這則推文再決定是否重送'
      : '已取消這則推文'
    if (outcome === 'live') {
      live.phase = 'active'
      live.mismatchSince = 0
      ptt.msg.PostMessage('alert', { type: 1, msg: '推文逾時，' + result + '；文字仍保留在輸入框。' })
    } else if (outcome === 'left') {
      setPhase('off')
      ptt.msg.PostMessage('alert', { type: 1, msg: '推文逾時並離開實況，' + result + '；文字仍保留在輸入框。' })
    } else {
      // Not confirmed: send nothing more, and let nothing start, until the
      // screen shows live mode or a board again.
      live.phase = 'stuck'
      ptt.msg.PostMessage('alert', { type: 0, msg: '推文逾時，無法確認 PTT 畫面狀態，請到「PTT畫面」分頁手動處理' + (live.postAnswered ? '；推文結果未確認' : '') + '；文字仍保留在輸入框。' })
    }
    // Also runs a search that waited for the screen.
    ptt.unlock()
  }

  // The prompt may still be waiting for input: cancel it before anything else
  // reaches the screen, and resume only once a known screen is back.
  function recover () {
    ptt.match(liveStatusReg)
    const rows = ptt.state.screen
    const last = rows.length ? rows[rows.length - 1] : ''
    const frame = ptt.state.frame
    if (liveStatusReg.test(last)) return finishCancel('live')
    if (frame === FrameState.board || frame === FrameState.main ||
      frame === FrameState.firstPageofPost || frame === FrameState.otherPageofPost) {
      return finishCancel('left')
    }
    if (live.phase === 'stuck') return
    const cancel = live.cancel
    if (Date.now() - cancel.lastAt < CANCEL_INTERVAL) return
    if (cancel.tries >= CANCEL_TRIES) return finishCancel('stuck')
    cancel.tries++
    cancel.lastAt = Date.now()
    ptt.insertText(CANCEL_KEYS)
  }

  /**
   * Whether a re-read starting after the confirmed line still finds that line
   * where it was. An edit moving lines makes the line number useless.
   * @param {number} startLine article line the re-read started after
   * @param {number} targetLine screen row of the first line after startLine
   * @returns {boolean|null} null when there is nothing to check
   */
  live.checkAnchor = (startLine, targetLine) => {
    const from = live.receivedFor
    if (!from || from.anchor == null || from.baseEndLine !== startLine) return null
    const row = targetLine - 1
    if (row < 0 || row >= ptt.state.screen.length) return null
    return ptt.state.screen[row].replace(/\s+$/g, '') === from.anchor
  }

  /** @returns {boolean} whether this article must be read again from the top */
  live.takeReload = (board, key) => {
    const reload = live.reload
    live.reload = null
    return !!reload && reload.board === board && reload.key === key
  }

  /** @returns {boolean} whether this screen belongs to live mode */
  live.onUpdate = () => {
    if (live.isRecovering()) {
      recover()
      return true
    }
    if (live.phase === 'off') return false
    if (ptt.state.lock) {
      // A task waiting on the live screen (between comment segments) still
      // lets new comments through; the task itself runs on this update too.
      if (live.phase === 'active' && ptt.state.frame === FrameState.live) {
        const screen = readScreen()
        if (screen) follow(screen)
      }
      return false
    }
    if (ptt.match(serviceDownReg)) {
      fail('實況服務暫時無法使用，暫時改回定時更新推文。')
      return false // let the auto command dismiss the message
    }
    if (ptt.state.frame !== FrameState.live) {
      if (live.phase === 'entering') return true
      setPhase('off') // left by hand
      return false
    }
    const screen = readScreen()
    if (!screen) return true
    if (live.phase === 'entering') start(screen)
    else follow(screen)
    return true
  }

  /** Enter live mode from the end of the article just read. */
  live.tryEnter = (data, wanted) => {
    if (!wanted || live.phase !== 'off' || live.reload || Date.now() < live.backoffUntil) return
    if (ptt.state.lock || ptt.pendingSearch || ptt.taskManager.taskList.length > 0) return
    const inPost = ptt.state.frame === FrameState.firstPageofPost || ptt.state.frame === FrameState.otherPageofPost
    if (!inPost || !ptt.match(/瀏覽 第 \d+\/\d+ 頁 \(100%\)/)) return
    if (!live.target || live.target.board !== data.board || live.target.key !== data.key) {
      live.warned = false
      live.postDisabled = false
    }
    live.target = {
      board: data.board,
      key: data.key,
      title: data.title,
      date: data.date,
      baseEndLine: data.endLine
    }
    if (!live.receivedFor || live.receivedFor.board !== data.board || live.receivedFor.key !== data.key ||
      live.receivedFor.baseEndLine !== data.endLine) {
      live.received = []
      live.receivedFor = { board: data.board, key: data.key, baseEndLine: data.endLine, anchor: readAnchor(data.endLine) }
    }
    live.phase = 'entering'
    live.enterTimer = window.setTimeout(() => {
      if (live.phase === 'entering') fail('無法進入實況模式，暫時改回定時更新推文。')
    }, ENTER_TIMEOUT)
    ptt.insertText('v')
  }

  live.canPost = () => live.phase === 'active' && !live.postDisabled

  // Prompts cover the screen while posting; PTT restores it afterwards and
  // then prints the comments queued meanwhile, so following resumes from the
  // screen as it was before.
  live.beginPost = () => {
    if (live.phase === 'active') live.phase = 'posting'
  }

  /** @param {boolean} ok false when live mode cannot comment here */
  live.endPost = ok => {
    if (live.phase !== 'posting') return
    live.phase = 'active'
    live.mismatchSince = 0
    if (!ok) live.postDisabled = true
  }

  /** The posting task timed out; called after the tasks were cleared. */
  live.abortPost = () => {
    if (live.phase !== 'posting') return
    live.phase = 'cancelling'
    live.cancel = { tries: 0, lastAt: 0, timer: null }
    live.postAnswered = ptt.postData.liveStep === 'confirmed'
    ptt.lock() // keep other tasks off the prompt until it is cancelled
    live.cancel.timer = window.setTimeout(() => {
      if (live.phase === 'cancelling') finishCancel('stuck')
    }, CANCEL_TIMEOUT)
    recover()
  }

  /** A task needs the screen: stop following, then leave with quit(). */
  live.stop = () => setPhase('off')

  live.disconnect = () => {
    window.clearTimeout(live.cancel && live.cancel.timer)
    live.cancel = null
    setPhase('off')
  }

  live.quit = () => {
    if (Date.now() - live.lastQuit < QUIT_INTERVAL) return
    live.lastQuit = Date.now()
    ptt.insertText('q')
  }

  function warnRepeat () {
    if (live.warned) return
    live.warned = true
    ptt.msg.PostMessage('alert', { type: 1, msg: '實況推文無法與文章對齊，部分推文可能重複顯示。' })
  }

  /**
   * Drops comments of a re-read that live mode already delivered. That needs
   * the confirmed line to be unchanged: then both lists start right after it,
   * and only an ordered prefix match is dropped. Otherwise everything is kept,
   * so comments may repeat but are not lost.
   * @param {RecieveData} data re-read result
   * @param {{startLine: number, anchorOk: boolean|null|undefined, fromTop: boolean|undefined}} request
   *   re-read start, its anchor check, and whether it already read the whole article
   */
  live.reconcile = (data, request) => {
    const from = live.receivedFor
    const received = live.received
    live.received = []
    live.receivedFor = null
    if (!from || from.board !== data.board || from.key !== data.key || from.baseEndLine !== request.startLine) return
    // A shortened article was already read again from the top: keep it all.
    if (request.fromTop) return
    if (request.anchorOk === false) {
      // Lines moved: comments may now sit before the old line number.
      live.reload = { board: data.board, key: data.key }
      ptt.msg.PostMessage('alert', { type: 1, msg: '文章內容已變動，將重新載入全部推文，可能出現重複推文。' })
      return
    }
    if (received.length === 0) return
    if (request.anchorOk !== true) return warnRepeat()
    let matched = 0
    while (matched < received.length && matched < data.comments.length &&
      sameComment(received[matched], data.comments[matched])) matched++
    data.comments.splice(0, matched)
    if (matched < received.length) warnRepeat()
  }

  return live
}
