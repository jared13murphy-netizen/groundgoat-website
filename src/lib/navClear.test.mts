// Owner 12/23: nothing covers a primary button. Run: node --test src/lib/navClear.test.mts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { navNeedsCompact } from './useRightPanelInset.ts'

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
  assert.match(nav, /style=\{\{ left: panelInsets\.left, right: panelInsets\.right \}\}/)
  assert.equal((nav.match(/gg-nav-label/g) || []).length, 6)
})
