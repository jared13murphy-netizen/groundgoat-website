// What the floating report cards say (12/30). Pure: the tracked reports in,
// the cards out. Two of a kind get a card each; more share one, so a dozen
// reports never cover the page.
import type { TrackedReport } from '@/lib/reportTracker'

export type CardKind = 'waiting' | 'saving' | 'ready' | 'failed'
export interface ReportCard { id: string; kind: CardKind; items: TrackedReport[]; title: string; text: string; spin: boolean }

const EACH_MAX = 2

export function reportName(r: TrackedReport): string {
  return r.name ? `${r.title} · ${r.name}` : r.title
}

/** `saving`: this page is fetching them now. `ended`: their file is gone. */
export function kindOf(r: TrackedReport, saving: ReadonlySet<string>, ended: ReadonlySet<string>): CardKind | null {
  if (r.status === 'failed' || ended.has(r.key)) return 'failed'
  if (r.status !== 'done') return 'waiting'
  if (r.delivery === 'email') return null   // shown once, as it goes (ReportJobsIndicator)
  if (saving.has(r.key)) return 'saving'
  return r.taken ? 'waiting' : 'ready'
}

export function reportCards(
  list: readonly TrackedReport[], saving: ReadonlySet<string>, ended: ReadonlySet<string>,
  errorText: (r: TrackedReport) => string,
): ReportCard[] {
  const of = (k: CardKind) => list.filter((r) => kindOf(r, saving, ended) === k)
  const out: ReportCard[] = []
  const add = (kind: CardKind, items: TrackedReport[], together: boolean, one: (r: TrackedReport) => string,
               title: (n: number) => string, all: () => string, spin: (r: TrackedReport[]) => boolean) => {
    if (!items.length) return
    if (items.length === 1 || !together) {
      for (const r of items) out.push({ id: r.key, kind, items: [r], title: reportName(r), text: one(r), spin: spin([r]) })
    } else out.push({ id: kind, kind, items, title: title(items.length), text: all(), spin: spin(items) })
  }

  const waiting = of('waiting')
  const n = (s: string) => waiting.filter((r) => r.status === s).length
  add('waiting', waiting, waiting.length > EACH_MAX,
    (r) => r.status === 'queued' ? 'Queued — you can keep browsing, it starts by itself when its turn comes.'
      : r.status === 'running' ? 'Building — you can keep browsing, this finishes on its own.'
      : 'Ready — being saved.',
    (c) => `${c} reports`,
    () => [[n('running'), 'building'], [n('queued'), 'queued'], [n('done'), 'ready']]
      .filter(([c]) => c).map(([c, w]) => `${c} ${w}`).join(' · ') + '. You can keep browsing, they finish on their own.',
    (items) => items.some((r) => r.status === 'running'))
  const saving_ = of('saving')
  add('saving', saving_, true, () => 'Your report is on its way. It will download by itself.', (c) => `${c} reports`,
    () => 'On their way. They will download by themselves, in one PDF.', () => true)
  add('ready', of('ready'), true, () => 'Ready.', (c) => `${c} reports`, () => 'Ready, in one PDF.', () => false)
  const failed = of('failed')
  add('failed', failed, failed.length > EACH_MAX, errorText, (c) => `${c} reports did not finish`,
    () => failed.map(reportName).join(', '), () => false)
  return out
}

/** The reports this page should save by itself now, each group as one file.
 *  One asked for on this page comes as soon as it is built. After a reload (or in another tab) those still
 *  to come are saved together, once the last one is built: the browser lets a
 *  page save one file unasked, not several. `active`: the person has clicked on
 *  this page since it loaded; without that a browser may block the file, so the
 *  card's Download button is what they get. One asked for on another device
 *  always waits for the button. */
export function toSaveNow(
  list: readonly TrackedReport[], tried: ReadonlySet<string>, active: boolean,
): { save: TrackedReport[][]; settled: string[] } {
  const downloads = list.filter((r) => r.delivery === 'download' && r.status !== 'failed' && !r.taken)
  const here = downloads.filter((r) => r.here && r.status === 'done' && !tried.has(r.key))
  const save = here.length ? [here] : []
  const later = downloads.filter((r) => !r.here && r.mine)
  const fresh = later.filter((r) => r.status === 'done' && !tried.has(r.key))
  if (!fresh.length || later.some((r) => r.status !== 'done')) return { save, settled: [] }
  if (!active) return { save, settled: fresh.map((r) => r.key) }
  return { save: [...save, later], settled: [] }
}
