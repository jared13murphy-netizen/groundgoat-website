/**
 * A place's pop-up on the Explore map (owner-approved design 12/28): photo
 * with the distance on it, the kind's icon, name, "Kind · street, town" (no name: the kind once), then
 * Directions, Call and Site. With no photo the icon sits beside the name. Looks are in globals.css (.gg-place-popup). Text is always
 * set as text, never as HTML: it comes from public map data.
 */
import maplibregl from '@/lib/maplibre'
import { PLACE_CATS, PLACE_LABELS, PLACE_PIN_TOP, directionsUrl, milesBetween, placeAddressLine, placeLabelCase, placeTitleLines } from '@/lib/places'
import { phoneLabel, websiteHref } from '@/lib/firmWebsite'
import { usPhoneDigits } from '@/lib/usPhone'
import { fmtMiles } from '@/lib/numberFormat'
import { placePhoto } from './placePhoto'

const WIDTH = 300

/** Where the person is, only if they already allowed it: never asks. */
async function knownPosition(): Promise<{ lat: number; lng: number } | null> {
  try {
    const p = await navigator.permissions.query({ name: 'geolocation' })
    if (p.state !== 'granted') return null
    return await new Promise((resolve) => navigator.geolocation.getCurrentPosition(
      (r) => resolve({ lat: r.coords.latitude, lng: r.coords.longitude }), () => resolve(null),
      { maximumAge: 600_000, timeout: 8_000 },
    ))
  } catch { return null }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  e.className = className
  if (text) e.textContent = text
  return e
}

/** `fields` = the place's own (placesLayer.ts placeFields); `f` = its pin on the map. */
export function openPlacePopup(map: maplibregl.Map, f: maplibregl.MapGeoJSONFeature, fields: Record<string, any> = f.properties || {}): maplibregl.Popup {
  const p = fields
  const [x, y] = (f.geometry as GeoJSON.Point).coordinates as [number, number]
  const at = { lng: Number(p.lng) || x, lat: Number(p.lat) || y }
  const cat = PLACE_CATS.find((c) => c.cat === p.cat)
  const kind: string = placeLabelCase(p.type) || cat?.label || 'Place'
  const { name, sub: subText } = placeTitleLines(p.name, kind, placeAddressLine(p))

  const box = el('div', 'gg-pp')
  box.setAttribute('role', 'dialog')
  box.setAttribute('aria-label', name)

  const close = el('button', 'gg-pp-close', '×')
  close.type = 'button'
  close.setAttribute('aria-label', 'Close')
  const icon = el('div', 'gg-pp-icon')
  icon.style.background = cat?.color ?? '#6b7280'
  if (cat) {
    const glyph = el('img', '')
    glyph.src = `/map-icons/gg-poi-${cat.cat}.png`
    glyph.alt = ''
    icon.append(glyph)
  }

  const buttons = el('div', 'gg-pp-buttons')
  const link = (text: string, href: string, label: string, newTab: boolean, className = '') => {
    const a = el('a', className, text)
    a.href = href
    a.title = label
    a.setAttribute('aria-label', label)
    if (newTab) { a.target = '_blank'; a.rel = 'noopener noreferrer' }
    buttons.append(a)
  }
  link(PLACE_LABELS.directions, directionsUrl(at.lat, at.lng), `Directions to ${name}, opens Google Maps in a new tab`, true, 'gg-pp-main')
  const digits = usPhoneDigits(p.phone)
  if (digits) link(PLACE_LABELS.call, `tel:+1${digits}`, `Call ${phoneLabel(digits)}`, false)
  const site = websiteHref(p.website)
  if (site) link(PLACE_LABELS.site, site, `Site of ${name}, opens in a new tab`, true)

  const text = el('div', 'gg-pp-text')
  const sub = el('div', 'gg-pp-sub', subText)
  text.append(el('div', 'gg-pp-name', name), sub)
  const head = el('div', 'gg-pp-head')
  head.append(icon, text)
  box.append(close, head, buttons)

  const popup = new maplibregl.Popup({
    anchor: 'bottom', offset: PLACE_PIN_TOP + 2, closeButton: false, closeOnClick: true, maxWidth: `${WIDTH}px`, className: 'gg-place-popup',
  }).setLngLat([x, y]).setDOMContent(box).addTo(map)
  close.addEventListener('click', () => popup.remove())
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { popup.remove(); map.getCanvas().focus() } })

  // The pointer always sits at the bottom, so bring the card into view when
  // the place is near an edge (clear of the top bar and the zoom buttons).
  const fit = () => {
    const card = box.getBoundingClientRect(), view = map.getContainer().getBoundingClientRect()
    const dx = Math.min(0, card.left - view.left - 10) || Math.max(0, card.right - view.right + 56)
    const dy = Math.min(0, card.top - view.top - 80)
    if (dx || dy) map.panBy([dx, dy], { duration: 300 })
  }
  fit()

  // The photo band appears only once the picture has really loaded.
  void placePhoto({ ...at, name, cat: p.cat }).then(async (pic) => {
    if (!pic) return
    const img = el('img', 'gg-pp-photo')
    img.alt = pic.alt
    img.src = pic.url
    await img.decode()
    if (!popup.isOpen()) return
    box.classList.add('gg-pp-with-photo')
    box.prepend(img)
    fit()
  }).catch(() => { /* no photo: the card is complete without it */ })
  // On the photo as a pill, else at the end of the grey line (globals.css).
  void knownPosition().then((me) => {
    if (!me || !popup.isOpen()) return
    const away = `${fmtMiles(Math.max(milesBetween(me, at), 0.1))} mi`
    sub.append(el('span', 'gg-pp-away-text', subText ? ` · ${away}` : away))
    box.append(el('div', 'gg-pp-away', away))
  })
  return popup
}
