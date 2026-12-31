'use client'

// The county detail's four summary tiles.
import FitText from '@/components/FitText'
import TileGrid from '@/components/TileGrid'

export default function CountyTiles({ sales, acres, volume, average, note }: {
  sales: string
  acres: string
  volume: string
  average: string
  /** "5 of 8 counted", or null. */
  note: string | null
}) {
  const tiles: [string, string, string][] = [
    [sales, 'Sales', 'text-white'],
    [acres, 'Acres Sold', 'text-gg-pink'],
    [volume, 'Total Volume', 'text-white'],
    [average, `Avg $/Acre${note ? ` · ${note}` : ''}`, 'text-white'],
  ]
  return (
    <TileGrid figures={tiles.map(([v]) => v)} pad={8} gap={12} className="[--across:2] sm:[--across:4]">
      {tiles.map(([v, label, color], i) => (
        <div key={i} className="bg-gg-gray-800 rounded-xl px-1 py-4 text-center">
          <FitText max={24} className={`!leading-8 font-bold ${color}`}>{v}</FitText>
          <div className="text-xs text-gg-gray-400 mt-1">{label}</div>
        </div>
      ))}
    </TileGrid>
  )
}
