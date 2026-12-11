import { FrameState } from 'PttController/PttState.js'

function gotoBoard () {
  this.postData.isCurrectboard = null
  this.insertText('s' + this.postData.board + '\n')
}

function openBoardInfo () {
  this.insertText('i')
}

function leaveBoardInfo () {
  this.insertText('q')
}

/**
 * @typedef {import("../../PttController/Ptt").Ptt} Ptt
 * @this {Ptt}
 * @returns {import('./CheckIsCurrectLineInPost.js').HandlerResult} result
 */
export default function CheckIsInBoard () {
  if (this.state.frame === FrameState.main) {
    return { pass: false, callback: gotoBoard }
  }
  if (this.state.frame === FrameState.boardInfo) {
    const name = this.match(/^\s*名稱[:：]\s*([\w-]+)\s+板主[:：]/) ||
      this.match(/^\s*(?:【\s*)?《([\w-]+)》看板設定/)
    if (name) this.postData.isCurrectboard = name[1].toLowerCase() === this.postData.board.toLowerCase()
    return { pass: false, callback: leaveBoardInfo }
  }
  if (this.state.frame === FrameState.board) {
    // The terminal can shorten the moderator label or omit the middle text.
    const name = this.match(/^\s*【[^】]*】.*(?:看板|系列)《([\w-]+)》\s*$/)
    if (name) this.postData.isCurrectboard = name[1].toLowerCase() === this.postData.board.toLowerCase()
    if (this.postData.isCurrectboard === false) return { pass: false, callback: gotoBoard }
    if (!this.postData.isCurrectboard) return { pass: false, callback: openBoardInfo }
  }
  return { pass: true }
}
