const assert = require('assert')
const fs = require('fs')
const vm = require('vm')
const { parse } = require('@vue/compiler-sfc')

const { descriptor } = parse(fs.readFileSync('src/app/connect/ConnectConnectSetting/ConnectLogin.vue', 'utf8'))
const source = descriptor.script.content.replace(/^import .*$/gm, '').replace('export default', 'module.exports =')

function mount (userAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Edg/158.0.4370.45') {
  let nextTimer = 0
  let logins = 0
  const timers = new Map()
  const inputs = []
  const document = {
    body: { appendChild: input => inputs.push(input), matches: () => false },
    hasFocus: () => true,
    createElement: () => ({
      style: {},
      setAttribute () {},
      addEventListener () {},
      focus () { document.activeElement = this },
      blur () { document.activeElement = document.body },
      remove () {
        if (document.activeElement === this) this.blur()
        inputs.splice(inputs.indexOf(this), 1)
      }
    })
  }
  const sandbox = {
    module: { exports: {} },
    document,
    navigator: { userAgent },
    setTimeout: (fn, delay) => { timers.set(++nextTimer, { fn, delay }); return nextTimer },
    clearTimeout: id => timers.delete(id),
    FrameState: { serverFull: -2 },
    Vuex: { mapGetters: () => ({}) },
    GM_getValue: () => '',
    GenerateCryptKey: () => ''
  }
  vm.runInNewContext(source, sandbox)
  const component = sandbox.module.exports
  const context = {
    ...component.data(),
    ...component.methods,
    id: 'test-user',
    pttState: 0,
    msg: { targetWindow: {}, pttReady: true },
    debugLogin () {},
    sendLoginMessage () { assert.strictEqual(this.pw, 'dummy'); logins++ }
  }
  const password = {
    matches: () => true,
    blur () {
      // The lazy password model updates as the field loses focus.
      context.pw = 'dummy'
      document.activeElement = document.body
      context.onPasswordBlur({ relatedTarget: null })
    }
  }
  const button = {
    isConnected: true,
    matches: () => false,
    focus () { document.activeElement = this }
  }
  context.$refs = { password, loginButton: button }
  document.activeElement = password
  context.onPasswordFocus()
  return {
    context,
    document,
    button,
    password,
    timers,
    inputs,
    logins: () => logins,
    unmount: () => component.beforeUnmount.call(context),
    run (delay) {
      for (const [id, task] of timers) {
        if (task.delay !== delay) continue
        timers.delete(id)
        task.fn()
      }
    }
  }
}

const keyboard = mount()
keyboard.context.login()
assert.strictEqual(keyboard.logins(), 1, 'Enter sends the updated password')
keyboard.run(0)
assert.strictEqual(keyboard.inputs.length, 1)
assert.strictEqual(keyboard.inputs[0].type, 'text')
assert.strictEqual(keyboard.document.activeElement, keyboard.inputs[0])
keyboard.run(80)
assert.strictEqual(keyboard.inputs.length, 0)
assert.strictEqual(keyboard.document.activeElement, keyboard.document.body)

const click = mount()
click.context.pw = 'dummy'
click.button.focus()
click.context.onPasswordBlur({ relatedTarget: click.button })
assert.strictEqual(click.timers.size, 0, 'Tabbing to Login leaves it ready for keyboard activation')
click.context.login()
click.run(0)
click.run(80)
assert.strictEqual(click.logins(), 1)
assert.strictEqual(click.document.activeElement, click.button, 'Restore the Login button focus')

const editing = mount()
const search = { matches: () => true }
editing.document.activeElement = search
editing.context.onPasswordBlur({ relatedTarget: search })
editing.run(0)
assert.strictEqual(editing.inputs.length, 0)
assert.strictEqual(editing.document.activeElement, search)

const refocus = mount()
refocus.password.blur()
refocus.run(0)
assert.strictEqual(refocus.inputs.length, 1)
refocus.document.activeElement = refocus.password
refocus.context.onPasswordFocus()
assert.strictEqual(refocus.inputs.length, 0)
assert.strictEqual(refocus.timers.size, 0)
refocus.password.blur()
refocus.run(0)
refocus.unmount()
assert.strictEqual(refocus.inputs.length, 0)
assert.strictEqual(refocus.timers.size, 0)

const background = mount()
background.document.hasFocus = () => false
background.password.blur()
background.run(0)
assert.strictEqual(background.inputs.length, 0, 'A background tab cannot move focus')

for (const agent of ['Mozilla/5.0 (Windows NT 10.0) Edg/158.0.0.0', 'Mozilla/5.0 (Macintosh) Chrome/158.0.0.0']) {
  const other = mount(agent)
  other.password.blur()
  assert.strictEqual(other.timers.size, 0)
}
console.log('PTT login focus tests passed')
