'use client'

// Privacy requests (12/28): what staff do when someone emails "Do Not Use My
// Activity" or asks us to delete their Goat Search questions. The server
// checks the admin and records who did it (Admin > Activity).

import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import fetchWithAuth from '@/lib/fetchWithAuth'
import { deleteWarning, privacyAccount, searchesLine, type PrivacyAccount } from '@/lib/privacyRequests'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

async function post(tool: 'lookup' | 'opt-out' | 'delete-goat-searches', body: object): Promise<any> {
  const res = await fetchWithAuth(`${API_URL}/api/admin/interest/${tool}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : `HTTP ${res.status}`)
  return data
}

export default function PrivacyRequestControl({ userId, email }: { userId: string; email: string }) {
  const [acct, setAcct] = useState<PrivacyAccount | null>(null)
  const [busy, setBusy] = useState<'load' | 'tracking' | 'delete' | null>('load')
  const [confirming, setConfirming] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    setBusy('load')
    try {
      const a = privacyAccount(await post('lookup', { user_id: userId }), userId)
      setAcct(a)
      if (!a) setMsg('Could not read this account.')
    } catch (e: any) {
      setAcct(null)
      setMsg(`Could not load: ${e.message || e}`)
    } finally {
      setBusy(null)
    }
  }, [userId])

  useEffect(() => { void load() }, [load])

  const setTracking = async (enabled: boolean) => {
    setMsg(null)
    setBusy('tracking')
    try {
      const d = await post('opt-out', { user_id: userId, enabled })
      setAcct((prev) => (prev ? { ...prev, tracking_enabled: d.enabled } : prev))
      setMsg(d.enabled ? 'Activity tracking is on again.' : 'Activity tracking is off. Their past activity is left out of every trend.')
    } catch (e: any) {
      setMsg(`Not saved: ${e.message || e}`)
    } finally {
      setBusy(null)
    }
  }

  const deleteSearches = async () => {
    setMsg(null)
    setBusy('delete')
    try {
      const d = await post('delete-goat-searches', { user_id: userId })
      setAcct((prev) => (prev ? { ...prev, goat_searches: 0 } : prev))
      setConfirming(false)
      setMsg(`Deleted ${d.deleted}.`)
    } catch (e: any) {
      setMsg(`Not deleted: ${e.message || e}`)
    } finally {
      setBusy(null)
    }
  }

  const BTN = 'border rounded-lg px-4 py-2 text-sm font-semibold inline-flex items-center gap-2'

  return (
    <div data-testid="privacy-request-control">
      <h2 className="text-lg font-semibold text-white mb-1">Privacy Requests</h2>
      <p className="text-xs text-gg-gray-400 mb-4">Use only when this person asks us by email.</p>

      {busy === 'load' && <Loader2 size={16} className="animate-spin text-gg-gray-400" />}

      {acct && (
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-white" data-testid="privacy-tracking">Activity tracking is {acct.tracking_enabled ? 'on' : 'off'}.</span>
            <button type="button" onClick={() => setTracking(!acct.tracking_enabled)} disabled={busy !== null} className={`btn-fill-gray ${BTN}`} data-testid="privacy-tracking-button">
              {busy === 'tracking' && <Loader2 size={14} className="animate-spin" />}
              {acct.tracking_enabled ? 'Turn off' : 'Turn on'}
            </button>
          </div>

          {confirming ? (
            <div className="flex flex-wrap items-center gap-3" data-testid="privacy-delete-confirm">
              <span className="text-white">{deleteWarning(acct.goat_searches, email)}</span>
              <button type="button" onClick={deleteSearches} disabled={busy !== null} className={`btn-fill-pink ${BTN}`}>
                {busy === 'delete' && <Loader2 size={14} className="animate-spin" />}
                Yes, delete
              </button>
              <button type="button" onClick={() => setConfirming(false)} disabled={busy !== null} className={`btn-fill-gray ${BTN}`}>Cancel</button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-white" data-testid="privacy-searches">{searchesLine(acct.goat_searches)}</span>
              {acct.goat_searches > 0 && (
                <button type="button" onClick={() => { setMsg(null); setConfirming(true) }} disabled={busy !== null} className={`btn-fill-gray ${BTN}`}>Delete questions</button>
              )}
            </div>
          )}
        </div>
      )}

      {msg && <p className="text-sm text-gg-gray-300 mt-3">{msg}</p>}
    </div>
  )
}
