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
assert.ok(branch.includes("scheduleToastDismiss('info'"), 'question stays on screen')
console.log('goatSearchWhichState: ok')
