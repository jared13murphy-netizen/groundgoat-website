'use client'

// The comp-report summary block every report surface renders (owner
// 2026-10-27): a TOTALS row (acres, tillable acres + %, sale dollars) above
// the AVERAGES, with the soil rating weighted by tillable acres and a
// "n of N rated" note. Numbers come from summarizeComps — the one helper —
// so the slide-out panel, the listing report pages, the PDF and the app all
// show the same figures for the same comps.

import { useMemo } from 'react'
import { summarizeComps, coverageNotes, soldOnly, type CompAverageInput } from '@/lib/compAverages'
import { formatAcres } from '@/lib/format'
import FitText from '@/components/FitText'
import TileGrid from '@/components/TileGrid'
import { fmtMoney, fmtPct, fmtRating as nfRating } from '@/lib/numberFormat'
import { isMissingValue } from '@/lib/missingValue'

export function fmtDollars(val?: number | null): string {
  if (!val) return '—'
  return fmtMoney(val)
}

/** " · 63%" — tillable share of the total acres, on the tile's label line so
 *  the value stays a single number and never wraps. */
function pct(v?: number | null): string {
  return v ? ` \u00B7 ${fmtPct(v)}` : ''
}

function fmtRating(val?: number | null): string {
  return nfRating(val)
}

/** The server's comp-report totals (POST /api/comparables/summary, via
 *  useServerCompTotals): `display` strings are printed verbatim. */
export interface ServerCompTotals {
  display?: Record<string, string> | null
  ratedCount?: number | null
  count?: number | null
}

interface Props {
  comps: CompAverageInput[]
  /** Server totals (owner 11/20): when this prop is passed (even while
   *  loading, display null) every tile prints the server's display string, or
   *  "—", and nothing is aggregated on the client. Omit it only for the
   *  tract-only listing report pages. */
  totals?: ServerCompTotals | null
  /** label for the soil rating tiles, e.g. "Avg PI" / "Avg Soil Rating" */
  soilLabel: string
  /** label for the $/soil tile, e.g. "Avg $/PI" */
  perSoilLabel: string
  /** 'panel' = dark slide-out tiles; 'page' = the /listings report pages */
  tone?: 'panel' | 'page'
  /** section heading; omit to render just the tiles */
  title?: string
}

export default function CompSummaryGrid({ comps, totals, soilLabel, perSoilLabel, tone = 'panel', title }: Props) {
  const serverMode = totals !== undefined
  const s = useMemo(() => summarizeComps(serverMode ? [] : comps), [comps, serverMode])
  const tile = tone === 'panel'
    ? 'bg-white/[0.03] rounded-xl p-3 border border-white/5'
    : 'bg-gg-gray-900 rounded-lg p-3'
  // Totals read differently from the averages (owner 2026-10-27): a pink
  // tinted surface and border, pink labels.
  const totalTile = 'bg-gg-pink/10 rounded-xl p-3 border border-gg-pink/30'
  const totalLabel = tone === 'panel' ? 'text-[10px] text-gg-pink/80 mt-0.5' : 'text-xs text-gg-pink/80 uppercase'
  const value = 'font-bold'
  const label = tone === 'panel' ? 'text-[10px] text-gg-gray-400 mt-0.5' : 'text-xs text-gray-400 uppercase'
  const maxPx = tone === 'panel' ? 18 : 20
  const rowLabel = 'text-[10px] font-semibold text-gg-gray-500 uppercase tracking-wider mb-1.5'
  // Server display strings win; a key the server did not send is "—".
  const sd = totals?.display ?? null
  const T = (key: string, fallback: string) => (serverMode ? (sd?.[key] || '—') : fallback)
  const nCountShown = soldOnly(comps).length // "N sales" (owner 12/31)
  const nRated = serverMode ? totals?.ratedCount ?? null : s.ratedCount
  const nCount = serverMode ? totals?.count ?? null : s.soldCount
  // Owner 12/4: each price figure says how many of the sales it covers
  // ("9 of 28 priced") when it does not cover them all. Server wording when
  // the server totals are shown, the same rule locally otherwise.
  const localNotes = useMemo(() => coverageNotes(s), [s])
  const N = (key: 'total_sale' | 'avg_ppa' | 'avg_ppta' | 'avg_ppsr') => {
    const t = serverMode ? (sd?.[`note_${key}`] || '') : localNotes[key]
    return t ? ` \u00B7 ${t}` : ''
  }
  const soilRated = nRated != null && nCount != null && nRated < nCount && nCount > 0 ? ` · ${nRated} of ${nCount} rated` : ''
  const tillPct = serverMode ? (sd?.pct_tillable && sd.pct_tillable !== '—' ? ` \u00B7 ${sd.pct_tillable}` : '') : pct(s.pctTillable)
  // [key, value, label, pink value] — tiles with no figure are dropped.
  type Tile = [string, string, string, boolean]
  const shown = (tiles: Tile[]) => tiles.filter(([, v]) => !isMissingValue(v))
  const totalTiles = shown([
    ['total_acres', T('total_acres', s.totalAcres ? formatAcres(s.totalAcres) : '—'), 'Total Acres', false],
    ['total_tillable', T('total_tillable', s.totalTillable ? formatAcres(s.totalTillable) : '—'), `Total Tillable${tillPct}`, false],
    ['total_sale', T('total_sale', fmtDollars(s.totalSale)), `Total Sales${N('total_sale')}`, true],
  ])
  const avgTiles = shown([
    ['avg_ppa', T('avg_ppa', fmtDollars(s.avgPricePerAcre)), `Avg $/Acre${N('avg_ppa')}`, true],
    ['avg_ppta', T('avg_ppta', fmtDollars(s.avgPricePerTillable)), `Avg $/Till Ac${N('avg_ppta')}`, true],
    ['avg_ppsr', T('avg_ppsr', fmtDollars(s.avgPricePerSoil)), `${perSoilLabel}${N('avg_ppsr')}`, true],
    ['avg_acres', T('avg_acres', s.avgAcres ? formatAcres(s.avgAcres) : '—'), 'Avg Acres', false],
    ['avg_till', T('avg_till', s.avgTillable ? formatAcres(s.avgTillable) : '—'), `Avg Tillable${tillPct}`, false],
  ])

  const soilShown = T('soil_rating', fmtRating(s.soilRating))

  // Nothing sold: no Totals or Averages at all, only the "0 sales" line.
  if (comps.length > 0 && nCountShown === 0) {
    return (
      <div data-testid="comp-summary">
        <h3 className="text-xs font-semibold text-gg-gray-400 uppercase tracking-wider">{title ? `${title} (0 sales)` : '0 sales'}</h3>
      </div>
    )
  }

  return (
    <div data-testid="comp-summary">
      {title && (
        <h3 className="text-xs font-semibold text-gg-gray-400 uppercase tracking-wider mb-3">
          {title}{comps.length > 0 ? ` (${nCountShown} sale${nCountShown !== 1 ? 's' : ''})` : ''}
        </h3>
      )}
      {/* Owner 12/26: a figure we don't have is not shown — no "Total Sales —"
          tile. The soil rating tile below always stays (dash included). */}
      {totalTiles.length > 0 && (
        <>
          <div className={`${rowLabel} text-gg-pink/80`}>Totals</div>
          <TileGrid figures={totalTiles.map(([, v]) => v)} pad={26} gap={8} className="[--across:3] mb-3">
            {totalTiles.map(([key, v, lbl, pink]) => (
              <div key={key} className={totalTile}>
                <FitText max={maxPx} className={pink ? `${value} text-gg-pink` : value}>{v}</FitText>
                <div className={totalLabel}>{lbl}</div>
              </div>
            ))}
          </TileGrid>
        </>
      )}
      <div className={rowLabel}>Averages</div>
      <TileGrid figures={[...avgTiles.map(([, v]) => v), soilShown]} pad={26} gap={8} className="[--across:3]">
        {avgTiles.map(([key, v, lbl, pink]) => (
          <div key={key} className={tile}>
            <FitText max={maxPx} className={pink ? `${value} text-gg-pink` : value}>{v}</FitText>
            <div className={label}>{lbl}</div>
          </div>
        ))}
        <div className={tile}>
          <FitText max={maxPx} className={value}>{soilShown}</FitText>
          <div className={label}>{soilLabel}{soilRated}</div>
        </div>
      </TileGrid>
    </div>
  )
}
