'use client'

/**
 * "Questionnaire answers" card of the Financial Command Center (owner 12/28):
 * the five questions the phone app asks customers. Owner only, like the
 * "Why people cancelled" card above it, whose table it shares. Every number
 * comes from one backend report (/api/admin/finance/questionnaire).
 */

import React, { useEffect, useState } from 'react'
import fetchWithAuth from '@/lib/fetchWithAuth'
import { fmt } from '@/lib/numberFormat'
import { Split, dayText } from './FinanceCancelFeedback'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://api.groundgoat.com'

export const QUESTIONNAIRE_INFO =
  'Five quick questions the phone app asks each customer, starting 5 days after they first pay.\n' +
  '"Skipped" is people who tapped Skip and have not answered since; the app asks them again later. "Not asked yet" is everyone else with a paid plan or free trial.\n' +
  'Percentages are out of the people who answered. On "Which features do you use most?" one person can pick several.\n' +
  'Names and emails are shown to you only.'

/** One question's written answers, newest first, a page at a time. */
function Written({ q }: { q: any }) {
  const [rows, setRows] = useState<any[]>(q.written)
  const [next, setNext] = useState<string | null>(q.next || null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  const more = async () => {
    if (busy || !next) return
    setBusy(true)
    setError(false)
    try {
      const r = await fetchWithAuth(`${API_URL}/api/admin/finance/questionnaire/written?key=${encodeURIComponent(q.key)}&before=${encodeURIComponent(next)}`)
      if (!r.ok) throw new Error(String(r.status))
      const page = await r.json()
      setRows(old => [...old, ...page.written])
      setNext(page.next || null)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="f-ct" style={{ marginTop: 12 }}><h3 style={{ fontSize: '12.5px' }}>{q.label}</h3><small>newest first</small></div>
      <table>
        <thead><tr><th>Date</th><th>Who</th><th>What they said</th></tr></thead>
        <tbody>
          {rows.map((w: any, i: number) => (
            <tr key={i}>
              <td>{dayText(w.answered_at)}</td>
              <td>{w.name || '—'}<br /><small>{w.email}</small></td>
              <td style={{ overflowWrap: 'anywhere' }}>{w.text}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {error && <div className="f-note" role="alert">Could not load more answers right now.</div>}
      {next && <button type="button" className="f-btn" style={{ marginTop: 8 }} onClick={more} disabled={busy}>{busy ? 'Loading…' : 'Show more'}</button>}
    </div>
  )
}

export default function FinanceQuestionnaire() {
  const [rep, setRep] = useState<any>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let live = true
    ;(async () => {
      try {
        const r = await fetchWithAuth(`${API_URL}/api/admin/finance/questionnaire`)
        if (!r.ok) throw new Error(String(r.status))
        const body = await r.json()
        if (live) setRep(body)
      } catch {
        if (live) setError(true)
      }
    })()
    return () => { live = false }
  }, [])

  if (error) return <div className="f-note" role="alert">Could not load the answers right now.</div>
  if (!rep) return <div className="f-note">Loading…</div>
  return (
    <div>
      <div className="f-kv">
        <div><span>Answered</span><b>{fmt(rep.answered, 'count')}</b></div>
        <div><span>Skipped</span><b>{fmt(rep.skipped, 'count')}</b></div>
        <div><span>Not asked yet</span><b>{fmt(rep.not_asked, 'count')}</b></div>
      </div>
      {!rep.answered ? (
        <div className="f-note">No one has answered yet. Answers show here as customers fill it in on their phones.</div>
      ) : (
        <>
          <div className="f-g2" style={{ marginTop: 10 }}>
            {rep.questions.filter((q: any) => q.counts).map((q: any) => <Split key={q.key} title={q.label} rows={q.counts} />)}
          </div>
          {rep.questions.filter((q: any) => q.written).map((q: any) => <Written key={q.key} q={q} />)}
        </>
      )}
    </div>
  )
}
