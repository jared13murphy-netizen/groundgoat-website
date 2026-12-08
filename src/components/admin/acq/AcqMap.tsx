'use client'

/**
 * County map for the auction company analysis.
 *   - counties shaded by acres (or auctions) sold by the chosen companies
 *   - one dot per tract, at the tract's own location, coloured by company
 *   - click a county for its month-by-month table; click a dot for the tract
 */
import React, { useEffect, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { TILE_URL, TILE_ATTRIBUTION, GLYPH_URL } from '@/components/map/mapConstants'
import { STATE_FIPS_TO_ABBR } from '@/data/stateFips'
import { attachEsriImagery, esriTransformRequest, imageryAttribution, imageryTileUrl } from '@/lib/esriImageryClient'
import { XRow, countyKey, normCounty, fmtDate, n1, usd0 } from './analysis'

export interface CountyPick { key: string; name: string; st: string }

interface Props {
  rows: XRow[]                     // rows already filtered to period + companies (sold and no-sale)
  colorOf: (entityId: string) => string
  labelOf: (entityId: string) => string
  metric: 'acres' | 'auctions'
  selected: CountyPick | null
  onCounty: (c: CountyPick | null) => void
  height?: number
}

const RAMP = ['#e8f1fb', '#bcd7f2', '#86b6e6', '#4d8fd3', '#2566b0', '#123f78']

export default function AcqMap({ rows, colorOf, labelOf, metric, selected, onCounty, height = 640 }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const geoKeys = useRef<Record<string, { id: string; name: string; st: string }>>({})
  const shaded = useRef<string[]>([])
  const selectedId = useRef<string | null>(null)
  const [ready, setReady] = useState(false)
  const [satellite, setSatellite] = useState(false)
  const [legend, setLegend] = useState<number[]>([])
  const cb = useRef({ onCounty, labelOf })
  cb.current = { onCounty, labelOf }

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
      let geo: any
      try { geo = await (await fetch('/data/us-counties.json')).json() } catch { return }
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

      map.on('click', (e) => {
        const dot = map.queryRenderedFeatures(e.point, { layers: ['dots'] })[0]
        if (dot) {
          const p: any = dot.properties
          const html = `<div style="font:12px/1.45 system-ui;color:#111827;min-width:210px">
            <div style="font-weight:700">${esc(p.company)}</div>
            <div>${esc(p.title)}${p.tn ? ' · ' + esc(p.tn) : ''}</div>
            <div style="color:#4b5563">${esc(p.county)} County, ${esc(p.st)} · ${fmtDate(p.d)}</div>
            <div style="margin-top:4px">${n1(+p.a)} acres${p.till !== '' ? ` · ${Math.round(+p.till * 100)}% tillable` : ''}</div>
            <div>${+p.s === 1 ? `<b>${usd0(+p.p)}/acre</b> · ${usd0(+p.sp)} total` : '<b>No sale</b>'}</div>
            ${p.r !== '' ? `<div>Soil rating ${p.r} (${esc(p.rt)})</div>` : ''}
            ${+p.g === 1 ? '' : '<div style="color:#b45309">Approximate location (no tract boundary on file)</div>'}
            <a href="/admin/listings/${esc(p.l)}" target="_blank" rel="noreferrer" style="color:#2563eb">Open the listing</a>
          </div>`
          new maplibregl.Popup({ maxWidth: '320px' }).setLngLat((dot.geometry as any).coordinates).setHTML(html).addTo(map)
          return
        }
        const c = map.queryRenderedFeatures(e.point, { layers: ['county-fill'] })[0]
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
    if (metric === 'acres') for (const r of sold) val[countyKey(r)] = (val[countyKey(r)] || 0) + (r.a || 0)
    else {
      const seen: Record<string, Set<string>> = {}
      for (const r of sold) (seen[countyKey(r)] ||= new Set()).add(r.l)
      for (const k in seen) val[k] = seen[k].size
    }
    for (const id of shaded.current) map.removeFeatureState({ source: 'counties', id }, 'v')
    shaded.current = []
    const vals = Object.values(val).sort((a, b) => a - b)
    const q = (p: number) => vals[Math.min(vals.length - 1, Math.floor(p * vals.length))] || 0
    // 5 steps at the 20/40/60/80/95th percentiles of the counties that have sales
    let stops = [q(0.2), q(0.4), q(0.6), q(0.8), q(0.95)].map(v => (metric === 'acres' ? Math.max(1, Math.round(v / 10) * 10) : Math.max(1, Math.round(v))))
    stops = stops.filter((v, i) => i === 0 || v > stops[i - 1])
    for (const k in val) {
      const g = geoKeys.current[k]
      if (!g) continue
      map.setFeatureState({ source: 'counties', id: g.id }, { v: val[k] })
      shaded.current.push(g.id)
    }
    const step: any[] = ['step', ['feature-state', 'v'], RAMP[0]]
    stops.forEach((s, i) => { step.push(s, RAMP[i + 1]) })
    map.setPaintProperty('county-fill', 'fill-color', ['case', ['==', ['feature-state', 'v'], null], '#ffffff', stops.length ? step : RAMP[2]] as any)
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
  }, [rows, metric, ready])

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
    map.setPaintProperty('county-fill', 'fill-opacity', satellite ? 0.28 : 0.9)
    map.setPaintProperty('county-label', 'text-color', satellite ? '#ffffff' : '#374151')
    map.setPaintProperty('county-label', 'text-halo-color', satellite ? '#000000' : '#ffffff')
    map.setPaintProperty('county-line', 'line-color', satellite ? '#ffffff' : '#9aa5b4')
  }, [satellite, ready])

  const unit = metric === 'acres' ? 'acres' : 'auctions'
  return (
    <div style={{ position: 'relative', height, borderRadius: 10, overflow: 'hidden', border: '1px solid #e5e7eb' }}>
      <div ref={box} style={{ position: 'absolute', inset: 0 }} />
      <button type="button" onClick={() => setSatellite(s => !s)}
        style={{ position: 'absolute', top: 10, left: 10, background: satellite ? '#111827' : '#E4E4E7', color: satellite ? '#fff' : '#111827', border: 0, borderRadius: 8, padding: '7px 12px', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' }}>
        {satellite ? 'Satellite on' : 'Satellite off'}
      </button>
      <div style={{ position: 'absolute', left: 10, bottom: 10, background: '#fff', borderRadius: 8, padding: '8px 10px', fontSize: 11.5, color: '#374151', boxShadow: '0 1px 4px rgba(0,0,0,.15)' }}>
        <div style={{ fontWeight: 700, marginBottom: 4 }}>County shading: {unit} sold</div>
        <div style={{ display: 'flex', gap: 2, alignItems: 'flex-end' }}>
          {[0, ...legend].map((v, i) => (
            <div key={i} style={{ textAlign: 'left' }}>
              <div style={{ width: 44, height: 10, background: RAMP[i] }} />
              <div>{i === 0 ? '1+' : `${v.toLocaleString()}+`}</div>
            </div>
          ))}
        </div>
        <div style={{ marginTop: 6 }}>● sold tract &nbsp; ○ no-sale tract &nbsp; faded = approximate spot</div>
      </div>
    </div>
  )
}

function esc(s: any): string {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string))
}
