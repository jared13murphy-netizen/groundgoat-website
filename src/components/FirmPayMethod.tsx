'use client'

// Firm admin: how the firm pays, and a switch to bank account (ACH) or back
// to card (backend firm_bank, owner 12/21). Stripe's page collects the bank
// account and the debit authorization; nothing is charged there.

import { useEffect, useState } from 'react'
import { Landmark } from 'lucide-react'
import fetchWithAuth from '@/lib/fetchWithAuth'
import {
  readPayMethod, payMethodText, switchTarget, switchLabel, returnMessage, BANK_WAITING_TEXT, type FirmPayMethod as PM,
} from '@/lib/firmPayMethod'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

export default function FirmPayMethod() {
  const [pm, setPm] = useState<PM | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [available, setAvailable] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setNote(returnMessage(new URLSearchParams(window.location.search).get('payment_method')))
    }
    let gone = false
    fetchWithAuth(`${API_URL}/api/firms/payment-method`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (!gone) { const p = readPayMethod(d); setPm(p); setAvailable(p !== null); setLoaded(true) } })
      .catch(() => { if (!gone) setLoaded(true) })
    return () => { gone = true }
  }, [])

  const openSetup = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetchWithAuth(`${API_URL}/api/firms/payment-method/setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: switchTarget(pm) }),
      })
      const data = await res.json().catch(() => null)
      if (res.ok && data && typeof data.url === 'string') { window.location.href = data.url; return }
      setError((data && typeof data.detail === 'string' && data.detail) || 'Unable to open the payment page. Try again.')
    } catch {
      setError('Unable to open the payment page. Try again.')
    }
    setBusy(false)
  }

  // No plan billed by Ground Goat (or Stripe unreachable): nothing to show.
  if (!loaded || !available) return null
  return (
    <div className="mb-6 bg-gg-gray-900 border border-gg-gray-700 rounded-xl px-4 py-3 flex flex-wrap items-center gap-3" data-testid="firm-pay-method">
      <p className="text-sm text-gg-gray-300 flex-1 min-w-[12rem]">{payMethodText(pm)}</p>
      <button type="button" onClick={() => void openSetup()} disabled={busy}
        className="btn-primary flex shrink-0 items-center gap-2 whitespace-nowrap text-sm disabled:opacity-50">
        <Landmark size={16} />
        {switchLabel(pm)}
      </button>
      {pm?.bankWaiting && <p className="w-full text-xs text-gg-gray-400">{BANK_WAITING_TEXT}</p>}
      {note && <p className="w-full text-xs text-gg-gray-400">{note}</p>}
      {error && <p className="w-full text-xs text-red-400">{error}</p>}
    </div>
  )
}
