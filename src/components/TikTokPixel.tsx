'use client'

/**
 * TikTok Pixel base code — one PageView per page, including the in-app
 * navigations Next.js does without a full reload. Staff (/admin) pages are
 * not visitors, same rule as MetaPixel. See src/lib/tiktokPixel.ts.
 */

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { trackTikTokPageView } from '@/lib/tiktokPixel'

export default function TikTokPixel() {
  const pathname = usePathname()
  const lastPath = useRef<string | null>(null)

  useEffect(() => {
    if (!pathname || pathname.startsWith('/admin')) return
    // React runs effects twice in development; one view is one view.
    if (lastPath.current === pathname) return
    lastPath.current = pathname
    trackTikTokPageView()
  }, [pathname])

  return null
}
