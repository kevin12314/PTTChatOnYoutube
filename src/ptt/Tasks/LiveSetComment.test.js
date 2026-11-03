const fs = require('fs')
const vm = require('vm')
const assert = require('assert')

const load = path => fs.readFileSync('src/ptt/' + path + '.js', 'utf8')
  .replace(/^import .*$/gm, '')
  .replace(/export default function/g, 'function')
  .replace(/export (function|const)/g, '$1')
let now = Date.UTC(2026, 10, 3, 7, 0)
class FakeDate extends Date {
  constructor (...args) { if (args.length) super(...args); else super(now) }
  static now () { return now }
}
const sandbox = {
  Date: FakeDate,
  reportMode: false,
  showAllLog: false,
  showCommand: false,
  window: { setTimeout: () => 0, clearTimeout () {} },
  parsePttPostTime: () => new FakeDate(),
  GetCommentByAnySearch: function GetCommentByAnySearch () {}
}
vm.runInNewContext([
  'PttController/PttState', 'pttTime', 'MessagePosterData/RecieveData', 'Tasks/Handlers/GetComment',
  'PttController/PttLive', 'PttController/PttFrame', 'PttController/PttCommand', 'Tasks/HandlerRunner',
  'Tasks/Handlers/CheckIsLogined', 'Tasks/Handlers/CheckIsInBoard', 'Tasks/Handlers/CheckIsCurrectPost',
  'Tasks/Handlers/CheckIsInsideTitleInPost', 'Tasks/Handlers/SetNewComment',
  'Tasks/Handlers/LiveSetNewComment', 'Tasks/LeaveLive', 'Tasks/SetComment'
].map(load).join('\n') + '\nthis.FrameState = FrameState', sandbox)
const { FrameState } = sandbox

const comment = (id, text, minute) => `推 ${id}`.padEnd(16) + `: ${text}`.padEnd(50) + `11/03 07:${String(minute).padStart(2, '0')}`
const status = count => ` 實況中 00:05 [+${count}]  (X)留言 (B)鈴聲[關閉] (T/M/S)調時 (q)離開   11/03 07:10`
const banner = '                                  實 況 開 始'
const pad = rows => [...rows, ...Array(23 - rows.length).fill('')].slice(0, 23)

function setup () {
  const inputs = []
  const messages = []
  const queue = []
  const ptt = {
    articleReadTimer: null,
    pendingSearch: null,
    state: { lock: false, frame: FrameState.otherPageofPost, screen: [] },
    postData: { board: 'C_Chat', key: '/直播單', postTime: new FakeDate(Date.UTC(2026, 10, 2, 22, 0)), haveNormalInsideTitle: false },
    msg: { PostMessage: (m, d) => messages.push({ m, d }) },
    match (pattern) { return this.state.screen.map(row => new RegExp(pattern).exec(row)).find(Boolean) },
    insertText: text => inputs.push(text),
    taskManager: { taskList: queue },
    lock () { this.state.lock = true },
    unlock () { this.state.lock = false },
    // Ptt.removeAllTasks, as checkPttAlive calls it on a silent screen.
    removeAllTasks () {
      queue.length = 0
      this.unlock()
      this.live.abortPost()
    },
    addTask (fn, ...args) { queue.push({ fn, args }) },
    endTask () {
      const task = queue.shift()
      if (!task) { this.state.lock = false; return }
      task.fn.apply(this, task.args)
    }
  }
  ptt.live = sandbox.PttLive.call(ptt)
  ptt.frame = sandbox.PttFrame.call(ptt)
  ptt.command = sandbox.PttCommand.call(ptt)
  // pttindex's update: frame, then live mode, then the pending command.
  ptt.show = (rows, bottom) => {
    ptt.state.screen = [...pad(rows), bottom]
    const recognized = ptt.frame.update()
    if (ptt.live.onUpdate()) return
    if (recognized) ptt.command.execute()
  }
  // Enter live mode from the end of a read article.
  ptt.state.screen = [...Array(22).fill('內容'), '  瀏覽 第 5/5 頁 (100%)  目前顯示: 第 99~120 行']
  ptt.live.tryEnter(Object.assign(new sandbox.RecieveData(), { board: 'C_Chat', key: '/直播單', endLine: 120 }), true)
  ptt.rows = ['文章內容', comment('old', '舊推文', 1), banner]
  ptt.show(ptt.rows, status(0))
  assert.strictEqual(ptt.live.phase, 'active')
  inputs.length = 0
  return { ptt, inputs, messages }
}
const post = (ptt, text) => {
  ptt.lock()
  sandbox.SetComment.call(ptt, text)
}

// Commenting from live mode: X, the usual prompts, then the live screen is back.
{
  const { ptt, inputs, messages } = setup()
  post(ptt, '測試推文')
  assert.strictEqual(ptt.live.phase, 'posting')
  assert.deepStrictEqual(inputs, ['X'], 'Comment without leaving live mode')
  ptt.show(ptt.rows, '您覺得這篇文章 1.值得推薦 2.給它噓聲 3.只加註解 [1]? ')
  assert.strictEqual(ptt.state.frame, FrameState.live, 'The prompt keeps the live frame')
  ptt.show(ptt.rows, '您覺得這篇文章 1.值得推薦 2.給它噓聲 3.只加註解 [1]? ')
  assert.deepStrictEqual(inputs, ['X', '\n測試推文\n'], 'A repaint does not answer twice')
  ptt.show(ptt.rows, 'testuser: 測試推文                    確定[y/N]:')
  assert.deepStrictEqual(inputs, ['X', '\n測試推文\n', 'y\n'], 'No r after confirming: live mode comes back by itself')
  // Restored screen, then our comment printed by live mode.
  const rows = [...ptt.rows, comment('testuser', '測試推文', 2)]
  ptt.show(rows, status(1))
  assert.strictEqual(ptt.live.phase, 'active')
  assert.strictEqual(ptt.state.lock, false)
  assert.deepStrictEqual(messages.filter(x => x.m === 'commentedText').map(x => x.d.commentedText), ['測試推文'])
  assert.ok(messages.some(x => x.m === 'alert' && x.d.msg === '推文成功。'))
  now += 1000
  ptt.show(rows, status(1))
  const delivered = messages.filter(x => x.m === 'newComment').flatMap(x => x.d.comments).map(c => c.id.trim())
  assert.deepStrictEqual(delivered, ['testuser'], 'Our comment arrives like any other')
  assert.ok(!inputs.includes('q'), 'Live mode was never left')
  assert.ok(!ptt.taskManager.taskList.length, 'Nothing is re-read')
  console.log('live comment tests passed')
}

// Comments that arrive while typing are printed after the screen is restored.
{
  const { ptt, messages } = setup()
  post(ptt, '推文')
  ptt.show(ptt.rows, '您覺得這篇文章 1.值得推薦 2.給它噓聲 3.只加註解 [1]? ')
  ptt.show(ptt.rows, 'testuser: 推文   確定[y/N]:')
  const rows = [...ptt.rows, comment('a', '打字時', 2), comment('b', '打字時', 2), comment('testuser', '推文', 2)]
  ptt.show(rows, status(3))
  now += 1000
  ptt.show(rows, status(3))
  assert.strictEqual(ptt.live.phase, 'active')
  const delivered = messages.filter(x => x.m === 'newComment').flatMap(x => x.d.comments).map(c => c.id.trim())
  assert.deepStrictEqual(delivered, ['a', 'b', 'testuser'])
}

// A refusal is reported, dismissed, and the text stays in the composer.
{
  const { ptt, inputs, messages } = setup()
  post(ptt, '太快了')
  ptt.show(ptt.rows, '本板禁止快速連續推文，請再等 5 秒                    請按任意鍵繼續')
  assert.deepStrictEqual(inputs, ['X', '\n'])
  assert.ok(messages.some(x => x.m === 'alert' && x.d.msg.includes('請再等 5 秒')))
  ptt.show(ptt.rows, status(0))
  assert.strictEqual(ptt.live.phase, 'active')
  assert.strictEqual(ptt.live.canPost(), true, 'A refusal does not disable live comments')
  assert.ok(!messages.some(x => x.m === 'commentedText'), 'Nothing removed from the composer')
  console.log('live comment refusal tests passed')
}

// X doing nothing falls back to leaving live mode and commenting from the article.
{
  const { ptt, inputs, messages } = setup()
  post(ptt, '退回')
  for (let i = 0; i < 4; i++) {
    now += 1000
    ptt.show(ptt.rows, status(0))
  }
  assert.strictEqual(ptt.live.phase, 'off', 'Leaving for the old way')
  assert.deepStrictEqual(inputs, ['X', 'q'])
  assert.strictEqual(ptt.live.postDisabled, true, 'Do not try X again in this article')
  assert.ok(messages.some(x => x.m === 'alert' && x.d.msg.includes('改為離開實況後推文')))
  // The old way continues once the board list confirms the exit.
  ptt.state.screen = ['【板主:a】   看板《C_Chat》', '[←]離開 [→]閱讀']
  ptt.frame.update()
  ptt.command.execute()
  assert.strictEqual(ptt.postData.commentText, '退回', 'Comment again outside live mode')
  console.log('live comment fallback tests passed')
}

// A comment timing out inside a prompt: cancel it first, resume only after.
const CANCEL = '\b'.repeat(60) + '\n'
{
  const { ptt, inputs, messages } = setup()
  post(ptt, '逾時')
  ptt.show(ptt.rows, '您覺得這篇文章 1.值得推薦 2.給它噓聲 3.只加註解 [1]? ')
  // The text prompt has no keyword; the live clock stops while it waits.
  ptt.show(ptt.rows, '推 testuser: 逾時')
  ptt.removeAllTasks()
  assert.strictEqual(ptt.live.phase, 'cancelling')
  assert.deepStrictEqual(inputs, ['X', '\n逾時\n', CANCEL], 'Clear and leave the prompt, never q')
  assert.strictEqual(ptt.state.lock, true, 'No other task may type into the prompt')
  assert.strictEqual(ptt.live.isRecovering(), true)
  ptt.show(ptt.rows, '推 testuser:')
  assert.deepStrictEqual(inputs, ['X', '\n逾時\n', CANCEL], 'Wait before trying again')
  now += 2000
  ptt.show(ptt.rows, status(0))
  assert.strictEqual(ptt.live.phase, 'active', 'Back to following the restored screen')
  assert.strictEqual(ptt.state.lock, false)
  assert.ok(messages.some(x => x.m === 'alert' && x.d.msg.includes('已取消這則推文')))
  assert.ok(!messages.some(x => x.m === 'commentedText'), 'The text stays in the composer')
  assert.ok(!inputs.includes('q'))
  console.log('live comment timeout cancel tests passed')
}

// Timing out after 'y': the comment probably went out, so do not say cancelled.
{
  const { ptt, messages } = setup()
  post(ptt, '已送出')
  ptt.show(ptt.rows, '您覺得這篇文章 1.值得推薦 2.給它噓聲 3.只加註解 [1]? ')
  ptt.show(ptt.rows, 'testuser: 已送出   確定[y/N]:')
  assert.ok(!messages.some(x => x.m === 'alert' && x.d.msg.includes('推文成功')), 'Not announced before PTT is back')
  ptt.removeAllTasks()
  ptt.show(ptt.rows, status(0))
  const alerts = messages.filter(x => x.m === 'alert').map(x => x.d.msg)
  assert.ok(alerts.some(msg => msg.includes('推文結果未確認')))
  assert.ok(!alerts.some(msg => msg.includes('已取消')))
  console.log('live comment unconfirmed result tests passed')
}

// A prompt that will not go away: stop typing and wait for a known screen.
{
  const { ptt, inputs, messages } = setup()
  post(ptt, '卡住')
  ptt.show(ptt.rows, '推 testuser: 卡住')
  ptt.removeAllTasks()
  for (let i = 0; i < 6; i++) {
    now += 1600
    ptt.show(ptt.rows, '推 testuser: 卡住')
  }
  assert.strictEqual(inputs.filter(x => x === CANCEL).length, 3, 'Three tries at most')
  assert.strictEqual(ptt.live.phase, 'stuck')
  assert.strictEqual(ptt.state.lock, false)
  assert.ok(messages.some(x => x.m === 'alert' && x.d.msg.includes('手動處理')))
  const sent = inputs.length
  now += 5000
  ptt.show(ptt.rows, '推 testuser: 卡住')
  assert.strictEqual(inputs.length, sent, 'Nothing more is typed while stuck')
  // Handled by hand; the board list lets polling resume.
  ptt.show(['【板主:a】   看板《C_Chat》', '[←]離開 [→]閱讀'], '')
  assert.strictEqual(ptt.live.phase, 'off')
  assert.strictEqual(ptt.live.isRecovering(), false)
  assert.ok(messages.some(x => x.m === 'liveState' && x.d.active === false))
  console.log('live comment stuck recovery tests passed')
}

// Long text: each segment waits for the previous one, spaced out in live mode.
const confirmRow = text => 'testuser: ' + text + '   確定[y/N]:'
const typeRow = '您覺得這篇文章 1.值得推薦 2.給它噓聲 3.只加註解 [1]? '
function postSegment (ptt, text, rows, count) {
  ptt.show(ptt.rows, typeRow)
  ptt.show(ptt.rows, confirmRow(text))
  ptt.rows = [...rows, comment('testuser', text.slice(0, 10), 3)]
  ptt.show(ptt.rows, status(count))
}
{
  const { ptt, inputs, messages } = setup()
  const first = '長'.repeat(24)
  post(ptt, first + '下一段')
  const start = now
  postSegment(ptt, first, ptt.rows, 1)
  assert.deepStrictEqual(inputs, ['X', '\n' + first + '\n', 'y\n'])
  assert.strictEqual(ptt.state.lock, true, 'The next segment is on its way')
  // Comments keep arriving while waiting between segments.
  now += 1000
  ptt.rows = [...ptt.rows, comment('other', '等待時', 3)]
  ptt.show(ptt.rows, status(2))
  assert.deepStrictEqual(inputs.slice(3), [], 'Wait before the next segment')
  const whileWaiting = messages.filter(x => x.m === 'newComment').flatMap(x => x.d.comments).map(c => c.id.trim())
  assert.ok(whileWaiting.includes('other'), 'Delivered during the wait, not after the chain')
  now += 1000
  ptt.show(ptt.rows, status(2))
  assert.deepStrictEqual(inputs.slice(3), ['X'])
  assert.ok(now - start >= 1500)
  postSegment(ptt, '下一段', ptt.rows, 3)
  assert.deepStrictEqual(inputs.slice(3), ['X', '\n下一段\n', 'y\n'])
  assert.strictEqual(ptt.state.lock, false, 'Done after the last segment')
  assert.deepStrictEqual(messages.filter(x => x.m === 'commentedText').map(x => x.d.commentedText), [first, '下一段'])
  now += 1000
  ptt.show(ptt.rows, status(3))
  const delivered = messages.filter(x => x.m === 'newComment').flatMap(x => x.d.comments).map(c => c.id.trim())
  assert.deepStrictEqual(delivered, ['testuser', 'other', 'testuser'], 'Following went on during the chain')
  assert.strictEqual(ptt.live.phase, 'active')
  console.log('live long comment tests passed')
}

// A refusal ends the chain; the rest stays in the composer.
{
  const { ptt, inputs, messages } = setup()
  const first = '長'.repeat(24)
  post(ptt, first + '下一段')
  postSegment(ptt, first, ptt.rows, 1)
  now += 2000
  ptt.show(ptt.rows, status(1))
  ptt.show(ptt.rows, '本板禁止快速連續推文，請再等 5 秒                    請按任意鍵繼續')
  ptt.show(ptt.rows, status(1))
  assert.strictEqual(inputs.filter(x => x === 'X').length, 2)
  assert.strictEqual(ptt.state.lock, false)
  assert.deepStrictEqual(messages.filter(x => x.m === 'commentedText').map(x => x.d.commentedText), [first])
  console.log('live long comment refusal tests passed')
}

// No segment limit: the whole text goes out.
{
  const { ptt, inputs, messages } = setup()
  const segment = '段'.repeat(24)
  post(ptt, segment.repeat(7))
  for (let i = 1; i <= 7; i++) {
    postSegment(ptt, segment, ptt.rows, i)
    now += 2000
    ptt.show(ptt.rows, status(i))
  }
  assert.strictEqual(inputs.filter(x => x === 'X').length, 7)
  assert.strictEqual(ptt.state.lock, false)
  assert.strictEqual(messages.filter(x => x.m === 'commentedText').length, 7)
  console.log('live long comment tests without a segment limit passed')
}
