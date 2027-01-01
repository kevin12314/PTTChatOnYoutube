import { FrameState } from '../PttController/PttState'
import { RunHandler } from './HandlerRunner'

// The board redraw may be skipped on the way to the main menu. An article
// right after 'v' can still be entering live mode, so keep waiting there.
function CheckIsOutOfLive () {
  const frame = this.state.frame
  return { pass: frame === FrameState.board || frame === FrameState.main, callback: () => {} }
}

const LeaveLiveTaskList = [
  () => { if (reportMode) console.log('run LeaveLiveTaskList'); return { pass: true } },
  CheckIsOutOfLive
]

/**
 * @typedef {import("../PttController/Ptt").Ptt} Ptt
 * @this {Ptt}
 */
export default function LeaveLive () {
  this.live.stop()
  this.live.quit()
  this.addTask(RunHandler, LeaveLiveTaskList)
  this.endTask()
}
