/**
 * Conversions waiting to be reported (owner 2026-12-29).
 *
 * The ad scripts run only on a few pages (AD_PAGES in internalVisitor.ts), but
 * a sign-up can finish on another one, such as the emailed sign-in link. So
 * every conversion is written down first, kept across page loads, and sent on
 * the first page where its script may run: at once when that is this page. It
 * is crossed off only when the script has taken it, so leaving the page too
 * early does not lose it. Kept in memory when the browser refuses storage.
 */
import { adTagsOff, isAdPage, isInternalVisitor } from '@/lib/internalVisitor'
import { safeStorage } from '@/lib/safeStorage'

const KEY = 'gg_ad_events'

type AdEvent = { id: string; to: 'google' | 'meta'; data: any[] }
/** Hands one conversion to its script and calls `taken` once the script has
 *  it. False: the script is not ready, ask again. */
type Sender = (data: any[], taken: () => void) => boolean

const senders: Partial<Record<AdEvent['to'], Sender>> = {}
const handedOver = new Set<string>() // in this page load
let unsaved: AdEvent[] = []

function saved(): AdEvent[] {
  try {
    const list = JSON.parse(safeStorage.get(KEY) || '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function crossOff(id: string) {
  unsaved = unsaved.filter((e) => e.id !== id)
  safeStorage.set(KEY, JSON.stringify(saved().filter((e) => e.id !== id)))
}

export function setAdSender(to: AdEvent['to'], send: Sender) {
  senders[to] = send
}

/** Record a conversion. Never for staff, Global Privacy Control or the sandbox. */
export function reportConversion(to: AdEvent['to'], data: any[], id = `${Date.now()}-${Math.random()}`) {
  if (process.env.NEXT_PUBLIC_IS_SANDBOX === 'true' || typeof window === 'undefined' || isInternalVisitor()) return
  const event = { id: `${to}:${id}`, to, data }
  if (!safeStorage.set(KEY, JSON.stringify([...saved(), event]))) unsaved.push(event)
  sendWaiting()
}

/** Send what waits, if this page may. */
export function sendWaiting() {
  if (typeof window === 'undefined' || adTagsOff()) return
  for (const { id, to, data } of [...saved(), ...unsaved]) {
    if (handedOver.has(id)) continue
    try {
      if (senders[to]?.(data, () => crossOff(id))) handedOver.add(id)
    } catch {
      // Tracking must never break the page.
    }
  }
}

/** On every page change: stop the scripts for good in this tab once it leaves
 *  the ad pages; on an ad page, start Google and send what waits. */
export function adPageReady() {
  const w = window as any
  if ((w.ggGtm || w.fbq || w.ttq) && !isAdPage()) w.ggAdStop = 1
  if (adTagsOff()) return
  w.ggLoadGtm?.()
  sendWaiting()
}
