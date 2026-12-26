/**
 * Many reports from one press (owner 11/28): the Reports panel lets a person
 * tick several reports AND several pieces of ground, then Download or Email
 * once. This file is the pure part — which jobs that is, and how to work
 * through them without tripping the server's "4 reports building at once per
 * person" limit. No React, no fetch: ReportsPanel supplies the function that
 * actually builds one report.
 */

/** Reports that print the whole project in ONE file (not one per ground). */
export const WHOLE_PROJECT_KINDS: readonly string[] = ['aerial']

export interface BatchJob {
  kind: string
  /** The saved ground this job is for; null = the panel's own target (a parcel,
   *  a tract, one farm) or the whole project (Aerial Map). */
  groundId: string | null
  groundName: string | null
}

/**
 * The jobs one press makes, in a stable order: report by report in the order
 * the cards are shown, and within a report ground by ground in list order.
 *
 * - A project target: one job per ticked report per ticked ground, except
 *   whole-project reports (Aerial Map), which are one job however much ground
 *   is ticked.
 * - Any other target (parcel, tract, one farm): one job per ticked report.
 */
export function buildBatchJobs(opts: {
  isProject: boolean
  kindsInOrder: readonly string[]
  pickedKinds: ReadonlySet<string>
  grounds: readonly { id: string; name: string }[]
  pickedGroundIds: ReadonlySet<string>
}): BatchJob[] {
  const out: BatchJob[] = []
  for (const kind of opts.kindsInOrder) {
    if (!opts.pickedKinds.has(kind)) continue
    if (!opts.isProject || WHOLE_PROJECT_KINDS.includes(kind)) {
      out.push({ kind, groundId: null, groundName: null })
      continue
    }
    for (const g of opts.grounds) {
      if (opts.pickedGroundIds.has(g.id)) out.push({ kind, groundId: g.id, groundName: g.name })
    }
  }
  return out
}

/** Does this pick need ground chosen before it can be sent? */
export function needsGround(isProject: boolean, pickedKinds: ReadonlySet<string>): boolean {
  if (!isProject) return false
  return Array.from(pickedKinds).some((k) => !WHOLE_PROJECT_KINDS.includes(k))
}

export interface BatchResult { done: number; failed: { job: BatchJob; error: string }[] }

/** True for the server's "too many building, wait" answers. */
export function isBusyError(e: unknown): boolean {
  const m = String((e as any)?.message ?? e ?? '').toLowerCase()
  return (e as any)?.status === 429 || m.includes('reports building') || m.includes('too many reports')
    || m.includes('wait for one to finish')
}

/** Reports one person may have asked for and not yet built at once — the
 *  server's own limit of queued-or-building reports per person (owner 12/26:
 *  5, a person often makes 5 at once). A 6th is held quietly and asked again. */
export const REPORT_SLOTS = 5

/** What a job may hand back once its report is BUILT: the rest of its work
 *  (fetching the finished PDF). It runs on its own, outside the slot. */
export type JobTail = () => Promise<void>

/**
 * Work through the jobs, at most `concurrency` asked-for-and-not-built at a
 * time. A job the server turns away as "too many building" is held and asked
 * again after `waitMs` (up to `maxWaits` times) — it is a queue, not a
 * failure, and the person never sees it.
 *
 * Owner 12/26 ("5 reports took 3 minutes"): a slot is freed the moment the
 * report is built, not when its PDF has come down. `runOne` resolves when
 * the report is built and may return a tail (the download); the tail starts
 * at once on its own, is tried again on failure (up to `tailTries` times,
 * waiting 2 s, 4 s, 6 s…), and the batch waits for every tail before it
 * returns. One job failing never stops the rest. `onProgress` fires after
 * every job is fully finished with how many are finished of the total.
 */
export async function runBatch(
  jobs: readonly BatchJob[],
  runOne: (job: BatchJob) => Promise<void | JobTail>,
  opts: {
    concurrency?: number
    waitMs?: number
    maxWaits?: number
    tailTries?: number
    tailWaitMs?: number
    onProgress?: (finished: number, total: number, failed: number) => void
    sleep?: (ms: number) => Promise<void>
  } = {},
): Promise<BatchResult> {
  const concurrency = Math.max(1, opts.concurrency ?? REPORT_SLOTS)
  const waitMs = opts.waitMs ?? 2000
  const maxWaits = opts.maxWaits ?? 300
  const tailTries = Math.max(1, opts.tailTries ?? 4)
  const tailWaitMs = opts.tailWaitMs ?? 2000
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const result: BatchResult = { done: 0, failed: [] }
  const progress = () => opts.onProgress?.(result.done + result.failed.length, jobs.length, result.failed.length)
  const fail = (job: BatchJob, e: unknown) => { result.failed.push({ job, error: String((e as any)?.message ?? e ?? 'failed') }) }
  const tails: Promise<void>[] = []
  const runTail = async (job: BatchJob, tail: JobTail) => {
    for (let attempt = 1; ; attempt++) {
      try { await tail(); result.done++; break } catch (e) {
        if (attempt >= tailTries) { fail(job, e); break }
        await sleep(tailWaitMs * attempt)
      }
    }
    progress()
  }
  let next = 0
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++]
      let waits = 0
      for (;;) {
        try {
          const tail = await runOne(job)
          if (typeof tail === 'function') tails.push(runTail(job, tail))
          else { result.done++; progress() }
          break
        } catch (e) {
          if (isBusyError(e) && waits < maxWaits) { waits++; await sleep(waitMs); continue }
          fail(job, e); progress()
          break
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker))
  await Promise.all(tails)
  return result
}

/** "3 reports", "1 report". */
export function countLabel(n: number): string { return `${n} report${n === 1 ? '' : 's'}` }
