import { FrameState } from './PttState'

const loginPrompt = /請輸入代號，或以 guest 參觀，或以 new 註冊/
const mainMenu = /上方為使用者心情點播留言區|【 精華公佈欄 】/
const titleSearchResults = /^\s*系列文章\s+\(/
const serverFull = /^\s*(由於人數過多|系統過載)\s*[,，]\s*請(?:您)?稍(?:候|後)再來/

/**
 * @typedef Filter
 * @property {Object} reg
 * @property {FrameState} state
 * @typedef PttFrame
 * @property {Filter[]} filters
 * @property {Function} update
 * @typedef {import("./Ptt").Ptt} Ptt
 * @this {Ptt}
 * @return {PttFrame}
 */
export function PttFrame () {
  return {
    postedFrame: undefined,
    titleSearchPrompt: /^\s*搜尋標題\s*[:：]/,
    titleSearchResults,
    filters: [
      // Live mode keeps the article's last page above its own status bar.
      { reg: / 實況中 \d{2,}:\d{2} \[\+\d+\]/, state: FrameState.live },
      { reg: loginPrompt, state: FrameState.login },
      { reg: mainMenu, state: FrameState.main },
      { reg: /^\s*(?:看板設定與管理\s*\[|(?:【\s*)?《[\w-]+》看板設定)/, state: FrameState.boardInfo },
      { reg: /^\[←\]離開 \[→\]閱讀/, state: FrameState.board },
      { reg: /^\[→\]閱讀\s+\[z\]精華區\s+\[Tab\](?:文摘|已封存)/, state: FrameState.board },
      { reg: titleSearchResults, state: FrameState.board },
      { reg: /目前顯示: 第 01/, state: FrameState.firstPageofPost },
      { reg: /目前顯示: 第/, state: FrameState.otherPageofPost }
    ],
    update: (disconnected = false) => {
      if (!this.state.login && this.state.frame !== FrameState.serverFull && this.match(serverFull)) {
        this.disconnect(FrameState.serverFull)
        return false
      }
      if (disconnected && this.state.connection === false) return false
      if (this.state.connection === false) {
        // The disconnected terminal can retain the old main menu until login.
        if (!this.match(loginPrompt)) return false
        this.state.connection = true
      } else if (this.match(/^程式異常\s*[,，]\s*立刻斷線[.。]/) &&
        this.match(/^請洽\s*PttBug\s*板詳述問題發生經過[.。]/) && this.match(mainMenu)) {
        this.disconnect()
        return false
      }
      if (disconnected) {
        this.disconnect(FrameState.login, 'PTT 連線已中斷。')
        return false
      }
      if (this.titleSearch === 'prompt' && this.match(this.frame.titleSearchPrompt)) {
        this.state.frame = FrameState.board
        return true
      }
      for (let i = 0; i < this.frame.filters.length; i++) {
        const filter = this.frame.filters[i]
        const result = this.match(filter.reg)
        // console.log('this.match(', filter.reg, ')', result)
        if (result) {
          if (reportMode) console.log('==ptt.state.frame:' + this.state.frame + '->' + filter.state, result)
          this.state.frame = filter.state
          if (this.state.frame > 1) this.state.reconnectTime = 10
          // Live mode redraws its clock every second; the app logs each state.
          if (this.frame.postedFrame !== this.state.frame) {
            this.frame.postedFrame = this.state.frame
            this.msg.PostMessage('pttState', this.state.frame)
          }
          return true
        }
      }
      // Comment dialogs replace the article footer. They are valid continuations
      // only while posting from a recognized article, not arbitrary unknown menus.
      const inArticle = this.state.frame === FrameState.firstPageofPost || this.state.frame === FrameState.otherPageofPost
      if (inArticle && this.state.lock && this.postData && this.postData.commentText &&
        this.match(/您覺得這篇文章|(.+?): (.+?) +確定\[y\/N]:|時間太近, 使用|作者本人, 使用|◆ 抱歉[,，] *禁止推薦|◆ 本文已過長, 禁止快速連續推文|◆ 對不起，您的文章或推文間隔太近囉！/)) {
        return true
      }
      // Commenting from live mode draws the same prompts over its status bar.
      if (this.state.frame === FrameState.live && this.live && this.live.phase === 'posting' &&
        this.match(/您覺得這篇文章|確定\[y\/N]:|時間太近, 使用|作者本人|要使用小天使匿名推文嗎|按任意鍵繼續/)) {
        return true
      }
      // A partial redraw or an unrelated menu must not inherit the old state.
      this.state.frame = FrameState.unknown
      return false
    }
  }
}
