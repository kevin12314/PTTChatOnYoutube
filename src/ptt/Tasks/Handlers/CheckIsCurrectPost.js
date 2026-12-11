import { FrameState } from 'PttController/PttState.js'

const waitForSearch = { pass: false, callback () {} }

/** @this {Ptt} */
function findByTitle () {
  const key = this.postData.key
  const hasResults = this.match(this.frame.titleSearchResults)
  if (this.titleSearch === 'article') return waitForSearch
  if (this.titleSearch === 'results') {
    if (!hasResults) return waitForSearch
    return {
      pass: false,
      callback () {
        this.titleSearch = 'article'
        this.insertText('r', true)
      }
    }
  }
  if (this.titleSearch === 'prompt') {
    if (!this.match(this.frame.titleSearchPrompt)) return waitForSearch
    return {
      pass: false,
      callback () {
        this.titleSearch = 'results'
        this.insertText(key.slice(1) + '\n')
      }
    }
  }
  if (hasResults && this.titleSearch === 'board') return waitForSearch
  return {
    pass: false,
    callback () {
      this.titleSearch = hasResults ? 'board' : 'prompt'
      this.insertText(hasResults ? 'q' : key[0])
    }
  }
}

/**
 * @typedef {import("../../PttController/Ptt").Ptt} Ptt
 * @this {Ptt}
 */
function gotoPost () {
  // An AID already identifies the exact entry, including sticky posts.
  // Sqr can move from a sticky entry to its non-sticky, non-commentable entry.
  if (/^#[A-Za-z0-9_-]{8}$/.test(this.postData.key)) {
    this.insertText(this.postData.key + '\nr', true)
    return
  }
  this.insertText('NPP' + this.postData.key + '\nSqr', true)
}

/**
 * @this {Ptt}
 * @returns {import('./CheckIsCurrectLineInPost.js').HandlerResult} result
 */
export default function CheckIsCurrectPost () {
  const res = { pass: true, callback: gotoPost }
  if (this.titleSearch && this.state.frame !== FrameState.board) {
    const inPost = this.state.frame === FrameState.firstPageofPost || this.state.frame === FrameState.otherPageofPost
    if (this.titleSearch !== 'article' || !inPost) return waitForSearch
    this.titleSearch = null
  }
  if (this.state.frame === FrameState.board) {
    if (/^[/?][^\r\n]+$/.test(this.postData.key)) return findByTitle.call(this)
    res.pass = false
  } else if (this.state.frame === FrameState.main) {
    if (reportMode) {
      console.log('==IsPostCurrectInsideTitle error, Ptt.pagestate:', this.state.frame) // 禁止出現的例外狀況
    }
  }
  return res
}
