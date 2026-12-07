// Several reports from one press arrive as ONE PDF (owner 2026-12-07).
//
// A browser treats the second, third, fourth file a page saves as "Download
// multiple files" and asks Block / Allow. People miss that prompt (iPad
// Chrome hides it well) and get only the first report. One file never asks.
//
// Each report is still built by the server exactly as before; the finished
// PDFs are read here and their pages joined, in the order they were picked.
import fetchWithAuth from '@/lib/fetchWithAuth'
import { ensureReportAccess } from '@/lib/reportGate'
import type { ReportJobType } from '@/lib/reportJobs'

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
 *  hand back its PDF instead of saving it. A "too many building" answer is
 *  thrown with status 429 so the batch waits and tries again. */
export async function buildLandReportPdf(jobType: ReportJobType, params: Record<string, unknown>): Promise<PdfPart> {
  if (!(await ensureReportAccess())) throw new Error('Reports are part of Premium.')
  const create = await fetchWithAuth(`${API_URL}/api/reports/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ job_type: jobType, delivery: 'download', params }),
  })
  if (!create.ok) throw Object.assign(new Error(await detail(create, 'That report could not be started.')), { status: create.status })
  const jobId: string = (await create.json()).job_id
  claimed.add(jobId)
  const started = Date.now()
  let misses = 0
  while (Date.now() - started < 5 * 60 * 1000) {
    await pause(2500)
    let job: { status?: string; error?: string | null }
    try {
      const res = await fetchWithAuth(`${API_URL}/api/reports/jobs/${jobId}`)
      if (!res.ok) throw new Error(`status ${res.status}`)
      job = await res.json()
      misses = 0
    } catch (e) {
      // One slow or dropped check must not lose a report that is building.
      if (++misses >= 20) throw new Error('We lost touch with that report. Please try again.')
      continue
    }
    if (job.status === 'error') throw new Error(job.error || 'The report failed to build.')
    if (job.status !== 'done') continue
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetchWithAuth(`${API_URL}/api/reports/jobs/${jobId}/download`)
        if (!res.ok) throw new Error(`That report could not be downloaded (${res.status}).`)
        const m = /filename="?([^";]+)"?/i.exec(res.headers.get('content-disposition') || '')
        return { bytes: await res.arrayBuffer(), filename: m?.[1] || null }
      } catch (e) {
        if (attempt >= 3) throw e
        await pause(2000 * (attempt + 1))
      }
    }
  }
  throw new Error('The report is taking too long. Please try again.')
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
