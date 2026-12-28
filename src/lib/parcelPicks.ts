// Snap-to-parcel clicks in the staff tract editor. Every click counts, however
// fast: the parcel is marked at once, its id is looked up on its own, and the
// tract takes the outline of all marked parcels when the last one is known.
// A second click on a parcel takes it back, looked up or not.
// Import-free, so node runs the tests directly.

export const PICK_NOTES = {
  slow: 'Still looking up a parcel. It is added by itself when it comes; click it again to leave it out.',
  none: 'No parcel record at that spot, so it was left out. Draw that one by hand.',
  gaveUp: 'A parcel could not be looked up and was left out. The rest of your drawing is kept.',
  late: 'The parcel outline did not come in time. Your drawing is unchanged.',
}
/** Waits between looks at one parcel. */
export const PICK_WAITS_MS = [1000, 3000]
/** The toolbar is locked while a snap is on its way: this long at most after
 *  the last click, of which looking up the parcel takes this much at most. */
export const PICK_LOCK_MS = 15000
export const PICK_LOOK_MS = 7000

export interface PickDeps<C> {
  /** The parcel's id; null = no record there; throws = not readable now. */
  lookup: (clicked: C) => Promise<string | null>
  /** Give the tract these parcels' outline. `current` turns false when a
   *  later click made this answer old: then nothing may be changed.
   *  True = done. */
  apply: (ids: string[], current: () => boolean) => Promise<boolean>
  mark: (path: string, on: boolean) => void
  onChange: (s: { count: number; busy: boolean }) => void
  /** Shown until the next one; '' = nothing to say. Kept apart from what
   *  `apply` reports, so neither hides the other. */
  note: (msg: string) => void
  sleep: (ms: number) => Promise<void>
  now: () => number
}

export function createParcelPicks<C>(d: PickDeps<C>) {
  let picks = new Map<string, { id: string | null }>()
  let round = 0
  let applying = false
  let applied = ''
  let leftOut = '' // said until the next click after this round
  let lastClick = 0

  const looking = () => Array.from(picks.values()).some((p) => !p.id)
  const tell = () => d.onChange({ count: picks.size, busy: applying || looking() })

  async function settle() {
    if (looking()) { tell(); return }
    d.note(leftOut)
    const ids = Array.from(picks.values(), (p) => p.id as string)
    const set = picks
    const mine = ++round // an answer still on its way is old now
    applying = ids.length > 0 && ids.join() !== applied
    tell()
    if (!applying) { if (!ids.length) applied = ''; return }
    applied = ''
    const left = PICK_LOCK_MS - (d.now() - lastClick)
    const ok = await Promise.race([d.apply(ids, () => mine === round), d.sleep(left).then(() => 'late' as const)])
    if (mine !== round) return
    if (ok === 'late') { round++; d.note(`${leftOut} ${PICK_NOTES.late}`.trim()) } // whatever still comes changes nothing
    if (ok === true && picks === set) applied = ids.join()
    applying = false
    tell()
  }

  /** The id, null (no record), or undefined (could not be read in time). */
  async function look(clicked: C, still: () => boolean): Promise<string | null | undefined> {
    let over = false
    const tries = async () => {
      for (let i = 0; ; i++) {
        try { return await d.lookup(clicked) } catch { /* again below */ }
        if (over || !still() || i >= PICK_WAITS_MS.length) return undefined
        d.note(PICK_NOTES.slow)
        await d.sleep(PICK_WAITS_MS[i])
        if (over || !still()) return undefined
      }
    }
    const id = await Promise.race([tries(), d.sleep(PICK_LOOK_MS).then(() => undefined)])
    over = true
    return id
  }

  async function toggle(path: string, clicked: C): Promise<void> {
    if (!applying && !looking()) { leftOut = ''; d.note('') }
    lastClick = d.now()
    if (picks.has(path)) {
      picks.delete(path)
      d.mark(path, false)
      return settle()
    }
    const pick = { id: null as string | null }
    const mine = picks
    const still = () => picks === mine && picks.get(path) === pick
    picks.set(path, pick)
    d.mark(path, true)
    round++ // the outline on its way lacks this parcel
    applying = false
    tell()
    const id = await look(clicked, still)
    if (!still()) return
    if (id) pick.id = id
    else {
      picks.delete(path)
      d.mark(path, false)
      leftOut = id === null ? PICK_NOTES.none : PICK_NOTES.gaveUp
      d.note(leftOut)
    }
    return settle()
  }

  return {
    toggle,
    /** Snap is switched off: the marks go, the tract keeps its shape. */
    clear() {
      for (const path of Array.from(picks.keys())) d.mark(path, false)
      picks = new Map()
      applied = leftOut = ''
      d.note('')
      tell()
    },
  }
}
