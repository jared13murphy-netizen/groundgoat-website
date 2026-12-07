'use client'

/**
 * Auction company analysis (owner, Cody, Brandt only).
 *
 * NO BRANDING (owner 12/7): nothing on this page may say the host site's
 * name: no logo, header, footer, tab title or wording. It is due to move to
 * a separate website, so it also depends on nothing but its one data feed.
 *
 * One fetch (/api/admin/acquisition-analysis) returns every auction tract we
 * have on file. Everything on the page is counted from those rows in
 * ./analysis.ts. The page states facts only: no scores, no recommendation.
 */
import React, { useEffect, useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import fetchWithAuth from '@/lib/fetchWithAuth'
import {
  Feed, Entity, XRow, Stats, prepare, stats, overlap, monthsBetween, monthLabel, SIZE_BANDS, stateRatingType,
  cohortRows, cohortByEntity, neighborMatches, NEIGHBOR_DEFAULT, median, countyKey,
  n0, n1, usd0, usdM, pct0, signedPct, fmtDate, toCsv, DASH,
} from './analysis'
import type { CountyPick } from './AcqMap'

const AcqMap = dynamic(() => import('./AcqMap'), { ssr: false, loading: () => <div className="aq-note">Loading the map…</div> })

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://api.groundgoat.com'
const PALETTE = ['#e0399f', '#2563eb', '#16a34a', '#f59e0b', '#7c3aed', '#0891b2', '#dc2626', '#65a30d', '#ea580c', '#4f46e5', '#0d9488', '#be123c', '#a16207', '#9333ea', '#0369a1']
const OTHER_COLOR = '#8b95a5'
const TABS = [
  { key: 'summary', label: 'Summary' },
  { key: 'company', label: 'Company breakdowns' },
  { key: 'similar', label: 'Similar auctions' },
  { key: 'map', label: 'County map' },
  { key: 'notes', label: 'How to read this' },
] as const
type TabKey = typeof TABS[number]['key']

const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }

export default function AuctionCompanyAnalysis() {
  const [feed, setFeed] = useState<Feed | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<TabKey>('summary')
  const [from, setFrom] = useState('2026-01')
  const [to, setTo] = useState(thisMonth())
  const [pick, setPick] = useState<string>('peoples')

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
    document.title = 'Auction company analysis'
    const icons = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"], link[rel="apple-touch-icon"]'))
    const old = icons.map(l => l.href)
    icons.forEach(l => { l.href = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E' })
    const t = setInterval(() => { if (document.title !== 'Auction company analysis') document.title = 'Auction company analysis' }, 1500)
    return () => { clearInterval(t); document.title = oldTitle; icons.forEach((l, i) => { l.href = old[i] }) }
  }, [])

  const prep = useMemo(() => (feed ? prepare(feed) : null), [feed])
  const allMonths = useMemo(() => {
    if (!prep || !prep.rows.length) return [] as string[]
    return monthsBetween(prep.rows[0].m, prep.rows[prep.rows.length - 1].m > thisMonth() ? prep.rows[prep.rows.length - 1].m : thisMonth())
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

  if (error) return <Shell><div className="aq-card"><b>{error}</b></div></Shell>
  if (!feed || !prep) return <Shell><div className="aq-note">Loading auction data…</div></Shell>

  const subject = prep.byId[feed.subject_key]
  const featured = prep.entities.filter(e => e.featured)
  const colorOf = (id: string) => { const i = featured.findIndex(e => e.id === id); return i >= 0 ? PALETTE[i % PALETTE.length] : OTHER_COLOR }
  const empty = stats([])
  const S = (id: string) => statOf[id] || empty
  const ctx: Ctx = { feed, prep, featured, subject, colorOf, S, from, to, months, inPeriod, firstSeen, byEntity }

  const setPreset = (k: string) => {
    const now = thisMonth()
    if (k === 'year') { setFrom(`${now.slice(0, 4)}-01`); setTo(now) }
    if (k === '12m') { const all = monthsBetween('2000-01', now); setFrom(all[all.length - 12]); setTo(now) }
    if (k === 'all') { setFrom(allMonths[0]); setTo(now) }
  }

  return (
    <Shell>
      <header className="aq-head">
        <div>
          <Link href="/admin/dashboard" className="aq-back">← Back</Link>
          <h1>Auction company analysis</h1>
          <p>Tracked real estate auctions, each company beside {subject.label}. Facts only. Only Jared, Cody and Brandt can open this page.</p>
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

      <nav className="aq-tabs">
        {TABS.map(t => <button key={t.key} type="button" className={tab === t.key ? 'on' : ''} onClick={() => setTab(t.key)}>{t.label}</button>)}
      </nav>

      {tab === 'summary' && <SummaryTab ctx={ctx} onOpen={id => { setPick(id); setTab('company') }} />}
      {tab === 'company' && <CompanyTab ctx={ctx} pick={pick} setPick={setPick} />}
      {tab === 'similar' && <SimilarTab ctx={ctx} />}
      {tab === 'map' && <MapTab ctx={ctx} />}
      {tab === 'notes' && <NotesTab ctx={ctx} />}

      <footer className="aq-foot">Data as of {new Date(feed.generated_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}. Refreshes on its own every 30 minutes.</footer>
    </Shell>
  )
}

interface Ctx {
  feed: Feed; prep: ReturnType<typeof prepare>; featured: Entity[]; subject: Entity
  colorOf: (id: string) => string; S: (id: string) => Stats
  from: string; to: string; months: string[]; inPeriod: XRow[]; firstSeen: Record<string, string>; byEntity: Record<string, XRow[]>
}

/* ══ Summary ═════════════════════════════════════════════════════ */

function SummaryTab({ ctx, onOpen }: { ctx: Ctx; onOpen: (id: string) => void }) {
  const { featured, subject, S, months, firstSeen, feed, from } = ctx
  const [sort, setSort] = useState<{ k: string; dir: 1 | -1 }>({ k: 'acres', dir: -1 })
  const [grid, setGrid] = useState<'auctions' | 'acres'>('auctions')
  const subj = S(subject.id)

  const cols: { k: string; label: string; tip?: string; v: (e: Entity) => number | null; f: (v: any) => string }[] = [
    { k: 'auctions', label: 'Auctions sold', v: e => S(e.id).auctions, f: n0 },
    { k: 'tracts', label: 'Tracts sold', v: e => S(e.id).tracts, f: n0 },
    { k: 'acres', label: 'Acres sold', v: e => S(e.id).acres, f: n0 },
    { k: 'dollars', label: 'Sale total', v: e => S(e.id).dollars, f: usdM },
    { k: 'ppa', label: '$/acre, all tracts', tip: 'Sale total ÷ acres sold', v: e => S(e.id).ppa, f: usd0 },
    { k: 'crop', label: 'Cropland median $/acre', tip: 'Middle price of sold tracts that are 20+ acres and at least 75% tillable', v: e => S(e.id).cropMedianPpa, f: usd0 },
    { k: 'apa', label: 'Acres per auction', v: e => S(e.id).acresPerAuction, f: n0 },
    { k: 'tpa', label: 'Tracts per auction', v: e => S(e.id).tractsPerAuction, f: n1 },
    { k: 'till', label: 'Tillable share', tip: 'Tillable acres ÷ total acres of sold tracts', v: e => S(e.id).tillShare, f: pct0 },
    { k: 'states', label: 'States', v: e => S(e.id).states.length, f: n0 },
    { k: 'counties', label: 'Counties', v: e => S(e.id).counties.length, f: n0 },
    { k: 'shared', label: `Counties shared with ${short(subject.label)}`, tip: `Counties where both this company and ${subject.label} sold ground in these dates`, v: e => (e.id === subject.id ? null : overlap(S(e.id), subj).sharedCounties), f: n0 },
    { k: 'sharedAc', label: `Acres inside ${short(subject.label)} counties`, tip: `Share of this company's sold acres that sit in counties where ${subject.label} also sold`, v: e => (e.id === subject.id ? null : overlap(S(e.id), subj).acresShare), f: pct0 },
    { k: 'nosale', label: 'No-sale tracts on file', tip: 'Tracts that went to auction and did not sell. Companies often take these down, so the true count can be higher.', v: e => S(e.id).noSaleTracts, f: n0 },
  ]
  const col = cols.find(c => c.k === sort.k) || cols[2]
  const others = featured.filter(e => e.id !== subject.id).sort((a, b) => ((col.v(a) ?? -1) - (col.v(b) ?? -1)) * sort.dir)
  const list = [subject, ...others]
  const click = (k: string) => setSort(s => (s.k === k ? { k, dir: (s.dir * -1) as 1 | -1 } : { k, dir: -1 }))
  const csv = () => download('auction-company-summary.csv', toCsv(
    ['Company', 'First auction on file', ...cols.map(c => c.label)],
    list.map(e => [e.label, firstSeen[e.id] || '', ...cols.map(c => { const v = c.v(e); return v == null ? '' : Math.round(v * 100) / 100 })]),
  ))
  const maxCell = Math.max(1, ...featured.flatMap(e => months.map(m => S(e.id).months[m]?.[grid] || 0)))
  const stTotals: Record<string, number> = {}
  for (const e of featured) for (const s of S(e.id).states) stTotals[s.st] = (stTotals[s.st] || 0) + s.acres
  const topStates = Object.entries(stTotals).sort((a, b) => b[1] - a[1]).slice(0, 14).map(x => x[0])
  const late = featured.filter(e => firstSeen[e.id] && firstSeen[e.id].slice(0, 7) > from)
  const research = feed.research || {}
  const hasResearch = featured.some(e => research[e.id])

  return (
    <>
      <section className="aq-card">
        <div className="aq-ct"><h2>Side by side</h2><small>{monthLabel(ctx.from)} to {monthLabel(ctx.to)} · click a column to sort · click a company to open its breakdown</small>
          <button type="button" className="aq-btn" onClick={csv}>Download as a spreadsheet</button></div>
        <div className="aq-scroll">
          <table className="aq-table">
            <thead><tr><th className="l">Company</th>{cols.map(c => <th key={c.k} title={c.tip} onClick={() => click(c.k)} className="s">{c.label}{sort.k === c.k ? (sort.dir < 0 ? ' ▼' : ' ▲') : ''}</th>)}</tr></thead>
            <tbody>
              {list.map(e => (
                <tr key={e.id} className={e.id === subject.id ? 'subj' : ''}>
                  <td className="l"><button type="button" className="aq-link" onClick={() => onOpen(e.id)}><i style={{ background: ctx.colorOf(e.id) }} />{e.label}</button>
                    {firstSeen[e.id] && firstSeen[e.id].slice(0, 7) > from && <span className="aq-tag" title="We have no auctions on file for this company before this month, so its totals cover a shorter stretch than the dates chosen.">on file from {monthLabel(firstSeen[e.id].slice(0, 7))}</span>}
                    {!firstSeen[e.id] && <span className="aq-tag">no sold auctions on file</span>}</td>
                  {cols.map(c => <td key={c.k}>{c.f(c.v(e))}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {late.length > 0 && <p className="aq-fine">Shorter history: {late.map(e => `${e.label} (from ${monthLabel(firstSeen[e.id].slice(0, 7))})`).join(', ')}. Their totals are not a full match for the dates chosen.</p>}
        <p className="aq-fine">United Country is a franchise network. Only a few of its local offices are tracked, so its row is not the whole company.</p>
      </section>

      <section className="aq-card">
        <div className="aq-ct"><h2>{grid === 'auctions' ? 'Auctions sold' : 'Acres sold'} by month</h2>
          <div className="aq-seg"><button type="button" className={grid === 'auctions' ? 'on' : ''} onClick={() => setGrid('auctions')}>Auctions</button><button type="button" className={grid === 'acres' ? 'on' : ''} onClick={() => setGrid('acres')}>Acres</button></div></div>
        <div className="aq-scroll">
          <table className="aq-table aq-heat">
            <thead><tr><th className="l">Company</th>{months.map(m => <th key={m}>{monthLabel(m)}</th>)}<th>Total</th></tr></thead>
            <tbody>
              {list.map(e => (
                <tr key={e.id} className={e.id === subject.id ? 'subj' : ''}>
                  <td className="l">{e.label}</td>
                  {months.map(m => { const v = S(e.id).months[m]?.[grid] || 0; return <td key={m} style={{ background: v ? `rgba(37,99,235,${0.08 + 0.62 * Math.sqrt(v / maxCell)})` : undefined, color: v / maxCell > 0.45 ? '#fff' : undefined }}>{v ? n0(v) : ''}</td> })}
                  <td><b>{n0(grid === 'auctions' ? S(e.id).auctions : S(e.id).acres)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="aq-fine">An auction that sold tracts in two months is counted in each month, so a row can add up to slightly more than its total.</p>
      </section>

      <section className="aq-card">
        <div className="aq-ct"><h2>Acres sold by state</h2><small>the {topStates.length} states with the most acres across these companies</small></div>
        <div className="aq-scroll">
          <table className="aq-table aq-heat">
            <thead><tr><th className="l">Company</th>{topStates.map(s => <th key={s}>{s}</th>)}<th>Other</th></tr></thead>
            <tbody>
              {list.map(e => {
                const st = S(e.id); const by = Object.fromEntries(st.states.map(s => [s.st, s.acres]))
                const other = st.acres - topStates.reduce((s, k) => s + (by[k] || 0), 0)
                return (
                  <tr key={e.id} className={e.id === subject.id ? 'subj' : ''}>
                    <td className="l">{e.label}</td>
                    {topStates.map(k => { const v = by[k] || 0; const sh = st.acres ? v / st.acres : 0; return <td key={k} title={v ? `${pct0(sh)} of this company's acres` : ''} style={{ background: v ? `rgba(22,163,74,${0.08 + 0.6 * sh})` : undefined }}>{v ? n0(v) : ''}</td> })}
                    <td>{other > 0.5 ? n0(other) : ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="aq-fine">Shading shows how much of that company&apos;s own acres sit in the state.</p>
      </section>

      <section className="aq-card">
        <div className="aq-ct"><h2>What they sell</h2><small>sold tracts in these dates</small></div>
        <div className="aq-scroll">
          <table className="aq-table">
            <thead><tr><th className="l">Company</th>{SIZE_BANDS.map(b => <th key={b.key}>{b.label}</th>)}<th>Farm ground</th><th>Pasture</th><th>Recreational</th><th>Other</th><th title="Sold tracts of 20+ acres that are at least 75% tillable">Cropland tracts</th><th title="Middle $/acre of cropland tracts ÷ national soil rating (NCCPI)">Cropland $ per soil rating</th></tr>
              <tr className="sub"><th className="l" /><th colSpan={SIZE_BANDS.length}>share of tracts by size</th><th colSpan={4}>share of acres by land type</th><th /><th>NCCPI</th></tr></thead>
            <tbody>
              {list.map(e => {
                const st = S(e.id)
                return (
                  <tr key={e.id} className={e.id === subject.id ? 'subj' : ''}>
                    <td className="l">{e.label}</td>
                    {st.sizes.map((v, i) => <td key={i}>{st.tracts ? pct0(v / st.tracts) : DASH}</td>)}
                    {['Farm', 'Pasture', 'Recreational', 'Other'].map(k => <td key={k}>{st.acres ? pct0(st.land[k] / st.acres) : DASH}</td>)}
                    <td>{n0(st.cropTracts)}</td>
                    <td>{st.cropNccpiN >= 5 ? usd0(st.cropPerNccpi) : DASH}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="aq-fine">Land type is the label on the listing (a tract tagged both Farm and Recreational counts as Farm ground). $ per soil rating is shown only with 5 or more cropland tracts.</p>
      </section>

      {hasResearch && (
        <section className="aq-card">
          <div className="aq-ct"><h2>People, offices and ownership</h2><small>read from each company&apos;s own website or announcements{feed.research_checked ? ` on ${fmtDate(feed.research_checked)}` : ''} · a blank means we could not confirm it</small></div>
          <div className="aq-scroll">
            <table className="aq-table aq-wrap">
              <thead><tr><th className="l">Company</th><th className="l">Founded</th><th className="l">Ownership</th><th className="l">Offices</th><th className="l">Employees</th><th className="l">Agents / sales people</th></tr></thead>
              <tbody>
                {list.map(e => { const r = research[e.id] || {}; return (
                  <tr key={e.id} className={e.id === subject.id ? 'subj' : ''}>
                    <td className="l"><button type="button" className="aq-link" onClick={() => onOpen(e.id)}>{e.label}</button></td>
                    <td className="l">{r.founded || DASH}</td><td className="l">{r.ownership || DASH}</td><td className="l">{r.offices || DASH}</td><td className="l">{r.employees || DASH}</td><td className="l">{r.agents || DASH}</td>
                  </tr>
                ) })}
              </tbody>
            </table>
          </div>
          <p className="aq-fine">Sources for every figure are listed on each company&apos;s breakdown.</p>
        </section>
      )}
    </>
  )
}

/* ══ Company breakdown ═══════════════════════════════════════════ */

function CompanyTab({ ctx, pick, setPick }: { ctx: Ctx; pick: string; setPick: (id: string) => void }) {
  const { featured, subject, S, prep, months, firstSeen, feed, byEntity } = ctx
  const e = prep.byId[pick] || featured[1]
  const st = S(e.id), sj = S(subject.id)
  const ov = overlap(st, sj)
  const others = prep.entities.filter(x => !x.featured)
  const research = feed.research?.[e.id]
  const isSubj = e.id === subject.id
  const chart = months.map(m => ({ m: monthLabel(m), Auctions: st.months[m]?.auctions || 0, Acres: Math.round(st.months[m]?.acres || 0) }))
  const quarters: Record<string, { a: Set<string>; acres: number; dollars: number }> = {}
  for (const r of byEntity[e.id] || []) if (r.s) {
    const q = `${r.m.slice(0, 4)} Q${Math.floor((+r.m.slice(5, 7) - 1) / 3) + 1}`
    const x = (quarters[q] ||= { a: new Set(), acres: 0, dollars: 0 }); x.a.add(r.l); x.acres += r.a || 0; x.dollars += r.sp || 0
  }
  const recent = [...(byEntity[e.id] || [])].filter(r => r.s).sort((a, b) => (a.d < b.d ? 1 : -1)).slice(0, 12)
  const rows: [string, string, string, string?][] = [
    ['Auctions sold', n0(st.auctions), n0(sj.auctions)],
    ['Tracts sold', n0(st.tracts), n0(sj.tracts)],
    ['Acres sold', n0(st.acres), n0(sj.acres)],
    ['Sale total', usdM(st.dollars), usdM(sj.dollars)],
    ['$/acre, all tracts', usd0(st.ppa), usd0(sj.ppa), 'Sale total ÷ acres sold'],
    ['Middle tract price, $/acre', usd0(st.medianPpa), usd0(sj.medianPpa), 'Half the tracts sold above this, half below'],
    ['Cropland tracts sold', n0(st.cropTracts), n0(sj.cropTracts), '20+ acres and at least 75% tillable'],
    ['Cropland middle price, $/acre', usd0(st.cropMedianPpa), usd0(sj.cropMedianPpa)],
    ['Acres per auction', n0(st.acresPerAuction), n0(sj.acresPerAuction)],
    ['Middle auction size, acres', n0(st.medianAuctionAcres), n0(sj.medianAuctionAcres)],
    ['Tracts per auction', n1(st.tractsPerAuction), n1(sj.tractsPerAuction)],
    ['Tillable share of acres', pct0(st.tillShare), pct0(sj.tillShare)],
    ['States with a sale', n0(st.states.length), n0(sj.states.length)],
    ['Counties with a sale', n0(st.counties.length), n0(sj.counties.length)],
    ['No-sale tracts on file', n0(st.noSaleTracts), n0(sj.noSaleTracts), 'Likely under-counted: companies often remove unsold lots'],
    ['Tracts not yet checked by our staff', n0(st.unverifiedTracts), n0(sj.unverifiedTracts), 'Counted above, but the listing has not had a staff review'],
  ]

  return (
    <>
      <div className="aq-chips">
        {featured.map(x => <button key={x.id} type="button" className={x.id === e.id ? 'on' : ''} onClick={() => setPick(x.id)}><i style={{ background: ctx.colorOf(x.id) }} />{x.label}</button>)}
        <select value={e.featured ? '' : e.id} onChange={ev => ev.target.value && setPick(ev.target.value)}>
          <option value="">Another company we track…</option>
          {others.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}
        </select>
      </div>

      <section className="aq-card">
        <div className="aq-ct"><h2>{e.label}</h2>
          <small>{[e.hq && `Office on file: ${e.hq}`, firstSeen[e.id] ? `first auction on file ${fmtDate(firstSeen[e.id])}` : 'no sold auctions on file'].filter(Boolean).join(' · ')}</small>
          {e.website && <a className="aq-btn" href={e.website} target="_blank" rel="noreferrer">Website</a>}</div>
        {e.id === 'uc' && <p className="aq-warn">United Country is a franchise network of independently owned offices. Only {e.companyIdx.length} of its local offices are tracked, so these numbers are a small slice, not the company.</p>}
        {st.tracts === 0 && <p className="aq-warn">Nothing sold at auction is on file for this company in the dates chosen.</p>}
        <div className="aq-two">
          <table className="aq-table aq-kv">
            <thead><tr><th className="l">{monthLabel(ctx.from)} to {monthLabel(ctx.to)}</th><th>{short(e.label)}</th>{!isSubj && <th>{short(subject.label)}</th>}</tr></thead>
            <tbody>{rows.map(r => <tr key={r[0]}><td className="l" title={r[3]}>{r[0]}{r[3] && <span className="aq-q" title={r[3]}>?</span>}</td><td><b>{r[1]}</b></td>{!isSubj && <td>{r[2]}</td>}</tr>)}</tbody>
          </table>
          <div>
            <h3>Auctions sold each month</h3>
            <div style={{ height: 170 }}><ResponsiveContainer><BarChart data={chart} margin={{ left: -18, right: 6, top: 6 }}><CartesianGrid stroke="#eef0f3" vertical={false} /><XAxis dataKey="m" tick={{ fontSize: 10 }} interval={0} angle={-40} textAnchor="end" height={42} /><YAxis tick={{ fontSize: 10 }} allowDecimals={false} /><Tooltip /><Bar dataKey="Auctions" fill={ctx.colorOf(e.id)} /></BarChart></ResponsiveContainer></div>
            <h3>Acres sold each month</h3>
            <div style={{ height: 170 }}><ResponsiveContainer><BarChart data={chart} margin={{ left: 0, right: 6, top: 6 }}><CartesianGrid stroke="#eef0f3" vertical={false} /><XAxis dataKey="m" tick={{ fontSize: 10 }} interval={0} angle={-40} textAnchor="end" height={42} /><YAxis tick={{ fontSize: 10 }} /><Tooltip /><Bar dataKey="Acres" fill="#64748b" /></BarChart></ResponsiveContainer></div>
          </div>
        </div>
      </section>

      {research && (
        <section className="aq-card">
          <div className="aq-ct"><h2>Company facts</h2><small>from outside our database{feed.research_checked ? `, read ${fmtDate(feed.research_checked)}` : ''} · only what we could confirm at the source</small></div>
          {research.summary && <p className="aq-p">{research.summary}</p>}
          <table className="aq-table aq-wrap">
            <tbody>{(research.facts || []).map((f, i) => <tr key={i}><td className="l" style={{ width: 220 }}>{f.label}</td><td className="l">{f.value}</td><td className="l" style={{ width: 200 }}>{f.source ? <a href={f.source} target="_blank" rel="noreferrer" className="aq-a">{f.source_label || hostOf(f.source)}</a> : DASH}</td></tr>)}</tbody>
          </table>
        </section>
      )}

      <div className="aq-two">
        <section className="aq-card">
          <div className="aq-ct"><h2>By state</h2></div>
          <table className="aq-table"><thead><tr><th className="l">State</th><th>Auctions</th><th>Tracts</th><th>Acres</th><th>Share of acres</th><th>$/acre</th></tr></thead>
            <tbody>{st.states.map(s => <tr key={s.st}><td className="l">{s.st}</td><td>{n0(s.auctions)}</td><td>{n0(s.tracts)}</td><td>{n0(s.acres)}</td><td>{pct0(s.acres / st.acres)}</td><td>{usd0(s.dollars / s.acres)}</td></tr>)}</tbody></table>
        </section>
        <section className="aq-card">
          <div className="aq-ct"><h2>Top counties</h2><small>by acres sold</small></div>
          <table className="aq-table"><thead><tr><th className="l">County</th><th>Auctions</th><th>Acres</th><th>$/acre</th>{!isSubj && <th title={`Acres ${subject.label} sold in the same county and dates`}>{short(subject.label)} acres</th>}</tr></thead>
            <tbody>{st.counties.slice(0, 12).map(c => { const sc = sj.counties.find(x => x.key === c.key); return <tr key={c.key}><td className="l">{c.co}, {c.st}</td><td>{n0(c.auctions)}</td><td>{n0(c.acres)}</td><td>{usd0(c.dollars / c.acres)}</td>{!isSubj && <td>{sc ? n0(sc.acres) : ''}</td>}</tr> })}</tbody></table>
        </section>
      </div>

      {!isSubj && (
        <section className="aq-card">
          <div className="aq-ct"><h2>Where it overlaps with {subject.label}</h2><small>same dates</small></div>
          <div className="aq-tiles">
            <Tile label="Counties where both sold" value={`${n0(ov.sharedCounties)} of ${n0(ov.counties)}`} />
            <Tile label={`Its acres inside ${short(subject.label)} counties`} value={pct0(ov.acresShare)} sub={`${n0(ov.acresInShared)} acres`} />
            <Tile label={`States both sold in`} value={ov.sharedStates.join(', ') || DASH} />
            <Tile label={`States where ${short(subject.label)} had no sale`} value={ov.newStates.join(', ') || 'None'} />
          </div>
        </section>
      )}

      <div className="aq-two">
        <section className="aq-card">
          <div className="aq-ct"><h2>By quarter</h2></div>
          <table className="aq-table"><thead><tr><th className="l">Quarter</th><th>Auctions</th><th>Acres</th><th>Sale total</th><th>$/acre</th></tr></thead>
            <tbody>{Object.keys(quarters).sort().map(q => <tr key={q}><td className="l">{q}</td><td>{n0(quarters[q].a.size)}</td><td>{n0(quarters[q].acres)}</td><td>{usdM(quarters[q].dollars)}</td><td>{usd0(quarters[q].dollars / quarters[q].acres)}</td></tr>)}</tbody></table>
          <p className="aq-fine">$/acre moves with the mix of ground sold each quarter as much as with the market. A first or last quarter can be a partial one.</p>
        </section>
        <section className="aq-card">
          <div className="aq-ct"><h2>Largest auctions</h2><small>by sale total</small></div>
          <table className="aq-table aq-wrap"><thead><tr><th className="l">Auction</th><th>Date</th><th>Tracts</th><th>Acres</th><th>Total</th></tr></thead>
            <tbody>{st.biggest.map(b => <tr key={b.l}><td className="l"><a className="aq-a" href={`/admin/listings/${b.l}`} target="_blank" rel="noreferrer">{b.title || `${b.co}, ${b.st}`}</a><div className="aq-dim">{b.co}, {b.st}</div></td><td>{fmtDate(b.d)}</td><td>{b.tracts}</td><td>{n0(b.acres)}</td><td>{usdM(b.dollars)}</td></tr>)}</tbody></table>
        </section>
      </div>

      <section className="aq-card">
        <div className="aq-ct"><h2>Most recent tracts sold</h2></div>
        <TractTable rows={recent} ctx={ctx} showCompany={false} />
      </section>
    </>
  )
}

function TractTable({ rows, ctx, showCompany }: { rows: XRow[]; ctx: Ctx; showCompany: boolean }) {
  return (
    <div className="aq-scroll">
      <table className="aq-table aq-wrap">
        <thead><tr>{showCompany && <th className="l">Company</th>}<th className="l">Date</th><th className="l">County</th><th className="l">Auction</th><th>Acres</th><th>Tillable</th><th>Soil rating</th><th>$/acre</th><th>Total</th></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={r.l + i}>
            {showCompany && <td className="l"><i className="aq-dot" style={{ background: ctx.colorOf(r.e) }} />{ctx.prep.byId[r.e]?.label}</td>}
            <td className="l">{fmtDate(r.d)}</td><td className="l">{r.co}, {r.st}</td>
            <td className="l"><a className="aq-a" href={`/admin/listings/${r.l}`} target="_blank" rel="noreferrer">{r.ti || 'Open listing'}</a>{r.tn ? ` · ${r.tn}` : ''}</td>
            <td>{n1(r.a)}</td><td>{pct0(r.tillPct)}</td><td>{r.r != null ? `${n1(r.r)} ${r.rt}` : DASH}</td><td>{usd0(r.p)}</td><td>{usdM(r.sp)}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}

/* ══ Similar auctions ════════════════════════════════════════════ */

const SIZES = [
  { k: '20-100', label: '20 to 100 acres', lo: 20, hi: 100 },
  { k: '30-60', label: '30 to 60 acres (about a 40)', lo: 30, hi: 60 },
  { k: '60-100', label: '60 to 100 acres (about an 80)', lo: 60, hi: 100 },
  { k: '100-200', label: '100 to 200 acres', lo: 100, hi: 200 },
  { k: '200+', label: '200 acres and up', lo: 200, hi: Infinity },
  { k: 'any', label: 'Any size, 20 acres and up', lo: 20, hi: Infinity },
]

function SimilarTab({ ctx }: { ctx: Ctx }) {
  const { inPeriod, prep, subject } = ctx
  const states = useMemo(() => {
    const c: Record<string, number> = {}
    for (const r of inPeriod) if (r.crop && r.r) c[r.st] = (c[r.st] || 0) + 1
    return Object.entries(c).filter(x => x[1] >= 10).sort((a, b) => b[1] - a[1]).map(x => x[0])
  }, [inPeriod])
  const [st, setSt] = useState('IA')
  const [size, setSize] = useState('20-100')
  const [band, setBand] = useState<number | null>(null)
  const [minTill, setMinTill] = useState(0.85)
  const stUse = states.includes(st) ? st : states[0] || 'IA'
  const rt = stateRatingType(inPeriod, stUse)
  const bands = useMemo(() => {
    const c: Record<number, number> = {}
    for (const r of inPeriod) if (r.crop && r.st === stUse && r.rt === rt && r.r) { const b = Math.floor(r.r / 10) * 10; c[b] = (c[b] || 0) + 1 }
    return Object.entries(c).map(([b, n]) => ({ lo: +b, n })).sort((a, b) => a.lo - b.lo)
  }, [inPeriod, stUse, rt])
  const defBand = stUse === 'IA' && bands.some(b => b.lo === 80) ? 80 : [...bands].sort((a, b) => b.n - a.n)[0]?.lo ?? 0
  const lo = band != null && bands.some(b => b.lo === band) ? band : defBand
  const sz = SIZES.find(s => s.k === size) || SIZES[0]
  const rows = useMemo(() => cohortRows(inPeriod, { st: stUse, acLo: sz.lo, acHi: sz.hi, rLo: lo, rHi: lo + 10, rt, minTill }), [inPeriod, stUse, sz, lo, rt, minTill])
  const lines = cohortByEntity(rows)
  const allMedian = median(rows.map(r => r.p as number))

  const [np, setNp] = useState(NEIGHBOR_DEFAULT)
  const matches = useMemo(() => neighborMatches(inPeriod, subject.id, np), [inPeriod, subject.id, np])
  const mLines = Object.entries(matches).map(([e, m]) => ({ e, n: m.length, med: median(m.map(x => x.diff)), above: m.filter(x => x.diff > 0).length, subj: new Set(m.flatMap(x => x.subject.map(s => s.l + s.tn))).size }))
    .sort((a, b) => b.n - a.n)
  const [openE, setOpenE] = useState<string | null>(null)

  return (
    <>
      <section className="aq-card">
        <div className="aq-ct"><h2>Same kind of tract, company by company</h2><small>pick a kind of tract; every company that sold one in these dates is listed</small></div>
        <div className="aq-filters">
          <label>State<select value={stUse} onChange={e => { setSt(e.target.value); setBand(null) }}>{states.map(s => <option key={s}>{s}</option>)}</select></label>
          <label>Size<select value={size} onChange={e => setSize(e.target.value)}>{SIZES.map(s => <option key={s.k} value={s.k}>{s.label}</option>)}</select></label>
          <label>Soil rating ({rt})<select value={lo} onChange={e => setBand(+e.target.value)}>{bands.map(b => <option key={b.lo} value={b.lo}>{b.lo} to {b.lo + 10}</option>)}</select></label>
          <label>Tillable<select value={minTill} onChange={e => setMinTill(+e.target.value)}><option value={0.75}>75% or more</option><option value={0.85}>85% or more</option><option value={0.95}>95% or more</option></select></label>
        </div>
        <p className="aq-p"><b>{rows.length}</b> sold tracts match. Middle price across all of them: <b>{usd0(allMedian)}</b>/acre.</p>
        <div className="aq-scroll">
          <table className="aq-table">
            <thead><tr><th className="l">Company</th><th>Tracts</th><th>Middle $/acre</th><th>Lowest</th><th>Highest</th><th>vs all matches</th><th>Avg soil rating</th><th title="Middle of each tract's $/acre ÷ its soil rating">$ per soil rating</th><th>Avg acres</th></tr></thead>
            <tbody>{lines.map(l => (
              <tr key={l.e} className={l.e === subject.id ? 'subj' : l.n < 3 ? 'thin' : ''}>
                <td className="l"><i className="aq-dot" style={{ background: ctx.colorOf(l.e) }} />{prep.byId[l.e]?.label}</td>
                <td>{l.n}</td><td><b>{usd0(l.medianPpa)}</b></td><td>{usd0(l.lo)}</td><td>{usd0(l.hi)}</td>
                <td>{l.medianPpa && allMedian ? signedPct(l.medianPpa / allMedian - 1) : DASH}</td><td>{n1(l.avgRating)}</td><td>{usd0(l.perRating)}</td><td>{n0(l.avgAcres)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <p className="aq-fine">Grey rows have fewer than 3 tracts: one sale can swing them. Even inside one state and soil band, price depends heavily on who farms next door, so read this alongside the neighbourhood comparison below.</p>
        <details className="aq-det"><summary>Show the {rows.length} tracts</summary><TractTable rows={[...rows].sort((a, b) => (a.d < b.d ? 1 : -1))} ctx={ctx} showCompany /></details>
      </section>

      <section className="aq-card">
        <div className="aq-ct"><h2>Same neighbourhood, same kind of ground</h2><small>each company&apos;s cropland tracts against {subject.label} cropland tracts that sold nearby</small></div>
        <p className="aq-p">A company&apos;s tract is compared only with {subject.label} tracts that sold within <b>{np.miles} miles</b> and <b>{Math.round(np.days / 30)} months</b> of it, with a soil rating within {Math.round(np.ratingPct * 100)}% and a tillable share within {Math.round(np.tillPts * 100)} points. This keeps the comparison inside one local market.</p>
        <div className="aq-filters">
          <label>Distance<select value={np.miles} onChange={e => setNp({ ...np, miles: +e.target.value })}><option value={10}>10 miles</option><option value={25}>25 miles</option><option value={50}>50 miles</option></select></label>
          <label>Time apart<select value={np.days} onChange={e => setNp({ ...np, days: +e.target.value })}><option value={90}>3 months</option><option value={180}>6 months</option><option value={365}>12 months</option></select></label>
        </div>
        <div className="aq-scroll">
          <table className="aq-table">
            <thead><tr><th className="l">Company</th><th title="This company's cropland tracts that had at least one comparable tract nearby">Tracts with a match</th><th>{short(subject.label)} tracts they were matched to</th><th title="Middle of (company $/acre ÷ nearby average) − 1">Middle difference in $/acre</th><th>Sold above the nearby {short(subject.label)} average</th><th /></tr></thead>
            <tbody>{mLines.map(l => (
              <React.Fragment key={l.e}>
                <tr className={l.n < 5 ? 'thin' : ''}>
                  <td className="l"><i className="aq-dot" style={{ background: ctx.colorOf(l.e) }} />{prep.byId[l.e]?.label}</td>
                  <td>{l.n}</td><td>{l.subj}</td><td><b>{signedPct(l.med)}</b></td><td>{l.above} of {l.n}</td>
                  <td><button type="button" className="aq-btn" onClick={() => setOpenE(openE === l.e ? null : l.e)}>{openE === l.e ? 'Hide' : 'Show pairs'}</button></td>
                </tr>
                {openE === l.e && (
                  <tr><td colSpan={6} className="l" style={{ background: '#fafbfc' }}>
                    <table className="aq-table aq-wrap">
                      <thead><tr><th className="l">Date</th><th className="l">County</th><th className="l">Tract</th><th>Acres</th><th>Soil rating</th><th>$/acre</th><th>Nearby {short(subject.label)} tracts</th><th>Their avg $/acre</th><th>Difference</th></tr></thead>
                      <tbody>{[...matches[l.e]].sort((a, b) => (a.row.d < b.row.d ? 1 : -1)).map((m, i) => (
                        <tr key={i}><td className="l">{fmtDate(m.row.d)}</td><td className="l">{m.row.co}, {m.row.st}</td>
                          <td className="l"><a className="aq-a" href={`/admin/listings/${m.row.l}`} target="_blank" rel="noreferrer">{m.row.ti || 'Open listing'}</a></td>
                          <td>{n1(m.row.a)}</td><td>{n1(m.row.r)} {m.row.rt}</td><td>{usd0(m.row.p)}</td>
                          <td title={m.subject.map(s => `${fmtDate(s.d)} · ${s.co} · ${n1(s.a)} ac · ${usd0(s.p)}/ac`).join('\n')}>{m.subject.length}</td><td>{usd0(m.subjectPpa)}</td><td>{signedPct(m.diff)}</td></tr>
                      ))}</tbody>
                    </table>
                  </td></tr>
                )}
              </React.Fragment>
            ))}</tbody>
          </table>
        </div>
        {mLines.length === 0 && <p className="aq-warn">No company has a cropland tract that close to a {subject.label} sale in these dates. Widen the distance or the dates.</p>}
        <p className="aq-fine">Grey rows have fewer than 5 matched tracts. A difference here still reflects things we cannot see: the neighbours, drainage, buildings, lease terms, and how each sale was run.</p>
      </section>
    </>
  )
}

/* ══ Map ═════════════════════════════════════════════════════════ */

function MapTab({ ctx }: { ctx: Ctx }) {
  const { featured, inPeriod, prep, months } = ctx
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(featured.map(e => [e.id, true])))
  const [others, setOthers] = useState(false)
  const [metric, setMetric] = useState<'acres' | 'auctions'>('acres')
  const [noSale, setNoSale] = useState(false)
  const [county, setCounty] = useState<CountyPick | null>(null)
  const shown = useMemo(() => inPeriod.filter(r => (prep.byId[r.e]?.featured ? on[r.e] : others) && (noSale || r.s === 1)), [inPeriod, on, others, noSale, prep])
  const labelOf = (id: string) => prep.byId[id]?.label || ''
  const inCounty = useMemo(() => (county ? shown.filter(r => countyKey(r) === county.key) : []), [shown, county])
  const sold = inCounty.filter(r => r.s === 1)
  const groups = useMemo(() => {
    const g: Record<string, { m: Record<string, { a: Set<string>; acres: number }>; a: Set<string>; acres: number }> = {}
    for (const r of sold) {
      const x = (g[r.e] ||= { m: {}, a: new Set(), acres: 0 })
      const mm = (x.m[r.m] ||= { a: new Set(), acres: 0 })
      mm.a.add(r.l); mm.acres += r.a || 0; x.a.add(r.l); x.acres += r.a || 0
    }
    return Object.entries(g).sort((a, b) => b[1].acres - a[1].acres)
  }, [sold])
  const csv = () => county && download(`${county.name}-${county.st}-auctions-by-month.csv`, toCsv(['Company', 'Month', 'Auctions', 'Acres'],
    groups.flatMap(([e, g]) => months.filter(m => g.m[m]).map(m => [labelOf(e), m, g.m[m].a.size, Math.round(g.m[m].acres * 10) / 10]))))

  return (
    <>
      <section className="aq-card">
        <div className="aq-ct"><h2>Companies on the map</h2>
          <button type="button" className="aq-btn" onClick={() => setOn(Object.fromEntries(featured.map(e => [e.id, true])))}>All</button>
          <button type="button" className="aq-btn" onClick={() => { setOn({}); setOthers(false) }}>None</button>
          <div className="aq-seg"><button type="button" className={metric === 'acres' ? 'on' : ''} onClick={() => setMetric('acres')}>Shade by acres</button><button type="button" className={metric === 'auctions' ? 'on' : ''} onClick={() => setMetric('auctions')}>Shade by auctions</button></div>
          <label className="aq-check"><input type="checkbox" checked={noSale} onChange={e => setNoSale(e.target.checked)} /> Show no-sale tracts</label>
        </div>
        <div className="aq-chips">
          {featured.map(e => <button key={e.id} type="button" className={on[e.id] ? 'on' : ''} onClick={() => setOn(o => ({ ...o, [e.id]: !o[e.id] }))}><i style={{ background: ctx.colorOf(e.id) }} />{e.label}</button>)}
          <button type="button" className={others ? 'on' : ''} onClick={() => setOthers(o => !o)}><i style={{ background: OTHER_COLOR }} />All other companies we track</button>
        </div>
      </section>
      <div className="aq-map">
        <AcqMap rows={shown} colorOf={ctx.colorOf} labelOf={labelOf} metric={metric} selected={county} onCounty={setCounty} />
        <aside className="aq-card aq-side">
          {!county && <><h2>Click a county</h2><p className="aq-p">You will see how many auctions and acres each company sold there, month by month. Each dot is one tract, placed on the tract itself. Click a dot for the sale.</p>
            <p className="aq-p"><b>{n0(shown.filter(r => r.s === 1).length)}</b> sold tracts shown · {monthLabel(ctx.from)} to {monthLabel(ctx.to)}</p></>}
          {county && (
            <>
              <div className="aq-ct"><h2>{county.name} County, {county.st}</h2><button type="button" className="aq-btn" onClick={() => setCounty(null)}>Close</button></div>
              {sold.length === 0 ? <p className="aq-p">None of the chosen companies sold a tract at auction here in these dates.</p> : (
                <>
                  <p className="aq-p"><b>{new Set(sold.map(r => r.l)).size}</b> auctions · <b>{n0(sold.reduce((s, r) => s + (r.a || 0), 0))}</b> acres · {usd0(sold.reduce((s, r) => s + (r.sp || 0), 0) / sold.reduce((s, r) => s + (r.a || 0), 0))}/acre</p>
                  <table className="aq-table">
                    <thead><tr><th className="l">Company / month</th><th>Auctions</th><th>Acres</th></tr></thead>
                    <tbody>{groups.map(([e, g]) => (
                      <React.Fragment key={e}>
                        <tr className="grp"><td className="l"><i className="aq-dot" style={{ background: ctx.colorOf(e) }} />{labelOf(e)}</td><td>{g.a.size}</td><td>{n0(g.acres)}</td></tr>
                        {months.filter(m => g.m[m]).map(m => <tr key={m}><td className="l" style={{ paddingLeft: 26 }}>{monthLabel(m)}</td><td>{g.m[m].a.size}</td><td>{n0(g.m[m].acres)}</td></tr>)}
                      </React.Fragment>
                    ))}</tbody>
                  </table>
                  <button type="button" className="aq-btn" style={{ marginTop: 8 }} onClick={csv}>Download this county</button>
                  <h3>Tracts</h3>
                  <table className="aq-table aq-wrap">
                    <thead><tr><th className="l">Date</th><th className="l">Company</th><th>Acres</th><th>$/acre</th></tr></thead>
                    <tbody>{[...inCounty].sort((a, b) => (a.d < b.d ? 1 : -1)).map((r, i) => <tr key={i}><td className="l"><a className="aq-a" href={`/admin/listings/${r.l}`} target="_blank" rel="noreferrer">{fmtDate(r.d)}</a></td><td className="l">{short(labelOf(r.e))}</td><td>{n1(r.a)}</td><td>{r.s ? usd0(r.p) : 'No sale'}</td></tr>)}</tbody>
                  </table>
                </>
              )}
            </>
          )}
        </aside>
      </div>
    </>
  )
}

/* ══ Notes ═══════════════════════════════════════════════════════ */

function NotesTab({ ctx }: { ctx: Ctx }) {
  const { prep, featured, firstSeen, feed } = ctx
  const total = prep.rows.filter(r => r.s).length
  return (
    <section className="aq-card aq-notes">
      <h2>How to read this</h2>
      <h3>Where the numbers come from</h3>
      <p>Every figure is counted from the auctions on file: {n0(total)} sold tracts from {prep.entities.length} companies. It is what we captured from each company&apos;s public sale results, not the company&apos;s own books. A company can have sold more than we show.</p>
      <h3>How far back each company goes</h3>
      <p>We started tracking companies at different times, and our capture got more complete through 2026. Compare companies only across dates when both were being tracked. Rising counts in fall 2026 are partly the normal fall sale season and partly our own wider capture.</p>
      <table className="aq-table" style={{ maxWidth: 520 }}><thead><tr><th className="l">Company</th><th className="l">First auction on file</th></tr></thead>
        <tbody>{featured.map(e => <tr key={e.id}><td className="l">{e.label}</td><td className="l">{firstSeen[e.id] ? fmtDate(firstSeen[e.id]) : 'none'}</td></tr>)}</tbody></table>
      <h3>What the words mean</h3>
      <ul>
        <li><b>Auction sold</b>: one auction listing with at least one tract that sold. Private-treaty (listed) sales and county-record sales are not included.</li>
        <li><b>Acres sold, sale total</b>: added up over the sold tracts.</li>
        <li><b>$/acre, all tracts</b>: sale total ÷ acres sold. Houses, buildings and small lots are in this number.</li>
        <li><b>Cropland tract</b>: a sold tract of 20 acres or more that is at least 75% tillable. Its middle price is the cleanest land-price figure here.</li>
        <li><b>Soil rating</b>: each state&apos;s own scale (CSR2 in Iowa, PI in Illinois, CPI in Minnesota and so on). Ratings are compared only inside one scale. NCCPI is the national scale, used when comparing across states.</li>
        <li><b>No-sale tracts</b>: lots that were offered and did not sell. Companies often take these down, so treat the counts as a floor.</li>
        <li><b>Dots on the map</b>: placed at the tract&apos;s own boundary. A faded dot means no boundary is on file and the spot is approximate.</li>
      </ul>
      <h3>What is not here</h3>
      <ul>
        <li>No commission rates, revenue, profit or debt. None of these companies publish them.</li>
        <li>No equipment, livestock or personal-property auctions. Real estate only.</li>
        <li>United Country as a whole. Only a few of its franchise offices are tracked.</li>
        <li>People and office counts appear only where we could read them at the source{feed.research_checked ? ` (checked ${fmtDate(feed.research_checked)})` : ''}.</li>
      </ul>
    </section>
  )
}

/* ══ Bits ════════════════════════════════════════════════════════ */

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return <div className="aq-tile"><div className="aq-lbl">{label}</div><div className="aq-val">{value}</div>{sub && <div className="aq-dim">{sub}</div>}</div>
}
const short = (s: string) => s.replace(/ (Auctioneers|Company|Farm Management|Real Estate & Auction|Real Estate|Group|Land Company|Auctions & Real Estate|Auction & Realty|Realty|\(tracked offices\))$/i, '')
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return 'source' } }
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
`
