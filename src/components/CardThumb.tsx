'use client'

// The card thumbnail for a tract or parcel on a report card (owner
// 2026-10-29: back, and it must load within a second). One request to
// /api/card-image/{kind}/{id}: a 302 to the saved CDN image when one
// exists, otherwise the API renders it inline (~0.3-0.7 s measured) and
// saves it for next time. Hidden until it has loaded; hidden for good if
// there is no boundary to draw (404).

import { sameOrigin } from '@/lib/apiRouteInstall'
import { useEffect, useRef, useState } from 'react'
import { requestSlot } from '@/lib/requestSlots'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

interface Props {
  kind: 'tract' | 'parcel' | 'saved'
  id: string | null | undefined
  size?: number
  className?: string
}

export default function CardThumb({ kind, id, size = 72, className = '' }: Props) {
  const [ok, setOk] = useState(false)
  // The image request waits for a free row slot (requestSlots.ts, 12/14): a
  // report with many new parcel cards renders them a few at a time instead
  // of all at once. The slot is held until the image loads or fails.
  const [src, setSrc] = useState<string | null>(null)
  const releaseRef = useRef<(() => void) | null>(null)
  useEffect(() => {
    setOk(false)
    setSrc(null)
    if (!id) return
    const url = sameOrigin(`${API_URL}/api/card-image/${kind}/${encodeURIComponent(id)}`)
    const slot = requestSlot()
    let live = true
    slot.ready.then((release) => {
      if (!live) { release(); return }
      releaseRef.current = release
      setSrc(url)
    })
    return () => {
      live = false
      releaseRef.current = null
      slot.cancel()
    }
  }, [kind, id])
  const done = () => {
    const r = releaseRef.current
    releaseRef.current = null
    r?.()
  }
  if (!id || !src) return null
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      onLoad={() => { done(); setOk(true) }}
      onError={() => { done(); setOk(false) }}
      className={`rounded-lg object-cover shrink-0 border border-white/10 bg-black/40 ${className}`}
      style={{ width: size, height: size, display: ok ? 'block' : 'none' }}
    />
  )
}
