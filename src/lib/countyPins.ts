/**
 * Count circles <-> pins on a FILTERED Explore map (owner 12/28: "7" in
 * Apache County AZ, click, empty map).
 *
 * With a filter on: count circles below zoom 9, sale dots and tract pins from
 * 9. A circle click frames that county's matching sales; when they only fit
 * on screen below 9 the county is OPENED: its own dots and pins draw there in
 * place of its circle, every other county keeps its circle. Zooming out past
 * the landing closes it. Nothing below 9 ever loads more than the one county.
 *
 * With no filter, and in Mailings, none of this applies (owner 11/12: pins
 * wait for the parcel labels). Same rules in the app: src/utils/countyPins.js.
 * Import-free: `node src/lib/countyPins.test.mts`.
 */
export const CIRCLES_STOP_ZOOM = 9
/** Closest a circle click zooms in (as the county filter does). */
export const COUNTY_CLICK_MAX_ZOOM = 11
/** Zooming out this much past the landing zoom closes the county. */
const ZOOM_OUT_ROOM = 0.5

/** The county drawn as pins below zoom 9; `from` is its lowest zoom. */
export interface OpenedCounty { state: string; county: string; name: string; from: number; tractIds: string[] }

export interface PointLike { lat?: unknown; lng?: unknown }
export interface PinBox { south: number; north: number; west: number; east: number }

/** The box around every point; null when there is none. */
export function pointsBox(points: PointLike[]): PinBox | null {
  let b: PinBox | null = null
  for (const p of points || []) {
    if (p?.lat == null || p?.lng == null) continue
    const lat = Number(p.lat), lng = Number(p.lng)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue
    b = b
      ? { south: Math.min(b.south, lat), north: Math.max(b.north, lat), west: Math.min(b.west, lng), east: Math.max(b.east, lng) }
      : { south: lat, north: lat, west: lng, east: lng }
  }
  return b
}

/** The clicked circle's own county, on top of the filters already applied:
 *  "Apache (AZ)", so a county of the same name elsewhere never joins in. */
export function clickedCountyName(state: string, county: string): string {
  return `${county} (${String(state).toUpperCase()})`
}

/** Lowest zoom an opened county draws at; null = the landing is at 9 or
 *  closer, where the pins draw anyway. */
export function openedFrom(landingZoom: number): number | null {
  return landingZoom < CIRCLES_STOP_ZOOM ? landingZoom - ZOOM_OUT_ROOM : null
}

/** The opened county once the camera has settled at `zoom`. */
export function openedAfterMove<T extends { from: number }>(opened: T | null, zoom: number): T | null {
  return opened && zoom < opened.from ? null : opened
}

/** Layer filter while a county is open: below 9 only its own features. Null =
 *  none needed. (["zoom"] in a filter counts whole zoom levels: 9 is exact.) */
export function openedFilter(opened: OpenedCounty | null, own: unknown): unknown[] | null {
  return opened ? ['any', ['>=', ['zoom'], CIRCLES_STOP_ZOOM], own] : null
}

/** Only the newest click may move the camera: a newer click, or any movement
 *  while its answer is on the way, cancels it. */
export class LatestClick {
  private id = 0
  begin(): () => boolean { const mine = ++this.id; return () => mine === this.id }
  cancel(): void { this.id++ }
}
