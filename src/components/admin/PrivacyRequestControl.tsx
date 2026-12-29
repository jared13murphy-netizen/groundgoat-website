'use client'

// Privacy requests (12/28): what staff do when someone emails "Do Not Use My
// Activity", asks for a copy of their data, or asks us to delete it. The
// server checks the admin and records who did it (Admin > Activity).

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react'
import fetchWithAuth from '@/lib/fetchWithAuth'
import { DOWNLOAD_FIRST_BYTE_MS, fetchWithStallGuard } from '@/lib/downloadStream'
import { downloadWithRetry } from '@/lib/reportWait'
import {
  deleteDialog, deletedLine, exportFileName, privacyAccount, privacyProblem, searchesLine, toolMissing,
  type DeleteKind, type PrivacyAccount,
} from '@/lib/privacyRequests'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

type Tool = 'lookup' | 'opt-out' | 'delete-goat-searches' | 'delete-data' | 'export'
/** status null = no answer came back. */
type Answer = { ok: boolean; status: number | null; data: any }

// A big delete can take longer than the usual 20 s.
function ask(tool: Tool, body: object, signal?: AbortSignal): Promise<Response> {
  return fetchWithAuth(`${API_URL}/api/admin/interest/${tool}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  }, DOWNLOAD_FIRST_BYTE_MS)
}

async function post(tool: Tool, body: object): Promise<Answer> {
  try {
    const res = await ask(tool, body)
    const data = await res.json().catch(() => null)
    return { ok: res.ok && data != null, status: res.status, data }
  } catch {
    return { ok: false, status: null, data: null }
  }
}

export default function PrivacyRequestControl({ userId, email }: { userId: string; email: string }) {
  const [acct, setAcct] = useState<PrivacyAccount | null>(null)
  const [hidden, setHidden] = useState(false)
  const [busy, setBusy] = useState<'load' | 'tracking' | 'delete' | 'export' | null>('load')
  const [confirming, setConfirming] = useState<DeleteKind | null>(null)
  const [dialogError, setDialogError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    setBusy('load')
    let last: Answer = { ok: false, status: null, data: null }
    // Only a read: asked again by itself when the server is restarting.
    const got = await downloadWithRetry(async () => {
      last = await post('lookup', { user_id: userId })
      return { status: last.status ?? 503, value: last.ok ? privacyAccount(last.data, userId) : null }
    })
    if (got.value) setAcct(got.value)
    // The server does not have these tools yet: no box at all.
    else if (toolMissing(last.status, last.data?.detail)) setHidden(true)
    else setMsg(privacyProblem('lookup', last.status, last.data?.detail))
    setBusy(null)
  }, [userId])

  useEffect(() => { void load() }, [load])

  const setTracking = async (enabled: boolean) => {
    setMsg(null)
    setBusy('tracking')
    const a = await post('opt-out', { user_id: userId, enabled })
    if (a.ok) {
      const on = a.data.enabled === true
      setAcct((prev) => (prev ? { ...prev, tracking_enabled: on } : prev))
      setMsg(on ? 'Activity tracking is on again.' : 'Activity tracking is off. Their past activity is left out of every trend.')
    } else {
      setMsg(privacyProblem('opt-out', a.status, a.data?.detail))
    }
    setBusy(null)
  }

  const downloadCopy = async () => {
    setMsg(null)
    setBusy('export')
    let detail: unknown = null
    // Read as a stream with no limit on the total time while data keeps
    // coming, and asked again by itself when the connection drops.
    const got = await downloadWithRetry(async () => {
      const res = await fetchWithStallGuard((signal) => ask('export', { user_id: userId }, signal))
      if (!res.ok) {
        detail = (await res.json().catch(() => null))?.detail
        return { status: res.status, value: null }
      }
      return { status: res.status, value: await res.blob() }
    })
    if (got.value) {
      const url = URL.createObjectURL(got.value)
      const a = document.createElement('a')
      a.href = url
      a.download = exportFileName(email)
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
      setMsg(`Downloaded ${a.download}. Send this file to ${email}.`)
    } else {
      setMsg(privacyProblem('export', got.status, detail))
    }
    setBusy(null)
  }

  const deleteNow = async (kind: DeleteKind) => {
    setDialogError(null)
    setBusy('delete')
    const a = await post(kind === 'all' ? 'delete-data' : 'delete-goat-searches', { user_id: userId })
    if (a.ok) {
      setAcct((prev) => (prev ? { ...prev, goat_searches: 0 } : prev))
      setConfirming(null)
      setMsg(deletedLine(kind, a.data))
    } else {
      setDialogError(privacyProblem('delete', a.status, a.data?.detail))
    }
    setBusy(null)
  }

  const openConfirm = (kind: DeleteKind) => { setMsg(null); setDialogError(null); setConfirming(kind) }

  if (hidden) return null

  const BTN = 'border rounded-lg px-4 py-2 text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50'
  const dialog = confirming && acct ? deleteDialog(confirming, acct, email) : null

  return (
    <div className="card mb-6" data-testid="privacy-request-control">
      <h2 className="text-lg font-semibold text-white mb-1">Privacy Requests</h2>
      <p className="text-xs text-gg-gray-400 mb-4">Use only when this person asks us by email.</p>

      {busy === 'load' && (
        <p className="text-sm text-gg-gray-400 inline-flex items-center gap-2"><Loader2 size={16} className="animate-spin" /> Loading…</p>
      )}

      {acct && (
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-white" data-testid="privacy-tracking">Activity tracking is {acct.tracking_enabled ? 'on' : 'off'}.</span>
            <button type="button" onClick={() => setTracking(!acct.tracking_enabled)} disabled={busy !== null} className={`btn-fill-gray ${BTN}`} data-testid="privacy-tracking-button">
              {busy === 'tracking' && <Loader2 size={14} className="animate-spin" />}
              {acct.tracking_enabled ? 'Turn off' : 'Turn on'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="text-white">A copy of their account details, activity and Goat Search questions.</span>
            <button type="button" onClick={downloadCopy} disabled={busy !== null} className={`btn-fill-gray ${BTN}`} data-testid="privacy-export-button">
              {busy === 'export' && <Loader2 size={14} className="animate-spin" />}
              {busy === 'export' ? 'Making the copy…' : 'Download a copy'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="text-white" data-testid="privacy-searches">{searchesLine(acct.goat_searches)}</span>
            {acct.goat_searches > 0 && (
              <button type="button" onClick={() => openConfirm('searches')} disabled={busy !== null} className={`btn-fill-gray ${BTN}`} data-testid="privacy-delete-searches">Delete Goat Search questions only</button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="text-white">All activity records and Goat Search questions.</span>
            <button type="button" onClick={() => openConfirm('all')} disabled={busy !== null} className={`btn-fill-gray ${BTN}`} data-testid="privacy-delete-all">Delete all activity data</button>
          </div>
        </div>
      )}

      {msg && <p className="text-sm text-gg-gray-300 mt-3" data-testid="privacy-message">{msg}</p>}

      {confirming && dialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => { if (busy === null) setConfirming(null) }}
          data-testid="privacy-delete-confirm"
        >
          <div role="dialog" aria-modal="true" aria-label={dialog.title} className="bg-gg-gray-900 border border-red-800 rounded-lg max-w-lg w-full p-6" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-3">
              <AlertTriangle className="text-red-400" size={22} />
              <h3 className="text-lg font-bold text-white">{dialog.title}</h3>
            </div>
            <p className="text-sm text-gg-gray-300 mb-4 break-words">{dialog.what}</p>
            <ul className="text-xs text-gg-gray-400 list-disc pl-5 mb-5 space-y-1">
              {dialog.notes.map((n) => <li key={n}>{n}</li>)}
            </ul>
            {dialogError && <div className="text-sm text-red-400 mb-3">{dialogError}</div>}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConfirming(null)} disabled={busy !== null} className="px-4 py-2 rounded text-sm font-medium border disabled:opacity-50 btn-fill-gray">Cancel</button>
              <button type="button" onClick={() => deleteNow(confirming)} disabled={busy !== null} className="inline-flex items-center gap-2 px-4 py-2 rounded text-sm font-semibold bg-red-600 text-white hover:bg-red-700 disabled:opacity-50">
                {busy === 'delete' ? <Loader2 className="animate-spin" size={16} /> : <Trash2 size={16} />}
                {busy === 'delete' ? 'Deleting…' : dialog.button}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
