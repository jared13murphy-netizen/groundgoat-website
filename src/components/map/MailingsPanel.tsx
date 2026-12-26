'use client'

/**
 * Mailings (owner 12/4) — a paid mailing-list spreadsheet.
 *
 * Opened from the pink "Mailings" button in the top bar. The user clicks the
 * map (a parcel, a tract or bare ground — any click sets the center), picks
 * a radius and "owner has at least X acres inside the circle", and the circle on the map shows
 * exactly what will be counted. "Continue" asks the server; a popup
 * then shows the number of unique mailing addresses and the price, with one
 * Buy button. After payment the spreadsheet is emailed and can be downloaded.
 *
 * Filters are deliberately only these three (owner 12/4: "way too
 * complicated" otherwise): radius, minimum acres, leave out government /
 * utilities / churches.
 *
 * This component owns its own map click listener, cursor and circle layer;
 * ExploreMap only suspends its normal click handling while this is open.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import maplibregl from 'maplibre-gl'
import { Mail, Download, CheckCircle2, CreditCard } from 'lucide-react'
import fetchWithAuth from '@/lib/fetchWithAuth'
import { buyShownFor, sendSeen } from '@/lib/mailingsFunnel'
import { dismissIdFor, isDismissed, sendDismiss, wasClosed, forgetClosed } from '@/lib/mailingsDismiss'
import { openReportUpgrade } from '@/lib/reportGate'
import PopupCancel from '@/components/PopupCancel'
import { mailingsPinElement, MAIL_PIN_TIP_OFFSET } from './mailingsPin'
import { fmtCount, fmtMiles, roundHalfUp } from '@/lib/numberFormat'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'
const PINK = '#F58CDE'
const MAX_MILES = 45   // owner 12/7 (was 75); the server enforces the same limit
const SRC = 'gg-mailings-circle'
const FILL = 'gg-mailings-circle-fill'
const LINE = 'gg-mailings-circle-line'
// The center pin: pink, with the goat (owner 12/14). With anchor 'bottom'
// and MAIL_PIN_TIP_OFFSET the tip sits exactly on the clicked spot.
const R_MILES = 3958.7613


type Order = {
  id: string
  status: 'counting' | 'quoted' | 'paying' | 'paid' | 'failed' | 'too_big'
  /** Cancelled or closed unbought (the server remembers): never shown again. */
  dismissed?: boolean
  center: { lat: number; lng: number; label: string | null }
  radius_miles: number
  min_acres: number
  address_count: number | null
  progress_count?: number | null
  // v2: 'queued' = waiting for a free builder, 'building' = the builder has started
  phase?: 'queued' | 'building' | null
  unit_cents: number | null
  amount_cents: number | null
  free: boolean | null
  /** First 500 addresses are free per user (owner 12/10). */
  free_addresses?: number | null
  billable_addresses?: number | null
  free_remaining?: number | null
  free_allowance?: number | null
  price_changed?: boolean
  card: { brand: string | null; last4: string | null } | null
  error: string | null
  /** More than `limit` addresses (owner 12/10): nothing is counted; `radius`
   *  and `acres` are changes that fit, each with a real total. */
  too_big?: {
    limit: number
    proven?: boolean
    addresses: number | null
    radius: { radius_miles: number; min_acres: number; addresses: number } | null
    acres: { radius_miles: number; min_acres: number; addresses: number } | null
  } | null
  can_download: boolean
  checkout_url?: string
  client_secret?: string
  publishable_key?: string
}

/** The point `miles` from (lat, lng) on compass bearing `deg` → [lng, lat]. */
function ringPoint(lat: number, lng: number, miles: number, deg: number): [number, number] {
  const d = miles / R_MILES
  const la = (lat * Math.PI) / 180
  const lo = (lng * Math.PI) / 180
  const b = (deg * Math.PI) / 180
  const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b))
  const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2))
  return [(lo2 * 180) / Math.PI, (la2 * 180) / Math.PI]
}

/** Great-circle miles between two points. */
export function milesBetween(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 3958.7613, t = Math.PI / 180
  const a = Math.sin((lat2 - lat1) * t / 2) ** 2 +
    Math.cos(lat1 * t) * Math.cos(lat2 * t) * Math.sin((lng2 - lng1) * t / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)))
}

/** A dragged radius, kept inside what a list allows (whole tenths of a mile). */
export function dragMiles(raw: number, max = MAX_MILES) {
  if (!Number.isFinite(raw)) return 1
  return Math.min(max, Math.max(1, roundHalfUp(raw, 1) ?? 1))
}

/** A geodesic circle as a GeoJSON polygon (miles → 96 points). */
export function circlePolygon(lat: number, lng: number, miles: number) {
  const ring: [number, number][] = []
  for (let i = 0; i <= 96; i++) ring.push(ringPoint(lat, lng, miles, (i / 96) * 360))
  return { type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [ring] } }
}

/** The box that holds the whole circle: [[west, south], [east, north]]. */
export function circleBounds(lat: number, lng: number, miles: number): [[number, number], [number, number]] {
  const n = ringPoint(lat, lng, miles, 0), e = ringPoint(lat, lng, miles, 90)
  const so = ringPoint(lat, lng, miles, 180), w = ringPoint(lat, lng, miles, 270)
  return [[w[0], so[1]], [e[0], n[1]]]
}

const PLACEHOLDER = /^(n\/?a|not\s*available|not\s*provided|not\s*applicable|unavailable|unknown|none|null|nil|-+|\.+)$/i
const clean = (v: unknown) => {
  const str = (v == null ? '' : String(v)).trim()
  return !str || PLACEHOLDER.test(str) ? '' : str
}

const money = (cents: number) => '$' + (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) // num-ok: bill amount (cents)

// Drop ?mailing=…&paid=1 so a refresh does not bring the finished order back.
function clearUrl() {
  try {
    const u = new URL(window.location.href)
    u.searchParams.delete('mailing'); u.searchParams.delete('paid')
    window.history.replaceState(window.history.state, '', u.pathname + (u.search || '') + u.hash)
  } catch { /* no window */ }
}

const WAIT_SAYINGS = [
  'Releasing the goats…',
  'Chewing through the grass…',
  'Scouring the land…',
  'Rounding up the herd…',
  'Reading the plat book…',
]

export default function MailingsPanel({
  map, mapLoaded, onClose, resumeOrderId,
}: {
  map: maplibregl.Map | null
  mapLoaded: boolean
  onClose: () => void
  /** Back from the card page: the order to pick up again. */
  resumeOrderId?: string | null
}) {
  const [center, setCenter] = useState<{ lat: number; lng: number } | null>(null)
  const [miles, setMiles] = useState('10')
  const [acres, setAcres] = useState('40')
  const [skipGov, setSkipGov] = useState(true)
  const [order, setOrder] = useState<Order | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [shown, setShown] = useState(0)          // the animated count
  const [downloading, setDownloading] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)   // "did you download it?"
  const [pay, setPay] = useState<{ secret: string; key: string } | null>(null)   // card form in the popup
  const payBoxRef = useRef<HTMLDivElement | null>(null)
  const checkoutRef = useRef<{ destroy: () => void } | null>(null)
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pickingRef = useRef(true)
  const resizingRef = useRef(false)     // dragging the circle's edge
  const justResizedRef = useRef(false)  // swallow the click that ends a drag
  pickingRef.current = !order
  // The list on screen, for the close paths below (read at close time).
  const orderRef = useRef<Order | null>(null)
  orderRef.current = order
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const leavingToPayRef = useRef(false)    // heading to the card page: not a close
  // The parcel under the pin: owner, parcel ID, address.
  const [parcel, setParcel] = useState<{ owner: string; parcelId: string; address: string } | null>(null)
  const [parcelLoading, setParcelLoading] = useState(false)

  const milesNum = Number(miles)
  const milesOk = miles.trim() !== '' && Number.isFinite(milesNum) && milesNum > 0 && milesNum <= MAX_MILES
  const acresNum = Number(acres)
  const acresOk = acres.trim() !== '' && Number.isFinite(acresNum) && acresNum >= 1

  // Zoom so the whole circle shows, clear of the panel on the right.
  const fitCircle = useCallback((lat: number, lng: number, mi: number) => {
    if (!map || !(mi > 0) || mi > MAX_MILES) return
    try {
      const wide = map.getContainer().clientWidth > 760
      map.fitBounds(circleBounds(lat, lng, mi), {
        padding: { top: 90, bottom: 50, left: 50, right: wide ? 350 : 50 }, duration: 800, maxZoom: 16,
      })
    } catch { /* map busy: the circle is still drawn */ }
  }, [map])
  const milesRef = useRef(milesNum)
  milesRef.current = milesOk ? milesNum : 0

  // A bigger radius zooms out to show the new circle; a smaller one leaves
  // the camera alone (owner 12/7). Waits a moment so "7" → "75" is one move.
  const lastMilesRef = useRef(milesOk ? milesNum : 0)
  useEffect(() => {
    if (!milesOk) return
    const was = lastMilesRef.current
    const t = setTimeout(() => {
      lastMilesRef.current = milesNum
      if (center && pickingRef.current && milesNum > was && !resizingRef.current) fitCircle(center.lat, center.lng, milesNum)
    }, 350)
    return () => clearTimeout(t)
  }, [milesNum, milesOk]) // eslint-disable-line react-hooks/exhaustive-deps

  // The pink goat pin, tip exactly on the clicked spot.
  useEffect(() => {
    if (!map || !mapLoaded || !center) return
    const marker = new maplibregl.Marker({ element: mailingsPinElement('pin'), anchor: 'bottom', offset: MAIL_PIN_TIP_OFFSET, subpixelPositioning: true })
      .setLngLat([center.lng, center.lat]).addTo(map)
    const el = marker.getElement()
    el.setAttribute('role', 'img')
    el.setAttribute('aria-label', `Mailing list center at ${center.lat.toFixed(6)}, ${center.lng.toFixed(6)}`) // num-ok: map coordinates
    el.style.pointerEvents = 'none'   // a click on the pin still moves the center
    return () => { marker.remove() }
  }, [map, mapLoaded, center])

  // Who owns the parcel under the pin.
  const cLat = center?.lat, cLng = center?.lng
  useEffect(() => {
    setParcel(null)
    if (cLat == null || cLng == null) { setParcelLoading(false); return }
    let gone = false
    setParcelLoading(true)
    fetchWithAuth(`${API_URL}/api/regrid/parcel?lat=${cLat}&lng=${cLng}`)
      .then(r => (r.ok ? r.json() : null)).catch(() => null)
      .then(body => {
        if (gone) return
        const rec = body?.parcel
        if (rec) {
          const cityLine = [clean(rec.scity) || clean(rec.city),
            [clean(rec.state2) || clean(rec.state), clean(rec.szip5) || clean(rec.szip)].filter(Boolean).join(' ')]
            .filter(Boolean).join(', ')
          setParcel({
            owner: clean(rec.owner),
            parcelId: rec.parcelnumb == null ? '' : clean(rec.parcelnumb),
            address: [clean(rec.address), cityLine].filter(Boolean).join(', '),
          })
        }
        setParcelLoading(false)
      })
    return () => { gone = true }
  }, [cLat, cLng])

  // Click the map to set (or move) the center. Capture-phase is not needed:
  // ExploreMap suspends its own click handlers while Mailings is open.
  useEffect(() => {
    if (!map || !mapLoaded) return
    const onClick = (e: maplibregl.MapMouseEvent) => {
      if (!pickingRef.current) return
      if (justResizedRef.current) { justResizedRef.current = false; return }
      setCenter({ lat: e.lngLat.lat, lng: e.lngLat.lng })
      setErr('')
      fitCircle(e.lngLat.lat, e.lngLat.lng, milesRef.current)
    }
    map.on('click', onClick)
    const canvas = map.getCanvas()
    const prev = canvas.style.cursor
    canvas.style.cursor = 'crosshair'
    return () => { map.off('click', onClick); canvas.style.cursor = prev }
  }, [map, mapLoaded, fitCircle])

  // Drag the circle's edge to change the radius (owner 12/10), 1 to MAX_MILES.
  // Works with a mouse and with one finger; the map does not pan meanwhile.
  const centerRef = useRef(center)
  centerRef.current = center
  useEffect(() => {
    if (!map || !mapLoaded) return
    const canvas = map.getCanvas()
    const GRAB_PX = 12
    const onEdge = (e: any) => {
      const c = centerRef.current, mi = milesRef.current
      if (!c || !pickingRef.current || !(mi > 0) || !e?.point || !e?.lngLat) return false
      const cp = map.project([c.lng, c.lat])
      const px = Math.hypot(e.point.x - cp.x, e.point.y - cp.y)
      const here = milesBetween(c.lat, c.lng, e.lngLat.lat, e.lngLat.lng)
      if (!(here > 0) || !(px > 0)) return false
      return Math.abs(px - px * (mi / here)) <= GRAB_PX
    }
    // Two-way arrows pointing in and out of the circle at that spot.
    const arrows = (e: any) => {
      const c = centerRef.current
      if (!c || !e?.point) return 'ew-resize'
      const cp = map.project([c.lng, c.lat])
      const dx = e.point.x - cp.x, dy = e.point.y - cp.y
      const a = Math.abs(Math.atan2(dy, dx) * 180 / Math.PI)      // 0 = right, 180 = left
      if (a < 22.5 || a > 157.5) return 'ew-resize'
      if (a > 67.5 && a < 112.5) return 'ns-resize'
      return dx * dy > 0 ? 'nwse-resize' : 'nesw-resize'
    }
    const setFrom = (e: any) => {
      const c = centerRef.current
      if (!c || !e?.lngLat) return
      setMiles(String(dragMiles(milesBetween(c.lat, c.lng, e.lngLat.lat, e.lngLat.lng))))
      setErr('')
    }
    const start = (e: any) => {
      if (e?.originalEvent?.touches && e.originalEvent.touches.length !== 1) return
      if (!onEdge(e)) return
      e.preventDefault()                 // this drag resizes; it does not pan the map
      resizingRef.current = true
      canvas.style.cursor = arrows(e)
    }
    const move = (e: any) => {
      if (resizingRef.current) { setFrom(e); canvas.style.cursor = arrows(e); return }
      if (!e?.originalEvent?.touches) canvas.style.cursor = onEdge(e) ? arrows(e) : 'crosshair'
    }
    const end = (e: any) => {
      if (!resizingRef.current) return
      resizingRef.current = false
      canvas.style.cursor = 'crosshair'
      const isTouch = !!e?.originalEvent?.changedTouches
      if (!isTouch) { justResizedRef.current = true; setTimeout(() => { justResizedRef.current = false }, 300) }
      const c = centerRef.current
      if (c) setTimeout(() => fitCircle(c.lat, c.lng, milesRef.current), 60)
    }
    map.on('mousedown', start); map.on('mousemove', move); map.on('mouseup', end)
    map.on('touchstart', start); map.on('touchmove', move); map.on('touchend', end); map.on('touchcancel', end)
    return () => {
      map.off('mousedown', start); map.off('mousemove', move); map.off('mouseup', end)
      map.off('touchstart', start); map.off('touchmove', move); map.off('touchend', end); map.off('touchcancel', end)
      resizingRef.current = false
    }
  }, [map, mapLoaded, fitCircle])

  // The circle: exactly the area that will be counted.
  useEffect(() => {
    if (!map || !mapLoaded) return
    const data: any = center && milesOk
      ? { type: 'FeatureCollection', features: [circlePolygon(center.lat, center.lng, milesNum)] }
      : { type: 'FeatureCollection', features: [] }
    try {
      const src = map.getSource(SRC) as any
      if (src) src.setData(data)
      else {
        map.addSource(SRC, { type: 'geojson', data })
        map.addLayer({ id: FILL, type: 'fill', source: SRC, paint: { 'fill-color': PINK, 'fill-opacity': 0.14 } })
        map.addLayer({ id: LINE, type: 'line', source: SRC, paint: { 'line-color': PINK, 'line-width': 2.5 } })
      }
    } catch { /* style swapping: the next change redraws it */ }
  }, [map, mapLoaded, center, milesOk, milesNum])

  // The border's dashes march around the circle (owner picked this 12/7).
  const hasCircle = !!center && milesOk
  useEffect(() => {
    if (!map || !mapLoaded || !hasCircle) return
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      try { map.setPaintProperty(LINE, 'line-dasharray', [2, 2]) } catch { /* next change */ }
      return
    }
    const dashes = [[0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5], [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0],
      [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5], [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5]]
    const t0 = performance.now()
    let raf = 0, step = -1
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const i = Math.floor(((now - t0) / 1000) * 18) % dashes.length // num-ok: animation frame
      if (i === step) return
      step = i
      try { map.setPaintProperty(LINE, 'line-dasharray', dashes[i]) } catch { /* style swapping: next frame */ }
    }
    raf = requestAnimationFrame(frame)
    return () => { cancelAnimationFrame(raf) }
  }, [map, mapLoaded, hasCircle])

  // Stop polling only when the panel itself goes away. (This used to sit in
  // the map cleanup below, which also runs when the map finishes loading —
  // that killed the poll on the page you land on after paying, so it sat on
  // "Finishing your payment…" forever.)
  useEffect(() => () => { if (pollRef.current) clearTimeout(pollRef.current) }, [])

  useEffect(() => () => {
    if (!map) return
    try {
      if (map.getLayer(LINE)) map.removeLayer(LINE)
      if (map.getLayer(FILL)) map.removeLayer(FILL)
      if (map.getSource(SRC)) map.removeSource(SRC)
    } catch { /* map already gone */ }
  }, [map])

  const poll = useCallback((id: string, n = 0, back = false) => {
    pollRef.current = setTimeout(async () => {
      try {
        const r = await fetchWithAuth(`${API_URL}/api/mailings/${id}${back ? '?back=1' : ''}`)
        if (!r.ok) throw new Error(String(r.status))
        const o: Order = await r.json()
        // A paid list whose file is already cleared: nothing left to show.
        if (o.status === 'paid' && !o.can_download) { clearUrl(); setOrder(null); return }
        // Cancelled or closed before (here or on another device): stay closed.
        if (isDismissed(o)) { clearUrl(); setOrder(null); onCloseRef.current(); return }
        setOrder(o)
        if (o.status === 'counting' || (o.status === 'paying' && n < 40)) poll(id, n + 1)
      } catch {
        if (n < 200) poll(id, n + 1)
        else setErr("We couldn't reach the server. Try again.")
      }
    }, n < 60 ? 700 : 2000)
  }, [])

  // Back from the card page.
  useEffect(() => {
    if (!resumeOrderId) return
    // Closed in this page already: a stale ?mailing= must not bring it back.
    if (wasClosed(resumeOrderId)) { clearUrl(); return }
    setOrder({ id: resumeOrderId, status: 'paying' } as Order)
    // No paid=1 means they backed out of the card page: return to the quote.
    const paid = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('paid') === '1'
    // The link has done its job: drop it from the address so a remembered tab
    // or a back/forward restore cannot open this quote again.
    clearUrl()
    poll(resumeOrderId, 0, !paid)
  }, [resumeOrderId, poll])

  // Restore the circle for a resumed order.
  useEffect(() => {
    if (order?.center && !center) {
      setCenter({ lat: order.center.lat, lng: order.center.lng })
      if (order.radius_miles) setMiles(String(order.radius_miles))
    }
  }, [order, center])

  // The big number runs up toward the latest count the server has reported
  // while it is still counting, then settles on the final number.
  const target = order?.status === 'quoted' ? order.address_count || 0
    : order?.status === 'counting' ? order.progress_count || 0 : 0
  const targetRef = useRef(0)
  targetRef.current = target
  const live = order?.status === 'counting' || order?.status === 'quoted'
  useEffect(() => {
    if (!live) { setShown(0); return }
    const t = setInterval(() => {
      setShown(cur => {
        const goal = targetRef.current
        if (cur === goal) return cur
        if (cur > goal) return goal
        return cur + Math.max(1, Math.ceil((goal - cur) * 0.12))
      })
    }, 40)
    return () => clearInterval(t)
  }, [live])

  const count = async (ov?: { miles: number; acres: number }) => {
    const milesNum = ov ? ov.miles : Number(miles)
    const acresNum = ov ? ov.acres : Number(acres)
    if (!center) { setErr('Click the map to pick the center of your list.'); return }
    if (!milesOk) { setErr(`Enter a radius from 1 to ${MAX_MILES} miles.`); return }
    if (!acresOk) { setErr('The smallest owner size is 1 acre. Enter 1 or more.'); return }
    setErr(''); setBusy(true)
    try {
      const r = await fetchWithAuth(`${API_URL}/api/mailings/quote`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lat: center.lat, lng: center.lng, radius_miles: milesNum, min_acres: acresNum, exclude_gov: skipGov }),
      })
      if (r.status === 403) {
        // Mailings is for Premium and Management Firm plans (owner 12/10).
        const j = await r.json().catch(() => null)
        setErr(typeof j?.detail === 'string' ? j.detail : 'Mailings is part of the Premium and Management Firm plans.')
        openReportUpgrade()
        return
      }
      if (r.status === 429 || r.status === 422) {
        // Too many counts at once, or a value the server refused: say why.
        const j = await r.json().catch(() => null)
        setErr(typeof j?.detail === 'string' ? j.detail : "We couldn't start the count. Try again.")
        return
      }
      if (!r.ok) throw new Error(String(r.status))
      const o = await r.json()
      forgetClosed(o.id)   // the same list asked for again is open again
      setOrder({ ...o, center: { ...center, label: null }, radius_miles: milesNum, min_acres: acresNum } as Order)
      poll(o.id)
    } catch {
      setErr("We couldn't start the count. Try again.")
    } finally { setBusy(false) }
  }

  const buy = async (newCard = false) => {
    if (!order) return
    setBusy(true); setErr('')
    try {
      const r = await fetchWithAuth(`${API_URL}/api/mailings/${order.id}/buy`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ new_card: newCard }),
      })
      const o = await r.json().catch(() => null)
      if (!r.ok || !o) throw new Error(o?.detail || String(r.status))
      if (o.price_changed) {
        // Free addresses went to another list since this one was counted:
        // show the new price and let them press Buy again. Nothing was charged.
        setOrder(o); setErr('The price changed because your free addresses were used on another list.'); return
      }
      if (o.client_secret && o.publishable_key) { setOrder(o); setPay({ secret: o.client_secret, key: o.publishable_key }); return }
      if (o.checkout_url) { leavingToPayRef.current = true; window.location.href = o.checkout_url; return }
      setOrder(o)
    } catch (e: any) {
      setErr(typeof e?.message === 'string' && e.message.length > 3 && !/^\d+$/.test(e.message) ? e.message : "The payment didn't go through. Try again.")
    } finally { setBusy(false) }
  }

  const download = async () => {
    if (!order) return
    setDownloading(true); setErr('')
    try {
      const r = await fetchWithAuth(`${API_URL}/api/mailings/${order.id}/download?link=1`)
      if (!r.ok) {
        const j = await r.json().catch(() => null)
        throw new Error(j?.detail || 'x')
      }
      if ((r.headers.get('Content-Type') || '').includes('application/json')) {
        // Mailings v2: a 60-second private link to exactly the paid file.
        // The file comes down as an attachment, so the page stays put.
        const j = await r.json().catch(() => null)
        if (!j?.url) throw new Error('x')
        const a = document.createElement('a')
        a.href = j.url; a.rel = 'noopener noreferrer'
        document.body.appendChild(a); a.click(); a.remove()
        return
      }
      const blob = await r.blob()
      const cd = r.headers.get('Content-Disposition') || ''
      const name = /filename="([^"]+)"/.exec(cd)?.[1] || 'ground-goat-mailing-list.xlsx'
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
    } catch (e: any) {
      setErr(e?.message && e.message !== 'x' ? e.message : "The download didn't start. It was also emailed to you.")
    } finally { setDownloading(false) }
  }

  // The card form, inside our popup. When Stripe says it is done, wait for
  // the server to see the payment, then show the download.
  const orderId = order?.id
  useEffect(() => {
    if (!pay || !orderId) return
    let gone = false
    ;(async () => {
      try {
        const { loadStripe } = await import('@stripe/stripe-js')
        const stripe = await loadStripe(pay.key)
        if (!stripe || gone) return
        const co = await stripe.initEmbeddedCheckout({
          clientSecret: pay.secret,
          onComplete: () => {
            checkoutRef.current?.destroy(); checkoutRef.current = null
            setPay(null); poll(orderId)
          },
        })
        if (gone) { co.destroy(); return }
        checkoutRef.current = co
        if (payBoxRef.current) co.mount(payBoxRef.current)
      } catch {
        if (!gone) { setPay(null); setErr("The payment form didn't load. Try again."); poll(orderId, 0, true) }
      }
    })()
    return () => { gone = true; checkoutRef.current?.destroy(); checkoutRef.current = null }
  }, [pay, orderId, poll])

  // Cancel on the card form: back to the count and price.
  const cancelPay = () => {
    if (!order) return
    setPay(null); setErr('')
    setOrder({ ...order, status: 'quoted' })   // straight back to the price, no "finishing" flash
    if (pollRef.current) clearTimeout(pollRef.current)
    poll(order.id, 0, true)
  }

  // "Yes, I downloaded it": our copy of the spreadsheet is cleared for good.
  const finish = async () => {
    if (!order) return
    setBusy(true); setErr('')
    try {
      const r = await fetchWithAuth(`${API_URL}/api/mailings/${order.id}/done`, { method: 'POST' })
      if (!r.ok) throw new Error(String(r.status))
      clearUrl(); setConfirmClose(false); setOrder(null); onClose()
    } catch {
      setErr("We couldn't finish that. Try again.")
    } finally { setBusy(false) }
  }

  // Cancel / Close / outside tap / leaving: the list is finished for good.
  // Tells the server (same on every device) and drops ?mailing= from the
  // address bar. A list that was bought or is being paid is never touched.
  const dismissCurrent = useCallback(() => {
    if (leavingToPayRef.current) return
    const id = dismissIdFor(orderRef.current)
    if (!id) return
    sendDismiss(fetchWithAuth, API_URL, id)
    clearUrl()
  }, [])

  const backToEdit = () => { dismissCurrent(); if (pollRef.current) clearTimeout(pollRef.current); setOrder(null); setErr('') }
  const closePanel = () => { dismissCurrent(); onClose() }

  // Leaving the page, or the panel going away by any route (top-bar
  // button, another tab): same as Cancel. On pagehide in EVERY case, also
  // when the page is frozen in the back-forward cache. If the page comes
  // back from that cache, the sheet is closed and the state reset.
  useEffect(() => {
    const leave = () => dismissCurrent()
    const back = (e: PageTransitionEvent) => {
      if (!e.persisted) return
      if (leavingToPayRef.current) { leavingToPayRef.current = false; return }   // came back from the card page
      if (pollRef.current) clearTimeout(pollRef.current)
      clearUrl(); setOrder(null); setPay(null); setErr(''); onCloseRef.current()
    }
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', back)
    return () => { window.removeEventListener('pagehide', leave); window.removeEventListener('pageshow', back); dismissCurrent() }
  }, [dismissCurrent])

  const inputStyle: React.CSSProperties = {
    background: '#fff', color: '#111', border: 'none', borderRadius: 8, height: 34, width: 84,
    textAlign: 'center', fontSize: 14, fontFamily: 'inherit',
  }
  const pinkBtn: React.CSSProperties = {
    background: PINK, color: '#111', border: 'none', borderRadius: 12, height: 44, width: '100%',
    fontSize: 15, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  }
  const row: React.CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, margin: '10px 0' }

  const n = order?.address_count || 0
  const popup = order || null

  // Funnel (12/21): the panel opened (once per open) and the priced Buy
  // button shown (once per list). Fire-and-forget.
  useEffect(() => { sendSeen(fetchWithAuth, API_URL, 'screen-opened') }, [])
  const buyShownRef = useRef<Set<string>>(new Set())
  const buyShownId = buyShownFor(order)
  useEffect(() => {
    if (!buyShownId || buyShownRef.current.has(buyShownId)) return
    buyShownRef.current.add(buyShownId)
    sendSeen(fetchWithAuth, API_URL, 'buy-shown', { order_id: buyShownId })
  }, [buyShownId])
  // Paid count: what the server says; if an older answer lacks it, work it
  // out from the price so the free line can never be missing or wrong.
  const unitC = order?.unit_cents || 0
  const billN = Math.max(0, Math.min(n, order?.billable_addresses ?? (unitC > 0 ? Math.round((order?.amount_cents || 0) / unitC) : n)))
  const freeN = Math.max(0, order?.free_addresses ?? (n - billN))
  const counting = order?.status === 'counting'
  // Owner 12/10: until the first addresses come in, the top line cycles
  // through light sayings so the wait never looks stuck.
  const warming = counting && !(order?.progress_count && order.progress_count > 0)
  const [sayIdx, setSayIdx] = useState(0)
  // A list still waiting for a free builder after a few seconds (busy
  // moment): say so plainly instead of cycling sayings. Never "failed" —
  // the server only fails a list it knows cannot finish.
  const [queuedAt, setQueuedAt] = useState<number | null>(null)
  useEffect(() => {
    if (counting && order?.phase === 'queued') setQueuedAt(t => t ?? Date.now())
    else setQueuedAt(null)
  }, [counting, order?.phase])
  const longQueue = warming && queuedAt !== null && Date.now() - queuedAt > 8000
  useEffect(() => {
    if (!warming) return
    setSayIdx(Math.floor(Math.random() * WAIT_SAYINGS.length))
    const t = setInterval(() => setSayIdx(i => (i + 1) % WAIT_SAYINGS.length), 2200)
    return () => clearInterval(t)
  }, [warming])

  return (
    <>
      {/* The side panel. Marked as a right panel (owner 12/23: nothing covers
          a button) so the Goat Search bar centres itself left of it instead of
          sitting over Continue, and the top bar keeps clear of it. */}
      <div data-testid="mailings-panel" data-gg-right-panel="" style={{
        position: 'absolute', top: 64, right: 12, zIndex: 600, width: 300, background: '#141414',
        color: '#fff', borderRadius: 16, padding: 16, boxShadow: '0 8px 24px rgba(0,0,0,0.45)', fontSize: 13,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 17, fontWeight: 600 }}>
          <Mail size={18} color={PINK} /> Mailing list
        </div>
        <div style={{ color: '#A1A1AA', margin: '6px 0 4px', lineHeight: 1.45 }}>
          {center
            ? (order?.center?.label || 'Center set. Click the map to move it, or drag the edge of the circle to resize it.')
            : 'Click a parcel, a tract or any spot on the map to pick the center of your list.'}
        </div>
        {center && (
          <div data-testid="mailings-parcel" style={{ background: '#1F1F1F', borderRadius: 12, padding: '10px 12px', margin: '8px 0 4px', lineHeight: 1.5 }}>
            {parcelLoading ? (
              <div style={{ color: '#A1A1AA' }}>Looking up this parcel…</div>
            ) : parcel ? (
              <>
                {/* Owner 12/26: a line we have no value for is not shown (no "Not listed"). */}
                {parcel.owner && <div><span style={{ color: '#A1A1AA' }}>Owner: </span>{parcel.owner}</div>}
                {parcel.parcelId && <div><span style={{ color: '#A1A1AA' }}>Parcel ID: </span>{parcel.parcelId}</div>}
                {parcel.address && <div><span style={{ color: '#A1A1AA' }}>Address: </span>{parcel.address}</div>}
              </>
            ) : (
              <div style={{ color: '#A1A1AA' }}>No parcel found at this spot.</div>
            )}
            <div><span style={{ color: '#A1A1AA' }}>Pin: </span>
              <span data-testid="mailings-latlng" style={{ fontVariantNumeric: 'tabular-nums' }}>{center.lat.toFixed(6)}, {center.lng.toFixed(6)}{/* num-ok: map coordinates */}</span>
            </div>
          </div>
        )}
        <div style={row}>
          <span>Radius (miles, up to {MAX_MILES})</span>
          <input data-testid="mailings-miles" style={inputStyle} inputMode="decimal" value={miles}
                 onChange={e => { setMiles(e.target.value.replace(/[^0-9.]/g, '')); setErr('') }} disabled={!!order} />
        </div>
        <div style={row}>
          <span>Owner has at least this many acres inside the circle</span>
          <input data-testid="mailings-acres" style={inputStyle} inputMode="decimal" value={acres}
                 onChange={e => { setAcres(e.target.value.replace(/[^0-9.]/g, '')); setErr('') }} disabled={!!order} />
        </div>
        <label style={{ ...row, cursor: 'pointer', color: '#D4D4D8' }}>
          <span>Leave out government, utilities, churches</span>
          <input type="checkbox" checked={skipGov} onChange={e => setSkipGov(e.target.checked)} disabled={!!order}
                 style={{ width: 18, height: 18, accentColor: PINK }} />
        </label>
        <div role="alert" style={{ color: '#FCA5A5', minHeight: 18, margin: '4px 0' }}>{!popup ? err : ''}</div>
        <button type="button" data-testid="mailings-count" style={{ ...pinkBtn, opacity: busy || order ? 0.7 : 1 }} disabled={busy || !!order} onClick={() => count()}>
          Continue
        </button>
        <PopupCancel onClick={closePanel} label="Close" />
      </div>

      {/* Count + price, then the download */}
      {popup && (
        <div data-testid="mailings-backdrop" onClick={e => { if (e.target === e.currentTarget && !busy && ['quoted', 'counting', 'failed', 'too_big'].includes(popup.status)) backToEdit() }}
             style={{ position: 'absolute', inset: 0, zIndex: 700, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div data-testid="mailings-popup" style={{ background: '#141414', color: '#fff', borderRadius: 20, padding: '22px 20px 10px', width: pay ? 'min(460px, 94vw)' : 320, maxHeight: '92vh', overflowY: 'auto', textAlign: 'center', boxShadow: '0 12px 32px rgba(0,0,0,0.5)' }}>
            {popup.status === 'failed' && (
              <>
                <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 8 }}>That didn&rsquo;t work</div>
                <div style={{ color: '#D4D4D8', fontSize: 14, lineHeight: 1.5 }}>{popup.error || "We couldn't count that area. Try again."}</div>
                <PopupCancel onClick={backToEdit} label="Close" />
              </>
            )}
            {popup.status === 'too_big' && (
              // Old orders only: lists have no size limit (owner 12/10).
              <>
                <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 8 }}>Count this circle again</div>
                <PopupCancel onClick={backToEdit} label="Close" />
              </>
            )}
            {counting && (
              <>
                {/* Pulses so it is plain the count is still running (owner 12/7). */}
                <style>{`@keyframes ggMailPulse{0%,100%{opacity:1}50%{opacity:.35}}
                  @media (prefers-reduced-motion: reduce){.gg-mail-pulse{animation:none!important}}`}</style>
                <div className="gg-mail-pulse" data-testid="mailings-counting" style={{ color: '#fff', fontSize: 14, fontWeight: 600, animation: 'ggMailPulse 1.2s ease-in-out infinite' }}>{longQueue ? 'Building your list…' : warming ? WAIT_SAYINGS[sayIdx % WAIT_SAYINGS.length] : 'Counting mailing addresses…'}</div>
                <div data-testid="mailings-n" style={{ fontSize: 44, fontWeight: 700, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums' }}>{fmtCount(shown)}</div>
                <div style={{ color: '#A1A1AA', fontSize: 13 }}>
                  within {fmtMiles(popup.radius_miles)} miles{popup.min_acres > 0 ? `, owners with ${popup.min_acres}+ acres inside the circle` : ''}
                </div>
                <div style={{ background: '#1F1F1F', borderRadius: 12, padding: 12, margin: '14px 0', textAlign: 'left', fontSize: 13 }}>
                  <div style={{ color: '#D4D4D8', lineHeight: 1.5 }}>
                    {popup.free_remaining === 0
                      ? <>{popup.unit_cents != null ? money(popup.unit_cents) : '…'} per address.</>
                      : <>Your first 500 addresses are free. After that, {popup.unit_cents != null ? money(popup.unit_cents) : '…'} per address.</>}
                  </div>
                </div>
                <PopupCancel onClick={backToEdit} />
              </>
            )}
            {popup.status === 'quoted' && n === 0 && (
              <>
                <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 8 }}>No addresses found</div>
                <div style={{ color: '#D4D4D8', fontSize: 14, lineHeight: 1.5 }}>No owners matched inside that circle. Try a bigger radius or fewer acres.</div>
                <PopupCancel onClick={backToEdit} label="Close" />
              </>
            )}
            {popup.status === 'quoted' && n > 0 && (
              <>
                <div style={{ color: '#A1A1AA', fontSize: 13 }}>Unique mailing addresses</div>
                <div data-testid="mailings-n" style={{ fontSize: 44, fontWeight: 700, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums' }}>{fmtCount(shown)}</div>
                <div style={{ color: '#A1A1AA', fontSize: 13 }}>
                  within {fmtMiles(popup.radius_miles)} miles{popup.min_acres > 0 ? `, owners with ${popup.min_acres}+ acres inside the circle` : ''}
                </div>
                <div style={{ background: '#1F1F1F', borderRadius: 12, padding: 12, margin: '14px 0', textAlign: 'left', fontSize: 13 }}>
                  {freeN > 0 && (
                    <div data-testid="mailings-free-line" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <span style={{ color: '#FFFFFF', fontWeight: 600 }}>
                        {fmtCount(freeN)} free
                        <span style={{ color: '#A1A1AA', fontWeight: 400 }}> (from your first 500)</span>
                      </span>
                      <span style={{ color: '#FFFFFF', fontWeight: 600 }}>{money(0)}</span>
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: '#A1A1AA' }}>{fmtCount(billN)} × {money(popup.unit_cents || 0)}</span>
                    <span data-testid="mailings-total" style={{ fontSize: 19, fontWeight: 700 }}>{popup.free ? 'Free' : money(popup.amount_cents || 0)}</span>
                  </div>
                  {!popup.free && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
                      <span style={{ color: '#A1A1AA', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <CreditCard size={14} />
                        {popup.card?.last4 ? `${(popup.card.brand || 'Card').replace(/^./, c => c.toUpperCase())} ending ${popup.card.last4}` : 'Pay by card'}
                      </span>
                      {popup.card?.last4 && (
                        <button type="button" onClick={() => buy(true)} disabled={busy}
                                style={{ background: 'none', border: 'none', color: PINK, cursor: 'pointer', fontSize: 13, fontFamily: 'inherit', padding: 0 }}>
                          Use a different card
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div role="alert" style={{ color: '#FCA5A5', minHeight: 16, fontSize: 13, marginBottom: 4 }}>{err}</div>
                <button type="button" data-testid="mailings-buy" style={{ ...pinkBtn, opacity: busy ? 0.7 : 1 }} disabled={busy} onClick={() => buy(false)}>
                  {busy ? 'Working…' : popup.free ? 'Get my list' : `Buy for ${money(popup.amount_cents || 0)}`}
                </button>
                <PopupCancel onClick={backToEdit} disabled={busy} />
              </>
            )}
            {popup.status === 'paying' && pay && (
              <>
                <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 10 }}>
                  {fmtCount(n)} addresses · {money(popup.amount_cents || 0)}
                </div>
                {/* Only the card form scrolls; Cancel below it is always on screen. */}
                <div style={{ maxHeight: 'calc(92vh - 150px)', overflowY: 'auto', borderRadius: 12 }}>
                  <div ref={payBoxRef} data-testid="mailings-pay" style={{ background: '#fff', borderRadius: 12, overflow: 'hidden', minHeight: 320, textAlign: 'left' }} />
                </div>
                <PopupCancel onClick={cancelPay} />
              </>
            )}
            {popup.status === 'paying' && !pay && (
              <>
                <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 8 }}>Finishing your payment…</div>
                <div style={{ color: '#D4D4D8', fontSize: 14, lineHeight: 1.5 }}>This takes a few seconds.</div>
                <PopupCancel onClick={backToEdit} label="Close" />
              </>
            )}
            {popup.status === 'paid' && confirmClose && (
              <>
                <div style={{ fontSize: 18, fontWeight: 600, margin: '4px 0 8px' }}>Did you download your spreadsheet?</div>
                <div style={{ color: '#D4D4D8', fontSize: 14, lineHeight: 1.5, marginBottom: 14 }}>
                  Once you say yes, it is removed and can&rsquo;t be downloaded again.
                </div>
                <div role="alert" style={{ color: '#FCA5A5', minHeight: 16, fontSize: 13, marginBottom: 4 }}>{err}</div>
                <button type="button" data-testid="mailings-confirm-yes" style={{ ...pinkBtn, opacity: busy ? 0.7 : 1 }} disabled={busy} onClick={finish}>
                  {busy ? 'Working…' : 'Yes, I downloaded it'}
                </button>
                <PopupCancel onClick={() => { setConfirmClose(false); setErr('') }} disabled={busy} label="No, go back" />
              </>
            )}
            {popup.status === 'paid' && !confirmClose && (
              <>
                <CheckCircle2 size={30} color={PINK} style={{ margin: '0 auto' }} />
                <div style={{ fontSize: 18, fontWeight: 600, margin: '8px 0 4px' }}>Your mailing list is ready</div>
                <div style={{ color: '#A1A1AA', fontSize: 13, marginBottom: 14 }}>
                  {fmtCount(n)} addresses{popup.free ? '' : ` · ${money(popup.amount_cents || 0)} paid`}
                </div>
                <button type="button" data-testid="mailings-download" style={{ ...pinkBtn, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: downloading ? 0.7 : 1 }}
                        disabled={downloading} onClick={download}>
                  <Download size={17} /> {downloading ? 'Downloading…' : 'Download spreadsheet'}
                </button>
                <div style={{ color: '#A1A1AA', fontSize: 12, margin: '10px 0 0' }}>It was also emailed to you.</div>
                <div role="alert" style={{ color: '#FCA5A5', minHeight: 16, fontSize: 13 }}>{err}</div>
                <PopupCancel onClick={() => { setErr(''); setConfirmClose(true) }} label="Close" />
              </>
            )}
          </div>
        </div>
      )}

      {!center && !order && (
        <div role="status" style={{
          position: 'absolute', top: 104, left: '50%', transform: 'translateX(-50%)', zIndex: 500,
          background: 'rgba(0,0,0,0.75)', color: '#fff', fontSize: 12, fontWeight: 500, padding: '8px 14px',
          borderRadius: 999, pointerEvents: 'none', whiteSpace: 'nowrap',
        }}>
          Click the map to pick the center of your mailing list
        </div>
      )}
    </>
  )
}
