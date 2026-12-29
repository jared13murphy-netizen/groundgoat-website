'use client'

// Privacy requests (12/28): what staff do when someone emails "Do Not Use My
// Activity", asks for a copy of their data, or asks us to delete it. The
// server checks the admin and records who did it (Admin > Activity). On the
// person's own page, and by email on Manage Users, which also finds accounts
// that are already deleted.

import { useEffect, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Loader2, Trash2, X } from 'lucide-react'
import fetchWithAuth from '@/lib/fetchWithAuth'
import { DOWNLOAD_FIRST_BYTE_MS, fetchWithStallGuard } from '@/lib/downloadStream'
import { downloadWithRetry } from '@/lib/reportWait'
import {
  COPY_HOLDS, deleteDialog, deletedLine, exportFileName, privacyAccounts, privacyProblem, searchesLine, toolMissing,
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

// Only a read: asked again by itself when the server is restarting.
async function lookup(who: { user_id: string } | { email: string }): Promise<{ accounts: PrivacyAccount[] | null; last: Answer }> {
  let last: Answer = { ok: false, status: null, data: null }
  const got = await downloadWithRetry(async () => {
    last = await post('lookup', who)
    return { status: last.status ?? 503, value: last.ok ? privacyAccounts(last.data) : null }
  })
  return { accounts: got.value, last }
}

const BTN = 'border rounded-lg px-4 py-2 text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50'
const LOADING = <p className="text-sm text-gg-gray-400 inline-flex items-center gap-2"><Loader2 size={16} className="animate-spin" /> Loading…</p>

/** The box on one person's page. */
export default function PrivacyRequestControl({ userId, email }: { userId: string; email: string }) {
  const [acct, setAcct] = useState<PrivacyAccount | null>(null)
  const [hidden, setHidden] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    let gone = false
    void lookup({ user_id: userId }).then(({ accounts, last }) => {
      if (gone) return
      const mine = accounts?.find((a) => a.user_id === userId)
      if (mine) setAcct(mine)
      // The server does not have these tools yet: no box at all.
      else if (toolMissing(last.status, last.data?.detail)) setHidden(true)
      else setMsg(privacyProblem('lookup', last.status, last.data?.detail))
    })
    return () => { gone = true }
  }, [userId])

  if (hidden) return null

  return (
    <div className="card mb-6" data-testid="privacy-request-control">
      <h2 className="text-lg font-semibold text-white mb-1">Privacy Requests</h2>
      <p className="text-xs text-gg-gray-400 mb-4">Use only when this person asks us by email.</p>
      {acct ? <AccountControls account={acct} email={email} /> : msg ? <p className="text-sm text-gg-gray-300">{msg}</p> : LOADING}
    </div>
  )
}

/** Manage Users: a request by email, for a deleted account too. */
export function PrivacyRequestByEmail() {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [found, setFound] = useState<{ email: string; accounts: PrivacyAccount[] } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  const find = async (e: FormEvent) => {
    e.preventDefault()
    const asked = email.trim()
    if (!asked || busy) return
    setFound(null)
    setMsg(null)
    setBusy(true)
    const { accounts, last } = await lookup({ email: asked })
    if (accounts) setFound({ email: asked, accounts })
    else setMsg(privacyProblem('email', last.status, last.data?.detail))
    setBusy(false)
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`btn-fill-gray ${BTN} mb-6`} data-testid="privacy-by-email-open">Privacy request by email</button>
    )
  }

  return (
    <div className="card mb-6" data-testid="privacy-by-email">
      <div className="flex items-start justify-between gap-4">
        <h2 className="text-lg font-semibold text-white mb-1">Privacy Requests</h2>
        <button type="button" onClick={() => { setOpen(false); setFound(null); setMsg(null) }} aria-label="Close" className="text-gg-gray-400 hover:text-white"><X size={18} /></button>
      </div>
      <p className="text-xs text-gg-gray-400 mb-4">Use the email address the request came from. Deleted accounts are found too.</p>
      <form onSubmit={find} className="flex flex-col sm:flex-row gap-3">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email address"
          aria-label="Email address"
          className="w-full sm:max-w-sm bg-white border border-gray-300 rounded-lg px-3 py-2 text-gray-900 text-sm focus:border-gg-pink focus:outline-none"
          data-testid="privacy-email"
        />
        <button type="submit" disabled={busy || !email.trim()} className={`btn-fill-pink ${BTN} self-start`} data-testid="privacy-email-find">
          {busy && <Loader2 size={14} className="animate-spin" />}
          Look up
        </button>
      </form>
      {msg && <p className="text-sm text-gg-gray-300 mt-3" data-testid="privacy-email-message">{msg}</p>}
      {found?.accounts.map((a) => (
        <div key={a.user_id} className="border-t border-gg-gray-700 mt-4 pt-4" data-testid="privacy-account">
          <p className="text-sm font-semibold text-white mb-3 break-words">{a.email || found.email} · {a.deleted ? 'Deleted account' : 'Open account'}</p>
          <AccountControls account={a} email={a.email || found.email} />
        </div>
      ))}
    </div>
  )
}

function AccountControls({ account, email }: { account: PrivacyAccount; email: string }) {
  const [acct, setAcct] = useState(account)
  const [busy, setBusy] = useState<'tracking' | 'delete' | 'export' | null>(null)
  const [confirming, setConfirming] = useState<DeleteKind | null>(null)
  const [dialogError, setDialogError] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const userId = acct.user_id

  const setTracking = async (enabled: boolean) => {
    setMsg(null)
    setBusy('tracking')
    const a = await post('opt-out', { user_id: userId, enabled })
    if (a.ok) {
      const on = a.data.enabled === true
      setAcct((prev) => ({ ...prev, tracking_enabled: on }))
      setMsg(on ? 'Activity tracking is on again.' : 'Activity tracking is off. No new activity is recorded, and their past activity is no longer used.')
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
      setAcct((prev) => ({ ...prev, goat_searches: 0 }))
      setConfirming(null)
      setMsg(deletedLine(kind, a.data))
    } else {
      setDialogError(privacyProblem('delete', a.status, a.data?.detail))
    }
    setBusy(null)
  }

  const openConfirm = (kind: DeleteKind) => { setMsg(null); setDialogError(null); setConfirming(kind) }

  const dialog = confirming ? deleteDialog(confirming, acct, email) : null

  return (
    <div>
      <div className="space-y-4 text-sm">
        {!acct.deleted && (
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-white" data-testid="privacy-tracking">Activity tracking is {acct.tracking_enabled ? 'on' : 'off'}.</span>
            <button type="button" onClick={() => setTracking(!acct.tracking_enabled)} disabled={busy !== null} className={`btn-fill-gray ${BTN}`} data-testid="privacy-tracking-button">
              {busy === 'tracking' && <Loader2 size={14} className="animate-spin" />}
              {acct.tracking_enabled ? 'Turn off' : 'Turn on'}
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <span className="text-white" data-testid="privacy-copy-holds">{acct.deleted ? 'A copy of whatever we still keep: ' + COPY_HOLDS.charAt(0).toLowerCase() + COPY_HOLDS.slice(1) : COPY_HOLDS}</span>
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
          <span className="text-white">All activity records, hourly feature counts and Goat Search questions.</span>
          <button type="button" onClick={() => openConfirm('all')} disabled={busy !== null} className={`btn-fill-gray ${BTN}`} data-testid="privacy-delete-all">Delete all activity data</button>
        </div>
      </div>

      {msg && <p className="text-sm text-gg-gray-300 mt-3 break-words" data-testid="privacy-message">{msg}</p>}

      {/* On the page itself: inside a .card a fixed box covers only the card. */}
      {confirming && dialog && createPortal(
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => { if (busy === null) setConfirming(null) }}
          data-testid="privacy-delete-confirm"
        >
          <div role="dialog" aria-modal="true" aria-label={dialog.title} className="bg-gg-gray-900 border border-red-800 rounded-lg max-w-lg w-full max-h-full overflow-y-auto p-6" onClick={(e) => e.stopPropagation()}>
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
        </div>,
        document.body,
      )}
    </div>
  )
}
