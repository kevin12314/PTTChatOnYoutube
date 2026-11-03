const fs = require('fs')
const vm = require('vm')
const assert = require('assert')

const load = path => fs.readFileSync(path, 'utf8')
  .replace(/^import .*$/gm, '')
  .replace(/export default function/g, 'function')
  .replace(/export (function|const)/g, '$1')
let now = Date.UTC(2026, 10, 2, 23, 0)
class FakeDate extends Date {
  constructor (...args) { if (args.length) super(...args); else super(now) }
  static now () { return now }
}
const timers = []
const sandbox = {
  Date: FakeDate,
  reportMode: false,
  showAllLog: false,
  window: {
    setTimeout (fn, delay) { timers.push({ fn, at: now + delay }); return timers.length },
    clearTimeout (id) { if (timers[id - 1]) timers[id - 1].fn = null }
  }
}
vm.runInNewContext([
  'src/ptt/PttController/PttState.js',
  'src/ptt/pttTime.js',
  'src/ptt/MessagePosterData/RecieveData.js',
  'src/ptt/Tasks/Handlers/GetComment.js',
  'src/ptt/PttController/PttLive.js'
].map(load).join('\n') + '\nthis.exports = { FrameState, PttLive, alignLiveRows, RecieveData }', sandbox)
const { FrameState, PttLive, alignLiveRows, RecieveData } = sandbox.exports

const keys = []
const posted = []
const ptt = {
  state: { lock: false, frame: FrameState.otherPageofPost, screen: [] },
  msg: { PostMessage: (m, d) => posted.push({ m, d }) },
  postData: { postTime: new FakeDate(Date.UTC(2026, 10, 2, 20, 0)), haveNormalInsideTitle: false },
  pendingSearch: null,
  taskManager: { taskList: [] },
  insertText: text => keys.push(text),
  match: pattern => ptt.state.screen.map(row => pattern.exec(row)).find(Boolean)
}
ptt.live = PttLive.call(ptt)
const live = ptt.live

const comment = (id, text, minute) => `推 ${id}: ${text}`.padEnd(60) + `11/03 07:${String(minute).padStart(2, '0')}`
const status = count => ` 實況中 00:05 [+${count}]  (X)留言 (B)鈴聲[關閉] (T/M/S)調時 (q)離開   11/03 07:10`
const banner = '                                  實 況 開 始'
function show (rows, count) {
  const content = rows.slice(0, 23)
  while (content.length < 23) content.push('')
  ptt.state.screen = [...content, status(count)]
  ptt.state.frame = FrameState.live
  return live.onUpdate()
}
const comments = () => posted.filter(p => p.m === 'newComment').flatMap(p => p.d.comments)
const lastState = () => posted.filter(p => p.m === 'liveState').map(p => p.d.active).pop()
const alerts = () => posted.filter(p => p.m === 'alert').map(p => p.d.msg)
const read = (endLine = 120) => Object.assign(new RecieveData(), { board: 'C_Chat', key: '/直播單', title: 't', endLine })
function enter (endLine) {
  ptt.state.frame = FrameState.otherPageofPost
  // Lines 99~120 on rows 0~21; the last one is the confirmed line.
  ptt.state.screen = [...Array.from({ length: 21 }, (_, i) => '第' + (99 + i) + '行'), comment('last', '確認行', 0), '',
    '  瀏覽 第 5/5 頁 (100%)  目前顯示: 第 99~120 行']
  live.tryEnter(read(endLine), true)
}
function reset () {
  keys.length = 0
  posted.length = 0
}

// Alignment: unique scrolls, identical rows resolved by the expected count.
assert.deepStrictEqual(alignLiveRows(['a', 'b', 'c', ''], ['a', 'b', 'c', 'd'], 1), ['d'])
assert.deepStrictEqual(alignLiveRows(['a', 'b', 'c', 'd'], ['b', 'c', 'd', 'e'], 1), ['e'])
const same = Array(23).fill('推 a: 88')
assert.deepStrictEqual(alignLiveRows(same, same, 1), ['推 a: 88'])
assert.strictEqual(alignLiveRows(same, same, 30), null, 'Several shifts fit and none is the expected one')
assert.strictEqual(alignLiveRows(['a', 'b', 'c', 'd'], ['x', 'y', 'z', 'w'], 4), null, 'No shared rows')
console.log('live row alignment tests passed')

// Entering only from the end of the article, then following the stream.
const page = ['文章內容', comment('old1', '舊推文', 1), comment('old2', '舊推文', 2)]
enter()
assert.deepStrictEqual(keys, ['v'])
assert.strictEqual(live.phase, 'entering')
reset()
assert.strictEqual(show([...page, banner, comment('c1', '補印', 3)], 0), true)
assert.strictEqual(live.phase, 'active')
assert.strictEqual(lastState(), true)
assert.deepStrictEqual(comments().map(c => c.id), ['c1'], 'Catch-up rows below the banner are new')
assert.strictEqual(posted.find(p => p.m === 'newComment').d.endLine, 120, 'Live comments keep the confirmed line')

// Acceptance 1: quiet ticks send no keys, take no lock and deliver nothing.
reset()
for (let i = 0; i < 15; i++) {
  now += 1000
  assert.strictEqual(show([...page, banner, comment('c1', '補印', 3)], 0), true)
}
assert.deepStrictEqual(keys, [])
assert.deepStrictEqual(comments(), [])
assert.strictEqual(ptt.state.lock, false)

// Growing, then a full screen scrolling by two rows.
let rows = [...page, banner, comment('c1', '補印', 3), comment('n1', '新', 4)]
show(rows, 1)
assert.deepStrictEqual(comments().map(c => c.id), ['n1'])
for (let i = 2; rows.length < 23; i++) rows.push(comment('n' + i, '新', 4))
show(rows, rows.length - 5)
reset()
rows = [...rows.slice(2), comment('s1', '捲動', 5), comment('s2', '捲動', 5)]
show(rows, 20)
assert.deepStrictEqual(comments().map(c => c.id), ['s1', 's2'])
assert.strictEqual(live.phase, 'active')
console.log('live follow tests passed')

// Acceptance 3: identical comments are aligned by the status count.
reset()
rows = [...rows.slice(1), comment('dup', '+1', 6)]
show(rows, 21)
rows = [...rows.slice(1), comment('dup', '+1', 6)]
show(rows, 22)
assert.deepStrictEqual(comments().map(c => c.id), ['dup', 'dup'])

// Rows drawn before the count are fine; a lasting difference resyncs.
reset()
rows = [...rows.slice(1), comment('x1', '先畫', 7)]
show(rows, 22)
assert.strictEqual(live.phase, 'active')
now += 1000
show(rows, 23)
assert.strictEqual(live.phase, 'active', 'The count caught up')
rows = [...rows.slice(2), '推 x2: 分行的推文', '    第二行']
show(rows, 24)
assert.strictEqual(live.phase, 'off', 'A row that is not a comment cannot be explained')
assert.deepStrictEqual(keys, ['q'])
assert.strictEqual(lastState(), false)
assert.ok(alerts().some(msg => msg.includes('改為重新讀取推文')))
console.log('live identical comment and resync tests passed')

// Backoff: no re-entry right after a resync.
reset()
enter()
assert.deepStrictEqual(keys, [], 'Backing off after a resync')
now += 61 * 1000

// Acceptance 2: catch-up output pushing the banner away resyncs at once.
enter()
assert.deepStrictEqual(keys, ['v'])
reset()
now += 2000
show(Array.from({ length: 23 }, (_, i) => comment('flood' + i, '大量補印', 8)), 0)
assert.strictEqual(live.phase, 'off')
assert.deepStrictEqual(keys, ['q'])
assert.deepStrictEqual(comments(), [], 'Nothing is delivered without a start point')

// Acceptance 5: an unavailable service backs off longer each time.
now += 121 * 1000
enter()
reset()
ptt.state.screen = ['實況服務暫時無法使用，請稍後再試。', '請按任意鍵繼續']
ptt.state.frame = FrameState.unknown
assert.strictEqual(live.onUpdate(), false, 'Let the auto command dismiss the message')
assert.strictEqual(live.phase, 'off')
now += 121 * 1000
enter()
assert.deepStrictEqual(keys, [], 'The third failure waits four minutes')
now += 120 * 1000
enter()
assert.deepStrictEqual(keys, ['v'])
const timer = timers[timers.length - 1]
now = timer.at
timer.fn()
assert.strictEqual(live.phase, 'off', 'A live screen that never appears fails the entry')
console.log('live backoff tests passed')

// The confirmed line is read from the article screen at entry.
assert.strictEqual(live.receivedFor.anchor, comment('last', '確認行', 0))
ptt.state.screen = ['x', comment('last', '確認行', 0), '推 new: 新 11/03 07:11']
assert.strictEqual(live.checkAnchor(120, 2), true, 'The row above the target holds the confirmed line')
ptt.state.screen = ['x', '※ 編輯: author', '推 new: 新 11/03 07:11']
assert.strictEqual(live.checkAnchor(120, 2), false, 'An edit moved the lines')
assert.strictEqual(live.checkAnchor(90, 2), null, 'Another start line has nothing to check')

// Re-reads drop the comments live mode delivered, by ordered prefix only and
// only when the confirmed line is still in place.
const c = (id, text = '推文', minute = 9) => ({ type: '推 ', id, content: text, date: new FakeDate(Date.UTC(2026, 10, 2, 23, minute)) })
function reconcile (delivered, reread, anchorOk = true, startLine = 120) {
  live.received = delivered
  live.receivedFor = { board: 'C_Chat', key: '/直播單', baseEndLine: 120, anchor: 'a' }
  const data = read()
  data.comments = reread
  live.reconcile(data, { startLine, anchorOk })
  return data.comments.map(x => x.id + x.content)
}
reset()
live.warned = false
assert.deepStrictEqual(reconcile([c('a'), c('b')], [c('a'), c('b'), c('c')]), ['c推文'])
assert.deepStrictEqual(reconcile([c('a'), c('a')], [c('a'), c('a'), c('a')]), ['a推文'], 'Missed identical comments are filled in')
assert.deepStrictEqual(alerts(), [])
assert.deepStrictEqual(reconcile([c('a'), c('b')], [c('a'), c('x'), c('b')]), ['x推文', 'b推文'], 'Keep everything past a mismatch')
assert.strictEqual(alerts().length, 1)
reconcile([c('a'), c('b')], [c('x')])
assert.strictEqual(alerts().length, 1, 'Warn once')
assert.deepStrictEqual(reconcile([c('a')], [c('a')], true, 90), ['a推文'], 'A re-read from another line is not compared')
assert.strictEqual(live.received.length, 0)

// Without a verified start, the same content is no proof of the same comment.
reset()
live.warned = false
assert.deepStrictEqual(reconcile([c('a'), c('b')], [c('a'), c('b'), c('c')], null), ['a推文', 'b推文', 'c推文'])
assert.strictEqual(alerts().length, 1)

// A moved confirmed line: keep all, then read the whole article again.
reset()
assert.deepStrictEqual(reconcile([c('a')], [c('a'), c('b')], false), ['a推文', 'b推文'])
assert.ok(alerts()[0].includes('重新載入全部推文'))
now += 11 * 60 * 1000 // past the backoff left by the failure tests
enter()
assert.deepStrictEqual(keys, [], 'No live mode before the full reload')
assert.strictEqual(live.takeReload('C_Chat', '/直播單'), true)
assert.strictEqual(live.takeReload('C_Chat', '/直播單'), false, 'Reload once')
enter()
assert.deepStrictEqual(keys, ['v'])
// A shortened article was already read from the top: no second reload.
reset()
live.reload = null
live.received = [c('a')]
live.receivedFor = { board: 'C_Chat', key: '/直播單', baseEndLine: 120, anchor: 'a' }
const fromTop = read()
fromTop.comments = [c('a'), c('b')]
live.reconcile(fromTop, { startLine: 120, anchorOk: false, fromTop: true })
assert.strictEqual(fromTop.comments.length, 2, 'Keep the whole re-read')
assert.strictEqual(live.reload, null)
assert.deepStrictEqual(alerts(), [], 'The line check already warned')
console.log('live reconcile tests passed')
