// Mailings mode (owner 12/18): while Mailings is open, a map click only sets or
// moves the Mailing pin. It must never open the parcel panel or the tract panel,
// at any zoom — including zoomed far out, where the click lands on a tract dot.
// Run: node src/lib/mailingsNoPanel.test.mts
//
// Every click path in ExploreMap.tsx is either a map layer handler
// (map.on('click', ...)) or a DOM marker listener (el.addEventListener('click', ...)).
// DOM markers sit above the canvas, so they only stay quiet if they check
// mapInteractionSuspendedRef themselves (it is true while Mailings is open).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
const lines = src.split('\n')
const GUARD = 'mapInteractionSuspendedRef.current'

// Handlers that only run inside Map It's own picking mode (they read the tract
// editor), and Set Pin / Draw Area placement clicks (they only drop a point),
// never open a parcel or tract panel.
const MAP_IT_ONLY = /tractEditorRef|chooseArmedRef|const handlePlacementClick|const handleDrawClick/
// The marker click handlers that only act on the user's own pins open the Set
// Pin panel, not a parcel or tract panel.
const OWN_PIN_MARKERS = /setUtilitiesView\('pin'\)/

function bodyAfter(idx: number, span = 900): string {
  return lines.slice(idx, idx + 40).join('\n').slice(0, span)
}

function handlerStart(idx: number): number {
  const line = lines[idx]
  const m = line.match(/map\.on\('click'(?:, [^,]+)?, (\w+)\)/)
  if (!m) return idx // inline handler
  for (let i = idx; i >= 0; i--) {
    if (new RegExp(`const ${m[1]}\\b`).test(lines[i])) return i
  }
  throw new Error(`no definition for handler ${m[1]} (line ${idx + 1})`)
}

const unguarded: string[] = []
let layerHandlers = 0
let markerHandlers = 0
lines.forEach((line, idx) => {
  if (/\bmap\.on\('click'/.test(line)) {
    layerHandlers++
    const body = bodyAfter(handlerStart(idx))
    if (!body.includes(GUARD) && !MAP_IT_ONLY.test(body)) unguarded.push(`map.on click, line ${idx + 1}`)
  } else if (/addEventListener\('click'/.test(line)) {
    markerHandlers++
    const body = bodyAfter(idx)
    if (!body.includes(GUARD) && !OWN_PIN_MARKERS.test(body)) unguarded.push(`marker click, line ${idx + 1}`)
  }
})

assert.ok(layerHandlers >= 14, `expected the layer click handlers to be found, got ${layerHandlers}`)
assert.ok(markerHandlers >= 3, `expected the marker click handlers to be found, got ${markerHandlers}`)
assert.deepEqual(unguarded, [], `these click paths can open a panel while Mailings is open: ${unguarded.join('; ')}`)

// The suspended flag really is on while Mailings is open.
assert.match(src, /mapInteractionSuspendedRef\.current = pinMode \|\| drawMode \|\| !!mappingMode \|\| mailingsOpen/)

// The two zoomed-out markers (today dots, state badges) bail out before doing anything.
const today = src.indexOf("el.addEventListener('click', () => {\n        if (mapInteractionSuspendedRef.current) return\n        handleTodayPinClick(tractId)")
assert.ok(today > 0, 'today-dot marker must check the guard before opening the tract panel')
const badge = src.indexOf("el.addEventListener('click', (ev) => {\n        // Mailings (owner 12/18)")
assert.ok(badge > 0, 'state badge must check the guard before zooming or filtering')

console.log('mailingsNoPanel: ok', { layerHandlers, markerHandlers })
