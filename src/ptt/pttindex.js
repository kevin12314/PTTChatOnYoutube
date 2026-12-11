import { Ptt } from './PttController/Ptt.js'
import eventBind from './eventBind.js'
import { bindTerminalUpdates } from './terminalAdapter.js'
/**
 * @param {import('../MessagePoster').MessagePoster} messagePoster
 */
export function InitPTT (messagePoster) {
  const ptt = new Ptt(messagePoster)
  let dismissingSearchFailure = false
  function OnUpdate (disconnected) {
    if (reportMode) console.log('===OnUpdate start===')
    if (showAllLog) console.log('Ptt.clearScreen()')
    ptt.clearScreen()
    if (showAllLog) console.log('Ptt.frame.update()')
    const recognizedFrame = ptt.frame.update(disconnected)
    if (ptt.state.connection === false) return
    if (ptt.titleSearch === 'results' || dismissingSearchFailure) {
      const failure = ptt.match(/^\s*(?:◆\s*)?(找不到符合條件的文章。|搜尋服務異常，請稍候再試。)/)
      if (failure) {
        if (dismissingSearchFailure) return
        dismissingSearchFailure = true
        messagePoster.PostMessage('alert', { type: 0, msg: failure[1] })
        ptt.removeAllTasks()
        ptt.postData.reset()
        ptt.insertText('\n')
        return
      }
      dismissingSearchFailure = false
    }
    // A terminal repaint must not advance handlers before a deferred read.
    if (ptt.articleReadTimer !== null) return
    // While waiting in live mode no task runs; new comments come from the screen.
    if (ptt.live.onUpdate()) return
    if (showAllLog) console.log('runAutoCommand()')
    const skipThisFrame = ptt.autoCommand.runAutoCommand()
    if (!skipThisFrame && recognizedFrame) {
      if (showAllLog) console.log('runCommand()')
      ptt.command.execute()
    }
    if (reportMode) console.log('===OnUpdate end===')
  }
  eventBind.apply(ptt)
  let ready = false
  bindTerminalUpdates(unsafeWindow, disconnected => {
    if (!ready) {
      ready = true
      messagePoster.PostMessage('pttReady', { href: window.location.href })
    }
    ptt.state.lastUpdateTime = Date.now()
    OnUpdate(disconnected)
  })
}
