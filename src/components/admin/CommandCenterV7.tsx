'use client'

/**
 * Command Center v7 — the Overview screen (owner: "Yes, build v7", 11/24).
 *
 * Design: ~/Documents/claude/proof_tv_1124/command_center_mockup_v7.html.
 * Data:   ~/Documents/claude/proof_tv_1124/v7_contract.md
 *   A. snapshot panel `overview`            -> the `ov` prop
 *   B. /api/admin/command-center/map/growth -> useGrowth()
 *   C. /api/admin/command-center/live       -> useLive(), polled every 2 s
 *
 * Owner rules this file keeps:
 *   - Every number comes from the API. A field that is null shows "—" with
 *     the short reason in muted text; there are no sample numbers anywhere.
 *   - No action buttons and no "N need attention" badges. The segmented
 *     controls only filter, and a Features row opens a read-only drawer.
 *   - Fills the window with no page scroll. Every size is in em, and the
 *     em is a viewport-scaled `--f`, so 1366x768 and 3840x2160 are the same
 *     picture at different sizes.
 *
 * MapLibre traps (the long comments in command-center/page.tsx LiveMap say
 * why, and they were each paid for): nothing touches the map until the
 * style is up (load OR styledata OR isStyleLoaded); sources are created with
 * their data in hand, not at style-ready; a callback from a removed map must
 * not write back into the live one (`alive`); the ResizeObserver watches the
 * wrapper, not the element MapLibre itself resizes.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import maplibregl from '@/lib/maplibre'
import 'maplibre-gl/dist/maplibre-gl.css'
import {
  ResponsiveContainer, ComposedChart, Area, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  BarChart, Bar, Legend,
} from 'recharts'
import fetchWithAuth from '@/lib/fetchWithAuth'
import { fixed } from '@/lib/numberFormat'
import { countyList, countyEmpty } from '@/lib/ccCountyList'
import { useFullscreen, FsIcon } from './useFullscreen'
import { CARD_INFO, type CardInfo, type CardInfoKey } from './ccCardInfo'
import CcQualityDrawer, { type QualityPick } from './CcQualityDrawer'
import CcAskPanel from './CcAskPanel'
import CcNotifications from './CcNotifications'
import CcMailingsDrawer from './CcMailingsDrawer'
import CcEmailDrawer, { type EmailRow } from './CcEmailDrawer'
import { attachEsriImagery, esriTransformRequest, imageryAttributionControl, imageryAttribution, imageryTileUrl } from '@/lib/esriImageryClient'
import PopupCancel from '@/components/PopupCancel'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://api.groundgoat.com'
const TZ = 'America/Chicago'

/* Customer problems come first from the API; past this many the card would
   push the Growth chart off the screen, so the rest are counted, not drawn. */

/** IA IL NE MO KS IN MN WI SD, with the overlays' room left on each side. */
const MIDWEST: [[number, number], [number, number]] = [[-104.2, 36.0], [-80.4, 49.4]]

const SAT_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
const PINK = '#F58CDE', BLUE = '#3987e5', AQUA = '#199e70', ORANGE = '#d95926'
const GOOD = '#2fbf71', WARN = '#f2b233', BAD = '#ef5350'
const BLANK = '#141a24'
const SEQ = ['#3a2238', '#8f4b83', '#F58CDE', '#ffe4f8']
const DIV = ['#d95926', '#2a2f3a', '#3987e5']

type Mode = 'new' | 'growth' | 'now' | 'all'
type Plan = 'all' | 'basic' | 'premium' | 'county' | 'firm' | 'trial'

const PLAN_NAME: Record<Plan, string> = {
  all: 'all plans', basic: 'Basic', premium: 'Premium',
  county: 'County', firm: 'Firm', trial: 'Free trial',
}

/* ── Formatting ───────────────────────────────────────────────────── */

const DASH = '—'
const isNum = (v: any) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))
/** Counts and metrics — the one rounding from numberFormat (same as every land figure). */
const n0 = (v: any, d = 0) => !isNum(v) ? DASH
  : (fixed(v, d) ?? DASH)
/** Milliseconds as the mockup writes speed: 0.8 s, 2.4 s, 6 s, 22 s. */
const secs = (ms: any) => {
  if (!isNum(ms)) return DASH
  const s = Number(ms) / 1000
  return (s >= 10 ? String(Math.round(s)) : String(Math.round(s * 10) / 10)) + ' s'
}
const secsFromS = (s: any) => isNum(s) ? secs(Number(s) * 1000) : DASH

/** Feed time: "9:12:32 PM" today, "Nov 24 · 9:12 PM" on earlier days (the feed scrolls back 3 days). */
const feedTime = (iso?: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const day = (x: Date) => x.toLocaleDateString('en-US', { timeZone: TZ })
  if (day(d) === day(new Date())) return timeFull(iso)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: TZ }) + ' · '
    + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ })
}
const timeFull = (iso?: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-US',
    { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: TZ })
}
const timeShort = (iso?: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-US',
    { hour: 'numeric', minute: '2-digit', timeZone: TZ }).replace(/\s?[AP]M$/, '')
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const weekLabel = (ymd: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || '')
  return m ? `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}` : DASH
}
const monthLabel = (ym: string) => {
  const m = /^(\d{4})-(\d{2})/.exec(ym || '')
  return m ? MONTHS[Number(m[2]) - 1] : ''
}
const esc = (s: any) => String(s ?? '').replace(/[&<>"']/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))

const weekdayNow = () => new Date().toLocaleDateString('en-US', { weekday: 'short', timeZone: TZ })

const dotClass = (s?: string) => s === 'green' ? 'g' : s === 'amber' ? 'w' : s === 'red' ? 'r' : 'x'

/* ── Colour ramps (client side, per mode / plan) ─────────────────── */

/* Map outlines (owner 11/25): gray county lines, white state borders. */
const COUNTY_LINE = '#6b7280'
const COUNTY_LINE_W: any = ['interpolate', ['linear'], ['zoom'], 3, 0.25, 6, 0.6, 9, 1]

function hexRgb(h: string): [number, number, number] {
  const v = parseInt(h.slice(1), 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}
function ramp(stops: string[], t: number): string {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1)
  const i = Math.min(stops.length - 2, Math.floor(x))
  const a = hexRgb(stops[i]), b = hexRgb(stops[i + 1]), f = x - i
  const c = a.map((v, k) => Math.round(v + (b[k] - v) * f))
  return `rgb(${c[0]},${c[1]},${c[2]})`
}
/** Round a maximum up to a figure a legend can print. */
function nice(v: number, floor: number): number {
  const x = Math.max(floor, v)
  const steps = [3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120, 150, 200, 300, 400, 500, 800, 1000]
  return steps.find(s => s >= x) ?? Math.ceil(x / 100) * 100
}
const pct95 = (vals: number[]) => {
  const v = vals.filter(x => x > 0).sort((a, b) => a - b)
  return v.length ? v[Math.min(v.length - 1, Math.floor(v.length * 0.95))] : 0
}

const pick = (o: any, plan: Plan): number => (o && isNum(o[plan])) ? Number(o[plan]) : 0
/* All customers (owner 12/27): the Subscribers card's people -- staff and
   firm users included -- "Now", or who became a subscriber in the period.
   An older server without `subs` falls back to paying + trial customers. */
const subsOf = (p: any) => (p && p.subs ? p.subs : p?.customers)

type Cfg = { mode: Mode; plan: Plan; per: number; mx: number }

function colorFor(p: any, c: Cfg): string {
  if (c.mode === 'growth') {
    const cur = pick(p.new, c.plan), pri = pick(p.prior, c.plan)
    if (cur + pri < 1) return BLANK
    return ramp(DIV, 0.5 + 0.5 * Math.max(-1, Math.min(1, (cur - pri) / c.mx)))
  }
  const v = c.mode === 'all' ? pick(subsOf(p), c.plan) : pick(p.new, c.plan)
  if (v < 0.5) return BLANK
  return ramp(SEQ, Math.sqrt(Math.min(c.mx, v) / c.mx))
}

function scaleFor(features: any[], mode: Mode, plan: Plan): number {
  const vals = features.map(f => {
    const p = f.properties || {}
    if (mode === 'growth') return Math.abs(pick(p.new, plan) - pick(p.prior, plan))
    return mode === 'all' ? pick(subsOf(p), plan) : pick(p.new, plan)
  })
  if (mode === 'growth') return nice(pct95(vals), 3)
  return nice(pct95(vals), mode === 'all' ? 8 : 4)
}

/* ── Data hooks ───────────────────────────────────────────────────── */

/** Endpoint B. Keeps the last good answer on screen while the next period loads. */
function useGrowth(period: number, mode: Mode) {
  const apiMode = mode === 'now' ? 'new' : mode
  const key = `${period}|${apiMode}`
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let stop = false
    const load = async () => {
      try {
        const r = await fetchWithAuth(`${API_URL}/api/admin/command-center/map/growth?period=${period}&mode=${apiMode}`)
        if (!r.ok) throw new Error(`the map endpoint answered ${r.status}`)
        const j = await r.json()
        if (!stop) { setData(j); setError(null) }
      } catch (e: any) {
        if (!stop) setError(e?.message || 'could not load the map')
      }
    }
    load()
    const t = setInterval(load, 60000)   // the server caches it for a minute
    return () => { stop = true; clearInterval(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return { data, error }
}

/** Endpoint C. Redis only on the server, so every two seconds is cheap. */
/* Module scope on purpose: declared inside the component it got a new
   identity every render, and the screen re-renders every 2 s from /live —
   React remounted the controls and swallowed clicks that straddled it. */
function Seg<T extends string | number>({ items, value, on }: { items: [T, string][]; value: T; on: (v: T) => void }) {
  return (
    <div className="v-seg" role="group">
      {items.map(([v, l]) => (
        <span key={String(v)} className={v === value ? 'on' : ''} role="button" tabIndex={0}
          onClick={() => on(v)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') on(v) }}>{l}</span>
      ))}
    </div>
  )
}

function useLive() {
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let stop = false
    let busy = false   // one request at a time: a slow reply must not land after a newer one
    const load = async () => {
      if (typeof document !== 'undefined' && document.hidden) return
      if (busy) return
      busy = true
      try {
        const r = await fetchWithAuth(`${API_URL}/api/admin/command-center/live`)
        if (!r.ok) throw new Error(`the live endpoint answered ${r.status}`)
        const j = await r.json()
        if (!stop) { setData(j); setError(null) }
      } catch (e: any) {
        if (!stop) setError(e?.message || 'could not load live activity')
      } finally {
        busy = false
      }
    }
    load()
    // Every second (owner 11/30: On now and the On now map, exact to the second).
    const t = setInterval(load, 1000)
    return () => { stop = true; clearInterval(t) }
  }, [])
  return { data, error }
}

/** Font size in px of the screen's em, for chart text that cannot use CSS. */
function useEmPx(ref: React.RefObject<HTMLElement | null>) {
  const [px, setPx] = useState(12)
  useEffect(() => {
    const read = () => {
      if (ref.current) setPx(parseFloat(getComputedStyle(ref.current).fontSize) || 12)
    }
    read()
    window.addEventListener('resize', read)
    return () => window.removeEventListener('resize', read)
  }, [ref])
  return px
}

/* ── Small pieces ─────────────────────────────────────────────────── */

/* A null point is "not measured that day" (e.g. before app tracking began):
   nothing is drawn there, so it never reads as a zero (11/26 audit). */
function Spark({ vals, color, bars, max }: { vals: (number | null)[]; color: string; bars?: boolean; max?: number }) {
  if (!vals || vals.length < 2) return null
  const n = vals.length
  const known = vals.filter((v): v is number => v !== null)
  if (!known.length) return null
  const hi = Math.max(max || 0, ...known, 1)
  const y = (v: number) => 28 - (v / hi) * 26
  if (bars) {
    const w = 100 / n
    return (
      <svg viewBox="0 0 100 30" preserveAspectRatio="none" width="100%" height="100%">
        {vals.map((v, i) => v !== null && v > 0 &&
          <rect key={i} x={i * w + w * 0.15} width={w * 0.7} y={y(v)} height={29 - y(v)} fill={color} rx={0.6} />)}
      </svg>
    )
  }
  const x = (i: number) => (i * 100 / (n - 1)).toFixed(2) // num-ok: svg chart coordinates
  const first = vals.findIndex(v => v !== null)
  const pts = vals.map((v, i) => (v === null ? null : `${x(i)},${y(v).toFixed(2)}`)).filter(Boolean) as string[] // num-ok: svg chart coordinates
  if (pts.length === 1) pts.push(pts[0])
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" width="100%" height="100%">
      <path d={`M${x(first)},29 L${pts.join(' L')} L100,29 Z`} fill={color} opacity={0.13} />
      <path d={`M${pts.join(' L')}`} fill="none" stroke={color} strokeWidth={2}
        vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  )
}
const series = (s: any): (number | null)[] => Array.isArray(s)
  ? s.map((p: any) => (p === null || p?.v === null ? null : Number(p?.v) || 0)) : []

/** A small chart with its axes named (owner 11/29: "I need the x-axis and
 *  y-axis labels so I know what the chart is telling me"). Left: the top of
 *  the scale and 0. Under it: where the time runs from and to, and what one
 *  point is. `max` must match what Spark scales to. */
function Axed({ vals, max, fmt, from, to, what, children }: {
  vals: (number | null)[]; max?: number; fmt?: (v: number) => string
  from: string; to: string; what: string; children: React.ReactNode
}) {
  const known = vals.filter((v): v is number => v !== null)
  const hi = known.length ? Math.max(max || 0, ...known, 1) : null
  const f = fmt || ((v: number) => n0(v))
  return (
    <div className="v-ax">
      <div className="v-axy" aria-hidden={hi === null}><span>{hi === null ? '' : f(hi)}</span><span>{hi === null ? '' : f(0)}</span></div>
      <div className="v-axp">{children}</div>
      <div className="v-axx"><span>{from}</span><span className="c">{what}</span><span>{to}</span></div>
    </div>
  )
}
const shortDay = (ymd?: string) => {
  if (!ymd) return ''
  const d = new Date(`${String(ymd).slice(0, 10)}T12:00:00Z`)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
}
const firstDay = (s: any) => (Array.isArray(s) && s.length ? shortDay(s[0]?.d) : '')

function Delta({ v, text }: { v: any; text: string }) {
  if (!isNum(v)) return null
  const x = Number(v)
  const cls = x > 0 ? 'v-up' : x < 0 ? 'v-dn' : 'v-fl'
  const arrow = x > 0 ? '▲' : x < 0 ? '▼' : '='
  return <span className={`v-d ${cls}`}>{arrow} {text}</span>
}

/* ── Card info (owner 11/29: a blue "i" on every card says what it shows
   and how each number on it is worked out) ───────────────────────────── */

const InfoCtx = React.createContext<(k: CardInfoKey) => void>(() => {})

function Info({ k }: { k: CardInfoKey }) {
  const open = React.useContext(InfoCtx)
  return (
    <button type="button" className="v-info" aria-label={`What is ${CARD_INFO[k].title}?`}
      onClick={(e) => { e.stopPropagation(); open(k) }}>i</button>
  )
}

function InfoPanel({ k, onClose }: { k: CardInfoKey | null; onClose: () => void }) {
  useEffect(() => {
    if (!k) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [k, onClose])
  if (!k) return null
  const c: CardInfo = CARD_INFO[k]
  return (
    <>
      <div className="v-scrim on" onClick={onClose} />
      <div className="v-infop" role="dialog" aria-modal="true" aria-label={c.title}>
        <div className="v-infoh"><span className="v-info v-info-s">i</span><h2>{c.title}</h2></div>
        <p className="v-infos">{c.shows}</p>
        <h4>How it&apos;s calculated</h4>
        <ul>{c.calc.map((line, i) => <li key={i}>{line}</li>)}</ul>
        {c.note && <p className="v-infon">{c.note}</p>}
        <PopupCancel tone="dark" onClick={onClose} />
      </div>
    </>
  )
}

/** "1 visitor outside the U.S. · 1 with no home county — not on the map"
 *  (owner 12/1: dots + this line always add up to On now). Since 12/18 a
 *  signed-out visitor has a dot at the approximate city of their connection;
 *  the ones here are those we could not place. Names on hover. */
function offMapNote(off: any): string {
  if (!off) return ''
  const v = Number(off.visitors) || 0, nc = Number(off.no_county) || 0
  const parts: string[] = []
  if (isNum(off.visitors_outside_us) || isNum(off.visitors_unknown)) {
    const out = Number(off.visitors_outside_us) || 0, unk = Number(off.visitors_unknown) || 0
    if (out) parts.push(`${n0(out)} visitor${out === 1 ? '' : 's'} outside the U.S.`)
    if (unk) parts.push(`${n0(unk)} visitor${unk === 1 ? '' : 's'}, place not known`)
  } else if (v) parts.push(`${n0(v)} signed-out visitor${v === 1 ? '' : 's'}`)
  if (nc) parts.push(`${n0(nc)} with no home county${off.no_county_names?.length ? ` (${off.no_county_names.join(', ')})` : ''}`)
  return parts.length ? `${parts.join(' · ')} — not on the map` : ''
}

/** "Near West Fargo, ND" — a visitor's place is approximate, so it never
 *  reads like an address. */
function visitorPlace(v: any): string {
  return v?.city ? `Near ${v.city}, ${v.state}` : `Somewhere in ${v?.state || 'the U.S.'}`
}

/* ── North star ───────────────────────────────────────────────────── */

/** "3 customers · 2 us · 1 signed-out" — who makes up On now (owner 11/27:
 *  everyone with the app or website open counts, us included). */
function onNowParts(live: any, o: any): string {
  const src = isNum(live?.on_now) ? { n: live.on_now, us: live.us, v: live.visitors } : { n: o?.now, us: o?.us, v: o?.visitors }
  if (!isNum(src.n) || !isNum(src.us) || !isNum(src.v)) return ''
  const cust = Number(src.n) - Number(src.us) - Number(src.v)
  const parts = [`${n0(cust)} customer${cust === 1 ? '' : 's'}`, `${n0(src.us)} us`]
  if (Number(src.v) > 0) parts.push(`${n0(src.v)} signed-out`)
  return parts.join(' · ')
}

/** Cancels ÷ new subscriptions for six periods (owner 12/3), All or one plan
 *  at a time, so he can see which plan we lose most. */
const RATIO_PLANS: { key: string; label: string; title: string }[] = [
  { key: 'all', label: 'All', title: 'Every plan' },
  { key: 'basic', label: 'Basic', title: 'Basic' },
  { key: 'premium', label: 'Premium', title: 'Premium' },
  { key: 'firm', label: 'Firm', title: 'Management Firm' },
]

function CancelRatioCard({ cr, why }: { cr: any; why: string }) {
  const [plan, setPlan] = useState('all')
  const rows: any[] | null = cr?.by_plan?.[plan] ?? (plan === 'all' ? cr?.periods : null) ?? null
  return (
    <div className="v-card v-k v-cr6">
      <div className="v-lab"><span>Cancels ÷ new subscriptions</span><Info k="cancelRatio" /></div>
      <div className="v-cr6p" role="group" aria-label="Plan">
        {RATIO_PLANS.map((p) => (
          <button key={p.key} type="button" title={p.title} aria-pressed={plan === p.key}
            className={plan === p.key ? 'on' : ''} onClick={() => setPlan(p.key)}>{p.label}</button>
        ))}
      </div>
      {rows ? (
        <div className="v-cr6g">
          {rows.map((r: any) => (
            <div key={r.key} className={`v-cr6c ${r.bad ? 'bad' : isNum(r.pct) ? 'ok' : 'none'}`}
              title={`${r.label}: ${r.cancels} cancelled or renewal off ÷ ${r.new} new subscriptions`}>
              <span className="l">{r.label}</span>
              <b>{isNum(r.pct) ? `${n0(r.pct, r.pct >= 100 ? 0 : 1)}%` : DASH}</b>
              <span className="f">{n0(r.cancels)} ÷ {n0(r.new)}</span>
            </div>
          ))}
        </div>
      ) : <div className="v-cmp">{reason(null, why)}</div>}
    </div>
  )
}

const reason = (x: any, text: string) => (x == null ? <span className="v-mut">{text}</span> : null)

function NorthStar({ ns, onNow, live, why, free, mailWhy, onMailings }: { ns: any; onNow: any; live?: any; why: string; free?: any; mailWhy: string; onMailings: () => void }) {
  const p = ns?.paying, o = ns?.on_now, nu = ns?.new_users
  const ac = ns?.active, cn = ns?.cancels, tp = ns?.trial_pay
  const nsub = ns?.new_subs, cr = ns?.cancel_ratio
  const onNowN = isNum(onNow) ? onNow : o?.now
  return (
    <section className="v-ns">
      <div className="v-card v-k v-hero">
        <div className="v-lab"><span>Paying subscribers</span><span>vs last week</span><Info k="paying" /></div>
        <div className="v-num">{n0(p?.now)}</div>
        <div className="v-cmp">
          {p ? <><Delta v={p.vs_week} text={n0(Math.abs(Number(p.vs_week)))} />
            <span className="v-sub">{isNum(p.today) ? `+${n0(p.today)} today · ` : ''}{n0(p.trialing)} on trial</span></>
            : <span className="v-mut">{why}</span>}
        </div>
        {/* Free accounts (owner 12/17): never billed, so not in the paying
            count. Its own line that wraps — never cut off at any width. */}
        {p && isNum(free?.free_accounts) && (
          <div className="v-free" data-testid="v7-free-accounts">
            {n0(free.free_accounts)} free {Number(free.free_accounts) === 1 ? 'account' : 'accounts'} ({n0(free.free_accounts_basic)} Basic, {n0(free.free_accounts_premium)} Premium)
          </div>
        )}
        <div className="v-sp"><Axed vals={series(p?.series_30d)} from={firstDay(p?.series_30d)} to="today" what="paying, end of each day"><Spark vals={series(p?.series_30d)} color={PINK} /></Axed></div>
      </div>

      <div className="v-card v-k">
        <div className="v-lab"><span>On now</span><span>app or website open</span><Info k="onNow" /></div>
        <div className="v-num">{n0(onNowN)}</div>
        <div className="v-cmp">
          {isNum(o?.vs_same_time_last_week)
            ? <Delta v={o.vs_same_time_last_week} text={`${n0(Math.abs(o.vs_same_time_last_week))} vs this time ${weekdayNow()}`} />
            : reason(null, 'no same-time comparison yet')}
          {onNowParts(live, o) && <span className="v-sub">{onNowParts(live, o)}</span>}
        </div>
        <div className="v-sp"><Axed vals={series(o?.series_24h)} from="24 h ago" to="now" what="signed-in people each hour"><Spark vals={series(o?.series_24h)} color={PINK} /></Axed></div>
      </div>

      <div className="v-card v-k">
        <div className="v-lab"><span>New users</span><span>today</span><Info k="newUsers" /></div>
        <div className="v-num">{n0(nu?.today)}</div>
        <div className="v-cmp">
          <Delta v={nu?.vs_usual} text={`${n0(Math.abs(Number(nu?.vs_usual)))} vs usual`} />
          {nu && <span className="v-sub">Wk {n0(nu.week)} · Mo {n0(nu.month)}</span>}
        </div>
        <div className="v-sp"><Axed vals={series(nu?.series_30d)} from={firstDay(nu?.series_30d)} to="today" what="sign-ups per day"><Spark vals={series(nu?.series_30d)} color={AQUA} bars /></Axed></div>
      </div>

      <div className="v-card v-k">
        <div className="v-lab"><span>New subscriptions</span><span>today</span><Info k="newSubs" /></div>
        <div className="v-num">{n0(nsub?.today)}</div>
        <div className="v-cmp">
          {nsub ? <span className="v-d v-fl">Wk {n0(nsub.week)} · Mo {n0(nsub.month)}</span> : reason(null, why)}
        </div>
        <div className="v-sp"><Axed vals={series(nsub?.series_30d)} from={firstDay(nsub?.series_30d)} to="today" what="new subscriptions per day"><Spark vals={series(nsub?.series_30d)} color={PINK} bars /></Axed></div>
      </div>

      <div className="v-card v-k">
        <div className="v-lab"><span>Active today</span><span>DAU</span><Info k="active" /></div>
        <div className="v-num">{n0(ac?.dau)}</div>
        <div className="v-cmp">
          <Delta v={ac?.dau_vs_week_pct} text={`${n0(Math.abs(Number(ac?.dau_vs_week_pct)))}%`} />
          {ac && <span className="v-sub">7-day {n0(ac.wau)} · 30-day {n0(ac.mau)}</span>}
        </div>
        <div className="v-sp"><Axed vals={series(ac?.series_30d)} from={firstDay(ac?.series_30d)} to="today" what="people active per day"><Spark vals={series(ac?.series_30d)} color={BLUE} bars /></Axed></div>
      </div>

      <div className="v-card v-k">
        <div className="v-lab"><span>Cancelled / renewal off</span><span>today</span><Info k="cancels" /></div>
        <div className="v-num">{n0(cn?.today)}</div>
        <div className="v-cmp">
          {cn && <><span className="v-d v-fl">Wk {n0(cn.week)} · Mo {n0(cn.month)}</span>
            <span className="v-sub">{isNum(cn.monthly_churn_pct) ? `${n0(cn.monthly_churn_pct, 1)}% monthly churn` : ''}</span></>}
        </div>
        <div className="v-sp"><Axed vals={series(cn?.series_30d)} max={3} from={firstDay(cn?.series_30d)} to="today" what="cancels per day"><Spark vals={series(cn?.series_30d)} color={ORANGE} bars max={3} /></Axed></div>
      </div>

      <MailingsCard m={ns?.mailings} why={mailWhy} onOpen={onMailings} />

      <CancelRatioCard cr={cr} why={why} />

      <div className="v-card v-k">
        <div className="v-lab"><span>Trials that pay</span><span>all finished</span><Info k="trials" /></div>
        <div className="v-num">{isNum(tp?.pct_30d) ? `${n0(tp.pct_30d, 1)}%` : DASH}</div>
        <div className="v-cmp">
          <Delta v={tp?.vs_prior_pts} text={`${n0(Math.abs(Number(tp?.vs_prior_pts)), 1)} pts`} />
          {tp && <span className="v-sub">{isNum(tp.ended) ? `${n0(tp.paid)} of ${n0(tp.ended)} paid · ` : ''}{isNum(tp.on_trial) ? `${n0(tp.on_trial)} on trial` : `${n0(tp.ending_this_week)} end in next 7 d`}</span>}
        </div>
        <div className="v-sp"><Axed vals={series(tp?.series_30d)} fmt={(v) => `${n0(v, 1)}%`} from={firstDay(tp?.series_30d)} to="today" what="% paid, as it stood each day"><Spark vals={series(tp?.series_30d)} color={AQUA} /></Axed></div>
      </div>
    </section>
  )
}

/* ── Subscribers (owner 12/23): total + who they are + on trial ─────── */

const SUB_DOT: Record<string, string> = {
  basic: BLUE, premium: PINK, county: AQUA, firm_admin: ORANGE, firm_user: ORANGE, free: '#22c55e', staff: '#4a5466',
}

/* ── Trials ending (owner 12/27): everyone whose free trial ends in the next
   7 days, their plan, and whether the charge can happen. No amounts (owner
   12/2). Soonest first. The parts of the summary add up to the trials. All
   Command Center staff see it (owner 12/27); if the server hides the list,
   the card is not drawn. */
const TRIAL_PILL: Record<string, string> = {
  will_charge: 'g', cancelled: 'n', invoice: 'n', no_card: 'b', card_expires: 'b',
  apple_retry: 'b', no_billing: 'b', unchecked: 'w', ended: 'w', nothing_due: 'n',
}
const TRIAL_SHORT: Record<string, string> = {
  will_charge: 'Will be charged', cancelled: 'Cancelled', invoice: 'Invoice',
  no_card: 'No card on file', card_expires: 'Card expires first', apple_retry: 'Apple can\u2019t charge',
  no_billing: 'No billing', unchecked: 'Not checked yet',
  ended: 'Trial ended', nothing_due: 'Nothing to charge',
}
const trialDay = (iso?: string | null) => {
  if (!iso) return DASH
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? DASH
    : d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: TZ })
}
const trialRead = (iso: string) => new Date(iso).toLocaleTimeString('en-US',
  { hour: 'numeric', minute: '2-digit', timeZone: TZ })
function TrialsEndingCard({ te, why }: { te: any; why: string }) {
  const rows: any[] = te ? [...(te.overdue || []), ...(te.rows || [])] : []
  const bs = te?.by_status || {}
  const overdue = Number(te?.overdue_count) || 0
  const problems = ['no_card', 'card_expires', 'apple_retry', 'no_billing']
    .reduce((a, k) => a + (Number(bs[k]) || 0), 0)
  return (
    <div className="v-card" data-testid="v7-trials-ending">
      <div className="v-ct"><h3>Trials ending</h3><small>next 7 days</small><Info k="trialsEnding" /></div>
      {!te ? <span className="v-mut">{DASH} {why}</span> : <>
        <div className="v-tes" data-testid="v7-trials-summary">
          <b>{n0(te.people)}</b> {te.people === 1 ? 'person' : 'people'} ·{' '}
          {te.count !== te.people ? <>{n0(te.count)} trials · </> : null}
          <span className="g">{n0(bs.will_charge)} will be charged</span> ·{' '}
          <span>{n0(bs.cancelled)} cancelled</span>
          {problems > 0 ? <> · <span className="b">{n0(problems)} can&apos;t be charged</span></> : null}
          {bs.invoice > 0 ? <> · <span>{n0(bs.invoice)} by invoice</span></> : null}
          {bs.unchecked > 0 ? <> · <span className="w">{n0(bs.unchecked)} not checked yet</span></> : null}
          {bs.nothing_due > 0 ? <> · <span>{n0(bs.nothing_due)} nothing to charge</span></> : null}
          {overdue > 0 ? <> · <span className="w">+ {n0(overdue)} past their end date</span></> : null}
          {te.cards_checked_at ? <> · <span>cards read {trialRead(te.cards_checked_at)}</span></>
            : <> · <span className="w">cards not read in the last hour</span></>}
        </div>
        <div className="v-feed">
          {rows.length ? rows.map((r: any, i: number) => (
            <div key={`${r.uid}${r.ends}${i}`} className="v-ter" data-testid="v7-trial-row"
              title={`${r.email}${r.detail ? ` · ${r.detail}` : ''}`}>
              <b>{r.name}</b>
              <span className={`v-tp ${TRIAL_PILL[r.status] || 'n'}`}>{TRIAL_SHORT[r.status] || r.label}</span>
              <span className="v-tl"><time>{trialDay(r.ends)}</time> · {r.plan}{r.detail ? ` · ${r.detail}` : ''}</span>
            </div>
          )) : <span className="v-mut">{DASH} no free trials end in the next 7 days</span>}
          {te.more > 0 ? <div className="v-feedend">and {n0(te.more)} more</div> : null}
        </div>
      </>}
    </div>
  )
}

function SubscribersCard({ sub, why }: { sub: any; why: string }) {
  const rows: any[] = sub?.rows || []
  return (
    <div className="v-card" data-testid="v7-subscribers">
      <div className="v-ct"><h3>Subscribers</h3><small>everyone with a plan, right now</small><Info k="subscribers" /></div>
      {!sub ? <span className="v-mut">{DASH} {why}</span> : <>
        <div className="v-sbt">
          <b data-testid="v7-subscribers-total">{n0(sub.total)}</b>
          {isNum(sub.own_paying)
            ? <span data-testid="v7-subscribers-own">{n0(sub.own_paying)} paying · {n0(sub.own_trialing)} on trial (= top card)<br />
                + {n0(sub.firm_users)} firm users · {n0(sub.staff)} staff
                {isNum(sub.cancelled_still_active) && <><br /><em data-testid="v7-subscribers-cancelled">{n0(sub.cancelled_still_active)} cancelled, still active</em></>}</span>
            : <span>{n0(sub.customers)} customers + {n0(sub.staff)} staff<br />{n0(sub.paying)} on a paid plan · {n0(sub.trialing)} on trial</span>}
        </div>
        <div className="v-sb">
          <div className="v-sbr v-fh"><span>Who</span><span>People</span><span>Paid plan</span><span>On trial</span></div>
          {rows.map((r: any) => (
            <div key={r.key} className="v-sbr" data-testid={`v7-sub-${r.key}`}>
              <span title={r.note ? `${r.label} (${r.note})` : r.label}>
                <span className="v-pd" style={{ background: SUB_DOT[r.key] || '#4a5466' }} />
                {r.label}{r.note ? <i> · {r.note}</i> : null}
              </span>
              <span>{n0(r.people)}</span>
              <span>{isNum(r.paying) ? n0(r.paying) : DASH}</span>
              <span>{isNum(r.trialing) ? n0(r.trialing) : DASH}</span>
            </div>
          ))}
          <div className="v-sbr v-sbsum"><span>Total</span><span>{n0(sub.total)}</span><span>{n0(sub.paying)}</span><span>{n0(sub.trialing)}</span></div>
        </div>
      </>}
    </div>
  )
}

/* ── The map ──────────────────────────────────────────────────────── */

function CountyMap({ features, nowCounties, nowVisitors, cfg, onPick, sat }: {
  features: any[] | null; nowCounties: any[] | null; cfg: Cfg
  /** Signed-out visitors on now, one entry per city (approximate place). */
  nowVisitors: any[] | null
  /** Satellite pictures under the heat instead of the plain dark map. */
  sat: boolean
  /** A county was clicked: open its people panel. */
  onPick: (state: string, county: string) => void
}) {
  const wrap = useRef<HTMLDivElement | null>(null)
  const box = useRef<HTMLDivElement | null>(null)
  const tip = useRef<HTMLDivElement | null>(null)
  const map = useRef<any>(null)
  const [ready, setReady] = useState(false)
  /* Chrome turns its graphics off after its graphics process crashes (until
     it is restarted) and MapLibre then throws from its constructor. Uncaught,
     that blanked the whole Command Center; the map card says so instead. */
  const [noGraphics, setNoGraphics] = useState(false)
  const cfgRef = useRef(cfg)
  cfgRef.current = cfg
  const pickRef = useRef(onPick)
  pickRef.current = onPick

  useEffect(() => {
    const container = box.current
    if (!container) return
    let alive = true
    let touched = false

    let m: any
    try {
    m = new maplibregl.Map({
      transformRequest: esriTransformRequest,
      container,
      style: {
        version: 8,
        // No picture basemap (as in the approved mockup): every tile service
        // tried printed place names across the Midwest or needed a key. State
        // outlines come from our own static file once the style is up.
        // Satellite (owner 11/25) is the same Esri imagery the main map uses: pictures
        // only, no lettering. Hidden until the Map / Satellite switch turns it on.
        sources: {
          sat: { type: 'raster', tiles: [imageryTileUrl(SAT_TILES)], tileSize: 256, maxzoom: 19, attribution: imageryAttribution() },
        },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': '#0e131b' } },
          { id: 'sat', type: 'raster', source: 'sat', layout: { visibility: 'none' } },
        ],
      },
      center: [-92, 42], zoom: 4,
      attributionControl: imageryAttributionControl(),
      dragRotate: false,
      pitchWithRotate: false,
    })
    } catch (e) {
      console.error('[command-center] map could not start', e)
      setNoGraphics(true)
      return
    }
    attachEsriImagery(m, 'sat', undefined, () => { m.addControl(new maplibregl.AttributionControl({ compact: true })) })  // paid Esri imagery: swaps once if the session arrives later
    map.current = m
    m.touchZoomRotate.disableRotation()

    /* The mouse wheel scrolls the page past the map instead of zooming it.
       It zooms once the map is clicked (until the pointer leaves), with
       Ctrl/Cmd or a trackpad pinch, and whenever the page has next to nothing
       to scroll, as on a big screen or with the map full screen. */
    let clicked = false
    const onDown = () => { clicked = true }
    const onLeave = () => { clicked = false }
    const onWheel = (e: WheelEvent) => {
      const page = container.closest('.v7')
      const pageScrolls = !!page && page.scrollHeight > page.clientHeight + 24
      const full = !!document.fullscreenElement?.classList.contains('v-mapcard')
      if (pageScrolls && !full && !clicked && !e.ctrlKey && !e.metaKey) e.stopPropagation()
    }
    container.addEventListener('pointerdown', onDown)
    container.addEventListener('pointerleave', onLeave)
    container.addEventListener('wheel', onWheel, { capture: true, passive: true })

    const fit = () => {
      const w = container.clientWidth, h = container.clientHeight
      if (!w || !h) return
      m.resize()
      // The same room the mockup leaves: the big number on the left, the
      // lists on the right, the weekly bars at the bottom right.
      m.fitBounds(MIDWEST, {
        padding: { left: w * 0.16, right: w * 0.22, top: h * 0.08, bottom: h * 0.05 }, animate: false,
      })
    }

    let styled = false
    const onStyled = () => {
      if (!alive || styled || !m.isStyleLoaded()) return
      styled = true
      fit()
      setReady(true)
      // Outlines: gray county lines inside each state, white state borders on top.
      Promise.all([
        fetch('/geo/us-states.json').then(r => r.json()),
        fetch('/geo/us-county-lines.json').then(r => r.json()).catch(() => null),
      ]).then(([states, countyLines]) => {
        if (!alive || m.getSource('cc7_states')) return
        const below = () => (m.getLayer('cc7_now_halo') ? 'cc7_now_halo' : undefined)
        m.addSource('cc7_states', { type: 'geojson', data: states })
        m.addLayer({ id: 'cc7_states_fill', type: 'fill', source: 'cc7_states',
          paint: { 'fill-color': '#141a24' } }, m.getLayer('cc7_fill') ? 'cc7_fill' : undefined)
        if (countyLines) {
          m.addSource('cc7_county_lines', { type: 'geojson', data: countyLines })
          m.addLayer({ id: 'cc7_county_lines', type: 'line', source: 'cc7_county_lines',
            paint: { 'line-color': COUNTY_LINE, 'line-width': COUNTY_LINE_W } }, below())
        }
        m.addLayer({ id: 'cc7_states_line', type: 'line', source: 'cc7_states',
          paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.9, 6, 1.4, 9, 2] } },
          below())
      }).catch(() => { /* outlines are context; the heat still draws without them */ })
    }
    m.on('load', onStyled)
    m.on('styledata', onStyled)
    if (m.isStyleLoaded()) onStyled()
    // A person moving the map owns the camera from then on.
    m.on('movestart', (e: any) => { if (e.originalEvent) touched = true })

    const ro = new ResizeObserver(() => {
      if (!alive || !styled) return
      if (touched) m.resize(); else fit()
    })
    if (wrap.current) ro.observe(wrap.current)

    return () => {
      alive = false
      container.removeEventListener('pointerdown', onDown)
      container.removeEventListener('pointerleave', onLeave)
      container.removeEventListener('wheel', onWheel, { capture: true })
      ro.disconnect()
      m.remove()
      map.current = null
      setReady(false)
    }
  }, [])

  /* Map / Satellite. The heat stays on top, a little see-through over pictures. */
  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    const apply = () => {
      if (m.getLayer('sat')) m.setLayoutProperty('sat', 'visibility', sat ? 'visible' : 'none')
      if (m.getLayer('cc7_states_fill')) m.setLayoutProperty('cc7_states_fill', 'visibility', sat ? 'none' : 'visible')
      if (m.getLayer('cc7_fill')) m.setPaintProperty('cc7_fill', 'fill-opacity', sat ? 0.72 : 0.96)
    }
    apply()
    // The outline layers arrive after a fetch; apply again once they exist.
    const t = window.setTimeout(apply, 1500)
    return () => window.clearTimeout(t)
  }, [sat, ready, features])

  /* Tooltip. Registered once per layer; reads the current filters from a ref. */
  const showTip = useCallback((e: any, html: string) => {
    const t = tip.current
    if (!t) return
    t.innerHTML = html
    t.style.display = 'block'
    const w = box.current?.clientWidth || 0
    const x = e.point.x + 14, y = e.point.y + 14
    t.style.left = Math.min(x, Math.max(0, w - t.offsetWidth - 8)) + 'px'
    t.style.top = y + 'px'
  }, [])
  const hideTip = useCallback(() => { if (tip.current) tip.current.style.display = 'none' }, [])

  /* County fill. Created with data in hand; updated in place afterwards. */
  useEffect(() => {
    const m = map.current
    if (!m || !ready || !features) return
    const data: any = {
      type: 'FeatureCollection',
      features: features.map(f => ({
        type: 'Feature', geometry: f.geometry,
        properties: { ...f.properties, _c: colorFor(f.properties || {}, cfg) },
      })),
    }
    const existing: any = m.getSource('cc7_counties')
    if (existing) existing.setData(data)
    else m.addSource('cc7_counties', { type: 'geojson', data })

    if (!m.getLayer('cc7_fill')) {
      m.addLayer({
        id: 'cc7_fill', type: 'fill', source: 'cc7_counties',
        paint: { 'fill-color': ['get', '_c'], 'fill-opacity': 0.96 },
      })
      m.addLayer({
        id: 'cc7_line', type: 'line', source: 'cc7_counties',
        paint: { 'line-color': COUNTY_LINE, 'line-width': COUNTY_LINE_W },
      })
      // County and state lines stay drawn over the county colours.
      for (const id of ['cc7_county_lines', 'cc7_states_line']) {
        if (m.getLayer(id)) m.moveLayer(id, m.getLayer('cc7_now_halo') ? 'cc7_now_halo' : undefined)
      }
      m.on('mousemove', 'cc7_fill', (e: any) => {
        const p = e.features?.[0]?.properties
        if (!p) return
        const c = cfgRef.current
        const j = (v: any) => { try { return typeof v === 'string' ? JSON.parse(v) : v } catch { return null } }
        const cur = pick(j(p.new), c.plan), pri = pick(j(p.prior), c.plan), all = pick(j(p.customers), c.plan)
        const d = cur - pri
        const subsNow = j(p.subs_now)
        if (c.mode === 'all' && subsNow) {
          const nowN = pick(subsNow, c.plan), inPer = pick(j(p.subs), c.plan)
          showTip(e, `<b>${esc(p.county)} County, ${esc(p.state)}</b><span>Subscribers now:</span> ${nowN}`
            + (c.per ? `<br><span>Became subscribers in the last ${c.per} d:</span> ${inPer}` : ''))
          return
        }
        showTip(e, `<b>${esc(p.county)} County, ${esc(p.state)}</b><span>New users ${c.per || 30} d:</span> ${cur} `
          + `<span>· before:</span> ${pri} <span>·</span> ${d >= 0 ? '+' : ''}${d}<br><span>Customers:</span> ${all}`)
      })
      m.on('mouseleave', 'cc7_fill', () => { hideTip(); m.getCanvas().style.cursor = '' })
      m.on('mouseenter', 'cc7_fill', () => { m.getCanvas().style.cursor = 'pointer' })
      m.on('click', 'cc7_fill', (e: any) => {
        const p = e.features?.[0]?.properties
        if (p?.state && p?.county) { hideTip(); pickRef.current(p.state, p.county) }
      })
    }
    const showFill = cfg.mode !== 'now'
    for (const id of ['cc7_fill', 'cc7_line']) {
      m.setLayoutProperty(id, 'visibility', showFill ? 'visible' : 'none')
    }
  }, [features, cfg, ready, showTip, hideTip])

  /* Who is on right now: pink circles at their home county. */
  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    const on = cfg.mode === 'now'
    const pts = (nowCounties || []).filter(c => isNum(c.lat) && isNum(c.lng))
    const data: any = {
      type: 'FeatureCollection',
      features: pts.map(c => ({
        type: 'Feature', geometry: { type: 'Point', coordinates: [Number(c.lng), Number(c.lat)] },
        properties: { n: Number(c.n) || 1, county: c.county, state: c.state, people: JSON.stringify(c.people || []) },
      })),
    }
    const existing: any = m.getSource('cc7_now')
    if (existing) existing.setData(data)
    else if (on) m.addSource('cc7_now', { type: 'geojson', data })
    if (!m.getSource('cc7_now')) return

    if (!m.getLayer('cc7_now_dot')) {
      m.addLayer({
        id: 'cc7_now_halo', type: 'circle', source: 'cc7_now',
        paint: { 'circle-radius': ['+', 8, ['*', ['get', 'n'], 5]], 'circle-color': PINK, 'circle-opacity': 0.18 },
      })
      m.addLayer({
        id: 'cc7_now_dot', type: 'circle', source: 'cc7_now',
        paint: {
          'circle-radius': ['+', 4, ['*', ['get', 'n'], 1.6]], 'circle-color': PINK,
          'circle-stroke-color': '#0b0e13', 'circle-stroke-width': 1.5,
        },
      })
      m.on('mousemove', 'cc7_now_dot', (e: any) => {
        const p = e.features?.[0]?.properties
        if (!p) return
        let people: any[] = []
        try { people = JSON.parse(p.people) } catch { /* none */ }
        const list = people.slice(0, 6).map(x => `${esc(x.name || x.email || 'Someone')}${x.device ? ` <span>· ${esc(x.device)}</span>` : ''}`).join('<br>')
        showTip(e, `<b>${esc(p.county)} County, ${esc(p.state)}</b><span>On now:</span> ${esc(p.n)}${list ? '<br>' + list : ''}`)
      })
      m.on('mouseleave', 'cc7_now_dot', () => { hideTip(); m.getCanvas().style.cursor = '' })
      m.on('mouseenter', 'cc7_now_dot', () => { m.getCanvas().style.cursor = 'pointer' })
      m.on('click', 'cc7_now_dot', (e: any) => {
        const p = e.features?.[0]?.properties
        if (p?.state && p?.county) { hideTip(); pickRef.current(p.state, p.county) }
      })
    }
    for (const id of ['cc7_now_halo', 'cc7_now_dot']) {
      m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')
    }
    if (!on) hideTip()
  }, [nowCounties, cfg.mode, ready, showTip, hideTip])

  /* Signed-out visitors on right now: blue circles at the approximate city
     their internet connection is in (owner 12/18). Drawn under the pink
     customer dots, and not clickable: a visitor has no account to open. */
  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    const on = cfg.mode === 'now'
    const pts = (nowVisitors || []).filter(c => isNum(c.lat) && isNum(c.lng))
    const data: any = {
      type: 'FeatureCollection',
      features: pts.map(c => ({
        type: 'Feature', geometry: { type: 'Point', coordinates: [Number(c.lng), Number(c.lat)] },
        properties: { n: Number(c.n) || 1, place: visitorPlace(c) },
      })),
    }
    const existing: any = m.getSource('cc7_vis')
    if (existing) existing.setData(data)
    else if (on) m.addSource('cc7_vis', { type: 'geojson', data })
    if (!m.getSource('cc7_vis')) return

    if (!m.getLayer('cc7_vis_dot')) {
      const under = m.getLayer('cc7_now_halo') ? 'cc7_now_halo' : undefined
      m.addLayer({
        id: 'cc7_vis_halo', type: 'circle', source: 'cc7_vis',
        paint: { 'circle-radius': ['+', 8, ['*', ['get', 'n'], 5]], 'circle-color': BLUE, 'circle-opacity': 0.18 },
      }, under)
      m.addLayer({
        id: 'cc7_vis_dot', type: 'circle', source: 'cc7_vis',
        paint: {
          'circle-radius': ['+', 4, ['*', ['get', 'n'], 1.6]], 'circle-color': BLUE,
          'circle-stroke-color': '#0b0e13', 'circle-stroke-width': 1.5,
        },
      }, under)
      m.on('mousemove', 'cc7_vis_dot', (e: any) => {
        const p = e.features?.[0]?.properties
        if (!p) return
        showTip(e, `<b>${esc(p.place)}</b><span>Signed-out visitors on now:</span> ${esc(p.n)}<br><span>Approximate, from their internet connection. A phone on a cell network can show far from where it is.</span>`)
      })
      m.on('mouseleave', 'cc7_vis_dot', () => { hideTip() })
    }
    for (const id of ['cc7_vis_halo', 'cc7_vis_dot']) {
      m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')
    }
  }, [nowVisitors, cfg.mode, ready, showTip, hideTip])

  return (
    <div className="v-mapwrap" ref={wrap}>
      <div className="v-mapgl" ref={box} />
      <div className="v-tip" ref={tip} />
      {noGraphics && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center',
          justifyContent: 'center', padding: 24, textAlign: 'center', color: '#cbd5e1',
          fontSize: 15, lineHeight: 1.5, zIndex: 5 }}>
          <div>
            <div style={{ fontWeight: 700, color: '#fff', marginBottom: 6 }}>The map can&rsquo;t draw in this browser right now</div>
            This browser has its graphics turned off. Quit and reopen the browser to bring the map back.
            Everything else on this screen is still live.
          </div>
        </div>
      )}
    </div>
  )
}

/* ── County drawer (owner 11/25): click a county → everyone who lives there ── */

const PLAN_SHORT: Record<string, string> = {
  basic: 'Basic', premium: 'Premium', county: 'County', firm: 'Firm',
  trial: 'Free trial', free: 'Free account', none: 'No plan',
}
const PLAN_DOT: Record<string, string> = {
  premium: PINK, basic: BLUE, county: AQUA, firm: ORANGE, trial: WARN, free: '#22c55e', none: '#4a5466',
  seat: ORANGE, seat_trial: WARN,
}
const TIER_NAME: Record<string, string> = {
  basic: 'Basic', premium: 'Premium', county: 'County', firm: 'Management firm',
}
/** Owner 12/17: always say which plan — "Free trial · Premium",
 *  "Management firm · Compeer Financial", "Firm member · Compeer Financial". */
const planLabel = (p: any): string => {
  const firm = p?.firm ? ` · ${p.firm}` : ''
  const tier = TIER_NAME[p?.tier] || ''
  switch (p?.plan) {
    case 'trial': return tier ? `Free trial · ${tier}${firm}` : 'Free trial'
    case 'free': return tier ? `Free account · ${tier}` : 'Free account'
    case 'firm': return `Management firm${firm}`
    case 'seat': return `Firm member${firm}`
    case 'seat_trial': return `Free trial · Firm member${firm}`
    default: return PLAN_SHORT[p?.plan] || p?.plan || DASH
  }
}
/** 34 → "34 d", 75 → "2 mo", 400 → "1 yr 1 mo". */
const since = (days: any) => {
  if (!isNum(days)) return DASH
  const d = Number(days)
  if (d < 1) return 'today'
  if (d < 60) return `${d} d`
  const mo = Math.floor(d / 30.44)
  if (mo < 12) return `${mo} mo`
  const y = Math.floor(mo / 12), r = mo % 12 // num-ok: account age years/months
  return r ? `${y} yr ${r} mo` : `${y} yr`
}

function CountyDrawer({ pick, onClose, mode, per }: {
  pick: { state: string; county: string } | null; onClose: () => void; mode?: Mode; per?: number
}) {
  const [d, setD] = useState<any>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  useEffect(() => {
    if (!pick) return
    let alive = true
    setD(null); setErr('')
    const q = `state=${encodeURIComponent(pick.state)}&county=${encodeURIComponent(pick.county)}`
    fetchWithAuth(`${API_URL}/api/admin/command-center/map/county?${q}`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(j => { if (alive) { if (j?.available === false) setErr(j.reason || 'not available'); else setD(j) } })
      .catch(e => { if (alive) setErr(String(e?.message || e)) })
    return () => { alive = false }
  }, [pick])
  const open = !!pick
  const { people, staff } = countyList(d, mode, per)
  const bp = d?.by_plan || {}
  const paying = (bp.basic || 0) + (bp.premium || 0) + (bp.county || 0) + (bp.firm || 0)
  /* All customers (owner 12/27): the boxes are the map's own people for this
     county -- the Subscribers card's rule, staff included -- for Now or the
     period on the map, so they add up to the map's figure. An older server
     without `subs` keeps the boxes below. */
  const sb = mode === 'all' && d?.subs ? d.subs[String(per || 0)] : null
  return (
    <>
      <div className={`v-scrim ${open ? 'on' : ''}`} onClick={onClose} />
      <aside className={`v-drawer ${open ? 'on' : ''}`} aria-hidden={!open}>
        {pick && <>
          <h2>{d?.county || pick.county} County, {pick.state}
            <span className="v-hint">click outside to close</span></h2>
          {sb ? <div className="v-dk">
            <div><span>{per ? `New in ${per} days` : 'Subscribers now'}</span><b>{n0(sb.all)}</b></div>
            <div><span>Paying</span><b>{n0(sb.paying)}</b></div>
            <div><span>Free trial</span><b>{n0(sb.trial)}</b></div>
            <div><span>Firm member</span><b>{n0(sb.seat)}</b></div>
            <div><span>Free account</span><b>{n0(sb.free)}</b></div>
            <div><span>Staff</span><b>{n0(sb.staff)}</b></div>
          </div> : <div className="v-dk">
            <div><span>People</span><b>{d ? n0(d.count) : DASH}</b></div>
            <div><span>Paying</span><b>{d ? n0(paying) : DASH}</b></div>
            <div><span>Free trial</span><b>{d ? n0(bp.trial || 0) : DASH}</b></div>
            {/* Free accounts (owner 12/17): never billed, never counted as paying. */}
            {d && bp.free != null && <div><span>Free account</span><b>{n0(bp.free || 0)}</b></div>}
            {/* Firm members (owner 12/17): the firm pays, counted once through its admin. */}
            {d && (bp.seat || bp.seat_trial) ? <div><span>Firm member</span><b>{n0((bp.seat || 0) + (bp.seat_trial || 0))}</b></div> : null}
            <div><span>No plan</span><b>{d ? n0(bp.none || 0) : DASH}</b></div>
          </div>}
          <div className="v-cp">
            <div className="v-cph">
              <span>Name</span><span>Plan</span><span>Subscribed</span>
              <span title={`Average actions per day over the last ${d?.usage_days || 30} days (or since they signed up)`}>Actions / day</span>
              <span title={`Days they used Ground Goat in the last ${d?.usage_days || 30}`}>Days used (30)</span>
            </div>
            <div className="v-cpb">
              {err ? <div className="v-mut v-cpm">{DASH} {err}</div>
                : !d ? <div className="v-mut v-cpm">Loading…</div>
                : !people.length && !staff.length ? <div className="v-mut v-cpm">{DASH} {countyEmpty(d, mode, per)}</div>
                : [...people.map((p, i) => (
                  <div className="v-cpr" key={i}>
                    <span className="v-cpn"><b>{p.name}</b><i>{p.email}</i></span>
                    <span><span className="v-pd" style={{ background: PLAN_DOT[p.plan] || '#4a5466' }} />{planLabel(p)}</span>
                    <span>{p.plan === 'none' ? DASH : since(p.subscribed_days)}</span>
                    <span>{n0(p.actions_per_day, 1)}</span>
                    <span>{n0(p.days_used_30d)}</span>
                  </div>
                )), ...staff.map((p, i) => (
                  <div className="v-cpr" key={`staff${i}`}>
                    <span className="v-cpn"><b>{p.name}</b><i>{p.email}</i></span>
                    <span><span className="v-pd" style={{ background: '#4a5466' }} />Ground Goat staff</span>
                    <span>{DASH}</span><span>{DASH}</span><span>{DASH}</span>
                  </div>
                ))]}
            </div>
          </div>
        </>}
      </aside>
    </>
  )
}

/* ── Feed drawer (owner 11/25): click any Happening-now row ───────── */

const EV_NAME: Record<string, string> = {
  report: 'Report', search: 'Goat Search', search_empty: 'Goat Search', tract: 'Tract', parcel: 'Parcel',
  subscribe: 'Subscription', signup: 'New sign-up', save: 'Saved', crash: 'App crash',
  checkout_failed: 'Checkout failed', cancel: 'Cancellation', mailing: 'Mailing list',
  upgrade: 'Upgrade', downgrade: 'Downgrade', change: 'Plan change',
}
const dayTime = (iso?: string | null) => {
  if (!iso) return DASH
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? DASH : d.toLocaleString('en-US', // num-ok: timestamp
    { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: TZ })
}
/** +16185548611 -> (618) 554-8611; anything else as given. */
const phoneFmt = (p?: string | null) => {
  const d = String(p || '').replace(/\D/g, '')
  const t = d.length === 11 && d.startsWith('1') ? d.slice(1) : d
  return t.length === 10 ? `(${t.slice(0, 3)}) ${t.slice(3, 6)}-${t.slice(6)}` : (p || DASH)
}
/** Exact time when we have it; otherwise the hour they were active in. */
const lastActive = (iso?: string | null, exact?: boolean) => {
  if (!iso || exact !== false) return dayTime(iso)
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? DASH : `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: TZ })}, ${d.toLocaleTimeString('en-US', { hour: 'numeric', timeZone: TZ })} hour`
}
const LONG_ROWS = new Set(['Stack trace', 'Last steps before the crash', 'Search details', 'Report settings', 'Error', 'Asked'])

/* Goat Search rows (owner 11/30): what it answered, right under what was
   asked. The backend sends `answer` beside `question` (null for old rows). */
const GS_ANSWER = 'Goat Search answered'
function gsRows(ev: any, d: any): [string, any][] {
  const rows: [string, any][] = d?.rows || []
  if (!d || !String(ev?.ref || '').startsWith('gs:')) return rows
  const out = rows.filter(([k]) => k !== 'Answer')
  const a = d.answer ?? ev?.answer
  const i = out.findIndex(([k]) => k === 'Asked')
  out.splice(i + 1, 0, [GS_ANSWER, a == null || a === '' ? 'Answer not recorded' : String(a)])
  return out
}

function EventDrawer({ ev, onPick, onClose }: { ev: any | null; onPick: (e: any) => void; onClose: () => void }) {
  const [d, setD] = useState<any>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  useEffect(() => {
    if (!ev) return
    let alive = true
    setD(null); setErr('')
    const q = new URLSearchParams()
    if (ev.ref) q.set('ref', ev.ref)
    if (ev.uid) q.set('uid', ev.uid)
    if (ev.email) q.set('email', ev.email)
    if (ev.t) q.set('t', ev.t)   // which device at that moment (owner 12/15)
    fetchWithAuth(`${API_URL}/api/admin/command-center/live/event?${q}`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(j => { if (alive) { if (j?.available === false) setErr(j.reason || 'not available'); else setD(j) } })
      .catch(e => { if (alive) setErr(String(e?.message || e)) })
    return () => { alive = false }
  }, [ev])
  const open = !!ev
  const [tag, cls] = evTag(ev)
  const rows: [string, any][] = gsRows(ev, d)
  const act = ev?.act
  // Owner 12/15: "show me what device the user is on" — the action's own
  // device when it carried one, else what the server knows for that moment.
  const device: string | null = act?.device || d?.device || null
  const devRows: [string, any][] = [['Device', device || (d ? 'Not recorded for this one' : null)]]
    .filter(([, v]) => v) as any
  const actRows: [string, any][] = act ? [
    ['Request', act.endpoint], ['Took', isNum(act.ms) ? secs(act.ms) : null],
    ['Answer', isNum(act.status) ? (Number(act.status) < 400 ? `OK (${act.status})` : `Failed (${act.status})`) : null],
    ['Plan chosen', act.plan], ['Error', act.error],
  ].filter(([, v]) => v !== null && v !== undefined && v !== '') as any : []
  const p = d?.person
  const recent: any[] = d?.recent || []
  return (
    <>
      <div className={`v-scrim ${open ? 'on' : ''}`} onClick={onClose} />
      <aside className={`v-drawer v-evd ${open ? 'on' : ''}`} aria-hidden={!open}>
        {ev && <>
          <h2><span className={`v-ic ${cls}`}>{tag}</span>{EV_NAME[ev.type] || 'Action'}
            <span className="v-hint">click outside to close</span></h2>
          <div className="v-evsum"><b>{ev.name || ev.email || 'Someone'}</b> {ev.text}
            <small>{dayTime(ev.t)}{ev.place ? ` · ${ev.place}` : ''}</small></div>
          <div className="v-evscroll">
            <div className="v-dl">
              <div><b>What happened</b><span /></div>
              {[...devRows, ...actRows, ...rows].length ? [...devRows, ...actRows, ...rows].map(([k, v], i) => (
                (LONG_ROWS.has(k) && String(v).length > 60) || (k === GS_ANSWER && /\n|.{61}/.test(String(v)))
                  ? <div key={i} className="v-long"><span>{k}</span><pre>{String(v)}</pre></div>
                  : <div key={i}><span>{k}</span><b>{String(v)}</b></div>
              )) : <div><span className="v-mut">{err ? `${DASH} ${err}` : !d ? 'Loading…' : `${DASH} nothing more was saved for this one`}</span><b /></div>}
            </div>
            <div className="v-dl">
              <div><b>Who</b><span /></div>
              {p ? <>
                <div><span>Name</span><b>{p.name}</b></div>
                <div><span>Email</span><b>{p.email}</b></div>
                {p.phone ? <div><span>Phone</span><b>{phoneFmt(p.phone)}</b></div> : null}
                <div><span>Home county</span><b>{p.place || DASH}</b></div>
                <div><span>Plan</span><b><span className="v-pd" style={{ background: PLAN_DOT[p.plan] || '#4a5466' }} />{planLabel(p)}</b></div>
                <div><span>Subscribed</span><b>{p.plan === 'none' ? DASH : since(p.subscribed_days)}</b></div>
                <div><span>Actions / day</span><b>{n0(p.actions_per_day, 1)}</b></div>
                <div><span>Days used (30)</span><b>{n0(p.days_used_30d)}</b></div>
                <div><span>Signed up</span><b>{dayTime(p.signed_up)}</b></div>
                <div><span>Last active</span><b>{lastActive(p.last_active, p.last_active_exact)}</b></div>
                <div><span>Devices lately</span><b>{(p.devices || []).length
                  ? (p.devices as any[]).map(x => `${x.device} (${feedTime(x.last)})`).join(', ')
                  : `${DASH} none recorded yet`}</b></div>
                {p.came_from ? <div><span>Came from</span><b>{p.came_from}</b></div> : null}
              </> : <div><span className="v-mut">{!d && !err ? 'Loading…' : `${DASH} no account for this one`}</span><b /></div>}
            </div>
            {recent.length ? (
              <div className="v-dl">
                <div><b>Their latest</b><span /></div>
                {recent.map((r, i) => {
                  const [t2, c2] = evTag(r)
                  return (
                    <div key={i} className="v-evr" onClick={() => onPick(r)}>
                      <span className={`v-ic ${c2}`}>{t2}</span>
                      <span className="v-m">{r.text}</span>
                      <time>{feedTime(r.t)}</time>
                    </div>
                  )
                })}
              </div>
            ) : null}
          </div>
        </>}
      </aside>
    </>
  )
}

/* ── Feature drawer ───────────────────────────────────────────────── */

function Drawer({ f, fs, onClose }: { f: any; fs: number; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  const days = useMemo(() => {
    const s: any[] = f?.series_14d || []
    return s.map((v, i) => {
      const d = new Date(Date.now() - (s.length - 1 - i) * 86400000)
      return { d: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: TZ }), v: Number(isNum(v?.v) ? v.v : v) || 0 }
    })
  }, [f])
  const open = !!f
  const wrong: any[] = f?.problems || []
  const top: any[] = f?.top_users || []
  return (
    <>
      <div className={`v-scrim ${open ? 'on' : ''}`} onClick={onClose} />
      <aside className={`v-drawer ${open ? 'on' : ''}`} aria-hidden={!open}>
        {f && <>
          <h2><span className={`v-st ${dotClass(f.status)}`} />{f.name}
            <span className="v-hint">click outside to close</span></h2>
          <div className="v-dk">
            <div><span>People today</span><b>{n0(f.people)}</b></div>
            <div><span>Requests</span><b>{n0(f.uses)}</b></div>
            <div><span>Worked</span><b>{isNum(f.worked_pct) ? `${f.worked_pct}%` : DASH}</b></div>
            <div><span>Speed</span><b>{secs(f.speed_ms)}</b></div>
          </div>
          <div className="v-dchart">
            <div className="v-dtitle">Different people using it (up) per day (across) · last {days.length || 14} days</div>
            {days.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={days} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="#1d2532" />
                  <XAxis dataKey="d" tick={{ fill: '#6b7788', fontSize: fs * 0.7 }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                  <YAxis tick={{ fill: '#6b7788', fontSize: fs * 0.7 }} tickLine={false} axisLine={false} width={fs * 2.5} allowDecimals={false} />
                  <Tooltip cursor={{ fill: 'rgba(255,255,255,.04)' }}
                    contentStyle={{ background: '#0b0e13', border: '1px solid #2b3444', fontSize: fs * 0.8 }} />
                  <Bar dataKey="v" name="People" fill={PINK} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            ) : <span className="v-mut">{DASH} no daily history for this feature yet</span>}
          </div>
          {isNum(f.crashes_today) && (
            <div className="v-dl"><div><span>Crashes today</span><b>{n0(f.crashes_today)}</b></div></div>
          )}
          <div className="v-dl">
            <div><b>What went wrong today</b><span /></div>
            {wrong.length
              ? wrong.map((w, i) => <div key={i}><span>{w.label}</span><b>{n0(w.count)}</b></div>)
              : <div><span className="v-mut">{DASH} not reported for this feature yet</span><b /></div>}
          </div>
          <div className="v-dl">
            <div><b>Top users today</b><span /></div>
            {top.length
              ? top.map((u, i) => <div key={i}><span>{u.name}{u.place ? ` · ${u.place}` : ''}</span><b>{n0(u.count)}</b></div>)
              : <div><span className="v-mut">{DASH} not reported for this feature yet</span><b /></div>}
          </div>
        </>}
      </aside>
    </>
  )
}

/* ── The screen ───────────────────────────────────────────────────── */

const EV: Record<string, [string, string]> = {
  report: ['RPT', 'i-rep'], search: ['GS', 'i-gs'], search_empty: ['GS', 'i-gs'],
  tract: ['MAP', 'i-map'], parcel: ['MAP', 'i-map'], subscribe: ['$', 'i-sub'],
  signup: ['NEW', 'i-sign'], save: ['PIN', 'i-map'], crash: ['ERR', 'i-err'],
  checkout_failed: ['ERR', 'i-err'], cancel: ['END', 'i-can'], mailing: ['ML', 'i-sub'],
  // owner 12/4: a plan change (Apple ends the old rows, writes new ones) is not a cancel
  upgrade: ['UP', 'i-sub'], downgrade: ['DN', 'i-can'], change: ['CHG', 'i-sub'],
}
/* Happening-now filters (owner 11/29). Goat Search = rows from the search
   log (gs:); an owner search shares the "search" type but is not one. */
type FeedFilter = 'all' | 'users' | 'subs' | 'gs' | 'reports' | 'land' | 'errors'
const EMAIL_TAG: Record<string, string> = { welcome: 'HI', signup: 'NUD', billing: '$', reports: 'RPT', recap: 'WK', account: 'ACC', other: 'EM' }
const EMAIL_IC: Record<string, string> = { welcome: 'i-sign', signup: 'i-gs', billing: 'i-sub', reports: 'i-rep', recap: 'i-map', account: 'i-map', other: 'i-map' }

const FEED_FILTERS: [FeedFilter, string][] = [
  ['all', 'All'], ['users', 'New users'], ['subs', 'Subscriptions'], ['gs', 'Goat Search'],
  ['reports', 'Reports'], ['land', 'Map & land'], ['errors', 'Errors'],
]
const isGoatSearch = (e: any) => String(e.ref || '').startsWith('gs:')
/* Owner 12/17: "Show Owned Ground" on a parcel is not Goat Search, so it never
   wears the GS tag (it read as Goat Search use the Features card didn't count). */
const evTag = (e: any): [string, string] =>
  e && e.type === 'search' && !isGoatSearch(e) ? ['OWN', 'i-map'] : ((e && EV[e.type]) || ['•', 'i-map'])
const feedMatch = (f: FeedFilter, e: any): boolean => {
  switch (f) {
    case 'users': return e.type === 'signup'
    case 'subs': return ['subscribe', 'cancel', 'checkout_failed', 'upgrade', 'downgrade', 'change'].includes(e.type)
    case 'gs': return isGoatSearch(e)
    case 'reports': return e.type === 'report' || e.type === 'mailing'
    case 'land': return ['tract', 'parcel', 'save'].includes(e.type) || (e.type === 'search' && !isGoatSearch(e))
    case 'errors': return e.type === 'crash' || e.type === 'checkout_failed' || e.level === 'red'
    default: return true
  }
}
const COHORT_RAMP = ['#184f95', '#1c5cab', '#256abf', '#2a78d6', '#3987e5', '#5598e7']

export default function CommandCenterV7({ ov, people, why, clock, connected, railOpen, onToggleRail }: {
  ov: any | null
  /** The People panel (free_accounts / _basic / _premium, owner 12/17). */
  people?: any | null
  /** Why the overview panel has no data, in a few words. */
  why: string
  clock: string
  connected: boolean
  railOpen: boolean
  onToggleRail: () => void
}) {
  const root = useRef<HTMLDivElement | null>(null)
  const fs = useEmPx(root)
  /* Full screen: the whole page, or just the map (owner 11/30). */
  const mapCard = useRef<HTMLDivElement | null>(null)
  const pageFs = useFullscreen(root)
  const mapFs = useFullscreen(mapCard)
  const [infoKey, setInfoKey] = useState<CardInfoKey | null>(null)
  const closeInfo = useCallback(() => setInfoKey(null), [])
  const [mode, setModeRaw] = useState<Mode>('new')
  /* Map / Satellite, remembered on this screen only. */
  const [view, setViewRaw] = useState<'map' | 'sat'>('map')
  useEffect(() => { try { if (localStorage.getItem('cc.mapview') === 'sat') setViewRaw('sat') } catch { /* private window */ } }, [])
  const setView = useCallback((v: 'map' | 'sat') => {
    setViewRaw(v)
    try { localStorage.setItem('cc.mapview', v) } catch { /* private window */ }
  }, [])
  const [plan, setPlan] = useState<Plan>('all')
  const [per, setPer] = useState(30)
  /* All customers opens on "Now" -- the Subscribers card's number -- and
     only it has "Now"; the other views go back to 30 days. */
  const setMode = useCallback((m: Mode) => {
    setModeRaw(m)
    setPer(p => (m === 'all' ? 0 : p === 0 ? 30 : p))
  }, [])
  const [openFeature, setOpenFeature] = useState<any>(null)
  const [openCounty, setOpenCounty] = useState<{ state: string; county: string } | null>(null)
  const [openMailings, setOpenMailings] = useState(false)
  const closeMailings = useCallback(() => setOpenMailings(false), [])
  const [openQuality, setOpenQuality] = useState<QualityPick>(null)
  const closeQuality = useCallback(() => setOpenQuality(null), [])
  // Emails sent (owner 12/2): every automatic email to a user, when and why.
  const [emails, setEmails] = useState<any>(null)
  const [emailFilter, setEmailFilter] = useState('all')
  const [openEmail, setOpenEmail] = useState<EmailRow | null>(null)
  const closeEmail = useCallback(() => setOpenEmail(null), [])
  useEffect(() => {
    let alive = true
    const load = () => fetchWithAuth(`${API_URL}/api/admin/command-center/emails?days=30`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(j => { if (alive) setEmails(j) })
      .catch(e => { if (alive) setEmails((d: any) => d || { available: false, reason: String(e?.message || e) }) })
    load()
    const id = window.setInterval(load, 60_000)
    return () => { alive = false; window.clearInterval(id) }
  }, [])
  // The county panel slides out over the page, so leave map-only full screen to show it.
  const mapFsRef = useRef(mapFs)
  mapFsRef.current = mapFs
  const pickCounty = useCallback((state: string, county: string) => {
    if (mapFsRef.current.on) mapFsRef.current.toggle()
    setOpenCounty({ state, county })
  }, [])
  const closeCounty = useCallback(() => setOpenCounty(null), [])

  const growth = useGrowth(mode === 'all' ? per : (per || 30), mode)
  const live = useLive()

  /* Review 12/27 (sandbox): the last answer stays on screen while the next
     loads. In All customers it is another view's or period's answer, so the
     headline, the top list and the county colours / hover all wait (blank)
     instead of showing its numbers under this one's label. */
  const gd = growth.data
  const allStale = mode === 'all' && !!gd && ((gd.mode && gd.mode !== 'all')
    || (gd.subs_totals && gd.period != null && Number(gd.period) !== per))
  const features: any[] | null = allStale ? [] : (gd?.counties?.features || null)
  const liveD = live.data
  const mx = useMemo(() => scaleFor(features || [], mode, plan), [features, mode, plan])
  const cfg = useMemo<Cfg>(() => ({ mode, plan, per, mx }), [mode, plan, per, mx])

  /* Headline and the top list, all from endpoint B / C. */
  const head = useMemo(() => {
    const planName = PLAN_NAME[plan]
    if (mode === 'now') {
      const o = ov?.ns?.on_now
      return {
        big: isNum(liveD?.on_now) ? n0(liveD.on_now) : DASH,
        label: isNum(liveD?.states) ? `on now · ${n0(liveD.states)} states` : 'on now',
        delta: isNum(o?.vs_same_time_last_week)
          ? { v: Number(o.vs_same_time_last_week), text: `${n0(Math.abs(o.vs_same_time_last_week))} vs this time ${weekdayNow()}` } : null,
        note: !liveD ? (live.error || 'no live reading yet') : offMapNote(liveD.off_map),
      }
    }
    const g = growth.data
    if (!g) return { big: DASH, label: '', delta: null as any, note: growth.error || 'loading the map' }
    /* Review 12/27: the last answer stays on screen while the next loads; in
       All customers it must never show another view's or period's number
       under this one's label (222 after New users, Now's total as "7 d"). */
    if (allStale) {
      return { big: DASH, label: '', delta: null as any, note: growth.error || 'loading the map' }
    }
    if (mode === 'all' && g.subs_totals) {
      const total = pick(g.subs_totals, plan), nowTotal = pick(g.subs_now_totals, plan)
      /* review 12/27: with a plan picked, only that plan's people off the map
         (the plain count is every plan); an older server without the split shows none */
      const offN = plan === 'all' ? g.no_home_county_subs
        : (g.no_home_county_subs_plans ? pick(g.no_home_county_subs_plans, plan) : null)
      const off = isNum(offN) && offN > 0
        ? ` · ${n0(offN)} not on the map (no home county)` : ''
      if (!per) {
        return {
          big: n0(total), label: `subscribers right now · ${planName}`, delta: null as any,
          note: (plan === 'all' ? 'same as the Subscribers card · staff and firm users included'
            /* review 12/27: the card's Basic / Premium / ... rows hold their trials too;
               here a trial is under Free trial, so a plan never claims to match a row */
            : `part of the ${n0(pick(g.subs_now_totals, 'all'))} on the Subscribers card${plan === 'trial' ? '' : ' · free trials are under Free trial'}`) + off,
        }
      }
      return {
        big: n0(total), label: `became subscribers in the last ${per} days · ${planName}`, delta: null as any,
        note: `of ${n0(nowTotal)} subscribers right now${off}`,
      }
    }
    if (mode === 'all') {
      // The API's own total: counting only the drawn counties dropped
      // everyone with no home county or in a county without an outline.
      const total = g.customer_totals ? pick(g.customer_totals, plan)
        : (features || []).reduce((a, f) => a + pick(f.properties?.customers, plan), 0)
      // Customers = paying or on a free trial (11/26). New customers in the
      // period = sign-ups in it who now have a plan, not every sign-up.
      const fresh = plan === 'all' ? pick(g.totals, 'all') - pick(g.totals, 'none' as any) : pick(g.totals, plan)
      const unplaced = g.no_home_county_customers
      return {
        big: n0(total), label: `paying + trial customers · ${planName}`,
        delta: { v: fresh, text: `${n0(fresh)} new customers in the last ${per || 30} days` },
        note: isNum(unplaced) && unplaced > 0 ? `${n0(unplaced)} not on the map (no home county)` : '',
      }
    }
    const cur = pick(g.totals, plan), pri = pick(g.prior_totals, plan)
    return {
      big: n0(cur), label: `new users · last ${per} days · ${planName}`,
      delta: pri > 0
        ? { v: cur - pri, text: `${Math.abs(Math.round((cur - pri) / pri * 100))}% vs prior ${per} days` } // num-ok: user growth percent metric
        : null,
      note: pri > 0 ? '' : `no sign-ups in the prior ${per} days to compare`,
    }
  }, [mode, plan, per, growth.data, growth.error, features, liveD, live.error, ov, allStale])

  const top = useMemo(() => {
    if (mode === 'now') {
      // Customers by home county and signed-out visitors by approximate city, one list.
      const rows = [
        ...(liveD?.now_counties || []).map((c: any) => ({ name: `${c.county}, ${c.state}`, n: Number(c.n) || 0 })),
        ...(liveD?.now_visitors || []).map((v: any) => ({ name: `${visitorPlace(v)} · visitor`, n: Number(v.n) || 0 })),
      ].sort((a, b) => b.n - a.n).slice(0, 7)
      return { title: 'Where people are now', rows: rows.map(c => ({ name: c.name, b: n0(c.n), em: '' })) }
    }
    const rows = (features || []).map(f => {
      const p = f.properties || {}
      return { name: `${p.county}, ${p.state}`, cur: pick(p.new, plan), pri: pick(p.prior, plan), all: pick(subsOf(p), plan) }
    })
    if (mode === 'all') {
      return {
        loading: allStale,
        title: growth.data?.subs_totals ? (per ? `Most new subscribers · ${per} d` : 'Most subscribers') : 'Most customers',
        rows: rows.filter(r => r.all > 0).sort((a, b) => b.all - a.all).slice(0, 7)
          .map(r => ({ name: r.name, b: n0(r.all), em: '' })),
      }
    }
    return {
      title: 'Fastest growing counties',
      rows: rows.filter(r => r.cur - r.pri > 0).sort((a, b) => (b.cur - b.pri) - (a.cur - a.pri) || b.cur - a.cur).slice(0, 7)
        .map(r => ({ name: r.name, b: n0(r.cur), em: `+${n0(r.cur - r.pri)}` })),
    }
  }, [mode, plan, per, features, liveD, growth.data, allStale])

  /* Live feed rows; rows not seen before flash once. The poll brings the newest;
     scrolling to the bottom loads older pages, back three days (owner 11/25). */
  const liveEvents: any[] = liveD?.events || []
  const [older, setOlder] = useState<any[]>([])
  const [olderMore, setOlderMore] = useState(true)
  const [feedFilter, setFeedFilter] = useState<FeedFilter>('all')
  const olderBusy = useRef(false)
  const events: any[] = useMemo(() => {
    const cut = liveEvents.length ? liveEvents[liveEvents.length - 1].t : null
    return cut ? [...liveEvents, ...older.filter(e => e.t < cut)] : liveEvents
  }, [liveEvents, older])
  const loadOlder = useCallback(async () => {
    if (olderBusy.current || !olderMore || !events.length) return
    olderBusy.current = true
    try {
      const before = events[events.length - 1].t
      const r = await fetchWithAuth(`${API_URL}/api/admin/command-center/live/older?before=${encodeURIComponent(before)}&limit=250`)
      const j = r.ok ? await r.json() : null
      if (j?.available) {
        setOlder(o => [...o.filter(e => e.t >= before), ...(j.events || [])])
        setOlderMore(!!j.more)
      }
    } catch { /* try again on the next scroll */ } finally { olderBusy.current = false }
  }, [events, olderMore])
  const onFeedScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 300) loadOlder()
  }, [loadOlder])
  const seen = useRef<Set<string> | null>(null)
  const keyed = useMemo(() => {
    const used = new Map<string, number>()
    return events.map(e => {
      const base = `${e.t}|${e.type}|${e.email || e.name}|${e.text}`
      const k = used.has(base) ? `${base}#${used.get(base)}` : base
      used.set(base, (used.get(base) || 0) + 1)
      return { e, k }
    })
  }, [events])
  const shown = useMemo(() => (feedFilter === 'all' ? keyed : keyed.filter(x => feedMatch(feedFilter, x.e))),
    [keyed, feedFilter])
  /* A filter can leave only a few rows on screen, too few to scroll, so keep
     reading older pages until there is a screenful or the 3 days run out. */
  useEffect(() => {
    if (feedFilter !== 'all' && shown.length < 40 && olderMore) loadOlder()
  }, [feedFilter, shown.length, olderMore, loadOlder])
  const flash = (k: string) => seen.current !== null && !seen.current.has(k)
  useEffect(() => { seen.current = new Set(keyed.map(x => x.k)) }, [keyed])
  /* The feed scrolls (owner 11/25). Someone reading further down must not be
     pushed along by new rows arriving at the top: keep their place. */
  const feedRef = useRef<HTMLDivElement | null>(null)
  const feedH = useRef(0)
  React.useLayoutEffect(() => {
    const el = feedRef.current
    if (!el) return
    if (el.scrollTop > 4 && feedH.current) el.scrollTop += el.scrollHeight - feedH.current
    feedH.current = el.scrollHeight
  }, [keyed])
  const [openEvent, setOpenEvent] = useState<any>(null)
  const closeEvent = useCallback(() => setOpenEvent(null), [])

  const ns = ov?.ns
  const att: any[] = ov?.attention || []
  const feats: any[] = ov?.features || []
  const ads = ov?.ads
  const q = ov?.quality
  const coh: any[] = ov?.cohorts || []
  const sys: any[] = ov?.systems || []
  const growth12 = (ov?.growth_12m || []).map((r: any) => ({ m: monthLabel(r.m), paying: r.paying, trialing: r.trialing }))
  const weekly = (ov?.weekly_new_users_12w || []).map((r: any) => ({ w: weekLabel(r.w), v: Number(r.v) || 0 }))

  const legend = mode === 'growth'
    ? { t: 'Change in new users vs prior period', lo: 'fewer', hi: 'more', bg: `linear-gradient(90deg,${DIV.join(',')})` }
    : mode === 'now'
      ? { t: 'On now', lo: 'signed in, home county', hi: 'visitors, approximate', bg: `linear-gradient(90deg,${PINK} 0 50%,${BLUE} 50% 100%)` }
      : { t: mode === 'all' ? (growth.data?.subs_totals ? 'Subscribers per county' : 'Customers per county') : 'New users per county', lo: '1', hi: `${mx}+`, bg: `linear-gradient(90deg,${SEQ.join(',')})` }

  const trendTick = { fill: '#6b7788', fontSize: fs * 0.7 }

  return (
    <InfoCtx.Provider value={setInfoKey}>
    <div className="v7" ref={root}>
      <style dangerouslySetInnerHTML={{ __html: V7_CSS }} />

      <header className="v-hd">
        <button type="button" className="railbtn" onClick={onToggleRail}
          aria-expanded={railOpen} aria-label={railOpen ? 'Hide the menu' : 'Show the menu'}
          title={railOpen ? 'Hide the menu' : 'Show the menu'}>
          <span /><span /><span />
        </button>
        <div className="v-logo">Ground <span>Goat</span></div>
        {!ov && <span className="v-mut">numbers unavailable: {why}</span>}
        <CcAskPanel />
        <CcNotifications />
        {pageFs.supported && (
          <button type="button" className="v-fsbtn v-fspage" onClick={pageFs.toggle}
            title={pageFs.on ? 'Exit full screen (Esc)' : 'Full screen'} aria-pressed={pageFs.on}>
            <FsIcon on={pageFs.on} /><span>{pageFs.on ? 'Exit full screen' : 'Full screen'}</span>
          </button>
        )}
        <div className="v-clock">
          <b>{clock || DASH}</b>
          <div>
            <span className={`v-livedot ${connected ? '' : 'off'}`} />
            {connected ? 'live' : 'reconnecting'}
          </div>
        </div>
      </header>

      <NorthStar ns={ns} onNow={liveD?.on_now} live={liveD} why={why} free={people}
        mailWhy={ov ? 'not available yet' : why} onMailings={() => setOpenMailings(true)} />

      <section className="v-main">
        <div className="v-card v-mapcard" ref={mapCard}>
          <div className="v-maptools">
            <h3 className="v-maptitle">Where we&apos;re growing</h3>
            <Seg value={mode} on={setMode} items={[['new', 'New users'], ['growth', 'Growth vs last period'], ['now', 'On now'], ['all', 'All customers']]} />
            <div className="v-gap" />
            <Seg value={plan} on={setPlan} items={[['all', 'All plans'], ['basic', 'Basic'], ['premium', 'Premium'], ['county', 'County'], ['firm', 'Firm'], ['trial', 'Free trial']]} />
            <Seg value={per} on={setPer} items={mode === 'all'
              ? [[0, 'Now'], [7, '7 d'], [30, '30 d'], [90, '90 d']]
              : [[7, '7 d'], [30, '30 d'], [90, '90 d']]} />
            <Seg value={view} on={setView} items={[['map', 'Map'], ['sat', 'Satellite']]} />
          </div>
          <div className="v-mapbox">
            <CountyMap features={features} nowCounties={liveD?.now_counties || null} nowVisitors={liveD?.now_visitors || null} cfg={cfg} onPick={pickCounty} sat={view === 'sat'} />
            {view === 'sat' && <div className="v-attr">Imagery © Esri</div>}
            {/* Visitor dots come from the free DB-IP city file; its licence asks for this credit. */}
            {mode === 'now' && <a className={`v-attr v-attr-ip${view === 'sat' ? ' v-attr-up' : ''}`} href="https://db-ip.com" target="_blank" rel="noopener noreferrer">IP Geolocation by DB-IP</a>}
            <div className="v-mapinfo">
              {mapFs.supported && (
                <button type="button" className="v-fsbtn v-fsmap" onClick={mapFs.toggle}
                  title={mapFs.on ? 'Exit full screen (Esc)' : 'Map full screen'} aria-pressed={mapFs.on}
                  aria-label={mapFs.on ? 'Exit full screen' : 'Map full screen'}><FsIcon on={mapFs.on} /></button>
              )}
              <Info k="map" />
            </div>

            <div className="v-ovl v-big">
              <b>{head.big}</b>
              <span>{head.label}</span>
              <em>
                {head.delta && <span className={`v-d ${head.delta.v > 0 ? 'v-up' : head.delta.v < 0 ? 'v-dn' : 'v-fl'}`}>
                  {head.delta.v > 0 ? '▲' : head.delta.v < 0 ? '▼' : '='} {head.delta.text}</span>}
                {head.note && <span className="v-mut">{head.note}</span>}
              </em>
            </div>

            <div className="v-ovl v-topc">
              <h4>{top.title}</h4>
              {top.rows.length ? top.rows.map((r, i) => (
                <div className="v-tr" key={r.name + i}>
                  <i>{i + 1}</i><span>{r.name}</span><b>{r.b}</b><em>{r.em}</em>
                </div>
              )) : <div className="v-mut">{DASH} {growth.error && mode !== 'now' ? growth.error : mode === 'now' ? 'nobody placed on the map yet' : (top as any).loading ? 'loading the map' : 'none in this period'}</div>}
            </div>

            <div className="v-ovl v-wk">
              <h4>New users per week <span className="v-axt">· sign-ups (up) by week starting (across)</span></h4>
              <div className="v-wkc">
                {weekly.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={weekly} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
                      <XAxis dataKey="w" tick={{ fill: '#6b7788', fontSize: fs * 0.6 }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={fs * 2} />
                      <YAxis domain={[0, 'auto']} tick={{ fill: '#6b7788', fontSize: fs * 0.6 }} tickLine={false} axisLine={false} width={fs * 1.8} allowDecimals={false} tickCount={3} />
                      <Tooltip cursor={{ fill: 'rgba(255,255,255,.05)' }}
                        contentStyle={{ background: '#0b0e13', border: '1px solid #2b3444', fontSize: fs * 0.8 }}
                        labelFormatter={(l) => `Week of ${l}`} />
                      <Bar dataKey="v" name="New users" fill={PINK} radius={[2, 2, 0, 0]} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : <span className="v-mut">{DASH} {why}</span>}
              </div>
            </div>

            <div className="v-ovl v-lgd">
              <span>{legend.t}</span>
              <div className="v-ramp" style={{ background: legend.bg }} />
              <div className="v-ends"><span>{legend.lo}</span><span>{legend.hi}</span></div>
            </div>
          </div>
        </div>

        <div className={`v-col ${ns?.trials_ending_hidden ? '' : 'v-col3'}`}
          style={ns?.trials_ending_hidden ? { gridTemplateRows: 'minmax(0,1.45fr) minmax(0,1fr)' } : undefined}>
          <div className="v-card">
            <div className="v-ct"><h3><span className="v-livedot" />Happening now</h3><small>every action, live</small><Info k="happening" /></div>
            <div className="v-ff" role="tablist" aria-label="Show">
              {FEED_FILTERS.map(([v, label]) => (
                <button key={v} type="button" role="tab" aria-selected={feedFilter === v}
                  className={feedFilter === v ? 'on' : ''}
                  onClick={() => { setFeedFilter(v); if (feedRef.current) feedRef.current.scrollTop = 0 }}>{label}</button>
              ))}
            </div>
            <div className="v-feed" ref={feedRef} onScroll={onFeedScroll}>
              {shown.length ? shown.map(({ e, k }) => {
                const [tag, cls] = evTag(e)
                return (
                  <div key={k} className={`v-ev ${flash(k) && (!liveEvents.length || e.t >= liveEvents[liveEvents.length - 1].t) ? 'new' : ''} ${openEvent === e ? 'sel' : ''}`}
                    onClick={() => setOpenEvent(e)} title="Click for details">
                    <span className={`v-ic ${cls}`}>{tag}</span>
                    <span className="v-m"><b>{e.name || e.email || 'Someone'}</b> {e.text}{e.place ? <em> · {e.place}</em> : null}</span>
                    <time>{feedTime(e.t)}</time>
                  </div>
                )
              }) : <span className="v-mut">{DASH} {feedFilter !== 'all' && keyed.length
                ? (olderMore ? 'looking further back…' : 'none of these in the last 3 days')
                : live.error || (liveD ? 'nothing has happened yet today' : 'no live reading yet')}</span>}
              {shown.length ? <div className="v-feedend">{olderMore ? 'scroll for older' : 'that is everything from the last 3 days'}</div> : null}
            </div>
          </div>
          <div className="v-card">
            <div className="v-ct"><h3>Emails sent</h3><small>automatic · to users · 30 days</small><Info k="emails" /></div>
            <div className="v-ff" role="tablist" aria-label="Show emails">
              {[{ key: 'all', label: 'All', sent: emails?.sent, failed: emails?.failed }, ...(emails?.filters || [])]
                .filter((f: any) => f.key === 'all' || (f.sent || 0) + (f.failed || 0) > 0)
                .map((f: any) => (
                  <button key={f.key} type="button" role="tab" aria-selected={emailFilter === f.key}
                    className={emailFilter === f.key ? 'on' : ''} onClick={() => setEmailFilter(f.key)}>
                    {f.label} {isNum(f.sent) ? n0((f.sent || 0) + (f.failed || 0)) : ''}</button>
                ))}
            </div>
            <div className="v-feed">
              {emails?.available === false ? <span className="v-mut">{DASH} {emails.reason || 'not available'}</span>
                : !emails ? <span className="v-mut">Loading…</span>
                : (() => {
                  const rows: EmailRow[] = (emails.rows || []).filter((r: EmailRow) => emailFilter === 'all' || r.key === emailFilter)
                  if (!rows.length) return <span className="v-mut">{DASH} none in the last 30 days</span>
                  return rows.map((r, i) => (
                    <div key={`${r.t}${r.email || ''}${i}`} className={`v-ev ${openEmail === r ? 'sel' : ''}`}
                      onClick={() => setOpenEmail(r)} title="Click for details">
                      <span className={`v-ic ${EMAIL_IC[r.key] || 'i-map'}`}>{EMAIL_TAG[r.key] || 'EM'}</span>
                      {r.batch
                        ? <span className="v-m"><b>{r.purpose}</b> to {n0(r.sent || 0)} people
                            {r.failed ? <em className="e-bad"> · {r.failed} failed</em> : null}</span>
                        : <span className="v-m"><b>{r.name || r.email || 'Someone'}</b> {r.purpose}
                            {r.status === 'failed' ? <em className="e-bad"> · failed</em> : null}</span>}
                      <time>{feedTime(r.t)}</time>
                    </div>
                  ))
                })()}
              {emails?.rows?.length ? <div className="v-feedend">{emails.rows_total > emails.shown
                ? `newest ${emails.shown} of ${emails.rows_total}` : 'that is every automatic email from the last 30 days'}</div> : null}
            </div>
          </div>
          {ns?.trials_ending_hidden ? null : <TrialsEndingCard te={ns?.trials_ending} why={why} />}
        </div>

        <div className="v-col" style={{ gridTemplateRows: 'minmax(4.4em,1fr) auto minmax(8.5em,.55fr)' }}>
          <AttentionCard att={ov ? att : null} why={why} />
          <SubscribersCard sub={ns?.subscribers} why={why} />
          <div className="v-card">
            <div className="v-ct"><h3>Growth</h3><small>people paying / on trial at each month&apos;s end</small><Info k="growth" /></div>
            <div className="v-fill">
              {growth12.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={growth12} margin={{ top: 4, right: 6, left: 0, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke="#1d2532" />
                    <XAxis dataKey="m" tick={trendTick} tickLine={false} axisLine={{ stroke: '#1d2532' }} interval="preserveStartEnd" minTickGap={fs * 2} />
                    <YAxis tick={trendTick} tickLine={false} axisLine={false} width={fs * 3.6} tickCount={4} domain={[0, 'auto']} allowDecimals={false}
                      label={{ value: 'people', angle: -90, position: 'insideLeft', fill: '#6b7788', fontSize: fs * 0.66, dy: fs * 1.2 }} />
                    <Legend verticalAlign="top" align="right" height={fs * 1.3} iconSize={fs * 0.6} wrapperStyle={{ fontSize: fs * 0.66, color: '#a9b3c1' }} />
                    <Tooltip contentStyle={{ background: '#0b0e13', border: '1px solid #2b3444', fontSize: fs * 0.8 }} />
                    <Area type="monotone" dataKey="paying" name="Paying" stroke={PINK} fill={PINK} fillOpacity={0.13} strokeWidth={2} dot={false} isAnimationActive={false} />
                    <Line type="monotone" dataKey="trialing" name="On trial" stroke={BLUE} strokeWidth={2} dot={false} isAnimationActive={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              ) : <span className="v-mut">{DASH} {why}</span>}
            </div>
          </div>
        </div>
      </section>

      <section className="v-bot">
        <div className="v-card">
          <div className="v-ct"><h3>Features</h3><small>today · click a row for detail</small><Info k="features" /></div>
          <div className="v-ft">
            <div className="v-fr v-fh"><span>Feature</span><span>People</span><span>Requests</span><span title="Line: different people using it each day over the last 14 days (left = 14 days ago, right = today)">14 days</span><span>Worked</span><span>Speed</span><span>vs wk</span></div>
            {feats.length ? feats.map(f => {
              const w = f.worked_pct
              const wc = !isNum(w) ? '' : w >= 99 ? '' : w < 95 ? 'bad' : 'warn'   // same cut-offs as the dot
              const col = f.status === 'red' ? BAD : f.status === 'amber' ? WARN : PINK
              const crashes = isNum(f.crashes_today) && f.crashes_today > 0
              return (
                <div key={f.key} className="v-fr v-frow" onClick={() => setOpenFeature(f)} role="button" tabIndex={0}
                  onKeyDown={e => { if (e.key === 'Enter') setOpenFeature(f) }}>
                  <span><i className={`v-st ${dotClass(f.status)}`} />{f.name}</span>
                  <span>{n0(f.people)}</span>
                  <span>{isNum(f.uses) ? n0(f.uses) : <span className="v-dim">—</span>}</span>
                  <span className="v-fsp"><Spark vals={series(f.series_14d?.map?.((v: any) => (v === null ? null : typeof v === 'object' ? v : { v })))} color={col} /></span>
                  <span className={wc}>{isNum(w) ? `${w}%` : DASH}</span>
                  <span>{secs(f.speed_ms)}</span>
                  <span>
                    {crashes ? <span className="bad">{n0(f.crashes_today)} crashes</span>
                      : !isNum(f.vs_week_pct) ? <span className="v-dim">—</span>
                        : f.vs_week_pct === 0 ? <span className="v-dim">=</span>
                          : <span style={{ color: f.vs_week_pct > 0 ? '#80e3ad' : '#ffb0ae' }}>
                            {f.vs_week_pct > 0 ? '▲' : '▼'} {n0(Math.abs(f.vs_week_pct))}%</span>}
                  </span>
                </div>
              )
            }) : <span className="v-mut">{DASH} {why}</span>}
          </div>
        </div>

        <div className="v-card">
          <div className="v-ct"><h3>Where sign-ups come from</h3><small>last 30 days</small><Info k="ads" /></div>
          <div className="v-ads v-src">
            <div className="v-ar v-ach v-fh"><span>Source</span><span>Visitors</span><span>Sign-ups</span><span>On trial</span><span>Paying</span></div>
            {ads?.channels?.length ? ads.channels
              // Facebook ads and posts always show; any other row only when something came from it.
              .filter((c: any) => c.key.startsWith('facebook') || c.signups > 0 || (c.visitors || 0) > 0)
              .map((c: any) => (
                <div key={c.key} className={`v-ar v-ach ${c.key.startsWith('unknown') ? 'v-dim' : ''}`}>
                  <span title={c.name}>{c.name}</span>
                  <span>{c.visitors == null ? DASH : n0(c.visitors)}</span>
                  <span>{n0(c.signups)}</span>
                  <span>{n0(c.trial)}</span>
                  <span>{n0(c.paid)}</span>
                </div>
              )) : <span className="v-mut">{DASH} {why}</span>}
          </div>
          {ads?.channels?.length ? (
            <div className="v-mut v-adnote">{n0(ads.signups_30d)} sign-ups in all · ad spend not connected</div>
          ) : null}
          {ads?.funnel_week && (
            <div className="v-adfoot">
              <span>This week</span>
              <span>Visitors <b>{n0(ads.funnel_week.visitors)}</b></span>
              <span>→ Sign-ups <b>{n0(ads.funnel_week.signups)}</b></span>
              <span>→ Trials <b>{n0(ads.funnel_week.trials)}</b></span>
              <span>→ Paid <b>{n0(ads.funnel_week.paid)}</b></span>
            </div>
          )}
        </div>

        <div className="v-col v-campcol">
          <CampaignsCard />
        </div>

        <div className="v-card">
          <div className="v-ct"><h3>Quality</h3><small>today</small><Info k="quality" /></div>
          <div className="v-ql">
            {!q ? <span className="v-mut">{DASH} {why}</span> : <>
              <div className="v-qh">Goat Search</div>
              <div className="v-qr"><span>Searches · answered</span>
                <b className={!isNum(q.goat?.answered_pct) ? '' : q.goat.answered_pct >= 95 ? 'g' : 'w'}>
                  {n0(q.goat?.searches)} · {isNum(q.goat?.answered_pct) ? `${n0(q.goat.answered_pct)}%` : DASH}</b></div>
              <div className="v-qr"><span>Typical results · avg / slowest</span>
                <b>{n0(q.goat?.median_results)} · {secsFromS(q.goat?.avg_s)} / {secsFromS(q.goat?.slowest_s)}</b></div>
              <div className="v-qh">Reports</div>
              <div className="v-qr"><span>Comp · tract · parcel</span>
                <b>{n0(q.reports?.comp)} · {n0(q.reports?.tract)} · {n0(q.reports?.parcel)}</b></div>
              <div className="v-qr"><span>Build avg · 95% · longest</span>
                <b>{secsFromS(q.reports?.avg_s)} · {secsFromS(q.reports?.p95_s)} · {secsFromS(q.reports?.max_s)}</b></div>
              <div className="v-qr"><span>Failed</span>
                <b className={!isNum(q.reports?.failed) ? '' : q.reports.failed === 0 ? 'g' : 'w'}>{n0(q.reports?.failed)}</b></div>
              {(q.data || []).length > 0 && <div className="v-qh">Data accuracy</div>}
              {(q.data || []).map((d: any, i: number) => (
                // Click for every listing / tract behind the number (owner 11/30).
                <div className={`v-qr ${d.key ? 'q-click' : ''}`} key={i} role={d.key ? 'button' : undefined} tabIndex={d.key ? 0 : undefined}
                  title={d.key ? 'Click to see them all' : undefined}
                  onClick={d.key ? () => setOpenQuality({ key: d.key, label: d.label, value: d.value }) : undefined}
                  onKeyDown={d.key ? (e) => { if (e.key === 'Enter' || e.key === ' ') setOpenQuality({ key: d.key, label: d.label, value: d.value }) } : undefined}>
                  <span>{d.label}</span>
                  <b className={d.status === 'green' ? 'g' : d.status === 'amber' || d.status === 'red' ? 'w' : ''}>{isNum(d.value) ? n0(d.value) : (d.value ?? DASH)}</b></div>
              ))}
            </>}
          </div>
        </div>

        <div className="v-card">
          <div className="v-ct"><h3>Do they come back?</h3><small>% · people active, by week after sign-up</small><Info k="cohorts" /></div>
          <div className="v-coh">
            {coh.length ? <>
              <div className="v-cr"><span /><span>0</span><span>1</span><span>2</span><span>3</span><span>4</span></div>
              {coh.map((c, i) => (
                <div className="v-cr" key={i}>
                  <span className="l" title={isNum(c.size) ? `${n0(c.size)} signed up the week of ${weekLabel(c.week)}` : undefined}>
                    {weekLabel(c.week)}{isNum(c.size) ? <small>{n0(c.size)}</small> : null}</span>
                  {[0, 1, 2, 3, 4].map(j => {
                    const v = c.pct?.[j], a = c.active?.[j]
                    return isNum(v)
                      ? <span key={j} title={isNum(a) ? `${n0(a)} of ${n0(c.size)} used it that week` : undefined}
                          style={{ background: COHORT_RAMP[Math.min(5, Math.max(0, Math.round((Number(v) - 50) / 10)))] }}>
                          {n0(v)}%{isNum(a) ? <small>{n0(a)}</small> : null}</span>
                      : <span key={j} style={{ background: '#151b24' }} />
                  })}
                </div>
              ))}
            </> : <span className="v-mut">{DASH} {ov ? 'no sign-ups in these weeks yet' : why}</span>}
          </div>
        </div>

        <div className="v-card">
          <div className="v-ct"><h3>Systems</h3><small>right now</small><Info k="systems" /></div>
          <div className="v-sys">
            {sys.length ? sys.map((s, i) => (
              <div className="v-su" key={i}>
                <span><i className={`v-st ${dotClass(s.status)}`} />{s.label}</span>
                <b className={s.status === 'amber' ? 'w' : s.status === 'red' ? 'r' : ''}>{s.value ?? DASH}</b>
              </div>
            )) : <span className="v-mut">{DASH} {why}</span>}
          </div>
        </div>
      </section>

      <Drawer f={openFeature} fs={fs} onClose={() => setOpenFeature(null)} />
      <CountyDrawer pick={openCounty} onClose={closeCounty} mode={mode} per={per} />
      <CcQualityDrawer pick={openQuality} onClose={closeQuality} />
      <CcMailingsDrawer data={ns?.mailings || null} open={openMailings} onClose={closeMailings} />
      <CcEmailDrawer row={openEmail} onClose={closeEmail} />
      <EventDrawer ev={openEvent} onPick={setOpenEvent} onClose={closeEvent} />
      <InfoPanel k={infoKey} onClose={closeInfo} />
    </div>
    </InfoCtx.Provider>
  )
}

/* ── Styles: the mockup's, scoped under .v7 and prefixed v- ───────── */
/* ── Campaigns (owner 12/18): each marketing campaign on its own row,
   sent → clicked → signed up → subscribed. Only the owner types in the
   Sent number (for a campaign the server cannot count, like a mailer). */
// Same owner login as the dashboard's Financial Command Center tile; the
// backend accepts the Sent change from the owner only.
const CAMPAIGN_OWNER_ID = '3b645a44-e61e-4249-aebe-85dda1bb2507'
const pct = (a: any, b: any) => (isNum(a) && isNum(b) && Number(b) > 0 ? `${Math.round((Number(a) / Number(b)) * 100)}%` : DASH) // num-ok: conversion percent metric

function SentCell({ c, owner, onSaved }: { c: any; owner: boolean; onSaved: (sent: number | null) => void }) {
  const [val, setVal] = useState(isNum(c.sent) ? String(c.sent) : '')
  const [err, setErr] = useState(false)
  useEffect(() => { setVal(isNum(c.sent) ? String(c.sent) : '') }, [c.sent])
  if (!owner) return <>{n0(c.sent)}</>
  const save = async () => {
    const t = val.trim().replace(/,/g, '')
    const sent = t === '' ? null : Math.round(Number(t))
    if (sent !== null && (!Number.isFinite(sent) || sent < 0)) { setErr(true); return }
    if (sent === (isNum(c.sent) ? Number(c.sent) : null)) { setErr(false); return }
    try {
      const r = await fetchWithAuth(`${API_URL}/api/admin/command-center/campaigns/${encodeURIComponent(c.code)}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sent }),
      })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      setErr(false)
      onSaved(sent)
    } catch {
      setErr(true)
    }
  }
  return (
    <input className={`v-cpin ${err ? 'bad' : ''}`} type="number" min={0} inputMode="numeric" value={val}
      placeholder={DASH} aria-label={`Sent for ${c.name}`} title={err ? 'Not saved. Try again.' : 'Type the number sent, then press Enter'}
      onChange={e => setVal(e.target.value)} onBlur={save}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
  )
}

/* Needs attention: only whole items show, never one cut through the middle.
   What does not fit is counted in the title; click it to scroll them all. */
function AttentionCard({ att, why }: { att: any[] | null; why: string }) {
  const box = useRef<HTMLDivElement | null>(null)
  const [fit, setFit] = useState(99)
  const [open, setOpen] = useState(false)
  const items = att || []
  React.useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const read = () => {
      const room = el.getBoundingClientRect().height + 1
      const kids = Array.from(el.children) as HTMLElement[]
      const n = kids.filter(c => c.offsetTop + c.offsetHeight <= room).length
      setFit(Math.max(1, n))
    }
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [att])
  // Closing keeps the browser's scroll position; go back to the first item.
  React.useLayoutEffect(() => { if (!open && box.current) box.current.scrollTop = 0 }, [open])
  const hidden = Math.max(0, items.length - fit)
  return (
    <div className="v-card">
      <div className="v-ct"><h3>Needs attention</h3><small>what went wrong · who it hit</small>
        {hidden > 0 && <button type="button" className="v-attmore" aria-expanded={open} onClick={() => setOpen(o => !o)}>{open ? 'show less' : `+${n0(hidden)} more`}</button>}
        <Info k="attention" /></div>
      <div className={`v-incs ${open ? 'open' : ''}`} ref={box}>
        {!att ? <span className="v-mut">{DASH} {why}</span>
          : items.length ? items.map((a, i) => {
            const cust = Number(a.customers) || 0
            const names: string[] = a.names || []
            return (
              <div key={i} className={`v-inc ${a.level === 'amber' ? 'w' : ''}`} style={!open && i >= fit ? { visibility: 'hidden' } : undefined}>
                <div className="v-t"><i>{String(a.kind || '').toUpperCase()}</i>{a.title}</div>
                <div className="v-s">
                  {cust > 1 ? <b>{n0(cust)} customers</b>
                    : cust === 1 && names[0] ? <b>{names[0]}</b>
                      : <span>No customer impact</span>}
                  {a.detail ? ` · ${a.detail}` : ''}
                  {a.since ? ` · since ${timeShort(a.since)}` : ''}
                  {cust > 1 && names.length ? ` · ${names.join(', ')}${a.more ? `, +${a.more}` : ''}` : ''}
                </div>
              </div>
            )
          }) : <span className="v-mut">Nothing went wrong in the last 24 hours</span>}
      </div>
    </div>
  )
}

/* Mailings (owner 12/28): lists customers created and the average size.
   Click for who made them. In the top row since 12/30: as a strip under
   Campaigns the owner never saw it. */
function MailingsCard({ m, why, onOpen }: { m: any; why: string; onOpen: () => void }) {
  const top: any[] = (m?.users || []).filter((u: any) => u.lists > 0).slice(0, 3)
  return (
    <div className={`v-card v-k ${m ? 'm-card' : ''}`} data-testid="v7-mailings" role={m ? 'button' : undefined} tabIndex={m ? 0 : undefined}
      title={m ? 'Click to see who made them' : undefined} onClick={m ? onOpen : undefined}
      onKeyDown={m ? (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen() } } : undefined}>
      <div className="v-lab"><span>Mailings</span><span>all time</span><Info k="mailings" /></div>
      <div className="v-num">{n0(m?.lists)}{m ? <small>{m.lists === 1 ? 'list' : 'lists'}</small> : null}</div>
      <div className="v-cmp">
        {m ? <span className="v-d v-fl">{n0(m.avg_addresses)} addresses avg</span> : <span className="v-mut">{why}</span>}
      </div>
      <div className="m-top">
        {top.map((u, i) => (
          <div key={i}><span>{u.name || u.email || 'Someone'}</span><b>{n0(u.lists)}</b></div>
        ))}
      </div>
    </div>
  )
}

function CampaignsCard() {
  const [rows, setRows] = useState<any[] | null>(null)
  const [owner, setOwner] = useState(false)
  const load = useCallback(() => fetchWithAuth(`${API_URL}/api/admin/command-center/campaigns`)
    // Not there yet (backend not deployed) or any error: the card says so, the page carries on.
    .then(r => (r.ok ? r.json() : { campaigns: [] }))
    .then(j => setRows(Array.isArray(j?.campaigns) ? j.campaigns : []))
    .catch(() => setRows(r => r || [])), [])
  useEffect(() => {
    load()
    const id = window.setInterval(load, 60_000)
    return () => window.clearInterval(id)
  }, [load])
  useEffect(() => {
    fetchWithAuth(`${API_URL}/api/auth/me`)
      .then(r => (r.ok ? r.json() : null))
      .then(u => setOwner(u?.id === CAMPAIGN_OWNER_ID))
      .catch(() => {})
  }, [])
  const saved = (code: string, sent: number | null) => {
    setRows(rs => (rs || []).map(r => (r.code === code ? { ...r, sent, sent_source: sent === null ? null : 'manual' } : r)))
    load()
  }
  return (
    <div className="v-card">
      <div className="v-ct"><h3>Campaigns</h3><small>since each started</small><Info k="campaigns" /></div>
      <div className="v-ads">
        <div className="v-ar v-cph v-fh"><span>Campaign</span><span>Sent</span><span>Clicked</span><span>Signed up</span><span>Subscribed</span></div>
        {rows === null ? <span className="v-mut">{DASH} loading</span>
          : rows.length ? rows.map((c: any) => (
            <div key={c.code} className="v-ar v-cph">
              <span title={c.short_link || c.landing_path || c.name}>{c.name}</span>
              <span><SentCell c={c} owner={owner} onSaved={sent => saved(c.code, sent)} />
                <small>{c.sent_source === 'manual' ? 'typed in' : c.sent_source === 'logged' ? 'counted' : ' '}</small></span>
              <span>{n0(c.clicks)}<small>{pct(c.clicks, c.sent)}</small></span>
              <span>{n0(c.signups)}<small>{pct(c.signups, c.clicks)}</small></span>
              <span>{n0(c.subscribers)}<small>{pct(c.subscribers, c.clicks)}</small></span>
            </div>
          )) : <span className="v-mut">No campaigns yet</span>}
      </div>
    </div>
  )
}

const V7_CSS = `
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
.v7{
  --bg:#0b0e13;--card:#131922;--card2:#1a2130;--line:#222b39;--grid:#1d2532;
  --ink:#eef1f5;--ink2:#a9b3c1;--ink3:#6b7788;
  --pink:#F58CDE;--blue:#3987e5;--aqua:#199e70;--orange:#d95926;
  --good:#2fbf71;--goodbg:#0f2c1e;--warn:#f2b233;--warnbg:#30250b;--bad:#ef5350;--badbg:#38151a;
  --f:clamp(11px, calc(0.5vw + 0.3vh), 28px);
  height:100%;min-height:0;display:grid;/* A short window scrolls; it never cuts a card (12/30). */
  grid-template-rows:max-content max-content minmax(39em,1.9fr) minmax(max-content,1fr);
  gap:.6em;padding:.75em .95em;background:var(--bg);color:var(--ink);
  font-family:Inter,system-ui,sans-serif;font-size:var(--f);line-height:1.3;overflow:hidden auto;scrollbar-width:thin;scrollbar-color:#2b3444 transparent;
}
.v7 *{box-sizing:border-box}
.v7 .v-mut{color:var(--ink3);font-size:.78em;font-weight:400}
.v7 .v-card{background:var(--card);border:1px solid var(--line);border-radius:.75em;padding:.65em .8em;min-width:0;min-height:0;display:flex;flex-direction:column;overflow:hidden}
.v7 .v-ct{position:relative;padding-right:1.6em;display:flex;flex-wrap:wrap;align-items:baseline;gap:0 .6em;margin-bottom:.35em;flex:none}
.v7 .v-ct h3{margin:0;font-size:.9em;font-weight:600;color:var(--ink2);white-space:nowrap}
.v7 .v-ct small{font-size:.72em;color:var(--ink3)}
.v7 .v-ct .v-info{position:absolute;right:0;top:0;margin:0}
.v7 .v-livedot{display:inline-block;width:.6em;height:.6em;border-radius:50%;background:var(--good);margin-right:.35em;animation:v7pulse 1s infinite}
.v7 .v-livedot.off{background:var(--ink3);animation:none}
@keyframes v7pulse{50%{opacity:.35}}
.v7 .v-seg{display:inline-flex;background:var(--card2);border:1px solid var(--line);border-radius:.5em;padding:.15em}
.v7 .v-seg span{font-size:.76em;color:var(--ink2);padding:.28em .6em;border-radius:.38em;cursor:pointer;white-space:nowrap;user-select:none}
.v7 .v-seg span.on{background:#2a3446;color:var(--ink);font-weight:600}
.v7 .v-seg span:focus-visible{outline:2px solid var(--pink);outline-offset:1px}

.v7 .v-hd{display:flex;align-items:center;gap:1em;min-height:0;position:relative}
.v7 .v-logo{font-weight:700;font-size:1.3em}.v7 .v-logo span{color:var(--pink)}
.v7 .v-clock{margin-left:auto;text-align:right}
.v7 .v-fsbtn{display:inline-flex;align-items:center;gap:.4em;border:0;border-radius:.45em;cursor:pointer;background:#E4E4E7;color:#111;font:inherit;font-weight:600}
.v7 .v-fsbtn:hover{background:#fff}.v7 .v-fsbtn:focus-visible{outline:2px solid var(--pink);outline-offset:2px}
.v7 .v-fspage{margin-left:auto;font-size:.78em;padding:.42em .75em}
.v7 .v-fspage+.v-clock{margin-left:1em}
.v7 .v-fsmap{font-size:.95em;padding:.3em;line-height:0}
.v7:fullscreen{width:100vw;height:100vh}
.v7:-webkit-full-screen{width:100vw;height:100vh}
.v7 .v-mapcard:fullscreen{border-radius:0;border:0;padding:.7em .9em}
.v7 .v-mapcard:-webkit-full-screen{border-radius:0;border:0;padding:.7em .9em}
.v7 .v-clock b{font-size:1.25em;font-weight:600;font-variant-numeric:tabular-nums}
.v7 .v-clock div{font-size:.74em;color:var(--ink3)}

.v7 .v-ns{display:grid;grid-template-columns:1.1fr repeat(6,minmax(0,1fr)) minmax(0,1.9fr) minmax(0,1fr);gap:.6em}
.v7 .v-cr6c.none{background:rgba(255,255,255,.05)}.v7 .v-cr6c.none b{color:var(--ink3)}
.v7 .v-cr6{display:flex;flex-direction:column}
.v7 .v-cr6g{flex:1;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));grid-template-rows:1fr 1fr;gap:.25em;margin-top:.3em}
.v7 .v-cr6p{display:flex;gap:.25em;margin-top:.25em}
.v7 .v-cr6p button{font:inherit;font-size:.68em;line-height:1;padding:.3em .6em;border-radius:999px;border:0;cursor:pointer;background:#E4E4E7;color:#111}
.v7 .v-cr6p button:focus-visible{outline:2px solid #fff;outline-offset:1px}
.v7 .v-cr6p button.on{background:var(--pink);color:#111;font-weight:600}
.v7 .v-cr6c{display:flex;flex-wrap:wrap;align-items:baseline;align-content:center;column-gap:.3em;padding:.2em .45em;border-radius:.4em;font-size:.74em;line-height:1.15}
.v7 .v-cr6c .l{flex:0 0 100%;color:var(--ink2)}
.v7 .v-cr6c b{order:2;margin-left:auto;font-size:1.35em;font-variant-numeric:tabular-nums}
.v7 .v-cr6c .f{order:1;flex:0 0 100%;color:var(--ink3);font-variant-numeric:tabular-nums;white-space:nowrap}
.v7 .v-cr6c.ok{background:rgba(47,191,113,.12)}.v7 .v-cr6c.ok b{color:#80e3ad}
.v7 .v-cr6c.bad{background:rgba(239,83,80,.15)}.v7 .v-cr6c.bad b{color:#ffb0ae}
.v7 .v-k .v-lab{font-size:.8em;color:var(--ink2);display:flex;justify-content:space-between;white-space:nowrap;gap:.5em}
.v7 .v-k .v-num{font-size:2em;font-weight:700;letter-spacing:-.02em;line-height:1.05;font-variant-numeric:tabular-nums;margin-top:.12em}
.v7 .v-k .v-cmp{display:flex;flex-wrap:wrap;gap:.1em .5em;font-size:.74em;margin-top:.22em;white-space:nowrap;min-height:1.5em;align-items:center;overflow:hidden}
.v7 .v-sub{color:var(--ink2);overflow:hidden;text-overflow:ellipsis}
.v7 .v-k .v-free{font-size:.74em;color:var(--ink2);margin-top:.15em;white-space:normal;overflow-wrap:anywhere;line-height:1.25}
.v7 .v-d{font-weight:600;padding:.05em .4em;border-radius:.35em;white-space:nowrap}
.v7 .v-up{color:#80e3ad;background:rgba(47,191,113,.12)}.v7 .v-dn{color:#ffb0ae;background:rgba(239,83,80,.13)}.v7 .v-fl{color:var(--ink2);background:rgba(255,255,255,.06)}
.v7 .v-k .v-sp{height:3.3em;margin-top:.3em;position:relative}
.v7 .v-ax{display:grid;grid-template-columns:auto minmax(0,1fr);grid-template-rows:minmax(0,1fr) auto;height:100%;column-gap:.25em}
.v7 .v-axy{display:flex;flex-direction:column;justify-content:space-between;align-items:flex-end;font-size:.56em;color:var(--ink3);font-variant-numeric:tabular-nums;line-height:1;min-width:1.2em}
.v7 .v-axp{position:relative;min-height:0;border-left:1px solid #2a3343;border-bottom:1px solid #2a3343}
.v7 .v-axx{grid-column:2;display:flex;justify-content:space-between;gap:.4em;font-size:.56em;color:var(--ink3);line-height:1.5;white-space:nowrap;overflow:hidden}
.v7 .v-axx .c{overflow:hidden;text-overflow:ellipsis;color:var(--ink2)}
.v7 .v-axt{text-transform:none;letter-spacing:0;font-weight:400}
.v7 .v-k.v-hero .v-num{font-size:2.5em;color:var(--pink)}

.v7 .v-main{display:grid;grid-template-columns:minmax(0,7.2fr) minmax(0,2.9fr) minmax(0,2.9fr);gap:.6em;min-height:0}
.v7 .v-mapcard{padding:.65em .8em .6em}
.v7 .v-maptools{display:flex;gap:.6em;align-items:center;flex-wrap:wrap;margin-bottom:.45em;flex:none}
.v7 .v-maptools .v-gap{flex:1}
.v7 .v-maptitle{margin:0;font-size:1em;font-weight:600}
.v7 .v-mapbox{position:relative;flex:1;min-height:0;border-radius:.55em;overflow:hidden;background:#0e131b}
.v7 .v-mapwrap{position:absolute;inset:0}
.v7 .v-mapgl{position:absolute;inset:0}
.v7 .v-mapgl .maplibregl-canvas{outline:none}
.v7 .v-ovl{position:absolute;background:rgba(14,19,27,.88);border:1px solid var(--line);border-radius:.6em;padding:.55em .7em;backdrop-filter:blur(6px);z-index:2}
.v7 .v-big{left:.7em;top:.7em}
.v7 .v-big b{display:block;font-size:2.4em;font-weight:700;color:var(--pink);line-height:1;font-variant-numeric:tabular-nums}
.v7 .v-big span{font-size:.78em;color:var(--ink2)}
.v7 .v-big em{display:flex;flex-direction:column;align-items:flex-start;gap:.2em;font-style:normal;font-size:.76em;margin-top:.3em}
.v7 .v-topc{right:.7em;top:2.6em;width:15.5em}
.v7 .v-topc h4,.v7 .v-wk h4{margin:0 0 .35em;font-size:.74em;font-weight:600;color:var(--ink3);text-transform:uppercase;letter-spacing:.06em}
.v7 .v-tr{display:grid;grid-template-columns:1.1em minmax(0,1fr) auto auto;gap:.45em;align-items:center;font-size:.8em;padding:.2em 0}
.v7 .v-tr i{font-style:normal;color:var(--ink3);font-size:.9em}
.v7 .v-tr span{overflow-wrap:anywhere}
.v7 .v-tr b{font-variant-numeric:tabular-nums}
.v7 .v-tr em{font-style:normal;font-size:.85em;color:#80e3ad;font-variant-numeric:tabular-nums;min-width:1.6em;text-align:right}
.v7 .v-wk{right:.7em;bottom:.7em;width:15.5em;height:8.5em;display:flex;flex-direction:column}
.v7 .v-wkc{flex:1;position:relative;min-height:0}
.v7 .v-lgd{left:.7em;bottom:.7em;font-size:.74em;color:var(--ink2)}
.v7 .v-ramp{width:14em;height:.6em;border-radius:.3em;margin:.35em 0 .2em}
.v7 .v-ends{display:flex;justify-content:space-between;color:var(--ink3);font-size:.9em;min-height:1em}
.v7 .v-tip{position:absolute;pointer-events:none;background:#0b0e13;border:1px solid #2f3a4c;border-radius:.5em;padding:.45em .6em;font-size:.78em;display:none;white-space:nowrap;z-index:5}
.v7 .v-tip b{display:block;font-size:1.05em;margin-bottom:.15em}
.v7 .v-tip span{color:var(--ink2)}
.v7 .maplibregl-canvas-container.maplibregl-interactive{cursor:grab}

.v7 .v-col{display:grid;gap:.6em;min-height:0}
.v7 .v-incs{position:relative;flex:1;display:flex;flex-direction:column;min-height:0;overflow:hidden;scrollbar-width:thin;scrollbar-color:#2b3444 transparent}
.v7 .v-incs.open{overflow-y:auto}.v7 .v-incs>*{flex:none}
.v7 .v-attmore{font:inherit;font-size:.7em;line-height:1;padding:.35em .65em;border-radius:999px;border:0;cursor:pointer;background:#E4E4E7;color:#111}
.v7 .v-attmore:focus-visible{outline:2px solid #fff;outline-offset:1px}
.v7 .v-inc{display:flex;flex-direction:column;gap:.15em;padding:.45em 0 .45em .65em;margin-bottom:.35em;border-left:.25em solid var(--bad);background:rgba(239,83,80,.06)}
.v7 .v-inc.w{border-left-color:var(--warn);background:rgba(242,178,51,.06)}
.v7 .v-inc .v-t{font-weight:600;font-size:.88em;overflow-wrap:anywhere}
.v7 .v-inc .v-t i{font-style:normal;font-size:.72em;font-weight:700;letter-spacing:.05em;margin-right:.45em;color:#ff8f8c}
.v7 .v-inc.w .v-t i{color:var(--warn)}
.v7 .v-inc .v-s{font-size:.76em;color:var(--ink2);overflow-wrap:anywhere}
.v7 .v-inc .v-s b{color:var(--ink)}
.v7 .v-feed{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;scrollbar-width:thin;scrollbar-color:#2b3444 transparent}
.v7 .v-feedend{flex:none;text-align:center;font-size:.72em;color:var(--ink3);padding:.6em 0}
.v7 .v-ff{display:flex;flex-wrap:wrap;gap:.3em;flex:none;white-space:nowrap;margin:0 0 .45em}
.v7 .v-ff button{flex:none;font:inherit;font-size:.7em;line-height:1;padding:.42em .7em;border-radius:999px;border:0;cursor:pointer;background:#E4E4E7;color:#111}
.v7 .v-ff button.on{background:var(--pink);color:#111;font-weight:600}
.v7 .v-ff button:focus-visible{outline:2px solid #fff;outline-offset:1px}
.v7 .v-attr{position:absolute;right:.5em;bottom:.3em;font-size:.6em;color:rgba(255,255,255,.7);text-shadow:0 0 3px #000;pointer-events:none;z-index:2}
.v7 .v-attr-ip{pointer-events:auto;text-decoration:none}
.v7 .v-attr-ip:hover{text-decoration:underline}
.v7 .v-attr-up{bottom:1.6em}
.v7 .v-ev{cursor:pointer;border-radius:.35em}.v7 .v-ev:hover{background:rgba(255,255,255,.04)}.v7 .v-ev.sel{background:rgba(245,140,222,.10)}
.v7 .v-evd h2 .v-ic{font-size:.5em;margin-right:.3em}
.v7 .v-evsum{font-size:.95em;color:var(--ink2);line-height:1.35}.v7 .v-evsum b{color:var(--ink)}
.v7 .v-evsum small{display:block;color:var(--ink3);font-size:.8em;margin-top:.2em}
.v7 .v-evscroll{flex:1;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:.8em;scrollbar-width:thin;scrollbar-color:#2b3444 transparent}
.v7 .v-evscroll .v-dl{flex:none}
.v7 .v-dl div.v-long{flex-direction:column;gap:.3em}
.v7 .v-dl pre{margin:0;white-space:pre-wrap;word-break:break-word;font-size:.88em;color:var(--ink);background:#0b0e13;border:1px solid var(--line);border-radius:.4em;padding:.5em .6em;max-height:16em;overflow:auto}
.v7 .v-dl b{text-align:right;max-width:65%;overflow-wrap:anywhere}
.v7 .v-dl div.v-evr{display:grid;grid-template-columns:2.3em minmax(0,1fr) auto;gap:.45em;align-items:center;cursor:pointer}
.v7 .v-dl div.v-evr:hover{background:rgba(255,255,255,.04)}
.v7 .v-evr time{font-size:.85em;color:var(--ink3);white-space:nowrap}
.v7 .v-ev{display:grid;grid-template-columns:2.3em minmax(0,1fr) auto;gap:.45em;align-items:center;padding:.3em .1em;border-bottom:1px solid var(--grid);font-size:.8em;flex:none}
.v7 .v-ev.new{animation:v7slide .6s ease}
@keyframes v7slide{from{background:rgba(245,140,222,.14)}to{background:transparent}}
.v7 .v-ic{width:2.85em;height:2em;border-radius:.45em;display:grid;place-items:center;font-size:.8em;font-weight:700}
.v7 .v-m{color:var(--ink2);overflow-wrap:anywhere}.v7 .v-m b{color:var(--ink);font-weight:600}.v7 .v-m em{font-style:normal;color:var(--ink3)}
.v7 .v-tes{font-size:.76em;color:var(--ink2);margin:.15em 0 .3em}
.v7 .v-tes b{color:var(--ink);font-size:1.25em}
.v7 .v-tes .g{color:var(--good)}.v7 .v-tes .b{color:var(--bad)}.v7 .v-tes .w{color:var(--warn)}
.v7 .v-ter{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:.1em .5em;align-items:start;padding:.28em .1em;border-bottom:1px solid var(--grid);font-size:.78em;flex:none}
.v7 .v-ter>b{overflow-wrap:anywhere}
/* Rows wrap; nothing in them is ever cut with "...". */
.v7 .v-tl{grid-column:1/-1;color:var(--ink3);font-size:.92em;overflow-wrap:anywhere}
.v7 .v-tl time{color:var(--ink2);font-variant-numeric:tabular-nums}
.v7 .v-tp{border-radius:.35em;padding:.08em .45em;font-size:.88em;font-weight:600;white-space:nowrap;justify-self:end}
/* Three cards share the middle column. On a short screen each keeps a
   readable height and the column scrolls. */
.v7 .v-col3{grid-template-rows:minmax(12.5em,1.1fr) minmax(11.5em,.8fr) minmax(13.5em,1.2fr);overflow-y:auto;scrollbar-width:thin;scrollbar-color:#2b3444 transparent}
.v7 .v-tp.g{background:var(--goodbg);color:var(--good)}
.v7 .v-tp.b{background:var(--badbg);color:var(--bad)}
.v7 .v-tp.w{background:var(--warnbg);color:var(--warn)}
.v7 .v-tp.n{background:var(--card2);color:var(--ink2)}
.v7 .v-ev time{font-size:.85em;color:var(--ink3);font-variant-numeric:tabular-nums;white-space:nowrap}
.v7 .i-sub{background:rgba(47,191,113,.16);color:#80e3ad}.v7 .i-rep{background:rgba(57,135,229,.18);color:#8dbbf2}
.v7 .i-gs{background:rgba(245,140,222,.15);color:var(--pink)}.v7 .i-can{background:var(--warnbg);color:#ffd88a}.v7 .i-err{background:var(--badbg);color:#ffb0ae}
.v7 .i-sign{background:rgba(25,158,112,.16);color:#6fd3ac}.v7 .i-map{background:rgba(255,255,255,.07);color:var(--ink2)}
.v7 .v-fill{position:relative;flex:1;min-height:0}
.v7 .recharts-wrapper{font-family:Inter,system-ui,sans-serif}

.v7 .v-bot{display:grid;grid-template-columns:minmax(0,3.75fr) minmax(0,3.05fr) minmax(0,2.45fr) minmax(0,2fr) minmax(0,2fr) minmax(0,1.75fr);gap:.6em;min-height:0}
/* The bottom row is never shorter than what is in it. Six cards side by side
   need about 1500px; on anything narrower they sit in two rows of three. */
@media (max-width:1499px){.v7 .v-bot{grid-template-columns:minmax(0,1.1fr) minmax(0,1fr) minmax(0,1fr);grid-auto-rows:minmax(max-content,1fr)}}
.v7 .v-ft,.v7 .v-ads{flex:1;min-height:0;display:flex;flex-direction:column;font-size:.78em}
.v7 .v-ads{font-size:.8em}
.v7 .v-fr,.v7 .v-ar{display:grid;align-items:center;font-variant-numeric:tabular-nums;white-space:nowrap}
.v7 .v-ft,.v7 .v-ads.v-src{display:grid;grid-auto-rows:minmax(min-content,1fr)}
.v7 .v-ft{grid-template-columns:minmax(min-content,1.9fr) minmax(min-content,.7fr) minmax(min-content,.8fr) minmax(min-content,1.1fr) minmax(min-content,.8fr) minmax(min-content,.7fr) minmax(min-content,1fr)}
.v7 .v-ads.v-src{grid-template-columns:minmax(0,1fr) repeat(4,minmax(min-content,.3fr))}
.v7 .v-ft,.v7 .v-ads.v-src{grid-template-rows:auto}
.v7 .v-src .v-fh{white-space:nowrap!important}
.v7 .v-ft>*,.v7 .v-ads.v-src>*{grid-column:1/-1}
.v7 .v-ft>.v-fr,.v7 .v-ads.v-src>.v-ar{grid-template-columns:subgrid}
.v7 .v-ar{grid-template-columns:minmax(0,1.3fr) .9fr .8fr 1.1fr .7fr 1.2fr .9fr;flex:1;min-height:0}
.v7 .v-fr>span,.v7 .v-ar>span{text-align:right;padding:0 .15em;min-width:0}
.v7 .v-fr>span:first-child,.v7 .v-ar>span:first-child{text-align:left;font-weight:600}
.v7 .v-fh{flex:none!important;white-space:normal!important;align-items:end!important;line-height:1.1;color:var(--ink3);font-weight:500;font-size:.86em;padding-bottom:.25em}
.v7 .v-fh>span{font-weight:500!important}
.v7 .v-frow{flex:1;min-height:0;border-top:1px solid var(--grid);cursor:pointer}
.v7 .v-ar{border-top:1px solid var(--grid)}
.v7 .v-ar.v-fh{border-top:0}
.v7 .v-frow:hover{background:var(--card2)}
.v7 .v-frow:focus-visible{outline:2px solid var(--pink);outline-offset:-2px}
.v7 .v-fsp{height:1.25em;display:block;width:3.6em;margin-left:auto}
.v7 .v-fsp svg{display:block}
.v7 .v-st{display:inline-block;width:.7em;height:.7em;border-radius:50%;margin-right:.45em;vertical-align:-.05em}
.v7 .v-st.g{background:var(--good)}.v7 .v-st.w{background:var(--warn)}.v7 .v-st.r{background:var(--bad)}.v7 .v-st.x{background:var(--ink3)}
.v7 .bad{color:#ff9e9c;font-weight:600}.v7 .warn{color:var(--warn);font-weight:600}.v7 .v-dim{color:var(--ink3)}
.v7 .v-ret{font-weight:700;padding:.08em .4em;border-radius:.3em}
.v7 .v-ret.g{background:var(--goodbg);color:#80e3ad}.v7 .v-ret.w{background:var(--warnbg);color:#ffd88a}.v7 .v-ret.r{background:var(--badbg);color:#ffb0ae}.v7 .v-ret.x{background:rgba(255,255,255,.06);color:var(--ink2)}
.v7 .v-adnote{padding:.2em 0;flex:none}
.v7 .v-ar.v-ach>span:first-child{font-weight:500;white-space:normal;line-height:1.1}
.v7 .v-ar.v-cph{grid-template-columns:minmax(0,1.9fr) 1fr .85fr .85fr 1fr}
.v7 .v-ar.v-cph.v-fh{white-space:normal;line-height:1.1;align-items:end}
.v7 .v-ar.v-cph.v-fh>span{overflow:visible;text-overflow:clip}
.v7 .v-ar.v-cph>span:first-child{font-weight:500;white-space:normal}
.v7 .v-ar.v-cph>span>small{display:block;font-size:.78em;color:var(--ink3);line-height:1.1}
.v7 .v-cpin{width:100%;max-width:5.5em;font:inherit;text-align:right;color:#111;background:#fff;border:0;border-radius:.3em;padding:.1em .3em;-moz-appearance:textfield}
.v7 .v-cpin::-webkit-outer-spin-button,.v7 .v-cpin::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.v7 .v-cpin:focus{outline:2px solid var(--pink);outline-offset:0}
.v7 .v-cpin.bad{outline:2px solid var(--bad)}
.v7 .v-adfoot{display:flex;gap:.6em;font-size:.7em;color:var(--ink3);padding-top:.3em;border-top:1px solid var(--grid);flex-wrap:wrap;flex:none}.v7 .v-adfoot b{color:var(--ink)}
.v7 .v-sbt{display:flex;align-items:center;gap:.6em;margin-bottom:.2em}
.v7 .v-sbt b{font-size:1.9em;font-weight:700;color:var(--ink);line-height:1;font-variant-numeric:tabular-nums}
.v7 .v-sbt span{font-size:.72em;color:var(--ink3);line-height:1.35}
.v7 .v-sbt em{font-style:normal;color:var(--warn)}
.v7 .v-sb{display:flex;flex-direction:column}
.v7 .v-sbr{display:grid;grid-template-columns:minmax(0,1fr) 3.4em 3.6em 3.6em;gap:.4em;font-size:.74em;padding:.05em 0;align-items:center;line-height:1.3}
.v7 .v-sbr>span:nth-child(n+2){text-align:right;font-variant-numeric:tabular-nums}
.v7 .v-sbr>span:first-child{color:var(--ink2)}
.v7 .v-sbr>span:first-child i{font-style:normal;color:var(--ink3)}
.v7 .v-sbr.v-fh{font-size:.68em;color:var(--ink3)}
.v7 .v-sbsum{border-top:1px solid var(--line);margin-top:.15em;padding-top:.25em;font-weight:700}
.v7 .v-sbsum>span:first-child{color:var(--ink)}
.v7 .v-ql{display:flex;flex-direction:column;flex:1;min-height:0;justify-content:space-between;overflow:hidden}
.v7 .v-qh{font-size:.68em;font-weight:700;color:var(--ink3);text-transform:uppercase;letter-spacing:.06em;margin-top:.2em}
.v7 .v-qr{display:flex;justify-content:space-between;gap:.5em;font-size:.76em}
.v7 .v-qr.q-click{cursor:pointer;border-radius:.3em}.v7 .v-qr.q-click:hover{background:var(--card2)}
.v7 .v-qr.q-click span{text-decoration:underline dotted #4a5466;text-underline-offset:.2em}
.v7 .v-qr.q-click:focus-visible{outline:2px solid var(--pink);outline-offset:1px}
.v7 .v-campcol{grid-template-rows:minmax(0,1fr)}
.v7 .v-campcol .v-ads{contain:size;overflow-y:auto;scrollbar-width:thin;scrollbar-color:#2b3444 transparent}
.v7 .v-campcol .v-ar.v-cph{flex:1 0 auto;padding:0;gap:.2em;grid-template-columns:minmax(0,1.35fr) .85fr .95fr .85fr 1.45fr}
.v7 .v-campcol .v-ar.v-cph>span{padding:0 .05em;line-height:1.15}
.v7 .m-card{cursor:pointer}.v7 .m-card:hover{background:var(--card2)}
.v7 .m-card:focus-visible{outline:2px solid var(--pink);outline-offset:1px}
.v7 .m-card .v-num small{font-size:.42em;font-weight:500;letter-spacing:0;color:var(--ink2);margin-left:.4em}
.v7 .m-top{min-height:3.3em;margin-top:.3em;display:flex;flex-direction:column}
.v7 .m-top>div{display:flex;justify-content:space-between;gap:.5em;font-size:.74em;line-height:1.45;color:var(--ink2)}
.v7 .m-top span{min-width:0;overflow-wrap:anywhere}
.v7 .m-top b{color:var(--ink);font-variant-numeric:tabular-nums}
.v7 .m-scroll{flex:1;min-height:0;overflow-y:auto;scrollbar-width:thin;scrollbar-color:#2b3444 transparent}
.v7 .v-cp.m-cp{flex:none;display:block}
.v7 .m-h{font-size:.84em;font-weight:600;color:var(--ink2);margin:.7em 0 .4em}.v7 .m-h:first-child{margin-top:0}
.v7 .v-cph.mcol5,.v7 .v-cpr.mcol5{grid-template-columns:minmax(0,2.4fr) .6fr .95fr .9fr 1.15fr}
.v7 .v-cph.mcol3,.v7 .v-cpr.mcol3{grid-template-columns:minmax(0,2.4fr) .9fr 1.15fr}
.v7 .v-cph.mcol5 span:nth-child(2),.v7 .v-cpr.mcol5>span:nth-child(2),.v7 .v-cph.mcol3 span:nth-child(2),.v7 .v-cpr.mcol3>span:nth-child(2){text-align:right;font-variant-numeric:tabular-nums}
.v7 .m-who{min-width:0;overflow-wrap:anywhere}.v7 .m-who b{display:block}.v7 .m-who i{font-style:normal;color:var(--ink3);font-size:.86em}
.v7 .m-note{margin-top:.6em}
.v7 .q-why{font-size:.84em;color:var(--ink2);margin-top:-.3em}
.v7 .v-cph.e-3,.v7 .v-cpr.e-3{grid-template-columns:minmax(0,1.2fr) minmax(0,1.5fr) minmax(0,1.3fr)}
.v7 .v-m em.e-bad{color:#ffb0ae}
.v7 .v-cph.q-6,.v7 .v-cpr.q-6{grid-template-columns:minmax(0,2.2fr) 1fr 1fr .85fr .7fr auto}
.v7 .v-cpr.q-6>span:last-child{text-align:right}
.v7 .q-act{display:flex;gap:.35em;justify-content:flex-end}
.v7 .q-fix,.v7 .q-up{display:inline-block;padding:.32em .7em;border-radius:.4em;font-weight:600;font-size:.88em;text-decoration:none;white-space:nowrap}
.v7 .q-fix{background:var(--pink);color:#111}.v7 .q-fix:hover{filter:brightness(1.08)}
.v7 .q-up{background:#E4E4E7;color:#111}.v7 .q-up:hover{background:#fff}
.v7 .q-refresh{margin-left:.8em;font:inherit;font-size:.5em;font-weight:600;padding:.4em .8em;border-radius:.4em;border:0;background:#E4E4E7;color:#111;cursor:pointer}
.v7 .q-refresh:disabled{opacity:.6;cursor:default}
.v7 .q-c{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.v7 .q-grp{padding:.45em .7em .2em;font-size:.8em;color:var(--warn);font-weight:600;border-top:1px solid var(--line);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.v7 .v-qr span{color:var(--ink2);line-height:1.15}
.v7 .v-qr b{font-variant-numeric:tabular-nums;white-space:nowrap}.v7 .v-qr b.g{color:#80e3ad}.v7 .v-qr b.w{color:var(--warn)}
.v7 .v-coh{flex:1;min-height:0;display:flex;flex-direction:column;gap:2px;font-size:.72em}
.v7 .v-cr{display:grid;grid-template-columns:3.9em repeat(5,minmax(0,1fr));gap:1px;flex:1;min-height:0}
.v7 .v-cr>span small{font-size:.85em;opacity:.8;font-weight:400}
.v7 .v-cr:first-child{flex:none}
.v7 .v-cr>span{display:flex;flex-direction:column;line-height:1.1;align-items:center;justify-content:center;border-radius:3px;font-variant-numeric:tabular-nums;color:#fff;min-height:0}
.v7 .v-cr:first-child>span{color:var(--ink3);font-weight:500}
.v7 .v-cr>span.l{color:var(--ink2);align-items:flex-start;white-space:nowrap}
.v7 .v-sys{display:flex;flex-direction:column;flex:1;min-height:0;justify-content:space-between;overflow:hidden}
.v7 .v-su{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:.5em;align-items:center;font-size:.76em}
.v7 .v-su span{color:var(--ink2);line-height:1.15}.v7 .v-su b{font-variant-numeric:tabular-nums;white-space:nowrap}.v7 .v-su b.w{color:var(--warn)}.v7 .v-su b.r{color:var(--bad)}

.v7 .v-scrim{position:fixed;inset:0;background:rgba(0,0,0,.5);display:none;z-index:300}
.v7 .v-scrim.on{display:block}
.v7 .v-drawer{position:fixed;top:0;right:0;height:100vh;width:min(38vw,820px);background:#10151d;border-left:1px solid var(--line);padding:1.2em 1.3em;display:none;flex-direction:column;gap:.8em;z-index:301;overflow:hidden}
.v7 .v-drawer.on{display:flex}
.v7 .v-drawer h2{margin:0;font-size:1.5em;display:flex;align-items:center;gap:.3em}
.v7 .v-hint{margin-left:auto;font-size:.55em;color:var(--ink3);font-weight:400}
.v7 .v-dk{display:grid;grid-template-columns:repeat(4,1fr);gap:.5em}
.v7 .v-dk div{background:var(--card);border:1px solid var(--line);border-radius:.6em;padding:.55em .65em}
.v7 .v-dk span{font-size:.74em;color:var(--ink3)}.v7 .v-dk b{display:block;font-size:1.4em;font-variant-numeric:tabular-nums}
.v7 .v-dchart{height:13em;position:relative;background:var(--card);border:1px solid var(--line);border-radius:.6em;padding:.6em;display:flex;flex-direction:column;flex:none}
.v7 .v-dtitle{font-size:.74em;color:var(--ink3);margin-bottom:.3em}
.v7 .v-dchart .recharts-responsive-container{flex:1;min-height:0}
.v7 .v-cp{flex:1;min-height:0;display:flex;flex-direction:column;background:var(--card);border:1px solid var(--line);border-radius:.6em;font-size:.84em}
.v7 .v-cph,.v7 .v-cpr{display:grid;grid-template-columns:minmax(0,2.1fr) minmax(0,2fr) .8fr .8fr .8fr;gap:.6em;align-items:center;padding:.45em .7em}
.v7 .v-cph{color:var(--ink3);font-size:.86em;border-bottom:1px solid var(--line)}
.v7 .v-cph span:nth-child(n+3),.v7 .v-cpr>span:nth-child(n+3){text-align:right;font-variant-numeric:tabular-nums}
.v7 .v-cpb{flex:1;min-height:0;overflow-y:auto}
.v7 .v-cpr{border-bottom:1px solid var(--grid)}.v7 .v-cpr:last-child{border:0}
.v7 .v-cpn{display:flex;flex-direction:column;min-width:0}.v7 .v-cpn b,.v7 .v-cpn i{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.v7 .v-cpn i{font-style:normal;color:var(--ink3);font-size:.86em}
.v7 .v-pd{display:inline-block;width:.6em;height:.6em;border-radius:50%;margin-right:.4em;vertical-align:.05em}
.v7 .v-cpm{padding:.8em .7em}
.v7 .v-dl{background:var(--card);border:1px solid var(--line);border-radius:.6em;padding:.5em .7em;font-size:.84em}
.v7 .v-dl div{display:flex;justify-content:space-between;padding:.3em 0;border-bottom:1px solid var(--grid)}.v7 .v-dl div:last-child{border:0}.v7 .v-dl span{color:var(--ink2)}

/* Card info button + panel (owner 11/29) */
.v7 .v-info{flex:none;margin-left:auto;align-self:center;width:1.35em;height:1.35em;border-radius:50%;border:0;padding:0;
  background:var(--blue);color:#fff;font:700 .82em/1.35em Georgia,serif;font-style:italic;text-align:center;cursor:pointer}
.v7 .v-info:hover{filter:brightness(1.15)}.v7 .v-info:focus-visible{outline:2px solid #fff;outline-offset:1px}
/* Top row (12/30): one rule for every width. Title, then its caption on its
   own line; the "i" keeps its corner; a chart keeps its height, with its dates
   and then its caption under it. Long text goes to the next line, never "…". */
.v7 .v-k>*{flex:none}
.v7 .v-k .v-lab{position:relative;padding-right:1.6em;justify-content:flex-start;align-items:center;flex-wrap:wrap;white-space:normal;gap:0 .5em}
.v7 .v-k .v-lab>span:first-child{flex:1 0 auto;max-width:100%}.v7 .v-k .v-lab>span:nth-child(2){flex:1 0 100%;color:var(--ink3)}
.v7 .v-k .v-lab .v-info{position:absolute;right:0;top:0;margin:0}
.v7 .v-k .v-sub,.v7 .v-k .v-d{white-space:normal;overflow:visible;text-overflow:clip}
.v7 .v-k .v-cmp{overflow:visible}
.v7 .v-k .v-sp{height:auto}
.v7 .v-k .v-ax{height:auto;grid-template-rows:2.6em auto}
.v7 .v-k .v-axx{flex-wrap:wrap;gap:0 .4em;overflow:visible;line-height:1.35}
.v7 .v-k .v-axx .c{order:3;flex:0 0 100%;text-align:center;white-space:normal;overflow:visible;text-overflow:clip}
.v7 .v-k .v-cr6g{flex:1 0 auto}
.v7 .v-ct small{flex:0 1 auto;min-width:0}
.v7 .v-mapinfo{position:absolute;right:.7em;top:.7em;z-index:3;display:flex;align-items:center;gap:.4em}
.v7 .v-mapinfo .v-info{font-size:1em}
.v7 .v-infop{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(92vw,40em);max-height:84vh;overflow-y:auto;
  background:#10151d;border:1px solid var(--line);border-radius:.9em;padding:1.1em 1.3em 1.2em;z-index:320;font-size:1.05em;box-shadow:0 1em 3em rgba(0,0,0,.5)}
.v7 .v-infoh{display:flex;align-items:center;gap:.55em}
.v7 .v-infoh h2{margin:0;font-size:1.3em;font-weight:700;flex:1}
.v7 .v-info-s{margin:0;cursor:default;font-size:1em}
.v7 .v-infox{background:#2a3446;color:var(--ink);border:0;border-radius:.4em;width:1.8em;height:1.8em;font-size:1.1em;cursor:pointer}
.v7 .v-infos{margin:.75em 0 .9em;color:var(--ink);line-height:1.45}
.v7 .v-infop h4{margin:0 0 .4em;font-size:.82em;text-transform:uppercase;letter-spacing:.05em;color:var(--ink3)}
.v7 .v-infop ul{margin:0;padding-left:1.15em;display:flex;flex-direction:column;gap:.45em;color:var(--ink2);line-height:1.45}
.v7 .v-infon{margin:.9em 0 0;padding:.6em .75em;background:var(--card);border-radius:.5em;color:var(--ink2);font-size:.9em;line-height:1.45}
`
