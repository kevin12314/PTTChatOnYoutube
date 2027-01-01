import { FrameState } from '../PttController/PttState'
import { RunHandler } from './HandlerRunner'
import GotoMain from './GotoMain'
import CheckIsLogined from './Handlers/CheckIsLogined'
import CheckIsInBoard from './Handlers/CheckIsInBoard'
import CheckIsCurrectPost from './Handlers/CheckIsCurrectPost'
import CheckIsInsideTitleInPost from './Handlers/CheckIsInsideTitleInPost'
import GetComment from './Handlers/GetComment'
import CheckIsEndInPost from './Handlers/CheckIsEndInPost'
import CheckIsCurrectLineInPost from './Handlers/CheckIsCurrectLineInPost'
import RecieveData from '../MessagePosterData/RecieveData'
import GetRecentLine from './Handlers/GetRecentLine'

const GetCommentByLineTaskList = [
  () => { if (reportMode) console.log('run GetCommentByLineTaskList'); return { pass: true } },
  CheckIsLogined,
  CheckIsInBoard,
  CheckIsCurrectPost,
  CheckIsInsideTitleInPost,
  CheckIsCurrectLineInPost,
  GetComment,
  CheckIsEndInPost
]

const GetRecentLineTaskList = [
  () => { if (reportMode) console.log('run GetRecentLineTaskList'); return { pass: true } },
  CheckIsLogined,
  CheckIsInBoard,
  CheckIsCurrectPost,
  CheckIsInsideTitleInPost,
  GetRecentLine
]

/**
 * @typedef {import("../PttController/Ptt").Ptt} Ptt
 * @this {Ptt}
 */
function recieveComments () {
  const data = this.recieveData
  const wantsLive = this.readRequest.wantsLive
  this.live.reconcile(data, this.readRequest)
  this.endTask()
  this.msg.PostMessage('alert', { type: 2, msg: '文章讀取完成。' })
  this.msg.PostMessage('newComment', data)
  if (reportMode) console.log(data)
  this.live.tryEnter(data, wantsLive)
}
/**
 * @this {Ptt}
 */
function GetCommentByLine () {
  if (showAllLog) console.log('GetCommentByLine')
  if (this.state.frame === FrameState.otherPageofPost) {
    this.insertText('qr', true)
  }
  this.addTask(RunHandler, GetCommentByLineTaskList, recieveComments)
  this.endTask()
}
/**
 * @this {Ptt}
 */
export default function (data) {
  if (reportMode) console.log('GetCommentByAnySearch', data)
  const result = /^ *([#/?aZGA][^,]+?) *(?:, *([#/?aZGA!].+))? *$/.exec(data.key)
  if (!result) return
  let key = result[1]
  if (result.length > 2 && result[2]) key += '\n' + result[2]
  // A moved confirmed line is read again like a new search from the top.
  const reload = this.live.takeReload(data.board, data.key)
  if (this.postData.board === data.board && this.postData.key === key && !reload) {
    this.postData.samePost()
  } else {
    this.postData.reset()
    this.postData.board = data.board
    this.postData.key = key
    if (data.startLine && !reload) this.postData.endLine = data.startLine
    GotoMain.apply(this)
  }

  this.recieveData = new RecieveData()
  this.recieveData.board = data.board
  this.recieveData.key = data.key
  this.readRequest = { startLine: this.postData.endLine, wantsLive: !!data.live && !data.recent }
  if (data.recent) {
    this.addTask(RunHandler, GetRecentLineTaskList)
  }
  this.addTask(GetCommentByLine)
  this.msg.PostMessage('alert', { type: 1, msg: '文章讀取中。' })
  // Neither a board nor the main menu is guaranteed to repaint on a cursor key.
  if (this.state.frame === FrameState.board || this.state.frame === FrameState.main) {
    this.endTask()
    return
  }
  const res = CheckIsEndInPost.apply(this)
  if (res.pass && !(this.state.frame === FrameState.firstPageofPost)) this.insertText('qr', true)
  this.command.set(() => { this.endTask() })
}
