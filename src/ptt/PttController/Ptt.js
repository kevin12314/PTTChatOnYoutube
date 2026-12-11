import { FrameState, PttState } from './PttState.js'
import { PttMatch } from './PttMatch.js'
import { PttTaskManager } from './PttTaskManager.js'
import { PttAutoCommand } from './PttAutoCommand.js'
import { PttFrame } from './PttFrame.js'
import { PttCheckState, checkPttAlive } from './PttCheckState.js'
import { PttCommand } from './PttCommand.js'
import { PttRandomInsert } from './PttRandomInsert.js'
import { PttLive } from './PttLive.js'
import PostData from '../MessagePosterData/PostData.js'
import RecieveData from '../MessagePosterData/RecieveData.js'
import { pasteTerminalText } from '../terminalAdapter.js'
/**
 * @typedef {import("../../MessagePoster").MessagePoster} MessagePoster
 * @param {MessagePoster} msg message poster
 * @returns {object} Ptt
 */
export function Ptt (msg) {
  if (typeof Ptt.cache === 'object') {
    if (showAllLog) console.log('return Ptt cache')
    return Ptt.cache
  }
  if (showAllLog) console.log('instance Ptt')
  this.msg = msg
  this.window = window // 自動
  this.articleReadTimer = null
  this.lastArticleReadTime = null
  this.titleSearch = null

  /** @type {PttState} */
  this.state = PttState()

  this.match = PttMatch

  /** @type {PttTaskManager} */
  this.taskManager = PttTaskManager.apply(this)

  /** @type {PttAutoCommand} */
  this.autoCommand = PttAutoCommand.apply(this)

  /** @type {PttFrame} */
  this.frame = PttFrame.apply(this)

  /** @type {PttCommand} */
  this.command = PttCommand.apply(this)

  /** @type {PttLive} */
  this.live = PttLive.apply(this)

  /** @type {PttRandomInsert} */
  this.randomInsert = PttRandomInsert

  /** @type {PostData} */
  this.postData = PostData

  this.recieveData = new RecieveData()

  /** @type {PttAddTask} */
  this.addTask = function (newTask, ...args) {
    if (reportMode) console.log('this.addTask, now:', this.taskManager.nowTask, 'list:', this.taskManager.taskList)
    this.taskManager.add(newTask, ...args)
    if (!this.taskManager.nowTask) {
      this.runTask()
    }
  }
  this.runTask = function () {
    this.taskManager.next()
    const task = this.taskManager.nowTask
    if (!task) {
      this.unlock()
      return
    }
    this.state.isInsertedText = ''
    if (!this.state.lock) this.lock()
    if (showAllLog) console.log('runTask', task)
    const NormalState = PttCheckState.apply(this)
    console.log('NormalState', NormalState)
    if (NormalState) {
      this.state.lastUpdateTime = Date.now()
      console.log('this.state.lastUpdateTime', new Date())
      if (showAllLog) console.log(task, task.fn, typeof task.fn)
      task.fn.apply(this, task.args)
      this.randomInsert()
      if (showAllLog) console.log('this.PttAliveInterval', this.PttAliveInterval)
      if (!this.PttAliveInterval) {
        // this.PttAliveInterval =  setInterval(checkPttAlive.bind(this), 3500)
        this.PttAliveInterval = window.setInterval(() => {
          checkPttAlive.apply(this)
        }, 3500)
      }
    }
  }
  this.endTask = function () {
    const lasttask = this.taskManager.nowTask
    if (reportMode && lasttask) console.log('endTask', lasttask.fn.name)
    this.runTask()
  }
  this.removeAllTasks = () => {
    this.pendingSearch = null
    this.taskManager.reset()
    this.unlock()
    // A timed-out comment from live mode takes the lock again to cancel it.
    this.live.abortPost()
  }
  this.disconnect = (frame = FrameState.login, reason = 'PTT 回報「程式異常，立刻斷線」。') => {
    const searchSteps = {
      board: '返回文章列表',
      prompt: '開啟標題搜尋',
      results: '等待標題搜尋結果',
      article: '開啟搜尋結果中的文章'
    }
    const step = searchSteps[this.titleSearch]
    this.state.connection = false
    this.state.login = false
    this.state.frame = frame
    this.frame.postedFrame = frame
    this.live.disconnect()
    this.removeAllTasks()
    this.postData.reset()
    this.msg.PostMessage('pttState', frame)
    if (frame === FrameState.serverFull) {
      this.msg.PostMessage('alert', { type: 0, msg: 'PTT 目前連線額滿或系統過載，請稍後再重啟。' })
      return
    }
    const detail = step ? '進行「' + step + '」時，' : ''
    this.msg.PostMessage('alert', { type: 0, msg: detail + reason + '請按「登入」重新連線。' })
  }
  this.lock = () => {
    if (reportMode) console.log('Ptt lock')
    this.state.lock = true
  }
  this.unlock = () => {
    if (reportMode) console.log('Ptt unlock')
    this.state.lock = false
    this.titleSearch = null
    window.clearTimeout(this.articleReadTimer)
    this.articleReadTimer = null
    this.command.cmd = null
    clearInterval(this.PttAliveInterval)
    this.PttAliveInterval = undefined
    // All segments of a comment, and the re-reads between them, ran in one lock.
    if (this.postData.posting) {
      this.postData.posting = false
      this.msg.PostMessage('commentPosting', { active: false })
    }
    // Finish the current response and all nested endTask calls before switching.
    if (this.pendingSearch) {
      window.setTimeout(() => this.flushPendingSearch(), 0)
    }
  }
  this.clearScreen = () => {
    this.state.screenUpdated = false
    this.state.screen = []
  }
  // Mark only article reads; comment text can contain literal r/P characters.
  this.insertText = (str, readsArticle = false) => {
    if (readsArticle) {
      const remaining = this.lastArticleReadTime === null ? 0 : this.lastArticleReadTime + 3100 - Date.now()
      if (remaining > 0) {
        if (this.articleReadTimer !== null) return
        this.articleReadTimer = window.setTimeout(() => {
          this.articleReadTimer = null
          this.insertText(str, true)
        }, remaining)
        return
      }
      this.lastArticleReadTime = Date.now()
      this.state.lastUpdateTime = Date.now()
    }
    if (reportMode) console.log(`insertText: "${str}"`)
    pasteTerminalText(this.window.document, str, unsafeWindow)
    this.state.isInsertedText = str
  }
  Ptt.cache = this
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      this.state.tabInBackGround = false
    } else {
      this.state.tabInBackGround = true
    }
  })
}
