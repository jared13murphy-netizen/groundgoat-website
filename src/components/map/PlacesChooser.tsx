'use client'

// The category chips under the Show Places switch (owner 12/28): the same
// chip look as the year chips in the Layers panel, then the data credit.
import { PLACE_CATS, PLACE_GROUPS, PLACES_ATTRIBUTION, PLACES_NOTICE, type PlaceGroup } from '@/lib/places'

const PINK = '#F58CDE'

export default function PlacesChooser({ groups, onToggle }: {
  groups: Record<PlaceGroup, boolean>
  onToggle: (key: PlaceGroup) => void
}) {
  return (
    <div data-testid="places-chooser" style={{ padding: '2px 2px 8px' }}>
      <div role="group" aria-label="Kinds of places to show" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {PLACE_GROUPS.map((g) => {
          const on = groups[g.key]
          return (
            <button
              key={g.key}
              type="button"
              aria-pressed={on}
              title={'title' in g ? g.title : undefined}
              onClick={() => onToggle(g.key)}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 28, padding: '0 10px', borderRadius: 14,
                fontSize: 11, fontWeight: 600, cursor: 'pointer',
                background: on ? 'rgba(245,140,222,0.14)' : 'rgba(255,255,255,0.05)',
                border: `1px solid ${on ? PINK : 'rgba(255,255,255,0.15)'}`,
                color: on ? '#fff' : 'rgba(255,255,255,0.60)',
              }}
            >
              <span aria-hidden style={{
                width: 9, height: 9, borderRadius: '50%', flexShrink: 0, opacity: on ? 1 : 0.45,
                background: PLACE_CATS.find((c) => c.group === g.key)?.color,
              }} />
              {g.label}
            </button>
          )
        })}
      </div>
      <details style={{ marginTop: 8, color: 'rgba(255,255,255,0.55)', fontSize: 10, lineHeight: 1.4 }}>
        <summary style={{ cursor: 'pointer' }}>{PLACES_ATTRIBUTION.overture}, {PLACES_ATTRIBUTION.osm}</summary>
        <div style={{ marginTop: 4 }}>{PLACES_NOTICE}</div>
      </details>
    </div>
  )
}
