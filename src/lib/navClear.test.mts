// Owner 12/23: nothing covers a primary button. Run: node --test src/lib/navClear.test.mts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { navNeedsCompact, navFits, navTightOrOver } from './useRightPanelInset.ts'

test('labels drop only when the full bar does not fit between the panels', () => {
  // 1280 window, Filters open (480): 800 - 24 px left for an 800 px bar -> icons only
  assert.equal(navNeedsCompact(800, { left: 0, right: 480, width: 1280 }), true)
  assert.equal(navNeedsCompact(760, { left: 0, right: 0, width: 1280 }), false)
  assert.equal(navNeedsCompact(760, { left: 0, right: 480, width: 1920 }), false)
  assert.equal(navNeedsCompact(0, { left: 0, right: 480, width: 1280 }), false)
})

const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')

test('every docked side panel tells the top bar where it is', () => {
  assert.match(src('../components/map/ExploreMap.tsx'), /\{filterSlide\.mounted && \(\n\s+<div data-gg-right-panel=""/)
  assert.match(src('../components/map/MailingsPanel.tsx'), /data-testid="mailings-panel" data-gg-right-panel=""/)
  for (const f of ['../components/portal/PortalListPanel.tsx', '../components/portal/PortalWatchlistPanel.tsx',
                   '../components/portal/PortalComparablesReportPanel.tsx'])
    assert.match(src(f), /data-gg-left-panel="" className="fixed top-0 left-0/, f)
  for (const f of ['../components/portal/PortalReportPanel.tsx', '../components/portal/PortalAnalyticsPanel.tsx'])
    assert.match(src(f), /data-gg-right-panel="" className="fixed top-0 right-0/, f)
  const nav = src('../components/portal/PortalNavBar.tsx')
  assert.match(nav, /style=\{navFree \? undefined : navOver \? \{ left: panelInsets\.left \+ 8, right: 0 \} : \{ left: panelInsets\.left, right: panelInsets\.right \}\}/)
  assert.match(nav, /navOver \? 'z-\[700\] justify-start' : 'z-\[500\] justify-center'/)
  assert.match(nav, /\[&\[data-nav-tight\]_nav>button\]:px-1\.5/)
  assert.equal((nav.match(/gg-nav-label/g) || []).length, 6)
})

test('the bar is never pushed off the screen', () => {
  // 390 px phone: the user menu pill leaves 241 px for a 391 px icons-only bar -> whole window
  assert.equal(navFits(391, { left: 0, right: 149, width: 390 }), false)
  // 1280 window, a list panel (480) and Filters (480) both open: 320 px left -> whole window
  assert.equal(navFits(391, { left: 480, right: 480, width: 1280 }), false)
  // 1280 window, Filters open: 800 px for the 391 px icons-only bar -> between the panels
  assert.equal(navFits(391, { left: 0, right: 480, width: 1280 }), true)
  assert.equal(navFits(0, { left: 0, right: 480, width: 1280 }), true)
  assert.equal(navFits(391, { left: 0, right: 0, width: 0 }), true)
})

test('desktop windows: buttons closer, then above the panels; phones unchanged', () => {
  // 1024 window, list panel (480) + user pill (~170): 374 px for a 391 px bar -> closer
  assert.equal(navTightOrOver(391, { left: 480, right: 170, width: 1024 }), true)
  // 1280 window, list panel + Filters: 320 px -> closer
  assert.equal(navTightOrOver(391, { left: 480, right: 480, width: 1280 }), true)
  // 1440 window, list panel + Filters: 480 px -> as before
  assert.equal(navTightOrOver(391, { left: 480, right: 480, width: 1440 }), false)
  // 390 px phone: whole-window rule, as before
  assert.equal(navTightOrOver(391, { left: 0, right: 149, width: 390 }), false)
  assert.equal(navTightOrOver(0, { left: 480, right: 480, width: 1024 }), false)
})
