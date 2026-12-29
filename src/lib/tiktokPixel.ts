/**
 * TikTok Pixel — ad campaigns (owner 2026-12-29).
 *
 * PageView only, on TIKTOK_PAGES (internalVisitor.ts: marketing, sign-in, sign-up),
 * and otherwise under the same rules as the Meta Pixel (metaPixel.ts): off on the sandbox site, for Ground Goat staff, on
 * /admin, on pages with a secret in the address and for browsers sending
 * Global Privacy Control. adGuard.ts decides what TikTok's own script may send.
 *
 * ensureTtq() is TikTok's standard base snippet, typed: it creates the ttq
 * queue and loads events.js once, so a call made before the script finishes
 * downloading is queued, not lost.
 */

// Never for staff or on a page with a secret in its address — see internalVisitor.ts.
import { tikTokOff } from '@/lib/internalVisitor'

export const TIKTOK_PIXEL_ID = 'DCPFLAJC77U2DH3IAIJ0'

const IS_SANDBOX = process.env.NEXT_PUBLIC_IS_SANDBOX === 'true'

const METHODS = ['page', 'track', 'identify', 'instances', 'debug', 'on', 'off', 'once', 'ready', 'alias', 'group',
  'enableCookie', 'disableCookie', 'holdConsent', 'revokeConsent', 'grantConsent']

declare global {
  interface Window {
    TiktokAnalyticsObject?: string
    ttq?: any
  }
}

function ensureTtq(): any {
  if (IS_SANDBOX || typeof window === 'undefined' || tikTokOff()) return null
  if (!window.ttq) {
    window.TiktokAnalyticsObject = 'ttq'
    const ttq: any = (window.ttq = [])
    ttq.methods = METHODS
    ttq.setAndDefer = (target: any, m: string) => { target[m] = (...args: unknown[]) => { target.push([m, ...args]) } }
    for (const m of METHODS) ttq.setAndDefer(ttq, m)
    ttq.instance = (id: string) => {
      const inst = ttq._i[id] || []
      for (const m of METHODS) ttq.setAndDefer(inst, m)
      return inst
    }
    ttq.load = (id: string, options?: Record<string, unknown>) => {
      const url = 'https://analytics.tiktok.com/i18n/pixel/events.js'
      ttq._i = ttq._i || {}
      ttq._i[id] = []
      ttq._i[id]._u = url
      ttq._t = ttq._t || {}
      ttq._t[id] = +new Date()
      ttq._o = ttq._o || {}
      ttq._o[id] = options || {}
      const s = document.createElement('script')
      s.async = true
      s.src = `${url}?sdkid=${id}&lib=ttq`
      document.head.appendChild(s)
    }
    // One page view per page, sent by <TikTokPixel />, not one per address change.
    ttq.load(TIKTOK_PIXEL_ID, { historyObserver: false })
  }
  return window.ttq
}

export function trackTikTokPageView() {
  try {
    ensureTtq()?.page()
  } catch {
    // Tracking must never break the page.
  }
}
