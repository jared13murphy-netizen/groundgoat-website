'use client'

/**
 * Reconciliation card of the Financial Command Center (owner 12/8).
 *
 * One list per month: every customer payment with when it was paid, what was
 * bought, the type (a column, not a section), paid / fee / net and where the
 * money is in QuickBooks. Under the list, the month's totals: net + fees =
 * paid, then net against the bank. A one-off check (the only thing nothing
 * else knows about) is typed in here.
 *
 * Rendered inside the .fcc page, so it uses that page's base styles.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import fetchWithAuth from '@/lib/fetchWithAuth'
import { fixed } from '@/lib/numberFormat'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://api.groundgoat.com'

const money = (v: any) => {
  const n = typeof v === 'number' && isFinite(v) ? v : 0
  const s = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) // num-ok: bill money (cents)
  return (n < 0 ? '-$' : '$') + s
}
const day = (d: any) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ''))
  return m ? `${Number(m[2])}/${Number(m[3])}` : ''
}

const MONTH_PILL: Record<string, [string, string]> = {
  reconciled: ['g', 'Reconciled'],
  in_progress: ['n', 'In progress'],
  attention: ['b', 'Needs a look'],
  no_qbo: ['w', 'Needs QuickBooks'],
}

function rowStatus(r: any): [string, string] {
  switch (r.status) {
    case 'matched': return ['g', `In QuickBooks ${day(r.deposit_date)}`]
    case 'taken_back': return ['g', `Stripe took back from bank ${day(r.deposit_date)}`]
    case 'on_way': return ['n', r.deposit_date ? `On its way · ${day(r.deposit_date)}` : 'On its way']
    case 'missing': return ['b', r.type === 'Check' ? 'No deposit found' : `Not in QuickBooks · due ${day(r.deposit_date)}`]
    case 'apple': return ['w', 'Apple · estimate']
    default: return ['w', 'Needs QuickBooks']
  }
}

function debitStatus(x: any): [string, string] {
  switch (x.status) {
    case 'matched': return ['g', 'In QuickBooks']
    case 'on_way': return ['n', 'Not in the bank yet']
    case 'missing': return ['b', 'Not in QuickBooks']
    case 'no_payout': return ['b', 'No Stripe payout behind it']
    default: return ['w', 'Needs QuickBooks']
  }
}

const csvCell = (v: any) => {
  let s = v == null ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s) && typeof v !== 'number' && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s   // never let a spreadsheet run a name as a formula
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}

export const RECON_INFO =
  'Every customer payment, month by month, followed into the bank deposit QuickBooks holds.\n' +
  'Two things must always be true: net + fees = paid, and the net equals what reached the bank. "Unexplained" should always be $0.00.\n' +
  'Stripe pays out in batches, so several payments land as one deposit. A payment says "In QuickBooks" once its whole batch is matched to a bank line of the same amount.\n' +
  'When refunds or fees are more than Stripe is holding, Stripe takes the difference back out of the bank. Each time is listed on its own as "Stripe took back from bank", never mixed into deposits.\n' +
  'A one-off check is the only thing this page cannot know about. Use "Add a check" and it is matched to its bank deposit like everything else.\n' +
  'Apple amounts are our own records priced from Apple\'s price list with Apple\'s 15% taken off. They are an estimate until Apple\'s deposits can be read.'

export default function FinanceReconciliation() {
  const [data, setData] = useState<any>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [type, setType] = useState('All')
  const [form, setForm] = useState<any>(null)            // null = closed
  const [formErr, setFormErr] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async (refresh = false) => {
    setBusy(true)
    try {
      const r = await fetchWithAuth(`${API_URL}/api/admin/finance/reconciliation${refresh ? '?refresh=true' : ''}`)
      if (!r.ok) throw new Error(String(r.status))
      const j = await r.json()
      setData(j)
      setErr(null)
      setOpen(o => (Object.keys(o).length || !j.months?.length ? o : { [j.months[0].month]: true }))
    } catch {
      setErr('Could not load the reconciliation. Try again in a minute.')
    } finally {
      setBusy(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const months: any[] = useMemo(() => data?.months || [], [data])
  const types = useMemo(() => {
    const seen = new Set<string>()
    months.forEach(m => (m.totals || []).forEach((t: any) => seen.add(t.type)))
    return ['All', ...Array.from(seen)]
  }, [months])

  const saveCheck = async () => {
    setFormErr(null)
    const amount = Number(String(form.amount || '').replace(/[$,\s]/g, ''))
    if (!form.paid_on || !String(form.customer || '').trim() || !(amount > 0)) {
      setFormErr('Enter the date, who paid and the amount.')
      return
    }
    setSaving(true)
    try {
      const r = await fetchWithAuth(`${API_URL}/api/admin/finance/checks`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paid_on: form.paid_on, customer: form.customer, amount, what: form.what || '' }),
      })
      if (!r.ok) {
        const j = await r.json().catch(() => ({}))
        throw new Error(typeof j.detail === 'string' ? j.detail : 'The check could not be saved.')
      }
      setForm(null)
      await load(true)
    } catch (e: any) {
      setFormErr(e?.message || 'The check could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  const removeCheck = async (id: string) => {
    try {
      const r = await fetchWithAuth(`${API_URL}/api/admin/finance/checks/${encodeURIComponent(id)}`, { method: 'DELETE' })
      if (!r.ok) throw new Error()
      await load(true)
    } catch {
      setErr('The check could not be removed.')
    }
  }

  const exportCsv = () => {
    const lines = [['Month', 'Paid date', 'Customer', 'Type', 'What they bought', 'Paid', 'Fee', 'Net', 'QuickBooks'].join(',')]
    months.forEach(m => (m.rows || []).forEach((r: any) => {
      if (type !== 'All' && r.type !== type) return
      // paid / fee / net exactly as the page prints them (2 decimals, owner 12/21 one number rule),
      // without the $ and thousands commas so a spreadsheet reads them as numbers
      const cents = (v: any) => fixed(typeof v === 'number' && isFinite(v) ? v : 0, 2, false)
      lines.push([m.label, r.date, r.customer, r.type, r.what, cents(r.paid), cents(r.fee), cents(r.net), rowStatus(r)[1]].map(csvCell).join(','))
    }))
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'ground-goat-reconciliation.csv'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <>
      <style>{CSS}</style>
      <div className="r-bar">
        <label className="r-lab">Type
          <select value={type} onChange={e => setType(e.target.value)}>
            {types.map(t => <option key={t}>{t}</option>)}
          </select>
        </label>
        <span className="r-sp" />
        <button type="button" className="f-btn" onClick={() => load(true)} disabled={busy}>{busy ? 'Checking…' : 'Check again'}</button>
        <button type="button" className="f-btn" onClick={exportCsv} disabled={!months.length}>Export</button>
        <button type="button" className="f-btn f-p" onClick={() => { setFormErr(null); setForm({ paid_on: '', customer: '', amount: '', what: '' }) }}>Add a check</button>
      </div>

      {form && (
        <div className="r-form">
          <label>Date received<input type="date" value={form.paid_on} onChange={e => setForm({ ...form, paid_on: e.target.value })} /></label>
          <label>Who paid<input type="text" value={form.customer} placeholder="Fortress Bank" onChange={e => setForm({ ...form, customer: e.target.value })} /></label>
          <label>Amount<input type="text" inputMode="decimal" value={form.amount} placeholder="0.00" onChange={e => setForm({ ...form, amount: e.target.value })} /></label>
          <label className="r-wide">What it was for<input type="text" value={form.what} placeholder="Firm · annual" onChange={e => setForm({ ...form, what: e.target.value })} /></label>
          <div className="r-fbtn">
            <button type="button" className="f-btn f-p" onClick={saveCheck} disabled={saving}>{saving ? 'Saving…' : 'Save check'}</button>
            <button type="button" className="f-btn" onClick={() => setForm(null)}>Cancel</button>
          </div>
          {formErr && <div className="r-err">{formErr}</div>}
        </div>
      )}

      {err && <div className="r-err">{err}</div>}
      {(data?.notes || []).map((n: string, i: number) => <div className="f-note" key={i}>{n}</div>)}
      {!data && busy && <div className="f-note">Following every payment to the bank…</div>}

      {months.map(m => {
        const isOpen = !!open[m.month]
        const pill = MONTH_PILL[m.status] || MONTH_PILL.in_progress
        const rows = (m.rows || []).filter((r: any) => type === 'All' || r.type === type)
        const b = m.bank || {}
        const t = m.total || {}
        return (
          <div className="r-month" key={m.month}>
            <button type="button" className="r-head" aria-expanded={isOpen} onClick={() => setOpen(o => ({ ...o, [m.month]: !o[m.month] }))}>
              <span className="r-chev">{isOpen ? '▾' : '▸'}</span>
              <b>{m.label}</b>
              <span className="f-mut">{m.count} {m.count === 1 ? 'payment' : 'payments'}</span>
              <span className="r-sp" />
              <span className="r-hn">{money(t.paid)} paid</span>
              <span className={`f-pill f-p${pill[0]}`}>{pill[1]}</span>
            </button>
            {isOpen && (
              <div className="r-body">
                {rows.length === 0 ? <div className="f-note">No payments{type !== 'All' ? ` of this type` : ''} this month.</div> : (
                  <div className="r-scroll">
                    <table>
                      <thead><tr>
                        <th>Paid</th><th>Customer</th><th>Type</th><th>What they bought</th>
                        <th className="r">Paid</th><th className="r">Fee</th><th className="r">Net</th><th>QuickBooks</th>
                      </tr></thead>
                      <tbody>
                        {rows.map((r: any) => {
                          const st = rowStatus(r)
                          return (
                            <tr key={r.id}>
                              <td>{day(r.date)}</td>
                              <td>{r.customer}</td>
                              <td>{r.type}</td>
                              <td>{r.what}</td>
                              <td className="r">{money(r.paid)}</td>
                              <td className="r">{money(r.fee)}</td>
                              <td className="r">{money(r.net)}</td>
                              <td>
                                <span className={`f-pill f-p${st[0]}`}>{st[1]}</span>
                                {r.check_id && <button type="button" className="f-link r-rm" onClick={() => removeCheck(r.check_id)}>remove</button>}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="r-sum">
                  <div className="r-box">
                    <div className="f-flowh">{m.label} totals</div>
                    <table>
                      <thead><tr><th>Type</th><th className="r">Net</th><th className="r">+ Fees</th><th className="r">= Paid</th></tr></thead>
                      <tbody>
                        {(m.totals || []).map((x: any) => (
                          <tr key={x.type}><td>{x.type} <span className="f-mut">({x.count})</span></td>
                            <td className="r">{money(x.net)}</td><td className="r">{money(x.fees)}</td><td className="r">{money(x.paid)}</td></tr>
                        ))}
                        <tr className="r-tot"><td>Total {t.adds_up ? <span className="r-ok">✓ adds up</span> : <span className="r-bad">does not add up</span>}</td>
                          <td className="r">{money(t.net)}</td><td className="r">{money(t.fees)}</td><td className="r">{money(t.paid)}</td></tr>
                      </tbody>
                    </table>
                  </div>
                  <div className="r-box">
                    <div className="f-flowh">Against QuickBooks</div>
                    <table>
                      <tbody>
                        <tr><td>Net we should receive</td><td className="r">{money(b.net)}</td></tr>
                        <tr><td>Deposited, matched in QuickBooks</td><td className="r">{money(b.in_quickbooks)}</td></tr>
                        {b.taken_back ? <tr><td>Stripe took back from bank</td><td className="r">{money(b.taken_back)}</td></tr> : null}
                        {b.on_its_way ? <tr><td>On its way to the bank</td><td className="r">{money(b.on_its_way)}</td></tr> : null}
                        {b.apple ? <tr><td>Apple (estimate, not checked yet)</td><td className="r">{money(b.apple)}</td></tr> : null}
                        {b.not_checked ? <tr><td>Not checked (needs QuickBooks)</td><td className="r">{money(b.not_checked)}</td></tr> : null}
                        <tr className="r-tot"><td>Unexplained difference</td>
                          <td className={'r ' + (b.unexplained ? 'r-bad' : 'r-ok')}>{money(b.unexplained)}{b.unexplained ? '' : ' ✓'}</td></tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                {(m.stripe_debits || []).length > 0 && (
                  <div className="r-other">
                    <div className="f-flowh">Stripe took back from bank this month · {money(m.stripe_taken_back)}</div>
                    <div className="f-note" style={{ marginTop: 0 }}>Money Stripe pulled back out of the bank because refunds or fees were more than it was holding. Not counted as a deposit.</div>
                    {m.stripe_debits.map((x: any, i: number) => {
                      const st = debitStatus(x)
                      return (
                        <div className="r-orow" key={i}>
                          <span>{day(x.date)}</span>
                          <span className="r-olab">{x.label}{x.bank_label ? <span className="f-mut"> · {x.bank_label}</span> : null}</span>
                          <span className="r-hn">{money(x.amount)}</span>
                          <span className={`f-pill f-p${st[0]}`}>{st[1]}</span>
                        </div>
                      )
                    })}
                  </div>
                )}

                {(m.other_deposits || []).length > 0 && (
                  <div className="r-other">
                    <div className="f-flowh">Other deposits in QuickBooks this month</div>
                    <div className="f-note" style={{ marginTop: 0 }}>Bank deposits that no payment above explains. A check from a customer belongs here until you add it.</div>
                    {m.other_deposits.map((o: any, i: number) => (
                      <div className="r-orow" key={i}>
                        <span>{day(o.date)}</span>
                        <span className="r-olab">{o.label}</span>
                        <span className="r-hn">{money(o.amount)}</span>
                        {o.stripe
                          ? <span className="f-pill f-pb">Stripe deposit with no payout</span>
                          : <button type="button" className="f-btn" onClick={() => { setFormErr(null); setForm({ paid_on: o.date, customer: '', amount: String(o.amount), what: '' }); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>Add as a check</button>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )
      })}
    </>
  )
}

const CSS = `
.fcc .r-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px}
.fcc .r-sp{flex:1}
.fcc .r-lab{font-size:12px;color:var(--ink3);display:flex;align-items:center;gap:6px}
.fcc .r-lab select,.fcc .r-form input{font:inherit;font-size:13px;color:var(--ink);background:#fff;border:1px solid var(--line);border-radius:8px;padding:6px 8px}
.fcc .r-form{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;border:1px solid var(--line);border-radius:10px;padding:10px;margin-bottom:10px;background:#fafbfc}
.fcc .r-form label{display:flex;flex-direction:column;gap:3px;font-size:11.5px;color:var(--ink3)}
.fcc .r-form .r-wide{grid-column:span 2}
.fcc .r-fbtn{display:flex;gap:6px;align-items:flex-end;grid-column:span 2}
.fcc .r-err{grid-column:1/-1;color:var(--bad);font-size:12.5px;margin:4px 0}
.fcc .r-month{border:1px solid var(--line);border-radius:10px;margin-top:8px;overflow:hidden}
.fcc .r-head{display:flex;align-items:center;gap:10px;width:100%;border:0;background:#fafbfc;padding:10px 12px;font:inherit;color:var(--ink);cursor:pointer;text-align:left}
.fcc .r-head b{font-size:14.5px}
.fcc .r-chev{width:12px;color:var(--ink3)}
.fcc .r-hn{font-variant-numeric:tabular-nums;font-weight:600}
.fcc .r-body{padding:6px 12px 12px}
.fcc .r-scroll{overflow-x:auto}
.fcc .r-scroll table{min-width:860px}
.fcc .r-rm{margin-left:8px;font-size:11.5px}
.fcc .r-sum{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:10px;margin-top:12px}
.fcc .r-box{border:1px solid var(--line);border-radius:10px;padding:10px 12px;background:#fafbfc}
.fcc .r-tot td{font-weight:700;border-top:2px solid var(--line);border-bottom:0}
.fcc .r-ok{color:var(--good);font-weight:600}
.fcc .r-bad{color:var(--bad);font-weight:700}
.fcc .r-other{margin-top:12px}
.fcc .r-orow{display:grid;grid-template-columns:48px minmax(0,1fr) auto auto;gap:10px;align-items:center;padding:6px 0;border-bottom:1px solid var(--grid);font-size:13px}
.fcc .r-olab{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@media (max-width:900px){
  .fcc .r-sum,.fcc .r-form{grid-template-columns:1fr}
  .fcc .r-form .r-wide,.fcc .r-fbtn{grid-column:auto}
}
`
