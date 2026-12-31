import { isMissingValue } from '@/lib/missingValue'

/** One stat cell of a report sale card. Owner 12/26: a figure we don't have
 *  shows nothing — no label, no dash. The empty cell keeps its grid slot so
 *  the columns still line up card to card. */
export default function StatCell({ label, value, valueClassName = '' }: {
  label: React.ReactNode
  value: string | null | undefined
  valueClassName?: string
}) {
  if (isMissingValue(value)) return <div />
  return (
    <div>
      <div className="text-[10px] text-gg-gray-500">{label}</div>
      <div className={`text-sm font-medium${valueClassName ? ` ${valueClassName}` : ''}`}>{value}</div>
    </div>
  )
}

/**
 * A comp row's figures. Each column is at least as wide as its own text and the
 * row wraps when they no longer fit, so columns can never overlap.
 */
export function StatRow({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap gap-x-2 gap-y-1 flex-1 min-w-0 whitespace-nowrap [&>*]:grow [&>*:empty]:basis-16">{children}</div>
}
