'use client'

// Places (owner 12/28): a grid of round icons, one choice at a time. On the
// website it is a My Maps screen, opened from Map Tools like Layers (owner
// 12/29); the app has its own button.
import type { ReactNode } from 'react'
import PlacesSearch from './PlacesSearch'
import type { SearchRow } from '@/lib/placeSearch'
import { EyeOff, Grip, createLucideIcon } from 'lucide-react'
import { PLACE_CATS, PLACE_GROUPS, PLACE_LABELS, PLACES_ATTRIBUTION, PLACES_NOTICE, type PlacesChoice } from '@/lib/places'

const PINK = '#F58CDE'
/** The Places icon (owner 12/28): two buildings, the shape of Ionicons
 *  "business-outline" (MIT) that the app uses, made as a lucide icon so it
 *  takes the same size and line weight as the other Map Tools tiles. */
export const PlacesIcon = createLucideIcon('two-buildings', [
  ['path', { d: 'M8.25 19.5v3M3.75 1.5h9a1.5 1.5 0 0 1 1.5 1.5v19.3125a.1875 .1875 0 0 1 -.1875 .1875H2.25V3a1.5 1.5 0 0 1 1.5 -1.5z', key: 'tall' }],
  ['path', { d: 'M15 9h5.25a1.5 1.5 0 0 1 1.5 1.5v12h-7.5V9.75a.75 .75 0 0 1 .75 -.75z', key: 'low' }],
  ['path', { d: 'M4.5 4.5v.01M4.5 8.25v.01M4.5 12v.01M4.5 15.75v.01M4.5 19.5v.01M8.25 4.5v.01M8.25 8.25v.01M8.25 12v.01M8.25 15.75v.01M12 4.5v.01M12 8.25v.01M12 12v.01M12 15.75v.01M12 19.5v.01M15.75 12v.01M15.75 15.75v.01M15.75 19.5v.01M18.75 12v.01M18.75 15.75v.01M18.75 19.5v.01', strokeWidth: '1.3', key: 'windows' }],
])

export default function PlacesPanel({ choice, onChoose, searchable, origin, onPick, onAsk }: {
  choice: PlacesChoice
  onChoose: (c: PlacesChoice) => void
  /** The server offers the search box. */
  searchable: boolean
  /** For the search box: where to measure from, and what to do with the place chosen. */
  origin: () => [number, number] | null
  onPick: (row: SearchRow) => void
  onAsk?: () => void
}) {
  const item = (key: PlacesChoice, label: string, color: string, icon: ReactNode, title?: string) => (
    <button key={key} type="button" aria-pressed={choice === key} title={title}
            onClick={() => onChoose(key)}
            className="flex flex-col items-center gap-1.5 rounded-xl py-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
      <span aria-hidden className="flex h-12 w-12 items-center justify-center rounded-full"
            style={{ background: color, boxShadow: choice === key ? `0 0 0 2px #000, 0 0 0 5px ${PINK}` : 'inset 0 0 0 2px rgba(255,255,255,0.9)' }}>
        {icon}
      </span>
      <span className="text-[12px] leading-tight text-white" style={{ fontWeight: choice === key ? 700 : 400 }}>{label}</span>
    </button>
  )

  const grid = (
    <div role="group" aria-label={PLACE_LABELS.tool} className="grid grid-cols-4 gap-x-2 gap-y-3">
      {item('all', PLACE_LABELS.all, PINK, <Grip size={26} strokeWidth={3} color="#000" />)}
      {PLACE_GROUPS.map((g) => {
        const c = PLACE_CATS.find((k) => k.group === g.key)!
        // eslint-disable-next-line @next/next/no-img-element
        return item(g.key, g.label, c.color, <img src={`/map-icons/gg-poi-${c.cat}.png`} alt="" width={26} height={26} />,
          'title' in g ? g.title : undefined)
      })}
      {choice !== 'none' && item('none', PLACE_LABELS.none, '#3f3f46', <EyeOff size={22} color="#fff" />)}
    </div>
  )

  return (
    <div data-testid="places-panel">
      {searchable ? <PlacesSearch origin={origin} onPick={onPick} onAsk={onAsk}>{grid}</PlacesSearch> : grid}
      <details className="mt-3 text-[10px] leading-snug text-white/60">
        <summary className="cursor-pointer">{PLACES_ATTRIBUTION.overture}, {PLACES_ATTRIBUTION.osm}</summary>
        <div className="mt-1">{PLACES_NOTICE}</div>
      </details>
    </div>
  )
}
