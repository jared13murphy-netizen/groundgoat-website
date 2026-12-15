// Per-tab limit on the per-row API calls a report panel makes (slow-request
// audit 12/14). Opening a report with many parcel rows used to fire every
// row's /api/parcel-enrichment/by-uuid and /api/card-image/parcel/{id} at
// once — 153 requests in 0.3 s from one session. The server handled them
// all together: every request in the burst took ~4 s (p50), and other
// users' requests on the same servers waited behind them (sandbox: up to
// 8-10 s). With 4 at a time the panel fills in the same total time, but
// each call answers in ~0.1 s and nobody else waits.
// Same requests, same answers. Only the pacing changes.

export const MAX_ROW_REQUESTS = 4

type Waiter = () => void

let active = 0
const waiting: Waiter[] = []

function next() {
  while (active < MAX_ROW_REQUESTS && waiting.length) {
    active++
    const w = waiting.shift() as Waiter
    w()
  }
}

/** Ask for a slot. `ready` resolves with a release function once one is
 *  free (call it exactly once when the request is done; extra calls are
 *  ignored). `cancel` gives up a slot that hasn't been granted yet, or
 *  releases one that has. */
export function requestSlot(): { ready: Promise<() => void>; cancel: () => void } {
  let granted = false
  let released = false
  let cancelled = false
  const release = () => {
    if (!granted || released) return
    released = true
    active--
    next()
  }
  let waiter: Waiter = () => {}
  const ready = new Promise<() => void>((resolve) => {
    waiter = () => {
      if (cancelled) { active--; next(); return }
      granted = true
      resolve(release)
    }
  })
  waiting.push(waiter)
  next()
  const cancel = () => {
    if (granted) { release(); return }
    if (cancelled) return
    cancelled = true
    const i = waiting.indexOf(waiter)
    if (i >= 0) waiting.splice(i, 1)
  }
  return { ready, cancel }
}

/** Run `fn` when a slot is free; the slot is released when it settles. */
export async function withRowSlot<T>(fn: () => Promise<T>): Promise<T> {
  const release = await requestSlot().ready
  try {
    return await fn()
  } finally {
    release()
  }
}

/** For tests. */
export function _slotState() {
  return { active, waiting: waiting.length }
}
