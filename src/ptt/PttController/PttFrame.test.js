const fs = require('fs')
const vm = require('vm')
const assert = require('assert')

const frameSource = fs.readFileSync('src/ptt/PttController/PttFrame.js', 'utf8')
  .replace(/^import .*$/gm, '').replace('export function', 'function')
const initSource = fs.readFileSync('src/ptt/pttindex.js', 'utf8')
  .replace(/^import .*$/gm, '').replace('export function', 'function')
const stateSource = fs.readFileSync('src/ptt/PttController/PttState.js', 'utf8')
  .replace(/export /g, '')
let update
let executed = 0
let skip = false
let screen = '[←]離開 [→]閱讀'
const ptt = {
  articleReadTimer: null,
  state: { frame: 2 },
  msg: { PostMessage () {} },
  match: pattern => screen.split('\n').map(row => pattern.exec(row)).find(Boolean),
  clearScreen () {},
  live: { onUpdate: () => false },
  autoCommand: { runAutoCommand: () => skip },
  command: { execute: () => { executed++ } }
}
const sandbox = {
  reportMode: false,
  showAllLog: false,
  unsafeWindow: {},
  window: { location: { href: 'test' } },
  eventBind () {},
  Ptt: function () { return ptt },
  bindTerminalUpdates: (page, callback) => { update = callback }
}
vm.runInNewContext(stateSource + '\n' + frameSource + '\n' + initSource, sandbox)
ptt.frame = sandbox.PttFrame.call(ptt)
sandbox.InitPTT(ptt.msg)
update()
assert.strictEqual(ptt.state.frame, 2)
assert.strictEqual(executed, 1)

// Unknown screens must neither retain the board state nor send article keys.
for (const text of ['', '畫面更新中', '養雞']) {
  screen = text
  update()
  assert.strictEqual(ptt.state.frame, -1)
  assert.strictEqual(executed, 1)
}
screen = '[←]離開 [→]閱讀'
update()
assert.strictEqual(ptt.state.frame, 2)
assert.strictEqual(executed, 2, 'Resume the pending command on a recognized screen')

// The board in the reported screenshot starts with Read, without Leave.
// Exercise recognition and dispatch of the actual pending navigation handler.
const mainHandlerSource = fs.readFileSync('src/ptt/Tasks/Handlers/CheckIsInMain.js', 'utf8')
  .replace(/^import .*$/gm, '').replace('export default function', 'function')
vm.runInNewContext(mainHandlerSource, sandbox)
const navigationInputs = []
ptt.insertText = text => navigationInputs.push(text)
const countExecution = ptt.command.execute
ptt.command.execute = () => {
  const result = sandbox.CheckIsInMain.call(ptt)
  if (!result.pass) result.callback.call(ptt)
}
screen = [
  '【板主:daniel0527/arrenwu/motw1999/jerry7..】                  看板《C_Chat》',
  '[→]閱讀 [z]精華區 [Tab]文摘 [s]選擇看板 [b]進板 [i]看板設定 [^X]課表 [/]搜尋',
  '  編號   日 期 作 者          文 章 標 題',
  '文章列表 (A)發表 (Y)回應 (^X)推文 (d)刪除 (→)閱讀 (b)進板 (←)離開 (h)說明'
].join('\n')
ptt.state.frame = 1
update()
assert.strictEqual(ptt.state.frame, 2, 'Recognize the reported board instead of retaining the main state')
assert.deepStrictEqual(navigationInputs, ['q'], 'The pending return-to-main command must resume')
ptt.command.execute = countExecution

// Similar text inside an article or a partial menu must remain unknown.
for (const text of ['推 user: [→]閱讀 [z]精華區 [Tab]文摘', '[→]閱讀', '[→]閱讀 [z]精華區']) {
  screen = text
  update()
  assert.strictEqual(ptt.state.frame, -1)
  assert.strictEqual(executed, 2)
}
screen = '[←]離開 [→]閱讀'

ptt.articleReadTimer = 1
update()
assert.strictEqual(executed, 2, 'Repaints must wait for the scheduled article read')
ptt.articleReadTimer = null

skip = true
update()
assert.strictEqual(executed, 2, 'Auto-command screens must still suppress normal commands')
console.log('frame recognition and command gating tests passed')

// Exercise actual frame recognition -> command dispatch -> posting handler.
// The terminal removes its normal article footer while asking for a comment.
const commentSource = fs.readFileSync('src/ptt/Tasks/Handlers/SetNewComment.js', 'utf8')
  .replace(/^import .*$/gm, '').replace('export default function', 'function')
vm.runInNewContext(commentSource, sandbox)
const inputs = []
ptt.insertText = text => inputs.push(text)
ptt.recieveData = {}
ptt.command.execute = () => sandbox.SetNewComment.call(ptt)
ptt.state.lock = true
skip = false
for (const articlePage of ['01', '02']) {
  inputs.length = 0
  ptt.postData = { commentText: '測試推文', TrySetNewComment: 0 }
  screen = '目前顯示: 第 ' + articlePage + ' 頁 瀏覽 第 2 頁 (100%)'
  update()
  screen = '您覺得這篇文章 1.值得推薦 2.給它噓聲 3.只加註解 [1]'
  update()
  assert.deepStrictEqual(inputs, ['%', '\n測試推文\n'])
  screen = 'testuser: 測試推文   確定[y/N]:'
  update()
  assert.deepStrictEqual(inputs, ['%', '\n測試推文\n', 'y\nr'])
  assert.strictEqual(ptt.recieveData.commentedText, '測試推文')
}

for (const prompt of ['作者本人, 使用註解', '時間太近, 使用註解', '◆ 抱歉，禁止推薦', '◆ 本文已過長, 禁止快速連續推文']) {
  ptt.state.frame = 4
  ptt.postData = { commentText: '測試推文', TrySetNewComment: 0 }
  inputs.length = 0
  screen = prompt
  update()
  assert.strictEqual(inputs.length, 1, 'Posting dialogs must reach the posting handler')
}
ptt.state.frame = 2
screen = '您覺得這篇文章'
inputs.length = 0
update()
assert.strictEqual(ptt.state.frame, -1)
assert.strictEqual(inputs.length, 0, 'A non-article screen cannot authorize posting')
console.log('comment dialog frame dispatch integration tests passed')

// Replay the server's error over the retained main menu with a search in flight.
const load = path => fs.readFileSync(path, 'utf8')
  .replace(/^import .*$/gm, '').replace(/^export (default )?/gm, '')
  .replace(/^default PostData$/m, '')
const notifications = []
const cancelledReads = []
const cancelledIntervals = []
let autoCommands = 0
Object.assign(sandbox, {
  showCommand: false,
  document: { addEventListener () {}, querySelector: () => null },
  clearInterval: id => cancelledIntervals.push(id),
  PttMatch: ptt.match,
  PttAutoCommand: () => ({ runAutoCommand: () => { autoCommands++ } }),
  PttRandomInsert () {},
  RecieveData: function () {},
  Login () {},
  GetCommentByAID () {},
  GetCommentByAnySearch () {}
})
sandbox.window.clearTimeout = id => cancelledReads.push(id)
vm.runInNewContext([
  'src/ptt/PttController/Ptt.js',
  'src/ptt/PttController/PttCheckState.js',
  'src/ptt/PttController/PttTaskManager.js',
  'src/ptt/PttController/PttCommand.js',
  'src/ptt/PttController/PttLive.js',
  'src/ptt/MessagePosterData/PostData.js',
  'src/ptt/Tasks/HandlerRunner.js',
  'src/ptt/Tasks/Handlers/CheckIsInBoard.js',
  'src/ptt/Tasks/Handlers/CheckIsCurrectPost.js',
  'src/ptt/eventBind.js'
].map(load).join('\n'), sandbox)
const msg = { PostMessage: (name, data) => notifications.push({ name, data }) }
const session = new sandbox.Ptt(msg)
sandbox.InitPTT(msg)
session.state.login = true
session.lock()
session.command.set(() => assert.fail('A pending search must not run on the disconnect screen'))
session.taskManager.add(() => assert.fail('A queued task must not survive disconnect'))
session.articleReadTimer = 42
session.PttAliveInterval = 43
session.live.phase = 'cancelling'
session.live.cancel = { timer: 44 }
session.postData.board = 'C_Chat'
session.titleSearch = 'results'
msg.getCommentByAnySearch({ board: 'C_Chat', key: '/待搜尋' })
const main = '上方為使用者心情點播留言區，不代表本站立場'
screen = main + '\n程式異常，立刻斷線.       (C)lass\n請洽 PttBug 板詳述問題發生經過。'
update()
update()
assert.strictEqual(session.state.connection, false)
assert.strictEqual(session.state.login, false)
assert.strictEqual(session.state.frame, 0)
assert.strictEqual(session.state.lock, false)
assert.strictEqual(session.command.cmd, null)
assert.strictEqual(session.pendingSearch, null)
assert.strictEqual(session.taskManager.taskList.length, 0)
assert.strictEqual(session.postData.board, '')
assert.strictEqual(session.live.phase, 'off')
assert.ok(cancelledReads.includes(42) && cancelledReads.includes(44))
assert.deepStrictEqual(cancelledIntervals, [43])
assert.strictEqual(notifications.filter(({ data }) => data.msg && data.msg.includes('立刻斷線')).length, 1)
assert.ok(notifications.some(({ data }) => data.msg && data.msg.includes('等待標題搜尋結果')))
assert.strictEqual(notifications.filter(({ name, data }) => name === 'pttState' && data === 0).length, 1)
msg.getCommentByAID({ board: 'C_Chat', key: '#1abc_-23' })
screen = main
update()
assert.strictEqual(autoCommands, 0)
assert.strictEqual(session.state.lock, false)
screen = '請輸入代號，或以 guest 參觀，或以 new 註冊'
update()
assert.strictEqual(session.state.connection, true)
assert.strictEqual(autoCommands, 1)
console.log('server disconnect and reconnect frame tests passed')

// The PTT read footer distinguishes an ordinary board from a search result.
const boardList = '[→]閱讀 [z]精華區 [Tab]文摘\n 文章列表 (A)發表 (→)閱讀'
const titlePrompt = '搜尋標題: '
const searchResults = '>    1  12/11 laptic       □ [討論] [Vtub] Hololive 日間直播單\n 系列文章 (→)閱讀 (←)離開'
const titleSearchInputs = []
session.insertText = (input, readsArticle = false) => titleSearchInputs.push([input, readsArticle])
let opened = 0
function startTitleSearch (key, initialScreen) {
  titleSearchInputs.length = 0
  session.lock()
  session.postData.board = 'C_Chat'
  session.postData.key = key
  session.command.set(sandbox.RunHandler, [sandbox.CheckIsCurrectPost], () => { opened++ })
  screen = initialScreen
  update()
}

const archivedBoardList = [
  '【板主:daniel0527/arrenwu/motw1999/jerry7668】 [希洽] GOTY GTA6   看板《C_Chat》',
  '[→]閱讀 [z]精華區 [Tab]已封存 [s]選擇看板 [b]進板 [i]看板設定 [^X]課表',
  '文章列表 (A)發表 (→)閱讀'
].join('\n')
startTitleSearch('/間直播單', archivedBoardList)
update()
assert.deepStrictEqual(titleSearchInputs, [['/', false]], 'The board repaint cannot type the keyword')
screen = titlePrompt
update()
update()
assert.deepStrictEqual(titleSearchInputs, [['/', false], ['間直播單\n', false]])
screen = boardList
update()
assert.strictEqual(titleSearchInputs.length, 2, 'An ordinary board cannot be opened while awaiting results')
screen = searchResults
update()
update()
assert.deepStrictEqual(titleSearchInputs, [['/', false], ['間直播單\n', false], ['r', true]])
screen = '瀏覽 第 1/2 頁 (50%) 目前顯示: 第 01~20 行'
update()
assert.strictEqual(opened, 1)
assert.strictEqual(session.titleSearch, null)

for (const failure of ['找不到符合條件的文章。', '搜尋服務異常，請稍候再試。']) {
  startTitleSearch('?無資料', searchResults)
  update()
  assert.deepStrictEqual(titleSearchInputs, [['q', false]], 'Leave a previous filter once')
  screen = boardList
  update()
  screen = titlePrompt
  update()
  screen = ' ◆ ' + failure + '    [按任意鍵繼續]'
  update()
  update()
  assert.deepStrictEqual(titleSearchInputs, [['q', false], ['?', false], ['無資料\n', false], ['\n', false]])
  assert.strictEqual(session.state.lock, false)
  assert.strictEqual(session.postData.key, '')
  assert.strictEqual(notifications.at(-1).data.msg, failure)
}
assert.strictEqual(opened, 1, 'A failed search must never open an unrelated article')
console.log('title search terminal dialogue tests passed')

for (const refusal of ['由於人數過多，請您稍後再來。', '系統過載，請稍後再來...']) {
  // The terminal can refuse a new connection before it shows a login prompt.
  session.lock()
  session.command.set(() => assert.fail('Do not send credentials on a capacity refusal'))
  const alertCount = notifications.length
  const inputCount = titleSearchInputs.length
  screen = refusal
  update()
  update()
  assert.strictEqual(session.state.frame, -2)
  assert.strictEqual(session.state.lock, false)
  assert.strictEqual(session.command.cmd, null)
  msg.login({})
  assert.strictEqual(session.state.lock, false, 'A refused connection cannot accept a login')
  assert.strictEqual(titleSearchInputs.length, inputCount)
  assert.deepStrictEqual(notifications.slice(alertCount).map(({ name }) => name), ['pttState', 'alert'])
  assert.match(notifications.at(-1).data.msg, /額滿或系統過載/)
  screen = '請輸入代號，或以 guest 參觀，或以 new 註冊'
  update()
  assert.strictEqual(session.state.frame, 0)
  assert.strictEqual(session.state.connection, true)
}
console.log('PTT capacity refusal tests passed')

// Another client can close the socket without changing the canvas.
session.state.login = true
session.live.phase = 'active'
screen = ' 實況中 00:34 [+0]'
session.state.frame = 7
session.frame.postedFrame = 7
const beforeDisconnect = notifications.length
update(true)
update()
assert.strictEqual(session.state.login, false)
assert.strictEqual(session.state.frame, 0)
assert.strictEqual(session.live.phase, 'off')
assert.deepStrictEqual(notifications.slice(beforeDisconnect).map(({ name }) => name), ['liveState', 'pttState', 'alert'])
assert.match(notifications.at(-1).data.msg, /連線已中斷/)

let reconnects = 0
sandbox.document.querySelector = () => ({ click () { reconnects++ } })
assert.strictEqual(sandbox.PttCheckState.call(session), true)
assert.strictEqual(reconnects, 1)
assert.strictEqual(session.state.screenUpdated, false)
screen = '請輸入代號，或以 guest 參觀，或以 new 註冊'
update()
assert.strictEqual(session.state.connection, true, 'The fresh login prompt recovers the existing iframe')
console.log('Terminal disconnect over a stale live canvas tests passed')

// Both issue #1 inputs go through the same board verification task.
const lolBoardInfo = ' 看板設定與管理  [唯讀檢視]\n名稱: LoL  板主: samhou6/cornsoup/rainnawind\n看板資訊(1:27)管理紀錄 (PgUp)上頁'
for (const [key, info, articleKeys] of [
  ['/Champ', lolBoardInfo, [['/', false], ['Champ\n', false], ['r', true]]],
  ['#1grD8U7e', lolBoardInfo, [['#1grD8U7e\nr', true]]],
  ['#1grD8U7e', '【《LoL》看板設定】', [['#1grD8U7e\nr', true]]]
]) {
  titleSearchInputs.length = 0
  session.postData.reset()
  session.postData.board = 'lol'
  session.postData.key = key
  session.lock()
  session.command.set(sandbox.RunHandler, [sandbox.CheckIsInBoard, sandbox.CheckIsCurrectPost])
  screen = boardList
  update()
  screen = info
  update()
  assert.strictEqual(session.state.frame, 6)
  assert.strictEqual(session.postData.isCurrectboard, true)
  screen = boardList
  update()
  if (key === '/Champ') {
    screen = titlePrompt
    update()
    screen = searchResults
    update()
  }
  assert.deepStrictEqual(titleSearchInputs, [['i', false], ['q', false], ...articleKeys])
  session.unlock()
}

// A visible board name is enough, even when the moderator text is shortened.
session.postData.reset()
session.postData.board = 'LoL'
screen = '【板主:】看板《LoL》\n' + boardList
update()
assert.strictEqual(sandbox.CheckIsInBoard.call(session).pass, true)

// Settings from a different board must never authorize an article read.
titleSearchInputs.length = 0
screen = lolBoardInfo.replace('名稱: LoL', '名稱: C_Chat')
update()
sandbox.CheckIsInBoard.call(session).callback.call(session)
screen = boardList
update()
sandbox.CheckIsInBoard.call(session).callback.call(session)
assert.deepStrictEqual(titleSearchInputs, [['q', false], ['sLoL\n', false]])
console.log('LoL title and AID navigation through board settings tests passed')

// "#1XJWja3B (Test)" submitted while C_Chat is idle. No cursor repaint
// is guaranteed until navigation actually leaves the board.
sandbox.window.setInterval = () => 1
sandbox.document.querySelector = () => null
Object.assign(sandbox, {
  CheckIsInsideTitleInPost () {}, CheckIsCurrectLineInPost () {}, GetComment () {}, GetRecentLine () {}
})
vm.runInNewContext([
  load('src/ptt/PttController/PttRandomInsert.js'),
  load('src/ptt/Tasks/LeaveLive.js'),
  load('src/ptt/Tasks/Handlers/CheckIsLogined.js'),
  load('src/ptt/Tasks/Handlers/CheckIsEndInPost.js'),
  load('src/ptt/Tasks/GotoMain.js').replace('function ()', 'function GotoMain ()'),
  load('src/ptt/Tasks/GetCommentByAnySearch.js').replace('function (data)', 'function GetCommentByAnySearch (data)')
].join('\n'), sandbox)
session.randomInsert = sandbox.PttRandomInsert
session.postData.reset()
session.state.login = true
const aidInputs = []
session.insertText = (text, read = false) => {
  session.state.isInsertedText = text
  aidInputs.push([text, read])
}
screen = archivedBoardList
update()
msg.getCommentByAnySearch({ board: 'Test', key: '#1XJWja3B', startLine: 0 })
assert.deepStrictEqual(aidInputs, [['q', false]])
screen = '【 精華公佈欄 】'
update()
screen = archivedBoardList.replace('《C_Chat》', '《Test》')
update()
assert.deepStrictEqual(aidInputs, [['q', false], ['sTest\n', false], ['#1XJWja3B\nr', true]])

// Leaving LoL live mode can skip the board repaint and land on the main
// menu. The old board name in its header is not the destination board.
session.removeAllTasks()
session.postData.reset()
session.postData.board = 'LoL'
session.postData.key = '/Champ'
session.state.frame = 7
session.live.phase = 'active'
sandbox.SetComment = function () {}
aidInputs.length = 0
msg.getCommentByAnySearch({ board: 'C_Chat', key: '/間直播單,Z20', recent: 200 })
assert.deepStrictEqual(aidInputs, [['q', false]])
screen = '【主功能表】                  批踢踢實業坊               看板《LoL》\n' + main + '\n > (F)avorite 【我的最愛】'
update()
assert.deepStrictEqual(aidInputs, [['q', false], ['sC_Chat\n', false]])
screen = archivedBoardList
update()
assert.deepStrictEqual(aidInputs.at(-1), ['NPP/間直播單\nZ20\nSqr', true])
console.log('LoL live to C_Chat filtered search through main menu tests passed')
