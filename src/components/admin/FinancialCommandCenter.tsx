'use client'

/**
 * Financial Command Center (owner only, light page).
 *
 * One fetch (/api/admin/finance/overview) feeds every card. Any block can be
 * missing or null when its source failed: a card then shows a dash and the
 * block's reason, never a zero. QuickBooks-fed cards show a "Connect
 * QuickBooks" state while QuickBooks is not connected.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import fetchWithAuth from '@/lib/fetchWithAuth'
import { useFullscreen, FsIcon } from './useFullscreen'
import FinanceReconciliation, { RECON_INFO } from './FinanceReconciliation'
import FinanceCancelFeedback, { CANCEL_FEEDBACK_INFO } from './FinanceCancelFeedback'
import FinanceQuestionnaire, { QUESTIONNAIRE_INFO } from './FinanceQuestionnaire'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://api.groundgoat.com'

const PERIODS = [
  { key: 'month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: 'ytd', label: 'Year to date' },
  { key: '12m', label: '12 months' },
]

const DASH = '—'
const GREEN = '#16a35a', RED = '#e06666', PINKBAR = '#f0a3a3', BLUE = '#2563eb', PINK = '#e0399f'
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MON3 = MONTHS.map(m => m.slice(0, 3))

/* ── Small helpers ─────────────────────────────────────────────── */

const isNum = (v: any): v is number => typeof v === 'number' && isFinite(v)
const usd = (v: any, dec = 0) =>
  !isNum(v) ? DASH : (v < 0 ? '−' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) // num-ok: finance money
// cents when a small amount has them, whole dollars otherwise
const usdAuto = (v: any) => (isNum(v) && !Number.isInteger(v) && Math.abs(v) < 1000 ? usd(v, 2) : usd(v, 0))
const n0 = (v: any) => (isNum(v) ? v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : DASH) // num-ok: finance count
const axisUsd = (v: number) => {
  const a = Math.abs(v)
  const s = a >= 1_000_000 ? `${+(a / 1_000_000).toFixed(1)}M` : a >= 1000 ? `${+(a / 1000).toFixed(1)}k` : `${Math.round(a)}` // num-ok: finance money axis
  return (v < 0 ? '−' : '') + '$' + s
}
const cell = (v: any) => (v == null || v === '' ? DASH : typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(v)) // num-ok: finance table cell

const dateParts = (d: string) => {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(d || '')
  return m ? { y: +m[1], m: +m[2] - 1, d: m[3] ? +m[3] : 1 } : null
}
const fmtDay = (d: string) => {
  const p = dateParts(d)
  return p ? `${MON3[p.m]} ${p.d}` : d || DASH
}
const fmtSync = (iso: any) => {
  if (!iso) return null
  const t = new Date(iso)
  if (isNaN(t.getTime())) return null
  const time = t.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return t.toDateString() === new Date().toDateString() ? `${time} today` : `${MON3[t.getMonth()]} ${t.getDate()}, ${time}`
}

/** A rounded top and evenly spaced ticks that cover [lo, hi]. */
function niceTicks(lo: number, hi: number, n = 4) {
  lo = Math.min(0, lo)
  hi = Math.max(hi, lo + 1)
  const raw = (hi - lo) / n
  const mag = Math.pow(10, Math.floor(Math.log10(raw)))
  const f = raw / mag
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag
  const min = Math.floor(lo / step) * step
  const max = Math.ceil(hi / step) * step
  const ticks: number[] = []
  for (let v = min; v <= max + step / 2; v += step) ticks.push(v)
  return { min, max, ticks }
}

/* ── Card, info panel, empty states ───────────────────────────── */

function Card({ title, sub, info, className, children }: { title: string; sub?: string; info: string; className?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <section className={'f-card ' + (className || '')}>
      <div className="f-ct">
        <h3>{title}</h3>
        {sub && <small>{sub}</small>}
        <button type="button" className="f-i" aria-label={`About ${title}`} aria-expanded={open} onClick={() => setOpen(o => !o)}>i</button>
      </div>
      {open && (
        <div className="f-info" role="note">
          <button type="button" className="f-x" aria-label="Close" onClick={() => setOpen(false)}>×</button>
          {info.split('\n').map((t, i) => <p key={i}>{t}</p>)}
        </div>
      )}
      {children}
    </section>
  )
}

function NoData({ reason, onConnect, connectMsg }: { reason?: string | null; onConnect?: () => void; connectMsg?: string | null }) {
  return (
    <div className="f-nodata">
      <div className="f-dash">{DASH}</div>
      <div>{reason || 'No data yet.'}</div>
      {onConnect && <button type="button" className="f-btn f-p" onClick={onConnect}>Connect QuickBooks</button>}
      {connectMsg && <div className="f-note">{connectMsg}</div>}
    </div>
  )
}

function Pill({ kind, children }: { kind: 'g' | 'b' | 'w' | 'n'; children: React.ReactNode }) {
  return <span className={`f-pill f-p${kind}`}>{children}</span>
}

/* ── Charts ───────────────────────────────────────────────────── */

function YAxis({ ticks, y, x0, x1, label }: { ticks: number[]; y: (v: number) => number; x0: number; x1: number; label: string }) {
  const mid = (y(ticks[0]) + y(ticks[ticks.length - 1])) / 2
  return (
    <>
      <g stroke="#eef0f3">{ticks.map(t => <line key={t} x1={x0} x2={x1} y1={y(t)} y2={y(t)} />)}</g>
      <g fontSize="10" fill="#6b7280" textAnchor="end">{ticks.map(t => <text key={t} x={x0 - 6} y={y(t) + 3}>{axisUsd(t)}</text>)}</g>
      <text x="12" y={mid} fontSize="10.5" fill="#6b7280" textAnchor="middle" transform={`rotate(-90 12 ${mid})`}>{label}</text>
    </>
  )
}

function MonthlyBars({ monthly }: { monthly: any[] }) {
  const hasExp = monthly.some(m => isNum(m.expenses))
  const vals = monthly.flatMap(m => [m.revenue, m.expenses]).filter(isNum)
  const { min, max, ticks } = niceTicks(Math.min(0, ...vals), Math.max(1, ...vals))
  const y = (v: number) => 170 - ((v - min) / (max - min)) * 150
  const slot = 650 / monthly.length
  return (
    <>
      <svg viewBox="0 0 720 200" width="100%" role="img" aria-label="Monthly revenue and expense bars">
        <YAxis ticks={ticks} y={y} x0={56} x1={710} label="Dollars" />
        {monthly.map((m, i) => {
          const x = 60 + i * slot
          const bw = Math.min(20, slot * 0.38)
          const bar = (v: any, dx: number, fill: string) => isNum(v)
            ? <rect x={x + dx} y={Math.min(y(v), y(0))} width={bw} height={Math.max(1, Math.abs(y(v) - y(0)))} rx="3" fill={fill} />
            : null
          return (
            <g key={m.month}>
              {bar(m.revenue, 0, GREEN)}
              {bar(m.expenses, bw + 2, PINKBAR)}
              <text x={x + bw + 1} y="186" fontSize="10" fill="#6b7280" textAnchor="middle">{m.label}</text>
            </g>
          )
        })}
      </svg>
      <div className="f-legend">
        <span><i style={{ background: GREEN }} />Revenue</span>
        {hasExp && <span><i style={{ background: PINKBAR }} />Expenses</span>}
        <span>x-axis: month</span>
      </div>
    </>
  )
}

function CashLine({ cash }: { cash: any }) {
  const pts: { t: number; v: number; d: string }[] = (cash.series || [])
    .map((p: any) => ({ t: Date.parse(`${p.d}T00:00:00Z`), v: p.v, d: p.d }))
    .filter((p: any) => isFinite(p.t) && isNum(p.v))
    .sort((a: any, b: any) => a.t - b.t)
  if (pts.length < 2) return <NoData reason="Not enough daily balances yet to draw a line." />
  const { min, max, ticks } = niceTicks(Math.min(...pts.map(p => p.v)), Math.max(...pts.map(p => p.v)))
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t
  const x = (t: number) => 60 + ((t - t0) / (t1 - t0)) * 640
  const y = (v: number) => 170 - ((v - min) / (max - min)) * 150
  // month-start labels, thinned to about seven
  const starts: { t: number; label: string }[] = []
  const first = new Date(t0)
  let yy = first.getUTCFullYear(), mm = first.getUTCMonth() + 1
  for (;;) {
    const t = Date.UTC(yy, mm, 1)
    if (t > t1) break
    starts.push({ t, label: mm === 0 ? `Jan ’${String(yy).slice(2)}` : MON3[mm] })
    mm++
    if (mm > 11) { mm = 0; yy++ }
  }
  const every = Math.max(1, Math.ceil(starts.length / 7))
  const events = ((cash.events || []) as any[]).map(e => {
    const t = Date.parse(`${e.d}T00:00:00Z`)
    if (!isFinite(t)) return null
    let best = pts[0]
    for (const p of pts) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p
    return { ...e, cx: x(best.t), cy: y(best.v) }
  }).filter(Boolean) as any[]
  return (
    <>
      <svg viewBox="0 0 720 200" width="100%" role="img" aria-label="Daily cash balance">
        <YAxis ticks={ticks} y={y} x0={56} x1={710} label="Balance" />
        <polyline fill="none" stroke={BLUE} strokeWidth="2" points={pts.map(p => `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ')} />{/* num-ok: svg pixels */}
        {events.map((e, i) => <circle key={i} cx={e.cx} cy={e.cy} r="4" fill={PINK} stroke="#fff" strokeWidth="1.5"><title>{`${fmtDay(e.d)}: ${e.label}`}</title></circle>)}
        <g fontSize="10" fill="#6b7280" textAnchor="middle">
          {starts.filter((_, i) => i % every === 0).map(s => <text key={s.t} x={x(s.t)} y="186">{s.label}</text>)}
        </g>
        <text x="383" y="198" fontSize="10" fill="#6b7280" textAnchor="middle">Date</text>
      </svg>
      {events.length > 0 && <div className="f-note">Big moves: {events.map(e => `${fmtDay(e.d)} ${e.label}`).join(' · ')}</div>}
    </>
  )
}

function Waterfall({ m }: { m: any }) {
  const start = m.start, add = m.new, added = m.added, lost = Math.abs(m.lost ?? 0), now = m.now
  if (![start, add, added, m.lost, now].every(isNum)) return <div className="f-note">Monthly revenue change: {DASH} (not available yet)</div>
  const afterNew = start + add, afterAdded = afterNew + added, afterLost = afterAdded - lost
  const bars = [
    { k: 'Start', a: 0, b: start, c: '#d1d5db' },
    { k: 'New', a: start, b: afterNew, c: GREEN },
    { k: 'Added', a: afterNew, b: afterAdded, c: GREEN },
    { k: 'Lost', a: afterLost, b: afterAdded, c: RED },
    { k: 'Now', a: 0, b: now, c: '#9ca3af' },
  ]
  const { min, max, ticks } = niceTicks(0, Math.max(...bars.map(b => b.b)), 2)
  const y = (v: number) => 88 - ((v - min) / (max - min)) * 76
  return (
    <svg viewBox="0 0 300 124" width="100%" role="img" aria-label="Waterfall of monthly recurring revenue change">
      <g stroke="#eef0f3">{ticks.map(t => <line key={t} x1="40" x2="295" y1={y(t)} y2={y(t)} />)}</g>
      <g fontSize="9" fill="#6b7280" textAnchor="end">{ticks.map(t => <text key={t} x="36" y={y(t) + 3}>{axisUsd(t)}</text>)}</g>
      <text x="8" y="50" fontSize="9" fill="#6b7280" textAnchor="middle" transform="rotate(-90 8 50)">$ per month</text>
      {bars.map((b, i) => (
        <g key={b.k}>
          <rect x={48 + i * 50} y={y(b.b)} width="38" height={Math.max(1.5, y(b.a) - y(b.b))} rx="2" fill={b.c} />
          <text x={67 + i * 50} y="101" fontSize="9" fill="#6b7280" textAnchor="middle">{b.k}</text>
        </g>
      ))}
      <text x="167" y="119" fontSize="9" fill="#6b7280" textAnchor="middle">Step: start · new · added states · lost · now</text>
    </svg>
  )
}

function Renewals({ weeks }: { weeks: any[] }) {
  const { min, max, ticks } = niceTicks(0, Math.max(1, ...weeks.map(w => (isNum(w.amount) ? w.amount : 0))), 3)
  const y = (v: number) => 95 - ((v - min) / (max - min)) * 80
  const slot = 260 / Math.max(1, weeks.length)
  return (
    <svg viewBox="0 0 300 126" width="100%" role="img" aria-label="Expected renewals by week">
      <g stroke="#eef0f3">{ticks.map(t => <line key={t} x1="38" x2="295" y1={y(t)} y2={y(t)} />)}</g>
      <g fontSize="9" fill="#6b7280" textAnchor="end">{ticks.map(t => <text key={t} x="34" y={y(t) + 3}>{axisUsd(t)}</text>)}</g>
      <text x="7" y="55" fontSize="9" fill="#6b7280" textAnchor="middle" transform="rotate(-90 7 55)">Dollars</text>
      {weeks.map((w, i) => {
        const bw = Math.min(44, slot * 0.7)
        const cx = 38 + slot * i + slot / 2
        return (
          <g key={i}>
            {isNum(w.amount) && <rect x={cx - bw / 2} y={y(w.amount)} width={bw} height={Math.max(1.5, y(0) - y(w.amount))} rx="3" fill={GREEN}><title>{`${usd(w.amount)} · ${w.count ?? 0} renewals`}</title></rect>}
            <text x={cx} y="108" fontSize="9" fill="#6b7280" textAnchor="middle">{w.label}</text>
          </g>
        )
      })}
      <text x="166" y="121" fontSize="9" fill="#6b7280" textAnchor="middle">Week</text>
    </svg>
  )
}

/* ── Breakeven calculator ─────────────────────────────────────── */

const BE_FIELDS = [
  { k: 'fix', label: 'Fixed costs per month', step: 100, floor: 15000, show: (v: number) => usd(v) },
  { k: 'var', label: 'Cost per customer per month', step: 0.5, floor: 40, show: (v: number) => '$' + v.toFixed(2) }, // num-ok: finance money slider
  { k: 'price', label: 'Average a customer pays per month', step: 1, floor: 150, show: (v: number) => '$' + Math.round(v) }, // num-ok: finance money slider
  { k: 'grow', label: 'New paying customers per month', step: 1, floor: 60, show: (v: number) => String(v) },
  { k: 'now', label: 'Paying customers today', step: 1, floor: 400, show: (v: number) => String(v) },
] as const
type BeKey = typeof BE_FIELDS[number]['k']

function Breakeven({ be }: { be: any }) {
  const real = useMemo<Record<BeKey, number>>(() => ({
    fix: be.fixed_month, var: be.variable_per_customer, price: be.price_per_customer, grow: be.growth_per_month, now: be.paying_now,
  }), [be.fixed_month, be.variable_per_customer, be.price_per_customer, be.growth_per_month, be.paying_now])
  const realKey = JSON.stringify(real)
  const [vals, setVals] = useState<Record<BeKey, number>>(real)
  // new real numbers from the server restart the sliders
  useEffect(() => { setVals(real) }, [realKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const basis = be.basis || {}
  const src: Record<BeKey, string> = { fix: basis.fixed, var: basis.variable, price: basis.price, grow: basis.growth, now: basis.paying }

  const F = vals.fix, V = vals.var, P = vals.price, G = vals.grow, N = vals.now
  const margin = P - V
  const need = margin > 0 ? Math.ceil(F / margin) : Infinity
  const gap = isFinite(need) ? Math.max(0, need - N) : Infinity
  const mo = gap === 0 ? 0 : (G > 0 && isFinite(gap) ? Math.ceil(gap / G) : null)
  let when: string
  if (mo === 0) when = 'Now'
  else if (mo === null) when = 'Not at this pace'
  else { const d = new Date(); d.setMonth(d.getMonth() + mo); when = `${MON3[d.getMonth()]} ${d.getFullYear()}` }

  const H = Math.max(24, Math.min(60, (mo || 12) * 1.5))
  const rev: number[] = [], cost: number[] = []
  for (let t = 0; t <= H; t++) { const c = N + G * t; rev.push(c * P); cost.push(F + c * V) }
  const { max, ticks } = niceTicks(0, Math.max(...rev, ...cost) * 1.05)
  const X = (t: number) => 60 + (t / H) * 560
  const Y = (v: number) => 220 - (v / max) * 195
  const step = Math.ceil(H / 6)
  const xt: number[] = []
  for (let t = 0; t <= H; t += step) xt.push(t)
  const line = (a: number[], col: string) => <polyline fill="none" stroke={col} strokeWidth="2.5" points={a.map((v, t) => `${X(t)},${Y(v)}`).join(' ')} />
  const showPoint = mo !== null && mo <= H
  const bx = showPoint ? X(mo as number) : 0
  const by = showPoint ? Y(rev[mo as number]) : 0

  return (
    <div className="f-be">
      <div>
        {BE_FIELDS.map(f => {
          const top = Math.max(f.floor, Math.ceil((real[f.k] * 2) / f.step) * f.step)
          return (
            <div key={f.k}>
              <label htmlFor={`be-${f.k}`}>{f.label} <b>{f.show(vals[f.k])}</b></label>
              <input id={`be-${f.k}`} type="range" min={0} max={top} step={f.step} value={vals[f.k]}
                onChange={e => setVals(s => ({ ...s, [f.k]: +e.target.value }))} />
              {src[f.k] && <div className="f-src">{src[f.k]}</div>}
            </div>
          )
        })}
        <div style={{ marginTop: 12 }}><button type="button" className="f-btn" onClick={() => setVals(real)}>Back to real numbers</button></div>
      </div>
      <div>
        <div className="f-beout">
          <div><span>Customers needed</span><b>{isFinite(need) ? n0(need) : 'never'}</b></div>
          <div><span>Customers today</span><b>{n0(N)}</b></div>
          <div><span>Still to go</span><b>{isFinite(gap) ? n0(gap) : DASH}</b></div>
          <div><span>Breakeven</span><b style={{ color: mo === 0 ? '#16804a' : mo === null ? '#c62828' : undefined }}>{when}</b></div>
        </div>
        <svg viewBox="0 0 640 260" width="100%" role="img" aria-label="Monthly revenue line against monthly cost line with the breakeven point">
          {ticks.map(v => (
            <g key={v}>
              <line x1="60" x2="620" y1={Y(v)} y2={Y(v)} stroke="#eef0f3" />
              <text x="54" y={Y(v) + 3} fontSize="10" fill="#6b7280" textAnchor="end">{axisUsd(v)}</text>
            </g>
          ))}
          {xt.map(t => <text key={t} x={X(t)} y="236" fontSize="10" fill="#6b7280" textAnchor="middle">{t}</text>)}
          {line(cost, RED)}
          {line(rev, GREEN)}
          {showPoint && (
            <>
              <line x1={bx} x2={bx} y1="20" y2="220" stroke={PINK} strokeDasharray="4 4" />
              <circle cx={bx} cy={by} r="6" fill={PINK} stroke="#fff" strokeWidth="2" />
              <text x={Math.min(bx + 8, 560)} y={by - 10} fontSize="11" fontWeight="600" fill="#111">{when}</text>
            </>
          )}
          <text x="340" y="254" fontSize="10.5" fill="#6b7280" textAnchor="middle">Months from now</text>
          <text x="14" y="120" fontSize="10.5" fill="#6b7280" textAnchor="middle" transform="rotate(-90 14 120)">Dollars per month</text>
        </svg>
        <div className="f-legend">
          <span><i style={{ background: GREEN }} />Revenue per month</span>
          <span><i style={{ background: RED }} />Costs per month</span>
          <span><i style={{ background: PINK, borderRadius: '50%' }} />Breakeven</span>
          <span>x-axis: months from now</span>
        </div>
      </div>
    </div>
  )
}

/* ── Slide-out drawer ─────────────────────────────────────────── */

const safeUrl = (u: any) => (typeof u === 'string' && (/^https?:\/\//i.test(u) || u.startsWith('/')) ? u : null)

function Drawer({ item, onClose }: { item: any; onClose: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])
  const rows: any[] = item.rows || []
  const links: any[] = (item.links || []).filter((l: any) => safeUrl(l.url))
  return (
    <div className="f-drawer-wrap">
      <div className="f-scrim" onClick={onClose} />
      <aside className="f-drawer" role="dialog" aria-label={item.title}>
        <button type="button" className="f-x" aria-label="Close" onClick={onClose}>×</button>
        <h2>{item.title}</h2>
        {item.detail && <div className="f-mut" style={{ fontSize: 12 }}>{item.detail}</div>}
        {isNum(item.amount) && <div className="f-kv"><div><span>Amount</span><b>{usd(item.amount, 2)}</b></div></div>}
        {rows.length > 0 ? (
          <table>
            <thead><tr><th>Date</th><th>What</th><th className="r">Amount</th></tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}><td>{fmtDay(r.date)}</td><td>{r.what}</td><td className="r">{isNum(r.amount) ? usd(r.amount, 2) : DASH}</td></tr>)}</tbody>
          </table>
        ) : <div className="f-note">No transactions listed for this item.</div>}
        {links.length > 0 && (
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            {links.map((l, i) => <a key={i} className={'f-btn ' + (i === 0 ? 'f-p' : '')} href={safeUrl(l.url) as string} target="_blank" rel="noopener noreferrer">{l.label}</a>)}
          </div>
        )}
      </aside>
    </div>
  )
}

/* ── Info texts ───────────────────────────────────────────────── */

const INFO = {
  months: 'Green bars are the money that came in each month. Pink bars are what we spent that month, read from QuickBooks. The table under the chart gives the exact numbers for the last six months, and how many people were paying.\nNet is revenue minus expenses. A negative net means we spent more than we took in that month. The current month is only partly done, so it looks small until the month ends.',
  sources: 'Where this period\'s revenue came from: Stripe subscriptions, firm invoices, Apple in-app purchases, and anything paid outside Stripe such as a check.\nGross is what customers paid. Fees is what Stripe or Apple kept. You keep is gross minus fees. Apple keeps 15 percent and Stripe about 3 percent, so a customer who pays on the website instead of in the app leaves you more of each dollar.',
  cash: 'The balance in the company checking account for each day of the last 12 months. It comes from QuickBooks, so it is as fresh as your last QuickBooks update.\nThe pink dots mark big one-time moves, like an investment coming in or the line of credit being paid back, so a jump in the line is explained.',
  runway: 'How long the cash in the bank would last if nothing changed.\nBurn is expenses minus revenue, averaged over the last three months. Months of runway is cash today divided by that burn. The second figure shows the runway if our costs grew 10 percent every month. The line of credit table shows how much is borrowed and how much is still available.',
  breakeven: 'When monthly revenue grows to cover monthly costs.\nEvery slider starts at our real number, with a note under it on where that number comes from. Drag any slider to try a what-if, like fewer costs or more new customers a month. The chart shows revenue against costs month by month, and the pink dot is where they cross. Back to real numbers puts everything back.\nCustomers needed is fixed costs divided by what each customer leaves after their own cost.',
  expenses: 'What we spent this period, grouped the way QuickBooks groups it, next to the same period last time. The percent shows how much each category went up or down. "new" means nothing was spent there last time.\nThe bars compare categories with each other.',
  cloud: 'Live cloud spending from Amazon (AWS). Month to date is what has been billed so far this month. Forecast is where the month is headed at today\'s pace. The table lists the services costing the most.\nThese numbers come straight from AWS, not QuickBooks, so they are current even when QuickBooks has not been updated.',
  customers: 'A snapshot of the paying customers.\nCost to serve is the monthly cloud cost divided by paying customers. Fees per customer is what Stripe and Apple keep from each one.\nThe small chart is monthly recurring revenue: where it started, what new customers added, what added states added, what lost customers took away, and where it is now.',
  recon: 'Follows each dollar from the customer to the bank to make sure nothing is lost.\nStripe: what customers were charged, what Stripe paid out after its fees, and what we found deposited in QuickBooks. Apple: what people bought and what Apple owes us after its cut; Apple pays about a month after month end.\nThe checks table compares our own records with what Stripe and Apple say. "match" is good, "off" needs a fix, "check" needs a look, and a dash means we could not check.',
  attention: 'Money things that look wrong or still need a look, worst first. Red needs a fix, yellow is worth a look, green is already handled.\nClick an item to see the transactions behind it and links to the other system.',
  opportunities: 'Ways to bring in more money or spend less, found from the data: trials about to end, monthly payers who could switch to a yearly plan, Apple customers who could pay on the website instead, and unused cloud spending.\nOpen "Show people" to see who is involved.',
  states: 'Live paying plans grouped by state, with the yearly value of those plans. Firm plans are listed on their own. Small states are grouped as other states.',
  renewals: 'Money expected over the next 30 days: exactly what each plan will be charged next — Stripe\'s upcoming invoice (with pending seat changes, coupons, credit and tax) and Apple\'s renewal price — the same figures as Manage Users\' Next payment. It also counts free trials that turn into paid plans. It is an expectation, not a promise: a card can fail or a customer can cancel first.',
}

/* ── The page ─────────────────────────────────────────────────── */

export default function FinancialCommandCenter() {
  const [period, setPeriod] = useState('month')
  const [menuOpen, setMenuOpen] = useState(false)
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [forbidden, setForbidden] = useState(false)
  const [connectMsg, setConnectMsg] = useState<string | null>(null)
  const [drawer, setDrawer] = useState<any>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const fs = useFullscreen(rootRef)
  const seq = useRef(0)

  const load = useCallback(async (p: string) => {
    const mine = ++seq.current
    try {
      const r = await fetchWithAuth(`${API_URL}/api/admin/finance/overview?period=${p}`)
      if (mine !== seq.current) return
      if (r.status === 403) { setForbidden(true); return }
      if (!r.ok) throw new Error(String(r.status))
      setData(await r.json())
      setError(null)
    } catch {
      if (mine === seq.current) setError('Could not load the numbers. Trying again in a few minutes.')
    } finally {
      if (mine === seq.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    setLoading(true)
    load(period)
    const t = setInterval(() => load(period), 5 * 60 * 1000)
    return () => clearInterval(t)
  }, [period, load])

  const connectQbo = useCallback(async () => {
    setConnectMsg(null)
    try {
      const r = await fetchWithAuth(`${API_URL}/api/admin/finance/qbo/connect`)
      const j = await r.json().catch(() => ({}))
      if (j && j.url) { window.location.href = j.url; return }
      setConnectMsg((j && j.reason) || 'QuickBooks cannot be connected right now.')
    } catch {
      setConnectMsg('Could not reach the server to connect QuickBooks.')
    }
  }, [])

  if (forbidden) {
    return <div className="fcc f-page"><style>{CSS}</style><div className="f-wrap"><h1>Only the owner can see this page.</h1></div></div>
  }

  const d = data || {}
  const src = d.sources || {}
  const qboOff = !!src.qbo && src.qbo.connected === false
  const qboReason = (own?: string | null) => (qboOff ? src.qbo?.reason || own : own || src.qbo?.reason) || 'QuickBooks is not connected.'
  const sync = fmtSync(src.qbo?.last_sync)
  const monthly: any[] = Array.isArray(d.monthly) ? d.monthly : []
  const cash = d.cash, runway = d.runway, exp = d.expenses, aws = d.cloud?.aws, pc = d.per_customer
  const recon = d.recon, be = d.breakeven, rs = d.revenue_sources
  const attention: any[] = Array.isArray(d.attention) ? d.attention : []
  const opps: any[] = Array.isArray(d.opportunities) ? d.opportunities : []
  const states: any[] = Array.isArray(d.by_state) ? d.by_state : []
  const connect = qboOff ? connectQbo : undefined

  const qboBlock = (b: any) => qboOff || !b || b.available === false
  const expMax = Math.max(1, ...((exp?.rows || []) as any[]).map(r => (isNum(r.amount) ? r.amount : 0)))
  const beOk = be && [be.fixed_month, be.variable_per_customer, be.price_per_customer, be.growth_per_month, be.paying_now].every(isNum)

  return (
    <div className="fcc f-page" ref={rootRef}>
      <style>{CSS}</style>
      <div className="f-wrap">
        <div className="f-top">
          <div className="f-menu">
            <button type="button" className="f-burger" aria-label="Menu" aria-expanded={menuOpen}
              onClick={() => setMenuOpen(o => !o)}><span /><span /><span /></button>
            {menuOpen && (
              <>
                <div className="f-menu-scrim" onClick={() => setMenuOpen(false)} />
                <div className="f-menu-pop" role="menu">
                  <a role="menuitem" className="f-btn" href="/admin/dashboard">← Return to Admin Dashboard</a>
                  <a role="menuitem" className="f-menu-link" href="/admin/command-center">Command Center</a>
                </div>
              </>
            )}
          </div>
          <h1>Financial Command Center</h1>
          <span className="f-sync">
            {src.qbo
              ? (src.qbo.connected
                ? <>QuickBooks <b>{sync ? `synced ${sync}` : 'connected'}</b></>
                : <>QuickBooks <b className="f-dn">not connected</b></>)
              : <>QuickBooks {DASH}</>}
            {' · '}
            {src.stripe ? (src.stripe.ok ? 'Stripe live' : <b className="f-dn">Stripe: {src.stripe.reason || 'not reachable'}</b>) : `Stripe ${DASH}`}
            {src.apple?.note ? ` · ${src.apple.note}` : ''}
          </span>
          <div className="f-seg" role="tablist">
            {PERIODS.map(p => (
              <button key={p.key} type="button" role="tab" aria-selected={period === p.key} className={period === p.key ? 'on' : ''} onClick={() => setPeriod(p.key)}>{p.label}</button>
            ))}
          </div>
          {qboOff && <button type="button" className="f-btn f-p" onClick={connectQbo}>Connect QuickBooks</button>}
          {fs.supported && <button type="button" className="f-btn" onClick={fs.toggle}><FsIcon on={fs.on} /> {fs.on ? 'Exit full screen' : 'Full screen'}</button>}
        </div>
        {connectMsg && <div className="f-banner">{connectMsg}</div>}
        {error && <div className="f-banner">{error}</div>}
        {data && d.available === false && <div className="f-banner">{d.reason || 'Some numbers are not available right now.'}</div>}
        {loading && !data && <div className="f-note" style={{ marginTop: 14 }}>Loading…</div>}

        {data && (
          <>
            {/* 2 · Revenue vs expenses | Where revenue comes from */}
            <div className="f-g2">
              <Card title="Revenue vs expenses" sub="by month · last 12" info={INFO.months}>
                {monthly.length === 0 ? <NoData reason="Monthly numbers are not available right now." /> : (
                  <>
                    <MonthlyBars monthly={monthly} />
                    {qboBlock(exp) && monthly.every(m => !isNum(m.expenses)) && (
                      <div className="f-note">Expenses {DASH} {qboReason(exp?.reason)} {qboOff && <button type="button" className="f-link" onClick={connectQbo}>Connect QuickBooks</button>}</div>
                    )}
                    <table style={{ marginTop: 10 }}>
                      <thead><tr><th>Month</th><th className="r">Revenue</th><th className="r">Expenses</th><th className="r">Net</th><th className="r">Paying customers</th></tr></thead>
                      <tbody>
                        {monthly.slice(-6).reverse().map((m, i) => {
                          const p = dateParts(m.month + '-01')
                          const name = p ? MONTHS[p.m] : m.label
                          return (
                            <tr key={m.month}>
                              <td>{name}{i === 0 ? ' (so far)' : ''}</td>
                              <td className="r">{usdAuto(m.revenue)}</td>
                              <td className="r">{usdAuto(m.expenses)}</td>
                              <td className={'r ' + (isNum(m.net) ? (m.net < 0 ? 'f-dn' : 'f-up') : '')}>{usdAuto(m.net)}</td>
                              <td className="r">{n0(m.paying)}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </>
                )}
              </Card>
              <Card title="Where revenue comes from" sub={d.period?.label} info={INFO.sources}>
                {!rs ? <NoData reason="Revenue sources are not available right now." /> : (
                  <>
                    <table>
                      <thead><tr><th>Source</th><th className="r">Gross</th><th className="r">Fees</th><th className="r">You keep</th></tr></thead>
                      <tbody>
                        {(rs.rows || []).map((r: any) => <tr key={r.key}><td>{r.label}</td><td className="r">{usd(r.gross, 2)}</td><td className="r">{usd(r.fees, 2)}</td><td className="r">{usd(r.net, 2)}</td></tr>)}
                        {rs.total && <tr><td><b>Total</b></td><td className="r"><b>{usd(rs.total.gross, 2)}</b></td><td className="r"><b>{usd(rs.total.fees, 2)}</b></td><td className="r"><b>{usd(rs.total.net, 2)}</b></td></tr>}
                      </tbody>
                    </table>
                    {rs.note && <div className="f-note">{rs.note}</div>}
                  </>
                )}
              </Card>
            </div>

            {/* 3 · Cash | Runway */}
            <div className="f-g2">
              <Card title="Cash in the bank" sub="UCB checking, from QuickBooks · daily balance, last 12 months" info={INFO.cash}>
                {qboBlock(cash) ? <NoData reason={qboReason(cash?.reason)} onConnect={connect} connectMsg={connectMsg} /> : (
                  <>
                    {isNum(cash.balance) && <div className="f-note" style={{ marginTop: 0 }}>Balance {usd(cash.balance)}{cash.as_of ? ` as of ${fmtDay(String(cash.as_of).slice(0, 10))}` : ''}</div>}
                    <CashLine cash={cash} />
                  </>
                )}
              </Card>
              <Card title="Runway" sub="how long the cash lasts" info={INFO.runway}>
                {qboBlock(runway) ? <NoData reason={qboReason(runway?.reason)} onConnect={connect} connectMsg={connectMsg} /> : (
                  <>
                    <div className="f-kv two">
                      <div><span>Cash today</span><b>{usd(runway.cash)}</b></div>
                      <div><span>Avg monthly burn (3 mo)</span><b>{usd(runway.avg_burn_3m)}</b></div>
                      <div><span>Months of runway</span><b>{isNum(runway.months) ? n0(runway.months) : DASH}</b></div>
                      <div><span>Burn if costs grow 10%/mo</span><b>{isNum(runway.months_if_costs_grow_10pct) ? `${n0(runway.months_if_costs_grow_10pct)} mo` : DASH}</b></div>
                    </div>
                    {!isNum(runway.months) && <div className="f-note">{runway.reason || 'Runway is not shown when we are not losing money each month.'}</div>}
                    {(runway.loc || []).length > 0 && (
                      <table>
                        <thead><tr><th>Line of credit</th><th className="r">Owed</th><th className="r">Available</th></tr></thead>
                        <tbody>{runway.loc.map((l: any, i: number) => <tr key={i}><td>{l.name}</td><td className="r">{usd(l.owed)}</td><td className="r">{usd(l.available)}</td></tr>)}</tbody>
                      </table>
                    )}
                  </>
                )}
              </Card>
            </div>

            {/* 4 · Breakeven */}
            <Card title="Breakeven calculator" sub="when revenue covers costs · starts from your real numbers, drag to try others" info={INFO.breakeven} className="f-mt">
              {beOk ? <Breakeven be={be} /> : <NoData reason={qboOff ? qboReason() : 'Breakeven needs fixed costs, which are not available right now.'} onConnect={connect} connectMsg={connectMsg} />}
            </Card>

            {/* 5 · Expenses | Cloud | Per customer */}
            <div className="f-g3">
              <Card title="Expenses" sub="from QuickBooks · this period vs last" info={INFO.expenses}>
                {qboBlock(exp) ? <NoData reason={qboReason(exp?.reason)} onConnect={connect} connectMsg={connectMsg} /> : (
                  <>
                    <table>
                      <thead><tr><th>Category</th><th className="r">Period</th><th className="r">vs last</th><th style={{ width: '28%' }} /></tr></thead>
                      <tbody>
                        {(exp.rows || []).map((r: any, i: number) => (
                          <tr key={i}>
                            <td>{r.category}</td>
                            <td className="r">{usd(r.amount)}</td>
                            <td className={'r ' + (!isNum(r.change_pct) ? 'f-dn' : r.change_pct > 1 ? 'f-dn' : r.change_pct < -1 ? 'f-up' : 'f-mut')}>
                              {isNum(r.change_pct) ? `${r.change_pct > 0 ? '+' : r.change_pct < 0 ? '−' : ''}${Math.abs(Math.round(r.change_pct))}%` : (isNum(r.prev) && r.prev > 0 ? DASH : 'new')}{/* num-ok: finance percent change */}
                            </td>
                            <td><div className="f-bar"><i style={{ width: `${isNum(r.amount) ? Math.max(2, (r.amount / expMax) * 100) : 0}%`, background: PINKBAR }} /></div></td>
                          </tr>
                        ))}
                        {isNum(exp.total) && <tr><td><b>Total</b></td><td className="r"><b>{usd(exp.total)}</b></td><td className="r f-mut">{isNum(exp.prev_total) ? `was ${usd(exp.prev_total)}` : ''}</td><td /></tr>}
                      </tbody>
                    </table>
                  </>
                )}
              </Card>
              <Card title="Cloud costs, live" sub="Amazon AWS" info={INFO.cloud}>
                {!aws || aws.available === false ? <NoData reason={aws?.reason || 'AWS costs are not available right now.'} /> : (
                  <>
                    <div className="f-kv">
                      <div><span>AWS month to date</span><b>{usd(aws.month_to_date)}</b></div>
                      <div><span>AWS month forecast</span><b>{usd(aws.projected_month)}</b></div>
                      <div><span>AWS last month</span><b>{usd(aws.last_month)}</b></div>
                    </div>
                    {(aws.top || []).length > 0 && (
                      <table>
                        <thead><tr><th>Top services</th><th className="r">This month</th><th className="r">Last month</th></tr></thead>
                        <tbody>{aws.top.map((t: any, i: number) => <tr key={i}><td>{t.service}</td><td className="r">{usd(t.mtd)}</td><td className="r">{usd(t.last_month)}</td></tr>)}</tbody>
                      </table>
                    )}
                  </>
                )}
              </Card>
              <Card title="Per customer" sub="this period" info={INFO.customers}>
                {!pc ? <NoData reason="Customer numbers are not available right now." /> : (
                  <>
                    <div className="f-kv">
                      <div><span>Paying customers</span><b>{n0(pc.paying)}</b></div>
                      <div><span>Avg paid / month</span><b>{usd(pc.avg_paid_month, 2)}</b></div>
                      <div><span>Cost to serve each</span><b>{usd(pc.cost_to_serve)}</b></div>
                      <div><span>New this month</span><b className="f-up">{isNum(pc.new_month) ? `+${n0(pc.new_month)}` : DASH}</b></div>
                      <div><span>Lost this month</span><b className="f-dn">{isNum(pc.lost_month) ? `−${n0(Math.abs(pc.lost_month))}` : DASH}</b></div>
                      <div><span>Fees per customer</span><b>{usd(pc.fees_per_customer, 2)}</b></div>
                    </div>
                    <div className="f-ct" style={{ marginTop: 6 }}><h3 style={{ fontSize: '12.5px' }}>Monthly revenue change</h3><small>start · new · added states · lost · now</small></div>
                    {d.mrr_move ? <Waterfall m={d.mrr_move} /> : <div className="f-note">Monthly revenue change: {DASH}</div>}
                  </>
                )}
              </Card>
            </div>

            {/* 6 · Paid correctly | Attention */}
            <div className="f-g2">
              <Card title="Are we getting paid correctly?" sub="every charge followed to the bank" info={INFO.recon}>
                {!recon ? <NoData reason="The payment checks are not available right now." /> : (
                  <>
                    {recon.stripe_flow && (
                      <>
                        <div className="f-flowh">Stripe</div>
                        <div className="f-flow">
                          <div className="f-fb"><b>{usd(recon.stripe_flow.charged, 2)}</b><span>charged to customers</span></div>
                          <span className="f-arrow">→</span>
                          <div className="f-fb"><b>{usd(recon.stripe_flow.paid_out, 2)}</b><span>paid out by Stripe (after fees)</span></div>
                          <span className="f-arrow">→</span>
                          {isNum(recon.stripe_flow.deposited_matched)
                            ? <div className="f-fb f-fbg"><b>{usd(recon.stripe_flow.deposited_matched, 2)}</b><span>deposited · matched in QuickBooks{isNum(recon.stripe_flow.unmatched_payouts) && recon.stripe_flow.unmatched_payouts > 0 ? ` · ${recon.stripe_flow.unmatched_payouts} not matched` : ''}</span></div>
                            : <div className="f-fb f-fbw"><b>{DASH}</b><span>{qboOff ? 'needs QuickBooks to check' : 'not checked yet'}</span></div>}
                        </div>
                        {recon.stripe_flow.note && <div className="f-note" style={{ marginTop: 0 }}>{recon.stripe_flow.note}</div>}
                      </>
                    )}
                    {recon.apple_flow && (
                      <>
                        <div className="f-flowh">Apple</div>
                        <div className="f-flow">
                          <div className="f-fb"><b>{usd(recon.apple_flow.bought, 2)}</b><span>bought in the app</span></div>
                          <span className="f-arrow">→</span>
                          <div className="f-fb"><b>{usd(recon.apple_flow.proceeds_est, 2)}</b><span>Apple proceeds (estimate, after its cut)</span></div>
                        </div>
                        {recon.apple_flow.note && <div className="f-note" style={{ marginTop: 0 }}>{recon.apple_flow.note}</div>}
                      </>
                    )}
                    <div className="f-flowh" style={{ marginTop: 10 }}>Our records vs Stripe and Apple</div>
                    {(recon.checks || []).length === 0 ? <div className="f-note">No checks available.</div> : (
                      <table>
                        <thead><tr><th>Check</th><th className="r">Ours</th><th className="r">Theirs</th><th /></tr></thead>
                        <tbody>
                          {recon.checks.map((c: any, i: number) => (
                            <tr key={i} title={c.note || undefined}>
                              <td>{c.label}{c.note && <div className="f-mut" style={{ fontSize: 11 }}>{c.note}</div>}</td>
                              <td className="r">{cell(c.ours)}</td>
                              <td className="r">{cell(c.theirs)}</td>
                              <td><Pill kind={c.status === 'match' ? 'g' : c.status === 'off' ? 'b' : c.status === 'check' ? 'w' : 'n'}>{c.status === 'unknown' || !c.status ? 'unknown' : c.status}</Pill></td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </>
                )}
              </Card>
              <Card title="Needs your attention" sub="money things to check" info={INFO.attention}>
                {attention.length === 0 ? <div className="f-note" style={{ marginTop: 0 }}>Nothing to check right now.</div> : attention.map((a, i) => (
                  <div className="f-ex" key={i}>
                    <span className="f-dot" style={{ background: a.level === 'bad' ? '#c62828' : a.level === 'warn' ? '#9a6200' : '#16804a' }} />
                    <span><b>{a.title}</b>{a.detail && <><br /><span className="f-mut">{a.detail}</span></>}</span>
                    <span className="f-mut">{isNum(a.amount) ? usdAuto(a.amount) : ''}</span>
                    {a.level === 'good' && !(a.rows?.length || a.links?.length)
                      ? <Pill kind="g">done</Pill>
                      : <button type="button" className="f-btn" onClick={() => setDrawer(a)}>Open</button>}
                  </div>
                ))}
              </Card>
            </div>

            {/* 6a · Why people cancelled (owner 12/22) */}
            <Card title="Why people cancelled" sub="answers from the thank-you email" info={CANCEL_FEEDBACK_INFO} className="f-mt">
              <FinanceCancelFeedback />
            </Card>

            {/* Questionnaire answers (owner 12/28) */}
            <Card title="Questionnaire answers" sub="five questions asked in the phone app" info={QUESTIONNAIRE_INFO} className="f-mt">
              <FinanceQuestionnaire />
            </Card>

            {/* 6b · Reconciliation: every payment, by month, against QuickBooks */}
            <Card title="Reconciliation" sub="every payment, by month, against QuickBooks" info={RECON_INFO} className="f-mt">
              <FinanceReconciliation />
            </Card>

            {/* 7 · Opportunities | By state | Coming in */}
            <div className="f-g3">
              <Card title="Opportunities" sub="money we can win or save" info={INFO.opportunities}>
                {opps.length === 0 ? <div className="f-note" style={{ marginTop: 0 }}>No opportunities found right now.</div> : opps.map((o, i) => (
                  <div className="f-opp" key={i}>
                    <b>{o.title}</b><span className="f-amt">{o.value_label || DASH}</span>
                    <small>{o.detail}</small>
                    {(o.people || []).length > 0 && (
                      <details className="f-people"><summary>Show people</summary>
                        {o.people.map((p: any, j: number) => <div key={j}>{p.name || DASH}{p.email ? <span className="f-mut"> · {p.email}</span> : null}</div>)}
                      </details>
                    )}
                  </div>
                ))}
              </Card>
              <Card title="Revenue per state" sub="live plans · yearly value" info={INFO.states}>
                {states.length === 0 ? <NoData reason="State numbers are not available right now." /> : (
                  <table>
                    <thead><tr><th>State</th><th className="r">Customers</th><th className="r">Yearly</th></tr></thead>
                    <tbody>{states.map((s, i) => <tr key={i}><td>{s.state}</td><td className="r">{n0(s.customers)}</td><td className="r">{usd(s.annual)}</td></tr>)}</tbody>
                  </table>
                )}
              </Card>
              <Card title="Coming in" sub="next 30 days · scheduled renewals" info={INFO.renewals}>
                {!d.renewals || !(d.renewals.weeks || []).length ? <NoData reason="Renewal dates are not available right now." /> : (
                  <>
                    <Renewals weeks={d.renewals.weeks} />
                    <div className="f-note">{usd(d.renewals.total)} expected{isNum(d.renewals.trials_turning_paid) ? ` · includes ${n0(d.renewals.trials_turning_paid)} trial${d.renewals.trials_turning_paid === 1 ? '' : 's'} turning paid` : ''}{d.renewals.amount_unknown ? ` · ${n0(d.renewals.amount_unknown)} amount${d.renewals.amount_unknown === 1 ? '' : 's'} not known` : ''}</div>
                  </>
                )}
              </Card>
            </div>
          </>
        )}
      </div>
      {drawer && <Drawer item={drawer} onClose={() => setDrawer(null)} />}
    </div>
  )
}

/* ── Styles (light, scoped under .fcc) ────────────────────────── */

const CSS = `
.fcc{--bg:#f4f5f7;--card:#fff;--line:#e3e5e9;--grid:#eef0f3;--ink:#111418;--ink2:#3d434d;--ink3:#6b7280;--pink:#e0399f;--pinkbg:#fde7f4;--good:#16804a;--goodbg:#e3f5ea;--bad:#c62828;--badbg:#fdecec;--warn:#9a6200;--warnbg:#fff4dc;--blue:#2563eb}
.fcc,.fcc *{box-sizing:border-box}
.fcc.f-page{background:var(--bg);color:var(--ink);font:14px/1.35 Inter,system-ui,-apple-system,sans-serif;min-height:100vh;overflow:auto}
.fcc .f-wrap{max-width:1440px;margin:0 auto;padding:96px 20px 40px}
.fcc h1{font-size:22px;margin:0;color:var(--ink)}
.fcc h2{margin:0 0 4px;font-size:17px;color:var(--ink)}
.fcc h3{margin:0;font-size:16px;color:var(--ink)}
.fcc .f-top{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.fcc .f-menu{position:relative}
.fcc .f-burger{width:38px;height:38px;border-radius:10px;border:1px solid var(--line, #e3e5e9);background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;cursor:pointer;box-shadow:0 1px 2px rgba(16,24,40,.06)}
.fcc .f-burger span{display:block;width:16px;height:2px;border-radius:1px;background:#111}
.fcc .f-menu-scrim{position:fixed;inset:0;z-index:40}
.fcc .f-menu-pop{position:absolute;top:46px;left:0;z-index:41;background:#fff;border:1px solid #e3e5e9;border-radius:12px;padding:8px;display:flex;flex-direction:column;gap:4px;min-width:240px;box-shadow:0 10px 30px rgba(16,24,40,.15)}
.fcc .f-menu-pop .f-btn{text-align:center;padding:9px 12px;font-size:13px}
.fcc .f-menu-link{display:block;padding:8px 12px;border-radius:8px;color:#111;text-decoration:none;font-size:13px}
.fcc .f-menu-link:hover{background:#f4f5f7}
.fcc .f-sync{font-size:12px;color:var(--ink3)}.fcc .f-sync b{color:var(--good)}
.fcc .f-seg{display:flex;background:#e4e4e7;border-radius:999px;padding:3px;margin-left:auto}
.fcc .f-seg button{padding:5px 12px;border-radius:999px;font-size:12px;border:0;background:transparent;color:var(--ink);cursor:pointer}
.fcc .f-seg .on{background:#fff;font-weight:600;box-shadow:0 0 0 1px var(--line)}
.fcc .f-btn{display:inline-block;border:0;border-radius:8px;padding:7px 12px;font:inherit;font-size:12px;background:#e4e4e7;color:#111;font-weight:600;cursor:pointer;text-decoration:none}
.fcc .f-btn.f-p{background:var(--pink);color:#fff}
.fcc .f-link{border:0;background:none;padding:0;color:var(--pink);font:inherit;font-weight:600;cursor:pointer;text-decoration:underline}
.fcc .f-banner{margin-top:12px;background:var(--warnbg);border:1px solid #f2c26b;color:var(--warn);border-radius:10px;padding:8px 12px;font-size:13px}
.fcc .f-card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 18px;box-shadow:0 1px 2px rgba(16,24,40,.06),0 6px 16px rgba(16,24,40,.08);min-width:0;position:relative}
.fcc .f-ct{display:flex;align-items:baseline;gap:8px;margin-bottom:8px}
.fcc .f-ct small{color:var(--ink3);font-size:11.5px}
.fcc .f-i{margin-left:auto;width:18px;height:18px;border-radius:50%;background:var(--blue);color:#fff;font-size:11px;font-weight:700;display:grid;place-items:center;flex:none;border:0;cursor:pointer;padding:0;align-self:center}
.fcc .f-info{position:absolute;z-index:5;top:42px;right:12px;width:min(360px,calc(100% - 24px));background:#fff;border:1px solid var(--line);border-radius:10px;padding:12px 30px 12px 14px;box-shadow:0 8px 24px rgba(16,24,40,.18);font-size:12.5px;color:var(--ink2)}
.fcc .f-info p{margin:0 0 8px}.fcc .f-info p:last-child{margin:0}
.fcc .f-x{position:absolute;top:6px;right:8px;border:0;background:none;font-size:20px;line-height:1;color:var(--ink3);cursor:pointer}
.fcc .f-mt{margin-top:10px}
.fcc .f-g2{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);gap:10px;margin-top:10px}
.fcc .f-g3{display:grid;grid-template-columns:repeat(auto-fit,minmax(380px,1fr));gap:10px;margin-top:10px}
.fcc table{width:100%;border-collapse:collapse;font-size:13.5px}
.fcc th{text-align:left;color:var(--ink3);font-weight:500;padding:5px 6px;border-bottom:1px solid var(--line)}
.fcc td{padding:8px 6px;border-bottom:1px solid var(--grid);color:var(--ink)}
.fcc td.r,.fcc th.r{text-align:right;font-variant-numeric:tabular-nums}
.fcc .f-up{color:var(--good)}.fcc .f-dn{color:var(--bad)}.fcc .f-mut{color:var(--ink3)}
.fcc .f-bar{height:8px;border-radius:4px;background:var(--grid);overflow:hidden}.fcc .f-bar i{display:block;height:100%;border-radius:4px}
.fcc .f-pill{display:inline-block;font-size:11px;font-weight:600;padding:2px 8px;border-radius:999px}
.fcc .f-pg{background:var(--goodbg);color:var(--good)}.fcc .f-pb{background:var(--badbg);color:var(--bad)}.fcc .f-pw{background:var(--warnbg);color:var(--warn)}.fcc .f-pn{background:#e4e4e7;color:var(--ink3)}
.fcc .f-flowh{font-size:12px;font-weight:600;margin:2px 0}
.fcc .f-flow{display:grid;grid-template-columns:1fr auto 1fr auto 1fr;align-items:center;gap:6px;margin:6px 0 10px}
.fcc .f-fb{border:1px solid var(--line);border-radius:10px;padding:8px 10px;text-align:center}.fcc .f-fb b{display:block;font-size:18px}.fcc .f-fb span{font-size:11px;color:var(--ink3)}
.fcc .f-fbg{border-color:#9fd8b6;background:#f3fbf6}.fcc .f-fbw{border-color:#f2c26b;background:#fffaf0}
.fcc .f-arrow{color:var(--ink3);font-size:18px}
.fcc .f-ex{display:grid;grid-template-columns:20px minmax(0,1fr) auto auto;gap:8px;align-items:center;padding:7px 0;border-bottom:1px solid var(--grid);font-size:12.5px}
.fcc .f-dot{width:10px;height:10px;border-radius:50%}
.fcc .f-opp{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 10px;padding:8px 0;border-bottom:1px solid var(--grid)}
.fcc .f-opp b{font-size:13px}.fcc .f-amt{font-weight:700;color:var(--good);text-align:right}.fcc .f-opp small{color:var(--ink3);grid-column:1/-1}
.fcc .f-people{grid-column:1/-1;font-size:12px;color:var(--ink2)}.fcc .f-people summary{cursor:pointer;color:var(--pink);font-weight:600}
.fcc .f-legend{display:flex;gap:14px;flex-wrap:wrap;font-size:11.5px;color:var(--ink3);margin-top:4px}
.fcc .f-legend i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;vertical-align:-1px}
.fcc .f-kv{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:10px 0}.fcc .f-kv.two{grid-template-columns:repeat(2,1fr)}
.fcc .f-kv div{border:1px solid var(--line);border-radius:10px;padding:7px 9px}.fcc .f-kv span{font-size:11px;color:var(--ink3)}.fcc .f-kv b{display:block;font-size:17px}
.fcc .f-note{font-size:12px;color:var(--ink3);margin-top:6px}
.fcc .f-nodata{padding:18px 6px;color:var(--ink3);font-size:13px;display:flex;flex-direction:column;gap:8px;align-items:flex-start}
.fcc .f-dash{font-size:28px;font-weight:700;color:var(--ink3);line-height:1}
.fcc .f-be{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);gap:22px}
.fcc .f-be label{display:block;font-size:12.5px;color:var(--ink2);margin:10px 0 2px}.fcc .f-be label b{float:right;color:var(--ink);font-variant-numeric:tabular-nums}
.fcc .f-be input[type=range]{width:100%;accent-color:var(--pink)}
.fcc .f-src{font-size:11px;color:var(--ink3)}
.fcc .f-beout{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:8px}
.fcc .f-beout div{border:1px solid var(--line);border-radius:10px;padding:8px 10px}.fcc .f-beout span{font-size:11.5px;color:var(--ink3)}.fcc .f-beout b{display:block;font-size:20px}
.fcc .f-drawer-wrap{position:fixed;inset:0;z-index:60;display:flex;justify-content:flex-end}
.fcc .f-scrim{position:absolute;inset:0;background:rgba(17,20,24,.35)}
.fcc .f-drawer{position:relative;width:min(520px,100%);height:100%;overflow:auto;background:#fff;box-shadow:-8px 0 24px rgba(16,24,40,.12);padding:20px 22px;border-left:1px solid var(--line);color:var(--ink)}
.fcc .f-drawer .f-x{top:12px;right:16px}
@media (max-width:900px){
  .fcc .f-be,.fcc .f-beout{grid-template-columns:1fr}
  .fcc .f-g2,.fcc .f-g3{grid-template-columns:1fr}
  .fcc .f-flow{grid-template-columns:1fr}.fcc .f-arrow{display:none}
  .fcc .f-seg{margin-left:0}
}
`
