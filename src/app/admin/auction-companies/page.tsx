'use client'

/**
 * Auction company analysis (owner, Cody and Brandt only). Same admin gate as
 * the other admin pages; the backend answers 403 to anyone else and the
 * component shows that message.
 */
import React, { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import fetchWithAuth from '@/lib/fetchWithAuth'
import AuctionCompanyAnalysis from '@/components/admin/acq/AuctionCompanyAnalysis'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://api.groundgoat.com'

export default function AuctionCompaniesPage() {
  const router = useRouter()
  const [authorised, setAuthorised] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetchWithAuth(`${API_URL}/api/auth/me`)
      .then(r => (r.ok ? r.json() : null))
      .then(u => {
        if (cancelled) return
        if (!u || u.account_type !== 'groundgoat_admin') { router.replace('/signin'); return }
        setAuthorised(true)
      })
      .catch(() => router.replace('/signin'))
    return () => { cancelled = true }
  }, [router])

  if (!authorised) return null
  return <AuctionCompanyAnalysis />
}
