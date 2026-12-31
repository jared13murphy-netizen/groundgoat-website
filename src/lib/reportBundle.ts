// Several reports from one press arrive as ONE PDF (owner 2026-12-07).
//
// A browser treats the second, third, fourth file a page saves as "Download
// multiple files" and asks Block / Allow. People miss that prompt (iPad
// Chrome hides it well) and get only the first report. One file never asks.
//
// Each report is still built by the server exactly as before; the finished
// PDFs are read here and their pages joined, in the order they were picked.
import { ensureReportAccess } from '@/lib/reportGate'
import { REPORT_JOB_TITLE, type ReportJobType } from '@/lib/reportJobs'
import { sendReportRequest } from '@/lib/reportSend'
import { trackReport } from '@/lib/reportTracker'

export interface PdfPart { bytes: ArrayBuffer; filename: string | null }

async function detail(res: Response, fallback: string): Promise<string> {
  try {
    const b = await res.json()
    const d = b?.detail
    return typeof d === 'string' ? d : d?.message || fallback
  } catch { return fallback }
}

/** Ask for one land report (parcel / auction tract) that the caller saves
 *  itself; resolves with its key once the server has it in its queue. */
export async function queueLandReportJob(jobType: ReportJobType, params: Record<string, unknown>): Promise<string> {
  if (!(await ensureReportAccess())) throw new Error('Reports are part of Premium.')
  const create = await sendReportRequest('/api/reports/jobs', { job_type: jobType, delivery: 'download', params })
  if (!create.ok) throw Object.assign(new Error(await detail(create, 'That report could not be started.')), { status: create.status })
  const id: string = (await create.json()).job_id
  return trackReport({ queue: 'job', id, title: REPORT_JOB_TITLE[jobType], delivery: 'download', claim: true })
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
