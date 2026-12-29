'use client'

/**
 * County map for the auction company analysis.
 *   - counties shaded by acres (or auctions) sold by the chosen companies
 *   - one dot per tract, at the tract's own location, coloured by company
 *   - click a county for its month-by-month table; click a dot for the tract
 *   - bold state outlines and state names
 *   - market share: each state (or county) takes the colour of the ticked company that
 *     sold the most acres there, darker the bigger its share of ALL tracked auction acres
 */
import React, { useEffect, useRef, useState } from 'react'
import maplibregl from '@/lib/maplibre'
import 'maplibre-gl/dist/maplibre-gl.css'
import { TILE_URL, TILE_ATTRIBUTION, GLYPH_URL } from '@/components/map/mapConstants'
import { STATE_FIPS_TO_ABBR } from '@/data/stateFips'
import { attachEsriImagery, esriTransformRequest, imageryAttribution, imageryTileUrl } from '@/lib/esriImageryClient'
import { XRow, countyKey, normCounty } from './analysis'

export interface CountyPick { key: string; name: string; st: string }
export type MapShade = 'acres' | 'auctions' | 'none' | 'shareState' | 'shareCounty'

/** Depth of colour for a market share (0 to 1). */
export const SHARE_STEPS: { min: number; o: number; label: string }[] = [
  { min: 0, o: 0.22, label: 'under 10%' }, { min: 0.1, o: 0.42, label: '10–25%' }, { min: 0.25, o: 0.64, label: '25–50%' }, { min: 0.5, o: 0.88, label: '50%+' },
]
const shareOpacity = (share: number) => { let o = SHARE_STEPS[0].o; for (const x of SHARE_STEPS) if (share >= x.min) o = x.o; return o }

interface Props {
  rows: XRow[]                     // rows already filtered to period + companies (sold and no-sale)
  colorOf: (entityId: string) => string
  labelOf: (entityId: string) => string
  allRows: XRow[]                  // every company's rows in the period: the 100% that a market share is a share of
  metric: MapShade
  selected: CountyPick | null
  onCounty: (c: CountyPick | null) => void
  onDot: (listingId: string) => void   // a dot was clicked: open that auction
  onState: (st: string, name: string) => void   // a state was clicked while market share by state is showing
  focusListing?: string | null         // ring the tracts of the auction that is open
  height?: number
}

const RAMP = ['#e8f1fb', '#bcd7f2', '#86b6e6', '#4d8fd3', '#2566b0', '#123f78']

export default function AcqMap({ rows, allRows, colorOf, labelOf, metric, selected, onCounty, onDot, onState, focusListing, height = 640 }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const geoKeys = useRef<Record<string, { id: string; name: string; st: string }>>({})
  const shaded = useRef<string[]>([])
  const shadedStates = useRef<string[]>([])
  const stateFips = useRef<Record<string, string>>({})
  const stateNames = useRef<Record<string, string>>({})
  const selectedId = useRef<string | null>(null)
  const [ready, setReady] = useState(false)
  const [satellite, setSatellite] = useState(false)
  const [legend, setLegend] = useState<number[]>([])
  const cb = useRef({ onCounty, labelOf, onDot, onState, metric })
  cb.current = { onCounty, labelOf, onDot, onState, metric }

  useEffect(() => {
    if (!box.current) return
    let dead = false
    const map = new maplibregl.Map({
      transformRequest: esriTransformRequest,
      container: box.current,
      style: {
        version: 8,
        glyphs: GLYPH_URL,
        sources: {
          sat: { type: 'raster', tiles: [imageryTileUrl(TILE_URL)], tileSize: 256, attribution: imageryAttribution(TILE_ATTRIBUTION) },
        },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': '#f3f5f8' } },
          { id: 'sat', type: 'raster', source: 'sat', layout: { visibility: 'none' } },
        ],
      },
      center: [-93.5, 41.6], zoom: 5.1, maxZoom: 16, minZoom: 3,
    })
    attachEsriImagery(map as any, 'sat')
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')

    map.on('load', async () => {
      let geo: any, states: any
      try { [geo, states] = await Promise.all(['/data/us-counties.json', '/data/us-states.json'].map(async u => (await fetch(u)).json())) } catch { return }
      if (dead) return
      const keys: Record<string, { id: string; name: string; st: string }> = {}
      for (const f of geo.features) {
        const st = STATE_FIPS_TO_ABBR[f.properties.STATE]
        if (!st) continue
        keys[`${st}|${normCounty(f.properties.NAME)}`] = { id: f.properties.GEO_ID, name: f.properties.NAME, st }
        f.properties.ST = st
      }
      geoKeys.current = keys
      map.addSource('counties', { type: 'geojson', data: geo, promoteId: 'GEO_ID' })
      map.addLayer({
        id: 'county-fill', type: 'fill', source: 'counties',
        paint: { 'fill-color': '#ffffff', 'fill-opacity': 0.9 },
      })
      // States: a fill for market share, a bold outline, and one name per state.
      const labels: any[] = []
      for (const f of states.features) {
        const st = STATE_FIPS_TO_ABBR[f.properties.STATE]
        if (!st) continue
        f.properties.ST = st
        stateFips.current[st] = f.properties.STATE
        stateNames.current[st] = f.properties.NAME
        // label at the middle of the state's largest piece
        const polys: number[][][][] = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
        let best: number[] | null = null, bestArea = -1
        for (const poly of polys) {
          let x0 = 180, x1 = -180, y0 = 90, y1 = -90
          for (const [x, y] of poly[0]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
          const area = (x1 - x0) * (y1 - y0)
          if (area > bestArea) { bestArea = area; best = [(x0 + x1) / 2, (y0 + y1) / 2] }
        }
        if (best) labels.push({ type: 'Feature', geometry: { type: 'Point', coordinates: best }, properties: { NAME: f.properties.NAME, ST: st } })
      }
      map.addSource('states', { type: 'geojson', data: states, promoteId: 'STATE' })
      map.addSource('state-labels', { type: 'geojson', data: { type: 'FeatureCollection', features: labels } })
      map.addLayer({
        id: 'state-fill', type: 'fill', source: 'states',
        paint: { 'fill-color': ['to-color', ['coalesce', ['feature-state', 'c'], '#ffffff']] as any, 'fill-opacity': ['coalesce', ['feature-state', 'o'], 0] as any },
      })
      map.addLayer({
        id: 'county-line', type: 'line', source: 'counties',
        paint: { 'line-color': '#9aa5b4', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.2, 7, 0.6, 10, 1.2] },
      })
      map.addLayer({
        id: 'county-sel', type: 'line', source: 'counties',
        paint: { 'line-color': '#111827', 'line-width': ['case', ['boolean', ['feature-state', 'sel'], false], 3, 0] },
      })
      map.addLayer({
        id: 'county-label', type: 'symbol', source: 'counties', minzoom: 6.5,
        layout: { 'text-field': ['get', 'NAME'], 'text-font': ['Open Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 6.5, 9, 10, 13] },
        paint: { 'text-color': '#374151', 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 },
      })
      map.addLayer({
        id: 'state-line', type: 'line', source: 'states', layout: { 'line-join': 'round' },
        paint: { 'line-color': '#111827', 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 1.2, 5, 2.2, 8, 3.2, 12, 4.5] },
      })
      map.addSource('dots', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      map.addLayer({
        id: 'dots', type: 'circle', source: 'dots',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 2.2, 7, 4, 10, 6.5, 14, 9],
          'circle-color': ['case', ['==', ['get', 's'], 1], ['get', 'color'], '#ffffff'],
          'circle-stroke-color': ['case', ['==', ['get', 's'], 1], '#ffffff', ['get', 'color']],
          'circle-stroke-width': ['case', ['==', ['get', 's'], 1], 0.8, 2],
          'circle-opacity': ['case', ['==', ['get', 'g'], 1], 0.95, 0.55],
        },
      })

      map.addLayer({
        id: 'dots-focus', type: 'circle', source: 'dots', filter: ['==', ['get', 'l'], ''],
        paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 7, 10, 12, 14, 15], 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#111827', 'circle-stroke-width': 2.5 },
      })

      map.addLayer({
        id: 'state-label', type: 'symbol', source: 'state-labels',
        layout: {
          'text-field': ['step', ['zoom'], ['get', 'ST'], 4.6, ['get', 'NAME']] as any, 'text-font': ['Open Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 3, 11, 5, 15, 8, 22], 'text-transform': 'uppercase', 'text-letter-spacing': 0.12,
          'text-allow-overlap': true, 'text-ignore-placement': true,
        },
        paint: { 'text-color': '#111827', 'text-halo-color': '#ffffff', 'text-halo-width': 2.2, 'text-opacity': ['interpolate', ['linear'], ['zoom'], 7.5, 1, 9.5, 0.35] },
      })

      map.on('click', (e) => {
        const dot = map.queryRenderedFeatures(e.point, { layers: ['dots'] })[0]
        if (dot) { cb.current.onDot(String((dot.properties as any).l)); return }
        const c = map.queryRenderedFeatures(e.point, { layers: ['county-fill'] })[0]
        if (c && cb.current.metric === 'shareState') { cb.current.onState(c.properties!.ST, stateNames.current[c.properties!.ST] || c.properties!.ST); return }
        if (c) cb.current.onCounty({ key: `${c.properties!.ST}|${normCounty(c.properties!.NAME)}`, name: c.properties!.NAME, st: c.properties!.ST })
      })
      map.on('mousemove', (e) => {
        const hit = map.queryRenderedFeatures(e.point, { layers: ['dots', 'county-fill'] }).length > 0
        map.getCanvas().style.cursor = hit ? 'pointer' : ''
      })
      mapRef.current = map
      setReady(true)
    })
    return () => { dead = true; map.remove(); mapRef.current = null }
  }, [])

  // Shade counties + place dots whenever the rows or metric change.
  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    const sold = rows.filter(r => r.s === 1)
    const val: Record<string, number> = {}
    const share = metric === 'shareState' || metric === 'shareCounty'
    if (metric === 'acres') for (const r of sold) val[countyKey(r)] = (val[countyKey(r)] || 0) + (r.a || 0)
    else if (metric === 'auctions') {
      const seen: Record<string, Set<string>> = {}
      for (const r of sold) (seen[countyKey(r)] ||= new Set()).add(r.l)
      for (const k in seen) val[k] = seen[k].size
    }
    for (const id of shaded.current) map.removeFeatureState({ source: 'counties', id })
    for (const id of shadedStates.current) map.removeFeatureState({ source: 'states', id })
    shaded.current = []; shadedStates.current = []
    if (selectedId.current) map.setFeatureState({ source: 'counties', id: selectedId.current }, { sel: true })

    // Market share: leader among the ticked companies, as a share of every tracked company's acres.
    if (share) {
      const keyOf = (r: XRow) => (metric === 'shareState' ? r.st : countyKey(r))
      const total: Record<string, number> = {}
      for (const r of allRows) if (r.s === 1) total[keyOf(r)] = (total[keyOf(r)] || 0) + (r.a || 0)
      const by: Record<string, Record<string, number>> = {}
      for (const r of sold) { const g = (by[keyOf(r)] ||= {}); g[r.e] = (g[r.e] || 0) + (r.a || 0) }
      for (const k in by) {
        let lead = '', top = 0
        for (const e in by[k]) if (by[k][e] > top) { top = by[k][e]; lead = e }
        if (!lead || !total[k]) continue
        const st = { c: colorOf(lead), o: shareOpacity(top / total[k]) }
        if (metric === 'shareState') { const id = stateFips.current[k]; if (id) { map.setFeatureState({ source: 'states', id }, st); shadedStates.current.push(id) } }
        else { const g = geoKeys.current[k]; if (g) { map.setFeatureState({ source: 'counties', id: g.id }, st); shaded.current.push(g.id) } }
      }
    }
    const vals = Object.values(val).sort((a, b) => a - b)
    const q = (p: number) => vals[Math.min(vals.length - 1, Math.floor(p * vals.length))] || 0
    // 5 steps at the 20/40/60/80/95th percentiles of the counties that have sales
    let stops = [q(0.2), q(0.4), q(0.6), q(0.8), q(0.95)].map(v => (metric === 'acres' ? Math.max(1, Math.round(v / 10) * 10) : Math.max(1, Math.round(v)))) // num-ok: map legend bucket breakpoints (axis ticks)
    stops = stops.filter((v, i) => i === 0 || v > stops[i - 1])
    for (const k in val) {
      const g = geoKeys.current[k]
      if (!g) continue
      map.setFeatureState({ source: 'counties', id: g.id }, { v: val[k] })
      shaded.current.push(g.id)
    }
    const step: any[] = ['step', ['feature-state', 'v'], RAMP[0]]
    stops.forEach((s, i) => { step.push(s, RAMP[i + 1]) })
    const base = satellite ? 0.28 : 0.9
    map.setPaintProperty('county-fill', 'fill-color', (metric === 'shareCounty'
      ? ['case', ['==', ['feature-state', 'c'], null], '#ffffff', ['to-color', ['feature-state', 'c']]]
      : ['case', ['==', ['feature-state', 'v'], null], '#ffffff', stops.length ? step : RAMP[2]]) as any)
    map.setPaintProperty('county-fill', 'fill-opacity', (metric === 'shareCounty' ? ['coalesce', ['feature-state', 'o'], base] : base) as any)
    setLegend(stops)

    const feats = rows.filter(r => r.y != null && r.x != null).map(r => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [r.x as number, r.y as number] },
      properties: {
        l: r.l, s: r.s, g: r.g, color: colorOf(r.e), company: cb.current.labelOf(r.e), title: r.ti, tn: r.tn, county: r.co, st: r.st, d: r.d,
        a: r.a ?? 0, till: r.tillPct ?? '', p: r.p ?? 0, sp: r.sp ?? 0, r: r.r ?? '', rt: r.rt,
      },
    }))
    ;(map.getSource('dots') as maplibregl.GeoJSONSource).setData({ type: 'FeatureCollection', features: feats })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, allRows, metric, ready, satellite])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    if (selectedId.current) map.removeFeatureState({ source: 'counties', id: selectedId.current }, 'sel')
    const g = selected ? geoKeys.current[selected.key] : null
    selectedId.current = g ? g.id : null
    if (g) map.setFeatureState({ source: 'counties', id: g.id }, { sel: true })
  }, [selected, ready])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    map.setLayoutProperty('sat', 'visibility', satellite ? 'visible' : 'none')
    map.setPaintProperty('county-label', 'text-color', satellite ? '#ffffff' : '#374151')
    map.setPaintProperty('county-label', 'text-halo-color', satellite ? '#000000' : '#ffffff')
    map.setPaintProperty('county-line', 'line-color', satellite ? '#ffffff' : '#9aa5b4')
    map.setPaintProperty('state-line', 'line-color', satellite ? '#ffffff' : '#111827')
    map.setPaintProperty('state-label', 'text-color', satellite ? '#ffffff' : '#111827')
    map.setPaintProperty('state-label', 'text-halo-color', satellite ? '#000000' : '#ffffff')
  }, [satellite, ready])

  useEffect(() => {
    const map = mapRef.current
    if (!ready || !map) return
    map.setFilter('dots-focus', ['==', ['get', 'l'], focusListing || ''])
  }, [focusListing, ready])

  const unit = metric === 'acres' ? 'acres' : 'auctions'
  const share = metric === 'shareState' || metric === 'shareCounty'
  return (
    <div style={{ position: 'relative', height, borderRadius: 10, overflow: 'hidden', border: '1px solid #e5e7eb' }}>
      <div ref={box} style={{ position: 'absolute', inset: 0 }} />
      <button type="button" onClick={() => setSatellite(s => !s)}
        style={{ position: 'absolute', top: 10, left: 10, background: satellite ? '#111827' : '#E4E4E7', color: satellite ? '#fff' : '#111827', border: 0, borderRadius: 8, padding: '7px 12px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
        {satellite ? 'Satellite on' : 'Satellite off'}
      </button>
      <div style={{ position: 'absolute', left: 10, bottom: 10, background: '#fff', borderRadius: 8, padding: '8px 10px', fontSize: 11.5, color: '#374151', boxShadow: '0 1px 4px rgba(0,0,0,.15)' }}>
        {share && (
          <div style={{ maxWidth: 430 }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>Market share by {metric === 'shareState' ? 'state' : 'county'}</div>
            <div style={{ marginBottom: 5 }}>Colour = the ticked company that sold the most acres there. Darker = a bigger share of all tracked auction acres.{metric === 'shareState' ? ' Click a state for every company’s share.' : ''}</div>
            <div style={{ display: 'flex', gap: 2 }}>
              {SHARE_STEPS.map(x => <div key={x.label}><div style={{ width: 62, height: 10, background: '#111827', opacity: x.o }} /><div>{x.label}</div></div>)}
            </div>
          </div>
        )}
        {(metric === 'acres' || metric === 'auctions') && <div style={{ fontWeight: 700, marginBottom: 4 }}>County shading: {unit} sold</div>}
        <div style={{ display: metric === 'acres' || metric === 'auctions' ? 'flex' : 'none', gap: 2, alignItems: 'flex-end' }}>
          {[0, ...legend].map((v, i) => (
            <div key={i} style={{ textAlign: 'left' }}>
              <div style={{ width: 44, height: 10, background: RAMP[i] }} />
              <div>{i === 0 ? '1+' : `${v.toLocaleString()}+`}</div>{/* num-ok: map legend bucket breakpoints (axis ticks) */}
            </div>
          ))}
        </div>
        <div style={{ marginTop: 6 }}>Each dot is one sold tract, in its company&apos;s colour &nbsp;·&nbsp; ○ no sale &nbsp;·&nbsp; faded = approximate spot</div>
      </div>
    </div>
  )
}

