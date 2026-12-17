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
// (?!=) so a `>=` inside an attribute does not end the tag early (12/17)
const TAG = /<(button|Link|a)\b([\s\S]*?)(?<![=])>(?!=)/g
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
    if (/btn-(fill-(?:pink|gray|amber|green|red)|primary|secondary|solid-secondary)/.test(cls)) solid++
    // a fill class makes any border width the fill colour; then only the
    // other branches of a conditional class can still draw an outline
    if (/btn-fill-(pink|gray|amber|green|red)/.test(cls)) {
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

// 2b. No border-less tint (bg-<colour>/NN with coloured text) and no inline
// dark-gray / white fill on a button: one solid fill each (12/17). Icon-only
// page chrome, pickers, cards and list rows are not buttons.
const NOT_BUTTONS = [
  'w-10 h-10 bg-gg-gray-800 rounded-lg flex items-center justify-center text-gg-gray-400',
  'w-full bg-gg-gray-800 border border-gg-gray-700 rounded-lg px-4 py-3 text-left',
  'flex items-center gap-2 bg-gg-gray-900 border border-gg-gray-700 rounded-lg px-4 py-3 text-white',
  'w-full text-left bg-gg-gray-800 rounded-2xl p-6',
  'text-left w-full px-3 py-2 bg-gg-gray-800',
  'bg-gg-gray-900 border border-gg-gray-800 rounded-lg hover:border-gg-pink',
  'justify-between w-full px-4 py-3 rounded-lg bg-gg-gray-800',
  'rounded text-sm text-gg-pink flex items-center justify-between',
  'w-full text-left p-3 rounded-lg',
  'group flex-[0_0_78%]',
  'block w-full aspect-[4/3]',
  'relative w-12 h-6 rounded-full',
  'pointer-events-auto',
  'bg-gg-gray-800 border-gg-gray-700 text-gg-gray-400 hover:border-gg-gray-600',
]
const TINT_BG = /(?<![\w:-])bg-(gg-pink|pink|red|green|blue|yellow|amber|emerald|rose|orange|purple|indigo|sky|teal|cyan|violet)(-\d+)?\/\d+(?![\w])/
const TINT_TEXT = /(?<![\w:-])text-(gg-pink|pink|red|green|blue|yellow|amber|emerald|rose|orange|purple|indigo|sky|teal|cyan|violet)(-\d+)?(?![\w-])/
const DARK_FILL = /(?<![\w:-])(bg-gg-gray-(600|700|800|900)(?![\w-])|bg-white text-gray-900)/
const tinted: string[] = []
for (const file of walk(SRC)) {
  const rel = file.slice(SRC.length)
  const src = readFileSync(file, 'utf8')
  for (const m of src.matchAll(TAG)) {
    const c = CLS.exec(m[2])
    if (!c) continue
    const cls = c[1]
    if (NOT_BUTTONS.some((s) => cls.includes(s))) continue
    const frags = cls.startsWith('"') ? [cls] : [cls.replace(/'[^']*'/g, "''"), ...(cls.match(/'[^']*'/g) || [])]
    const bad = frags.filter((f) => !/btn-(fill-|primary|secondary|solid-secondary)/.test(f) &&
      ((TINT_BG.test(f) && TINT_TEXT.test(f)) || DARK_FILL.test(f)))
    if (!bad.length) continue
    const line = src.slice(0, m.index).split('\n').length
    tinted.push(`${rel}:${line} ${bad.join(' | ').replace(/\s+/g, ' ').slice(0, 140)}`)
  }
}
assert.deepEqual(tinted, [], 'tinted / dark-gray buttons:\n' + tinted.join('\n'))

// 2c. Reviewer items 12/17.
const navBar = read('components/portal/PortalNavBar.tsx')
assert.ok(navBar.includes('<Wrench size={7} strokeWidth={2.5} color="#FFFFFF" />'), 'wrench readable on its dark circle')
assert.ok(navBar.includes('<FilterCountBadge count={filterCount} onPink={filterOpen} />'))
assert.ok(navBar.includes("${watchlistOpen ? 'bg-black text-white' : 'bg-gg-pink text-gg-black'}"))
assert.ok(read('components/FilterCountBadge.tsx').includes("backgroundColor: onPink ? '#000' : '#f58cde'"))
for (const f of ['components/portal/PortalReportPanel.tsx', 'components/portal/PortalComparablesReportPanel.tsx']) {
  const t = read(f)
  assert.ok(!t.includes('bg-gg-pink/50'), f + ' sending tint')
  assert.ok(t.includes("? 'btn-fill-gray border cursor-wait'") && t.includes('Sending…'), f + ' sending')
  assert.ok(t.includes('<Loader2 size={16} className="animate-spin" /> Downloading…'), f + ' downloading')
}
assert.ok(read('components/PromoVideo.tsx').includes('transition btn-fill-gray ${className}'), 'What is Ground Goat? is gray')
assert.ok(!read('app/admin/bookmarklet/page.tsx').includes('<CheckCircle size={20} className="text-green-400" />'))
assert.ok(solid > 100, `only ${solid} solid buttons found`)

// 3. The two the owner named, plus the old pink-outline pair.
const team = read('app/account/team/page.tsx')
assert.ok(/rounded-lg border px-3 py-1\.5 text-xs transition-colors disabled:opacity-50 btn-fill-gray/.test(team), 'Resend invite')
const notif = read('app/account/notifications/page.tsx')
assert.equal((notif.match(/rounded-full border text-xs font-semibold disabled:opacity-50 btn-fill-gray/g) || []).length, 2)
const nav = read('components/portal/PortalNavBar.tsx')
assert.ok(!nav.includes('linear-gradient(135deg, #F58CDE 0%, #EC4899 100%)'))
assert.ok(!nav.includes("'bg-gg-pink/15"))

// 4. Colour that tells staff a state is kept, as a solid fill (12/16).
assert.ok(rule('.btn-fill-amber').includes('background-color: #F59E0B') && rule('.btn-fill-amber').includes('color: #111'))
assert.ok(rule('.btn-fill-green').includes('background-color: #16A34A'))
assert.ok(rule('.btn-fill-red').includes('background-color: #DC2626'))
const cc = read('app/admin/control-center/page.tsx')
assert.ok(/needsPolygonAttention \|\| needsImageAttention\s+\? 'btn-fill-amber'/.test(cc), 'attention stays amber')
const mb = read('app/admin/missing-boundaries/page.tsx')
assert.ok(/moveAllMode\s+\? 'btn-fill-amber'/.test(mb), 'Move-All on stays amber')
assert.ok(/btn-fill-amber"\s+title="Unlock/.test(mb), 'locked tract stays amber')
const rp = read('components/portal/PortalReportPanel.tsx')
assert.ok(/saveState === 'saved'\s+\? 'btn-fill-green'\s+: saveState === 'error'\s+\? 'btn-fill-red'/.test(rp), 'saved green, error red')
for (const f of ['components/portal/PortalReportPanel.tsx', 'components/portal/PortalComparablesReportPanel.tsx']) {
  assert.ok(/sent\s+\? 'btn-fill-green border'/.test(read(f)), f + ' sent stays green')
}
const chips = read('components/admin/SaleStatusChips.tsx')
assert.ok(chips.includes("SOLD_ACTIVE    = 'bg-green-600 text-white border-green-600'"))
assert.ok(chips.includes("NO_SALE_ACTIVE = 'bg-red-600 text-white border-red-600'"))
for (const f of ['app/admin/data-cleanup/page.tsx', 'components/admin/TractCleanupEditor.tsx']) {
  assert.ok(/reviewed\s+\? 'bg-green-600 text-white hover:bg-green-700'/.test(read(f)), f + ' Reviewed stays green')
}
assert.ok(/showTillable\s+\? 'bg-green-600 hover:bg-green-700 text-white'/.test(read('components/admin/TractMapEditor.tsx')))

console.log('solidButtons ok', solid)
