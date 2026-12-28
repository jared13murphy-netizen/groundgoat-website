'use client'

// Plain banner for a firm whose last payment failed (lib/firmPayment).
// Admins get the same Manage Billing button the Subscription page has
// (POST /api/subscriptions/billing-portal); members are told to ask the admin.

import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { firmPaymentText } from '@/lib/firmPayment'
import { safeStorage } from '@/lib/safeStorage'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

export default function FirmPaymentBanner({ isAdmin }: { isAdmin: boolean }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const openBilling = async () => {
    const token = typeof window !== 'undefined' ? safeStorage.get('auth_token') : null
    if (!token || busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`${API_URL}/api/subscriptions/billing-portal`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = res.ok ? await res.json().catch(() => null) : null
      if (data && typeof data.url === 'string') { window.location.href = data.url; return }
      setError('Billing did not open.')
    } catch {
      setError('Billing did not open.')
    }
    setBusy(false)
  }

  return (
    <div className="mb-6 bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3 flex flex-wrap items-center gap-3" data-testid="firm-payment-banner">
      <p className="text-sm text-red-300 flex-1 min-w-[12rem]">{firmPaymentText(isAdmin)}</p>
      {isAdmin && (
        <button
          type="button"
          onClick={openBilling}
          disabled={busy}
          className="bg-gg-pink hover:bg-gg-pink/80 text-gg-black font-semibold py-2 px-4 rounded-lg flex items-center gap-2 text-sm disabled:opacity-50"
        >
          Manage Billing
          <ExternalLink size={14} />
        </button>
      )}
      {error && <p className="w-full text-xs text-red-400">{error}</p>}
    </div>
  )
}
