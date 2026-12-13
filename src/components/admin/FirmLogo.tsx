'use client'

/**
 * A management firm's logo on Admin > Users (owner 12/13). The picture comes
 * from the admin-only route with the admin's own sign-in, never a public
 * address, and each firm's logo is fetched once per page however many of its
 * people are listed. No logo -> nothing drawn.
 */
import { useEffect, useState } from 'react'
import fetchWithAuth from '@/lib/fetchWithAuth'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'
const cache = new Map<string, Promise<string | null>>()

function load(firmId: string, v: number | null | undefined): Promise<string | null> {
  const key = `${firmId}:${v || 0}`
  let p = cache.get(key)
  if (!p) {
    p = fetchWithAuth(`${API_URL}/api/admin/firms/${firmId}/logo?v=${v || 0}`)
      .then(async r => (r.ok ? URL.createObjectURL(await r.blob()) : null))
      .catch(() => null)
    cache.set(key, p)
  }
  return p
}

export default function FirmLogo({ firmId, version, size = 20, name }: {
  firmId: string | null | undefined
  version?: number | null
  size?: number
  name?: string | null
}) {
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    if (firmId) load(firmId, version).then(u => { if (live) setSrc(u) })
    return () => { live = false }
  }, [firmId, version])
  if (!src) return null
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={name ? `${name} logo` : 'Firm logo'}
      width={size}
      height={size}
      className="rounded bg-white object-contain flex-shrink-0"
      style={{ width: size, height: size }}
    />
  )
}
