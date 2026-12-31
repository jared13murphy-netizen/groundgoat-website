// The report card floats over the page and the map and under everything somebody
// opens, so it never covers a button of theirs (owner 12/30, sandbox look).
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const src = new URL('../', import.meta.url)
const read = (f: string) => readFileSync(new URL(f, src), 'utf8')
const card = Number(/z-\[(\d+)\] flex flex-col items-center/.exec(read('components/ReportJobsIndicator.tsx'))![1])

// map pop-ups
assert.ok(Number(/\.maplibregl-popup \{ z-index: (\d+); \}/.exec(read('app/globals.css'))![1]) > card)

// every slide-out panel and sheet, by the mark they all carry, and the My Maps panel
const files = readdirSync(src, { recursive: true }).map(String).filter((f) => f.endsWith('.tsx'))
let panels = 0
for (const f of files) {
  const lines = read(f).split('\n')
  lines.forEach((line, i) => {
    if (!/data-gg-(right|left)-panel(?![^\s>=])|gg-utilities-panel"/.test(line) || /\[data-gg|closest|querySelector|^\s*(\/\/|\*)/.test(line)) return
    const near = lines.slice(i, i + 40).join('\n')
    const z = /\bz-\[(\d+)\]|zIndex: (?:portalMode \? (\d+) : )?(\d+)/.exec(near)
    if (!z) return // MyMapsShell takes its place from SHELL, below
    for (const n of z.slice(1).filter(Boolean)) assert.ok(Number(n) > card, `${f}:${i + 1} z ${n}`)
    panels += 1
  })
}
assert.ok(panels >= 10, `panels found: ${panels}`)
assert.ok(Number(/bottom: 0, zIndex: (\d+)/.exec(read('components/mapping/MyMapsShell.tsx'))![1]) > card)

// dialogs, and the site's menu while it is open
for (const f of files) for (const [, a, b] of Array.from(read(f).matchAll(/fixed inset-0[^"'`]*?\bz-(?:\[(\d+)\]|(\d+))/g))) {
  if (!f.endsWith('CountyDetailPanel.tsx')) assert.ok(Number(a ?? b) > card, `${f} dialog`) // its dim is under, its panel (z-50) over
}
assert.ok(read('components/Navigation.tsx').includes("isMobileMenuOpen || showUserMenu ? 'z-50' : 'z-40'"))
console.log('reportCardLayer: all passed')
