import type { ApiMapTract } from './exploreMapTypes'
import type { StateAggregate } from './mapTypes'
import { STATE_ABBR, STATE_BOUNDS, STATE_CENTERS, STATE_NAMES, derivePinStatus } from './mapConstants'
import { formatAcres } from '@/lib/format'
import { resolveTractDotLngLat } from '@/lib/polygonCentroid'
import { toRings } from '@/lib/polygonRings'
import { resolveTractPrice, totalLabelFor, type ResolvedTractPrice } from '@/lib/priceRules'
import { tractPriceMode } from '@/lib/priceDisplay'
import { formatAuctionDateForViewer } from '@/lib/auctionTime'
import { auctionDotLabel, isAuctionTract } from '@/lib/auctionDotLabel'
import { fmtMoney } from '@/lib/numberFormat'
import { soldShowingAsking } from '@/lib/priceRules'

/** The tract's one price (owner 11/17): the backend's display figures — sale
 *  wins, else asking; a multi-tract listing's asking is the LISTING's $/ac,
 *  never its whole asking price over one tract's acres — and the owner's
 *  11/4 rule (<10 ac or no ag type → the total price, not $/ac). */
export function tractPinPrice(t: ApiMapTract): { price: ResolvedTractPrice; label: string | null } {
  const price = resolveTractPrice(t, tractPriceMode(t))
  let label: string | null = null
  if (price.mode === 'total') {
    if (price.totalPrice) label = fmtCurrency(price.totalPrice)
  } else if (price.pricePerAcre) {
    label = `${fmtCurrency(price.pricePerAcre)}/ac`
  }
  // Owner rule: a SOLD pin never shows an asking figure as if it were the
  // sale. Sold with no sale price -> "Asking $X/ac" (same text as the app
  // pin). Listed / pending pins unchanged.
  if (label && soldShowingAsking(t.listing_type, t.sale_status, price.basis)) label = `Asking ${label}`
  return { price, label }
}

export { totalLabelFor }

/** Owner 12/11: the full auction-dot label (company, "Tract n · acres", sold
 *  price + date or the auction date), worded like the app. The sold price is
 *  the tract's one price exactly as the pin and Tract Detail show it, and
 *  only when that price is a sale; the date is in the viewer's zone. */
export function tractAuctionLabel(t: ApiMapTract): string {
  if (!isAuctionTract(t.listing_type)) return ''
  const { price, label } = tractPinPrice(t)
  return auctionDotLabel({
    listingType: t.listing_type,
    saleStatus: t.sale_status,
    companyName: t.company_name,
    tractNumber: t.tract_number,
    tractCount: t.tract_count,
    acresText: t.total_acres ? fmtAcres(t.total_acres) : null,
    soldPriceText: price.basis === 'sold' ? label : null,
    dateText: t.auction_date ? formatAuctionDateForViewer(t.auction_date, t.state) : null,
  })
}

function getStateAbbr(state: string): string {
  return STATE_ABBR[state] || state
}

// Display formatters — kept consistent with the shared formatAcres/formatCurrency
// so the native symbol-layer labels read exactly like the sidebar labels.
// (We pre-format here instead of in a MapLibre number-format expression because
// maplibre's number-format can't do "$1,234,567" + "/ac" / "1,234.567 ac" cleanly.)
function fmtCurrency(amount: number | null | undefined): string {
  if (!amount) return '—'
  return fmtMoney(amount)
}
function fmtAcres(acres: number | null | undefined): string {
  return formatAcres(acres)
}

// A tract boundary is one ring [[lng,lat],...] (legacy), a list of rings
// [[[lng,lat],...],...] for a multi-piece tract, or a GeoJSON MultiPolygon
// shape. toRings (src/lib/polygonRings.ts, delegating to src/lib/
// tractPolygon.ts normalizeRings) normalizes any of those to a flat list of
// closed, non-degenerate rings — dropping digitization slivers that would
// otherwise sit alongside a tract's real outline in the same MultiPolygon
// feature and fail native tessellation for the whole thing (owner bug
// 2026-09-09). This used to be an independent, unguarded copy of toRings —
// now delegates to the shared implementation so this map never regresses
// separately from the rest of the app.

// Multi-tract listings often share ONE geocoded lat/lng across all their tract
// rows. Left un-offset, co-located tracts stack pixel-perfectly and a click
// resolves to whichever feature draws topmost — a different tract than the
// user aimed at. applyColocationOffset fans out the 2nd+ tract at a coordinate
// into a spiral: ring = floor(index/6), slot = index % 6, so ring 0 holds up to
// 6 tracts (angle = slot * 2π/6) and the 7th+ moves out to ring 1 at 2x the
// radius instead of colliding with index 0-5 again. Index 0 (the first tract
// seen at a coordinate) always stays at the true point, so single-tract
// listings render exactly where they always have.
const COLOCATION_OFFSET = 0.003
function applyColocationOffset(
  lat: number,
  lng: number,
  coordCounts: Record<string, number>
): [number, number] {
  const key = `${lat.toFixed(4)},${lng.toFixed(4)}` // num-ok: map coordinate key
  const index = coordCounts[key] || 0
  coordCounts[key] = index + 1
  if (index === 0) return [lng, lat]
  const ring = Math.floor(index / 6)
  const slot = index % 6
  const angle = slot * (2 * Math.PI / 6)
  const radius = COLOCATION_OFFSET * (ring + 1)
  return [lng + radius * Math.cos(angle), lat + radius * Math.sin(angle)]
}

export function buildExplorePointGeoJSON(tracts: ApiMapTract[]): GeoJSON.FeatureCollection {
  // Dot position: STORED lat/lng always wins when present (this is the same
  // point the backend's viewport/bbox filter selected on — matching the
  // filter is the whole point). Only a tract with no stored coordinate AND
  // no usable polygon (<3 pts) drops out here (no marker, same as before).
  const resolved = tracts
    .map(t => ({ t, pt: resolveTractDotLngLat(t.latitude, t.longitude, t.polygon_coordinates) }))
    .filter((x): x is { t: ApiMapTract; pt: [number, number] } => x.pt !== null)

  // Handle co-located tracts with offset
  const coordCounts: Record<string, number> = {}

  return {
    type: 'FeatureCollection',
    features: resolved.map(({ t, pt }) => {
      let [lng, lat] = pt

      const rings = toRings(t.polygon_coordinates)

      // Offset co-located points
      ;[lng, lat] = applyColocationOffset(lat, lng, coordCounts)

      const hasPolygon = rings.length > 0
      const dataResolution = hasPolygon ? 'polygon' : 'point'

      // The tract's one price (tractPinPrice): sale wins, else asking; a
      // multi-tract listing shows the listing's asking $/ac; <10 ac or no
      // ag type shows the total price.
      const { price, label: priceLabel } = tractPinPrice(t)
      const displayPricePerAcre = price.pricePerAcre

      // Pre-format the label:
      //   line 1: "$1,234/ac" (or "$117,000" in total mode)
      //   line 2: "123.4 ac"   (only when total_acres is truthy)
      // The native tract-pin-labels symbol layer renders this string
      // verbatim via text-field=['get','pinLabel'].
      const labelLines: string[] = []
      if (priceLabel) labelLines.push(priceLabel)
      if (t.total_acres) labelLines.push(`${fmtAcres(t.total_acres)} ac`)
      const pinLabel = labelLines.join('\n')
      // Auction tracts get their own label layer (tract-pin-labels-auction).
      const pinLabelFull = tractAuctionLabel(t)

      return {
        type: 'Feature' as const,
        // feature.id is REQUIRED for setFeatureState (report highlight /
        // comp-visibility). MapLibre feature-state keys on the top-level id.
        id: t.id,
        geometry: {
          type: 'Point' as const,
          coordinates: [lng, lat],
        },
        properties: {
          tractId: t.id,
          listingId: t.listing_id,
          pinLabel,
          pinLabelFull,
          auctionLabel: pinLabelFull ? 'yes' : 'no',
          totalAcres: t.total_acres,
          tillableAcres: t.tillable_acres,
          salePrice: t.sale_price,
          pricePerAcre: displayPricePerAcre,
          askingPrice: t.asking_price,
          priceMode: price.mode,
          priceBasis: price.basis,
          priceScope: price.scope,
          totalPrice: price.totalPrice,
          pricePerTillableAcre: price.pricePerTillableAcre,
          pricePerSoilRating: price.pricePerSoilRating,
          status: derivePinStatus(t.sale_status, t.listing_type),
          dataResolution,
          companyName: t.company_name || 'Unknown',
          county: t.county,
          state: t.state,
          stateAbbr: getStateAbbr(t.state),
          auctionDate: t.auction_date,
          township: t.township,
          listingType: t.listing_type,
          soilRating: t.soil_rating,
          pctTillable: t.pct_tillable,
        },
      }
    }),
  }
}

// Today's-auction green dots. Unlike buildExplorePointGeoJSON, this uses the
// tract's STORED lat/lng — NOT the polygon centroid — because today's set
// includes boundary_valid=false tracts whose polygons are unreliable and would
// land the dot in the wrong place (per user 2026-06-05). Every today tract gets
// its own point at its true location (NO clustering), so each green dot stays
// fixed at its real lat/lng at every zoom — exactly like the native pink pins.
// Same co-location fan-out as buildExplorePointGeoJSON applies here: without it,
// today's-auction tracts sharing a geocoded lat/lng render pixel-perfectly on
// top of each other and a click resolves to the wrong tract.
export function buildTodayPointGeoJSON(tracts: ApiMapTract[]): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = []
  const coordCounts: Record<string, number> = {}
  for (const t of tracts) {
    let lng = t.longitude
    let lat = t.latitude
    if (lng == null || lat == null) continue
    ;[lng, lat] = applyColocationOffset(lat, lng, coordCounts)

    const { label: priceLabel } = tractPinPrice(t)

    const labelLines: string[] = []
    if (priceLabel) labelLines.push(priceLabel)
    if (t.total_acres) labelLines.push(`${fmtAcres(t.total_acres)} ac`)

    features.push({
      type: 'Feature',
      id: t.id,
      geometry: { type: 'Point', coordinates: [lng, lat] },
      properties: {
        tractId: t.id,
        listingId: t.listing_id,
        pinLabel: labelLines.join('\n'),
      },
    })
  }
  return { type: 'FeatureCollection', features }
}

export function buildExplorePolygonGeoJSON(tracts: ApiMapTract[]): GeoJSON.FeatureCollection {
  const polygonTracts = tracts.filter(
    t => toRings(t.polygon_coordinates).length > 0
  )

  return {
    type: 'FeatureCollection',
    features: polygonTracts.map(t => {
      // All rings (each closed, degenerate slivers already dropped by
      // toRings). One ring → Polygon; multiple → MultiPolygon.
      const rings = toRings(t.polygon_coordinates)
      const geometry = rings.length <= 1
        ? { type: 'Polygon' as const, coordinates: [rings[0]] }
        : { type: 'MultiPolygon' as const, coordinates: rings.map(r => [r]) }

      // Same one price as the point layer
      const { price } = tractPinPrice(t)
      const displayPricePerAcre = price.pricePerAcre

      return {
        type: 'Feature' as const,
        id: t.id,
        geometry,
        properties: {
          tractId: t.id,
          listingId: t.listing_id,
          status: derivePinStatus(t.sale_status, t.listing_type),
          totalAcres: t.total_acres,
          pricePerAcre: displayPricePerAcre,
          priceMode: price.mode,
          priceBasis: price.basis,
          priceScope: price.scope,
          totalPrice: price.totalPrice,
          salePrice: t.sale_price,
          askingPrice: t.asking_price,
          listingType: t.listing_type,
          companyName: t.company_name || 'Unknown',
          county: t.county,
          state: t.state,
          auctionDate: t.auction_date,
          township: t.township,
        },
      }
    }),
  }
}

export function buildExploreStateAggregates(tracts: ApiMapTract[]): StateAggregate[] {
  const stateMap = new Map<string, { count: number; statusBreakdown: Record<string, number> }>()

  for (const tract of tracts) {
    const abbr = getStateAbbr(tract.state)
    if (!stateMap.has(abbr)) {
      stateMap.set(abbr, { count: 0, statusBreakdown: {} })
    }
    const entry = stateMap.get(abbr)!
    entry.count++
    const status = derivePinStatus(tract.sale_status, tract.listing_type)
    entry.statusBreakdown[status] = (entry.statusBreakdown[status] || 0) + 1
  }

  const aggregates: StateAggregate[] = []
  stateMap.forEach((data, abbr) => {
    const center = STATE_CENTERS[abbr]
    const bounds = STATE_BOUNDS[abbr]
    if (!center || !bounds) return

    aggregates.push({
      state: STATE_NAMES[abbr] || abbr,
      stateAbbr: abbr,
      count: data.count,
      centerLat: center[1],
      centerLng: center[0],
      bounds,
      statusBreakdown: data.statusBreakdown,
    })
  })

  return aggregates
}
