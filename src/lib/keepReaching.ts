// A sign-in request that finishes on its own (owner 12/28: never ask anyone
// to press again). lib/apiReach asks by both routes; when nothing answers, or
// the server is restarting, it asks again (lib/keepTrying's steps, and at once
// when the device is back online) for as long as the page wants it. A real
// answer ends it; our server's own 500 is asked again a few times first.
// Every press has one key (X-GG-Request), on the first send and every repeat
// (also marked X-GG-Repeat), so there is never a second code or link, in
// whatever order they arrive.
// @ts-ignore TS5097: the .ts extension lets a bare `node <file>.test.ts` load this (no allowImportingTsExtensions)
import { reach, isReachError, REPEAT_HEADER, type ReachOpts, type ReachDeps } from './apiReach.ts'
// @ts-ignore TS5097: the .ts extension lets a bare `node <file>.test.ts` load this (no allowImportingTsExtensions)
import { AskAgain, keepTrying, newPressKey, StoppedTrying, STILL_CONNECTING, WAITING_FOR_CONNECTION, type TryDeps } from './keepTrying.ts'

/** Real 500 answers in a row before the page says so. */
export const MAX_SERVER_ERRORS = 5
/** Said only after a while online with no answer: help for a blocked network. */
export const MAYBE_BLOCKED = `${STILL_CONNECTING} A work or school network may be blocking us. For help, email info@groundgoat.com.`

export interface KeepReachingOpts extends Omit<ReachOpts, 'onOffline' | 'deps'> {
  onWaiting?: (line: string) => void
  deps?: Partial<ReachDeps & TryDeps>
}

/** Starts it. `answer`: the server's answer (any status), or StoppedTrying
 *  as soon as stop() is called. */
export function startReaching(apiUrl: string, path: string, init: RequestInit, o: KeepReachingOpts): { answer: Promise<Response>; stop: () => void } {
  const { onWaiting, deps, info, ...opts } = o
  const online = deps?.online ?? (() => typeof navigator === 'undefined' || navigator.onLine !== false)
  let live = true
  let end: (e: Error) => void = () => {}
  const stopped = new Promise<never>((_, reject) => { end = reject })
  let serverErrors = 0
  let unreachable = 0
  let mayHaveArrived = false // an earlier send may have done the work

  // Not on a read: it changes nothing, and would need the browser's extra
  // permission request (CORS).
  const press = /^(get|head)$/i.test(init.method || 'GET') ? null : newPressKey()

  const asking = keepTrying(async (tries) => {
    const headers = new Headers(init.headers || {})
    if (press) headers.set('X-GG-Request', press)
    if (tries > 0) headers.set(REPEAT_HEADER, '1')
    const mine: { repeated?: boolean; route?: 'api' | 'site' } = {}
    let res: Response
    try {
      // Offline is waited for here, where leaving the page ends it.
      res = await reach(apiUrl, path, { ...init, headers }, {
        ...opts, info: mine, quiet: tries > 0, deps: { ...deps, waitOnline: async () => false },
      })
      // The whole answer, not only its first line.
      const body = res.status === 204 ? null : await res.arrayBuffer()
      res = new Response(body, { status: res.status, headers: res.headers })
    } catch (e) {
      const up = online()
      if (up) mayHaveArrived = true
      unreachable = up && isReachError(e) && e.kind === 'unreachable' ? unreachable + 1 : 0
      throw new AskAgain('no answer')
    }
    if (info) { info.repeated = mayHaveArrived || mine.repeated; info.route = mine.route }
    if (res.status >= 500 && ++serverErrors < MAX_SERVER_ERRORS) {
      mayHaveArrived = true
      unreachable = 0
      throw new AskAgain(`HTTP ${res.status}`)
    }
    return res
  }, {
    alive: () => live,
    onWaiting: (_tries, offline) => onWaiting?.(offline ? WAITING_FOR_CONNECTION : unreachable >= 3 ? MAYBE_BLOCKED : STILL_CONNECTING),
    deps,
  })
  asking.catch(() => {})
  stopped.catch(() => {})
  return {
    answer: Promise.race([asking, stopped]),
    stop: () => { live = false; end(new StoppedTrying()) },
  }
}
