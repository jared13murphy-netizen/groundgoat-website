// Snap-to-parcel clicks in the staff tract editor. Every click counts, however
// fast: the parcel is marked at once, its id is looked up on its own, and the
// tract takes the outline of all marked parcels when the last one is known.
// A second click on a parcel takes it back, looked up or not.
// Import-free, so node runs the tests directly.

export const PICK_NOTES = {
  slow: 'Still looking up a parcel. It is added by itself when it comes; click it again to leave it out.',
  none: 'No parcel record at that spot. Draw this one by hand.',
  gaveUp: 'A parcel could not be looked up and was left out. The rest of your drawing is kept.',
}
/** Waits between looks at one parcel; after the last, it is left out. */
export const PICK_WAITS_MS = [1000, 3000, 8000]

export interface PickDeps<C> {
  /** The parcel's id; null = no record there; throws = not readable now. */
  lookup: (clicked: C) => Promise<string | null>
  /** Give the tract these parcels' outline. `current` turns false when a
   *  later click made this answer old: then nothing may be changed.
   *  True = done. */
  apply: (ids: string[], current: () => boolean) => Promise<boolean>
  mark: (path: string, on: boolean) => void
  onChange: (s: { count: number; busy: boolean }) => void
  note: (msg: string) => void
  sleep: (ms: number) => Promise<void>
}

export function createParcelPicks<C>(d: PickDeps<C>) {
  let picks = new Map<string, { id: string | null }>()
  let round = 0
  let applying = false
  let applied = ''

  const looking = () => Array.from(picks.values()).some((p) => !p.id)
  const tell = () => d.onChange({ count: picks.size, busy: applying || looking() })

  async function settle() {
    if (looking()) { tell(); return }
    const ids = Array.from(picks.values(), (p) => p.id as string)
    const set = picks
    const mine = ++round // an answer still on its way is old now
    applying = ids.length > 0 && ids.join() !== applied
    tell()
    if (!applying) { if (!ids.length) applied = ''; return }
    applied = ''
    const ok = await d.apply(ids, () => mine === round)
    if (mine !== round) return
    if (ok && picks === set) applied = ids.join()
    applying = false
    tell()
  }

  async function toggle(path: string, clicked: C): Promise<void> {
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
    let msg = PICK_NOTES.gaveUp
    for (let i = 0; i <= PICK_WAITS_MS.length; i++) {
      try {
        const id = await d.lookup(clicked)
        if (!still()) return
        if (id) { pick.id = id; return settle() }
        msg = PICK_NOTES.none
        break
      } catch {
        if (!still()) return
        if (i < PICK_WAITS_MS.length) {
          d.note(PICK_NOTES.slow)
          await d.sleep(PICK_WAITS_MS[i])
          if (!still()) return
        }
      }
    }
    picks.delete(path)
    d.mark(path, false)
    d.note(msg)
    return settle()
  }

  return {
    toggle,
    /** Snap is switched off: the marks go, the tract keeps its shape. */
    clear() {
      for (const path of Array.from(picks.keys())) d.mark(path, false)
      picks = new Map()
      applied = ''
      tell()
    },
  }
}
