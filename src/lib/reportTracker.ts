// Every report this person asked for, followed until it reached them (12/30).
//
// ONE poll for the whole page. The floating report cards, the Reports panel
// and a single download all read what it brings back; none of them asks the
// server on its own (13 waiting reports used to be 13 loops: 400 checks in
// three minutes).
//
// The SERVER is the source of truth: GET /api/reports/jobs?track=1 answers for
// both queues (parcel / tract / comp jobs, and Map It), on any page, tab or
// device this person is signed in on. A report leaves that list for good when
// we say it was saved, or its outcome shown: POST /api/reports/seen.
//
// This browser also keeps a short list of its own (asked for / already seen):
// an older server knows neither, and a "seen" that did not get through must
// not bring a finished card back.
import { fetchWithAuth } from '@/lib/fetchWithAuth'
import { openReportUpgrade } from '@/lib/reportGate'
import { REPORT_ENDED_TEXT, REPORT_HANDED_TO_INDICATOR_TEXT, REPORT_MAX_WAIT_MS, reportErrorText, reportPollStop, reportStopText, type ReportStop } from '@/lib/reportWait'
import { safeStorage } from '@/lib/safeStorage'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

export type ReportQueue = 'job' | 'mapit'
export type ReportStatus = 'queued' | 'running' | 'done' | 'failed'
/** The Map It list an older server needs to be asked with (a teammate's farm). */
export interface ReportPlace { parcelId?: string; projectId?: string }

export interface TrackedReport {
  key: string
  queue: ReportQueue
  id: string
  /** "Soil Map", "Tract report" … */
  title: string
  /** The ground it is of, when known. */
  name: string | null
  delivery: 'download' | 'email'
  status: ReportStatus
  error: string | null
  /** Asked for on this page, since it was loaded. */
  here: boolean
  /** Asked for in this browser. */
  mine: boolean
  /** Somebody (this page or another tab) is already saving it. */
  taken: boolean
}

export const reportKey = (queue: ReportQueue, id: string) => `${queue}:${id}`

// ── when to ask ─────────────────────────────────────────────────────
/** Time since something last changed -> the wait before the next check. */
export function pollDelayMs(quietMs: number, failures: number): number {
  if (failures > 0) return Math.min(60_000, 3000 * 2 ** failures)
  if (quietMs < 60_000) return 3000
  if (quietMs < 5 * 60_000) return 5000
  if (quietMs < 30 * 60_000) return 15_000
  return 30_000
}
/** Coming back to a page with nothing under way looks again after this long. */
const LOOK_AGAIN_MS = 60_000

// ── state ───────────────────────────────────────────────────────────
type Row = TrackedReport & { seq: number }
interface Asked { title: string; name: string | null; delivery: 'download' | 'email'; place?: ReportPlace; at: number }
interface Waiter { resolve: () => void; reject: (e: Error) => void }

const rows = new Map<string, Row>()
const waiters = new Map<string, Set<Waiter>>()
const listeners = new Set<() => void>()
const EMPTY: TrackedReport[] = []
let snapshot: TrackedReport[] = EMPTY
let user: string | null = null
let asked: Record<string, Asked> = {}
let seen: string[] = []
let olderServer = false
let seq = 0
let timer: ReturnType<typeof setTimeout> | null = null
let polling = false
let again = false
let failures = 0
let changedAt = 0
let lookedAt = 0
let started = false
let heard = ''   // the server's mark of this person's last change
let known = ''   // the one the last look already covers

export function subscribeReportTracker(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}
export const trackedReports = (): TrackedReport[] => snapshot
export const noTrackedReports = (): TrackedReport[] => EMPTY

function emit() {
  snapshot = Array.from(rows.values())
  listeners.forEach((fn) => { try { fn() } catch { /* one bad listener must not stop the others */ } })
}

// ── this browser's own list, one per account ────────────────────────
const KEEP_MS = 7 * 24 * 60 * 60 * 1000
const SEEN_MAX = 500
const storeKey = () => `gg_reports:${user}`

/** Who is signed in: the account id inside the sign-in token. */
function signedIn(): string | null {
  const token = safeStorage.get('auth_token')
  if (!token) return null
  try {
    return String(JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub || '') || 'me'
  } catch { return 'me' }
}
function readStore() {
  asked = {}; seen = []
  try {
    const s = JSON.parse(safeStorage.get(storeKey()) || '{}')
    if (Array.isArray(s.seen)) seen = s.seen
    for (const [k, a] of Object.entries((s.asked || {}) as Record<string, Asked>)) {
      if (Date.now() - a.at < KEEP_MS) asked[k] = a
    }
  } catch { /* not ours to read: start clean */ }
}
function writeStore() {
  safeStorage.set(storeKey(), JSON.stringify({ asked, seen: seen.slice(-SEEN_MAX) }))
}
/** True when somebody is signed in; a change of account starts clean. */
function sameUser(): boolean {
  const now = signedIn()
  if (now !== user) {
    user = now
    rows.clear(); asked = {}; seen = []; failures = 0; lookedAt = 0
    waiters.forEach((_, key) => settle(key, new Error(reportStopText('signedout'))))
    if (user) readStore()
    emit()
  }
  return !!user
}

// ── claims: one tab saves a report, never two ───────────────────────
// A Web Lock is let go by the browser itself when its tab is reloaded, closed
// or crashes, so a report being collected there is free again at once.
const held = new Map<string, () => void>()
let heldAnywhere = new Set<string>()
const LOCK = 'gg-report '

/** False when this page or another tab is already saving it. */
export async function claimReport(key: string): Promise<boolean> {
  if (held.has(key)) return false
  held.set(key, () => {})
  mark(key)
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
  if (!locks) return true
  return new Promise<boolean>((answer) => {
    locks.request(LOCK + key, { ifAvailable: true }, (lock) => {
      if (!lock) { held.delete(key); heldAnywhere.add(key); mark(key); answer(false); return }
      answer(true)
      if (held.has(key)) return new Promise<void>((letGo) => { held.set(key, letGo) })
    }).catch(() => answer(true))
  })
}
export function releaseReport(key: string): void {
  const letGo = held.get(key)
  if (!letGo) return
  held.delete(key); heldAnywhere.delete(key)
  letGo()
  mark(key)
}
function mark(key: string) {
  const r = rows.get(key)
  const taken = held.has(key) || heldAnywhere.has(key)
  if (r && r.taken !== taken) { rows.set(key, { ...r, taken }); emit() }
}
async function lookAtClaims() {
  try {
    const all = (await navigator.locks?.query())?.held || []
    heldAnywhere = new Set(all.map((l) => l.name || '').filter((n) => n.startsWith(LOCK)).map((n) => n.slice(LOCK.length)))
  } catch { heldAnywhere = new Set() }
}

// ── asking for, waiting on and finishing a report ───────────────────
/** The server just accepted this report: follow it from here on. `claim`: the
 *  caller saves it itself. */
export async function trackReport(r: {
  queue: ReportQueue; id: string; title: string; name?: string | null
  delivery: 'download' | 'email'; place?: ReportPlace; claim?: boolean
}): Promise<string> {
  const key = reportKey(r.queue, r.id)
  startReportTracker()
  if (!sameUser()) return key
  if (r.claim) await claimReport(key)
  readStore()
  asked[key] = { title: r.title, name: r.name || null, delivery: r.delivery, place: r.place, at: Date.now() }
  writeStore()
  if (!rows.has(key)) {
    rows.set(key, {
      key, queue: r.queue, id: r.id, title: r.title, name: r.name || null, delivery: r.delivery,
      status: 'queued', error: null, here: true, mine: true, taken: held.has(key), seq: ++seq,
    })
  } else rows.set(key, { ...rows.get(key)!, here: true, mine: true })
  changed()
  emit()
  wake()
  return key
}

/** Resolves once the report is BUILT; rejects, in plain words, when it really
 *  ended. Never given up for being slow: past the hour the floating cards
 *  carry it on. */
export function waitReportBuilt(key: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const end = setTimeout(() => {
      drop(new Error(REPORT_HANDED_TO_INDICATOR_TEXT))
      releaseReport(key)
    }, REPORT_MAX_WAIT_MS)
    const w: Waiter = {
      resolve: () => { clearTimeout(end); resolve() },
      reject: (e) => { clearTimeout(end); reject(e) },
    }
    const drop = (e: Error) => { waiters.get(key)?.delete(w); w.reject(e) }
    if (!waiters.has(key)) waiters.set(key, new Set())
    waiters.get(key)!.add(w)
    const r = rows.get(key)
    if (r) settleRow(r)
    wake()
  })
}
function settle(key: string, e: Error | null) {
  const list = waiters.get(key)
  if (!list) return
  waiters.delete(key)
  list.forEach((w) => (e ? w.reject(e) : w.resolve()))
}
function settleRow(r: Row) {
  if (r.status === 'done') settle(r.key, null)
  else if (r.status === 'failed') settle(r.key, new Error(reportErrorText(r.error)))
}

/** The file was saved, or the outcome was on screen: these never come back,
 *  on this page or any other. */
export function reportsSeen(keys: readonly string[]): void {
  if (!keys.length || !sameUser()) return
  readStore()
  for (const k of keys) {
    delete asked[k]
    if (!seen.includes(k)) seen.push(k)
    rows.delete(k)
  }
  writeStore()
  keys.forEach(releaseReport)
  emit()
  void tellServer(keys)
}
/** One that does not get through is told again: the next list still has it. */
async function tellServer(keys: readonly string[]) {
  if (olderServer) return
  const ids = (q: ReportQueue) => keys.filter((k) => k.startsWith(`${q}:`)).map((k) => k.slice(q.length + 1))
  try {
    await fetchWithAuth(`${API_URL}/api/reports/seen`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobs: ids('job'), mapit: ids('mapit') }), keepalive: true,
    })
  } catch { /* told again with the next list */ }
}

// ── the poll ────────────────────────────────────────────────────────
const JOB_TITLE: Record<string, string> = {
  comparables: 'Comparables report', tract: 'Tract report', parcel: 'Parcel report',
}
const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'
const unfinished = (r: Row) => r.status === 'queued' || r.status === 'running'
const changed = () => { changedAt = Date.now(); failures = 0 }

/** Something still to find out. Another tab's report too: if that tab goes
 *  away before saving it, it is ours to offer. And one waiting for its
 *  Download button may be collected in another browser meanwhile: looked at
 *  for this long, then again when the page is looked at or the button pressed. */
const READY_WATCH_MS = 30 * 60_000
const needed = () => waiters.size > 0 || Array.from(rows.values()).some((r) => unfinished(r)
  || (r.taken ? !held.has(r.key) : r.status === 'done' && Date.now() - changedAt < READY_WATCH_MS))

function wake() {
  if (timer) { clearTimeout(timer); timer = null }
  if (polling) { again = true; return }
  void poll()
}
/** The page's own check-in (PresencePing) brought the mark of the last change
 *  to this person's reports, wherever it was made. A new one = one look. A
 *  look that did not get through leaves it new, so the next check-in asks. */
export function reportsNews(mark: unknown): void {
  if (typeof mark !== 'string' || !mark || !sameUser()) return
  heard = mark
  if (heard !== known) wake()
}
function next() {
  if (timer) { clearTimeout(timer); timer = null }
  // A page nobody is looking at asks nothing, unless it is collecting a report.
  if (!user || !needed() || (hidden() && !waiters.size)) return
  const ms = pollDelayMs(Date.now() - changedAt, failures)
  timer = setTimeout(() => { timer = null; void poll() }, ms * (0.85 + Math.random() * 0.3))
}

/** The server's word as of now, then these still to be handed over: one already
 *  collected in another browser is not saved a second time. No answer = all. */
export async function stillToSave(list: readonly TrackedReport[]): Promise<TrackedReport[]> {
  if (polling) await going
  if (timer) { clearTimeout(timer); timer = null }
  await (polling ? going : poll())
  return list.filter((r) => rows.has(r.key))
}

let going: Promise<void> = Promise.resolve()
function poll(): Promise<void> {
  if (polling || !sameUser()) return Promise.resolve()
  polling = true; again = false
  going = look()
  return going
}
async function look(): Promise<void> {
  try {
    const from = seq
    const who = user, mark = heard
    const res = await fetchWithAuth(`${API_URL}/api/reports/jobs?track=1`, {}, undefined, false)
    const stop = res.status === 401 ? reportPollStop(res.status) : null
    if (stop) { waiters.forEach((_, key) => settle(key, new Error(reportStopText(stop)))); return }
    if (!res.ok) throw new Error(`status ${res.status}`)
    const body = await res.json()
    if (who !== user) return
    lookedAt = Date.now()
    if (body.mapit !== null) known = mark   // null: Map It not known this time
    await lookAtClaims()
    readStore()
    olderServer = !('mapit' in body)
    await absorb('job', (body.jobs || []).map((j: any) => ({
      id: j.job_id, title: j.label || JOB_TITLE[j.job_type] || 'Report', name: null, delivery: j.delivery,
      status: j.status === 'error' ? 'failed' : j.status, error: j.error,
    })), from)
    const mapit = olderServer ? await olderMapIt() : body.mapit
    if (mapit) {
      await absorb('mapit', mapit.map((r: any) => ({
        id: r.id, title: r.label, name: r.name, delivery: r.delivery,
        status: r.status === 'done' && !r.ready ? 'running' : r.status, error: r.error,
      })), from)
    }
    failures = 0
  } catch {
    failures++
  } finally {
    polling = false
    rows.forEach(settleRow)
    emit()
    if (again) void poll()
    else next()
  }
}

async function absorb(queue: ReportQueue, list: Omit<TrackedReport, 'key' | 'queue' | 'here' | 'mine' | 'taken'>[], from: number) {
  const got = new Set<string>()
  const untold: string[] = []
  for (const r of list) {
    const key = reportKey(queue, r.id)
    got.add(key)
    if (seen.includes(key)) { if (!unfinished(r as Row)) untold.push(key); rows.delete(key); continue }
    const was = rows.get(key)
    if (!was || was.status !== r.status) changed()
    rows.set(key, {
      ...r, key, queue, name: r.name || was?.name || asked[key]?.name || null, error: r.error || null,
      here: was?.here || false, mine: was?.mine || key in asked,
      taken: held.has(key) || heldAnywhere.has(key), seq: was?.seq ?? 0,
    })
  }
  if (untold.length) void tellServer(untold)
  // No longer listed: it arrived somewhere else. One somebody here is waiting
  // on is looked up by itself, never taken as lost. One asked for after this
  // list was read cannot be in it yet.
  for (const r of Array.from(rows.values())) {
    if (r.queue !== queue || got.has(r.key) || r.seq > from) continue
    if (waiters.has(r.key)) {
      const now = await lookUp(r)
      if (now === null) continue
      if (typeof now === 'string') { endWait(r.key, now); rows.delete(r.key); continue }
      if (now.status !== r.status) changed()
      rows.set(r.key, { ...r, ...now })
    } else if (!held.has(r.key)) { rows.delete(r.key); if (asked[r.key]) { delete asked[r.key]; writeStore() } }
  }
}
function endWait(key: string, stop: ReportStop) {
  if (stop === 'upgrade') openReportUpgrade()
  settle(key, new Error(stop === 'gone' ? REPORT_ENDED_TEXT : reportStopText(stop)))
}

/** One report the list does not have: its state, why it ended, or null (not known). */
async function lookUp(r: Row): Promise<{ status: ReportStatus; error: string | null } | ReportStop | null> {
  try {
    if (r.queue === 'mapit') {
      const list = await mapItList(asked[r.key]?.place)
      if (!Array.isArray(list)) return list
      const row = list.find((x) => x.id === r.id)
      return row ? { status: row.status === 'done' && !row.ready ? 'running' : row.status, error: row.error || null } : 'gone'
    }
    const res = await fetchWithAuth(`${API_URL}/api/reports/jobs/${r.id}`, {}, undefined, false)
    const stop = reportPollStop(res.status)
    if (stop) return stop
    if (!res.ok) return null
    const j = await res.json()
    return { status: j.status === 'error' ? 'failed' : j.status, error: j.error || null }
  } catch { return null }
}

// ── an older server: Map It has its own list, with no word on who asked ──
async function mapItList(place?: ReportPlace): Promise<any[] | ReportStop | null> {
  const qs = place?.parcelId ? `?parcel_id=${encodeURIComponent(place.parcelId)}`
    : place?.projectId ? `?project_id=${encodeURIComponent(place.projectId)}` : ''
  const res = await fetchWithAuth(`${API_URL}/api/mapping/reports${qs}`, {}, undefined, false)
  if (!res.ok) return reportPollStop(res.status)
  return (await res.json()).reports || []
}
/** The Map It reports asked for in this browser, from one list; only one that
 *  is not in the person's own list (a teammate's farm) is asked for by place. */
async function olderMapIt(): Promise<any[] | null> {
  const want = Object.keys(asked).filter((k) => k.startsWith('mapit:'))
  if (!want.length) return []
  const all = new Map<string, any>()
  const add = (l: any[]) => l.forEach((r) => all.set(`mapit:${r.id}`, r))
  const own = await mapItList()
  if (!Array.isArray(own)) return null
  add(own)
  const places = new Map<string, ReportPlace>()
  for (const k of want) {
    const p = asked[k].place
    if (!all.has(k) && p && (p.parcelId || p.projectId)) places.set(JSON.stringify(p), p)
  }
  for (const p of Array.from(places.values())) {
    const l = await mapItList(p)
    if (Array.isArray(l)) add(l)
    else if (l !== 'gone') return null
  }
  return want.filter((k) => all.has(k)).map((k) => ({
    ...all.get(k), label: asked[k].title, name: asked[k].name, delivery: asked[k].delivery,
  }))
}

// ── start ───────────────────────────────────────────────────────────
/** Look once now, then only while something is under way. Safe to call often:
 *  after a sign-in it looks for the new account. */
export function startReportTracker(): void {
  if (typeof window === 'undefined') return
  if (!started) {
    started = true
    document.addEventListener('visibilitychange', () => {
      if (hidden() || !sameUser()) return
      if (needed() || rows.size || Date.now() - lookedAt > LOOK_AGAIN_MS) wake()
    })
    // Another tab asked for a report, or finished one.
    window.addEventListener('storage', (e) => {
      if (!user || e.key !== storeKey()) return
      readStore()
      let gone = false
      for (const k of seen) gone = rows.delete(k) || gone
      if (gone) emit()
      if (Object.keys(asked).some((k) => !rows.has(k))) wake()
    })
  }
  if (sameUser() && !lookedAt && !polling && !timer) wake()
}
