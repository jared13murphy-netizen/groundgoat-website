// Several reports from one press arrive as ONE PDF (owner 2026-12-07).
//
// A browser treats the second, third, fourth file a page saves as "Download
// multiple files" and asks Block / Allow. People miss that prompt (iPad
// Chrome hides it well) and get only the first report. One file never asks.
//
// Each report is still built by the server exactly as before; the finished
// PDFs are read here and their pages joined, in the order they were picked.
import fetchWithAuth, { fetchDownloadWithAuth } from '@/lib/fetchWithAuth'
import { ensureReportAccess, openReportUpgrade } from '@/lib/reportGate'
import type { ReportJobType } from '@/lib/reportJobs'
import { REPORT_HANDED_TO_INDICATOR_TEXT, reportErrorText, reportPollDelayMs, reportPollStop, reportStillWaiting, reportStopText } from '@/lib/reportWait'
import { reportJobStarted } from '@/lib/reportJobStore'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

export interface PdfPart { bytes: ArrayBuffer; filename: string | null }

// Land-report jobs this module is collecting. The floating report indicator
// leaves these alone — otherwise it would save each one as its own file.
const claimed = new Set<string>()
export function isBundledJob(jobId: string): boolean { return claimed.has(jobId) }

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

async function detail(res: Response, fallback: string): Promise<string> {
  try {
    const b = await res.json()
    const d = b?.detail
    return typeof d === 'string' ? d : d?.message || fallback
  } catch { return fallback }
}

/** Build one land report (parcel / auction tract) on the report queue and
 *  resolve with its job id once it is BUILT (not yet downloaded). A "too
 *  many building" answer is thrown with status 429 so the batch holds it and
 *  asks again. */
export async function buildLandReportJob(jobType: ReportJobType, params: Record<string, unknown>): Promise<string> {
  if (!(await ensureReportAccess())) throw new Error('Reports are part of Premium.')
  const create = await fetchWithAuth(`${API_URL}/api/reports/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ job_type: jobType, delivery: 'download', params }),
  })
  if (!create.ok) throw Object.assign(new Error(await detail(create, 'That report could not be started.')), { status: create.status })
  const jobId: string = (await create.json()).job_id
  claimed.add(jobId)
  // Never given up for being slow (owner 12/28): the SAME job is checked
  // until it is built or really ends — every 2.5 s, then every 15 s after
  // five minutes, for up to an hour (lib/reportWait). A dropped check is
  // simply checked again; the job is still there on the server.
  const started = Date.now()
  while (reportStillWaiting(Date.now() - started)) {
    await pause(reportPollDelayMs(Date.now() - started, 2500))
    let job: { status?: string; error?: string | null }
    try {
      const res = await fetchWithAuth(`${API_URL}/api/reports/jobs/${jobId}`)
      // Signed out (fetchWithAuth sends a truly signed-out person to
      // /signin), no report access (the upgrade screen), or gone: stop now.
      const stop = reportPollStop(res.status)
      if (stop) {
        if (stop === 'upgrade') openReportUpgrade()
        throw Object.assign(new Error(reportStopText(stop)), { final: true, status: res.status })
      }
      if (!res.ok) throw new Error(`status ${res.status}`)
      job = await res.json()
    } catch (e) {
      if ((e as any)?.final) throw e
      continue
    }
    if (job.status === 'error') throw new Error(reportErrorText(job.error))
    if (job.status === 'done') return jobId
  }
  // Past the hour the job is NOT dropped: the floating report indicator
  // (root layout) takes it over and downloads it when it finishes.
  claimed.delete(jobId)
  reportJobStarted()
  throw new Error(REPORT_HANDED_TO_INDICATOR_TEXT)
}

/** ONE try at the finished land report's PDF — 120 s for the answer to
 *  start, then cut only after 60 s with no bytes; never re-asked underneath
 *  (the batch tries it 4 times in all). */
export async function downloadLandReportPdf(jobId: string): Promise<PdfPart> {
  const { res, body } = await fetchDownloadWithAuth(`${API_URL}/api/reports/jobs/${jobId}/download`,
    async (r) => (r.ok ? r.arrayBuffer() : null))
  if (!res.ok || !body) throw new Error(`That report could not be downloaded (${res.status}).`)
  const m = /filename="?([^";]+)"?/i.exec(res.headers.get('content-disposition') || '')
  return { bytes: body, filename: m?.[1] || null }
}

/** Join finished PDFs, pages in the order given. */
export async function mergePdfs(parts: readonly ArrayBuffer[]): Promise<Uint8Array> {
  const { PDFDocument } = await import('pdf-lib')
  const out = await PDFDocument.create()
  for (const bytes of parts) {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true })
    const pages = await out.copyPages(src, src.getPageIndices())
    pages.forEach((p) => out.addPage(p))
  }
  out.setProducer('Ground Goat')
  return out.save()
}

/** Hand ONE file to the browser. */
export function savePdf(bytes: Uint8Array | ArrayBuffer, filename: string): void {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** "Smith_Farm_4_Reports_2026_12_07.pdf" — same underscore rule as single reports. */
export function bundleFilename(name: string | null | undefined, count: number, when = new Date()): string {
  const slug = String(name || '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'Ground_Goat'
  const d = `${when.getFullYear()}_${String(when.getMonth() + 1).padStart(2, '0')}_${String(when.getDate()).padStart(2, '0')}`
  return count === 1 ? `${slug}_Report_${d}.pdf` : `${slug}_${count}_Reports_${d}.pdf`
}
