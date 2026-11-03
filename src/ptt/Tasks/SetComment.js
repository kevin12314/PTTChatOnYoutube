import { FrameState } from '../PttController/PttState'
import { RunHandler } from './HandlerRunner'
import CheckIsLogined from './Handlers/CheckIsLogined'
import CheckIsInBoard from './Handlers/CheckIsInBoard.js'
import CheckIsCurrectPost from './Handlers/CheckIsCurrectPost'
import CheckIsInsideTitleInPost from './Handlers/CheckIsInsideTitleInPost.js'
import SetNewComment from './Handlers/SetNewComment.js'
import LiveSetNewComment from './Handlers/LiveSetNewComment.js'
import LeaveLive from './LeaveLive'
import RecieveData from '../MessagePosterData/RecieveData.js'
import GetCommentByAnySearch from './GetCommentByAnySearch'

// A comment holds about one line; longer text goes out in segments, each
// waiting for the previous one to succeed. A refusal ends the chain with the
// rest still in the composer.

// Live mode returns at once, so keep some distance between segments; an
// article needs to be shown again first, which spaces them already.
const LIVE_SEGMENT_GAP = 1500

const setCommentTaskList = [
  () => { if (reportMode)console.log('run setCommentTaskList'); return { pass: true } },
  CheckIsLogined,
  CheckIsInBoard,
  CheckIsCurrectPost,
  CheckIsInsideTitleInPost
]
/**
 * @this {Ptt}
 */
function startPosting () {
  // Once the article is verified, dialogs belong to the posting handler.
  // Rechecking a title hidden by a dialog can send qq out of the article.
  this.addTask(RunHandler, [SetNewComment], recieveNewComment)
}
/**
 * @this {Ptt}
 */
function recieveNewComment () {
  if (reportMode) console.log(this.postData)
  this.msg.PostMessage('commentedText', this.recieveData)
  // Re-read once, after the last segment: a re-read's completion advances the
  // task queue twice, which would drop a segment queued behind it.
  if (!continueLongComment.call(this, waitForArticle)) {
    this.addTask(GetCommentByAnySearch, { board: this.postData.board, key: this.postData.key })
  }
}
/**
 * The next segment starts from the article PTT shows again after 'y
r',
 * never from a screen still covered by the last prompt.
 * @this {Ptt}
 */
function waitForArticle () {
  const inPost = this.state.frame === FrameState.firstPageofPost || this.state.frame === FrameState.otherPageofPost
  if (inPost && this.match(/瀏覽 第 .+ 頁/)) this.endTask()
  else this.command.set(waitForArticle)
}
/**
 * Live mode updates at least every second, which drives this wait.
 * @this {Ptt}
 */
function waitBeforeNextSegment (until) {
  if (Date.now() >= until) this.endTask()
  else this.command.set(waitBeforeNextSegment, until)
}
/**
 * @this {Ptt}
 * @param {Function} wait task run before the next segment
 * @returns {boolean} whether another segment was queued
 */
function continueLongComment (wait, ...waitArgs) {
  const rest = this.postData.pushRest
  if (!this.recieveData.commentedText || !rest || !rest.trim()) return false
  this.addTask(wait, ...waitArgs)
  this.addTask(SetComment, rest, this.postData.pushSegment + 1)
  return true
}
/**
 * Live mode shows our comment like any other, so there is nothing to re-read.
 * @this {Ptt}
 */
function recieveLiveComment () {
  const fallback = this.postData.liveStep === 'fallback'
  this.live.endPost(!fallback)
  if (fallback) {
    this.msg.PostMessage('alert', { type: 1, msg: '無法在實況模式中推文，改為離開實況後推文。' })
    this.addTask(LeaveLive)
    this.addTask(SetComment, this.postData.livePushText, this.postData.pushSegment)
    return
  }
  // Announced once the live screen is back; a timeout before that leaves the result unknown.
  if (this.recieveData.commentedText) {
    this.msg.PostMessage('alert', { type: 2, msg: '推文成功。' })
    this.msg.PostMessage('commentedText', this.recieveData)
  }
  continueLongComment.call(this, waitBeforeNextSegment, Date.now() + LIVE_SEGMENT_GAP)
}
/**
 * @typedef {import("../PttController/Ptt").Ptt} Ptt
 * @this {Ptt}
 */
export default function SetComment (pushtext, segment = 1) {
  const originalText = pushtext
  let allowedchar = 24
  let addedtext = ''
  let trytime = 7
  while (trytime >= 0 && allowedchar > 0 && pushtext.length > 0) {
    const addtextreg = '(.{0,' + allowedchar + '})(.*)' // (.{0,24})(.*)
    const result = new RegExp(addtextreg).exec(pushtext)
    addedtext += result[1]
    const halfchar = addedtext.match(/[A-Za-z0-9_ :/\\.?=%]/g)
    const halfcount = halfchar ? halfchar.length : 0
    allowedchar = parseInt((48 - addedtext.length * 2 + halfcount) / 2)
    pushtext = result[2]
    if (reportMode) {
      console.log('SetNewPushTask Text Reg==', addedtext.length * 2, '==', halfcount, '==', halfchar)
      console.log('SetNewPushTask Text Reg==', addedtext, '==', pushtext, '==', allowedchar, '==', result)
    }
    trytime--
  }
  // Ptt.unlock ends it, once no segment or re-read is left.
  if (!this.postData.posting) {
    this.postData.posting = true
    this.msg.PostMessage('commentPosting', { active: true })
  }
  this.postData.commentText = addedtext
  this.postData.pushRest = pushtext
  this.postData.pushSegment = segment
  this.postData.TrySetNewComment = 0
  this.recieveData = new RecieveData()
  if (this.live.canPost()) {
    this.postData.liveStep = 'open'
    this.postData.liveAnswered = null
    this.postData.livePushText = originalText
    this.live.beginPost()
    this.addTask(RunHandler, [LiveSetNewComment], recieveLiveComment)
  } else {
    this.addTask(RunHandler, setCommentTaskList, startPosting)
  }
  this.endTask()
}
