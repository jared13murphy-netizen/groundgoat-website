// Owner 12/16: every button on the website is one solid fill. Primary =
// solid pink #F58CDE with black text; secondary or destructive = solid gray
// #E4E4E7 with #111 text. No outline, no light tint with a darker border.
// Inputs, selects, cards, list rows, image thumbnails, switches and
// checkbox-style chips are not buttons and are allow-listed below.
// Run: node src/lib/solidButtons.test.mts
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SRC = fileURLToPath(new URL('..', import.meta.url))
const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8')

// 1. Shared classes are solid.
const css = read('app/globals.css')
const rule = (name: string) => {
  const i = css.indexOf(`${name} {`)
  assert.ok(i >= 0, `${name} missing`)
  return css.slice(i, css.indexOf('}', i))
}
assert.ok(rule('.btn-primary').includes('background-color: #F58CDE'))
assert.ok(!rule('.btn-primary').includes('gradient'))
for (const name of ['.btn-secondary', '.btn-solid-secondary', '.btn-fill-gray']) {
  const r = rule(name)
  assert.ok(r.includes('background-color: #E4E4E7'), name)
  assert.ok(r.includes('color: #111'), name)
  assert.ok(!/border-gg|text-white/.test(r), name)
}
assert.ok(rule('.btn-secondary').includes('border-color: #E4E4E7'))
assert.ok(rule('.btn-fill-pink').includes('background-color: #F58CDE'))
assert.ok(rule('.btn-fill-pink').includes('color: #000'))
assert.ok(!/\.btn-secondary:hover \{[^}]*gg-pink/.test(css))

// 2. Sweep: no <button>, <Link> or <a> carries an outline look unless it is
// one of the non-buttons below.
const ALLOW: Array<[string, string]> = [
  // select-style pickers (inputs)
  ['app/upgrade/page.tsx', 'w-full bg-gg-gray-800 border border-gg-gray-700 rounded-lg px-4 py-3 text-left'],
  ['app/signup/page.tsx', 'w-full bg-white border border-gray-300 rounded-lg'],
  ['app/account/subscription/page.tsx', 'w-full bg-white border border-gray-300 rounded-lg'],
  ['app/admin/dashboard/page.tsx', 'bg-white border border-gg-gray-300 rounded-lg px-3 py-2 text-black text-sm'],
  ['app/admin/users/page.tsx', 'flex items-center gap-2 bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white'],
  // cards, list rows and image thumbnails
  ['app/signup/page.tsx', 'w-full text-left bg-gg-gray-800 rounded-2xl p-6'],
  ['app/admin/dashboard/page.tsx', 'card hover:border-gg-pink'],
  ['app/admin/dashboard/page.tsx', 'block mb-8 p-6 bg-gradient-to-r'],
  ['app/account/page.tsx', 'card flex items-center justify-between'],
  ['app/admin/companies/page.tsx', 'flex items-center gap-4 p-3 bg-gg-gray-900 border'],
  ['app/admin/nightly-updates/page.tsx', 'w-full text-left p-3 rounded-lg'],
  ['app/admin/private-treaty-reports/page.tsx', 'w-full text-left p-3 rounded-lg'],
  ['components/PlanLanding.tsx', 'group flex-[0_0_78%]'],
  ['app/admin/control-center/page.tsx', 'relative flex-shrink-0 w-14 h-14 rounded-lg overflow-hidden'],
  ['app/admin/boundary-draw/[stagingId]/page.tsx', 'block w-full rounded border'],
  ['components/admin/ImageGallery.tsx', 'block w-full aspect-[4/3]'],
  // menu / list rows with a divider line, not an outline
  ['app/admin/users/page.tsx', 'border-b border-gg-gray-700'],
  ['app/account/notifications/page.tsx', "'border-b border-gg-gray-700'"],
  ['components/Navigation.tsx', 'border-t border-gg-gray-700 mt-2 pt-2'],
  ['components/portal/PortalNavBar.tsx', 'border-t border-white/10 mt-1 pt-2'],
  // switch, checkbox-style chips, selectable tiles, icon-only text buttons
  ['app/account/notifications/page.tsx', 'relative w-11 h-6 rounded-full'],
  ['components/NeighborStatesUpsell.tsx', 'rounded-2xl border-2 px-3 py-5'],
  ['components/admin/LandTypeButtons.tsx', 'px-2.5 py-1 rounded-full text-xs font-medium border'],
  ['components/portal/MapChatPanel.tsx', '!bg-transparent'],
  ['components/admin/ImageGallery.tsx', '!bg-transparent'],
  // segmented toggle: the selected side is solid pink, the other side is the
  // unselected state of an input-like control
  ['app/admin/batch-scraper/page.tsx', "'bg-gg-gray-800 border-gg-gray-700 text-gg-gray-400 hover:border-gg-gray-600'"],
]
const OUTLINE = /(?<![\w:-])(border(-2)?(?=[\s"'`])|border-(gg|white|gray|red|pink|green|blue|yellow|amber|emerald|rose|orange|zinc|black|\[)|ring-\d|bg-transparent|variant="outline")/
const COLORED_BORDER = /(?<![\w:-])border-(gg|white|gray|red|pink|green|blue|yellow|amber|emerald|rose|orange|zinc|black|\[)/
const TAG = /<(button|Link|a)\b([\s\S]*?)(?<![=])>/g
const CLS = /className=(\{`[^`]*`\}|"[^"]*"|\{\[[\s\S]*?\]\.join\([^)]*\)\})/

function walk(dir: string, out: string[] = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (p.endsWith('.tsx')) out.push(p)
  }
  return out
}

const offenders: string[] = []
let solid = 0
for (const file of walk(SRC)) {
  const rel = file.slice(SRC.length)
  const src = readFileSync(file, 'utf8')
  for (const m of src.matchAll(TAG)) {
    const c = CLS.exec(m[2])
    if (!c) continue
    let cls = c[1]
    if (/btn-(fill-pink|fill-gray|primary|secondary|solid-secondary)/.test(cls)) solid++
    // a fill class makes any border width the fill colour; then only the
    // other branches of a conditional class can still draw an outline
    if (/btn-fill-(pink|gray)/.test(cls)) {
      if (cls.startsWith('"')) continue
      const branches = (cls.match(/'[^']*'/g) || []).filter(b => !/btn-fill-/.test(b))
      if (!branches.some(b => COLORED_BORDER.test(b))) continue
    } else if (!OUTLINE.test(cls)) continue
    if (ALLOW.some(([f, snip]) => f === rel && cls.includes(snip))) continue
    const line = src.slice(0, m.index).split('\n').length
    offenders.push(`${rel}:${line} ${cls.replace(/\s+/g, ' ').slice(0, 140)}`)
  }
}
assert.deepEqual(offenders, [], 'outlined buttons:\n' + offenders.join('\n'))
assert.ok(solid > 100, `only ${solid} solid buttons found`)

// 3. The two the owner named, plus the old pink-outline pair.
const team = read('app/account/team/page.tsx')
assert.ok(/rounded-lg border px-3 py-1\.5 text-xs transition-colors disabled:opacity-50 btn-fill-gray/.test(team), 'Resend invite')
const notif = read('app/account/notifications/page.tsx')
assert.equal((notif.match(/rounded-full border text-xs font-semibold disabled:opacity-50 btn-fill-gray/g) || []).length, 2)
const nav = read('components/portal/PortalNavBar.tsx')
assert.ok(!nav.includes('linear-gradient(135deg, #F58CDE 0%, #EC4899 100%)'))
assert.ok(!nav.includes("'bg-gg-pink/15"))

console.log('solidButtons ok', solid)
