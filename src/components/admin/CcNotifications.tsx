'use client'

/**
 * Command Center notification center: a bell in the header with a count, and a
 * drop-down panel listing things only the owner can decide. First kind:
 * someone signed up with an @groundgoat.com address and is waiting to be made
 * staff. Owner-only: the backend answers 403 for everyone else and the bell
 * then stays hidden.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Bell } from 'lucide-react'
import fetchWithAuth from '@/lib/fetchWithAuth'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://api.groundgoat.com'
const BASE = `${API_URL}/api/admin/command-center/notifications`
const POLL_MS = 30 * 1000

type Item = {
  id: number
  kind: string
  created_at: string | null
  name: string
  email: string | null
  verified: boolean
  account_gone: boolean
  can_approve: boolean
  already_staff: boolean
}

const CSS = `
.cc-nt{position:relative;display:inline-flex;margin-left:auto}
.v7 .cc-nt+.v-fspage{margin-left:0}
.v7 .cc-nt+.v-clock{margin-left:1em}
.cc-nt *{box-sizing:border-box}
.cc-nt-bell{position:relative;display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border:0;border-radius:999px;background:#E4E4E7;color:#111;cursor:pointer}
.cc-nt-bell:hover{background:#fff}
.cc-nt-bell:focus-visible{outline:2px solid #EC4899;outline-offset:2px}
.cc-nt-badge{position:absolute;top:-4px;right:-4px;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:#EC4899;color:#fff;font-size:11px;font-weight:800;line-height:18px;text-align:center}
.cc-nt-panel{position:absolute;top:calc(100% + 10px);right:0;z-index:800;width:380px;max-width:92vw;max-height:70vh;display:flex;flex-direction:column;background:#18181B;color:#fff;border:1px solid #3F3F46;border-radius:16px;box-shadow:0 18px 50px rgba(0,0,0,.6);font-size:14px;line-height:1.4;overflow:hidden}
.cc-nt-head{padding:14px 16px 10px;font-size:16px;font-weight:800}
.cc-nt-list{overflow-y:auto;padding:0 12px;display:flex;flex-direction:column;gap:10px}
.cc-nt-empty{padding:6px 4px 14px;color:#A1A1AA}
.cc-nt-item{background:#27272A;border-radius:12px;padding:12px}
.cc-nt-kind{font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#F9A8D4}
.cc-nt-name{font-size:15px;font-weight:700;margin-top:2px;overflow-wrap:anywhere}
.cc-nt-sub{color:#D4D4D8;font-size:13px;overflow-wrap:anywhere}
.cc-nt-tag{display:inline-block;margin-top:6px;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:700}
.cc-nt-tag.ok{background:#16A34A;color:#fff}
.cc-nt-tag.no{background:#52525B;color:#fff}
.cc-nt-why{margin-top:6px;font-size:12.5px;color:#D4D4D8}
.cc-nt-err{margin-top:6px;font-size:12.5px;font-weight:600;color:#FCA5A5}
.cc-nt-row{display:flex;gap:8px;margin-top:10px}
.cc-nt-btn{flex:1;border:0;border-radius:10px;padding:9px 10px;font:inherit;font-size:14px;font-weight:700;cursor:pointer}
.cc-nt-btn.pri{background:#EC4899;color:#fff}
.cc-nt-btn.sec{background:#E4E4E7;color:#111}
.cc-nt-btn:disabled{opacity:.45;cursor:default}
.cc-nt-close{align-self:center;margin:8px 0 10px;border:0;background:transparent;color:#fff;font:inherit;font-size:14px;font-weight:600;padding:6px 14px;cursor:pointer}
.cc-nt-close:hover{text-decoration:underline}
`

function when(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) // num-ok: timestamp
}

function whyNot(it: Item): string {
  if (it.account_gone) return 'This account was deleted. Deny to clear it.'
  if (it.already_staff) return 'Already a staff account. Approve to clear it.'
  if (!it.verified) return "They haven't entered their email code yet. You can approve once they do."
  return "This account can't be made staff here."
}

export default function CcNotifications() {
  const [allowed, setAllowed] = useState(false)
  const [items, setItems] = useState<Item[]>([])
  const [open, setOpen] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const [errs, setErrs] = useState<Record<number, string>>({})
  const wrap = useRef<HTMLDivElement>(null)
  const stopped = useRef(false)

  const load = useCallback(async () => {
    if (stopped.current) return
    try {
      const r = await fetchWithAuth(BASE)
      if (r.status === 401 || r.status === 403) { stopped.current = true; setAllowed(false); return }
      if (!r.ok) return
      const j = await r.json()
      setAllowed(true)
      setItems(Array.isArray(j.items) ? j.items : [])
    } catch { /* keep what we have; next poll retries */ }
  }, [])

  useEffect(() => {
    void load()
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load() }, POLL_MS)
    const onVis = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', onVis)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis) }
  }, [load])

  // Click outside or Esc closes.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey) }
  }, [open])

  const act = useCallback(async (id: number, what: 'approve' | 'deny') => {
    setBusyId(id)
    setErrs(e => { const n = { ...e }; delete n[id]; return n })
    try {
      const r = await fetchWithAuth(`${BASE}/${id}/${what}`, { method: 'POST' })
      if (!r.ok) {
        const j = await r.json().catch(() => ({} as any))
        const msg = typeof j?.detail === 'string' ? j.detail : 'That did not go through. Please try again.'
        setErrs(e => ({ ...e, [id]: msg }))
      }
    } catch {
      setErrs(e => ({ ...e, [id]: 'That did not go through. Please try again.' }))
    }
    setConfirmId(null)
    setBusyId(null)
    void load()
  }, [load])

  if (!allowed) return null
  const count = items.length

  return (
    <div className="cc-nt" ref={wrap}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <button type="button" className="cc-nt-bell" onClick={() => { setOpen(o => !o); void load() }}
        aria-expanded={open} aria-label={count ? `Notifications, ${count} waiting` : 'Notifications'}
        title="Notifications">
        <Bell size={18} />
        {count > 0 && <span className="cc-nt-badge">{count > 99 ? '99+' : count}</span>}
      </button>

      {open && (
        <div className="cc-nt-panel" role="dialog" aria-label="Notifications">
          <div className="cc-nt-head">Notifications</div>
          <div className="cc-nt-list">
            {count === 0 && <div className="cc-nt-empty">Nothing is waiting for you.</div>}
            {items.map(it => {
              const busy = busyId === it.id
              const confirming = confirmId === it.id
              const canApprove = it.can_approve || it.already_staff
              return (
                <div key={it.id} className="cc-nt-item">
                  <div className="cc-nt-kind">Staff sign-up request</div>
                  <div className="cc-nt-name">{it.name}</div>
                  {it.email && it.email !== it.name && <div className="cc-nt-sub">{it.email}</div>}
                  <div className="cc-nt-sub">Signed up {when(it.created_at)}</div>
                  {!it.account_gone && (
                    <span className={`cc-nt-tag ${it.verified ? 'ok' : 'no'}`}>
                      {it.verified ? 'Email verified' : 'Email not verified'}
                    </span>
                  )}
                  {!it.can_approve && <div className="cc-nt-why">{whyNot(it)}</div>}
                  {errs[it.id] && <div className="cc-nt-err">{errs[it.id]}</div>}
                  {confirming ? (
                    <>
                      <div className="cc-nt-why">Give {it.name} full staff access?</div>
                      <div className="cc-nt-row">
                        <button type="button" className="cc-nt-btn pri" disabled={busy} onClick={() => act(it.id, 'approve')}>
                          {busy ? 'Approving…' : 'Yes, approve'}
                        </button>
                        <button type="button" className="cc-nt-btn sec" disabled={busy} onClick={() => setConfirmId(null)}>
                          Go back
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="cc-nt-row">
                      <button type="button" className="cc-nt-btn pri" disabled={busy || !canApprove}
                        onClick={() => (it.already_staff ? act(it.id, 'approve') : setConfirmId(it.id))}>
                        {it.already_staff ? 'Clear' : 'Approve as staff'}
                      </button>
                      <button type="button" className="cc-nt-btn sec" disabled={busy} onClick={() => act(it.id, 'deny')}>
                        {busy ? 'Working…' : 'Deny'}
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          <button type="button" className="cc-nt-close" onClick={() => setOpen(false)}>Close</button>
        </div>
      )}
    </div>
  )
}
