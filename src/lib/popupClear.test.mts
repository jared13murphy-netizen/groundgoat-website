import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { popupShift, type Box } from './popupClear.ts'

const box = (left: number, top: number, w: number, h: number): Box => ({ left, top, right: left + w, bottom: top + h })
const phone = box(0, 44, 390, 800)
const controls = [box(0, 60, 390, 48), box(234, 120, 100, 44), box(350, 100, 30, 90), box(16, 780, 150, 44)]
const hits = (a: Box) => controls.filter((c) => a.left < c.right && a.right > c.left && a.top < c.bottom && a.bottom > c.top)
const moved = (card: Box) => { const [dx, dy] = popupShift(card, phone, controls); return box(card.left + dx, card.top + dy, card.right - card.left, card.bottom - card.top) }
// near the top, near the bottom, off either side: always inside the map and off every control
for (let x = -100; x <= 300; x += 25) {
  for (let y = 0; y <= 820; y += 20) {
    const at = moved(box(x, y, 300, 140))
    assert.deepEqual(hits(at), [], `${x},${y}`)
    assert.ok(at.left >= 0 && at.right <= 390 && at.top >= 44 && at.bottom <= 844, `${x},${y}`)
  }
}
assert.deepEqual(popupShift(box(40, 400, 300, 140), phone, controls), [0, 0]) // already clear: the map stays
assert.ok(moved(box(20, 0, 300, 780)).top >= 172) // too tall for the room: its top (the X) is clear
// wired up, and every floating control carries its mark
const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')
assert.ok(read('../components/map/ExploreMap.tsx').includes('const unwatchPopups = keepPopupsClear(map)'))
for (const f of ['../components/portal/PortalNavBar.tsx', '../components/portal/PortalKPICards.tsx', '../components/portal/MapChatPanel.tsx', '../app/access/page.tsx']) {
  assert.ok(read(f).includes('data-gg-map-control'), f)
}
console.log('popupClear: ok')
