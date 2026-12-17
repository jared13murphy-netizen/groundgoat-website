// Owner rule 12/16: Map It is never a separate charge. Fails if any Map It
// seat / add-on charge code or text comes back anywhere in src.
// Run: node src/lib/mapItNeverCharged.test.mts
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))
const banned = /mapping\/seats|\bfetchSeats\b|\bpreviewSeat\b|\bsetSeat\b|\bSeatSummary\b|\bSeatPreview\b|\bSeatMember\b|map_it_seats|cm_seats|cm_enabled|Map It seats?|Map It (add-on|charge|price)|Configurable Mapping (seat|add-on)/i

const hits: string[] = []
for (const rel of readdirSync(root, { recursive: true }) as string[]) {
  if (!/\.(ts|tsx|mts)$/.test(rel) || /\.test\.(ts|mts)$/.test(rel)) continue
  readFileSync(join(root, rel), 'utf8').split('\n').forEach((line, i) => {
    if (banned.test(line)) hits.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`)
  })
}
assert.deepEqual(hits, [], `Map It charge/seat code is back:\n${hits.join('\n')}`)
console.log('PASS Map It never a separate charge')
