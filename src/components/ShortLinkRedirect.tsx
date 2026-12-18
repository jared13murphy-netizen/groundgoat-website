'use client'

/**
 * Campaign short link (/agents, /lenders — owner 12/18): sends the visitor
 * straight on to the landing page with the campaign's utm tags
 * (src/lib/campaignLinks.ts). Shows only a small pink spinner on black.
 */

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { shortLinkTarget } from '@/lib/campaignLinks'
import { captureFirstTouch } from '@/lib/firstTouch'

export default function ShortLinkRedirect() {
  const router = useRouter()

  useEffect(() => {
    const to = shortLinkTarget(window.location.pathname, window.location.search, document.referrer) || '/'
    // Remember the campaign as this visitor's first touch now, so the
    // sign-up carries it (AdClickCapture skips the short link itself).
    captureFirstTouch(null, to.split('?')[1] || '', document.referrer, window.location.hostname)
    router.replace(to)
  }, [router])

  return (
    <div className="min-h-screen bg-gg-black flex items-center justify-center">
      <div className="w-8 h-8 border-2 border-gg-pink border-t-transparent rounded-full animate-spin" />
    </div>
  )
}
