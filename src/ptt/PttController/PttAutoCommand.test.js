const fs = require('fs')
const vm = require('vm')
const assert = require('assert')

const source = fs.readFileSync('src/ptt/PttController/PttAutoCommand.js', 'utf8')
  .replace(/export /g, '')
const sandbox = { showCommand: false }
vm.runInNewContext(source, sandbox)

let screen = ''
const inputs = []
const ptt = {
  state: {},
  msg: { PostMessage () {} },
  match: pattern => screen.split('\n').map(row => pattern.exec(row)).find(Boolean),
  insertText: text => inputs.push(text),
  live: { quit: () => inputs.push('q'), isActive: () => false }
}
ptt.autoCommand = sandbox.PttAutoCommand.call(ptt)

// Reported screen: logging in with unread mail ends up in the mail menu.
screen = [
  '【私人信件區】                    你有新信件',
  '                > (R)ead          我的信箱',
  '                  (S)end          站內寄信',
  '電子郵件 [ 天秤時 ] 10/19 週一 13:43 | testuser   (←)回到上層'
].join('\n')
assert.strictEqual(ptt.autoCommand.runAutoCommand(), true)
assert.deepStrictEqual(inputs, ['e'], 'Leave the private mail menu back to the main menu')

inputs.length = 0
screen = '【電子郵件】'
assert.strictEqual(ptt.autoCommand.runAutoCommand(), true)
assert.deepStrictEqual(inputs, ['e'], 'Keep supporting the old mail menu title')

inputs.length = 0
screen = '【 精華公佈欄 】'
assert.strictEqual(ptt.autoCommand.runAutoCommand(), false)
assert.deepStrictEqual(inputs, [], 'The main menu needs no auto command')
console.log('auto command mail menu tests passed')

// After 10 re-reads of one article PTT asks before opening it again.
inputs.length = 0
screen = [
  '【板主:daniel0527/arrenwu/motw1999/jerry7..】                  看板《C_Chat》',
  '[→]閱讀 [z]精華區 [Tab]文摘 [s]選擇看板 [b]進板 [i]看板設定 [^X]課表 [/]搜尋',
  '要直接進入實況模式看新推文嗎？ [Y/n]: '
].join('\n')
assert.strictEqual(ptt.autoCommand.runAutoCommand(), true)
assert.deepStrictEqual(inputs, ['n\n'], 'Decline live mode instead of letting later keys answer it')

inputs.length = 0
screen = ' 實況中 01:23 [+4] '
assert.strictEqual(ptt.autoCommand.runAutoCommand(), true)
assert.deepStrictEqual(inputs, ['', 'q'], 'Leave live mode, which ignores other keys')

// Reported screen: "Sqr" reached an article, where S now selects a board.
inputs.length = 0
screen = [
  '【 選擇看板 】',
  '請輸入看板名稱(按空白鍵自動搜尋): q',
  ' 時間  Tue Nov  3 06:58:09 2026',
  '  瀏覽 第 1/10 頁 (  3%)  目前顯示: 第 01~22 行  (y)回應(X)推文(←)離開'
].join('\n')
assert.strictEqual(ptt.autoCommand.runAutoCommand(), true)
assert.deepStrictEqual(inputs, ['', '\b'.repeat(20) + '\n'], 'Cancel the stray board prompt over an article')

// Our own "s<board>\n" may be caught mid-way over a board list or main menu.
inputs.length = 0
screen = [
  '【 選擇看板 】',
  '請輸入看板名稱(按空白鍵自動搜尋): C_Chat'
].join('\n')
assert.strictEqual(ptt.autoCommand.runAutoCommand(), false)
assert.deepStrictEqual(inputs, [''], 'Leave an intended board selection alone')
console.log('auto command live mode and board prompt tests passed')
