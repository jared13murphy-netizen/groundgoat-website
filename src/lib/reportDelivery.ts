// A built report, from the server to the person's own files (12/30).
//
// `hold=1`: the server keeps the report on this person's list until we say the
// file was SAVED (reportsSeen). Fetched and then lost with the page, it is
// offered again. An older server ignores it.
import { fetchDownloadWithAuth } from '@/lib/fetchWithAuth'
import { openReportUpgrade } from '@/lib/reportGate'
import { bundleFilename, mergePdfs, savePdf, type PdfPart } from '@/lib/reportBundle'
import { claimReport, releaseReport, reportsSeen, stillToSave, type TrackedReport } from '@/lib/reportTracker'
import { REPORT_ENDED_TEXT, REPORT_HANDED_TO_INDICATOR_TEXT, reportPollStop, reportStillWaiting, reportStopText } from '@/lib/reportWait'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

/** Waits between tries for a file that has not come through; the last repeats. */
const FILE_WAITS_MS = [3000, 5000, 15_000, 30_000, 60_000]
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

const filePath = (key: string) => {
  const [queue, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)]
  return `${queue === 'mapit' ? '/api/mapping/reports' : '/api/reports/jobs'}/${id}/download?hold=1`
}

/** The PDF of a built report, seen through: a dropped line or a 5xx (the
 *  server lost the file and is building that report again) is asked again by
 *  itself, for up to an hour. Throws, in plain words, when it really ended. */
export async function fetchReport(key: string): Promise<PdfPart> {
  const started = Date.now()
  for (let n = 0; ; n++) {
    let status = 0
    try {
      // 120 s for the answer to start, then cut only after 60 s with no
      // bytes (lib/downloadStream); never re-asked underneath.
      const { res, body } = await fetchDownloadWithAuth(`${API_URL}${filePath(key)}`, async (r) => (r.ok ? r.arrayBuffer() : null))
      if (res.ok && body && body.byteLength) {
        return { bytes: body, filename: /filename="?([^";]+)"?/i.exec(res.headers.get('content-disposition') || '')?.[1] || null }
      }
      status = res.status
    } catch { /* no answer: asked again below */ }
    const stop = reportPollStop(status)
    if (stop === 'upgrade') openReportUpgrade()
    if (stop) throw Object.assign(new Error(reportStopText(stop)), { stop })
    // It ended without a file (one being built again is a 5xx).
    if (status === 409) throw Object.assign(new Error(REPORT_ENDED_TEXT), { stop: 'gone' })
    if (!reportStillWaiting(Date.now() - started)) throw new Error(REPORT_HANDED_TO_INDICATOR_TEXT)
    await pause(FILE_WAITS_MS[Math.min(n, FILE_WAITS_MS.length - 1)])
  }
}

export type SaveOutcome = { saved: TrackedReport[]; ended: TrackedReport[]; left: TrackedReport[] }

/** Save these built reports as ONE file (a browser asks Block / Allow before a
 *  second one, and people miss it). One that really ended never holds up the
 *  others; one another tab is saving is left to it, and one already collected in
 *  another browser is not saved again. */
export async function saveReports(list: readonly TrackedReport[]): Promise<SaveOutcome> {
  const out: SaveOutcome = { saved: [], ended: [], left: [] }
  const got: { r: TrackedReport; part: PdfPart }[] = []
  const claimed: string[] = []
  try {
    for (const r of await stillToSave(list)) {
      if (!(await claimReport(r.key))) { out.left.push(r); continue }
      claimed.push(r.key)
      try { got.push({ r, part: await fetchReport(r.key) }) } catch (e) {
        ((e as any)?.stop === 'gone' ? out.ended : out.left).push(r)
      }
    }
    if (got.length === 1) {
      savePdf(got[0].part.bytes, got[0].part.filename || bundleFilename(got[0].r.name || got[0].r.title, 1))
    } else if (got.length) {
      const one = await mergePdfs(got.map((g) => g.part.bytes)).catch(() => null)
      if (one) savePdf(one, bundleFilename(null, got.length))
      // Could not be joined: each by itself, so none is lost.
      else for (const g of got) savePdf(g.part.bytes, g.part.filename || bundleFilename(g.r.name || g.r.title, 1))
    }
    out.saved = got.map((g) => g.r)
    reportsSeen(out.saved.map((r) => r.key))
    return out
  } finally {
    claimed.forEach(releaseReport)
  }
}
