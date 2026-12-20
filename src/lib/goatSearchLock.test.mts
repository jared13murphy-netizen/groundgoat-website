// Goat Search repeat fix (owner incident 12/19: "Farmland" sent 11 times in
// under half a second; every answer wiped and re-downloaded the map).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  SEARCH_ID_RE, newSearchId, createSearchLock, beginGoatSearch, chatFilterBody,
  createAbortSlot, restoreAfterInterrupt,
} from './goatSearchLock.ts'

const tick = () => new Promise((r) => setTimeout(r, 0))

// ── 11 rapid triggers → exactly ONE request ─────────────────────────────
// Same steps as MapChatPanel.submit: the gate runs synchronously, before
// any await and before React has re-rendered.
{
  const lock = createSearchLock()
  const sent: any[] = []
  let answer!: () => void
  const fakeFetch = (body: any) => { sent.push(body); return new Promise<void>((r) => { answer = r }) }
  const submit = async (text: string) => {
    const id = beginGoatSearch(lock, text)
    if (!id) return 'ignored'
    try { await fakeFetch(chatFilterBody(text, id, 'web')) } finally { lock.release(id) }
    return 'ran'
  }
  const runs = Array.from({ length: 11 }, () => submit('Farmland'))
  assert.equal(sent.length, 1, '11 rapid triggers must send one request')
  answer()
  const outcomes = await Promise.all(runs)
  assert.equal(outcomes.filter((o) => o === 'ran').length, 1)
  assert.equal(outcomes.filter((o) => o === 'ignored').length, 10)
  assert.equal(lock.held(), null, 'lock is let go once the answer is back')
  // The next search, after the first is done, goes through with a new id.
  const next = submit('Farmland')
  assert.equal(sent.length, 2)
  assert.notEqual(sent[1].search_id, sent[0].search_id)
  answer(); await next
}

// An error also lets go of the lock.
{
  const lock = createSearchLock()
  const id = beginGoatSearch(lock, 'Iowa farms')!
  try { throw new Error('boom') } catch { /* handled */ } finally { lock.release(id) }
  assert.ok(beginGoatSearch(lock, 'Iowa farms'))
}

// Empty text never takes the lock.
{
  const lock = createSearchLock()
  assert.equal(beginGoatSearch(lock, ''), null)
  assert.equal(beginGoatSearch(lock, '   '), null)
  assert.equal(lock.held(), null)
}

// Stop, then a new search: the OLD search finishing late must not free the
// new search's lock, and is no longer "current" (its answer is dropped).
{
  const lock = createSearchLock()
  const a = beginGoatSearch(lock, 'A')!
  lock.release(a) // Stop pressed
  const b = beginGoatSearch(lock, 'B')!
  assert.ok(b && b !== a)
  assert.equal(lock.release(a), false)
  assert.equal(lock.isCurrent(a), false)
  assert.equal(lock.isCurrent(b), true)
  assert.equal(beginGoatSearch(lock, 'C'), null, 'B still running')
}

// ── search id + platform (server contract) ──────────────────────────────
{
  for (let i = 0; i < 200; i++) assert.match(newSearchId(), SEARCH_ID_RE)
  assert.match(newSearchId(0, () => 0.999999), SEARCH_ID_RE)
  assert.equal(newSearchId(1734672000000, () => 0), 'gs-1734672000000-00000000')
  const ids = new Set(Array.from({ length: 500 }, () => newSearchId(1)))
  assert.ok(ids.size > 490, 'ids made in the same millisecond still differ')
  assert.deepEqual(chatFilterBody('Farmland', 'gs-1-abcdefgh', 'web'), {
    message: 'Farmland', current_filters: {}, search_id: 'gs-1-abcdefgh', platform: 'web',
  })
}

// ── abort slot: a newer download stops the older one ────────────────────
{
  const slot = createAbortSlot()
  assert.equal(slot.abort(), false, 'nothing running')
  const first = slot.next()
  assert.equal(slot.busy(), true)
  const second = slot.next()
  assert.equal(first.signal.aborted, true, 'next() stops the older download')
  assert.equal(second.signal.aborted, false)
  slot.done(first) // late finish of the old one changes nothing
  assert.equal(slot.busy(), true)
  assert.equal(slot.abort(), true)
  assert.equal(second.signal.aborted, true)
  assert.equal(slot.busy(), false)
  const third = slot.next()
  slot.done(third)
  assert.equal(slot.abort(), false, 'a finished download is not stopped')
  assert.equal(third.signal.aborted, false)
}

// 11 answers each starting a map download → only the last one keeps running.
{
  const slot = createAbortSlot()
  const all = Array.from({ length: 11 }, () => slot.next())
  assert.equal(all.filter((c) => !c.signal.aborted).length, 1)
  assert.equal(all[10].signal.aborted, false)
}

// ── bring back what a new search's start stopped ────────────────────────
{
  const req = { filters: { stateFilter: 'IA' }, nonce: 1 }
  const it = { apply: req, dots: true, tractsGen: 5 }
  assert.equal(restoreAfterInterrupt(null, { tookOverMap: false, tractsGen: 5 }), null)
  assert.equal(restoreAfterInterrupt(it, { tookOverMap: true, tractsGen: 5 }), null, 'new answer drew its own map')
  assert.equal(restoreAfterInterrupt(it, { tookOverMap: false, tractsGen: 6 }), null, 'map was reset since')
  assert.equal(restoreAfterInterrupt(it, { tookOverMap: false, tractsGen: 5 }), 'tracts')
  assert.equal(restoreAfterInterrupt({ apply: null, dots: true, tractsGen: 5 }, { tookOverMap: false, tractsGen: 5 }), 'dots')
  assert.equal(restoreAfterInterrupt({ apply: null, dots: false, tractsGen: 5 }, { tookOverMap: false, tractsGen: 5 }), null)
}

// ── wiring: every Goat Search trigger goes through the one gate ─────────
{
  const panel = readFileSync(new URL('../components/portal/MapChatPanel.tsx', import.meta.url), 'utf8')
  assert.ok(!/if \(!text \|\| loading\) return/.test(panel), 'old render-late guard is gone')
  const submitAt = panel.indexOf('const submit = async')
  const gateAt = panel.indexOf('beginGoatSearch(searchLockRef.current, text)', submitAt)
  const firstAwait = panel.indexOf('await ', submitAt)
  assert.ok(submitAt > 0 && gateAt > submitAt && gateAt < firstAwait, 'gate runs before any await')
  assert.ok(panel.includes("chatFilterBody(text, searchId, 'web')"), 'search id + platform sent (same id on retry)')
  // Entry points: the form (send button + Enter) and the example chips.
  const calls = panel.split('\n')
    .filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l) && !/^\s+\S.*\*\/\s*$/.test(l) && !l.includes('submit() '))
    .join('\n').match(/\bsubmit\((?!\))/g) || []
  assert.equal(calls.length, 2, 'only the form and the example chips call submit()')
  assert.ok(panel.includes('onSubmit={(e) => { e.preventDefault(); submit(input) }}'))
  assert.ok(panel.includes('submit(phrase)'))
  assert.equal((panel.match(/api\/map\/chat-filter`/g) || []).length, 1, 'one place sends a search')
  // Stale answers never touch the map.
  assert.ok(panel.includes('if (!isMine()) return'))

  const map = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
  assert.ok(map.includes('const ac = chatTractsSlotRef.current.next()'), 'chat tract download held in the slot')
  assert.ok(map.includes('chatTractsSlotRef.current.abort()'), 'stopped when a new search is sent')
  assert.ok(map.includes('durableDotsSlotRef.current.abort()'))
  assert.ok(map.includes('{ signal: dotsAc.signal }'), 'dots download can be stopped')
  assert.ok(map.includes('if (ac.signal.aborted) return'), 'stopped download never paints the map')

  const fwa = readFileSync(new URL('./fetchWithAuth.ts', import.meta.url), 'utf8')
  assert.ok(fwa.includes('if (init.signal?.aborted) throw error'), 'a stopped request is never retried')
}

await tick()
console.log('goatSearchLock: ok')
