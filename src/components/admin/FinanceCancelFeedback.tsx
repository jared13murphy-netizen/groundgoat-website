'use client'

/**
 * "Why people cancelled" card of the Financial Command Center (owner 12/22).
 *
 * Owner only (the page itself is). Every number comes from one backend
 * report (/api/admin/finance/cancel-feedback), which the CSV download uses
 * too. The date range is the day the thank-you email went out.
 *
 * Rendered inside the .fcc page, so it uses that page's base styles.
 */

import React, { useCallback, useEffect, useState } from 'react'
import fetchWithAuth from '@/lib/fetchWithAuth'
import { fixed, fmt } from '@/lib/numberFormat'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://api.groundgoat.com'

export const CANCEL_FEEDBACK_INFO =
  'Why people left, from the page the day-after-cancel email links to.\n' +
  'The dates are the day the email was sent. "Answered" counts those people who filled it in, so the rate is answered out of emails sent.\n' +
  'Percentages are out of the people who answered; one person can tick several reasons.\n' +
  'Names and emails are shown to you only. Download gives every answer as a spreadsheet file.'

const iso = (d: Date) => d.toISOString().slice(0, 10)
const pctText = (v: any) => (typeof v === 'number' ? `${fixed(v, 1)}%` : '—')
export const dayText = (v: any) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ''))
  return m ? `${Number(m[2])}/${Number(m[3])}/${m[1]}` : ''
}

export function Split({ title, rows }: { title: string; rows: any[] }) {
  return (
    <table>
      <thead><tr><th>{title}</th><th className="r">People</th><th className="r">Share</th></tr></thead>
      <tbody>
        {rows.length === 0 ? <tr><td colSpan={3}>No answers yet.</td></tr> : rows.map((r, i) => (
          <tr key={i}><td>{r.label}</td><td className="r">{fmt(r.count, 'count')}</td><td className="r">{pctText(r.pct)}</td></tr>
        ))}
      </tbody>
    </table>
  )
}

export default function FinanceCancelFeedback() {
  const [start, setStart] = useState(() => iso(new Date(Date.now() - 90 * 86400000)))
  const [end, setEnd] = useState(() => iso(new Date()))
  const [rep, setRep] = useState<any>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const qs = `start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`

  const load = useCallback(async () => {
    setBusy(true)
    try {
      const r = await fetchWithAuth(`${API_URL}/api/admin/finance/cancel-feedback?${qs}`)
      if (!r.ok) throw new Error(String(r.status))
      setRep(await r.json())
      setError(null)
    } catch {
      setError('Could not load the answers right now.')
    } finally {
      setBusy(false)
    }
  }, [qs])

  useEffect(() => { load() }, [load])

  const download = async () => {
    try {
      const r = await fetchWithAuth(`${API_URL}/api/admin/finance/cancel-feedback.csv?${qs}`)
      if (!r.ok) throw new Error(String(r.status))
      const url = URL.createObjectURL(await r.blob())
      const a = document.createElement('a')
      a.href = url
      a.download = `why-people-cancelled-${start}-to-${end}.csv`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch {
      setError('Could not download the file right now.')
    }
  }

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '8px 0' }}>
        <label>From <input type="date" value={start} max={end} onChange={e => e.target.value && setStart(e.target.value)} /></label>
        <label>To <input type="date" value={end} min={start} onChange={e => e.target.value && setEnd(e.target.value)} /></label>
        <button type="button" className="f-btn f-p" onClick={download} disabled={!rep}>Download spreadsheet</button>
      </div>
      {error && <div className="f-note" role="alert">{error}</div>}
      {!rep ? <div className="f-note">{busy ? 'Loading…' : '—'}</div> : (
        <>
          <div className="f-kv">
            <div><span>Emails sent</span><b>{fmt(rep.emails_sent, 'count')}</b></div>
            <div><span>Answered</span><b>{fmt(rep.answered, 'count')}</b></div>
            <div><span>Answer rate</span><b>{pctText(rep.answer_rate)}</b></div>
          </div>
          <table>
            <thead><tr><th>Reason</th><th className="r">People</th><th className="r">Share</th></tr></thead>
            <tbody>
              {rep.reasons.length === 0 ? <tr><td colSpan={3}>No answers yet.</td></tr> : rep.reasons.map((r: any) => (
                <tr key={r.key}><td>{r.label}</td><td className="r">{fmt(r.count, 'count')}</td><td className="r">{pctText(r.pct)}</td></tr>
              ))}
            </tbody>
          </table>
          <div className="f-g2" style={{ marginTop: 10 }}>
            <Split title="By plan" rows={rep.by_plan} />
            <Split title="How they paid" rows={rep.by_paid} />
          </div>
          <div className="f-ct" style={{ marginTop: 12 }}><h3 style={{ fontSize: '12.5px' }}>What they wrote</h3><small>newest first</small></div>
          {rep.comments.length === 0 ? <div className="f-note" style={{ marginTop: 0 }}>Nothing typed yet.</div> : (
            <table>
              <thead><tr><th>Date</th><th>Who</th><th>Plan</th><th className="r">Months</th><th>What they said</th></tr></thead>
              <tbody>
                {rep.comments.map((c: any, i: number) => (
                  <tr key={i}>
                    <td>{dayText(c.answered_at)}</td>
                    <td>{c.name || '—'}<br /><small>{c.email}</small></td>
                    <td>{c.plan}</td>
                    <td className="r">{c.months_subscribed == null ? '—' : fmt(c.months_subscribed, 'count')}</td>
                    <td>
                      {c.feature && <div><small>Feature:</small> {c.feature}</div>}
                      {c.tool && <div><small>Uses instead:</small> {c.tool}</div>}
                      {c.come_back && <div><small>Would bring them back:</small> {c.come_back}</div>}
                      {c.comments && <div><small>Anything else:</small> {c.comments}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  )
}
