import { Ptt } from './PttController/Ptt.js'
import eventBind from './eventBind.js'
import { bindTerminalUpdates } from './terminalAdapter.js'
/**
 * @param {import('../MessagePoster').MessagePoster} messagePoster
 */
export function InitPTT (messagePoster) {
  const ptt = new Ptt(messagePoster)
  function OnUpdate () {
    if (reportMode) console.log('===OnUpdate start===')
    if (showAllLog) console.log('Ptt.clearScreen()')
    ptt.clearScreen()
    if (showAllLog) console.log('Ptt.frame.update()')
    const recognizedFrame = ptt.frame.update()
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
  bindTerminalUpdates(unsafeWindow, () => {
    if (!ready) {
      ready = true
      messagePoster.PostMessage('pttReady', { href: window.location.href })
    }
    ptt.state.lastUpdateTime = Date.now()
    ptt.state.serverfull = false
    OnUpdate()
  })
}
