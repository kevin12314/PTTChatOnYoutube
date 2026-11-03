import { FrameState } from '../PttController/PttState'
import { RunHandler } from './HandlerRunner'

// Leaving live mode ends the pager and redraws the board list. Right after 'v'
// the article may still be shown, so only the board list confirms the exit;
// the live auto command repeats q while still live.
function CheckIsOutOfLive () {
  return { pass: this.state.frame === FrameState.board, callback: () => {} }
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
