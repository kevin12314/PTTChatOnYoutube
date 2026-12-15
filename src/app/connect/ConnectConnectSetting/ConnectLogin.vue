
<template>
  <!-- A form of its own: browsers group formless inputs page-wide, so the
       comment box would be offered as the username of this password. -->
  <form
    class="row mt-3 mb-2"
    @submit.prevent
  >
    <div class="col-5">
      <label for="PTTid">PTT IDD</label>
      <input
        id="PTTid"
        v-model.lazy="id"
        type="text"
        class="form-control"
        placeholder="PTT ID"
        autocomplete="username"
        @keyup.13="login"
      >
    </div>
    <div class="col-5">
      <label for="PTTpw">PTT密碼</label>
      <input
        id="PTTpw"
        ref="password"
        v-model.lazy="pw"
        type="password"
        class="form-control"
        placeholder="PTT密碼"
        autocomplete="current-password"
        @focus="onPasswordFocus"
        @blur="onPasswordBlur"
        @keyup.13="login"
      >
    </div>
    <div class="col-2 px-0">
      <label
        for="PTTlogin"
        class="col-2"
      >&nbsp;</label>
      <button
        id="PTTlogin"
        ref="loginButton"
        class="btn ptt-btnoutline w-100"
        type="button"
        @click.self="login()"
      >
        登入
      </button>
    </div>
  </form>
</template>

<script>
import { GenerateCryptKey } from 'src/library'
import { FrameState } from 'src/ptt/PttController/PttState'

export default {
  inject: ['msg'],
  data () {
    return {
      id: GM_getValue('PTTID', ''),
      pw: '',
      cryptkey: GenerateCryptKey(),
      pendingLoginTimer: null,
      pendingLoginRetryCount: 0,
      passwordFocusPending: false,
      passwordFocusTimer: null,
      temporaryTextInput: null
    }
  },
  computed: {
    ...Vuex.mapGetters(['getDeleteOtherConnect', 'pttState'])
  },
  beforeUnmount () {
    this.clearPendingLogin()
    clearTimeout(this.passwordFocusTimer)
    this.temporaryTextInput?.remove()
  },
  methods: {
    onPasswordFocus () {
      clearTimeout(this.passwordFocusTimer)
      this.passwordFocusTimer = null
      this.temporaryTextInput?.remove()
      this.temporaryTextInput = null
      const { userAgent } = navigator
      this.passwordFocusPending = /Macintosh/.test(userAgent) && /\bEdg\//.test(userAgent)
    },
    onPasswordBlur (event) {
      if (event.relatedTarget !== this.$refs.loginButton) this.schedulePasswordFocusRelease()
    },
    schedulePasswordFocusRelease () {
      if (!this.passwordFocusPending) return
      clearTimeout(this.passwordFocusTimer)
      this.passwordFocusTimer = setTimeout(() => {
        this.passwordFocusTimer = null
        this.passwordFocusPending = false
        const active = document.activeElement
        if (!document.hasFocus() || this.temporaryTextInput ||
          active?.matches('input, textarea, select') || active?.isContentEditable) return

        // macOS Edge may retain secure input after the password field loses
        // focus. Give Chromium a separate, empty text input before blurring.
        const input = document.createElement('input')
        input.type = 'text'
        input.tabIndex = -1
        input.autocomplete = 'off'
        input.setAttribute('aria-label', 'PTT 登入焦點')
        input.addEventListener('beforeinput', event => event.preventDefault())
        Object.assign(input.style, {
          position: 'fixed',
          left: '0',
          top: '0',
          width: '1px',
          height: '1px',
          opacity: '0',
          pointerEvents: 'none'
        })
        this.temporaryTextInput = input
        document.body.appendChild(input)
        input.focus({ preventScroll: true })
        this.passwordFocusTimer = setTimeout(() => {
          this.passwordFocusTimer = null
          this.temporaryTextInput = null
          const stillFocused = document.activeElement === input
          if (stillFocused) input.blur()
          input.remove()
          if (stillFocused && document.hasFocus() && active !== document.body && active?.isConnected) {
            active.focus({ preventScroll: true })
          }
        }, 80)
      }, 0)
    },
    debugLogin: function (stage, payload) {
      console.log('[PTTChatOnYT][Login]', stage, payload || {})
    },
    syncHolodexTargetWindow: function () {
      if (this.msg.ownerorigin !== 'https://holodex.net') return this.msg.targetWindow

      const pttFrame = document.getElementById('PTTframe')
      if (pttFrame && pttFrame.contentWindow) {
        this.msg.targetWindow = pttFrame.contentWindow
      }

      return this.msg.targetWindow
    },
    sendLoginMessage: function () {
      GM_setValue('PTTID', this.id)
      this.cryptkey = GenerateCryptKey()
      const i = CryptoJS.AES.encrypt(this.id, this.cryptkey).toString()
      const p = CryptoJS.AES.encrypt(this.pw, this.cryptkey).toString()
      if (showAllLog)console.log(`this.cryptkey ${this.cryptkey}`)
      const sent = this.msg.PostMessage('login', { id: i, pw: p, cryptkey: this.cryptkey, DeleteOtherConnect: this.getDeleteOtherConnect })
      this.debugLogin('sendLoginMessage', { sent, ownerorigin: this.msg.ownerorigin, targetorigin: this.msg.targetorigin, hasTargetWindow: !!this.msg.targetWindow, pttReady: this.msg.pttReady })
      return sent
    },
    clearPendingLogin: function () {
      if (!this.pendingLoginTimer) return
      clearInterval(this.pendingLoginTimer)
      this.pendingLoginTimer = null
      this.pendingLoginRetryCount = 0
    },
    waitPttReadyThenLogin: function () {
      if (this.pendingLoginTimer) return

      this.debugLogin('waitPttReadyThenLogin:start', { ownerorigin: this.msg.ownerorigin, targetorigin: this.msg.targetorigin, hasTargetWindow: !!this.msg.targetWindow, pttReady: this.msg.pttReady })
      this.$store.dispatch('Alert', { type: 1, msg: 'PTT畫面初始化中，稍候會自動登入。' })
      this.pendingLoginRetryCount = 0
      this.pendingLoginTimer = setInterval(() => {
        this.syncHolodexTargetWindow()

        if (this.msg.pttReady) {
          this.debugLogin('waitPttReadyThenLogin:ready', { retryCount: this.pendingLoginRetryCount })
          this.clearPendingLogin()
          this.sendLoginMessage()
          return
        }

        this.pendingLoginRetryCount++
        if (this.pendingLoginRetryCount >= 20) {
          this.clearPendingLogin()
          this.debugLogin('waitPttReadyThenLogin:timeout', { ownerorigin: this.msg.ownerorigin, targetorigin: this.msg.targetorigin, hasTargetWindow: !!this.msg.targetWindow, pttReady: this.msg.pttReady })
          this.$store.dispatch('Alert', { type: 0, msg: 'PTT畫面尚未完成初始化，請切換到「PTT畫面」頁籤確認 term.ptt.cc 已載入，並確認腳本允許在 iframe 中執行。' })
        }
      }, 250)
    },
    login: function () {
      if (this.passwordFocusPending) {
        if (document.activeElement === this.$refs.password) this.$refs.password.blur()
        this.schedulePasswordFocusRelease()
      }
      this.syncHolodexTargetWindow()
      this.debugLogin('click', { hasId: this.id !== '', hasPassword: this.pw !== '', ownerorigin: this.msg.ownerorigin, targetorigin: this.msg.targetorigin, hasTargetWindow: !!this.msg.targetWindow, pttReady: this.msg.pttReady, pttState: this.pttState })

      if (this.id === '' || this.pw === '') {
        this.debugLogin('blocked:emptyCredentials')
        this.$store.dispatch('Alert', { type: 0, msg: '帳號或密碼不得為空。' })
        return
      } else if (!this.msg.targetWindow) {
        this.debugLogin('blocked:noTargetWindow')
        this.$store.dispatch('Alert', { type: 0, msg: 'PTT畫面尚未就緒，請切換到「PTT畫面」頁籤稍候再試。' })
        return
      } else if (this.pttState > 0) {
        this.debugLogin('blocked:alreadyLoggedIn', { pttState: this.pttState })
        this.$store.dispatch('Alert', { type: 0, msg: '已經登入，請勿重複登入。' })
        return
      } else if (this.pttState === FrameState.serverFull) {
        this.$store.dispatch('Alert', { type: 0, msg: 'PTT 目前連線額滿或系統過載，請稍後再重啟。' })
        return
      } else if (!this.msg.pttReady) {
        this.waitPttReadyThenLogin()
        return
      }
      this.sendLoginMessage()
    }
  }
}
</script>

<style lang="scss">
</style>
