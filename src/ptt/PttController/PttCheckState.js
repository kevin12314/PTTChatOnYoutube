import { FrameState } from './PttState.js'

/**
 * @typedef {import("./Ptt").Ptt} Ptt
 * @this {Ptt}
 */
function Reconnect () {
  const disconnectBtn = document.querySelector('.btn.btn-danger[type=button]')
  if (disconnectBtn) {
    disconnectBtn.click()
    this.state.login = false
    this.state.screenUpdated = false
    this.state.frame = FrameState.login
    this.state.reconnectTime--
  }
}
/**
 * @this {Ptt}
 */
export function checkPttAlive () {
  const now = Date.now()
  if (this.state.tabInBackGround) {
    this.state.lastUpdateTime = now
  } else {
    if (now > this.state.lastUpdateTime + 10000) {
      this.msg.PostMessage('alert', { type: 0, msg: 'Ptt無回應，請稍後再試，或重新啟動PTT。' })
      this.removeAllTasks()
      this.command.remove()
    } else {
      this.msg.PostMessage('alert', { type: 1, msg: '指令執行中......' })
    }
  }
}

/**
 * @this {Ptt}
 */
export function PttCheckState () {
  if (this.state.frame === FrameState.serverFull) return false
  Reconnect.apply(this)
  return true
}
