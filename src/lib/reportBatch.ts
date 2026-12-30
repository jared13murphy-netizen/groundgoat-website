/**
 * Many reports from one press (owner 11/28): the Reports panel lets a person
 * tick several reports AND several pieces of ground, then Download or Email
 * once. This file is the pure part — which jobs that is, and how to send
 * them and see each one through. No React, no fetch: ReportsPanel supplies the function that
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

/** Requests on the wire at once: how fast a long list is handed over, not how
 *  many reports may wait (the server takes them all and builds in turn). */
export const SEND_AT_ONCE = 6
/** Unbuilt reports whose state is checked at once, first asked first. The
 *  server builds one person's reports in the order they were asked for, a
 *  few at a time, so checking the whole list would be checks for nothing. */
export const WATCH_AT_ONCE = 5

/** A job's next step: seeing its report built, then fetching the PDF. */
export type JobStep = () => Promise<void | JobTail>
/** The last step, once the report is BUILT: fetching the finished PDF. */
export type JobTail = () => Promise<void>

/**
 * Hand every job to the server, then see each one through.
 *
 * 1. `runOne` asks for the report and resolves when the server has it. Every
 *    job is asked for straight away, never held until another is built: from
 *    here on a closed tab loses nothing that was asked for (owner 12/30).
 *    Nothing more to do (Email) = it resolves with nothing.
 * 2. The step it may hand back waits until that report is built. Steps run
 *    in list order, WATCH_AT_ONCE at a time.
 * 3. The tail the step may hand back (the download) runs on its own (owner
 *    12/26), tried again on failure (`tailTries` in all: 2 s, 4 s, 6 s…).
 *
 * One job failing never stops the rest. `onProgress` fires after every job is
 * fully finished with how many are finished of the total.
 */
export async function runBatch(
  jobs: readonly BatchJob[],
  runOne: (job: BatchJob) => Promise<void | JobStep>,
  opts: {
    tailTries?: number
    tailWaitMs?: number
    onProgress?: (finished: number, total: number, failed: number) => void
    sleep?: (ms: number) => Promise<void>
  } = {},
): Promise<BatchResult> {
  const tailTries = Math.max(1, opts.tailTries ?? 4)
  const tailWaitMs = opts.tailWaitMs ?? 2000
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const result: BatchResult = { done: 0, failed: [] }
  const progress = () => opts.onProgress?.(result.done + result.failed.length, jobs.length, result.failed.length)
  const finish = () => { result.done++; progress() }
  const fail = (job: BatchJob, e: unknown) => {
    result.failed.push({ job, error: String((e as any)?.message ?? e ?? 'failed') }); progress()
  }
  const runTail = async (job: BatchJob, tail: JobTail) => {
    for (let attempt = 1; ; attempt++) {
      try { await tail() } catch (e) {
        if (attempt >= tailTries) return fail(job, e)
        await sleep(tailWaitMs * attempt)
        continue
      }
      return finish()
    }
  }
  /** `fn` over the whole list in order, `n` at a time. */
  const inOrder = async (n: number, fn: (i: number) => Promise<void>) => {
    let next = 0
    const worker = async () => { while (next < jobs.length) await fn(next++) }
    await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, worker))
  }

  const sent: ((step: JobStep | null) => void)[] = []
  const steps = jobs.map((_, i) => new Promise<JobStep | null>((r) => { sent[i] = r }))
  const sending = inOrder(SEND_AT_ONCE, async (i) => {
    let step: void | JobStep
    try { step = await runOne(jobs[i]) } catch (e) { fail(jobs[i], e); sent[i](null); return }
    if (!step) finish()
    sent[i](step || null)
  })
  const tails: Promise<void>[] = []
  await inOrder(WATCH_AT_ONCE, async (i) => {
    const step = await steps[i]
    if (!step) return
    try {
      const tail = await step()
      if (tail) tails.push(runTail(jobs[i], tail))
      else finish()
    } catch (e) { fail(jobs[i], e) }
  })
  await sending
  await Promise.all(tails)
  return result
}

/** "3 reports", "1 report". */
export function countLabel(n: number): string { return `${n} report${n === 1 ? '' : 's'}` }
