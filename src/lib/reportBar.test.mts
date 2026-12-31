// The report bar is part of the layout and never floats over anything
// (owner 12/30). Checked in the source.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
const bar = read('../components/ReportJobsIndicator.tsx')
const css = read('../app/globals.css')

// no overlay of its own
assert.ok(!/["'` ]fixed[ "'`]|position: ?'?fixed|z-\[9999\]/.test(bar), 'the bar is not position: fixed')
// one line, and its height published then taken back
assert.match(bar, /const BAR = 'flex h-11 [^']*overflow-hidden whitespace-nowrap/)
assert.match(bar, /setProperty\('--report-bar-h', BAR_HEIGHT\)/)
assert.match(bar, /removeProperty\('--report-bar-h'\)/)
assert.match(bar, /if \(!showing\) return null/)
assert.equal((bar.match(/new Event\('resize'\)/g) || []).length, 2, 'maps resize when it comes and goes')
// under the header where there is one, else first in the page
assert.match(read('../components/Navigation.tsx'), /<div id="gg-report-slot" \/>\s*<\/nav>/)
const layout = read('../app/layout.tsx')
assert.ok(layout.indexOf('<ReportJobsIndicator />') < layout.indexOf('<ConditionalShell>'))
// everything pinned to the top of the screen starts below it
assert.match(css, /html\[data-report-bar="header"\] body \{ padding-top: var\(--report-bar-h\)/)
assert.match(css, /data-gg-right-panel="card"\]\)\) \{ top: var\(--report-bar-h\) !important/)
// only what is pinned to the screen: a panel inside the moved map box adds nothing
const rules = css.slice(css.indexOf('/* Report bar (owner 12/30)')).replace(/\/\*[\s\S]*?\*\//g, '')
assert.equal((rules.match(/\[data-gg-(left|right)-panel\](?!="card")/g) || []).length, (rules.match(/\.fixed\[data-gg-(left|right)-panel\](?!="card")/g) || []).length)
for (const [f, n] of [['../app/access/page.tsx', 5], ['../components/portal/PortalNavBar.tsx', 2],
  ['../app/admin/command-center/page.tsx', 4], ['../app/admin/data-cleanup/page.tsx', 1]] as const) {
  assert.ok((read(f).match(/var\(--report-bar-h/g) || []).length >= n, f)
}
console.log('reportBar: ok')
