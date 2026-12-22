'use client'

// Firm admin: an optional BACKUP bank account (backend firm_backup, owner
// 12/21). If the main payment method is declined on a bill, that same bill
// is paid from this account, never a second charge. Kept apart from the
// main payment method box above it.

import { useEffect, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import fetchWithAuth from '@/lib/fetchWithAuth'
import {
  readBackup, backupText, backupButton, backupReturnMessage, BACKUP_TITLE, BACKUP_WAITING_TEXT, REMOVE_CONFIRM,
  type FirmBackup,
} from '@/lib/firmBackupPayMethod'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

export default function FirmBackupPayMethod() {
  const [b, setB] = useState<FirmBackup | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setNote(backupReturnMessage(new URLSearchParams(window.location.search).get('backup')))
    }
    let gone = false
    fetchWithAuth(`${API_URL}/api/firms/payment-method`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (!gone) { setB(readBackup(d)); setLoaded(true) } })
      .catch(() => { if (!gone) setLoaded(true) })
    return () => { gone = true }
  }, [])

  const openSetup = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetchWithAuth(`${API_URL}/api/firms/backup-payment-method/setup`, { method: 'POST' })
      const data = await res.json().catch(() => null)
      if (res.ok && data && typeof data.url === 'string') { window.location.href = data.url; return }
      setError((data && typeof data.detail === 'string' && data.detail) || 'Unable to open the bank page. Try again.')
    } catch {
      setError('Unable to open the bank page. Try again.')
    }
    setBusy(false)
  }

  const remove = async () => {
    if (busy || !window.confirm(REMOVE_CONFIRM)) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetchWithAuth(`${API_URL}/api/firms/backup-payment-method`, { method: 'DELETE' })
      if (res.ok) { setB({ has: false, last4: null, waiting: false }); setNote('Backup removed.') }
      else setError('Unable to remove the backup. Nothing was changed. Try again.')
    } catch {
      setError('Unable to remove the backup. Nothing was changed. Try again.')
    }
    setBusy(false)
  }

  // No plan billed by Ground Goat (or Stripe unreachable): nothing to show.
  if (!loaded || !b) return null
  return (
    <div className="mb-6 bg-gg-gray-900 border border-gg-gray-700 rounded-xl px-4 py-3 flex flex-wrap items-center gap-3" data-testid="firm-backup-pay-method">
      <div className="flex-1 min-w-[12rem]">
        <p className="text-sm font-semibold text-white">{BACKUP_TITLE}</p>
        <p className="text-sm text-gg-gray-300">{backupText(b)}</p>
      </div>
      <button type="button" onClick={() => void openSetup()} disabled={busy}
        className="btn-primary flex shrink-0 items-center gap-2 whitespace-nowrap text-sm disabled:opacity-50">
        <ShieldCheck size={16} />
        {backupButton(b)}
      </button>
      {b.has && (
        <button type="button" onClick={() => void remove()} disabled={busy}
          className="btn-secondary shrink-0 whitespace-nowrap text-sm disabled:opacity-50">
          Remove
        </button>
      )}
      {b.waiting && <p className="w-full text-xs text-gg-gray-400">{BACKUP_WAITING_TEXT}</p>}
      {note && <p className="w-full text-xs text-gg-gray-400">{note}</p>}
      {error && <p className="w-full text-xs text-red-400">{error}</p>}
    </div>
  )
}
