// Report queue client. The backend moved PDF building off the web workers
// onto a dedicated report-worker fleet: POST creates a job and hands back
// its id — building happens in the background from there.
//
// FIRE-AND-FORGET BY DESIGN (owner, 2026-09-01: never trap the user on a
// "Building..." button). This resolves as soon as the job is CREATED, not
// when it finishes. Callers get back the raw create Response so their
// existing res.ok / res.json() / res.text() error handling keeps working
// unchanged — creation-time failures (403 not entitled, 400 no
// email on file, etc.) still surface right here. On success
// there is nothing left to await: ReportJobsIndicator (mounted in the root
// layout) owns the rest of the job's lifecycle — polling, the auto-download
// hand-off, and the "sent"/"downloaded" confirmation.
import { sendReportRequest } from '@/lib/reportSend'
import { trackReport } from '@/lib/reportTracker'
import { ensureReportAccess } from '@/lib/reportGate'

export type ReportJobType = 'comparables' | 'tract' | 'parcel' | 'parcel_by_point'
export const REPORT_JOB_TITLE: Record<ReportJobType, string> = {
  comparables: 'Comparables report', tract: 'Tract report', parcel: 'Parcel report', parcel_by_point: 'Parcel report',
}
export type ReportDelivery = 'download' | 'email'

export default async function reportJobEnqueue(
  jobType: ReportJobType,
  delivery: ReportDelivery,
  params: Record<string, unknown>,
): Promise<Response> {
  // Basic (owner 11/30): no job is created — the upgrade screen opens.
  // The 403 is only what the caller sees while the page changes.
  if (!(await ensureReportAccess())) {
    return new Response(JSON.stringify({ detail: { code: 'premium_required', message: 'Reports are part of Premium.' } }),
      { status: 403, headers: { 'Content-Type': 'application/json' } })
  }
  const createRes = await sendReportRequest('/api/reports/jobs', { job_type: jobType, delivery, params })
  if (createRes.ok) {
    // Followed from here on by the one poll behind the on-screen cards.
    const id = (await createRes.clone().json().catch(() => null))?.job_id
    if (id) void trackReport({ queue: 'job', id, title: REPORT_JOB_TITLE[jobType], delivery })
  }
  return createRes // caller's existing !res.ok path shows its own message
}
