/**
 * Conversions, each sent once (owner 2026-12-29).
 *
 * Where the tracker's script is running, a conversion goes to it at once. The
 * scripts run only on public pages (pageKinds.ts), so one that happens
 * elsewhere (the emailed sign-in link), or before the script has loaded, is
 * kept across page loads and sent when the script is there. A kept one is
 * crossed off before it is sent, so it can never go twice. Kept in memory when
 * the browser refuses storage.
 */
import { adTagsOff, isAdPage, isInternalVisitor } from '@/lib/internalVisitor'
import { GTM_HEAD_SNIPPET } from '@/lib/gtmSnippet'
import { safeStorage } from '@/lib/safeStorage'

const KEY = 'gg_ad_events'

/** May a tracker run here? Every tag asks this before it loads anything. No
 *  tag ever runs without the guard: a page the server sent without our <head>
 *  (a redirect or an error page, finished in the browser) gets it here. */
export function mayTrack(): boolean {
  if (process.env.NEXT_PUBLIC_IS_SANDBOX === 'true' || typeof window === 'undefined' || adTagsOff()) return false
  if (!(window as any).ggAdGuard) {
    const s = document.createElement('script')
    s.text = GTM_HEAD_SNIPPET
    document.head.appendChild(s)
  }
  return !!(window as any).ggAdGuard
}

type AdEvent = { to: 'google' | 'meta'; data: any[] }
type Tracker = {
  /** Its script is running here (starts it if need be). */
  ready: () => boolean
  send: (data: any[]) => void
}

const trackers: Partial<Record<AdEvent['to'], Tracker>> = {}
let unsaved: AdEvent[] = []

function kept(): AdEvent[] {
  try {
    const list = JSON.parse(safeStorage.get(KEY) || '[]')
    return Array.isArray(list) ? [...list, ...unsaved] : unsaved
  } catch {
    return unsaved
  }
}

function keep(list: AdEvent[]) {
  unsaved = []
  if (list.length && safeStorage.set(KEY, JSON.stringify(list))) return
  safeStorage.remove(KEY)
  unsaved = list
}

export function setTracker(to: AdEvent['to'], tracker: Tracker) {
  trackers[to] = tracker
}

/** Report a conversion. Never for staff, Global Privacy Control or the sandbox. */
export function reportConversion(to: AdEvent['to'], data: any[]) {
  if (process.env.NEXT_PUBLIC_IS_SANDBOX === 'true' || typeof window === 'undefined' || isInternalVisitor()) return
  keep([...kept(), { to, data }])
  sendWaiting()
}

/** Send what waits to every tracker running on this page. */
export function sendWaiting() {
  try {
    if (!mayTrack()) return
    const list = kept()
    const now = list.filter((e) => trackers[e.to]?.ready())
    if (!now.length) return
    keep(list.filter((e) => !now.includes(e)))
    for (const e of now) trackers[e.to]!.send(e.data)
  } catch {
    // Tracking must never break the page.
  }
}

/** On every page change: stop the scripts for good in this tab once it leaves
 *  the ad pages; on an ad page, start Google and send what waits. */
export function adPageReady() {
  const w = window as any
  if ((w.ggGtm || w.fbq || w.ttq) && !isAdPage()) w.ggAdStop = 1
  w.ggAdLoaded = sendWaiting // Google's script calls it when it has loaded (gtmSnippet.ts)
  if (!mayTrack()) return
  w.ggLoadGtm?.()
  sendWaiting()
}
