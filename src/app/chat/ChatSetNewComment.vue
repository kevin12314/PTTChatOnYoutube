
<template>
  <form
    class="container ptt-comment-composer"
    autocomplete="off"
    @submit.prevent
  >
    <div :class="className">
      <div class="col">
        <input
          id="setnewcomment"
          v-model="commenttext"
          class="form-control"
          type="text"
          style="font-size:14px"
          :placeholder="placeholder"
          autocomplete="off"
          :disabled="!getEnableSetNewComment"
          @keydown.enter="onCommentEnter"
        >
      </div>
      <div class="col-2 px-0">
        <button
          id="setnewcommentbtn"
          class="btn ptt-btnoutline w-100 px-2"
          type="button"
          @click="$_ChatSetNewComment_setComment()"
        >
          <div v-if="isBusy">
            推文中...
          </div>
          <div v-else>
            推文
          </div>
        </button>
      </div>
    </div>
  </form>
</template>

<script>
import gaPush from 'src/ga/setvalue'
export default {
  inject: ['msg', 'isStream'],
  data () {
    return {
      commenttext: '',
      // PTT is still posting, including the segments of a long text.
      isPosting: false
    }
  },
  computed: {
    placeholder: function () {
      if (this.getEnableSetNewComment) return '輸入文字以推文...'
      else return '請到連線設定開啟測試版推文功能'
    },
    isBusy: function () {
      return this.setNewComment !== '' || this.isPosting
    },
    className: function () {
      const classes = ['row', 'my-2', 'align-items-center']
      if (!this.isStream) { classes.push('d-none') }
      return classes.join(' ')
    },
    ...Vuex.mapGetters([
      'post',
      'pttState',
      'getEnableSetNewComment',
      'setNewComment'
    ])
  },
  mounted () {
    this.msg.commentedText = data => this.$_ChatSetNewComment_removeCommentedText(data.commentedText)
    this.msg.commentPosting = data => { this.isPosting = data.active }
  },
  methods: {
    onCommentEnter (event) {
      // Enter confirms an IME candidate before it can submit a comment.
      if (event.isComposing || event.keyCode === 229 || event.repeat) return
      event.preventDefault()
      event.stopPropagation()
      this.$_ChatSetNewComment_setComment()
    },
    $_ChatSetNewComment_setComment: function () {
      const result = /.+/.exec(this.commenttext)
      if (this.isBusy) this.$store.dispatch('Alert', { type: 1, msg: '推文中，請稍候。' })
      else if (!result) this.$store.dispatch('Alert', { type: 0, msg: '請輸入文字。' })
      else if (this.pttState < 1) this.$store.dispatch('Alert', { type: 0, msg: 'PTT尚未登入，請先登入。' })
      else if (!this.post.gettedpost) this.$store.dispatch('Alert', { type: 0, msg: '尚未獲取文章，請先獲取文章。' })
      else {
        gaPush({ event: 'setComment' })
        this.$store.dispatch('setNewcomment', this.commenttext)
        // this.msg.PostMessage('setNewcomment', this.commenttext)
      }
    },
    $_ChatSetNewComment_removeCommentedText (text) {
      if (this.commenttext.indexOf(text) === 0) this.commenttext = this.commenttext.substring(text.length, this.commenttext.length)
    }
  }
}
</script>

<style lang="scss">
</style>
