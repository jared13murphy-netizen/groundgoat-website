'use client'

// The "we're building your report" bar.
//
// Owner 12/30: it never floats over anything. While it shows it is one line
// of the layout, directly under the site header (at the top of the screen on
// pages with no header, or whose layout covers it), and it publishes its
// height as --report-bar-h so everything else starts below it (globals.css,
// "Report bar"). Always one report at a time, the rest counted as "+N".
//
// Owner, 2026-08-31: "we need something on screen that tells the user it's
// building while allowing them to continue navigating and browsing to
// other pages/screens."
//
// It lives in the ROOT LAYOUT, above the pages, so navigating does not
// unmount it. What it shows is lib/reportTracker: every report this person
// asked for, both queues, straight from the server, so it survives a reload,
// a closed tab, a second tab and a sign-in somewhere else (12/30). One poll,
// only while something is under way.
//
// A built download saves itself (lib/reportCards toSaveNow says when), else
// its card carries a Download button. A finished card is shown ONCE: a saved
// or emailed report is taken off the server's list as its last animation
// starts, a failed one when it is dismissed (reportsSeen).
//
// Owner, 2026-09-01: "we're starting to over-use our pink color": building =
// soft blue, success = green, error = red. The animations are plain CSS
// (globals.css); prefers-reduced-motion gets an instant swap, a hold and
// removal.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { usePathname } from 'next/navigation'
import { Loader2, FileText, Download, X, AlertCircle, Mail, Clock } from 'lucide-react'
import { reportCards, reportName, toSaveNow, type CardKind } from '@/lib/reportCards'
import { saveReports } from '@/lib/reportDelivery'
import { noTrackedReports, reportsSeen, startReportTracker, subscribeReportTracker, trackedReports, type TrackedReport } from '@/lib/reportTracker'
import { REPORT_ENDED_TEXT, reportErrorText } from '@/lib/reportWait'

// Timing (ms) for the non-reduced-motion sequences. Kept as named constants
// so the JS hold/collapse durations stay in lockstep with the CSS keyframe
// durations in globals.css instead of two copies of "250" drifting apart.
const SAVED_HOLD_MS = 300 + 800 // ring+check draw, then hold before collapsing
const SAVED_COLLAPSE_MS = 250
const EMAIL_SENT_HOLD_MS = 4000
const EMAIL_COLLAPSE_MS = 200
const EMAIL_FLYOFF_MS = 450
const REDUCED_MOTION_HOLD_MS = 2000

/** A finished card on its way out. Its reports are already off the list. */
interface Outro { id: string; kind: 'saved' | 'emailed'; title: string; phase: 'hold' | 'collapse' | 'flyoff' }

const BAR_HEIGHT = '44px'
/** Its full-screen layout covers the site header: the bar goes to the top. */
const COVERS_HEADER = ['/admin/command-center']
const TINT: Record<CardKind, string> = { waiting: 'border-sky-400', saving: 'border-emerald-400', ready: 'border-emerald-400', failed: 'border-red-400' }
const BAR = 'flex h-11 w-full items-center gap-2 overflow-hidden whitespace-nowrap border-b-2 bg-white px-3'
/** What somebody has to act on comes first. */
const FIRST: CardKind[] = ['failed', 'ready', 'saving', 'waiting']

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}
/** Clicked or typed on since it loaded: the browser then lets it save a file.
 *  A browser that cannot say is taken as yes. */
const pageIsActive = () => (navigator as any).userActivation?.hasBeenActive !== false

// Ring + self-drawing checkmark. pathLength=1 normalizes the checkmark
// path's length to exactly 1 regardless of its real geometry, so the draw
// animation can express itself as a simple 0→1 stroke-dashoffset in CSS
// (see .gg-report-check-draw in globals.css) instead of a magic pixel
// number tied to this exact path.
function SuccessCheck({ animate }: { animate: boolean }) {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" fill="none" className={animate ? 'gg-report-ring-in' : ''}>
      <circle cx={12} cy={12} r={10} stroke="currentColor" strokeWidth={2} className="text-emerald-400" />
      <path
        d="M7 12.5l3 3 7-7"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={1}
        className={`text-emerald-400 ${animate ? 'gg-report-check-draw' : ''}`}
      />
    </svg>
  )
}

export default function ReportJobsIndicator() {
  const list = useSyncExternalStore(subscribeReportTracker, trackedReports, noTrackedReports)
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set())
  const [ended, setEnded] = useState<ReadonlySet<string>>(new Set())
  const [outros, setOutros] = useState<Outro[]>([])
  const [looks, setLooks] = useState(0)
  const tried = useRef<Set<string>>(new Set())
  const timers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set())

  // Once per page, and again after signing in without a reload.
  const path = usePathname()
  useEffect(() => { startReportTracker() }, [path])
  useEffect(() => {
    const look = () => setLooks((n) => n + 1)
    document.addEventListener('visibilitychange', look)
    const all = timers.current
    return () => { document.removeEventListener('visibilitychange', look); all.forEach(clearTimeout); all.clear() }
  }, [])

  const goOut = useCallback((kind: Outro['kind'], items: readonly TrackedReport[]) => {
    const id = `${kind} ${items[0].key}`
    const later = (ms: number, fn: () => void) => {
      const t = setTimeout(() => { timers.current.delete(t); fn() }, ms)
      timers.current.add(t)
    }
    const to = (phase: Outro['phase']) => setOutros((l) => l.map((o) => (o.id === id ? { ...o, phase } : o)))
    const end = () => setOutros((l) => l.filter((o) => o.id !== id))
    setOutros((l) => [...l.filter((o) => o.id !== id),
      { id, kind, title: items.length > 1 ? `${items.length} reports` : reportName(items[0]), phase: 'hold' }])
    if (prefersReducedMotion()) later(REDUCED_MOTION_HOLD_MS, end)
    else if (kind === 'saved') later(SAVED_HOLD_MS, () => { to('collapse'); later(SAVED_COLLAPSE_MS, end) })
    else later(EMAIL_SENT_HOLD_MS, () => { to('collapse'); later(EMAIL_COLLAPSE_MS, () => { to('flyoff'); later(EMAIL_FLYOFF_MS, end) }) })
  }, [])

  const save = useCallback(async (items: readonly TrackedReport[]) => {
    const keys = items.map((r) => r.key)
    keys.forEach((k) => tried.current.add(k))
    setSaving((s) => new Set([...Array.from(s), ...keys]))
    try {
      const got = await saveReports(items)
      if (got.saved.length) goOut('saved', got.saved)
      if (got.ended.length) setEnded((s) => new Set([...Array.from(s), ...got.ended.map((r) => r.key)]))
    } catch { /* the cards stay, each with its Download button */ } finally {
      setSaving((s) => new Set(Array.from(s).filter((k) => !keys.includes(k))))
    }
  }, [goOut])

  useEffect(() => {
    // "Sent to your email", once, while somebody is looking.
    const emailed = list.filter((r) => r.status === 'done' && r.delivery === 'email')
    if (emailed.length && document.visibilityState !== 'hidden') {
      goOut('emailed', emailed)
      reportsSeen(emailed.map((r) => r.key))
    }
    const { save: now, settled } = toSaveNow(list, tried.current, pageIsActive())
    settled.forEach((k) => tried.current.add(k))
    now.forEach((items) => void save(items))
  }, [list, looks, goOut, save])

  // The header's slot (Navigation), looked up again on every page.
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  useLayoutEffect(() => {
    setSlot(COVERS_HEADER.some((p) => path?.startsWith(p)) ? null : document.getElementById('gg-report-slot'))
  }, [path])

  const cards = reportCards(list, saving, ended, (r) => (ended.has(r.key) ? REPORT_ENDED_TEXT : reportErrorText(r.error)))
  const showing = cards.length > 0 || outros.length > 0

  useLayoutEffect(() => {
    if (!showing) return
    const root = document.documentElement
    root.style.setProperty('--report-bar-h', BAR_HEIGHT)
    root.setAttribute('data-report-bar', slot ? 'header' : 'top')
    // Maps and panel measurements take their new size from this.
    window.dispatchEvent(new Event('resize'))
    return () => {
      root.style.removeProperty('--report-bar-h')
      root.removeAttribute('data-report-bar')
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')))
    }
  }, [showing, slot])

  if (!showing) return null
  const reduced = prefersReducedMotion()
  const outro = outros[0]
  const card = [...cards].sort((a, b) => FIRST.indexOf(a.kind) - FIRST.indexOf(b.kind))[0]
  const more = cards.length + outros.length - 1
  const extra = more > 0 ? <span className="shrink-0 text-xs text-gray-500">+{more}</span> : null

  let bar
  if (outro) {
    const out = outro.phase !== 'hold'
    const said = outro.kind === 'saved' ? 'Downloaded' : 'Sent to your email'
    bar = (
      <div key={outro.id} role="status" data-testid={`report-${outro.kind}`} className={`${BAR} border-emerald-400`}>
        <div className={`shrink-0 relative ${outro.phase === 'flyoff' ? 'gg-report-flyoff' : ''}`}>
          {outro.phase === 'flyoff' && (
            <Mail size={18} className="absolute inset-0 text-emerald-400 gg-report-flyoff-trail" aria-hidden="true" />
          )}
          {outro.kind === 'saved' ? <SuccessCheck animate={!reduced && !out} /> : <Mail size={18} className="text-emerald-400" />}
        </div>
        <p className={`min-w-0 flex-1 truncate text-sm text-black gg-report-content ${outro.kind === 'emailed' && out ? 'gg-report-content-collapsed' : ''}`}>
          <span className="font-medium">{outro.title}</span> <span className="text-xs text-gray-600">{said}</span>
        </p>
        {extra}
      </div>
    )
  } else {
    bar = (
      <div key={card.id} role="status" data-testid={`report-${card.kind}`} className={`${BAR} ${TINT[card.kind]}`}>
        <div className="shrink-0">
          {card.kind === 'failed' ? <AlertCircle size={18} className="text-red-400" />
            : card.spin ? <Loader2 size={18} className="animate-spin text-sky-400" />
            : card.kind === 'waiting' ? <Clock size={18} className="text-sky-400" />
            : <FileText size={18} className="text-emerald-400" />}
        </div>
        <p className="min-w-0 flex-1 truncate text-sm text-black" title={`${card.title}. ${card.text}`}>
          <span className="font-medium">{card.title}</span> <span className="text-xs text-gray-600">{card.text}</span>
        </p>
        {extra}
        {card.kind === 'ready' && (
          <button
            onClick={() => void save(card.items)}
            className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5
                       text-xs font-medium text-white transition-colors hover:bg-sky-400"
          >
            <Download size={13} />
            Download
          </button>
        )}
        {(card.kind === 'ready' || card.kind === 'failed') && (
          <button
            onClick={() => reportsSeen(card.items.map((r) => r.key))}
            aria-label="Dismiss"
            className="shrink-0 p-1.5 text-gray-400 transition-colors hover:text-black"
          >
            <X size={15} />
          </button>
        )}
      </div>
    )
  }
  // In the header's slot, or in the page's own flow above everything else.
  return slot ? createPortal(bar, slot) : <div data-gg-report-top="" className="sticky top-0 z-[55] shrink-0">{bar}</div>
}
