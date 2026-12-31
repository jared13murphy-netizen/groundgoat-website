'use client'

// The search box on top of the Places panel (owner 12/30). While there is
// something in it, the places it found stand where the kinds are; choosing one
// hands it to the map. Rules: lib/placeSearch.ts.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Send } from 'lucide-react'
import fetchWithAuth from '@/lib/fetchWithAuth'
import { STILL_CONNECTING, askAgainIfBusy } from '@/lib/keepTrying'
import { PLACE_CATS, SEARCH_CATS } from '@/lib/places'
import {
  SEARCH_HINT, SEARCH_IDLE, SEARCH_MIN, createPlaceSearch, placeSearchPath, type PlaceQuery, type SearchHit, type SearchRow, type SearchState,
} from '@/lib/placeSearch'
import { GOAT_SEND_BUTTON, GOAT_SEND_IDLE } from '@/components/portal/goatSendButton'

const colorOf = (cat: string) => [...PLACE_CATS, ...SEARCH_CATS].find((c) => c.cat === cat)?.color
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

async function searchPlaces(q: PlaceQuery, signal: AbortSignal): Promise<SearchHit[]> {
  const res = askAgainIfBusy(await fetchWithAuth(`${API_URL}${placeSearchPath(q)}`, { signal }, 10_000, false))
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

export default function PlacesSearch({ origin, onPick, onAsk, children }: {
  /** Where to measure from, whatever is known right now. */
  origin: () => [number, number] | null
  onPick: (row: SearchRow) => void
  /** Something new is being searched for. */
  onAsk?: () => void
  /** The kinds: shown while nothing is searched for. */
  children: ReactNode
}) {
  const [text, setText] = useState('')
  const [found, setFound] = useState<SearchState>(SEARCH_IDLE)
  const originRef = useRef(origin)
  originRef.current = origin
  const onPickRef = useRef(onPick)
  onPickRef.current = onPick
  const [search] = useState(() => createPlaceSearch({ ask: searchPlaces, origin: () => originRef.current(), onChange: setFound, onBest: (row) => onPickRef.current(row) }))
  useEffect(() => () => search.stop(), [search])

  return (
    <div>
      <form role="search" onSubmit={(e) => { e.preventDefault(); onAsk?.(); search.submit(text) }}
            className="mb-4 flex items-center gap-2 rounded-full bg-white py-1.5 pl-5 pr-1.5">
        <input value={text} onChange={(e) => { setText(e.target.value); search.type(e.target.value); onAsk?.() }}
               placeholder="Search places or addresses" aria-label="Search places or addresses" enterKeyHint="search" autoComplete="off" spellCheck={false}
               className="gg-bare-input h-9 min-w-0 flex-1 bg-transparent text-sm text-[#111] outline-none placeholder-gray-500" />
        <button type="submit" aria-label="Search" disabled={text.trim().length < SEARCH_MIN} className={`${GOAT_SEND_BUTTON} ${GOAT_SEND_IDLE}`}>
          <Send size={15} />
        </button>
      </form>
      {found.waiting && <p role="status" className="mb-3 text-[13px] text-white/70">{STILL_CONNECTING}</p>}
      {found.unfound && <p role="status" className="mb-3 text-[13px] text-white/70">{SEARCH_HINT}</p>}
      {found.rows === null ? children : (
        <div data-testid="places-found" aria-live="polite">
          {found.rows.map((row) => (
            <button key={row.key} type="button" onClick={() => onPick(row)}
                    className="flex w-full items-center gap-3 rounded-xl px-1 py-2 text-left hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
              <span aria-hidden className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full"
                    style={{ background: colorOf(row.cat), boxShadow: 'inset 0 0 0 2px rgba(255,255,255,0.9)' }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/map-icons/gg-poi-${row.cat}.png`} alt="" width={22} height={22} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold text-white">{row.title}</span>
                {row.where && <span className="block truncate text-[12.5px] text-white/60">{row.where}</span>}
              </span>
              {row.distance && <span className="flex-shrink-0 text-[12.5px] text-white/60">{row.distance}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
