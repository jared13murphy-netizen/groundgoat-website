'use client'

// Free account (owner 12/17): make a person a FREE Basic or Premium account —
// every state, no card, no end date unless one is set. Used on the Manage
// Users list (expanded row) and on the user detail page, next to the access
// override. The server never cancels a paid plan the person still has, so
// its `still_billed` sentences are shown in solid amber whenever a free
// account is in effect and a paid plan still renews — on page load (the
// parent merges GET /api/admin/free-accounts into `current`) and after a save.

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import fetchWithAuth from '@/lib/fetchWithAuth'
import { billDate } from '@/lib/billDate'
import {
  FREE_TIER_OPTIONS,
  freeAccountBlockedReason,
  freeAccountRequest,
  freeTierName,
  showStillBilled,
  stillBilledFields,
  type FreeAccountFields,
  type FreeTier,
} from '@/lib/freeAccount'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

const INPUT = 'w-full bg-white border border-gray-300 rounded-lg px-3 py-2 text-gray-900 text-sm focus:border-gg-pink focus:outline-none'

export default function FreeAccountControl({
  userId,
  accountType,
  isSelf,
  current,
  onChange,
}: {
  userId: string
  accountType: string | null | undefined
  isSelf: boolean
  current: FreeAccountFields
  onChange: (next: FreeAccountFields) => void
}) {
  const granted = current.free_account === 'basic_state' || current.free_account === 'premium_state'
    ? (current.free_account as FreeTier) : null
  const [tier, setTier] = useState<string>(granted || 'premium_state')
  const [reason, setReason] = useState(current.free_account_reason || '')
  const [endDate, setEndDate] = useState(current.free_account_expires_at ? String(current.free_account_expires_at).slice(0, 10) : '')
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const blocked = freeAccountBlockedReason(accountType, isSelf)

  const save = async () => {
    setMsg(null)
    const req = freeAccountRequest(tier, reason, endDate)
    if ('error' in req) { setMsg(req.error); return }
    setBusy('save')
    try {
      const res = await fetchWithAuth(`${API_URL}/api/admin/users/${userId}/free-account`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req.body),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : `HTTP ${res.status}`)
      onChange({
        free_account: data.free_account ?? req.body.tier,
        free_account_active: data.free_account_active ?? true,
        free_account_reason: data.free_account_reason ?? req.body.reason,
        free_account_expires_at: data.free_account_expires_at ?? req.body.expires_at ?? null,
        ...stillBilledFields(data),
      })
      setMsg(`Saved. This is now a free ${freeTierName(req.body.tier)} account for every state.`)
    } catch (e: any) {
      setMsg(`Not saved: ${e.message || e}`)
    } finally {
      setBusy(null)
    }
  }

  const remove = async () => {
    setMsg(null)
    setBusy('remove')
    try {
      const res = await fetchWithAuth(`${API_URL}/api/admin/users/${userId}/free-account`, { method: 'DELETE' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : `HTTP ${res.status}`)
      onChange({ free_account: null, free_account_active: false, free_account_reason: null, free_account_expires_at: null,
        still_billed: [], still_billed_platforms: [] })
      setReason('')
      setEndDate('')
      setMsg('Free account removed. They go back to whatever they pay for.')
    } catch (e: any) {
      setMsg(`Not removed: ${e.message || e}`)
    } finally {
      setBusy(null)
    }
  }

  const ends = billDate(current.free_account_expires_at)

  return (
    <div data-testid="free-account-control">
      <h3 className="text-base font-semibold text-white mb-1">Free account</h3>
      <p className="text-xs text-gg-gray-400 mb-3">
        Basic or Premium for every state, with no card and nothing billed. A plan they already pay for keeps billing until it is cancelled.
      </p>

      {granted && (
        <p className="text-sm mb-3" data-testid="free-account-current">
          <span className="text-gg-gray-400">Now: </span>
          <span className="text-white font-medium">Free {freeTierName(granted)}, every state</span>
          <span className="text-gg-gray-400">{ends ? `, until ${ends}` : ', no end date'}</span>
          {current.free_account_active === false && <span className="ml-2 text-amber-400">(ended, no longer applied)</span>}
          {current.free_account_reason && <span className="block text-xs text-gg-gray-500 mt-0.5">Reason: {current.free_account_reason}</span>}
        </p>
      )}

      {blocked ? (
        <p className="text-sm text-gg-gray-400">{blocked}</p>
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <label className="block text-xs text-gg-gray-400 mb-1">Plan</label>
              <select value={tier} onChange={(e) => setTier(e.target.value)} className={INPUT} data-testid="free-account-tier">
                {FREE_TIER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs text-gg-gray-400 mb-1">Reason (required)</label>
              <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. partner, giveaway winner" className={INPUT} data-testid="free-account-reason" />
            </div>
            <div>
              <label className="block text-xs text-gg-gray-400 mb-1">End date (optional, blank = no end date)</label>
              <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={INPUT} data-testid="free-account-end" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 mt-3">
            <button type="button" onClick={save} disabled={busy !== null} className="btn-fill-pink border rounded-lg px-4 py-2 text-sm font-semibold inline-flex items-center gap-2" data-testid="free-account-save">
              {busy === 'save' && <Loader2 size={14} className="animate-spin" />}
              {granted ? 'Save free account' : 'Make free account'}
            </button>
            {granted && (
              <button type="button" onClick={remove} disabled={busy !== null} className="btn-fill-gray border rounded-lg px-4 py-2 text-sm font-semibold inline-flex items-center gap-2" data-testid="free-account-remove">
                {busy === 'remove' && <Loader2 size={14} className="animate-spin" />}
                Remove free account
              </button>
            )}
            {msg && <span className="text-sm text-gg-gray-300">{msg}</span>}
          </div>
        </>
      )}

      {showStillBilled(current) && (
        <div className="mt-3 rounded-lg p-3 text-sm font-medium" style={{ backgroundColor: '#F59E0B', color: '#111' }} data-testid="free-account-still-billed">
          {(current.still_billed || []).map((s, i) => <p key={i}>{s}</p>)}
          <p className="mt-1 font-normal">It keeps billing until it is cancelled.</p>
        </div>
      )}
    </div>
  )
}
