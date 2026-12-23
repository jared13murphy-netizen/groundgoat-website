// Goat Search asks which state when several have the county (owner 12/22):
// the panel keeps the words typed and stays open. Run:
// node --experimental-strip-types src/lib/goatSearchWhichState.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const panel = readFileSync(new URL('../components/portal/MapChatPanel.tsx', import.meta.url), 'utf8')
const i = panel.indexOf('} else if (body.keep_input === true) {')
assert.ok(i > 0, 'keep_input branch present')
const branch = panel.slice(i, panel.indexOf('} else {', i))
assert.ok(!branch.includes("setInput('')"), 'keeps the words typed')
assert.ok(!branch.includes('setOpen(false)'), 'stays open')
assert.ok(!branch.includes('onApplyFilters('), 'never changes the map')
assert.ok(branch.includes("scheduleToastDismiss('info', askText, true)"), 'question stays until closed or the next search')

// "There is no X County in State" (no filters back) stays until closed or the
// next search, never auto-dismissed (owner 12/22: it vanished after ~6 s).
const sched = panel.slice(panel.indexOf('const scheduleToastDismiss ='), panel.indexOf('// The map\'s wide-bbox fetch'))
assert.ok(/if \(sticky\) return/.test(sched), 'sticky toasts get no timer')
const els = panel.slice(panel.indexOf("const okText = body.reply || 'Filters applied.'"))
const noFilters = els.slice(els.indexOf('} else {'), els.indexOf('} else {') + 450)
assert.ok(noFilters.includes("kind: 'info'") && noFilters.includes('scheduleToastDismiss(\'info\', okText, true)'), 'no-filter answer is a sticky notice')
// a new search clears any notice first
const send = panel.slice(panel.indexOf('const searchId = beginGoatSearch('))
assert.ok(send.indexOf('setToast(null)') > 0 && send.indexOf('setToast(null)') < 800, 'new search clears the notice')
console.log('goatSearchWhichState: ok')
