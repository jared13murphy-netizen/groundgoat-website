'use client'
/**
 * Emails sent card → click a row (owner 12/2): one email in full, or for a
 * weekly recap, everyone it went to and who it failed for.
 * Uses the Command Center's drawer styles (v-scrim, v-drawer, v-dk, v-cp…).
 */
import React, { useEffect } from 'react'

const TZ = 'America/Chicago'
const DASH = '—'

export type EmailRow = {
  t: string; key: string; purpose: string; subject?: string | null; batch: boolean
  name?: string | null; email?: string | null; user_id?: string | null
  status?: 'sent' | 'failed'; why_failed?: string | null
  sent?: number; failed?: number; people?: EmailRow[]
}

const when = (iso?: string | null) => {
  if (!iso) return DASH
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? DASH
    : d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: TZ }) // num-ok: timestamp
}
const FAIL: Record<string, string> = { send_failed: 'Our email service refused it' }

export default function CcEmailDrawer({ row, onClose }: { row: EmailRow | null; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  const open = !!row
  const people = row?.people || []
  const failedFirst = [...people].sort((a, b) => (a.status === b.status ? 0 : a.status === 'failed' ? -1 : 1))
  return (
    <>
      <div className={`v-scrim ${open ? 'on' : ''}`} onClick={onClose} />
      <aside className={`v-drawer ${open ? 'on' : ''}`} aria-hidden={!open}>
        {row && <>
          <h2>{row.purpose}<span className="v-hint">click outside to close</span></h2>
          <div className="q-why">{row.subject ? <>Subject: <b>{row.subject}</b></> : null}</div>
          {row.batch ? <>
            <div className="v-dk">
              <div><span>Sent</span><b>{(row.sent || 0).toLocaleString('en-US')}</b></div>{/* num-ok: email count metric */}
              <div><span>Failed</span><b style={{ color: row.failed ? '#ffb0ae' : undefined }}>{(row.failed || 0).toLocaleString('en-US')}</b></div>{/* num-ok: email count metric */}
              <div><span>When</span><b style={{ fontSize: '.9em' }}>{when(row.t)}</b></div>
            </div>
            <div className="v-cp">
              <div className="v-cph e-3"><span>Person</span><span>Email</span><span>Result</span></div>
              <div className="v-cpb">
                {failedFirst.map((p, i) => (
                  <div key={`${p.email}${i}`} className="v-cpr e-3">
                    <span className="v-cpn"><b>{p.name || p.email || DASH}</b></span>
                    <span className="q-c" title={p.email || ''}>{p.email || DASH}</span>
                    <span style={{ color: p.status === 'failed' ? '#ffb0ae' : undefined }}>
                      {p.status === 'failed' ? `Failed · ${FAIL[p.why_failed || ''] || p.why_failed || 'not sent'}` : 'Sent'}</span>
                  </div>
                ))}
              </div>
            </div>
          </> : (
            <div className="v-dl">
              <div><span>To</span><b>{row.name || DASH}</b></div>
              <div><span>Address</span><b>{row.email || DASH}</b></div>
              <div><span>When</span><b>{when(row.t)}</b></div>
              <div><span>Why it went out</span><b>{row.purpose}</b></div>
              <div><span>Result</span><b>{row.status === 'failed' ? `Failed · ${FAIL[row.why_failed || ''] || row.why_failed}` : 'Sent'}</b></div>
            </div>
          )}
        </>}
      </aside>
    </>
  )
}
