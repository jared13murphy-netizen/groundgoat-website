'use client'

/**
 * Auction company analysis (owner, Cody, Brandt only) — ONE page.
 *
 * NO BRANDING (owner 12/7): nothing on this page may say the host site's
 * name: no logo, header, footer, tab title or wording. It is due to move to
 * a separate website, so it also depends on nothing but its one data feed.
 *
 * Layout (owner 12/14: "one page, not multiple"):
 *   1. the map, with a company filter beside it (every company has its own colour)
 *   2. the side-by-side table and the month grid, for the companies ticked in the filter
 *   3. a slide-out panel for whatever is clicked: a company, a number, a map dot, a county
 *
 * One fetch (/api/admin/acquisition-analysis) returns every auction tract on
 * file; everything is counted from those rows in ./analysis.ts. Facts only.
 */
import React, { useEffect, useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import fetchWithAuth from '@/lib/fetchWithAuth'
import {
  Feed, Entity, XRow, Stats, prepare, stats, overlap, monthsBetween, monthLabel, neighborMatches, median, countyKey,
  n0, n1, ac2, rating1, usd0, usdM, pct0, signedPct, fmtDate, toCsv, DASH,
} from './analysis'
import { acresValue, roundHalfUp } from '@/lib/numberFormat'
import type { CountyPick, MapShade } from './AcqMap'

const AcqMap = dynamic(() => import('./AcqMap'), { ssr: false, loading: () => <div className="aq-note">Loading the map…</div> })

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://api.groundgoat.com'
const PALETTE = ['#e0399f', '#2563eb', '#16a34a', '#f59e0b', '#7c3aed', '#0891b2', '#dc2626', '#65a30d', '#ea580c', '#4f46e5', '#0d9488', '#be123c', '#a16207', '#9333ea', '#0369a1']
const TITLE = 'Auction company analysis'

const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }

/** A distinct colour for every company beyond the main 15 (golden-angle hues, three tones). */
function hsl(h: number, s: number, l: number): string {
  s /= 100; l /= 100
  const k = (n: number) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1))))).toString(16).padStart(2, '0')
  return `#${f(0)}${f(8)}${f(4)}`
}
const extraColor = (i: number) => hsl((i * 137.508 + 20) % 360, [70, 55, 80][i % 3], [42, 55, 32][i % 3])

type Panel =
  | { t: 'company'; id: string }
  | { t: 'metric'; id: string; k: string }
  | { t: 'auction'; l: string }
  | { t: 'county'; c: CountyPick }
  | { t: 'state'; st: string; name: string }

interface Metric { k: string; label: string; tip: string; v: (id: string) => number | null; f: (v: any) => string }

interface Ctx {
  feed: Feed; prep: ReturnType<typeof prepare>; subject: Entity
  colorOf: (id: string) => string; labelOf: (id: string) => string; S: (id: string) => Stats
  from: string; to: string; months: string[]; inPeriod: XRow[]; byEntity: Record<string, XRow[]>; firstSeen: Record<string, string>
  on: Set<string>; metrics: Metric[]; open: (p: Panel) => void
}

export default function AuctionCompanyAnalysis() {
  const [feed, setFeed] = useState<Feed | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [from, setFrom] = useState('2026-01')
  const [to, setTo] = useState(thisMonth())
  const [on, setOn] = useState<Set<string> | null>(null)
  const [stack, setStack] = useState<Panel[]>([])
  const [shade, setShade] = useState<MapShade>('none')
  const [noSale, setNoSale] = useState(false)
  const [q, setQ] = useState('')
  const [grid, setGrid] = useState<'auctions' | 'acres'>('auctions')
  const [sort, setSort] = useState<{ k: string; dir: 1 | -1 }>({ k: 'acres', dir: -1 })

  useEffect(() => {
    let dead = false
    fetchWithAuth(`${API_URL}/api/admin/acquisition-analysis`)
      .then(async r => {
        if (dead) return
        if (r.status === 403) { setError('This page is limited to Jared, Cody and Brandt.'); return }
        if (!r.ok) { setError(`The data did not load (error ${r.status}). Reload to try again.`); return }
        setFeed(await r.json())
      })
      .catch(() => { if (!dead) setError('The data did not load. Reload to try again.') })
    return () => { dead = true }
  }, [])

  // Unbranded tab: own title and a blank icon while this page is open.
  useEffect(() => {
    const oldTitle = document.title
    document.title = TITLE
    const icons = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"], link[rel="apple-touch-icon"]'))
    const old = icons.map(l => l.href)
    icons.forEach(l => { l.href = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E' })
    const t = setInterval(() => { if (document.title !== TITLE) document.title = TITLE }, 1500)
    return () => { clearInterval(t); document.title = oldTitle; icons.forEach((l, i) => { l.href = old[i] }) }
  }, [])

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setStack([]) }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])

  const prep = useMemo(() => (feed ? prepare(feed) : null), [feed])
  const allMonths = useMemo(() => {
    if (!prep || !prep.rows.length) return [] as string[]
    const last = prep.rows[prep.rows.length - 1].m
    return monthsBetween(prep.rows[0].m, last > thisMonth() ? last : thisMonth())
  }, [prep])
  const inPeriod = useMemo(() => (prep ? prep.rows.filter(r => r.m >= from && r.m <= to) : []), [prep, from, to])
  const months = useMemo(() => monthsBetween(from, to), [from, to])
  const byEntity = useMemo(() => {
    const g: Record<string, XRow[]> = {}
    for (const r of inPeriod) (g[r.e] ||= []).push(r)
    return g
  }, [inPeriod])
  const statOf = useMemo(() => {
    const out: Record<string, Stats> = {}
    for (const id in byEntity) out[id] = stats(byEntity[id])
    return out
  }, [byEntity])
  const firstSeen = useMemo(() => {
    const out: Record<string, string> = {}
    if (prep) for (const r of prep.rows) if (!out[r.e]) out[r.e] = r.d
    return out
  }, [prep])
  const colors = useMemo(() => {
    const c: Record<string, string> = {}
    if (prep) { let f = 0, x = 0; for (const e of prep.entities) c[e.id] = e.featured ? PALETTE[f++ % PALETTE.length] : extraColor(x++) }
    return c
  }, [prep])
  const featuredIds = useMemo(() => (prep ? prep.entities.filter(e => e.featured).map(e => e.id) : []), [prep])
  const onSet = useMemo(() => on || new Set(featuredIds), [on, featuredIds])
  // Timeline under the map heading: auctions sold each month on file by the ticked companies.
  const perMonth = useMemo(() => {
    const g: Record<string, Set<string>> = {}
    if (prep) for (const r of prep.rows) if (r.s === 1 && onSet.has(r.e)) (g[r.m] ||= new Set()).add(r.l)
    const out: Record<string, number> = {}
    for (const m in g) out[m] = g[m].size
    return out
  }, [prep, onSet])
  const shown = useMemo(() => inPeriod.filter(r => onSet.has(r.e) && (noSale || r.s === 1)), [inPeriod, onSet, noSale])

  if (error) return <Shell><div className="aq-card"><b>{error}</b></div></Shell>
  if (!feed || !prep) return <Shell><div className="aq-note">Loading auction data…</div></Shell>

  const subject = prep.byId[feed.subject_key]
  const empty = stats([])
  const S = (id: string) => statOf[id] || empty
  const subj = S(subject.id)
  const colorOf = (id: string) => colors[id] || '#8b95a5'
  const labelOf = (id: string) => prep.byId[id]?.label || ''
  const open = (p: Panel) => setStack(s => [...s, p])

  const metrics: Metric[] = [
    { k: 'auctions', label: 'Auctions sold', tip: 'Auction listings with at least one tract that sold.', v: id => S(id).auctions, f: n0 },
    { k: 'tracts', label: 'Tracts sold', tip: 'Individual tracts that sold at those auctions.', v: id => S(id).tracts, f: n0 },
    { k: 'acres', label: 'Acres sold', tip: 'Acres added up over the sold tracts.', v: id => S(id).acres, f: ac2 },
    { k: 'dollars', label: 'Sale total', tip: 'Sale prices added up over the sold tracts.', v: id => S(id).dollars, f: usdM },
    { k: 'ppa', label: '$/acre, all tracts', tip: 'Sale total ÷ acres sold. Houses, buildings and small lots are in this number.', v: id => S(id).ppa, f: usd0 },
    { k: 'crop', label: 'Cropland median $/acre', tip: 'The middle price of sold tracts that are 20+ acres and at least 75% tillable. The cleanest land-price figure here.', v: id => S(id).cropMedianPpa, f: usd0 },
    { k: 'apa', label: 'Acres per auction', tip: 'Acres sold ÷ auctions sold.', v: id => S(id).acresPerAuction, f: ac2 },
    { k: 'till', label: 'Tillable share', tip: 'Tillable acres ÷ total acres of the sold tracts.', v: id => S(id).tillShare, f: pct0 },
    { k: 'states', label: 'States', tip: 'States with at least one tract sold.', v: id => S(id).states.length, f: n0 },
    { k: 'counties', label: 'Counties', tip: 'Counties with at least one tract sold.', v: id => S(id).counties.length, f: n0 },
    { k: 'shared', label: `Counties shared with ${short(subject.label)}`, tip: `Counties where both this company and ${subject.label} sold ground in these dates.`, v: id => (id === subject.id ? null : overlap(S(id), subj).sharedCounties), f: n0 },
    { k: 'sharedAc', label: `Acres inside ${short(subject.label)} counties`, tip: `Share of this company's sold acres that sit in counties where ${subject.label} also sold.`, v: id => (id === subject.id ? null : overlap(S(id), subj).acresShare), f: pct0 },
    { k: 'nosale', label: 'No-sale tracts on file', tip: 'Tracts that went to auction and did not sell. Companies often take these down, so the true count can be higher.', v: id => S(id).noSaleTracts, f: n0 },
  ]
  const ctx: Ctx = { feed, prep, subject, colorOf, labelOf, S, from, to, months, inPeriod, byEntity, firstSeen, on: onSet, metrics, open }

  const setPreset = (k: string) => {
    const now = thisMonth()
    if (k === 'year') { setFrom(`${now.slice(0, 4)}-01`); setTo(now) }
    if (k === '12m') { const all = monthsBetween('2000-01', now); setFrom(all[all.length - 12]); setTo(now) }
    if (k === 'all') { setFrom(allMonths[0]); setTo(now) }
  }

  /* company filter */
  const ranked = [...prep.entities].sort((a, b) => S(b.id).auctions - S(a.id).auctions || a.label.localeCompare(b.label))
  const listed = ranked.filter(e => !q.trim() || e.label.toLowerCase().includes(q.trim().toLowerCase()))
  const toggle = (id: string) => setOn(() => { const n = new Set(onSet); n.has(id) ? n.delete(id) : n.add(id); return n })
  const pickAll = () => setOn(new Set(prep.entities.map(e => e.id)))
  const pickNone = () => setOn(new Set())
  const pickTop = () => setOn(new Set(ranked.slice(0, 10).map(e => e.id)))
  const pickMain = () => setOn(new Set(featuredIds))

  /* table */
  const col = metrics.find(c => c.k === sort.k) || metrics[2]
  const tableRows = [subject, ...ranked.filter(e => onSet.has(e.id) && e.id !== subject.id).sort((a, b) => ((col.v(a.id) ?? -1) - (col.v(b.id) ?? -1)) * sort.dir)]
  const clickCol = (k: string) => setSort(s => (s.k === k ? { k, dir: (s.dir * -1) as 1 | -1 } : { k, dir: -1 }))
  const csv = () => download('auction-company-summary.csv', toCsv(
    ['Company', 'First auction on file', ...metrics.map(c => c.label)],
    tableRows.map(e => [e.label, firstSeen[e.id] || '', ...metrics.map(c => { const v = c.v(e.id); return v == null ? '' : roundHalfUp(v, 2) })]),
  ))
  const maxCell = Math.max(1, ...tableRows.flatMap(e => months.map(m => S(e.id).months[m]?.[grid] || 0)))
  const top = stack[stack.length - 1]
  const shownSold = shown.filter(r => r.s === 1)

  return (
    <Shell>
      <header className="aq-head">
        <div>
          <Link href="/admin/dashboard" className="aq-back">← Back</Link>
          <h1>{TITLE}</h1>
          <p>Tracked real estate auctions, each company beside {subject.label}. Facts only. Click any company, number or map dot for the detail.</p>
        </div>
        <div className="aq-period">
          <div className="aq-lbl">Auction dates</div>
          <div className="aq-row">
            <select value={from} onChange={e => setFrom(e.target.value)}>{allMonths.filter(m => m <= to).map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}</select>
            <span>to</span>
            <select value={to} onChange={e => setTo(e.target.value)}>{allMonths.filter(m => m >= from).map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}</select>
          </div>
          <div className="aq-row">
            <button type="button" className="aq-btn" onClick={() => setPreset('year')}>This year</button>
            <button type="button" className="aq-btn" onClick={() => setPreset('12m')}>Last 12 months</button>
            <button type="button" className="aq-btn" onClick={() => setPreset('all')}>Everything on file</button>
          </div>
        </div>
      </header>

      <section className="aq-card">
        <div className="aq-ct"><h2>Map</h2>
          <small><b>{n0(shownSold.length)}</b> sold tracts from <b>{n0(new Set(shownSold.map(r => r.l)).size)}</b> auctions by <b>{onSet.size}</b> {onSet.size === 1 ? 'company' : 'companies'} · click a dot for the auction, a county for its month-by-month</small>
          <div className="aq-seg">
            <button type="button" className={shade === 'none' ? 'on' : ''} onClick={() => setShade('none')}>Dots only</button>
            <button type="button" className={shade === 'shareState' ? 'on' : ''} onClick={() => setShade('shareState')} title="Each state takes the colour of the ticked company that sold the most acres there">Market share by state</button>
            <button type="button" className={shade === 'shareCounty' ? 'on' : ''} onClick={() => setShade('shareCounty')}>by county</button>
            <button type="button" className={shade === 'acres' ? 'on' : ''} onClick={() => setShade('acres')}>County acres</button>
            <button type="button" className={shade === 'auctions' ? 'on' : ''} onClick={() => setShade('auctions')}>County auctions</button>
          </div>
          <label className="aq-check"><input type="checkbox" checked={noSale} onChange={e => setNoSale(e.target.checked)} /> Show no-sale tracts</label>
        </div>
        <Timeline months={allMonths} counts={perMonth} from={from} to={to} onPick={(a, b) => { setFrom(a); setTo(b) }} />
        <div className="aq-mapwrap">
          <div className="aq-filter">
            <div className="top">
              <div className="aq-lbl">Companies on the map and in the tables</div>
              <div className="aq-row" style={{ marginTop: 0 }}>
                <button type="button" className="aq-btn" onClick={pickAll}>All {prep.entities.length}</button>
                <button type="button" className="aq-btn" onClick={pickNone}>None</button>
                <button type="button" className="aq-btn" onClick={pickTop}>Top 10</button>
                <button type="button" className="aq-btn" onClick={pickMain}>Main {featuredIds.length}</button>
              </div>
              <input type="text" placeholder="Find a company…" value={q} onChange={e => setQ(e.target.value)} />
            </div>
            <div className="list">
              {listed.map(e => (
                <div key={e.id} className={'aq-co' + (onSet.has(e.id) ? '' : ' off')} onClick={() => toggle(e.id)} title={onSet.has(e.id) ? 'Click to hide' : 'Click to show'}>
                  <i style={{ background: colorOf(e.id), borderColor: colorOf(e.id) }} />
                  <span className="nm">{e.label}</span>
                  <span className="ct">{S(e.id).auctions}</span>
                  <button type="button" className="go" title="Open details" onClick={ev => { ev.stopPropagation(); open({ t: 'company', id: e.id }) }}>details</button>
                </div>
              ))}
              {listed.length === 0 && <div className="aq-note" style={{ padding: 16 }}>No company matches.</div>}
            </div>
          </div>
          <AcqMap rows={shown} allRows={inPeriod} colorOf={colorOf} labelOf={labelOf} metric={shade} height={680}
            selected={top?.t === 'county' ? top.c : null} focusListing={top?.t === 'auction' ? top.l : null}
            onCounty={c => c && setStack([{ t: 'county', c }])} onDot={l => setStack([{ t: 'auction', l }])} onState={(st, name) => setStack([{ t: 'state', st, name }])} />
        </div>
        <p className="aq-fine">The number beside each company is its auctions sold in these dates. Top 10 picks the ten with the most.</p>
      </section>

      <section className="aq-card">
        <div className="aq-ct"><h2>Side by side</h2><small>{monthLabel(from)} to {monthLabel(to)} · the companies ticked above · click a heading to sort, a name or a number for detail</small>
          <button type="button" className="aq-btn" onClick={csv}>Download as a spreadsheet</button></div>
        <div className="aq-scroll" style={{ maxHeight: 640, overflowY: 'auto' }}>
          <table className="aq-table">
            <thead><tr><th className="l">Company</th>{metrics.map(c => <th key={c.k} title={c.tip} onClick={() => clickCol(c.k)} className="s">{c.label}{sort.k === c.k ? (sort.dir < 0 ? ' ▼' : ' ▲') : ''}</th>)}</tr></thead>
            <tbody>
              {tableRows.map(e => (
                <tr key={e.id} className={e.id === subject.id ? 'subj' : ''}>
                  <td className="l"><button type="button" className="aq-link" onClick={() => open({ t: 'company', id: e.id })}><i style={{ background: colorOf(e.id) }} />{e.label}</button>
                    {firstSeen[e.id] && firstSeen[e.id].slice(0, 7) > from && <span className="aq-tag" title="No auctions are on file for this company before this month, so its totals cover a shorter stretch than the dates chosen.">on file from {monthLabel(firstSeen[e.id].slice(0, 7))}</span>}</td>
                  {metrics.map(c => { const v = c.v(e.id); return <td key={c.k}>{v == null ? DASH : <button type="button" className="aq-cell" onClick={() => open({ t: 'metric', id: e.id, k: c.k })}>{c.f(v)}</button>}</td> })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="aq-fine">Totals are what was captured from each company&apos;s public results, not its own books. Companies were added at different times (see the yellow tags). United Country is a franchise network and only a few of its offices are tracked.</p>
      </section>

      <section className="aq-card">
        <div className="aq-ct"><h2>{grid === 'auctions' ? 'Auctions sold' : 'Acres sold'} by month</h2><small>click a name for detail</small>
          <div className="aq-seg"><button type="button" className={grid === 'auctions' ? 'on' : ''} onClick={() => setGrid('auctions')}>Auctions</button><button type="button" className={grid === 'acres' ? 'on' : ''} onClick={() => setGrid('acres')}>Acres</button></div></div>
        <div className="aq-scroll" style={{ maxHeight: 640, overflowY: 'auto' }}>
          <table className="aq-table aq-heat">
            <thead><tr><th className="l">Company</th>{months.map(m => <th key={m}>{monthLabel(m)}</th>)}<th>Total</th></tr></thead>
            <tbody>
              {tableRows.map(e => (
                <tr key={e.id} className={e.id === subject.id ? 'subj' : ''}>
                  <td className="l"><button type="button" className="aq-link" onClick={() => open({ t: 'company', id: e.id })}>{e.label}</button></td>
                  {months.map(m => { const v = S(e.id).months[m]?.[grid] || 0; return <td key={m} style={{ background: v ? `rgba(37,99,235,${0.08 + 0.62 * Math.sqrt(v / maxCell)})` : undefined, color: v / maxCell > 0.45 ? '#fff' : undefined }}>{v ? (grid === 'acres' ? ac2(v) : n0(v)) : ''}</td> })}
                  <td><b>{grid === 'auctions' ? n0(S(e.id).auctions) : ac2(S(e.id).acres)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <footer className="aq-foot">Data as of {new Date(feed.generated_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}. Refreshes on its own every 30 minutes.</footer>{/* num-ok: timestamp */}

      {top && (
        <>
          <div className="aq-shade" onClick={() => setStack([])} />
          <aside className="aq-drawer" role="dialog" aria-label="Details">
            <div className="aq-dh">
              {stack.length > 1 && <button type="button" className="aq-btn" onClick={() => setStack(s => s.slice(0, -1))}>← Back</button>}
              <h2>{panelTitle(top, ctx)}</h2>
              <button type="button" className="aq-btn" onClick={() => setStack([])}>Close</button>
            </div>
            <div className="aq-db">
              {top.t === 'company' && <CompanyPanel ctx={ctx} id={top.id} onlyThis={() => { setOn(new Set([top.id])); setStack([]) }} />}
              {top.t === 'metric' && <MetricPanel ctx={ctx} id={top.id} k={top.k} />}
              {top.t === 'auction' && <AuctionPanel ctx={ctx} l={top.l} />}
              {top.t === 'county' && <CountyPanel ctx={ctx} c={top.c} rows={shown} />}
              {top.t === 'state' && <StatePanel ctx={ctx} st={top.st} />}
            </div>
          </aside>
        </>
      )}
    </Shell>
  )
}

function panelTitle(p: Panel, ctx: Ctx): string {
  if (p.t === 'company') return ctx.labelOf(p.id)
  if (p.t === 'metric') return `${ctx.metrics.find(m => m.k === p.k)?.label} · ${short(ctx.labelOf(p.id))}`
  if (p.t === 'county') return `${p.c.name} County, ${p.c.st}`
  if (p.t === 'state') return `${p.name} · market share`
  const r = ctx.prep.rows.find(x => x.l === p.l)
  return r ? `${short(ctx.labelOf(r.e))} · ${fmtDate(r.d)}` : 'Auction'
}

/** Month strip: click a month, or drag across several, to set the dates for the whole page. */
function Timeline({ months, counts, from, to, onPick }: { months: string[]; counts: Record<string, number>; from: string; to: string; onPick: (from: string, to: string) => void }) {
  const [drag, setDrag] = useState<{ a: string; b: string } | null>(null)
  useEffect(() => {
    if (!drag) return
    const up = () => { const [a, b] = drag.a <= drag.b ? [drag.a, drag.b] : [drag.b, drag.a]; onPick(a, b); setDrag(null) }
    window.addEventListener('mouseup', up)
    return () => window.removeEventListener('mouseup', up)
  }, [drag, onPick])
  const lo = drag ? (drag.a <= drag.b ? drag.a : drag.b) : from
  const hi = drag ? (drag.a <= drag.b ? drag.b : drag.a) : to
  const max = Math.max(1, ...months.map(m => counts[m] || 0))
  const span = months.filter(m => m >= from && m <= to).length
  const shift = (d: number) => {
    const i = months.indexOf(from), j = months.indexOf(to)
    if (i < 0 || j < 0 || i + d < 0 || j + d > months.length - 1) return
    onPick(months[i + d], months[j + d])
  }
  return (
    <div className="aq-tl">
      <div className="aq-tl-top">
        <span className="aq-lbl">Timeline</span>
        <b>{from === to ? monthLabel(from) : `${monthLabel(from)} to ${monthLabel(to)}`}</b>
        <span className="aq-dim">click a month, or drag across several · bars are auctions sold by the companies ticked</span>
        <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6 }}>
          <button type="button" className="aq-btn" onClick={() => shift(-span)} title="Move the same length of time earlier">← Earlier</button>
          <button type="button" className="aq-btn" onClick={() => shift(span)} title="Move the same length of time later">Later →</button>
        </span>
      </div>
      <div className="aq-tl-bars">
        {months.map(m => {
          const v = counts[m] || 0, inside = m >= lo && m <= hi
          return (
            <div key={m} className={'aq-tl-m' + (inside ? ' on' : '')} title={`${monthLabel(m)}: ${v} auction${v === 1 ? '' : 's'} sold`}
              onMouseDown={e => { e.preventDefault(); setDrag({ a: m, b: m }) }} onMouseEnter={() => setDrag(d => (d ? { a: d.a, b: m } : d))}>
              <div className="bar"><i style={{ height: `${v ? Math.max(6, (v / max) * 100) : 0}%` }} /></div>
              <div className="lab">{monthLabel(m).slice(0, 3)}{m.endsWith('-01') || m === months[0] ? <b>{m.slice(0, 4)}</b> : null}</div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* ══ Panels ══════════════════════════════════════════════════════ */

/** One line per auction; click to open it. */
function AuctionList({ ctx, rows, showCompany, limit = 400 }: { ctx: Ctx; rows: XRow[]; showCompany?: boolean; limit?: number }) {
  const g: Record<string, { r: XRow; tracts: number; acres: number; dollars: number; sold: number }> = {}
  for (const r of rows) {
    const x = (g[r.l] ||= { r, tracts: 0, acres: 0, dollars: 0, sold: 0 })
    x.tracts += 1; x.acres += r.a || 0; x.dollars += r.sp || 0; x.sold += r.s
  }
  const list = Object.values(g).sort((a, b) => (a.r.d < b.r.d ? 1 : -1))
  if (!list.length) return <p className="aq-p">None in these dates.</p>
  return (
    <>
      <table className="aq-table aq-wrap">
        <thead><tr><th className="l">Date</th>{showCompany && <th className="l">Company</th>}<th className="l">County</th><th>Tracts</th><th>Acres</th><th>$/acre</th><th>Total</th></tr></thead>
        <tbody>{list.slice(0, limit).map(x => (
          <tr key={x.r.l} className="aq-rowbtn" onClick={() => ctx.open({ t: 'auction', l: x.r.l })} title={x.r.ti}>
            <td className="l">{fmtDate(x.r.d)}</td>
            {showCompany && <td className="l"><i className="aq-dot" style={{ background: ctx.colorOf(x.r.e) }} />{short(ctx.labelOf(x.r.e))}</td>}
            <td className="l">{x.r.co}, {x.r.st}</td><td>{x.tracts}</td><td>{ac2(x.acres)}</td>
            <td>{x.sold ? usd0(x.dollars / x.acres) : 'No sale'}</td><td>{x.sold ? usdM(x.dollars) : DASH}</td>
          </tr>
        ))}</tbody>
      </table>
      {list.length > limit && <p className="aq-fine">Showing the newest {limit} of {n0(list.length)}.</p>}
    </>
  )
}

function CompanyPanel({ ctx, id, onlyThis }: { ctx: Ctx; id: string; onlyThis: () => void }) {
  const { S, subject, prep, months, firstSeen, feed, byEntity, inPeriod } = ctx
  const e = prep.byId[id]
  const st = S(id), sj = S(subject.id)
  const isSubj = id === subject.id
  const ov = overlap(st, sj)
  const research = feed.research?.[id]
  const chart = months.map(m => ({ m: monthLabel(m), Auctions: st.months[m]?.auctions || 0, Acres: acresValue(st.months[m]?.acres || 0) ?? 0 }))
  const near = useMemo(() => (isSubj ? [] : neighborMatches(inPeriod, subject.id)[id] || []), [inPeriod, subject.id, id, isSubj])
  const rows: [string, string, string][] = [
    ['Auctions sold', n0(st.auctions), n0(sj.auctions)],
    ['Tracts sold', n0(st.tracts), n0(sj.tracts)],
    ['Acres sold', ac2(st.acres), ac2(sj.acres)],
    ['Sale total', usdM(st.dollars), usdM(sj.dollars)],
    ['$/acre, all tracts', usd0(st.ppa), usd0(sj.ppa)],
    ['Cropland median $/acre', usd0(st.cropMedianPpa), usd0(sj.cropMedianPpa)],
    ['Cropland tracts sold', n0(st.cropTracts), n0(sj.cropTracts)],
    ['Acres per auction', ac2(st.acresPerAuction), ac2(sj.acresPerAuction)],
    ['Tracts per auction', n1(st.tractsPerAuction), n1(sj.tractsPerAuction)],
    ['Tillable share of acres', pct0(st.tillShare), pct0(sj.tillShare)],
    ['States / counties with a sale', `${st.states.length} / ${st.counties.length}`, `${sj.states.length} / ${sj.counties.length}`],
    ['No-sale tracts on file', n0(st.noSaleTracts), n0(sj.noSaleTracts)],
  ]
  return (
    <>
      <p className="aq-dim">{[e.hq && `Office on file: ${e.hq}`, firstSeen[id] ? `first auction on file ${fmtDate(firstSeen[id])}` : 'no sold auctions on file'].filter(Boolean).join(' · ')}</p>
      <div className="aq-row">
        <button type="button" className="aq-btn" onClick={onlyThis}>Show only this company on the map</button>
        {e.website && <a className="aq-btn" href={e.website} target="_blank" rel="noreferrer">Its website</a>}
      </div>
      {id === 'uc' && <p className="aq-warn" style={{ marginTop: 10 }}>United Country is a franchise network of independently owned offices. Only {e.companyIdx.length} of its local offices are tracked, so these numbers are a small slice, not the company.</p>}

      <h3>{monthLabel(ctx.from)} to {monthLabel(ctx.to)}</h3>
      <table className="aq-table aq-kv">
        <thead><tr><th className="l" /><th>{short(e.label)}</th>{!isSubj && <th>{short(subject.label)}</th>}</tr></thead>
        <tbody>{rows.map(r => <tr key={r[0]}><td className="l">{r[0]}</td><td><b>{r[1]}</b></td>{!isSubj && <td>{r[2]}</td>}</tr>)}</tbody>
      </table>

      <h3>Auctions sold each month</h3>
      <div style={{ height: 150 }}><ResponsiveContainer><BarChart data={chart} margin={{ left: -22, right: 4, top: 4 }}><CartesianGrid stroke="#eef0f3" vertical={false} /><XAxis dataKey="m" tick={{ fontSize: 9 }} interval={0} angle={-45} textAnchor="end" height={40} /><YAxis tick={{ fontSize: 10 }} allowDecimals={false} /><Tooltip /><Bar dataKey="Auctions" fill={ctx.colorOf(id)} /></BarChart></ResponsiveContainer></div>
      <h3>Acres sold each month</h3>
      <div style={{ height: 150 }}><ResponsiveContainer><BarChart data={chart} margin={{ left: -4, right: 4, top: 4 }}><CartesianGrid stroke="#eef0f3" vertical={false} /><XAxis dataKey="m" tick={{ fontSize: 9 }} interval={0} angle={-45} textAnchor="end" height={40} /><YAxis tick={{ fontSize: 10 }} /><Tooltip /><Bar dataKey="Acres" fill="#64748b" /></BarChart></ResponsiveContainer></div>

      {!isSubj && st.tracts > 0 && (
        <>
          <h3>Overlap with {subject.label}</h3>
          <div className="aq-tiles" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <Tile label="Counties where both sold" value={`${n0(ov.sharedCounties)} of ${n0(ov.counties)}`} />
            <Tile label={`Its acres inside ${short(subject.label)} counties`} value={pct0(ov.acresShare)} sub={`${ac2(ov.acresInShared)} acres`} />
            <Tile label={`States where ${short(subject.label)} had no sale`} value={ov.newStates.join(', ') || 'None'} />
            <Tile label={`Similar cropland sold near a ${short(subject.label)} sale`} value={near.length ? signedPct(median(near.map(x => x.diff))) : DASH}
              sub={near.length ? `middle $/acre difference over ${near.length} tract${near.length === 1 ? '' : 's'} within 25 miles and 6 months, similar soil rating` : 'no close match in these dates'} />
          </div>
        </>
      )}

      {st.states.length > 0 && (
        <>
          <h3>By state</h3>
          <table className="aq-table"><thead><tr><th className="l">State</th><th>Auctions</th><th>Acres</th><th>Share</th><th>$/acre</th></tr></thead>
            <tbody>{st.states.map(s => <tr key={s.st}><td className="l">{s.st}</td><td>{n0(s.auctions)}</td><td>{ac2(s.acres)}</td><td>{pct0(s.acres / st.acres)}</td><td>{usd0(s.dollars / s.acres)}</td></tr>)}</tbody></table>
          <h3>Top counties</h3>
          <table className="aq-table"><thead><tr><th className="l">County</th><th>Auctions</th><th>Acres</th><th>$/acre</th>{!isSubj && <th>{short(subject.label)} acres</th>}</tr></thead>
            <tbody>{st.counties.slice(0, 10).map(c => { const sc = sj.counties.find(x => x.key === c.key); return <tr key={c.key}><td className="l">{c.co}, {c.st}</td><td>{n0(c.auctions)}</td><td>{ac2(c.acres)}</td><td>{usd0(c.dollars / c.acres)}</td>{!isSubj && <td>{sc ? ac2(sc.acres) : ''}</td>}</tr> })}</tbody></table>
        </>
      )}

      {research && (
        <>
          <h3>Company facts <span className="aq-dim" style={{ fontWeight: 400 }}>read at the source{feed.research_checked ? ` on ${fmtDate(feed.research_checked)}` : ''}; only what could be confirmed</span></h3>
          <table className="aq-table aq-wrap">
            <tbody>{(research.facts || []).map((f, i) => <tr key={i}><td className="l" style={{ width: 130 }}>{f.label}</td><td className="l">{f.value}{f.source && <> <a href={f.source} target="_blank" rel="noreferrer" className="aq-a">({f.source_label || hostOf(f.source)})</a></>}</td></tr>)}</tbody>
          </table>
        </>
      )}

      <h3>Its auctions in these dates</h3>
      <AuctionList ctx={ctx} rows={byEntity[id] || []} />
    </>
  )
}

function MetricPanel({ ctx, id, k }: { ctx: Ctx; id: string; k: string }) {
  const { metrics, subject, prep, on, byEntity } = ctx
  const m = metrics.find(x => x.k === k) || metrics[0]
  const ids = Array.from(new Set([subject.id, id, ...prep.entities.filter(e => on.has(e.id)).map(e => e.id)]))
  const vals = ids.map(x => ({ id: x, v: m.v(x) })).filter(x => x.v != null).sort((a, b) => (b.v as number) - (a.v as number))
  const max = Math.max(1e-9, ...vals.map(x => x.v as number))
  const rank = vals.findIndex(x => x.id === id) + 1
  const mine = byEntity[id] || []
  const behind = k === 'nosale' ? mine.filter(r => r.s === 0) : k === 'crop' ? mine.filter(r => r.crop) : mine.filter(r => r.s === 1)
  return (
    <>
      <div className="aq-tiles" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <Tile label={short(ctx.labelOf(id))} value={m.f(m.v(id))} sub={rank ? `${ordinal(rank)} of the ${vals.length} companies shown` : undefined} />
        {id !== subject.id && m.v(subject.id) != null && <Tile label={short(subject.label)} value={m.f(m.v(subject.id))} />}
      </div>
      <p className="aq-p" style={{ marginTop: 10 }}><b>What it is:</b> {m.tip} Dates: {monthLabel(ctx.from)} to {monthLabel(ctx.to)}.</p>
      <button type="button" className="aq-btn" onClick={() => ctx.open({ t: 'company', id })}>Open {short(ctx.labelOf(id))}</button>

      <h3>Every company shown, highest first</h3>
      {vals.map(x => (
        <div key={x.id} className={'aq-bar' + (x.id === id ? ' me' : '')} style={{ cursor: 'pointer' }} onClick={() => ctx.open({ t: 'company', id: x.id })}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ctx.labelOf(x.id)}</span>
          <span><span className="b" style={{ display: 'block', width: `${Math.max(1, ((x.v as number) / max) * 100)}%`, background: x.id === id || x.id === subject.id ? ctx.colorOf(x.id) : undefined }} /></span>
          <span style={{ textAlign: 'right' }}>{m.f(x.v)}</span>
        </div>
      ))}

      <h3>{k === 'nosale' ? 'The no-sale auctions behind this number' : k === 'crop' ? 'The auctions with cropland tracts behind this number' : 'The auctions behind this number'}</h3>
      <AuctionList ctx={ctx} rows={behind} />
    </>
  )
}

function AuctionPanel({ ctx, l }: { ctx: Ctx; l: string }) {
  const rows = ctx.prep.rows.filter(r => r.l === l)
  if (!rows.length) return <p className="aq-p">This auction is no longer on file.</p>
  const r0 = rows[0]
  const sold = rows.filter(r => r.s === 1)
  const acres = sold.reduce((s, r) => s + (r.a || 0), 0), dollars = sold.reduce((s, r) => s + (r.sp || 0), 0)
  const counties = Array.from(new Set(rows.map(r => `${r.co}, ${r.st}`)))
  return (
    <>
      <p className="aq-p" style={{ fontWeight: 600 }}>{r0.ti || 'Auction'}</p>
      <p className="aq-dim">{counties.join(' · ')}</p>
      <div className="aq-row">
        <button type="button" className="aq-btn" onClick={() => ctx.open({ t: 'company', id: r0.e })}><i className="aq-dot" style={{ background: ctx.colorOf(r0.e) }} />{ctx.labelOf(r0.e)}</button>
        <a className="aq-btn" href={`/admin/listings/${l}`} target="_blank" rel="noreferrer">Open the full listing</a>
      </div>
      <div className="aq-tiles" style={{ gridTemplateColumns: '1fr 1fr 1fr', marginTop: 12 }}>
        <Tile label="Sold" value={sold.length ? usdM(dollars) : 'No sale'} sub={sold.length ? `${sold.length} of ${rows.length} tracts` : `${rows.length} tracts offered`} />
        <Tile label="Acres sold" value={ac2(acres)} />
        <Tile label="$/acre" value={acres ? usd0(dollars / acres) : DASH} />
      </div>
      <h3>Tracts</h3>
      <table className="aq-table aq-wrap">
        <thead><tr><th className="l">Tract</th><th>Acres</th><th>Tillable</th><th>Soil rating</th><th>$/acre</th><th>Total</th></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={i}><td className="l">{r.tn || `Tract ${i + 1}`}{!r.g && <span className="aq-dim"> (approximate spot)</span>}</td><td>{ac2(r.a)}</td><td>{pct0(r.tillPct)}</td><td>{r.r != null ? `${rating1(r.r)} ${r.rt}` : DASH}</td>
            <td>{r.s ? usd0(r.p) : 'No sale'}</td><td>{r.s ? usdM(r.sp) : DASH}</td></tr>
        ))}</tbody>
      </table>
      <p className="aq-fine">The tracts of this auction are ringed in black on the map.{r0.v ? '' : ' This listing has not had a staff review yet.'}</p>
    </>
  )
}

function CountyPanel({ ctx, c, rows }: { ctx: Ctx; c: CountyPick; rows: XRow[] }) {
  const { months } = ctx
  const inCounty = rows.filter(r => countyKey(r) === c.key)
  const sold = inCounty.filter(r => r.s === 1)
  const g: Record<string, { m: Record<string, { a: Set<string>; acres: number }>; a: Set<string>; acres: number }> = {}
  for (const r of sold) {
    const x = (g[r.e] ||= { m: {}, a: new Set(), acres: 0 })
    const mm = (x.m[r.m] ||= { a: new Set(), acres: 0 })
    mm.a.add(r.l); mm.acres += r.a || 0; x.a.add(r.l); x.acres += r.a || 0
  }
  const groups = Object.entries(g).sort((a, b) => b[1].acres - a[1].acres)
  const acres = sold.reduce((s, r) => s + (r.a || 0), 0)
  const csv = () => download(`${c.name}-${c.st}-auctions-by-month.csv`, toCsv(['Company', 'Month', 'Auctions', 'Acres'],
    groups.flatMap(([e, x]) => months.filter(m => x.m[m]).map(m => [ctx.labelOf(e), m, x.m[m].a.size, acresValue(x.m[m].acres) ?? '']))))
  if (!sold.length) return <p className="aq-p">None of the companies ticked sold a tract at auction here in these dates.</p>
  return (
    <>
      <div className="aq-tiles" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
        <Tile label="Auctions" value={n0(new Set(sold.map(r => r.l)).size)} />
        <Tile label="Acres sold" value={ac2(acres)} />
        <Tile label="$/acre" value={usd0(sold.reduce((s, r) => s + (r.sp || 0), 0) / acres)} />
      </div>
      <h3>By company, month by month</h3>
      <table className="aq-table">
        <thead><tr><th className="l">Company / month</th><th>Auctions</th><th>Acres</th></tr></thead>
        <tbody>{groups.map(([e, x]) => (
          <React.Fragment key={e}>
            <tr className="grp aq-rowbtn" onClick={() => ctx.open({ t: 'company', id: e })}><td className="l"><i className="aq-dot" style={{ background: ctx.colorOf(e) }} />{ctx.labelOf(e)}</td><td>{x.a.size}</td><td>{ac2(x.acres)}</td></tr>
            {months.filter(m => x.m[m]).map(m => <tr key={m}><td className="l" style={{ paddingLeft: 26 }}>{monthLabel(m)}</td><td>{x.m[m].a.size}</td><td>{ac2(x.m[m].acres)}</td></tr>)}
          </React.Fragment>
        ))}</tbody>
      </table>
      <button type="button" className="aq-btn" style={{ marginTop: 8 }} onClick={csv}>Download this county</button>
      <h3>Auctions here</h3>
      <AuctionList ctx={ctx} rows={inCounty} showCompany />
    </>
  )
}

function StatePanel({ ctx, st }: { ctx: Ctx; st: string }) {
  const sold = ctx.inPeriod.filter(r => r.st === st && r.s === 1)
  if (!sold.length) return <p className="aq-p">No tracked company sold a tract at auction here in these dates.</p>
  const g: Record<string, { acres: number; dollars: number; a: Set<string> }> = {}
  for (const r of sold) { const x = (g[r.e] ||= { acres: 0, dollars: 0, a: new Set() }); x.acres += r.a || 0; x.dollars += r.sp || 0; x.a.add(r.l) }
  const acres = sold.reduce((s, r) => s + (r.a || 0), 0), dollars = sold.reduce((s, r) => s + (r.sp || 0), 0)
  const list = Object.entries(g).sort((a, b) => b[1].acres - a[1].acres)
  const max = list[0][1].acres || 1
  return (
    <>
      <div className="aq-tiles" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
        <Tile label="Auctions" value={n0(new Set(sold.map(r => r.l)).size)} />
        <Tile label="Acres sold" value={ac2(acres)} />
        <Tile label="Sale total" value={usdM(dollars)} />
      </div>
      <p className="aq-p" style={{ marginTop: 10 }}>Share of the auction acres sold here by <b>every tracked company</b> ({list.length}), {monthLabel(ctx.from)} to {monthLabel(ctx.to)}. It is a share of what is tracked, not of every sale in the state.</p>
      <h3>Share of acres sold</h3>
      {list.map(([e, x]) => (
        <div key={e} className="aq-bar" style={{ cursor: 'pointer' }} onClick={() => ctx.open({ t: 'company', id: e })} title={`${ac2(x.acres)} acres · ${x.a.size} auctions · ${usdM(x.dollars)}`}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ctx.labelOf(e)}</span>
          <span><span className="b" style={{ display: 'block', width: `${Math.max(1, (x.acres / max) * 100)}%`, background: ctx.colorOf(e) }} /></span>
          <span style={{ textAlign: 'right' }}>{acres ? pct0(x.acres / acres) : DASH}</span>
        </div>
      ))}
      <h3>By company</h3>
      <table className="aq-table">
        <thead><tr><th className="l">Company</th><th>Auctions</th><th>Acres</th><th>Share</th><th>$/acre</th></tr></thead>
        <tbody>{list.map(([e, x]) => (
          <tr key={e} className="aq-rowbtn" onClick={() => ctx.open({ t: 'company', id: e })}><td className="l"><i className="aq-dot" style={{ background: ctx.colorOf(e) }} />{ctx.labelOf(e)}</td><td>{x.a.size}</td><td>{ac2(x.acres)}</td><td>{acres ? pct0(x.acres / acres) : DASH}</td><td>{x.acres ? usd0(x.dollars / x.acres) : DASH}</td></tr>
        ))}</tbody>
      </table>
    </>
  )
}

/* ══ Bits ════════════════════════════════════════════════════════ */

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return <div className="aq-tile"><div className="aq-lbl">{label}</div><div className="aq-val">{value}</div>{sub && <div className="aq-dim">{sub}</div>}</div>
}
const short = (s: string) => s.replace(/ (Auctioneers|Company|Farm Management|Real Estate & Auction|Real Estate|Group|Land Company|Auctions & Real Estate|Auction & Realty|Realty|\(tracked offices\))$/i, '')
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return 'source' } }
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`
function download(name: string, text: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="aq">
      <style>{CSS}</style>
      <div className="aq-in">{children}</div>
    </div>
  )
}

const CSS = `
.aq{background:#f6f7f9;min-height:100vh;color:#111827;font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
.aq-in{max-width:1500px;margin:0 auto;padding:20px 20px 60px}
.aq-head{display:flex;justify-content:space-between;gap:24px;flex-wrap:wrap;align-items:flex-end;margin-bottom:14px}
.aq-head h1{font-size:26px;font-weight:800;margin:4px 0}
.aq-head p{color:#4b5563;max-width:720px;margin:0}
.aq-back{color:#6b7280;font-size:13px;text-decoration:none}
.aq-period{background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:10px 12px}
.aq-row{display:flex;gap:6px;align-items:center;margin-top:6px;flex-wrap:wrap}
.aq-lbl{font-size:11.5px;color:#6b7280;font-weight:600;text-transform:uppercase;letter-spacing:.03em}
.aq select{border:1px solid #d1d5db;border-radius:8px;padding:6px 8px;background:#fff;color:#111827;font-size:13px}
.aq-btn{background:#E4E4E7;color:#111827;border:0;border-radius:8px;padding:6px 11px;font-size:12.5px;font-weight:600;cursor:pointer;text-decoration:none;white-space:nowrap}
.aq-btn:hover{background:#d4d4d8}
.aq-tabs{display:flex;gap:4px;border-bottom:2px solid #e5e7eb;margin-bottom:16px;flex-wrap:wrap}
.aq-tabs button{background:none;border:0;padding:10px 16px;font-size:14.5px;font-weight:600;color:#6b7280;cursor:pointer;border-bottom:3px solid transparent;margin-bottom:-2px}
.aq-tabs button.on{color:#111827;border-bottom-color:#e0399f}
.aq-card{background:#fff;border:1px solid #e5e7eb;border-radius:14px;padding:16px 18px;margin-bottom:16px}
.aq-ct{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;margin-bottom:10px}
.aq-ct h2{font-size:17px;font-weight:700;margin:0}
.aq-ct small{color:#6b7280;flex:1}
.aq h3{font-size:13.5px;font-weight:700;margin:14px 0 6px}
.aq-scroll{overflow-x:auto}
.aq-table{border-collapse:collapse;width:100%;font-size:13px;font-variant-numeric:tabular-nums}
.aq-table th,.aq-table td{padding:6px 9px;text-align:right;border-bottom:1px solid #eef0f3;white-space:nowrap}
.aq-table.aq-wrap td{white-space:normal}
.aq-table th{font-size:11.5px;color:#4b5563;font-weight:600;background:#fafbfc;vertical-align:bottom;white-space:normal;min-width:64px}
.aq-table th.s{cursor:pointer}
.aq-table th.s:hover{color:#111827}
.aq-table .l{text-align:left}
.aq-table tr.subj td{background:#fdf2f9;font-weight:600}
.aq-table tr.thin td{color:#9ca3af}
.aq-table tr.grp td{font-weight:700;background:#fafbfc}
.aq-table tr.sub th{font-weight:500;font-size:10.5px;text-align:center;color:#9ca3af;padding-top:0}
.aq-heat td{text-align:center;min-width:46px}
.aq-kv td{padding:7px 9px}
.aq-link{background:none;border:0;padding:0;font:inherit;font-weight:600;color:#111827;cursor:pointer;text-align:left}
.aq-link:hover{text-decoration:underline}
.aq-link i,.aq-chips i,.aq-dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:7px}
.aq-tag{display:inline-block;margin-left:8px;background:#fef3c7;color:#92400e;border-radius:99px;padding:1px 8px;font-size:11px;font-weight:600}
.aq-fine{color:#6b7280;font-size:12px;margin:8px 0 0}
.aq-p{margin:6px 0;color:#374151}
.aq-warn{background:#fef3c7;color:#92400e;border-radius:8px;padding:8px 12px;margin:0 0 10px;font-size:13px}
.aq-note{padding:40px;text-align:center;color:#6b7280}
.aq-tl{margin:2px 0 12px;user-select:none}
.aq-tl-top{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:6px;font-size:13px}
.aq-tl-bars{display:flex;gap:2px;align-items:stretch;background:#f3f5f8;border-radius:10px;padding:6px}
.aq-tl-m{flex:1 1 0;min-width:0;cursor:pointer;border-radius:6px;padding:3px 1px 2px;text-align:center}
.aq-tl-m .bar{height:46px;display:flex;align-items:flex-end;justify-content:center}
.aq-tl-m .bar i{display:block;width:72%;max-width:26px;background:#b6c0cf;border-radius:3px 3px 0 0}
.aq-tl-m .lab{font-size:10px;color:#6b7280;line-height:1.15;white-space:nowrap;overflow:hidden}
.aq-tl-m .lab b{display:block;color:#111827;font-size:10px}
.aq-tl-m:hover{background:#e4e7ec}
.aq-tl-m.on{background:#111827}
.aq-tl-m.on .bar i{background:#e0399f}
.aq-tl-m.on .lab,.aq-tl-m.on .lab b{color:#fff}
.aq-seg{display:inline-flex;background:#E4E4E7;border-radius:8px;padding:2px}
.aq-seg button{border:0;background:none;padding:5px 11px;font-size:12.5px;font-weight:600;border-radius:6px;cursor:pointer;color:#374151}
.aq-seg button.on{background:#111827;color:#fff}
.aq-chips{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px;align-items:center}
.aq-card .aq-chips{margin-bottom:0}
.aq-chips button{background:#fff;border:1px solid #d1d5db;border-radius:99px;padding:5px 12px;font-size:12.5px;font-weight:600;color:#6b7280;cursor:pointer}
.aq-chips button.on{background:#111827;border-color:#111827;color:#fff}
.aq-two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px}
.aq-two>.aq-card{margin-bottom:16px}
.aq-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
.aq-tile{background:#fafbfc;border:1px solid #eef0f3;border-radius:10px;padding:10px 12px}
.aq-val{font-size:20px;font-weight:800;margin-top:2px}
.aq-dim{color:#6b7280;font-size:12px}
.aq-q{display:inline-block;margin-left:5px;width:14px;height:14px;line-height:14px;text-align:center;border-radius:50%;background:#E4E4E7;font-size:10px;color:#4b5563;cursor:help}
.aq-a{color:#2563eb;text-decoration:none}
.aq-a:hover{text-decoration:underline}
.aq-filters{display:flex;gap:14px;flex-wrap:wrap;margin:6px 0 10px}
.aq-filters label{display:flex;flex-direction:column;gap:3px;font-size:11.5px;color:#6b7280;font-weight:600}
.aq-det{margin-top:10px}
.aq-det summary{cursor:pointer;font-weight:600;color:#2563eb;margin-bottom:8px}
.aq-check{font-size:12.5px;color:#374151;display:flex;gap:5px;align-items:center}
.aq-map{display:grid;grid-template-columns:minmax(0,1fr) 400px;gap:16px;align-items:start}
.aq-side{max-height:640px;overflow:auto;margin-bottom:0}
.aq-side h2{font-size:16px;font-weight:700;margin:0}
.aq-notes{max-width:900px}
.aq-notes p,.aq-notes li{color:#374151}
.aq-notes ul{padding-left:20px;list-style:disc}
.aq-notes li{margin:4px 0}
.aq-foot{color:#9ca3af;font-size:12px;text-align:center;margin-top:10px}
@media (max-width:1000px){.aq-two,.aq-map{grid-template-columns:minmax(0,1fr)}}
.aq-mapwrap{display:grid;grid-template-columns:290px minmax(0,1fr);gap:14px;align-items:stretch}
.aq-filter{display:flex;flex-direction:column;height:680px;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;background:#fff}
.aq-filter .top{padding:10px;border-bottom:1px solid #eef0f3;display:flex;flex-direction:column;gap:8px}
.aq-filter input[type=text]{border:1px solid #d1d5db;border-radius:8px;padding:6px 9px;font-size:13px;width:100%;background:#fff;color:#111827}
.aq-filter .list{overflow:auto;flex:1}
.aq-co{display:flex;align-items:center;gap:8px;padding:5px 10px;font-size:12.5px;cursor:pointer;border-bottom:1px solid #f5f6f8}
.aq-co:hover{background:#fafbfc}
.aq-co.off{color:#9ca3af}
.aq-co i{width:12px;height:12px;border-radius:50%;flex:none;border:2px solid transparent}
.aq-co.off i{background:#fff!important}
.aq-co .nm{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.aq-co .ct{color:#6b7280;font-variant-numeric:tabular-nums}
.aq-co .go{background:none;border:0;color:#2563eb;cursor:pointer;font-size:12px;padding:0 2px}
.aq-cell{background:none;border:0;padding:0;font:inherit;color:inherit;cursor:pointer;border-bottom:1px dotted #9ca3af}
.aq-cell:hover{color:#2563eb;border-bottom-color:#2563eb}
.aq-shade{position:fixed;inset:0;background:rgba(17,24,39,.12);z-index:900}
.aq-drawer{position:fixed;top:0;right:0;bottom:0;width:min(600px,100vw);background:#fff;z-index:901;box-shadow:-8px 0 30px rgba(0,0,0,.18);display:flex;flex-direction:column;animation:aqin .18s ease-out}
@keyframes aqin{from{transform:translateX(40px);opacity:0}to{transform:none;opacity:1}}
.aq-dh{display:flex;gap:8px;align-items:center;padding:12px 16px;border-bottom:1px solid #e5e7eb}
.aq-dh h2{font-size:17px;font-weight:800;margin:0;flex:1}
.aq-db{padding:14px 16px 40px;overflow:auto;flex:1}
.aq-db h3{margin-top:18px}
.aq-bar{display:grid;grid-template-columns:170px 1fr 90px;gap:8px;align-items:center;font-size:12.5px;padding:3px 0}
.aq-bar .b{height:10px;border-radius:5px;background:#cbd5e1}
.aq-bar.me{font-weight:700}
.aq-rowbtn{cursor:pointer}
.aq-rowbtn:hover td{background:#f5f8ff}
@media (max-width:1000px){.aq-mapwrap{grid-template-columns:minmax(0,1fr)}.aq-filter{height:300px}}
`
