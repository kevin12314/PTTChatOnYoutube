import PttApp from './PttApp.vue'
import PttAppButton from './PttAppButton.vue'
import { createApp, h, markRaw } from 'vue'
import { DynamicScroller, DynamicScrollerItem } from 'vue-virtual-scroller'
import { store } from './store/store'
import { shouldSyncPluginHeightFromContainer, getInitialPluginHeight } from './pluginHeightSync'
let appinscount = 0

function createScopedId (baseId, instanceId) {
  return instanceId ? `${baseId}-${instanceId}` : baseId
}

function normalizeInitAppOptions (legacyOptions) {
  if (!legacyOptions || typeof legacyOptions !== 'object' || Array.isArray(legacyOptions)) {
    return {
      instanceId: '',
      shellMode: 'classic'
    }
  }

  return {
    instanceId: legacyOptions.instanceId || '',
    shellMode: legacyOptions.shellMode || 'classic'
  }
}
/**
 *
 * @param {*} chatContainer
 * @param {*} isWhitetheme
 * @param {*} isStreaming
 * @param {*} messagePoster
 */
export default function InitApp (
  chatContainer,
  isWhitetheme,
  isStreaming,
  messagePoster,
  siteName,
  options
) {
  // generate crypt key everytime;
  return InitChatApp(chatContainer)
  function InitChatApp (cn) {
    const normalizedOptions = normalizeInitAppOptions(options)
    const rootIds = {
      mountId: createScopedId('PTTChatMount', normalizedOptions.instanceId),
      rootId: createScopedId('PTTChat', normalizedOptions.instanceId),
      panelId: createScopedId('PTTMain', normalizedOptions.instanceId),
      appRootId: createScopedId('PTTChat-app', normalizedOptions.instanceId),
      navbarId: createScopedId('PTTChat-navbar', normalizedOptions.instanceId),
      contentsId: createScopedId('PTTChat-contents', normalizedOptions.instanceId),
      chatNavId: createScopedId('nav-item-Chat', normalizedOptions.instanceId),
      connectNavId: createScopedId('nav-item-Connect', normalizedOptions.instanceId),
      otherNavId: createScopedId('nav-item-other', normalizedOptions.instanceId),
      pttNavId: createScopedId('nav-item-PTT', normalizedOptions.instanceId),
      logNavId: createScopedId('nav-item-log', normalizedOptions.instanceId),
      timeSetNavId: createScopedId('nav-item-TimeSet', normalizedOptions.instanceId),
      timeCollapseId: createScopedId('PTTChat-Time', normalizedOptions.instanceId),
      chatPaneId: createScopedId('PTTChat-contents-Chat', normalizedOptions.instanceId),
      connectPaneId: createScopedId('PTTChat-contents-Connect', normalizedOptions.instanceId),
      otherPaneId: createScopedId('PTTChat-contents-other', normalizedOptions.instanceId),
      pttPaneId: createScopedId('PTTChat-contents-PTT', normalizedOptions.instanceId),
      pttPaneMainId: createScopedId('PTTChat-contents-PTT-main', normalizedOptions.instanceId),
      logPaneId: createScopedId('PTTChat-contents-log', normalizedOptions.instanceId)
    }

    function getChatContainerHeight () {
      const containerElement = cn && cn[0]
      if (!containerElement) return 0

      const rectHeight = Math.round(containerElement.getBoundingClientRect().height || 0)
      const clientHeight = Math.round(containerElement.clientHeight || 0)
      const offsetHeight = Math.round(containerElement.offsetHeight || 0)
      return Math.max(rectHeight, clientHeight, offsetHeight, 0)
    }

    // Prefer YouTube's main player; other sites have a single video.
    function findVideoPlayer () {
      return document.querySelector('#movie_player video.html5-main-video') || document.getElementsByTagName('video')[0] || null
    }

    function getYoutubePlayerResponse () {
      // movie_player.getPlayerResponse() is updated on every video load including SPA navigation.
      // ytInitialPlayerResponse is only set on full page load (server-side), not on SPA navigation.
      try {
        const moviePlayer = document.getElementById('movie_player')
        if (moviePlayer && typeof moviePlayer.getPlayerResponse === 'function') {
          const response = moviePlayer.getPlayerResponse()
          if (response && response.microformat) return response
        }
      } catch (e) { /* ignore */ }
      const globalWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window
      return globalWindow.ytInitialPlayerResponse || window.ytInitialPlayerResponse
    }

    function parseDateSafe (value) {
      if (!value) return null
      const parsedDate = new Date(value)
      return Number.isNaN(parsedDate.valueOf()) ? null : parsedDate
    }

    function getYoutubeTimeline () {
      const playerResponse = getYoutubePlayerResponse()
      if (!playerResponse) return {}

      const microformat = playerResponse.microformat && playerResponse.microformat.playerMicroformatRenderer
      const liveBroadcastDetails = microformat && microformat.liveBroadcastDetails

      const startDate = parseDateSafe(
        (liveBroadcastDetails && liveBroadcastDetails.startTimestamp) ||
        (microformat && microformat.publishDate) ||
        (microformat && microformat.uploadDate)
      )
      const endDate = parseDateSafe(liveBroadcastDetails && liveBroadcastDetails.endTimestamp)

      return { startDate, endDate, playerResponse }
    }

    /* -----------------------------------preInitApp----------------------------------- */
    // init property
    const ele = document.createElement('div')
    // Keep mount container ID distinct so selector-based layout logic always targets
    // the rendered app root (#PTTChat) instead of an empty wrapper.
    ele.id = rootIds.mountId
    ele.className = normalizedOptions.shellMode === 'embedded' ? 'w-100 h-100 d-flex' : 'w-100 d-flex'
    ele.style.width = '100%'
    ele.style.display = 'flex'
    ele.style.minWidth = '0'
    if (normalizedOptions.shellMode === 'embedded') {
      ele.style.height = '100%'
      ele.style.flex = '1 1 auto'
      ele.style.flexDirection = 'column'
      ele.style.alignSelf = 'stretch'
    }
    if (cn) cn[0].appendChild(ele)
    const bootsrtapicon = document.createElement('link')
    bootsrtapicon.setAttribute('rel', 'stylesheet')
    bootsrtapicon.setAttribute('href', 'https://cdn.jsdelivr.net/npm/bootstrap-icons@1.8.2/font/bootstrap-icons.css')
    if (cn) cn[0].appendChild(bootsrtapicon)
    const instanceIndex = appinscount
    let isUnmounted = false

    const themewhite = 'pttbgc-19 pttc-5'
    const themedark = 'pttbgc-2 pttc-2'

    store.dispatch('setSiteName', siteName)
    store.dispatch('setCustomPluginSetting', GM_getValue('menuCommand-customPluginSetting-' + siteName, false))
    let shouldInitializeYoutubeHeight = false
    let youtubePluginHeightKey = ''
    if (siteName === 'Youtube') {
      const initialPluginHeight = getInitialPluginHeight({
        customPluginSetting: store.getters.customPluginSetting,
        sitePluginHeight: GM_getValue('PluginHeight-' + siteName, -1),
        globalPluginHeight: GM_getValue('PluginHeight', -1)
      })
      youtubePluginHeightKey = 'PluginHeight' + (store.getters.customPluginSetting ? '-' + siteName : '')
      shouldInitializeYoutubeHeight = initialPluginHeight <= 0
      if (initialPluginHeight > 0) store.dispatch('setPluginHeight', initialPluginHeight)
    } else if (store.getters.customPluginSetting) {
      store.dispatch('setPluginHeight', GM_getValue('PluginHeight-' + siteName, -1))
    }
    if (siteName === 'Holodex' && store.getters.getPluginHeight <= 1) {
      store.dispatch('setPluginHeight', 400)
      if (showAllLog) console.log('PluginHeight restored for Holodex:', 400)
    }

    if (showAllLog)console.log('Instance PTTChatOnYT App, index', appinscount)
    const pttRootOptions = {
      store,
      components: {
        PTTAppBtn: PttAppButton,
        PTTApp: PttApp
      },
      provide: function () {
        return {
          msg: markRaw(this.rootmsg),
          isStream: isStreaming,
          nowPluginWidth: GM_getValue('PluginWidth' + (store.getters.customPluginSetting ? '-' + siteName : ''), siteName === 'Holodex' ? 350 : 400),
          pttInstanceId: normalizedOptions.instanceId
        }
      },
      data () {
        return {
          index: instanceIndex,
          rootmsg: markRaw(messagePoster),
          player: null,
          playertime: null,
          exist: null,
          customPluginSettingListenerId: 0,
          youtubeHeightInitializationTimer: null
        }
      },
      computed: {
        classes: function () {
          const classes = normalizedOptions.shellMode === 'embedded'
            ? ['ptt-root', 'w-100', 'h-100']
            : ['ptt-root', 'position-absolute', 'w-100']
          if (reportMode) console.log('Appindex set theme', this.getTheme)
          switch (+this.getTheme) {
            case 0:
              if (isWhitetheme) {
                classes.push(themewhite)
              } else {
                classes.push(themedark)
              }
              break
            case 1:
              classes.push(themewhite)
              break
            case 2:
              classes.push(themedark)
              break
            case 3:
              classes.push('pttbgc-' + this.getThemeColorBG)
              classes.push('pttc-' + (10 - this.getThemeColorBorder))
              break
            default:
              break
          }
          return classes.join(' ')
        },
        ...Vuex.mapGetters([
          'getTheme',
          'getThemeColorBG',
          'getThemeColorBorder'
        ])
      },
      mounted () {
        const startYoutubeHeightInitialization = () => {
          const startedAt = Date.now()
          let lastHeight = 0
          let stableSampleCount = 0
          const stopInitialization = () => {
            if (this.youtubeHeightInitializationTimer === null) return
            window.clearInterval(this.youtubeHeightInitializationTimer)
            this.youtubeHeightInitializationTimer = null
          }
          const sampleHeight = () => {
            // A manual value entered while waiting always wins.
            const savedHeight = +GM_getValue(youtubePluginHeightKey, -1)
            if (savedHeight > 0) {
              stopInitialization()
              return
            }
            if (Date.now() - startedAt >= 30000) {
              stopInitialization()
              return
            }
            const chatFrame = document.querySelector('ytd-live-chat-frame iframe, #chat-container iframe')
            const nextHeight = getChatContainerHeight()
            if (!chatFrame || !chatFrame.src || nextHeight <= 0) {
              lastHeight = 0
              stableSampleCount = 0
              return
            }
            if (nextHeight === lastHeight) stableSampleCount++; else {
              lastHeight = nextHeight
              stableSampleCount = 1
            }
            if (Date.now() - startedAt >= 2000 && stableSampleCount >= 8 && shouldSyncPluginHeightFromContainer({
              siteName,
              currentPluginHeight: savedHeight,
              nextContainerHeight: nextHeight
            })) {
              this.$store.dispatch('setPluginHeight', nextHeight)
              stopInitialization()
            }
          }
          this.youtubeHeightInitializationTimer = window.setInterval(sampleHeight, 250)
          sampleHeight()
        }
        this.$store.dispatch('updateLog', { type: 'videoType', data: isStreaming ? '實況' : '影片' })
        this.customPluginSettingListenerId = GM_addValueChangeListener('menuCommand-customPluginSetting-' + siteName,
          (name, oldValue, newValue, remote) => this.$store.dispatch('setCustomPluginSetting', newValue)
        )
        if (showAllLog)console.log('dispatch setCustomPluginSetting', GM_getValue('menuCommand-customPluginSetting-' + siteName, false))
        appinscount++
        if (shouldInitializeYoutubeHeight) startYoutubeHeightInitialization()
        this.playertime = window.setInterval(() => {
          // The video may be created or replaced after the app mounts.
          if (!this.player || !this.player.isConnected) {
            const player = findVideoPlayer()
            this.player = player && markRaw(player)
          }
          if (this.player) this.$store.dispatch('updateVideoPlayedTime', this.player.currentTime)
        }, 1000)
        this.exist = window.setInterval(() => {
          const self = document.querySelector('#' + rootIds.rootId + '[ins="' + this.index + '"]')
          if (!self) {
            if (showAllLog)console.log('Instance ' + this.index + ' destroyed.')
            appHandle.unmount()
          } else {
            // console.log("Instance " + this.index + " alive.");
          }
        }, 1000)
        this.$store.dispatch('isStream', isStreaming)
        if (!isStreaming) {
          const self = this
          let retryCount = 0
          const maxRetries = 5
          const retryDelay = 2000
          ;(function tryFetchVideoTimeline () {
            try {
              let foundStart = false

              const timeline = getYoutubeTimeline()
              if (timeline.startDate) {
                if (reportMode) console.log('startDate from ytInitialPlayerResponse', timeline.startDate)
                self.$store.dispatch('updateVideoStartDate', timeline.startDate)
                foundStart = true
              }
              if (timeline.endDate) {
                if (reportMode) console.log('endDate from ytInitialPlayerResponse', timeline.endDate)
                self.$store.dispatch('updateLog', { type: 'videoEndTime', data: timeline.endDate.toLocaleDateString() + ' ' + timeline.endDate.toLocaleTimeString() })
              }

              if (!foundStart) {
                const scriptTag = document.getElementById('scriptTag')
                if (!scriptTag || !scriptTag.innerHTML) {
                  if (reportMode) console.log('skip video publication parse: scriptTag not found')
                } else {
                  const videoinfo = JSON.parse(scriptTag.innerHTML)
                  const publication = videoinfo && videoinfo.publication && videoinfo.publication[0]
                  if (!publication || !publication.startDate) {
                    if (reportMode) console.log('skip video publication parse: invalid publication payload', videoinfo)
                  } else {
                    const startDate = parseDateSafe(publication.startDate)
                    const endDate = parseDateSafe(publication.endDate)
                    if (startDate) {
                      if (reportMode) console.log('startDate from scriptTag', startDate)
                      self.$store.dispatch('updateVideoStartDate', startDate)
                      foundStart = true
                    }
                    if (endDate) {
                      if (reportMode) console.log('endDate from scriptTag', endDate)
                      self.$store.dispatch('updateLog', { type: 'videoEndTime', data: endDate.toLocaleDateString() + ' ' + endDate.toLocaleTimeString() })
                    }
                  }
                }
              }

              if (!foundStart && retryCount < maxRetries) {
                retryCount++
                if (reportMode) console.log('video timeline not ready, retry', retryCount, '/', maxRetries)
                setTimeout(tryFetchVideoTimeline, retryDelay)
              }
            } catch (e) {
              console.log(e)
            }
          })()
        }
        this.rootmsg.pttState = data => { this.$store.dispatch('pttState', data) }
      },
      beforeUnmount () {
        GM_removeValueChangeListener(this.customPluginSettingListenerId)
        if (this.youtubeHeightInitializationTimer !== null) window.clearInterval(this.youtubeHeightInitializationTimer)
        clearInterval(this.playertime)
        clearInterval(this.exist)
      },
      render () {
        const rootStyle = {}
        if (normalizedOptions.shellMode !== 'embedded') {
          rootStyle.top = '0px'
        }
        if (siteName === 'Youtube' && normalizedOptions.shellMode !== 'embedded') {
          rootStyle.pointerEvents = 'none'
        }

        const rootClasses = ['w-100']
        if (normalizedOptions.shellMode === 'embedded') {
          rootClasses.push('h-100')
        } else {
          rootClasses.push('position-absolute')
        }

        return h('div', {
          id: rootIds.rootId,
          class: [...rootClasses, this.classes],
          ins: this.index,
          style: rootStyle
        }, [
          ...(normalizedOptions.shellMode === 'embedded' ? [] : [h(PttAppButton)]),
          h(PttApp, {
            instanceId: normalizedOptions.instanceId,
            shellMode: normalizedOptions.shellMode
          })
        ])
      }
    }

    const app = createApp(pttRootOptions)
    app.config.devtools = reportMode
    app.use(store)
    app.component('DynamicScroller', DynamicScroller)
    app.component('DynamicScrollerItem', DynamicScrollerItem)
    app.mount(ele)

    const appHandle = {
      app,
      mountElement: ele,
      containerElement: cn && cn[0] ? cn[0] : null,
      bootstrapIconElement: bootsrtapicon,
      index: instanceIndex,
      instanceId: normalizedOptions.instanceId,
      shellMode: normalizedOptions.shellMode,
      ids: rootIds,
      unmount () {
        if (isUnmounted) return
        isUnmounted = true

        try {
          app.unmount()
        } catch (error) {
          if (reportMode) console.log('InitApp unmount failed', error)
        }

        if (ele.parentNode) ele.parentNode.removeChild(ele)
        if (bootsrtapicon.parentNode) bootsrtapicon.parentNode.removeChild(bootsrtapicon)
      }
    }

    return appHandle
  }
}
