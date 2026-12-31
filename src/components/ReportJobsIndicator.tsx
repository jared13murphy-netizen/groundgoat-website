'use client'

// The "we're building your report" cards.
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

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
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

// Owner, 2026-09-01: it has to read as a floating layer over the map: an
// elevated surface, a border tinted by what's happening, and a soft glow in
// the same color.
const SKY = 'border-sky-400/45 shadow-[0_20px_40px_-16px_rgba(0,0,0,0.6),0_0_16px_-2px_rgba(56,189,248,0.35)]'
const EMERALD = 'border-emerald-400/60 shadow-[0_20px_40px_-16px_rgba(0,0,0,0.6),0_0_16px_-2px_rgba(52,211,153,0.4)]'
const RED = 'border-red-400/60 shadow-[0_20px_40px_-16px_rgba(0,0,0,0.6),0_0_16px_-2px_rgba(248,113,113,0.4)]'
const STYLE: Record<CardKind, string> = { waiting: SKY, saving: EMERALD, ready: EMERALD, failed: RED }
const CARD = 'flex items-start gap-3 rounded-xl border bg-white/95 backdrop-blur-md p-3 w-fit max-w-[min(22rem,calc(100vw-2rem))]'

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

  const cards = reportCards(list, saving, ended, (r) => (ended.has(r.key) ? REPORT_ENDED_TEXT : reportErrorText(r.error)))
  if (!cards.length && !outros.length) return null
  const reduced = prefersReducedMotion()

  return (
    // Under the top nav, centred (owner 11/15): bottom-right it covered the
    // panels' bottom buttons (Reports Download/Email, Added, Email Report).
    // One rule (12/30): it lies over the page and the map, and under everything
    // somebody opens: map pop-ups (globals.css), panels, sheets, menus, dialogs.
    <div className="fixed top-[4.75rem] left-3 right-3 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-[45] flex flex-col items-center gap-2">
      {outros.map((o) => {
        const out = o.phase !== 'hold'
        return (
          <div key={o.id} data-testid={`report-${o.kind}`}
               className={`${CARD} ${EMERALD} ${o.kind === 'saved' && out ? 'gg-report-exit-collapse' : ''}
                 ${(o.kind === 'saved' && out) || o.phase === 'flyoff' ? 'pointer-events-none' : ''}`}>
            <div className={`mt-0.5 shrink-0 relative ${o.phase === 'flyoff' ? 'gg-report-flyoff' : ''}`}>
              {o.phase === 'flyoff' && (
                <Mail size={18} className="absolute inset-0 text-emerald-400 gg-report-flyoff-trail" aria-hidden="true" />
              )}
              {o.kind === 'saved' ? <SuccessCheck animate={!reduced && !out} /> : <Mail size={18} className="text-emerald-400" />}
            </div>
            <div className={`min-w-0 gg-report-content ${o.kind === 'emailed' && out ? 'gg-report-content-collapsed' : ''}`}>
              <p className="text-sm font-medium text-black">{o.title}</p>
              <p className="mt-0.5 text-xs text-gray-600">{o.kind === 'saved' ? 'Downloaded' : 'Sent to your email'}</p>
            </div>
          </div>
        )
      })}
      {cards.map((c) => (
        <div key={c.id} data-testid={`report-${c.kind}`} className={`${CARD} ${STYLE[c.kind]}`}>
          <div className="mt-0.5 shrink-0">
            {c.kind === 'failed' ? <AlertCircle size={18} className="text-red-400" />
              : c.spin ? <Loader2 size={18} className="animate-spin text-sky-400" />
              : c.kind === 'waiting' ? <Clock size={18} className="text-sky-400" />
              : <FileText size={18} className="text-emerald-400" />}
          </div>
          <div className="min-w-0 gg-report-content">
            <p className="text-sm font-medium text-black">{c.title}</p>
            <p className="mt-0.5 text-xs text-gray-600">{c.text}</p>
            {c.kind === 'ready' && (
              <button
                onClick={() => void save(c.items)}
                className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5
                           text-xs font-medium text-white transition-colors hover:bg-sky-400"
              >
                <Download size={13} />
                Download
              </button>
            )}
          </div>
          {(c.kind === 'ready' || c.kind === 'failed') && (
            <button
              onClick={() => reportsSeen(c.items.map((r) => r.key))}
              aria-label="Dismiss"
              className="shrink-0 text-gray-400 transition-colors hover:text-black"
            >
              <X size={15} />
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
