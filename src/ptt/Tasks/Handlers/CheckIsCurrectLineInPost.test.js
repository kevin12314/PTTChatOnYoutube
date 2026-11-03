const fs = require('fs')
const vm = require('vm')
const assert = require('assert')

const load = path => fs.readFileSync(path, 'utf8')
  .replace(/^import .*$/gm, '')
  .replace(/export default function/g, 'function')
  .replace(/export (function|const)/g, '$1')
const sandbox = { reportMode: false, showAllLog: false }
vm.runInNewContext([
  'src/ptt/PttController/PttState.js',
  'src/ptt/pttTime.js',
  'src/ptt/Tasks/HandlerRunner.js',
  'src/ptt/Tasks/Handlers/CheckIsCurrectLineInPost.js',
  'src/ptt/Tasks/Handlers/GetComment.js'
].map(load).join('\n') + '\nthis.FrameState = FrameState', sandbox)

let screen = []
const inputs = []
const alerts = []
let done = false
const ptt = {
  state: { frame: sandbox.FrameState.otherPageofPost },
  postData: { endLine: 120, haveNormalInsideTitle: false, postTime: new Date(Date.UTC(2026, 10, 2, 20, 0)) },
  readRequest: { startLine: 120 },
  recieveData: { comments: [] },
  msg: { PostMessage: (m, d) => { if (m === 'alert') alerts.push(d.msg) } },
  insertText: text => inputs.push(text),
  match: pattern => screen.map(row => pattern.exec(row)).find(Boolean),
  command: { set (fn, ...args) { ptt.command.cmd = { fn, args } } },
  endTask () {},
  live: { checkAnchor: () => { throw new Error('A read from the top has nothing to check') } }
}
Object.defineProperty(ptt.state, 'screen', { get: () => screen })
const update = rows => {
  screen = rows
  const cmd = ptt.command.cmd
  ptt.command.cmd = null
  cmd.fn.apply(ptt, cmd.args)
}
const page = (from, to, percent, rows) => [...rows, ...Array(23 - rows.length).fill(''),
  `  瀏覽 第 4/4 頁 (${percent}%)  目前顯示: 第 ${from}~${to} 行`]
const comment = (id, minute) => `推 ${id}: 內容`.padEnd(60) + `11/03 07:${minute}`

// Reported by review: the confirmed line 120 is gone after an edit left 80 lines.
screen = page(59, 80, 100, [comment('late', 50)])
sandbox.RunHandler.call(ptt, [sandbox.CheckIsCurrectLineInPost, sandbox.GetComment], () => { done = true })
assert.deepStrictEqual(inputs, ['3.\n'], 'Read again from the top instead of jumping to line 120')
assert.strictEqual(ptt.readRequest.fromTop, true)
assert.strictEqual(ptt.readRequest.anchorOk, false)
assert.strictEqual(alerts.length, 1)

update(page(1, 22, 27, ['作者', '標題', '時間', '───', comment('a', 10), comment('b', 11)]))
assert.strictEqual(done, true, 'The read finishes instead of looping on the old line')
assert.deepStrictEqual(ptt.recieveData.comments.map(c => c.id), ['a', 'b'])
assert.deepStrictEqual(inputs, ['3.\n'])

// An ordinary jump to a line further down still just jumps.
inputs.length = 0
ptt.postData.endLine = 70
ptt.readRequest = { startLine: 70 }
ptt.live.checkAnchor = () => null
screen = page(1, 22, 27, [])
sandbox.RunHandler.call(ptt, [sandbox.CheckIsCurrectLineInPost], () => {})
assert.deepStrictEqual(inputs, ['70.\n'])
assert.strictEqual(ptt.readRequest.fromTop, undefined)
console.log('shortened article line check tests passed')
