'use client'

/**
 * Engine test map (owner 12/1) — private to the owner's own accounts.
 *
 * Zoom anywhere on the aerial and compare TODAY's engine map (exactly what
 * Map It reads) with the candidate ENGINE FIX from the free test runs.
 * Nothing here writes anything. The backend answers 404 to every account
 * that is not the owner's, so this page shows nothing to anyone else.
 */
export const dynamic = 'force-dynamic'

import { useCallback, useEffect, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import fetchWithAuth from '@/lib/fetchWithAuth'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'
const TILE_URL = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
const MIN_ZOOM = 14.5
const CLASSES: [string, string, string][] = [
  ['tillable', 'Tillable', '#22c55e'], ['pasture', 'Pasture', '#f59e0b'], ['timber', 'Timber', '#ef4444'],
  ['water', 'Water', '#3b82f6'], ['waterway', 'Waterway', '#a855f7'],
]
const COLOR: any = ['match', ['get', 'cls'], ...CLASSES.flatMap(([k, , c]) => [k, c]), '#999']
type Layer = 'today' | 'fix'
type Cell = { state: string; tid: string; i: number; j: number }
const keyOf = (c: Cell) => `${c.state}/${c.tid}/${c.i}/${c.j}`

export default function EngineTestMap() {
  const box = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  // per layer: cell key -> features (null = nothing there)
  const cache = useRef<Record<Layer, Map<string, any[] | null>>>({ today: new Map(), fix: new Map() })
  const visible = useRef<string[]>([])
  const gen = useRef(0)
  const [show, setShow] = useState({ today: true, fix: false, shade: true })
  const [op, setOp] = useState(35)
  const [status, setStatus] = useState('')
  const [denied, setDenied] = useState(false)
  const [goto, setGoto] = useState('')
  const showRef = useRef(show); showRef.current = show

  const redraw = useCallback(() => {
    const map = mapRef.current; if (!map) return
    for (const layer of ['today', 'fix'] as Layer[]) {
      const feats: any[] = []
      for (const k of visible.current) {
        const f = cache.current[layer].get(k); if (f) feats.push(...f)
      }
      ;(map.getSource(layer) as maplibregl.GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: feats })
    }
  }, [])

  const loadView = useCallback(async () => {
    const map = mapRef.current; if (!map) return
    const my = ++gen.current
    if (map.getZoom() < MIN_ZOOM) { visible.current = []; redraw(); setStatus('Zoom in closer to see the land types.'); return }
    const b = map.getBounds()
    let cells: Cell[] = []
    try {
      const r = await fetchWithAuth(`${API_URL}/api/engine-test/cells?bbox=${b.getWest()},${b.getSouth()},${b.getEast()},${b.getNorth()}`)
      if (r.status === 404) { setDenied(true); return }
      if (!r.ok) throw new Error()
      const d = await r.json()
      if (d.too_many) { setStatus('Zoom in closer to see the land types.'); return }
      cells = d.cells
    } catch { if (my === gen.current) setStatus('The map did not answer. Move the map a little to try again.'); return }
    if (my !== gen.current) return
    visible.current = cells.map(keyOf)
    if (!cells.length) { redraw(); setStatus('No engine map here (outside the mapped states).'); return }
    const layers: Layer[] = (['today', 'fix'] as Layer[]).filter((l) => showRef.current[l])
    const todo: [Layer, Cell][] = []
    for (const l of layers) for (const c of cells) if (!cache.current[l].has(keyOf(c))) todo.push([l, c])
    redraw()
    let done = 0, failed = 0
    const total = todo.length
    if (total) setStatus(`Loading ${total} map pieces…`)
    let last = Date.now()
    const worker = async () => {
      while (todo.length) {
        const [l, c] = todo.shift()!
        try {
          const r = await fetchWithAuth(`${API_URL}/api/engine-test/cell/${c.state}/${c.tid}/${c.i}/${c.j}?layer=${l}`)
          if (r.status === 204) cache.current[l].set(keyOf(c), null)
          else if (r.ok) {
            const d = await r.json()
            // fills shade the ground; edges are the outlines without the
            // straight cut along each map piece's border (no seam lines)
            const f = (kind: string, m: any) => Object.entries(m || {}).filter(([, g]) => g)
              .map(([cls, g]) => ({ type: 'Feature', properties: { cls, kind }, geometry: g }))
            cache.current[l].set(keyOf(c), [...f('fill', d.fills), ...f('edge', d.edges)])
          } else failed++
        } catch { failed++ }
        done++
        if (my === gen.current && Date.now() - last > 400) { last = Date.now(); redraw(); setStatus(`Loading ${total - done} map pieces…`) }
      }
    }
    await Promise.all(Array.from({ length: 6 }, worker))
    // keep memory in check
    for (const l of ['today', 'fix'] as Layer[]) {
      const m = cache.current[l]
      while (m.size > 900) m.delete(m.keys().next().value as string)
    }
    if (my !== gen.current) return
    redraw()
    const fixHere = visible.current.some((k) => cache.current.fix.get(k))
    setStatus(failed ? `${failed} map pieces did not load. Move the map a little to try again.`
      : showRef.current.fix && !fixHere ? 'The engine fix has not been run in this area yet.' : '')
  }, [redraw])

  useEffect(() => {
    if (!box.current) return
    const map = new maplibregl.Map({
      container: box.current,
      style: {
        version: 8,
        sources: { aerial: { type: 'raster', tiles: [TILE_URL], tileSize: 256, maxzoom: 19, attribution: '© Esri, Maxar, Earthstar Geographics' } },
        layers: [{ id: 'aerial', type: 'raster', source: 'aerial' }],
      },
      center: [-91.19, 40.30], zoom: 15, maxZoom: 20, dragRotate: false, pitchWithRotate: false,
    })
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    map.on('load', () => {
      for (const l of ['today', 'fix'] as Layer[]) {
        map.addSource(l, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, tolerance: 0.2 })
        map.addLayer({ id: `${l}_fill`, type: 'fill', source: l, filter: ['==', ['get', 'kind'], 'fill'],
          paint: { 'fill-color': COLOR, 'fill-opacity': 0.35, 'fill-antialias': false } })
        map.addLayer({ id: `${l}_line`, type: 'line', source: l, filter: ['==', ['get', 'kind'], 'edge'],
          paint: { 'line-color': COLOR, 'line-width': 2, ...(l === 'fix' ? { 'line-dasharray': [2, 1] } : {}) } })
      }
      apply(); void loadView()
    })
    let t: any
    map.on('moveend', () => { clearTimeout(t); t = setTimeout(() => void loadView(), 250) })
    mapRef.current = map
    return () => { clearTimeout(t); map.remove(); mapRef.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const apply = useCallback(() => {
    const map = mapRef.current; if (!map || !map.getLayer('today_fill')) return
    const s = showRef.current
    for (const l of ['today', 'fix'] as Layer[]) {
      map.setLayoutProperty(`${l}_fill`, 'visibility', s[l] && s.shade ? 'visible' : 'none')
      map.setLayoutProperty(`${l}_line`, 'visibility', s[l] ? 'visible' : 'none')
      map.setPaintProperty(`${l}_fill`, 'fill-opacity', op / 100)
    }
  }, [op])
  useEffect(() => { apply() }, [op, apply])
  useEffect(() => { apply(); void loadView() }, [show]) // eslint-disable-line react-hooks/exhaustive-deps

  const jump = () => {
    const m = goto.match(/(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)/)
    if (!m) { setStatus('Type a location as latitude, longitude (for example 40.30, -91.19).'); return }
    let lat = parseFloat(m[1]), lng = parseFloat(m[2])
    if (Math.abs(lat) > 90) [lat, lng] = [lng, lat]
    mapRef.current?.jumpTo({ center: [lng, lat], zoom: 16 })
  }

  if (denied) return <div style={{ padding: 24 }}>Not found.</div>

  return (
    <div style={{ height: 'calc(100vh - 80px)', minHeight: 480, display: 'flex', fontFamily: 'Inter, system-ui, sans-serif' }}>
      <aside style={{ width: 280, padding: 16, background: '#fff', color: '#111', borderRight: '1px solid #e4e4e7',
                      display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto' }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 18 }}>Engine test map</div>
          <div style={{ fontSize: 13, color: '#555' }}>Only your account can open this. Zoom anywhere in the mapped states.</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <input id="goto" value={goto} onChange={(e) => setGoto(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && jump()}
            placeholder="Latitude, longitude"
            style={{ background: '#fff', color: '#000', border: '1px solid #d4d4d8', borderRadius: 8, padding: '8px 10px' }} />
          <button onClick={jump} style={{ background: '#E4E4E7', color: '#000', border: 0, borderRadius: 8, padding: '8px 12px', fontWeight: 600 }}>Go</button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14 }}>
          <label><input type="checkbox" checked={show.today} onChange={(e) => setShow({ ...show, today: e.target.checked })} /> Today&apos;s map</label>
          <label><input type="checkbox" checked={show.fix} onChange={(e) => setShow({ ...show, fix: e.target.checked })} /> Engine fix (dashed)</label>
          <label><input type="checkbox" checked={show.shade} onChange={(e) => setShow({ ...show, shade: e.target.checked })} /> Shade the land types</label>
          <input type="range" min={0} max={80} value={op} onChange={(e) => setOp(+e.target.value)} aria-label="Shading strength" />
        </div>
        <div style={{ display: 'grid', gap: 4, fontSize: 14 }}>
          {CLASSES.map(([k, l, c]) => (
            <div key={k}><span style={{ display: 'inline-block', width: 12, height: 12, borderRadius: 3, background: c, marginRight: 6 }} />{l}</div>
          ))}
        </div>
        {status && <div style={{ fontSize: 13, color: '#555' }}>{status}</div>}
      </aside>
      <div ref={box} style={{ flex: 1, minWidth: 0 }} />
    </div>
  )
}
