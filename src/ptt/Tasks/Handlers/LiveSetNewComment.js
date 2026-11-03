import { FrameState } from 'src/ptt/PttController/PttState.js'

// Live mode comments through the same prompts as an article, drawn over its
// bottom rows, then restores the live screen.
const OPEN_TIMEOUT = 3000
const REPEAT_GUARD = 2000
const confirmReg = /(.+?): (.+?) +確定\[y\/N]:/
const typeReg = /您覺得這篇文章/
const directReg = /時間太近, 使用|作者本人(?:首推)?, 使用/
const angelReg = /要使用小天使匿名推文嗎/
const messageReg = /按任意鍵繼續/

function bottomRows () {
  return this.state.screen.slice(-3)
}
function matchBottom (reg) {
  for (const row of bottomRows.call(this)) {
    const result = reg.exec(row)
    if (result) return result
  }
  return null
}

/**
 * @typedef {import("../../PttController/Ptt").Ptt} Ptt
 * @this {Ptt}
 * @returns {import('./CheckIsCurrectLineInPost.js').HandlerResult} result
 */
export default function LiveSetNewComment () {
  const res = { pass: false, callback: () => {} }
  const post = this.postData
  this.match(confirmReg) // load the screen
  const confirm = matchBottom.call(this, confirmReg)
  const dialog = confirm || [typeReg, directReg, angelReg, messageReg].some(reg => matchBottom.call(this, reg))

  if (!dialog) {
    if (this.state.frame !== FrameState.live) return res
    if (post.liveStep === 'open') {
      this.insertText('X')
      post.liveStep = 'opened'
      post.liveOpenedAt = Date.now()
    } else if (post.liveStep === 'opened') {
      // X did nothing: comment the old way, leaving live mode first.
      if (Date.now() - post.liveOpenedAt > OPEN_TIMEOUT) {
        post.liveStep = 'fallback'
        res.pass = true
      }
    } else if (post.liveStep === 'dialog') {
      // Back to live mode without confirming: the prompt was cancelled.
      this.msg.PostMessage('alert', { type: 0, msg: '推文未送出，請稍後再試。' })
      post.liveStep = 'failed'
      res.pass = true
    } else {
      res.pass = true // confirmed or failed, and the live screen is back
    }
    return res
  }

  if (post.liveStep === 'confirmed' || post.liveStep === 'failed') return res
  post.liveStep = 'dialog'
  // A repaint of the prompt just answered must not answer it twice.
  const kind = confirm ? 'confirm' : [typeReg, directReg, angelReg, messageReg].findIndex(reg => matchBottom.call(this, reg))
  if (post.liveAnswered && post.liveAnswered.kind === kind && Date.now() - post.liveAnswered.at < REPEAT_GUARD) return res
  post.liveAnswered = { kind, at: Date.now() }
  if (confirm) {
    post.commentText = ''
    this.recieveData.commentedText = confirm[2]
    // No 'r': the live screen comes back by itself.
    this.insertText('y\n')
    post.liveStep = 'confirmed'
  } else if (matchBottom.call(this, typeReg)) {
    this.insertText('\n' + post.commentText + '\n')
  } else if (matchBottom.call(this, directReg)) {
    this.insertText(post.commentText + '\n')
  } else if (matchBottom.call(this, angelReg)) {
    this.insertText('n\n')
  } else {
    // A refusal such as 禁止推薦 or 請再等 N 秒; dismiss it and keep the text.
    const reason = bottomRows.call(this).map(row => row.replace(/請?按任意鍵繼續.*$/, '').trim()).filter(Boolean).pop()
    this.msg.PostMessage('alert', { type: 0, msg: 'PTT 拒絕推文' + (reason ? '：' + reason : '。') })
    this.insertText('\n')
    post.liveStep = 'failed'
  }
  return res
}
