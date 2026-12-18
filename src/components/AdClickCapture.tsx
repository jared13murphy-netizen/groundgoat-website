'use client'

/**
 * Keeps the Google Ads click id (gclid / gbraid / wbraid) a visitor arrived
 * with, so sign-up can send it to the backend for conversion matching
 * (src/lib/googleTags.ts → captureAdClick / adClickForSignup), and the
 * first-touch source (src/lib/firstTouch.ts) for the Command Center.
 */

import { useEffect } from 'react'
import { captureAdClick } from '@/lib/googleTags'
import { captureFirstTouch } from '@/lib/firstTouch'
import { isShortLink } from '@/lib/campaignLinks'

export default function AdClickCapture() {
  useEffect(() => {
    captureAdClick()
    // Where the visitor first came from (Command Center ads by platform).
    // A campaign short link stores its own, with the campaign tag
    // (ShortLinkRedirect) — the bare short link would lose it.
    if (isShortLink(window.location.pathname)) return
    captureFirstTouch(null, window.location.search, document.referrer, window.location.hostname)
  }, [])
  return null
}
