'use client'

/** Google's <noscript> install snippet, on the ad pages only (AD_PAGES). */

import { usePathname } from 'next/navigation'
import { GOOGLE_TAGS_ENABLED } from '@/lib/googleTags'
import { GTM_ID } from '@/lib/gtmSnippet'
import { AD_PAGES } from '@/lib/pageKinds'

export default function GoogleTagManagerNoScript() {
  const pathname = usePathname()
  if (!GOOGLE_TAGS_ENABLED || !AD_PAGES.includes(pathname)) return null
  return (
    <noscript>
      <iframe
        src={`https://www.googletagmanager.com/ns.html?id=${GTM_ID}`}
        height="0"
        width="0"
        style={{ display: 'none', visibility: 'hidden' }}
      />
    </noscript>
  )
}
