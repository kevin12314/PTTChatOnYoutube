
<template>
  <div class="row my-3">
    <label class="col-3 col-form-label">重啟PTT</label>
    <div class="col-2 px-0 ms-2">
      <button
        id="reinstance-ptt-btn"
        class="btn ptt-btnoutline w-100 px-2"
        type="button"
        :disabled="restarting"
        @click="reLaunchPtt"
      >
        點我
      </button>
    </div>
    <span
      class="col col-form-label ms-2"
      role="status"
    >{{ connectionMessage }}</span>
  </div>
</template>

<script>
import { createPttFrameUrl } from 'src/ptt/frameUrl'
import { FrameState } from 'src/ptt/PttController/PttState'

export default {
  inject: ['msg'],
  data () {
    return { restartTimer: null, restartRequested: false, timedOut: false }
  },
  computed: {
    ...Vuex.mapGetters(['pttState']),
    restarting () {
      return this.pttState === FrameState.restarting && !this.timedOut
    },
    connectionMessage () {
      if (this.pttState === FrameState.serverFull) return 'PTT 目前連線額滿或系統過載，請稍後再重啟。'
      if (this.restarting) return '正在重啟 PTT，等待站方回應。'
      if (this.pttState === FrameState.restarting) return '尚未收到 PTT 回應，可以再試一次。'
      if (this.restartRequested && this.pttState === FrameState.login) return 'PTT 已重啟，請重新登入。'
      return '重新載入 PTT 終端。'
    }
  },
  beforeUnmount () {
    clearTimeout(this.restartTimer)
  },
  methods: {
    reLaunchPtt: function () {
      if (this.restarting) return
      if (this.msg.ownerorigin === 'https://holodex.net') {
        const pttFrame = document.getElementById('PTTframe')
        const pttFrameParent = document.getElementById('ptt-frame-parent')
        if (!pttFrame || !pttFrameParent) {
          this.$store.dispatch('Alert', { type: 0, msg: 'PTT 畫面尚未就緒，請稍候再試。' })
          return
        }

        this.startRestart()
        const newPttFrame = pttFrame.cloneNode(true)
        newPttFrame.src = createPttFrameUrl(this.msg.ownerorigin)
        pttFrame.remove()
        pttFrameParent.appendChild(newPttFrame)
        this.msg.targetWindow = newPttFrame.contentWindow
      } else {
        this.startRestart()
        this.reInstancePTT()
      }
    },
    startRestart () {
      clearTimeout(this.restartTimer)
      this.restartRequested = true
      this.timedOut = false
      this.msg.pttReady = false
      this.$store.dispatch('pttState', FrameState.restarting)
      this.restartTimer = setTimeout(() => { this.timedOut = true }, 10000)
    },
    ...Vuex.mapActions([
      'reInstancePTT' // 将 `this.reInstancePTT()` 映射为 `this.$store.dispatch('reInstancePTT')`
    ])
  }
}
</script>

<style lang="scss">
</style>
