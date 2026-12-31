'use client'

import useSlide from '@/lib/useSlide'
import { useRef, useEffect, useState, useCallback, useMemo, type MutableRefObject } from 'react'
import Link from 'next/link'
import maplibregl from '@/lib/maplibre'
import { keepPopupsClear } from '@/lib/popupClear'
import MailingsPanel from './MailingsPanel'
import { Protocol as PMTilesProtocol } from 'pmtiles'
import { sameOrigin } from '@/lib/apiRouteInstall'
import { addTownships } from '@/components/map/townships'
import { addHighways } from './highways'
import { goatSetPinMarkerOptions, goatSetPinCursor, GoatPinIcon, SET_PIN_CURSOR_FALLBACK } from './goatSetPin'
import { addStreetNames, placeStreetNames } from './streetNames'
import { CDL_PALETTE, CDL_LEGEND_ROWS, buildCropColorExpr } from './mapOverlays'
import 'maplibre-gl/dist/maplibre-gl.css'
import './ComparablesMap.css'
import './TractMap.css'
import type { ApiMapTract, MapTractsResponse, OwnerParcelsResponse } from './exploreMapTypes'
import { buildOwnerParcelFeatures, ownerDotKindsPresent, ownerDotLlUuid, ownerDotPaint, ownerSearchLegendRows, outlineBounds, OWNER_DOT_DEFAULT_COLOR } from '@/lib/ownerSearchDots'
import { normalizeTownship } from '../../utils/normalizeTownship'
import {
  buildExplorePolygonGeoJSON,
  buildExplorePointGeoJSON,
  buildTodayPointGeoJSON,
} from './exploreMapTransform'
import {
  MAP_CENTER,
  MAP_INITIAL_ZOOM,
  TILE_URL,
  TILE_ATTRIBUTION,
  GLYPH_URL,
  STATUS_COLORS,
  derivePinStatus,
  AERIAL_YEARS,
  aerialTileUrl,
} from './mapConstants'
import fetchWithAuth from '@/lib/fetchWithAuth'
import { GOAT_SEARCH_MAP_LOAD_TEXT } from '@/lib/goatSearchRetry'
import { attachEsriImagery, currentImagery, esriTransformRequest, ownTileRequest, imageryRasterSource, setSourceAttribution } from '@/lib/esriImageryClient'
import { ESRI_ATTRIBUTION_HTML } from '@/lib/esriImagery'
import reportJobFetch from '@/lib/reportJobs'
import { guardReport } from '@/lib/reportGate'
import { formatAcres } from '@/lib/format'
import { formatAuctionDateTimeForViewer } from '@/lib/auctionTime'
import useDragToReport from '@/components/map/useDragToReport'
import { buildParcelReportRow } from '@/lib/parcelReportRow'
import type { ServerDisplay } from '@/lib/parcelFigures'
import { parcelLabelSortKey, parcelLabelTextField } from '@/lib/parcelLabel'
import { formatTillable, tillablePctShown } from '@/lib/tillable'
import { SOIL_FILTER_ENABLED, TILLABLE_FILTER_ENABLED } from '@/lib/featureFlags'
import { countActiveFilters } from '@/lib/filterBadgeCount'
import { filterStateChoices, resolveParcelDataScope, parcelDataFilterParams, anyParcelDataFilterSet, parcelDataControls } from '@/lib/mapFilterParams'
import FilterCountBadge from '@/components/FilterCountBadge'
import { perSoilRatingLabel, soilRatingLabel, soilUnitRatingText } from '@/lib/soilRatingLabel'
import { parcelDataDotFiltersActive, shouldHideParcelDotsForFilters } from '@/lib/parcelDotsFilterGate'
import { toRings as toTractRings, ringsToGeometry, pointInBoundary } from '@/lib/polygonRings'
import Tract3DModal from '@/components/Tract3DModal'
import GroundTruthPanel from '@/components/portal/GroundTruthPanel'
import NdviPanel from '@/components/portal/NdviPanel'
import { drawAreaFigures } from '@/lib/drawAreaFigures'
import MapHint from './MapHint'
import LandDetailPanel, { type LandDetailClickData, LAND_DETAIL_PANEL_WIDTH } from './LandDetailPanel'
import MapItToolbar from '@/components/mapping/MapItToolbar'
import MapItPrompt, { type PromptStage } from '@/components/mapping/MapItPrompt'
import PopupCancel from '@/components/PopupCancel'
import {
  cameraFor, chosenParcelId, highlightFeatures, newSessionKey, searchErrorText, tractSessionId, uniqueTractName, zoomHint,
  type MapItSearchAnswer,
} from '@/lib/mapItFlow'
import ReportsPanel from '@/components/reports/ReportsPanel'
import { openReports } from '@/lib/reportsPanel'
import { useTractEditor, type SavedInfo, type TractStart } from '@/components/mapping/useTractEditor'
import SavedProjectsPanel from '@/components/mapping/SavedProjectsPanel'
import ProductsPanel from '@/components/mapping/ProductsPanel'
import SavedReportsPanel from '@/components/mapping/SavedReportsPanel'
import SavedTractPanel from './SavedTractPanel'
import ElevatorPanel from './ElevatorPanel'
import LayersPanel, { TRACT_STATUS_ROWS, applyOverlayOpacity, loadOverlayOpacity, saveOverlayOpacity, OVERLAY_DEFAULT_OPACITY, SEARCH_RESULT_COLOR, type OpacityLayerKey } from './LayersPanel'
import {
  NATIONAL_LAYERS, NATIONAL_OVERLAY_KEYS, EMPTY_AVAILABILITY, fetchTileFiles, parseAvailability, isLayerAvailable,
  addNationalLayer, setNationalLayerVisible, nationalLayerIds, nationalClickLayerIds, describeNationalFeature,
  nationalPopupHtml, keyForLayerId, mapLayersHere,
  type NationalAvailability, type NationalLayerKey, type NationalOverlayKey,
} from './nationalLayers'
import { PLACE_LABELS, placeCatsFor, placeFilesIn, type PlacesChoice } from '@/lib/places'
import { SEARCH_ZOOM, fallbackNote, foundPlace, placesSearchOn, townView, whereAmI, type SearchRow } from '@/lib/placeSearch'
import { canUseLayersAndPlaces } from '@/lib/stateAccess'
import { loadPlaceIcons, placeAt, placeFields, placeLayerIds, removePlaces, showFoundPlace, syncPlaces } from './placesLayer'
import { openPlacePopup } from './placePopup'
import PlacesPanel, { PlacesIcon } from './PlacesPanel'
import { ELEVATOR_LAYER, getElevatorPins, setElevatorPins, type ElevatorPin } from '@/lib/grainBids'
import { bboxOf, LYR_VERTS } from '@/lib/cmShapes'
import { deriveParcelDetail, ParcelDetailSections, LandTypeBadges, PARCEL_DISCLAIMER_TEXT, titleCase } from './parcelDetailFields'
import { countyCentroids } from '@/data/countyCentroids'
import { getCountiesForState } from '@/data/counties'
import { STATE_ABBR, STATE_BOUNDS } from './mapConstants'
import { formatStateList } from '@/lib/stateAccess'
// buildRegridParcelFilter / RegridFilterInput are no longer imported here:
// the Regrid parcel layers are unfiltered by design as of 2026-07-30 (see
// the setFilter effect below). Only the layer-id list is still needed.
import { REGRID_PARCEL_LAYER_IDS } from '@/lib/regridParcelFilter'
import { animateMapLayers } from '@/lib/mapAnimation'
import {
  parcelSourceSpecs, parcelLayerId, parcelLayers, expandParcelLayerIds, isParcelSourceId,
  setParcelFeatureState, removeParcelFeatureState, parcelSourceLayer, parcelConfigRefreshDelayMs, refreshParcelSourceTiles,
  withMapVersions, MAP_VERSION_POLL_MS, MAP_VERSIONS_EVENT, MAP_VERSION_MOVED_EVENT, announceMapVersions,
  type StateTilesConfig, type MapVersions,
} from '@/lib/parcelSources'
import { parcelLineWidthExpr, parcelHoverLinePaint, PARCEL_HOVER_LINE_LAYOUT, PARCEL_FILL_OPACITY } from '@/lib/parcelHover'
import {
  MAP_LABELS_PREF_KEY, labelLayerVisibility, parcelTractLabelLayers, SAVED_PROJECT_LABEL_MIN_ZOOM,
} from '@/lib/mapLabels'
import {
  loadLocalSettings, saveLocalSettings, userIdFromToken, createSettingsSync, sameSettings,
  type ExploreMapSettings, type SettingsSync,
  deriveSalesVisibility, isSoldPinStatus,
} from '@/lib/exploreMapSettings'
// Restored from the old "Hi, Jared" dropdown (owner 9/9): Configurable
// Mapping and Map Portfolio used to be nav-dropdown links (nav commit
// 2a09575, 8/27); they now live as Utilities-panel tiles instead, plus a
// "Show My Project Maps" toggle. All three share one gate — see
// canUseProjectMaps below.
import { resumePendingProjectSaves } from '@/lib/reportToProject'
import { fetchMappingAccess, allTractsGeometry, CLASS_COLOR, type PortfolioTract, drawStats, type DrawStats, searchMap, getProject } from '@/lib/configurableMapping'

// Zoom split for the user's project tracts (owner 9/22): below this the
// map shows one badge per PROJECT, above it the individual tract names.
// Same value the Map Portfolio uses.
// Utilities panel icons (2026-09-08). The map-outline + wrench trigger
// icon itself now lives in PortalNavBar (top pill nav, owner ruling
// 2026-09-08 moved it out of this file) — only the panel's own tile/action
// icons are still imported here. `Navigation` is aliased for clarity at
// the call site (the Directions button, not the browser Navigation API).
import {
  Layers as LayersIcon,
  Calendar as CalendarIcon,
  MapPin as MapPinIcon,
  Box as Box3DIcon,
  Search as SearchIcon,
  ArrowLeft,
  Copy as CopyIcon,
  Share as ShareIcon,
  Navigation as DirectionsIcon,
  Trash as TrashIcon,
  Map as MapDrawIcon,
  Plus as PlusIcon,
  Folder as SavedProjectsIcon,
  Bookmark as SavedReportsIcon,
  StickyNote,
  Package as ProductsIcon,
  ChevronRight as ChevronRightIcon,
  Pencil as PencilIcon,
} from 'lucide-react'
import { locateNoteItem, type NoteSearchResult } from '@/lib/notes'
import NotesPanel from '@/components/notes/NotesPanel'
import { myMapsCounts, type MyMapsCounts, listSavedPins, createSavedPin, renameSavedPin, deleteSavedPin, SAVED_PIN_NAME_MAX, type SavedPin } from '@/lib/configurableMapping'
import { pinMinZoom, tileDotMinZoom, saleDotFade } from '@/lib/pinZooms'
import { resolveTractDotLngLat } from '@/lib/polygonCentroid'
import {
  CIRCLES_STOP_ZOOM, COUNTY_CLICK_MAX_ZOOM, pointsBox, clickedCountyName, openedFrom, openedAfterMove, openedFilter,
  LatestClick, type OpenedCounty, type PointLike,
} from '@/lib/countyPins'
import { AUCTION_LABEL_ANCHORS, AUCTION_LABEL_FULL_ZOOM } from '@/lib/auctionDotLabel'
import { localIsoDate } from '@/lib/localDate'
import { apiTractPrice, rowPrice, totalLabelFor } from '@/lib/tractPrice'
import { shouldFly } from '@/lib/focusTarget'
import { terrainCameraMove } from '@/lib/terrainCamera'
import { CountyCountsLoader, type CountyRequest, countyCountsUrl, circlesShown, mergeCountyCounts, countyCircleCount, type ViewBounds } from '@/lib/countyCountsView'
import { createAbortSlot, restoreAfterInterrupt, type SearchInterrupt } from '@/lib/goatSearchLock'
import { fmtAcres, fmtMoney, fmtCount, fmtRating, isNoRating } from '@/lib/numberFormat'
import { countySearchBounds, mayShowNoMatch, noMatchMessage, padArea, searchAreaBounds, unionArea, type CountyFeature } from '@/lib/countySearchArea'
import { STATE_FIPS_TO_ABBR } from '@/data/stateFips'
import { STATE_SEARCH_BOUNDS } from '@/data/stateSearchBounds'
import { isUsableBox, searchDotsBox } from '@/lib/mapBox'
import { shownValue, soilRatingShown } from '@/lib/missingValue'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

/** The person the current sign-in token names (saved map switches, 12/24). */
function readMapSettingsUser(): string | null {
  try { return userIdFromToken(localStorage.getItem('auth_token')) } catch { return null }
}

// County outlines for finding a searched county anywhere in the country
// (owner 12/22: a California county search never moved the map). The same
// file the county-lines source loads, so the browser serves it from cache.
let countyOutlinesPromise: Promise<CountyFeature[] | null> | null = null
function loadCountyOutlines(): Promise<CountyFeature[] | null> {
  if (!countyOutlinesPromise) {
    countyOutlinesPromise = fetch('/data/us-counties.json')
      .then(r => (r.ok ? r.json() : null))
      .then((g: any) => (Array.isArray(g?.features) ? g.features as CountyFeature[] : null))
      .catch(() => null)
      .then(f => { if (!f) countyOutlinesPromise = null; return f })   // a failed load is tried again next time
  }
  return countyOutlinesPromise
}

// Empty FeatureCollection used to initialize native GeoJSON sources
// before their setData effects fire.
const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }

// Native marker layers, bottom-to-top. Lifted to the top of the stack
// (in this order) whenever the tract-polygon layers are moved to the top
// elsewhere, so pins/labels always render ABOVE the polygon fills.
const MARKER_LAYERS_BOTTOM_TO_TOP = [
  'county-labels',
  'county-count-circles',
  'county-count-labels',
  // Regrid sale "+"/dot markers sit BELOW the tract pins (task #26 z-order
  // invariant: tract always wins the click when both are under the point).
  // parcel-sale-dots-durable-circle (the continuous durable dot layer,
  // owner directive 2026-07-04) is listed first so it ends up just below
  // parcel-sale-pin-plus — same relative order the two had before, now
  // both guaranteed to stay above tract-polygon-fill/-line whenever those
  // get lifted (previously this list didn't include the durable layer at
  // all, so it could drift below a freshly-lifted tract polygon).
  // Each dot's companion "+" SYMBOL layer is listed immediately above its
  // own circle so the glyph paints on top of the (opaque) circle instead of
  // being covered by it — parcel-sale-dots-durable-symbol here, and
  // tract-pin-plus at the top of the tract-pin group below.
  'parcel-sale-dots-durable-circle',
  'parcel-sale-dots-durable-symbol',
  'parcel-sale-pin-plus',
  // Owner 11/1: the subscriber's own saved-tract labels (boxed) must sit
  // above the parcel owner labels, never under them.
  'my-tracts-label',
  'tract-pin-circles',
  'tract-pin-labels',
  // Owner 12/11: auction tracts' full label (company / Tract n · acres /
  // sold price + date or auction date), above the plain pin labels; the
  // clear keep-out on each auction dot sits above it so it is placed first.
  'tract-pin-labels-auction',
  'tract-pin-dots-auction-keepout',
  // Town names (owner 12/29: they must stay readable). The map places labels
  // from the top of this list down, so a town's name takes its room before
  // any of our own labels: a tract, price or saved-project label moves to a
  // free side or hides, and the sale dots never bury the name (8/18). The
  // pins are circles, which take no part in this: they always draw. Place
  // icons do too (icon-allow-overlap in placesLayer.ts).
  'town-labels',
  'tract-pin-plus',
  // Today's-auction green dots sit ABOVE the regular pins (pulse halo first,
  // then the solid core on top of its own halo).
  'today-pin-pulse',
  'today-pin-core',
  // Owner "show on map" chat-search dots — distinct blue, sits above
  // everything else so a searched owner's parcels are never hidden
  // under a freshly-lifted tract polygon. A searched PLSS section's
  // outline (11/23) sits just under the dots.
  'owner-search-outline-fill',
  'owner-search-outline-line',
  'owner-parcels-dots',
]
function liftMarkerLayers(map: maplibregl.Map) {
  for (const id of expandParcelLayerIds(map, MARKER_LAYERS_BOTTOM_TO_TOP)) {
    if (map.getLayer(id)) {
      try { map.moveLayer(id) } catch {/* mid-teardown */}
    }
  }
}

// Shared click-arbitration guard (task #26 — one click, one panel). Every
// map layer whose onClick can open a detail panel MUST check whether a
// HIGHER-priority layer also sits under the click point before opening its
// own panel; if so it defers to that layer's own handler. Priority order
// (highest first): tract (pin or polygon) > sale dot > parcel fill >
// overlays. Existence-filters layerIds first (queryRenderedFeatures throws
// on a layer id that isn't currently registered), then does one
// queryRenderedFeatures call. Used by BOTH the Regrid parcel-fill onClick
// and the parcel-sale-pin-plus onClick so the two guards can't drift.
// EVERY sale-dot layer, in one place. The priority order documented above is
// "tract > sale dot > parcel fill", but the durable dot's two layers were
// missing from the parcel-fill guard and from the comp-popup auto-close
// guard — only the older `parcel-sale-pin-plus` was listed. So a click on a
// durable dot ran BOTH handlers: the dot's own handler opened the comp
// popup, then the parcel-fill handler (which never deferred) immediately
// ran setCompPopup(null) and opened LandDetailPanel over the top. The
// symptom the owner reported 2026-08-05 — clicking a "+" in comp mode gives
// the parcel panel, which has no "Add to Report" button, so a comparable
// cannot be added at all.
//
// Same omission the z-order list above had to fix ("previously this list
// didn't include the durable layer at all"). Anything that needs to defer to
// a sale dot must use THIS constant, never a hand-written subset.
// ONE place that decides whether the durable parcel-sale dot and its
// comp-mode "+" glyph are on screen.
//
// OWNER RULE 2026-08-06: "the plus sign icon should work identically to
// the pink dot icon." They are two layers over the SAME source and the
// same points — a circle and the "+" drawn on top of it — so every
// property that decides whether they draw has to be set from the same
// value at the same instant. Previously each of the two call sites
// (the filter-reactive effect, and the moveend fetch) recomputed the
// gate separately from different inputs — one from appliedFilters, the
// other from filtersRef — so the "+" could silently end up hidden while
// the dot underneath it was visible. That is the bug: a dot with no "+"
// on it can't be added to a comp report.
//
// The "+" derives from the circle's ACTUAL resolved visibility rather
// than recomputing `hide`, so it cannot drift even if the two ever get
// different inputs again. comp mode is the only difference between them.
function syncDurableDotLayers(
  map: maplibregl.Map,
  circleId: string,
  plusId: string,
  minZoom: number,
  opts: { inComp: boolean; hide: boolean; maxZoom?: number },
): void {
  const maxZoom = opts.maxZoom ?? 24
  // IDEMPOTENT ON PURPOSE (owner incident 2026-08-06: "Loading Ground"
  // stuck for minutes). This runs on EVERY dots fetch, i.e. every pan and
  // every moveend. setLayerZoomRange and setLayoutProperty are not free on
  // a symbol layer - each one invalidates the layer and forces MapLibre to
  // re-run label placement across every tile of the source. With ~140k dots
  // loaded, doing that on each pan grinds the map to a halt. Read first,
  // write only on an actual change, so the steady-state call costs nothing.
  const setZoomRangeIfChanged = (id: string) => {
    const layer: any = map.getLayer(id)
    if (!layer) return
    if (layer.minzoom !== minZoom || layer.maxzoom !== maxZoom) {
      map.setLayerZoomRange(id, minZoom, maxZoom)
    }
  }
  const setVisibilityIfChanged = (id: string, want: 'visible' | 'none') => {
    const current = map.getLayoutProperty(id, 'visibility') ?? 'visible'
    if (current !== want) map.setLayoutProperty(id, 'visibility', want)
  }
  try {
    if (!map.getLayer(circleId)) return
    setZoomRangeIfChanged(circleId)
    const circleVis: 'visible' | 'none' = opts.hide ? 'none' : 'visible'
    setVisibilityIfChanged(circleId, circleVis)
    if (!map.getLayer(plusId)) return
    setZoomRangeIfChanged(plusId)
    // Derived from the value just applied to the circle, so the "+" still
    // cannot diverge from the dot it sits on.
    setVisibilityIfChanged(plusId, opts.inComp && circleVis === 'visible' ? 'visible' : 'none')
  } catch {/* layer torn down mid-update */}
}

const SALE_DOT_LAYERS = [
  'parcel-sale-pin-plus',
  'parcel-sale-dots-durable-circle',
  'parcel-sale-dots-durable-symbol',
  // Goat Search result dots open their parcel's panel too (11/23).
  'owner-parcels-dots',
]

function clickClaimedByLayers(
  map: maplibregl.Map,
  point: maplibregl.PointLike,
  layerIds: string[],
): boolean {
  // Legacy parcel ids ('parcel-sale-pin-plus', 'regrid-parcels-fill') stand
  // for that layer on EVERY parcel source (per-state archives, 11/22).
  const existing = expandParcelLayerIds(map, layerIds).filter(id => map.getLayer(id))
  if (!existing.length) return false
  try {
    return map.queryRenderedFeatures(point, { layers: existing }).length > 0
  } catch {
    return false // layer torn down mid-click
  }
}

// ─────────────────────────────────────────────────────────────────
// Parcel Spotlight veil (owner-approved 2026-08-15). When LandDetailPanel
// opens for a parcel, the whole map dims under a veil with a hole cut out
// for that parcel, plus a pink highlight on the parcel itself. See the
// two effects + handleParcelGeometryResolved near the bottom of the
// component for the reactive wiring; these are the pure/module-level
// pieces (no map/React state) shared by both.
const VEIL_WORLD_RING: [number, number][] = [
  [-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85],
]
const VEIL_COLOR = '#0D0714'
const SELECT_COLOR = '#F58CDE'
const VEIL_SOURCE_ID = 'parcel-veil-src'
const VEIL_FILL_LAYER = 'parcel-veil-fill'
const SELECT_SOURCE_ID = 'parcel-select-src'
const SELECT_FILL_LAYER = 'parcel-select-fill'
const SELECT_GLOW_LAYER = 'parcel-select-glow'
const SELECT_LINE_LAYER = 'parcel-select-line'
const VEIL_MAX_OPACITY = 0.45
const VEIL_DIP_OPACITY = 0.30
const VEIL_FADE_IN_MS = 250
const VEIL_FADE_OUT_MS = 200
// The 150ms "move" dip (spec: 0.45→0.30→0.45) is two back-to-back
// transitions of half that duration each.
const VEIL_DIP_STEP_MS = 75

function veilPrefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

// ── Draw Area (2026-09-08) — web version of the mobile app's Draw Area
// tile. Source/layer ids modeled on VEIL_SOURCE_ID/SELECT_SOURCE_ID above.
const DRAW_AREA_SOURCE_ID = 'draw-area-src'
const DRAW_AREA_FILL_LAYER = 'draw-area-fill'
const DRAW_AREA_LINE_LAYER = 'draw-area-line'
const DRAW_AREA_POINTS_LAYER = 'draw-area-points'
const DRAW_AREA_COLOR = '#F58CDE'

// Spherical excess / shoelace-on-sphere area for a closed lng/lat ring —
// no @turf dependency in this repo (checked package.json). Returns
// square meters. Standard formula: convert each point to radians, sum
// (lng[i+1] - lng[i]) * (2 + sin(lat[i]) + sin(lat[i+1])), multiply by
// R^2/2, take abs(). R = 6371008.8 m (WGS84 mean radius).
function ringAreaSqMeters(ring: { lat: number; lng: number }[]): number {
  if (ring.length < 3) return 0
  const R = 6371008.8
  const toRad = (d: number) => (d * Math.PI) / 180
  let total = 0
  for (let i = 0; i < ring.length; i++) {
    const p1 = ring[i]
    const p2 = ring[(i + 1) % ring.length]
    const lng1 = toRad(p1.lng)
    const lng2 = toRad(p2.lng)
    const lat1 = toRad(p1.lat)
    const lat2 = toRad(p2.lat)
    total += (lng2 - lng1) * (2 + Math.sin(lat1) + Math.sin(lat2))
  }
  return Math.abs((total * R * R) / 2)
}
function acresFromRing(ring: { lat: number; lng: number }[]): number {
  return ringAreaSqMeters(ring) / 4046.8564224 // m² per acre
}
// Differs from @/lib/format's formatAcres (always 3 decimals) per spec:
// 3 decimals under 100 acres, 1 decimal at/above, both with thousands
// separators.
function formatDrawAcres(n: number): string {
  // Owner 12/21: acres print exactly 2 decimals everywhere (numberFormat.ts).
  return fmtAcres(n)
}

// Generalized 2026-08-17 (Tract Spotlight, extending the shipped Parcel
// Spotlight to tract selection on the explore map): the veil/select layers,
// showOrMoveVeil, hideVeil, and the centering helpers below all key off
// this union instead of the parcel-only LandDetailClickData. Both selection
// paths hand a fresh, referentially-stable object per click (LandDetailPanel
// clicks via setLandDetail, tract clicks via setSelectedSale) so plain `===`
// identity — the same check the parcel-only veil always used — keeps
// working unchanged for "is this still the same selection".
type VeilSelectionKey = LandDetailClickData | SaleDetail

// ─── Parcel-center-on-select camera move (owner-approved addition,
// 2026-08-15, on top of the shipped Parcel Spotlight veil) ─────────────────
const PARCEL_CENTER_DURATION_MS = 600
// portalMode's Tract Detail slide-out (access/page.tsx) is a fixed
// LEFT-docked `w-[480px]` panel — kept as a plain constant (not exported
// from that page, which isn't a shared module) since it's a hardcoded
// Tailwind width there, same as LAND_DETAIL_PANEL_WIDTH is for the
// right-docked LandDetailPanel.
const PORTAL_TRACT_PANEL_WIDTH = 480

/** Bounding-box center of a Polygon/MultiPolygon's outer ring(s). A true
 *  area centroid isn't needed here — bbox-center is what every other
 *  fitBounds/zoomToBoundsSignal flow in this file already uses (see
 *  zoomToBoundsSignal's effect above), and it's stable for the odd-shaped/
 *  multi-piece parcel geometry this feeds from (only outer rings scanned,
 *  same as buildVeilFeatureCollection above — holes don't affect the bbox). */
function geometryBboxCenter(
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon,
): [number, number] | null {
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity
  const scanRing = (ring: GeoJSON.Position[] | undefined) => {
    if (!ring) return
    for (const pos of ring) {
      const lng = pos[0], lat = pos[1]
      if (typeof lng !== 'number' || typeof lat !== 'number') continue
      if (lng < minLng) minLng = lng
      if (lng > maxLng) maxLng = lng
      if (lat < minLat) minLat = lat
      if (lat > maxLat) maxLat = lat
    }
  }
  if (geometry.type === 'Polygon') {
    scanRing(geometry.coordinates[0])
  } else {
    for (const poly of geometry.coordinates) scanRing(poly[0])
  }
  if (!Number.isFinite(minLng)) return null
  return [(minLng + maxLng) / 2, (minLat + maxLat) / 2]
}

/** Ease (or, under reduced motion, jump) the camera so `geometry`'s bbox
 *  center lands in the middle of the map area actually VISIBLE beside
 *  whatever detail UI this selection opens — not the whole canvas, which
 *  would leave an off-center selection sitting half-hidden behind that UI.
 *  Keeps the CURRENT zoom (never zooms in/out from a selection — spec
 *  2026-08-15).
 *
 *  `panelWidthShift` is the signed width (px) of a fixed-position docked
 *  panel to dodge — POSITIVE for a RIGHT-docked panel (pass
 *  `LAND_DETAIL_PANEL_WIDTH` for the parcel path), NEGATIVE for a
 *  LEFT-docked one (pass `-PORTAL_TRACT_PANEL_WIDTH` for the portal Tract
 *  Detail slide-out, generalized here 2026-08-17 — same idea, mirrored:
 *  the visible area sits to the RIGHT of a left-docked panel, so the
 *  target has to be the point panelWidth/2 to the selection's LEFT
 *  instead of its right). Pass 0 for a selection whose detail UI is a
 *  screen-centered overlay instead (the non-portal explore map's tract
 *  "Sale Detail Modal"): there's no single vacant strip to shift toward
 *  when the panel itself sits over the map's true center, so that path
 *  centers on the plain bbox center and lets the veil's dim show
 *  symmetrically in the modal's margins. Below ~2x the shift width (by
 *  magnitude), dodging stops being meaningful (there isn't enough room
 *  left to matter) and this falls back to plain centering same as
 *  panelWidthShift=0.
 *
 *  Deliberately does NOT use MapLibre's `padding` CameraOptions for the
 *  shifted case: padding lives on the map's transform and persists across
 *  calls that don't re-specify it, so setting `{right: panelWidthShift}`
 *  here would silently offset every OTHER easeTo/flyTo/fitBounds elsewhere
 *  in this file for as long as the panel stayed open (many of them omit
 *  padding entirely, expecting a true center). Instead this projects the
 *  selection to a screen point, shifts it right by half the panel width,
 *  and unprojects that back to a lnglat to use as the new map center — a
 *  one-shot, self-contained move with nothing to reset later. (Panning is
 *  a uniform screen-space translation, so aiming the new center at the
 *  point panelWidth/2 to the selection's right drags the selection itself
 *  left by that same amount, landing it in the visible-area center — see
 *  the inline comment below for the full derivation.)
 *
 *  No-ops (does nothing, camera stays put) if: there's no usable geometry,
 *  or the map is already mid-animation (`isEasing()`) — MapLibre's own
 *  "an eased transition is running" signal, checked here so this never
 *  fights an in-flight camera move already in progress (comp-mode subject
 *  fly, a Find Comparables fitBounds, the explore-mode sale-dot zoom-in
 *  fired at click time, a filter-apply fitBounds, etc.). Returns which of
 *  the two no-op reasons applied (if either) so callers that DO want a
 *  second chance — see centerOnSelectionWithRetry below — can tell
 *  "nothing to center" apart from "something else is animating, try once
 *  more after it settles". */
function centerOnSelection(
  map: maplibregl.Map,
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon,
  panelWidthShift: number,
): 'moved' | 'skipped-easing' | 'no-geometry' {
  const center = geometryBboxCenter(geometry)
  if (!center) return 'no-geometry'
  if (map.isEasing()) return 'skipped-easing'

  let target: [number, number] = center
  const containerWidth = map.getContainer().clientWidth
  if (panelWidthShift !== 0 && containerWidth >= Math.abs(panelWidthShift) * 2) {
    // Panning is a uniform screen-space translation: after easeTo, whatever
    // lnglat we pick as the new `center` lands at the canvas's true
    // geometric center (containerWidth/2), not at the visible-area center
    // we actually want (shifted AWAY from the docked panel). So the TARGET
    // has to be the lnglat that currently sits panelWidth/2 on the PANEL'S
    // side of the selection on screen — moving the camera there drags that
    // point back to true center and, by the same translation, drags the
    // selection to the opposite side by exactly panelWidth/2, landing it in
    // the visible-area center. A positive shift dodges a right-docked
    // panel (add to screenPoint.x, dragging the selection left); a
    // negative shift dodges a left-docked one (subtract, dragging the
    // selection right) — same formula, the sign does the mirroring. (Get
    // the sign wrong here and the selection eases in BEHIND the panel
    // instead of clear of it — caught by live-clicking a parcel and
    // re-projecting its bbox center after the move, 2026-08-15.)
    const screenPoint = map.project(center)
    screenPoint.x += panelWidthShift / 2
    const unprojected = map.unproject(screenPoint)
    target = [unprojected.lng, unprojected.lat]
  }

  if (veilPrefersReducedMotion()) {
    map.jumpTo({ center: target })
    return 'moved'
  }
  map.easeTo({ center: target, duration: PARCEL_CENTER_DURATION_MS })
  return 'moved'
}

/** Wraps centerOnSelection with a single-shot retry for the one case
 *  it deliberately no-ops on that deserves a second try: the explore-mode
 *  sale-dot click path starts its own `map.easeTo(...)` zoom-in (900ms,
 *  see the DURABLE_DOT_LAYER click handler) synchronously, BEFORE the
 *  landDetail effect below runs showOrMoveVeil — so `isEasing()` is
 *  already true the first time we get here and centering is skipped. That
 *  selection gets no second call into showOrMoveVeil (the veil key is
 *  reassigned unconditionally right after this runs, and any later
 *  authoritative-geometry delivery from handleParcelGeometryResolved takes
 *  the `silent: true` branch, which never reaches this centering line at
 *  all) — so without a retry, sale-dot-click centering would be
 *  permanently skipped. Owner-reported 2026-08-15 audit finding.
 *
 *  Arms `map.once('moveend', ...)` — fires once the in-flight animation
 *  (whatever it is) finishes — and at fire time re-checks BOTH guards
 *  before trying again:
 *   - same selection still active: `key` is captured at schedule time and
 *     compared against `veilKeyRef.current`; a second click on a different
 *     parcel, or the panel closing, changes that ref before moveend fires,
 *     so the stale retry is dropped instead of recentering on an
 *     abandoned selection.
 *   - `isEasing()` is false: if something ELSE started animating in the
 *     interim, this gives up rather than chaining another moveend listener
 *     — map.once already self-removes, so there is no listener leak, and
 *     no possibility of a retry loop (at most one extra centering attempt
 *     per selection, ever).
 *  Only one retry is ever pending at a time: any previously-armed listener
 *  is torn down (via centerRetryCleanupRef) before a new one is armed, and
 *  hideVeil clears it too so closing the panel mid-animation can't fire a
 *  centering move after the veil is gone. */
function centerOnSelectionWithRetry(
  map: maplibregl.Map,
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon,
  key: VeilSelectionKey,
  panelWidthShift: number,
  veilKeyRef: MutableRefObject<VeilSelectionKey | null>,
  centerRetryCleanupRef: MutableRefObject<(() => void) | null>,
): void {
  // At most one pending retry ever — a new selection (or a call that's
  // about to move the camera again) invalidates whatever was armed before.
  if (centerRetryCleanupRef.current) {
    centerRetryCleanupRef.current()
    centerRetryCleanupRef.current = null
  }

  const result = centerOnSelection(map, geometry, panelWidthShift)
  if (result !== 'skipped-easing') return

  const onMoveEnd = () => {
    centerRetryCleanupRef.current = null
    if (veilKeyRef.current !== key) return // selection changed since scheduling
    if (map.isEasing()) return // something else is animating — bail, don't chain another retry
    centerOnSelection(map, geometry, panelWidthShift)
  }
  map.once('moveend', onMoveEnd)
  centerRetryCleanupRef.current = () => map.off('moveend', onMoveEnd)
}

// Layer placement rule (spec): ABOVE parcel/dot/tract fills, BELOW basemap
// symbol/label layers, so road/place labels and pins stay readable over
// the dim. All layers this app draws are added at runtime (the raster
// basemap itself has none), so "first symbol layer currently in the
// style" is whichever label layer this component happened to add first —
// correct as long as this is computed AFTER the other layer-creation
// effects have run (it is; see the mount-order comment on the veil
// layer-setup effect below).
function firstSymbolLayerId(map: maplibregl.Map): string | undefined {
  const layers = map.getStyle()?.layers || []
  return layers.find((l: any) => l.type === 'symbol')?.id
}

/** The tile proxy's one-point-per-parcel layer (owner 11/21: one label per parcel). */
const PARCEL_LABEL_POINT_LAYER = 'gg_label_points'

/** World-covering polygon with one hole per outer ring of the selected
 *  parcel's geometry (Polygon → one hole; MultiPolygon → one per piece) —
 *  i.e. "dim everything except the parcel." */
function buildVeilFeatureCollection(
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon,
): GeoJSON.FeatureCollection {
  const holes: GeoJSON.Position[][] = []
  const addHole = (ring: GeoJSON.Position[] | undefined) => {
    if (!ring || ring.length < 3) return
    const first = ring[0]
    const last = ring[ring.length - 1]
    const closed = (first[0] === last[0] && first[1] === last[1]) ? ring : [...ring, first]
    holes.push(closed)
  }
  if (geometry.type === 'Polygon') {
    addHole(geometry.coordinates[0])
  } else {
    for (const poly of geometry.coordinates) addHole(poly[0])
  }
  return {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: {},
      geometry: { type: 'Polygon', coordinates: [VEIL_WORLD_RING, ...holes] },
    }],
  }
}

/** Same geometry, no holes — the pink highlight drawn over the parcel. */
function buildSelectFeatureCollection(
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon,
): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: [{ type: 'Feature', properties: {}, geometry }],
  }
}

function setVeilOpacityTransition(map: maplibregl.Map, durationMs: number): void {
  try { map.setPaintProperty(VEIL_FILL_LAYER, 'fill-opacity-transition', { duration: durationMs, delay: 0 }) } catch {/* layer gone */}
}

// Pin colors by sale status (matching mobile app)
const PIN_COLORS: Record<string, string> = {
  sold: '#f58cde',
  auction: '#2563eb',  // Royal blue for upcoming auctions
  listed: '#eab308',
  active: '#eab308',
  live: '#22c55e',
  pending: '#eab308',
  no_sale: '#9ca3af',
}
const DEFAULT_PIN_COLOR = '#eab308' // Yellow for NULL/unknown status (= listed)

// Anything currently IN the comparables report renders green (owner,
// 2026-08-06: "I need the + icon to be green if the parcel or tract is
// added to the comp report"). One constant so a parcel dot and a tract
// pin can never show two different greens; matches mobile's
// ComparablesMapView.js selected colour.
const COMP_SELECTED_COLOR = '#16A34A'

// Tract pins in the comp report render green, driven by a DATA EXPRESSION
// on the feature's own tractId — not by feature-state.
//
// OWNER BUG 2026-08-06 ("when I add a tract to the comp report the plus icon
// doesn't turn green"): the report highlight was applied with
// setFeatureState({source:'tract-pins', id}), but these features carry UUID
// ids, and feature-state on a plain GeoJSON source only takes effect for ids
// that are integers (or strings castable to one). Every one of those calls
// was silently a no-op — which is also why the pink "in report" ring it was
// supposed to draw never appeared either.
//
// The parcel dots already colour correctly because they use an expression,
// so this brings tracts onto the same mechanism instead of adding a
// promoteId and depending on feature-state semantics.
function buildTractPinColorExpr(reportIds?: Set<string> | null): any {
  const ids = reportIds ? Array.from(reportIds) : []
  if (ids.length === 0) return buildPinColorMatchExpression()
  return [
    'case',
    ['in', ['get', 'tractId'], ['literal', ids]],
    COMP_SELECTED_COLOR,
    buildPinColorMatchExpression(),
  ]
}

// Data-driven `circle-color` for the native tract-pin-circles layer.
// A MapLibre `match` over the `status` property using the EXACT same
// PIN_COLORS the old DOM pins used. Built once from PIN_COLORS so the
// two can never drift. Fallback = DEFAULT_PIN_COLOR (NULL/unknown).
function buildPinColorMatchExpression(): any {
  const expr: any[] = ['match', ['get', 'status']]
  for (const [status, color] of Object.entries(PIN_COLORS)) {
    expr.push(status, color)
  }
  expr.push(DEFAULT_PIN_COLOR)
  return expr
}

// ───────────────────────────────────────────────────────────────
// Rounded-pill sprite used behind county/town names. MapLibre
// symbol layers have no native text-background, so we register a
// 9-slice stretchable image and draw it with icon-image +
// icon-text-fit:'both'. The `content` + `stretchX/Y` describe the
// non-corner regions so corners stay crisp while the middle stretches.
// Default (no `fill`) matches the dark .aem-county-square look (dark
// fill, pink border) used for county badges. Town labels (phase 2,
// 2026-08-17) pass `fill:'#ffffff'` for a white pill with the SAME
// pink border — deliberately distinct from the county badge (owner
// ruling: white bg + black text + pink outline, vs. county's dark
// bg + white text) so the two are never mistaken for each other.
// ───────────────────────────────────────────────────────────────
function makePillSprite(opts: { border: string; fill?: string }): {
  image: { width: number; height: number; data: Uint8Array }
  options: any
} {
  const W = 32
  const H = 32
  const r = 8
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  const inset = 1.5
  const x = inset
  const y = inset
  const w = W - inset * 2
  const h = H - inset * 2
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
  ctx.fillStyle = opts.fill ?? 'rgba(15,15,18,0.86)'
  ctx.fill()
  ctx.lineWidth = 1.5
  ctx.strokeStyle = opts.border
  ctx.stroke()
  const img = ctx.getImageData(0, 0, W, H)
  return {
    image: { width: W, height: H, data: new Uint8Array(img.data.buffer) },
    options: {
      pixelRatio: 2,
      // The stretchable middle band (everything but the rounded corners).
      content: [r + 2, r + 2, W - r - 2, H - r - 2],
      stretchX: [[r + 2, W - r - 2]],
      stretchY: [[r + 2, H - r - 2]],
    },
  }
}


/**
 * Decide whether a tract returned by the API should actually render on the
 * map. Used by BOTH the cell-loader (viewport pans/zooms) and the chat-search
 * wide-query path so the two stay in lock-step.
 *
 * Rules in order:
 *   1. Must have a real polygon (≥3 points). Tracts without boundaries get
 *      dropped — otherwise we'd render markers at county centroids that look
 *      like phantom dots that "move" when re-renders shuffle co-located
 *      offsets.
 *   2. Auction-style listings whose date is in the past and where no result
 *      was ever recorded (sale_status is null/'auction'/'listed') are stale —
 *      hide them. The auction happened; we just don't have an outcome.
 *   3. With the "upcoming" date filter: hide post-sale statuses
 *      (sold/pending/no_sale).
 *   4. Default: show anything with a sale_status, OR a listed/live listing,
 *      OR a future auction date.
 */
function isAcceptableMapTract(t: ApiMapTract, isUpcomingFilter: boolean, now: Date): boolean {
  // Ring-shape-agnostic: a tract has a boundary if polygon_coordinates
  // normalizes to at least one ring with >=3 points, whether it's a
  // single flat ring or a multi-piece list of rings. A raw
  // `.length < 3` check on the outer array wrongly rejected multi-ring
  // tracts (2 rings < 3 → dropped from the map entirely).
  if (!toTractRings(t.polygon_coordinates).some(r => r.length >= 3)) {
    return false
  }
  const isAuctionListing = t.listing_type === 'auction'
  const auctionInPast = !!t.auction_date && new Date(t.auction_date as string) < now
  const unfinalized = !t.sale_status || ['auction', 'listed'].includes(t.sale_status)
  if (isAuctionListing && auctionInPast && unfinalized) return false

  if (isUpcomingFilter) {
    const postSaleStatuses = ['sold', 'pending', 'no_sale']
    return !t.sale_status || !postSaleStatuses.includes(t.sale_status)
  }
  const isListed = t.listing_status === 'listed' || t.listing_status === 'live'
  const hasFutureAuction = !!t.auction_date && new Date(t.auction_date as string) >= now
  return !!(t.sale_status || isListed || hasFutureAuction)
}

function formatCurrency(amount: number | null | undefined): string {
  if (!amount) return '—'
  return fmtMoney(amount)
}

// ───────────────────────────────────────────────────────────────
// 3-tier zoom bands. State tier uses DOM SVG silhouette badges
// (z ≤ STATE_TIER_MAX). County tier uses native symbol layer
// (COUNTY_TIER_MIN..TRACT_TIER_MIN). Tract tier uses native
// circle+symbol layers (z ≥ TRACT_TIER_MIN).
// ───────────────────────────────────────────────────────────────
const STATE_TIER_MAX = 6
const COUNTY_TIER_MIN = 6
const COUNTY_TIER_MAX = 9
const TRACT_TIER_MIN = 9
// Owner 11/12: tract pins (circle + price label + comp "+") first show at the
// same zoom as the pink parcel-sale dots (= parcel owner labels). The pink
// tract OUTLINES keep TRACT_TIER_MIN.
const TRACT_PIN_MIN_ZOOM = 12
// Owner 12/11: auction tracts' labels live in tract-pin-labels-auction; the
// plain tract-pin-labels layer shows every other tract (exploreMapTransform
// sets auctionLabel on each pin).
const TRACT_PIN_LABEL_BASE_FILTER = ['!=', ['get', 'auctionLabel'], 'yes']
const TRACT_PIN_AUCTION_LABEL_BASE_FILTER = ['==', ['get', 'auctionLabel'], 'yes']
// Owner 11/13: while a Goat Search is active its result pins (tract pins,
// the search's sale dots) show at ANY zoom; the search framed at county zoom
// showed nothing. Clearing the search brings the zoom-12 floor back.
// Owner 11/16: while building a comp report (subjectTractId set) the pins
// you pick comps from show from z9 again, as before 11/12. Both rules live
// in src/lib/pinZooms.ts (pinMinZoom), shared with the app.
// The server answers no sale dots for a box wider than this (Bill Sullivan
// crash, 11/13); don't ask for one when a search lets the dots load zoomed out.
const SALE_DOTS_MAX_SPAN_LAT = 15
const SALE_DOTS_MAX_SPAN_LNG = 20

// Town vector labels (phase 2, 2026-08-17). Layer minzoom — below this the
// 'town-labels' filter (see below) always evaluates false anyway, but
// setting it here too skips the layer's tile/placement work entirely below
// z6, matching the county-labels pattern.
const TOWN_LABEL_MIN_ZOOM = 6
// Population floor per zoom, used as the 'step' expression driving the
// layer's `filter` (one layer, not many — owner spec). Verified against
// real data, NOT accepted as-proposed: phase 1's original tiers (z6-7
// >=100k; z8 >=20k; z9-10 >=5k; z11 >=2k; z12+ >=500) were tried against
// the owner's own reference view — z9-10 over west-central Illinois,
// centered on Quincy — and >=5k at z9-10 excluded Carthage (2,441),
// Rushville (2,923), Havana (2,827), Mount Sterling (2,016), Pittsfield
// (4,072), and Winchester (1,494), every one of which the owner named as a
// town he expects to see there. Lowering the z9-10 floor to >=1,000
// includes all of them (checked against public/data/town-centroids.json:
// a realistic ~1.6°x1.2° viewport around Quincy renders ~26 labels at
// >=1,000, a readable count) while keeping the ladder monotonically
// decreasing as you zoom in — which forced z11/z12 down too (2,000/500
// were no longer BELOW the new z9-10 floor of 1,000, which would have
// made zooming in show FEWER towns, backwards). Final ladder: z6-7
// >=100k, z8 >=20k, z9-10 >=1,000, z11 >=500, z12 >=200, z13+ everything
// (pop=0 rows — 8 of them, degenerate Census rows — are excluded at every
// zoom by the leading `['>', ['get','pop'], 0]` filter clause).
// Owner 10/2: at the zoom where only Burlington / Galesburg / Quincy /
// Peoria showed (z8, the >=20k tier) he wants the SMALL towns too — the
// whole ladder moves two zoom steps earlier (one was not enough, checked 10/2). MapLibre's collision
// detection hides the overlaps, so the count stays readable.
const TOWN_LABEL_ZOOM_STEP_FILTER: any = [
  'step', ['zoom'],
  false,
  6, ['>=', ['get', 'pop'], 100000],   // multi-state view: unchanged
  7, ['>=', ['get', 'pop'], 1000],     // county view: the small towns too
  8, ['>=', ['get', 'pop'], 500],
  9, ['>=', ['get', 'pop'], 200],
  10, true,
]

type ZoomTier = 'state' | 'county' | 'tract'
function currentZoomTier(z: number): ZoomTier {
  if (z <= STATE_TIER_MAX) return 'state'
  if (z <= COUNTY_TIER_MAX) return 'county'
  return 'tract'
}

// Full-name → 2-letter abbr lookup for ALL US states. Used to match
// /data/us-states.json features (keyed by `properties.NAME`) to the
// state-counts API rows (keyed by 2-letter abbr).
const ALL_STATE_NAME_TO_ABBR: Record<string, string> = {
  Alabama: 'AL', Alaska: 'AK', Arizona: 'AZ', Arkansas: 'AR',
  California: 'CA', Colorado: 'CO', Connecticut: 'CT', Delaware: 'DE',
  'District of Columbia': 'DC',
  Florida: 'FL', Georgia: 'GA', Hawaii: 'HI', Idaho: 'ID',
  Illinois: 'IL', Indiana: 'IN', Iowa: 'IA', Kansas: 'KS',
  Kentucky: 'KY', Louisiana: 'LA', Maine: 'ME', Maryland: 'MD',
  Massachusetts: 'MA', Michigan: 'MI', Minnesota: 'MN',
  Mississippi: 'MS', Missouri: 'MO', Montana: 'MT', Nebraska: 'NE',
  Nevada: 'NV', 'New Hampshire': 'NH', 'New Jersey': 'NJ',
  'New Mexico': 'NM', 'New York': 'NY', 'North Carolina': 'NC',
  'North Dakota': 'ND', Ohio: 'OH', Oklahoma: 'OK', Oregon: 'OR',
  Pennsylvania: 'PA', 'Rhode Island': 'RI', 'South Carolina': 'SC',
  'South Dakota': 'SD', Tennessee: 'TN', Texas: 'TX', Utah: 'UT',
  Vermont: 'VT', Virginia: 'VA', Washington: 'WA',
  'West Virginia': 'WV', Wisconsin: 'WI', Wyoming: 'WY',
}
let _ABBR_TO_NAME: Record<string, string> | null = null
function abbrToName(abbr: string): string {
  if (!_ABBR_TO_NAME) {
    _ABBR_TO_NAME = {}
    for (const [name, a] of Object.entries(ALL_STATE_NAME_TO_ABBR)) {
      _ABBR_TO_NAME[a] = name
    }
  }
  return _ABBR_TO_NAME[abbr] || abbr
}

// Bbox of a state Feature (Polygon or MultiPolygon). Returns
// [[minLng, minLat], [maxLng, maxLat]] or null. Used both for the
// marker centroid and for sizing each badge to match the state's
// actual on-map extent at the current zoom.
function featureBbox(
  feature: any,
): [[number, number], [number, number]] | null {
  if (!feature?.geometry?.coordinates) return null
  const geom = feature.geometry
  let minLng = Infinity, minLat = Infinity
  let maxLng = -Infinity, maxLat = -Infinity
  const visit = (ring: number[][]) => {
    for (const [lng, lat] of ring) {
      if (lng < minLng) minLng = lng
      if (lng > maxLng) maxLng = lng
      if (lat < minLat) minLat = lat
      if (lat > maxLat) maxLat = lat
    }
  }
  if (geom.type === 'Polygon') {
    for (const ring of geom.coordinates) visit(ring as number[][])
  } else if (geom.type === 'MultiPolygon') {
    for (const poly of geom.coordinates) {
      for (const ring of poly as number[][][]) visit(ring)
    }
  } else {
    return null
  }
  if (!isFinite(minLng) || !isFinite(minLat)) return null
  return [[minLng, minLat], [maxLng, maxLat]]
}

// SVG path that STRETCHES across a 100×100 viewBox (no aspect-ratio
// centering). Combined with preserveAspectRatio="none" + a container
// sized to the projected bbox in pixels, the silhouette ends up
// perfectly aligned over the actual state on the map.
function featureToSvgPath(feature: any): string | null {
  if (!feature?.geometry?.coordinates) return null
  const geom = feature.geometry
  const rings: number[][][] = []
  if (geom.type === 'Polygon') {
    for (const ring of geom.coordinates) rings.push(ring as number[][])
  } else if (geom.type === 'MultiPolygon') {
    for (const poly of geom.coordinates) {
      for (const ring of poly as number[][][]) rings.push(ring)
    }
  } else {
    return null
  }
  if (!rings.length) return null
  let minLng = Infinity, minLat = Infinity
  let maxLng = -Infinity, maxLat = -Infinity
  for (const ring of rings) {
    for (const [lng, lat] of ring) {
      if (lng < minLng) minLng = lng
      if (lng > maxLng) maxLng = lng
      if (lat < minLat) minLat = lat
      if (lat > maxLat) maxLat = lat
    }
  }
  const w = maxLng - minLng
  const h = maxLat - minLat
  if (w <= 0 || h <= 0) return null
  const sx = 100 / w
  const sy = 100 / h
  const parts: string[] = []
  for (const ring of rings) {
    if (ring.length < 3) continue
    const cmds: string[] = []
    for (let i = 0; i < ring.length; i++) {
      const [lng, lat] = ring[i]
      const x = (lng - minLng) * sx
      const y = (maxLat - lat) * sy
      cmds.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`) // num-ok: SVG path pixels
    }
    cmds.push('Z')
    parts.push(cmds.join(' '))
  }
  return parts.join(' ')
}

// Fade-out then remove a batch of markers. Adds the .aem-leaving
// class to the INNER badge (not the maplibre shell, which holds the
// translate transform that positions the marker). 380ms later we
// call .remove().
function fadeOutAndRemove(markers: maplibregl.Marker[]): void {
  if (!markers.length) return
  const snapshot = [...markers]
  for (const m of snapshot) {
    const shell = m.getElement()
    const inner = shell?.firstElementChild as HTMLElement | null
    if (inner) inner.classList.add('aem-leaving')
  }
  setTimeout(() => {
    for (const m of snapshot) {
      try { m.remove() } catch {}
    }
  }, 380)
}

function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—'
  // Viewer's own time zone (owner 11/24); a bare date stays a calendar day.
  return formatAuctionDateTimeForViewer(dateStr, null)
}

export interface SaleDetail {
  id: string
  listingId?: string | null
  tractId?: string | null
  auctionDate?: string | null
  totalAcres?: number | null
  tillableAcres?: number | null
  companyName?: string | null
  // Parcel owner (Regrid). Distinct from companyName (a TRACT's listing
  // company) — never conflate the two, or an emailed report renders a
  // parcel's owner name under a "Company" label. See buildParcelSale /
  // buildDurableSale below and LandDetailPanel's owner row.
  owner?: string | null
  // Click point coordinates, so the backend can resolve a durable
  // parcel's polygon/owner/soil-rating by point-in-polygon when this
  // comp has no real ll_uuid (a Regrid tile `path`-only id or the
  // synthetic "parcel:lng,lat" click-point id). See buildParcelSale /
  // buildDurableSale below.
  latitude?: number | null
  longitude?: number | null
  salePrice?: number | null
  pricePerAcre?: number | null
  county: string
  state: string
  township?: string | null
  soilRating?: number | null
  /** Names the rating (PI / CSR2 / NCCPI / ...) so the popup can label
   *  the $/rating row per state. */
  soilRatingType?: string | null
  polygonCoordinates?: [number, number][] | [number, number][][] | null
  saleStatus?: string | null
  listingType?: string | null
  askingPrice?: number | null
  // 'sold' when pricePerAcre is sale-based, 'asking' when it's asking-based.
  // Always rendered as a tag so the two can never be confused.
  priceBasis?: 'sold' | 'asking' | null
  landType?: string | null
  landTypes?: string[] | null
  pctTillable?: number | null
  pricePerTillableAcre?: number | null
  pricePerSoilRating?: number | null
  /** The tract's ONE price (owner 11/17, src/lib/tractPrice.ts). */
  price?: import('@/lib/priceRules').ResolvedTractPrice | null
  sourceUrl?: string | null
  // Recorded county-recorder deed(s) folded into this tract because a
  // Regrid parcel-sale-dot's centroid sits inside the tract's own
  // polygon (comp-map coincident-dot collapse — see
  // recomputeCoincidentDeeds below). Undefined/empty = no underlying
  // deed, omit the section entirely.
  deeds?: RecordedDeed[]
}

// One county-recorder deed transfer folded under a GG tract because its
// Regrid parcel-sale-dot centroid landed inside the tract's polygon.
// acres/saleprice/saledate/pricePerAcre come straight off the durable dot
// payload (instant); owner is read synchronously off the live Regrid
// TILE feature at the dot's point (queryRenderedFeatures — see
// recomputeCoincidentDeeds) and is null + ownerLoading=true until that
// tile is loaded. (NOT /api/regrid/parcel?ll_uuid= — verified live to
// 404 for every durable-dot uuid.)
export interface RecordedDeed {
  ll_uuid: string
  saleprice: number | null
  saledate: string | null
  acres: number | null
  owner: string | null
  ownerLoading: boolean
  /** The server's print strings for this dot (figures.display) — the Recorded
   *  Deeds card renders these verbatim; no $/acre is computed client-side. */
  display?: ServerDisplay | null
  priceMode?: 'total' | 'per_acre' | null
}

// Value-equality for two Set<string>s — used by recomputeCoincidentDeeds
// to detect "nothing actually changed" so a repeat pass (idle/sourcedata
// retry with no new information) can skip every map mutation instead of
// re-running setData/setFeatureState unconditionally (AUDIT FIX, HIGH:
// an unconditional setData inside an idle-driven recompute re-fired
// 'idle' itself, an infinite idle -> recompute -> setData -> idle loop).
function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a === b) return true
  if (a.size !== b.size) return false
  for (const v of Array.from(a)) {
    if (!b.has(v)) return false
  }
  return true
}

// Value-equality for two deed lists (same order, same field values).
// durableDotsByIdRef / tractMapRef are both append-only accumulators
// (Map iteration order is insertion order and never reshuffles), so the
// SAME set of coincident dots always produces its per-tract array in the
// SAME relative order across recompute passes — a plain index-wise
// compare is safe, no need to sort or key-match first.
function recordedDeedsEqual(a: RecordedDeed[] | undefined, b: RecordedDeed[] | undefined): boolean {
  if (a === b) return true
  if (!a || !b) return false
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const x = a[i]
    const y = b[i]
    if (
      x.ll_uuid !== y.ll_uuid ||
      x.saleprice !== y.saleprice ||
      x.saledate !== y.saledate ||
      x.acres !== y.acres ||
      x.owner !== y.owner ||
      x.ownerLoading !== y.ownerLoading ||
      x.display !== y.display ||
      x.priceMode !== y.priceMode
    ) return false
  }
  return true
}


interface FilterState {
  // dateRange is the coarse preset ('all' | 'upcoming' | '1month' | '6months' |
  // '1year' | '18months' | '2years' | 'custom'). When set to 'custom' the
  // dateFrom / dateTo strings (YYYY-MM-DD) drive the auction/sale-date filter.
  dateRange: string
  dateFrom: string
  dateTo: string
  stateFilter: string
  countyFilters: string[]
  townshipFilters: string[]
  soilRatingMin: string
  soilRatingMax: string
  acreageMin: string
  acreageMax: string
  pctTillableMin: string
  pctTillableMax: string
  // Absolute tillable acres (not a percentage) — chat-only, no UI control
  // yet. Same registry-gated handling as pctTillableMin/Max everywhere it
  // appears (buildFilterParams, shouldHideParcelDotsForFilters, the
  // registry-gated clear sites).
  tillableAcresMin: string
  tillableAcresMax: string
  statuses: string[]
  landTypes: string[]
  // Chat-driven filters (no UI control yet — surfaced via Goat Search).
  // Empty string / null / [] means "not set".
  listingType: string                // 'auction' | 'private_treaty' | ''
  pricePerAcreMin: string
  pricePerAcreMax: string
  salePriceMin: string
  salePriceMax: string
  askingPriceMin: string
  askingPriceMax: string
  pricePerSoilRatingMin: string
  pricePerSoilRatingMax: string
  // Radius search (chat-only). Set together; partial values are ignored.
  nearLat: string
  nearLng: string
  radiusMiles: string
  // Tract shape (chat-only). Polygon vertex count.
  cornersMin: string
  cornersMax: string
  companyName: string
  buyer: string
  seller: string
  hasHouse: boolean | null
  hasBuildings: boolean | null
  hasPolygon: boolean | null
  keyword: string
  // Backend-authoritative sold-parcel-dots policy (2026-08-16). The
  // Goat Search resolver knows the full picture — sold-predicate framing,
  // the exactly-one-state soil_rating rule, every filter dimension a raw
  // parcel can/can't express — better than this client's local heuristic
  // (shouldHideParcelDotsForFilters, src/lib/parcelDotsFilterGate.ts) can
  // replicate. true/false = backend has ruled explicitly for THIS chat
  // response; null = unset (no chat response has set it yet — cold load,
  // or the Filter Panel, which never goes through chat and so never sets
  // this) and the client falls back to the local heuristic. Chat-only, no
  // UI control — same category as listingType/tillableAcresMin above.
  includeParcelDots: boolean | null
}

// The UNTOUCHED value of the date filter, deliberately NOT 'all'.
//
// Owner 2026-08-13: "if someone changes the filter to show parcel dots prior to
// 6 years, then we need to honor that." 'all' is a real user choice — the "All
// time" option in the panel — so it cannot double as "user has not chosen
// anything", or picking All time would silently keep the 6-year cap and there
// would be no way back to full history except a custom range.
export const DEFAULT_DATE_RANGE = 'default6y'

const INITIAL_FILTERS: FilterState = {
  // Not 'all' — see DEFAULT_DATE_RANGE. 'all' is the user's explicit All time.
  dateRange: DEFAULT_DATE_RANGE,
  dateFrom: '',
  dateTo: '',
  stateFilter: '',
  countyFilters: [],
  townshipFilters: [],
  soilRatingMin: '',
  soilRatingMax: '',
  acreageMin: '',
  acreageMax: '',
  pctTillableMin: '',
  pctTillableMax: '',
  tillableAcresMin: '',
  tillableAcresMax: '',
  statuses: [],
  landTypes: [],
  listingType: '',
  pricePerAcreMin: '',
  pricePerAcreMax: '',
  salePriceMin: '',
  salePriceMax: '',
  askingPriceMin: '',
  askingPriceMax: '',
  pricePerSoilRatingMin: '',
  pricePerSoilRatingMax: '',
  nearLat: '',
  nearLng: '',
  radiusMiles: '',
  cornersMin: '',
  cornersMax: '',
  companyName: '',
  buyer: '',
  seller: '',
  hasHouse: null,
  hasBuildings: null,
  hasPolygon: null,
  keyword: '',
  // Unset — see the FilterState field's doc comment. Every reset site
  // (Reset filters, chat clear_unspecified, state-change seed) spreads
  // this whole object back in, so includeParcelDots reliably returns to
  // "no backend ruling yet, use the local heuristic" every time.
  includeParcelDots: null,
}

// States and counties are now built dynamically from loaded tract data


// Default sale-date window for PINK PARCEL DOTS when the user has not set a
// date filter (owner 2026-08-13). Sold parcels older than this stop drawing —
// measured at 1,715,489 of 2,458,824 dated dots nationwide, i.e. ~70% fewer.
//
// Deliberately NOT a change to `dateRange`'s default: 'all' still means all,
// so picking "All time" in the panel really does show everything. This floor
// only applies while the date filter is untouched.
//
// It rides on `parcel_sale_from`, a parcel-ONLY backend parameter, never on
// `date_from`. The county-count endpoint applies date_from to the TRACT half
// too, where the predicate is `Listing.auction_datetime >= cutoff` — and
// NULL >= cutoff is false, so reusing date_from would silently erase every
// listing with no auction date (314 sold / 258 listed / 118 pending as of
// 2026-08-13). Because it lives in buildFilterParams, the dots and the county
// bubbles read the same value by construction — owner: "the circles and dots
// need to always agree with each other."
const DEFAULT_PARCEL_SALE_WINDOW_YEARS = 6

function defaultParcelSaleFrom(): string {
  const d = new Date()
  d.setFullYear(d.getFullYear() - DEFAULT_PARCEL_SALE_WINDOW_YEARS)
  return localIsoDate(d)
}

// Registry-gated scope (resolveParcelDataScope) lives in
// src/lib/mapFilterParams.ts with the soil / tillable / $-per-soil-point
// param rules — one definition for every map request and the filter panel.

function buildFilterParams(filters: FilterState, parcelDataStates?: string[] | null, allowedStates?: string[] | null) {
  const params: Record<string, string> = {}
  // parcelDataStates is no longer needed to decide what is SENT (see
  // src/lib/mapFilterParams.ts); kept in the signature so every call site
  // stays unchanged.
  void parcelDataStates
  // Untouched date filter -> apply the default parcel window. Any explicit
  // choice (a preset, a custom range, upcoming, or All time) means the user
  // has spoken and this stays off entirely.
  if (filters.dateRange === DEFAULT_DATE_RANGE) params.parcel_sale_from = defaultParcelSaleFrom()
  if (filters.dateRange === 'custom') {
    // Explicit user-entered window — only set the bounds we actually have
    // so a one-sided range (e.g. "since March 2024", no end date) works.
    if (filters.dateFrom) params.date_from = filters.dateFrom
    if (filters.dateTo) params.date_to = filters.dateTo
  } else if (filters.dateRange === 'upcoming') {
    params.date_from = localIsoDate()
  // DEFAULT_DATE_RANGE must be excluded here as well as 'all': it is not a
  // month preset, so it would fall through the ternary chain below to the
  // final `: 24` and silently send a 24-month date_from.
  } else if (filters.dateRange !== 'all' && filters.dateRange !== DEFAULT_DATE_RANGE) {
    const months = filters.dateRange === '1month' ? 1
      : filters.dateRange === '6months' ? 6
      : filters.dateRange === '1year' ? 12
      : filters.dateRange === '18months' ? 18
      : 24
    const cutoff = new Date()
    cutoff.setMonth(cutoff.getMonth() - months)
    params.date_from = localIsoDate(cutoff)
    // Also bound the upper end at today — without this, a "last 6 months"
    // query lets future-dated upcoming auctions through because the API
    // filter is just `auction_datetime >= cutoff` with no ceiling.
    params.date_to = localIsoDate()
  }
  if (filters.statuses?.length > 0) params.sale_status = filters.statuses.flatMap(s => s.split(',')).join(',')
  // Restricted user, no state chip picked (spec §3, owner 2026-09-15 item
  // 18): default state_abbr to the whole allowed list instead of leaving
  // it unsent — the server already withholds out-of-plan data regardless,
  // but sending it here keeps this fetch's own results (and any count it
  // drives) consistent with what the state chips/badges now show. An
  // explicit chip pick always wins outright.
  if (filters.stateFilter) params.state_abbr = filters.stateFilter
  else if (allowedStates && allowedStates.length > 0) params.state_abbr = allowedStates.join(',')
  if (filters.countyFilters?.length > 0) params.county_name = filters.countyFilters.join(',')
  if (filters.townshipFilters?.length > 0) params.township = filters.townshipFilters.join(',')
  // Soil rating, % tillable, tillable acres and $/soil point: always sent
  // when set, in every state scope — one shared rule, see
  // src/lib/mapFilterParams.ts (Goat Search audit 2026-11-17: these were
  // dropped for multi-state / non-registry searches and $/soil point was
  // never sent, so the map ignored filters Goat Search said it applied).
  Object.assign(params, parcelDataFilterParams(filters))
  if (filters.acreageMin) params.acreage_min = filters.acreageMin
  if (filters.acreageMax) params.acreage_max = filters.acreageMax
  if (filters.landTypes?.length > 0) params.land_types = filters.landTypes.join(',')
  // Chat-driven additions
  if (filters.listingType) params.listing_type = filters.listingType
  if (filters.pricePerAcreMin) params.price_per_acre_min = filters.pricePerAcreMin
  if (filters.pricePerAcreMax) params.price_per_acre_max = filters.pricePerAcreMax
  if (filters.salePriceMin) params.sale_price_min = filters.salePriceMin
  if (filters.salePriceMax) params.sale_price_max = filters.salePriceMax
  if (filters.askingPriceMin) params.asking_price_min = filters.askingPriceMin
  if (filters.askingPriceMax) params.asking_price_max = filters.askingPriceMax
  // Radius search: only forward when all three are present
  if (filters.nearLat && filters.nearLng && filters.radiusMiles) {
    params.near_lat = filters.nearLat
    params.near_lng = filters.nearLng
    params.radius_miles = filters.radiusMiles
  }
  if (filters.cornersMin) params.corners_min = filters.cornersMin
  if (filters.cornersMax) params.corners_max = filters.cornersMax
  if (filters.companyName) params.company_name = filters.companyName
  if (filters.buyer) params.buyer = filters.buyer
  if (filters.seller) params.seller = filters.seller
  if (filters.hasHouse !== null) params.has_house = String(filters.hasHouse)
  if (filters.hasBuildings !== null) params.has_buildings = String(filters.hasBuildings)
  // Always exclude tracts without polygon boundaries from the map.
  // Pins/badges/county counts only reflect tracts the user can
  // actually see outlined. Backend predicate is
  // Tract.polygon_coordinates.isnot(None).
  params.has_polygon = 'true'
  if (filters.keyword) params.keyword = filters.keyword
  return params
}

// Translate the filter-panel dateRange into the same {from, to} window
// buildFilterParams sends to the backend. Returned dates are YYYY-MM-DD
// strings; either side can be undefined when the active preset is open-
// ended (e.g. 'upcoming' has no upper bound). Both undefined → no date
// constraint (the 'all' preset).
function resolveDateWindow(filters: FilterState): {
  from?: string
  to?: string
  upcomingOnly: boolean
} {
  if (filters.dateRange === 'custom') {
    return { from: filters.dateFrom || undefined, to: filters.dateTo || undefined, upcomingOnly: false }
  }
  if (filters.dateRange === 'upcoming') {
    return { from: localIsoDate(), to: undefined, upcomingOnly: true }
  }
  if (filters.dateRange === 'all') {
    // Explicitly chosen "All time" — genuinely unbounded. Distinct from the
    // DEFAULT_DATE_RANGE default below, which is the whole point of having a
    // separate sentinel: picking All time has to be able to bring back the
    // pre-2020 dots.
    return { from: undefined, to: undefined, upcomingOnly: false }
  }
  if (filters.dateRange === DEFAULT_DATE_RANGE) {
    // Untouched filter -> the default 6-year sold-parcel window. Returned here
    // (not only as a query param) because this window ALSO drives the
    // client-side expression on the Regrid tile sale-dot layer via
    // buildRegridSaleDotFilter. Without it the server-side parcel_sale_from
    // would bound the z9-11 durable dots while zooming past z11 brought two
    // decades of dots straight back.
    return { from: defaultParcelSaleFrom(), to: undefined, upcomingOnly: false }
  }
  const months = filters.dateRange === '1month' ? 1
    : filters.dateRange === '6months' ? 6
    : filters.dateRange === '1year' ? 12
    : filters.dateRange === '18months' ? 18
    : 24
  const cutoff = new Date()
  cutoff.setMonth(cutoff.getMonth() - months)
  return {
    from: localIsoDate(cutoff),
    to: localIsoDate(),
    upcomingOnly: false,
  }
}

// Maplibre filter expression for the Regrid parcel-sale + pin layers.
// Mirrors the backend date filter so the dots respect the user's
// dateRange preset. Regrid's `saledate` is YYYY-MM-DD, so string lexical
// comparison matches chronological ordering. Missing saledate is
// coalesced to a sentinel that fails any active date check — so under
// "Last 6 months" we only show dots whose sale we can prove falls in
// the window.
// Comp report map exemption for the SALE-DOT layers. Owner 2026-08-13: "do not
// change the comp report map because we are going to leave it as-is." On this
// site the comp report map IS this component with a subject tract set, and old
// recorded sales are the entire point of the comparables flow — a 6-year cap
// would gut it. Swapping the default sentinel for an explicit 'all' makes
// resolveDateWindow return an unbounded window, exactly as before this change.
// 2026-09-08: the swap above is GONE. It made the panel say "Last 6 years"
// while the comp map showed every sale (owner bug report, mobile had the
// same). The comp map now STARTS at 'all' (see modeInitialFilters), which is
// what it always showed, so the label is true — and an explicit "Last 6
// years" pick filters like every other preset.
function saleDotFilters(f: FilterState, _inCompMode: boolean): FilterState {
  return f
}

function buildRegridSaleDotFilter(filters: FilterState, minAcres: number): any[] {
  const { from, to, upcomingOnly } = resolveDateWindow(filters)
  // "Upcoming auctions" can't match recorded past sales — return a
  // constant-false expression so all parcel dots vanish.
  if (upcomingOnly) return ['==', ['literal', 1], ['literal', 0]]
  // Why the explicit ['has', ...] guards instead of coalesce: maplibre's
  // to-number(null) returns 0, not null, so a coalesce chain like
  // [coalesce, to-number(get ll_gisacre), to-number(get gisacre), 0]
  // never falls through — if ll_gisacre is missing the first term is 0
  // (not null), coalesce takes it, and the parcel fails 0 >= 20 even
  // though gisacre is populated. Matches the pattern the parcel-label
  // layer above uses for the same fields.
  const expr: any[] = [
    'all',
    ['has', 'saleprice'],
    ['>', ['to-number', ['get', 'saleprice']], 0],
    // OWNER RULE 2026-08-06: "every time the parcel tile shows a sale price
    // AND a sale date, we HAVE to have a pink dot". Price alone is not
    // enough — without this a priced parcel with no recorded date drew a
    // dot the label couldn't justify. Only the from/to window used to touch
    // saledate, so on "All time" (no window) there was no date check at all.
    ['has', 'saledate'],
    ['!=', ['coalesce', ['get', 'saledate'], ''], ''],
  ]
  // LOCATION (state / county / township).
  //
  // This is the gap that got this whole layer disabled on 2026-08-03:
  // "its filter is location-blind — it showed EVERY county's dots once
  // zoomed in far enough, ignoring an active county filter."
  //
  // The tile has no state/county columns, but every feature carries
  // `path` = /us/<st>/<county>/<township>/<parcel>. MapLibre's ['in', a, b]
  // does substring matching when b is a string, so the path IS the
  // location index. Slashes on both sides keep 'in' from matching 'indiana'
  // inside another word, and county/township are lowercased with spaces to
  // dashes to match Regrid's path format.
  const pathSeg = (v: string) => v.trim().toLowerCase().replace(/\s+/g, '-')
  const st = (filters.stateFilter || '').trim().toLowerCase()
  if (st) {
    const counties = (filters.countyFilters || []).filter(Boolean)
    const townships = (filters.townshipFilters || []).filter(Boolean)
    if (townships.length > 0) {
      // Township names are not unique across counties, so each alternative
      // pins the state too. Regrid's path is /us/<st>/<county>/<township>/…
      expr.push(['in', `/us/${st}/`, ['get', 'path']])
      expr.push(['any', ...townships.map(t =>
        ['in', `/${pathSeg(t)}/`, ['get', 'path']] as any)])
    } else if (counties.length > 0) {
      expr.push(['any', ...counties.map(c =>
        ['in', `/us/${st}/${pathSeg(c)}/`, ['get', 'path']])])
    } else {
      expr.push(['in', `/us/${st}/`, ['get', 'path']])
    }
  }
  // Acreage floor + the user's Acreage filter range. The baseline floor
  // (minAcres) hides tiny non-comp parcels; the user's acreageMin/Max
  // from the Filters panel narrows further. We fold the user's min into
  // the floor (take the larger) and apply the user's max as a ceiling.
  // Without this the "+" comp pins ignored the Acreage filter entirely
  // even though the parcel labels/fill respected it.
  const userAcresMin = filters.acreageMin ? parseFloat(filters.acreageMin) : NaN
  const userAcresMax = filters.acreageMax ? parseFloat(filters.acreageMax) : NaN
  const effectiveMin = Math.max(
    minAcres > 0 ? minAcres : 0,
    Number.isFinite(userAcresMin) ? userAcresMin : 0,
  )
  const hasMaxAcres = Number.isFinite(userAcresMax)
  // The parcel's acreage value, guarding against maplibre's to-number(null)
  // → 0 (see the ['has', ...] note above): falls back through ll_gisacre →
  // gisacre, and yields -1 when neither is present so any active acre
  // guard fails (we don't want acreage-less parcels passing a max/min).
  const acreVal: any = ['case',
    ['has', 'll_gisacre'], ['to-number', ['get', 'll_gisacre']],
    ['has', 'gisacre'], ['to-number', ['get', 'gisacre']],
    -1,
  ]
  if (effectiveMin > 0) {
    expr.push(['any', ['has', 'll_gisacre'], ['has', 'gisacre']])
    expr.push(['>=', acreVal, effectiveMin])
  }
  if (hasMaxAcres) {
    expr.push(['any', ['has', 'll_gisacre'], ['has', 'gisacre']])
    expr.push(['<=', acreVal, userAcresMax])
  }
  // Date window — apply from/to when the user set a timeframe preset,
  // otherwise no date floor. (This used to be described as matching the
  // parcel LABEL layer; since 2026-07-30 the label/fill/line layers carry
  // no user filter at all, so the dots are now the only thing a date
  // window narrows.)
  //
  // There is intentionally NO hardcoded 3-year floor anymore. The old
  // floor hid every parcel whose sale was older than 3 years even though
  // its sale-date label was still drawn on the map — so on "All time"
  // (almost all sales > 3 yrs old) the dots vanished entirely while the
  // labels showed. The dots must mark every priced parcel the labels do.
  if (from) {
    expr.push(['>=', ['coalesce', ['get', 'saledate'], ''], from])
  }
  if (to) {
    expr.push(['<=', ['coalesce', ['get', 'saledate'], '9999-12-31'], to])
  }
  // Sale price min/max from the filter panel. Skip when the input is
  // empty/non-numeric so the user clearing the field re-shows
  // everything. The expression already requires saleprice > 0 above,
  // so we don't need to re-check for presence here.
  const priceMin = filters.salePriceMin ? parseFloat(filters.salePriceMin) : NaN
  const priceMax = filters.salePriceMax ? parseFloat(filters.salePriceMax) : NaN
  if (Number.isFinite(priceMin)) {
    expr.push(['>=', ['to-number', ['get', 'saleprice']], priceMin])
  }
  if (Number.isFinite(priceMax)) {
    expr.push(['<=', ['to-number', ['get', 'saleprice']], priceMax])
  }
  return expr
}

// Canvas-drawn pink dot used as the Regrid parcel-sale marker icon. We
// use a SYMBOL layer with this icon (one per polygon centroid) instead
// of a `circle` layer — a circle layer bound to a polygon source draws a
// dot at every vertex, which traced the parcel boundary lines with dots.
// The pink fill + white ring deliberately matches the Sold tract HTML
// pins (.comp-marker-pin, background #f58cde) so the two look identical
// on the explore map. In comparables mode we overlay a white "+" on top.
const PARCEL_SALE_DOT_IMAGE = 'parcel-sale-dot'
// Green twin of the dot sprite, for a parcel already in the comp report.
// A symbol layer's icon can't be recoloured by paint the way a circle layer's
// fill can, so "selected" is a SECOND image chosen by a data expression —
// see PARCEL_SALE_DOT_ICON_EXPR.
const PARCEL_SALE_DOT_SELECTED_IMAGE = 'parcel-sale-dot-selected'
function ensureParcelSaleDotSelectedImage(map: maplibregl.Map) {
  if (map.hasImage(PARCEL_SALE_DOT_SELECTED_IMAGE)) return
  const size = 36
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const c = size / 2
  ctx.beginPath()
  ctx.arc(c, c, c - 4, 0, Math.PI * 2)
  ctx.fillStyle = COMP_SELECTED_COLOR
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = '#ffffff'
  ctx.stroke()
  const img = ctx.getImageData(0, 0, size, size)
  try { map.addImage(PARCEL_SALE_DOT_SELECTED_IMAGE, img, { pixelRatio: 2 }) } catch {/* racing call */}
}

// icon-image for the tile sale-dot layer: green when this parcel is in the
// report, pink otherwise.
//
// The report keys a tile parcel by `path` — onPinClick builds
// `parcelId = ll_uuid || props.path`, and Regrid's custom tiles never
// populate ll_uuid, so it is always the path. reportIds therefore holds
// paths for parcels (and tract uuids for tracts, which simply never match
// a path here).
function buildParcelSaleDotIconExpr(reportIds?: Set<string> | null): any {
  const ids = reportIds ? Array.from(reportIds) : []
  if (ids.length === 0) return PARCEL_SALE_DOT_IMAGE
  return [
    'case',
    ['in', ['get', 'path'], ['literal', ids]],
    PARCEL_SALE_DOT_SELECTED_IMAGE,
    PARCEL_SALE_DOT_IMAGE,
  ]
}

function ensureParcelSaleDotImage(map: maplibregl.Map) {
  if (map.hasImage(PARCEL_SALE_DOT_IMAGE)) return
  const size = 36 // rendered at pixelRatio 2 → 18px at icon-size 1
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const c = size / 2
  ctx.beginPath()
  ctx.arc(c, c, c - 4, 0, Math.PI * 2)
  ctx.fillStyle = '#f58cde' // == PIN_COLORS.sold
  ctx.fill()
  ctx.lineWidth = 3
  ctx.strokeStyle = '#ffffff'
  ctx.stroke()
  const img = ctx.getImageData(0, 0, size, size)
  try { map.addImage(PARCEL_SALE_DOT_IMAGE, img, { pixelRatio: 2 }) } catch {/* added by a racing call */}
}


interface ExploreMapProps {
  height?: string
  homeState?: string
  homeCounty?: string
  /** Premium_state gate (owner 2026-09-15, item 18): 2-letter state
      abbrevs this account is subscribed to, or null for staff/firms
      (unlimited) — see @/lib/stateAccess, the source of truth this is
      read from in the parent (access/page.tsx, listings/page.tsx).
      Drives the state-gate banner, out-of-state dimming on the Regrid
      parcel layers, and the state-chip/county-list restriction below. */
  allowedStates?: string[] | null
  portalMode?: boolean
  externalFilterOpen?: boolean
  /** Reports how many filter controls differ from default (for the nav bar's Filters badge). */
  onActiveFilterCountChange?: (count: number) => void
  onFilterOpenChange?: (open: boolean) => void
  onViewListing?: (listingId: string) => void
  onTractSelected?: (tract: SaleDetail) => void
  /** Task #26 (one click, one panel): fires whenever this map opens its
      own parcel/land detail panel (setLandDetail non-null). In portalMode
      the Tract Detail slide-out lives in the PARENT page's own state
      (selectedTract, driven by onTractSelected) — this map has no way to
      close that panel itself, so the parent must be told to close it. */
  onLandDetailOpen?: () => void
  /** Tract Spotlight veil, portalMode (generalized 2026-08-17): in
      portalMode the Tract Detail slide-out is NOT this component's own
      state — onTractSelected hands the click off to the PARENT page's
      `selectedTract`, which renders its own LEFT-docked panel entirely
      outside this tree (see access/page.tsx). The veil/centering logic
      lives here and needs to know "is a tract currently selected, and
      which one" to drive itself — this prop is that read-only mirror.
      Pass the parent's own `selectedTract` state straight through; pass
      null/undefined when nothing is selected or outside portalMode. Not
      used to control the panel itself (onTractSelected/onLandDetailOpen
      still own that) — purely the veil's read model. */
  externalTractSelection?: SaleDetail | null
  onToggleReport?: (tract: SaleDetail) => void
  /** Drag-to-report (owner 2026-10-27): the user pressed and held a parcel or
      tract and dropped it on the report panel. The row is built exactly as
      the + Report button builds it. */
  onDragToReport?: (row: SaleDetail) => void
  /** fired the moment a drag is captured, so the page can open the report
      panel (the drop target) if it is closed */
  onDragToReportStart?: () => void
  onView3DTerrain?: (tractId: string, tractName: string) => void
  isInReport?: (tractId: string) => boolean
  reportIds?: Set<string>
  /** Report rows in panel order (owner 2026-10-29): each gets a yellow numbered
      box on the map at its coordinate, matching the number on its card. */
  reportRows?: Array<{ id: string; latitude?: number | null; longitude?: number | null; polygonCoordinates?: any }>
  /** Owner 11/22: a tapped report card. Flies to the row, highlights it and
   *  opens its details panel (parcel, tract or saved tract). New nonce = new tap. */
  focusReportRow?: { row: { id: string; tractId?: string | null; savedId?: string | null; llUuid?: string | null; latitude?: number | null; longitude?: number | null; polygonCoordinates?: any }; nonce: number } | null
  onFiltersApplied?: (filters: { stateFilter: string; countyFilters: string[] }) => void
  zoomToLocation?: { lat: number; lng: number; zoom: number } | null
  /** Called once the map has flown to `zoomToLocation`, so the page can
   *  clear it (no timer: a slow first map load must never drop it). */
  onZoomToLocationDone?: () => void
  /** Fit the map to a polygon's bounds. Bumped via `nonce` so the same
      coords retrigger if the user clicks the same listing/tract twice.
      `coords` is a single ring OR a list of rings (multi-piece tract) —
      see toRings in @/lib/polygonRings. */
  zoomToBoundsSignal?: { coords: [number, number][] | [number, number][][]; nonce: number } | null
  /** Polygon to overlay even if the tract isn't in the map's filter
      set — set when the user picks a tract from a slide-out so its
      boundary always shows up after a zoom-to-tract action. Same
      single-ring-or-list-of-rings shape as zoomToBoundsSignal.coords. */
  pinnedTractPolygon?: { id: string; coords: [number, number][] | [number, number][][] } | null
  /** Parcel slide-out "Find Comps": hands the parcel up to the page, which
      enters parcel-subject comp mode. Absent = no button. */
  onFindParcelComparables?: (p: { ll_uuid: string; county: string; state: string; lat: number | null; lng: number | null; saved_id?: string }) => void
  /** Owner 11/3: open a saved comp report from the Saved Projects panel. */
  onOpenSavedReport?: (id: string) => void
  /** Owner 11/15: Saved Reports "+ New" opens the comp report panel. */
  onOpenReportPanel?: () => void
  subjectTractId?: string | null
  subjectTractLocation?: { lat: number; lng: number } | null
  resetFiltersSignal?: number
  /** AI chat hook: when this object changes, merge its keys into the
      current FilterState. Pass a fresh object each call (not just a
      changed property of the same object). */
  // preserveCamera: apply/clear filters WITHOUT moving the camera (Find Comps).
  applyExternalFilters?: { filters: Partial<FilterState>; clearUnspecified?: boolean; preserveCamera?: boolean; nonce: number } | null
  /** Bumped externally when the user submits a chat query. Triggers
      the map's search animation immediately, BEFORE the
      applyExternalFilters payload arrives (which can take 1-2s for the
      Claude tool-use call to come back). */
  chatSearchStartSignal?: number
  /** Fires when the chat-filter response arrives (any shape). Needed
      so analytics responses (which never apply filters and never run
      the wide-bbox query) can still stop the loading animation. */
  chatSearchEndSignal?: number
  /** Once per Goat Search, when it is completely over (answer, error or
      Stop). tookOverMap = its answer replaced what the map shows. When it
      did NOT, downloads of the earlier search that were stopped the moment
      this one was sent are run again (12/19 incident fix). */
  chatSearchSettled?: { nonce: number; tookOverMap: boolean } | null
  /** Fires when the post-chat-search wide-bbox tract fetch settles with
      no usable result — either zero matches (kind 'info') or the fetch
      itself failing (kind 'err') — after the chat-filter call itself
      already succeeded and the user saw a "Filters applied" toast.
      Without this the map silently never updates and the user has no
      idea the search didn't actually load results. Not called for
      AbortError (a superseded query). kind defaults to 'err' when
      omitted by an older caller. */
  onChatSearchError?: (message: string, kind?: 'info' | 'err') => void
  /** Owner "show on map" chat-search result. Renders `dots` as a
      distinct-purple native circle layer, zooms to `bbox`, and shows a
      dismissible chip built from `reply`. `nonce` retriggers the
      fitBounds even if the same owner is searched twice in a row. */
  ownerParcelsResult?: { data: OwnerParcelsResponse; reply: string; nonce: number } | null
  /** A Goat Search is on the map (the search bubble is showing). Its
      result pins then show at any zoom (owner 11/13). */
  searchActive?: boolean
  /** "Show Owned Ground" (2026-08-18): LandDetailPanel's button bubbles up
      here; the parent fetches /api/parcels/owned-by and feeds the result
      back down via ownerParcelsResult — the same pipeline a Goat Search
      owner lookup uses, so the dots/chip/fitBounds behavior is identical. */
  onShowOwnedGround?: (ownerName: string, state?: string | null, county?: string | null) => void
  comparableVisibleIds?: Set<string> | null
  neighborParcels?: {
    geometry: [number, number][]
    owner: string
    acres: number | null
    apn: string
    source?: string
    county?: string | null
    state?: string | null
    township?: string | null
    // The fields below are returned by the API but currently not shown in
    // the popup. Left in the type so they're available when we re-enable
    // additional rows in the future.
    soil_rating?: number | null
    tillable_acres?: number | null
    sale_price?: number | null
    sale_date?: string | null
    last_transfer_date?: string | null
    assessed_value_total?: number | null
    assessed_value_land?: number | null
    assessed_value_improvement?: number | null
    assessed_value_ag?: number | null
    annual_tax?: number | null
    use_code?: string | null
    use_description?: string | null
    zoning?: string | null
  }[] | null
  neighborsLoading?: boolean
  /** Shared-link pin (2026-09-08): mobile app share links carry
      ?focusLat&focusLng&focusZoom&pin=1 (see access/page.tsx). When set,
      seeds the Utilities panel's pin (see the pin state below) at the
      coords — the camera fly-to is already handled by the existing
      zoomToLocation prop, this just draws the pin once the camera gets
      there. Pass null/undefined to remove it. */
  sharedPin?: { lat: number; lng: number } | null
  /** Utilities panel "Goat Search" tile (2026-09-08): the panel closes
      itself and calls this so the parent (access/page.tsx) can open/focus
      its own MapChatPanel pill — that component lives as a sibling of
      ExploreMap, not a child, so it can't be opened directly from here. */
  onOpenGoatSearch?: () => void
  /** Utilities panel open/close trigger (2026-09-08 owner ruling: the
      trigger moved from a floating map button into the top pill nav,
      PortalNavBar's "Utilities" item next to Watchlist — see
      access/page.tsx). The panel's own state (open/view/pin/etc.) still
      lives inside this component; the parent only bumps this nonce to
      toggle it, same pattern as onOpenGoatSearch/openSignal. */
  utilitiesToggleSignal?: number
  /** Mailings (owner 12/4): bumped by the top-bar Mailings button. */
  mailingsOpenSignal?: number
  /** Back from the card page: the mailing order to pick up again. */
  mailingsResumeId?: string | null
  onMailingsActiveChange?: (open: boolean) => void
  /** Reports whether the nav-bar item should render pink: true while the
      panel is open, or a pin exists, or a non-default layer/year is
      active. The parent mirrors this into PortalNavBar's active styling
      since that state lives inside this component. */
  onUtilitiesActiveChange?: (active: boolean) => void
  /** Map It entered/left: the page hides the Goat Search dock meanwhile. */
  onMappingModeChange?: (active: boolean) => void
  /** Open Map It on an auction tract's boundary (owner 11/5). A new `key`
   *  starts a new session; ignored unless the user can use Map It. */
  mapItTractRequest?: { key: string; geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon; name: string; state: string | null; tractId: string | null; statedAcres: number | null } | null
  /** Tells the page whether this user can use Map It (same gate as the
   *  parcel panel's Map It button), so the tract panel can show its own. */
  onMapItAccessChange?: (ok: boolean) => void
  /** /go Quick-Draw share: outlines this ring on the map and fits the
      camera to it. [lng, lat] pairs, same convention as
      zoomToBoundsSignal/pinnedTractPolygon's coords. Does not need to be
      closed (first === last) — the render effect closes it. */
  sharedArea?: [number, number][] | null
}

// CDL_PALETTE, CDL_LEGEND_ROWS and buildCropColorExpr moved to mapOverlays.ts
// (10/6) so the Configurable Mapping screen's Layers button shares them.

// ── UtilityTile — one 3-per-row tile in the Utilities panel (owner
// 2026-09-08: same look as the mobile app — #111 tile, 1px #333 border,
// radius 12, icon over a 12px regular-weight label, pink #F58CDE when
// active) ────────────────────────────────────────────────────────────────
/** My Maps menu section label (owner 11/15). */
function MyMapsSectionLabel({ children, first = false }: { children: React.ReactNode; first?: boolean }) {
  return (
    <div style={{ padding: first ? '2px 2px 8px' : '18px 2px 8px', fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', color: '#A1A1AA', textTransform: 'uppercase' }}>
      {children}
    </div>
  )
}

/** "+ New Project" / "+ New Product" — solid pink, black text. */
function MyMapsCreateButton({ label, onClick, testId }: { label: string; onClick: () => void; testId: string }) {
  return (
    <button type="button" data-testid={testId} onClick={onClick}
            style={{ height: 48, borderRadius: 12, border: 'none', background: '#F58CDE', color: '#000', fontSize: 14, fontWeight: 600,
                     display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, cursor: 'pointer', fontFamily: 'inherit' }}>
      <PlusIcon size={16} strokeWidth={2.6} /> {label}
    </button>
  )
}

/** One "My Saved" row: icon, label, count, chevron. */
function MyMapsRow({ icon, label, count, onClick, testId, last = false }: {
  icon: React.ReactNode; label: string; count?: number | null; onClick: () => void; testId: string; last?: boolean
}) {
  return (
    <button type="button" data-testid={testId} onClick={onClick}
            style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, height: 50, padding: '0 12px', background: 'none', border: 'none',
                     borderBottom: last ? 'none' : '1px solid rgba(255,255,255,0.06)', color: '#fff', fontSize: 14, fontWeight: 500,
                     textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }}>
      {icon}
      <span style={{ flex: 1 }}>{label}</span>
      {count != null && <span data-testid={`${testId}-count`} style={{ fontSize: 13, color: '#A1A1AA' }}>{fmtCount(count)}</span>}
      <ChevronRightIcon size={16} color="#71717A" />
    </button>
  )
}

function UtilityTile({
  icon,
  label,
  active = false,
  onClick,
}: {
  icon: React.ReactNode
  label: string
  active?: boolean
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        height: 72,
        borderRadius: 12,
        // A visible fill so the tiles read as buttons, not outlines on the
        // dark panel (owner 2026-10-08). Active = pink tint.
        // Owner 10/8: a little gradient, not a flat colour — lighter at the
        // top, darker at the bottom, pink-tinted when active.
        // Selected (owner 10/8): white face, icon + words + border stay pink.
        background: active
          ? 'linear-gradient(180deg, #ffffff 0%, #f1f1f1 100%)'
          : 'linear-gradient(180deg, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.06) 100%)',
        border: `1px solid ${active ? '#F58CDE' : 'rgba(255,255,255,0.22)'}`,
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08), 0 1px 2px rgba(0,0,0,0.4)',
        color: active ? '#F58CDE' : '#fff',
        cursor: 'pointer',
      }}
    >
      {icon}
      <span style={{ fontSize: 12, fontWeight: 400 }}>{label}</span>
    </button>
  )
}

// ── Pin card text helpers — same placeholder-string filtering as
// parcelDetailFields.deriveParcelDetail (Regrid signals "no situs
// address" with a literal string like "NOT AVAILABLE", not null), kept
// local here since deriveParcelDetail's version isn't exported. Operate
// on the /api/regrid/parcel `parcel` record. ─────────────────────────────
const PIN_ADDRESS_PLACEHOLDER = /^(n\/?a|not\s*available|not\s*provided|not\s*applicable|unavailable|unknown|none|null|nil|-+|\.+)$/i
function cleanPinText(v: unknown): string {
  const str = (v == null ? '' : String(v)).trim()
  return (!str || PIN_ADDRESS_PLACEHOLDER.test(str)) ? '' : str
}
function pinAddressLine(parcel: any): string {
  return cleanPinText(parcel?.address)
}
function pinCityLine(parcel: any): string {
  return [
    titleCase(cleanPinText(parcel?.scity) || cleanPinText(parcel?.city)),
    [cleanPinText(parcel?.state2) || cleanPinText(parcel?.state), cleanPinText(parcel?.szip5) || cleanPinText(parcel?.szip)]
      .filter(Boolean)
      .join(' '),
  ].filter(Boolean).join(', ')
}

const pinActionButtonStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 8,
  height: 40,
  borderRadius: 8,
  border: '1px solid #333',
  background: '#111',
  color: '#fff',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
}

// Owner 12/15: every Set Pin pin (dropped, shared, saved) and the placing
// cursor is the pink goat pin from Mailings (goatSetPin.tsx, built from
// mailingsPin.ts), was red. Its tip sits exactly on the clicked spot at
// every zoom (anchor bottom + MAIL_PIN_TIP_OFFSET); the cursor's hotspot is
// the same tip.

/** Every project a saved farm is in (v2: `projects`; older API: its one project_id). */
function tractProjectIds(t: PortfolioTract): string[] {
  return t.projects?.length ? t.projects.map(p => p.id) : (t.project_id ? [t.project_id] : [])
}

export default function ExploreMap({ height = 'calc(100vh - 220px)', homeState, homeCounty, allowedStates, portalMode = false, externalFilterOpen, onFindParcelComparables, onActiveFilterCountChange, onFilterOpenChange, onViewListing, onTractSelected, onLandDetailOpen, externalTractSelection, onToggleReport, onDragToReport, onDragToReportStart, onView3DTerrain, isInReport, reportIds, reportRows, focusReportRow, onFiltersApplied, zoomToLocation, onZoomToLocationDone, zoomToBoundsSignal, pinnedTractPolygon, subjectTractId, subjectTractLocation, resetFiltersSignal, applyExternalFilters, chatSearchStartSignal, chatSearchEndSignal, chatSearchSettled, onChatSearchError, ownerParcelsResult, searchActive = false, onShowOwnedGround, comparableVisibleIds, neighborParcels, neighborsLoading, sharedPin, sharedArea, onOpenGoatSearch, utilitiesToggleSignal, mailingsOpenSignal, mailingsResumeId, onMailingsActiveChange, onUtilitiesActiveChange, onMappingModeChange, onOpenSavedReport, onOpenReportPanel, mapItTractRequest, onMapItAccessChange }: ExploreMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const stateMarkersRef = useRef<maplibregl.Marker[]>([])
  const countyMarkersRef = useRef<maplibregl.Marker[]>([])
  // Today's-auction green dots — DOM markers (2D only) so they paint above
  // the state silhouette DOM badges (DOM always paints above the GL canvas,
  // which is why the native today-pin-core/today-pin-pulse GL layer sat
  // BEHIND the silhouettes). The GL layer is kept for 3D mode, where the
  // silhouettes are already suppressed. See the today-marker build effect
  // and the 3D toggle effect for the show/hide wiring.
  const todayMarkersRef = useRef<maplibregl.Marker[]>([])
  const reportNumberMarkersRef = useRef<maplibregl.Marker[]>([])
  // Filter-active per-county count bubbles (number + "tracts" label),
  // shown when zoomed too low for individual tract dots.
  const countyCountMarkersRef = useRef<maplibregl.Marker[]>([])
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Debounce timer + request-generation counter for the durable-dots
  // fetch (z9-10 gap), mirroring debounceTimerRef's pattern above so a
  // stale in-flight response can never overwrite a newer one.
  const durableDotsDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const durableDotsGenRef = useRef(0)
  // Accumulator keyed by dot id (ll_uuid): dots must never reload once
  // loaded (owner rule). Each viewport fetch MERGES into this map instead
  // of replacing the layer, so panning off-screen and back shows the same
  // dots instantly instead of blinking/refetching. Cleared only when the
  // filter changes (see the fetch effect's dependency array below) — a
  // changed filter changes which parcels qualify, so the old union is stale.
  const durableDotsByIdRef = useRef<Map<string, GeoJSON.Feature>>(new Map())
  // Wide views load dots without their print text; a deed shown on a tract card
  // asks once for its small box (see recomputeCoincidentDeeds).
  const deedDisplayAskedRef = useRef<Set<string>>(new Set())
  const fetchDeedDisplayRef = useRef<((uuid: string, lng: number, lat: number) => void) | null>(null)
  // Size of the accumulator the LAST time it was pushed to the GL source.
  // -1 = "the source does not match the accumulator, push regardless".
  //
  // OWNER BUG 2026-08-06 ("super glitchy when I zoom in and out — takes a
  // couple seconds to respond, then jumps to the next zoom level without
  // animating"): explore mode pushed the ENTIRE accumulator on every dots
  // response, even when the response added nothing new. Building a fresh
  // 140k-feature array and serialising it to the map worker takes seconds
  // and blocks the main thread, so the zoom animation drops every frame and
  // snaps to its end state. Dots are immutable per id, so an unchanged size
  // means the source already holds exactly these features and the push is
  // pure waste. Every clear site below resets this to -1, so a clear
  // followed by a same-size refill can never be mistaken for "unchanged".
  const durableDotsPushedSizeRef = useRef(-1)
  // Cells we've FULLY loaded (got all matching tracts back, didn't hit
  // the per-cell 1000 cap). Future moveends won't re-fetch these.
  const loadedCellsRef = useRef<Set<string>>(new Set())
  // Cells currently being fetched. Prevents duplicate concurrent
  // requests when many moveend events overlap. A cell only graduates
  // into `loadedCellsRef` if its fetch SUCCEEDED and wasn't capped.
  // Failed / capped fetches drop out of `loadingCellsRef` without
  // being added to `loadedCellsRef`, so a future moveend can retry.
  const loadingCellsRef = useRef<Set<string>>(new Set())
  const tractMapRef = useRef<Map<string, ApiMapTract>>(new Map())
  // Generation counter for the shared tract result set (tractMapRef /
  // `tracts`). Bumped every time tractMapRef is reset — chat search,
  // filter-panel apply/reset, comp-mode toggle, state/county/township
  // quick-filter clicks. Every async tract fetch (loadTractsForBounds
  // AND the chat-search wide-bbox fetch) captures the generation it
  // started under and discards its response if a NEWER reset has since
  // superseded it. Without this, a slow/stale fetch kicked off BEFORE a
  // filter change (the initial page-load fetch, or a moveend fetch
  // queued right before the user submits a Goat Search) can resolve
  // AFTER the newer search has narrowed the map and silently re-merge
  // unfiltered tracts back into the results — root cause of the
  // 2026-07-09 incident where an Illinois/seller/status-filtered chat
  // search briefly showed tracts scattered across a much wider area.
  const tractsGenRef = useRef(0)
  // Chat-search: when true, the cell-loader pauses (we run a single
  // wide query instead) and the chat-search animation overlays the map.
  const [chatSearching, setChatSearching] = useState(false)
  // Owner addition (2026-07-09): warn the user the search may take a few
  // extra seconds when it's NOT county-scoped (state-wide or nationwide
  // bbox) — reuses the same hasCountyFilter check the dots-bbox-scoping
  // fix above already computes. Defaults false so the very first frame
  // of the overlay (fired by chatSearchStartSignal, before we even know
  // the parsed filters yet) doesn't flash the warning; the
  // applyExternalFilters effect below sets the real value once it knows.
  const [chatSearchLargeArea, setChatSearchLargeArea] = useState(false)
  // Mirror state in a ref so handleMoveEnd (which is created via useCallback
  // before the state's first render) can read it without re-creating.
  const chatSearchingRef = useRef(false)
  useEffect(() => { chatSearchingRef.current = chatSearching }, [chatSearching])
  // Tracks the moment the animation began so we can enforce a minimum
  // display time — even very fast searches need to FEEL like something
  // happened, not flash.
  const chatSearchStartedAtRef = useRef(0)
  const CHAT_ANIM_MIN_MS = 900
  const stopChatSearchingSoon = () => {
    const elapsed = Date.now() - chatSearchStartedAtRef.current
    if (elapsed >= CHAT_ANIM_MIN_MS) {
      setChatSearching(false)
    } else {
      setTimeout(() => setChatSearching(false), CHAT_ANIM_MIN_MS - elapsed)
    }
  }

  // ── Map downloads a Goat Search starts (owner incident 12/19) ───────
  // An Android phone sent "Farmland" 11 times; each answer wiped the map
  // and downloaded every farm tract again (7.8 MB each), and every one of
  // those downloads ran to the end only to be thrown away by the next.
  // These slots hold the running download so a newer search or a clear
  // STOPS it instead: the chat wide-bbox tract download, and the sold-
  // parcel dots download (fetchDurableDotsForBounds — each new dots
  // request already made the previous one's answer useless).
  const chatTractsSlotRef = useRef(createAbortSlot())
  const durableDotsSlotRef = useRef(createAbortSlot())
  // What the stop at search start cut short (see restoreAfterInterrupt).
  const chatInterruptRef = useRef<SearchInterrupt<NonNullable<ExploreMapProps['applyExternalFilters']>> | null>(null)
  // The chat request whose tract download is running / last ran.
  const lastChatApplyRef = useRef<ExploreMapProps['applyExternalFilters']>(null)
  // Set just before bumping chatRestoreNonce: the chat-apply effect then
  // re-runs THIS request quietly (no toasts, camera stays put).
  const chatRestorePendingRef = useRef<ExploreMapProps['applyExternalFilters']>(null)
  const [chatRestoreNonce, setChatRestoreNonce] = useState(0)

  // Start the animation the moment the user submits a chat query —
  // fires BEFORE the chat-filter response arrives (which can take 1-2s)
  // so the user sees feedback immediately.
  useEffect(() => {
    if (chatSearchStartSignal && chatSearchStartSignal > 0) {
      // A new search was sent: stop the previous search's downloads now
      // rather than let them finish and be thrown away when this answer
      // lands. Remembered, so they can be run again if this search ends
      // without replacing the map (chatSearchSettled below).
      const stoppedTracts = chatTractsSlotRef.current.abort()
      const stoppedDots = durableDotsSlotRef.current.abort()
      chatInterruptRef.current = (stoppedTracts || stoppedDots)
        ? { apply: stoppedTracts ? (lastChatApplyRef.current ?? null) : null, dots: stoppedDots, tractsGen: tractsGenRef.current }
        : null
      chatSearchStartedAtRef.current = Date.now()
      setChatSearching(true)
      // Clear any "large search" copy left over from a previous search
      // until the applyExternalFilters effect knows this one's actual
      // county scope — avoids a stale flash of the warning.
      setChatSearchLargeArea(false)
    }
  }, [chatSearchStartSignal])
  // Stop the animation when the chat panel signals the response
  // arrived. Filter responses ALSO stop via the wide-bbox completion
  // path, which is fine — stopChatSearchingSoon is idempotent.
  useEffect(() => {
    if (chatSearchEndSignal && chatSearchEndSignal > 0) {
      stopChatSearchingSoon()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatSearchEndSignal])
  // The search is over. If it did not replace the map, bring back what its
  // start stopped. Waits one tick so a reset this same answer caused (an
  // analytics answer resets chat filters via resetFiltersSignal) has run
  // and moved tractsGenRef on — then nothing is brought back.
  useEffect(() => {
    if (!chatSearchSettled) return
    const interrupt = chatInterruptRef.current
    chatInterruptRef.current = null
    if (!interrupt) return
    const tookOverMap = chatSearchSettled.tookOverMap
    const t = setTimeout(() => {
      const what = restoreAfterInterrupt(interrupt, { tookOverMap, tractsGen: tractsGenRef.current })
      if (what === 'tracts' && interrupt.apply) {
        chatRestorePendingRef.current = interrupt.apply
        setChatRestoreNonce(n => n + 1)
      } else if (what === 'dots') {
        const map = mapRef.current
        if (!map) return
        const vb = map.getBounds()
        const padLat = (vb.getNorth() - vb.getSouth()) * 0.25 || 0.1
        const padLng = (vb.getEast() - vb.getWest()) * 0.25 || 0.1
        fetchDurableDotsForBounds({
          south: vb.getSouth() - padLat, north: vb.getNorth() + padLat,
          west: vb.getWest() - padLng, east: vb.getEast() + padLng,
        })
      }
    }, 0)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatSearchSettled?.nonce])

  // Owner "show on map" chat search: chip text shown while the
  // owner's parcel dots are on the map. Cleared by the X button (which
  // also empties the owner-parcels source) or by a subsequent regular
  // filter search.
  const [ownerParcelsChip, setOwnerParcelsChip] = useState<{ owner: string; count: number; totalAcres: number; reply: string; hasAddress?: boolean; hasMailing?: boolean } | null>(null)
  const clearOwnerParcels = () => {
    setOwnerParcelsChip(null)
    const map = mapRef.current
    const src = map?.getSource('owner-parcels') as maplibregl.GeoJSONSource | undefined
    if (src) src.setData(EMPTY_FC)
    const outlineSrc = map?.getSource('owner-search-outline') as maplibregl.GeoJSONSource | undefined
    if (outlineSrc) outlineSrc.setData(EMPTY_FC)
  }
  // The setData/fitBounds effect for ownerParcelsResult lives further
  // down, right after `mapLoaded` is declared (it reads that state).
  // Owner-search-only display gate (owner bug report 2026-07-24): a
  // search like "show me parcels owned by X" must show ONLY the owner's
  // blue dots — every tract-pin and sold-parcel pink-dot layer has to
  // disappear while the chip is up, or the two result sets visually
  // blend. Derived directly from ownerParcelsChip (single source of
  // truth) so restoration falls out of clearOwnerParcels going to null —
  // called both by the chip's own X button and, already, by a subsequent
  // regular filter search inside the applyExternalFilters effect below.
  // Green today-pin layers are deliberately excluded everywhere this is
  // read: owner canon says today's auctions always show.
  const ownerSearchActive = !!ownerParcelsChip
  // Legend rows for the search dots (address / same-mailing kinds, 11/23).
  const ownerSearchLegend = ownerParcelsChip
    ? ownerSearchLegendRows({ address: !!ownerParcelsChip.hasAddress, mailing: !!ownerParcelsChip.hasMailing })
    : []
  // Mirror for use inside fetchDurableDotsForBounds's moveend re-assert,
  // which is a stable useCallback ([] deps) and can't close over state.
  const ownerSearchActiveRef = useRef(false)
  ownerSearchActiveRef.current = ownerSearchActive

  // Pull the live soils-overlay coverage list from the backend once on
  // mount. If the request fails the seed defaults stay in place so
  // the existing 4-pilot experience is preserved.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetchWithAuth(`${API_URL}/api/map/county-overlay/coverage`)
        if (!res.ok) return
        const data = await res.json()
        if (cancelled) return
        if (Array.isArray(data?.counties) && data.counties.length > 0) {
          setOverlayCoverage(
            data.counties
              .filter((c: any) => c && typeof c.state === 'string' && typeof c.county === 'string')
              .map((c: any) => ({ state: c.state, county: c.county }))
          )
        }
      } catch {
        /* keep defaults */
      }
    })()
    return () => { cancelled = true }
  }, [])
  const subjectTractIdRef = useRef<string | null>(null)
  subjectTractIdRef.current = subjectTractId || null

  // ─────────────────────────────────────────────────────────────────
  // Coincident-deed collapse (comp map only): when a Regrid durable
  // sale-dot's centroid falls inside a comp tract's own polygon, the
  // dot + its floating Regrid owner/$/date label are hidden and the
  // underlying parcel deed(s) are folded into that tract's click panel
  // instead (PortalTractDetail's "Recorded Deeds" section below). MOBILE PARITY: ComparablesMapView.js should mirror
  // this exact algorithm — point-in-polygon of each parcel-sale-dot's
  // (lat,lng) against every loaded tract's polygon_coordinates rings,
  // via the same pointInBoundary ray-cast (no turf dep on either
  // platform), and read owner/path the same tile-query way (see
  // recomputeCoincidentDeeds below — NOT the /api/regrid/parcel
  // endpoint, which 404s for every durable-dot ll_uuid in production).
  // ─────────────────────────────────────────────────────────────────
  // tractId -> the deed(s) folded into that tract. React state (not a
  // ref) because it feeds the PortalTractDetail panel directly; the set is small (bounded by dots that actually coincide
  // with a tract) so re-render cost is negligible.
  const [tractDeeds, setTractDeeds] = useState<Map<string, RecordedDeed[]>>(new Map())
  // Mirror of tractDeeds for the tract-click handler below, which is
  // registered in a useEffect keyed on [mapLoaded, portalMode,
  // onTractSelected] — tractDeeds isn't in that deps list (recreating
  // the handler on every deed resolution would be wasteful), so the
  // handler reads this ref instead of the stale state closure.
  const tractDeedsRef = useRef<Map<string, RecordedDeed[]>>(new Map())
  useEffect(() => { tractDeedsRef.current = tractDeeds }, [tractDeeds])
  // ll_uuids currently suppressed from the durable-dot layer (coincident
  // with some tract). Read inside fetchDurableDotsForBounds's useCallback
  // ([] deps), so it must be a ref, not state.
  const suppressedDeedUuidsRef = useRef<Set<string>>(new Set())
  // ll_uuids whose Regrid TILE feature we've already found (and read
  // owner from) at least once — skips re-querying queryRenderedFeatures
  // every recompute pass once resolved, and avoids a dot that's since
  // scrolled off-screen (tile unloaded) flickering back to the loading
  // skeleton. Cleared on comp-mode exit alongside the feature-state
  // un-suppression below.
  const resolvedDeedUuidsRef = useRef<Set<string>>(new Set())
  // Ground truth of feature-state we've actually SET on the
  // 'regrid-parcels' source (dotSuppressed=true), diffed every recompute
  // in recomputeCoincidentDeeds so a label that stops qualifying gets
  // its feature-state REMOVED (AUDIT FIX, HIGH: this was previously a
  // one-way ratchet — set but never cleared, so a hidden label stayed
  // blank all session, including after leaving comp mode). Keyed by the
  // Regrid tile's own `path` id (the source's promoteId target), not
  // ll_uuid.
  const suppressedPathsRef = useRef<Set<string>>(new Set())
  // ll_uuid -> last-known Regrid tile `path` for that parcel — kept so a
  // deed can still be un-suppressed correctly even on a pass where its
  // tile can't be re-queried (e.g. panned off-screen).
  const deedPathByUuidRef = useRef<Map<string, string>>(new Map())
  // Mirror of regridConfig (declared further below) for use inside
  // recomputeCoincidentDeeds, which is a stable useCallback ([] deps)
  // and can't close over the state value directly without going stale.
  // parcel_data_states mirrored here too (2026-08-15, registry-gated map
  // filters step 3) for the same reason: buildFilterParams is invoked
  // from several stable-deps effects/callbacks below (chat search, cell
  // loader, durable-dot fetch) that can't read the regridConfig state
  // value directly without risking a stale read.
  const regridConfigRef = useRef<{ source_layer?: string; parcel_data_states?: string[] } | null>(null)
  // Last SaleDetail handed to the parent via onTractSelected (portalMode
  // — PortalTractDetail). Its data lives in the PARENT's state (/access
  // page.tsx `selectedTract`) — the only way to refresh it is to call
  // onTractSelected AGAIN with updated deeds. This ref remembers what we
  // last sent so the live-refresh effect below can do that.
  const lastPortalSaleRef = useRef<SaleDetail | null>(null)

  const [tracts, setTracts] = useState<ApiMapTract[]>([])
  // Today's auction tracts — kept in a SEPARATE state from the bounds-based
  // `tracts` because:
  //   - the bounds loader doesn't fetch below z≈8.5 (TRACT_TIER_MIN), so
  //     at country/state zoom there'd be no green dots without this
  //   - filter changes and chat-search wipe `tractMapRef`, but today's
  //     auctions should stay visible regardless of filters
  // Rendered as separate markers in their own useEffect below.
  const [todayTracts, setTodayTracts] = useState<ApiMapTract[]>([])
  const [currentZoom, setCurrentZoom] = useState(MAP_INITIAL_ZOOM)
  // ── My Project Maps (Configurable Mapping) ──────────────────────────
  // Restored from history (commits e781c43, 182d91e — "My Tracts"): the
  // subscriber's own ground drawn in Configurable Mapping, shown behind
  // the Utilities panel's "Show My Project Maps" toggle. ON by default
  // per the owner's later ruling in that history — a subscriber's own
  // ground should be on the map without being asked for. The fetch stays
  // lazy: it only fires the first time the layer is on, so it never
  // blocks the map's start and a subscriber with no tracts pays about a
  // kilobyte for the answer.
  // Declared here (not next to its access check further down) because the
  // project-map tract fetch effect below lists it in its deps array, which
  // is evaluated at render time.
  const [canUseProjectMaps, setCanUseProjectMaps] = useState(false)
  // "Map It" (sandbox): the user is drawing a tract on this map. Same
  // gate as the saved-maps layer. Suspends normal map interaction below.
  // start: parcel (from the parcel panel) | tract (edit a saved map) |
  // empty (Add a New Tract). projectId/projectName lock the project the
  // tract is saved into (null = the user picks, or the server names one).
  // prompt (owner 12/1): open on the "Add a tract to <project>" card —
  // after + New → Create, Add a New Tract, and Add another tract.
  const [mappingMode, setMappingMode] = useState<{
    start: TractStart; projectId: string | null; projectName: string | null; prompt?: boolean
  } | null>(null)
  const mappingModeRef = useRef(mappingMode); mappingModeRef.current = mappingMode
  // The Map It project workflow card (MapItPrompt): its stage, the last
  // search answer, and the "saved — add another?" popup.
  const [promptStage, setPromptStage] = useState<PromptStage | null>(null)
  const [promptAnswer, setPromptAnswer] = useState<MapItSearchAnswer | null>(null)
  const promptAnswerRef = useRef(promptAnswer); promptAnswerRef.current = promptAnswer
  // Map It search results are on the map (owner 12/2): same display rule as
  // a Goat Search name search — sale dots and auction tracts hide so the
  // only dots on the map are the parcels found.
  const mapItResultsOn = !!mappingMode && !!promptAnswer?.parcels?.length
  const nameDotsOn = ownerSearchActive || mapItResultsOn
  ownerSearchActiveRef.current = nameDotsOn
  const [promptSearching, setPromptSearching] = useState(false)
  const [promptHint, setPromptHint] = useState<string | null>(null)
  const [savedPopup, setSavedPopup] = useState<{ tractName: string; project: { id: string; name: string } | null } | null>(null)
  // Names already in the locked project, so the next tract's suggested
  // name never collides (the server 409s a duplicate).
  const [projectTractNames, setProjectTractNames] = useState<string[]>([])
  // The tract saved from Map It this session (id + project). The project
  // feeds the bar's report buttons when the server made it; the id keeps
  // the saved copy off the saved-maps layer while it is still being edited.
  const [mapItSaved, setMapItSaved] = useState<{ id: string; project: { id: string; name: string } | null } | null>(null)
  useEffect(() => { setMapItSaved(null) }, [mappingMode])
  // Saved tract currently open in Map It: hidden from the saved-maps layer
  // so the editor's own rendering is not drawn over (owner 11/2: stay in
  // Map It after Save).
  const [editingTractId, setEditingTractId] = useState<string | null>(null)
  // Saved Projects slide-out (replaces the separate portfolio screens).
  const [savedPanelOpen, setSavedPanelOpen] = useState(false)
  // Firm Products slide-out (owner 11/13): managed over the map, opened
  // from the My Maps "Products" tile. The tile shows only when the
  // account is a firm admin or firm user (set from /api/auth/me).
  const [productsPanelOpen, setProductsPanelOpen] = useState(false)
  const [canUseProducts, setCanUseProducts] = useState(false)
  // Firm member (Mine / Team chips on the My Maps lists). Not the same as
  // canUseProducts: Ground Goat admins have products but no team.
  const [isFirmAccount, setIsFirmAccount] = useState(false)
  // Owner 11/3: Saved Reports slide-out, opened from the My Maps tile.
  const [savedReportsOpen, setSavedReportsOpen] = useState(false)
  const [savedPanelNonce, setSavedPanelNonce] = useState(0)
  const [savedPanelFocus, setSavedPanelFocus] = useState<{ projectId: string; n: number } | null>(null)
  // Owner 11/2: bumped by the My Maps "New Project" tile; the panel opens
  // its New Project name box when it changes.
  const [savedPanelNewProject, setSavedPanelNewProject] = useState(0)
  // Owner 11/15: Notes is its own My Maps screen (was a layer inside Saved Projects).
  const [notesPanelOpen, setNotesPanelOpen] = useState(false)
  // Bumped by My Maps "+ New Product": Products opens with its Add form up.
  const [productsAddNonce, setProductsAddNonce] = useState(0)
  // Notes "+ New": the next parcel tapped opens with a new note started.
  const [noteArmed, setNoteArmed] = useState(false)
  const noteArmedRef = useRef(false); noteArmedRef.current = noteArmed
  // The numbers beside each My Maps row (owner 11/15), refreshed whenever the menu opens.
  const [myMapsCountsState, setMyMapsCountsState] = useState<MyMapsCounts | null>(null)
  /** Open ONE My Maps screen (they share the same spot), closing the menu. */
  const openMyMapsScreen = useCallback((which: 'projects' | 'reports' | 'notes' | 'products' | null) => {
    setSavedPanelOpen(which === 'projects')
    setSavedReportsOpen(which === 'reports')
    setNotesPanelOpen(which === 'notes')
    setProductsPanelOpen(which === 'products')
    if (which) setUtilitiesOpen(false)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Old /map-portfolio and /configure-map links arrive as /access?project=<id>:
  // open the Saved Projects panel on that project, then drop the param.
  useEffect(() => {
    if (!portalMode || typeof window === 'undefined') return
    const u = new URL(window.location.href)
    const id = u.searchParams.get('project')
    if (!id) return
    u.searchParams.delete('project')
    window.history.replaceState(null, '', u.pathname + (u.search ? u.search : '') + u.hash)
    setSavedPanelFocus({ projectId: id, n: Date.now() })
    setSavedPanelOpen(true)
  }, [portalMode])
  // "Choose Parcel" armed inside an Add-a-New-Tract session.
  const [chooseArmed, setChooseArmed] = useState(false)
  const chooseArmedRef = useRef(false); chooseArmedRef.current = chooseArmed
  // Saved map switches (owner 12/24, src/lib/exploreMapSettings.ts): the
  // switches open the way this person last left them on the website — this
  // browser's copy at once (no flash), then our server's copy.
  // Whose copy: the person the CURRENT sign-in token names, read again on
  // every focus / tab return / storage change, so a sign-in or sign-out
  // without a remount never reads or writes the previous person's copy.
  const [mapSettingsUser, setMapSettingsUser] = useState<string | null>(readMapSettingsUser)
  useEffect(() => {
    const check = () => setMapSettingsUser(readMapSettingsUser())
    window.addEventListener('storage', check)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.removeEventListener('storage', check)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  const [initialMapSettings] = useState<ExploreMapSettings>(() =>
    loadLocalSettings(mapSettingsUser, (k) => { try { return localStorage.getItem(k) } catch { return null } }))
  // Show Parcels / Show Sales (owner 12/24: "some users are saying the screen
  // is too busy"). Parcels off: parcel lines, fills, hover outline and parcel
  // labels hidden (so a tap on empty ground opens nothing, as below parcel
  // zoom). Sales off: parcel sale dots AND the pink tract boundaries hidden,
  // and the dots are not fetched while the map is panned. Comp mode (Find
  // Comps) always shows both: its "+" dots and parcels ARE the report.
  const [showParcels, setShowParcels] = useState(initialMapSettings.showParcels)
  const [showSales, setShowSales] = useState(initialMapSettings.showSales)
  // Places (owner 12/28): hidden by default; the last choice is remembered.
  const [places, setPlaces] = useState<PlacesChoice>(initialMapSettings.places)
  // Modes that need parcels to work show them whatever the switch says
  // (the saved switch is untouched; leaving the mode hides them again):
  // Find Comps, Map It / the tract editor, Choose Parcel. A live Goat
  // Search shows its matching sale dots and pink boundaries the same way
  // (as in the app); clearing the search hides them again.
  const parcelsShown = showParcels || !!subjectTractId || !!mappingMode || chooseArmed
  const salesShown = deriveSalesVisibility({ showSales, compMode: !!subjectTractId, searchActive: searchActive || chatSearching }).sales
  const parcelsShownRef = useRef(parcelsShown); parcelsShownRef.current = parcelsShown
  const salesShownRef = useRef(salesShown); salesShownRef.current = salesShown
  // "Show labels" (owner 12/21): last switch in My Maps → Show on Map, on by
  // default, remembered (owner 12/24: saved with the other switches). Off hides every parcel and tract
  // text label (src/lib/mapLabels.ts lists them); lines, fills, pins stay.
  const [labelsOn, setLabelsOn] = useState(initialMapSettings.showLabels)
  const labelsOnRef = useRef(labelsOn)
  labelsOnRef.current = labelsOn
  const toggleLabels = useCallback(() => {
    setLabelsOn(v => {
      try { localStorage.setItem(MAP_LABELS_PREF_KEY, v ? 'off' : 'on') } catch { /* private mode */ }
      return !v
    })
  }, [])
  // What each label layer's OWN rule wants (saved projects switched on, no
  // owner search running…). The switch only ever ANDs with it, so turning
  // labels back on restores exactly what was showing. A layer missing here
  // has no rule of its own (parcel labels) = shown. my-tracts-label starts
  // hidden until the saved-projects effect says otherwise.
  const labelBaseVisRef = useRef<Map<string, boolean>>(new Map([['my-tracts-label', false]]))
  const setLabelLayerVis = useCallback((map: maplibregl.Map, id: string, wantVisible: boolean) => {
    labelBaseVisRef.current.set(id, wantVisible)
    if (!map.getLayer(id)) return
    const want = labelLayerVisibility(labelsOnRef.current, wantVisible)
    if ((map.getLayoutProperty(id, 'visibility') ?? 'visible') !== want) map.setLayoutProperty(id, 'visibility', want)
  }, [])
  const [myTractsOn, setMyTractsOnState] = useState(true)
  // The person's own choice for "Show My Saved Maps" (what is saved). The
  // layer itself is also forced off while the account cannot use saved maps;
  // that never changes this.
  const savedMapsPrefRef = useRef(initialMapSettings.showSavedMaps)
  const setMyTractsOn = useCallback((v: boolean) => {
    savedMapsPrefRef.current = v
    setMyTractsOnState(v)
  }, [])
  const toggleMyTracts = useCallback(() => {
    setMyTractsOnState(v => {
      try { localStorage.setItem('gg_saved_maps_layer', v ? 'off' : 'on') } catch { /* private mode */ }
      savedMapsPrefRef.current = !v
      return !v
    })
  }, [])
  const [myTracts, setMyTracts] = useState<PortfolioTract[]>([])
  const [myTractsLoaded, setMyTractsLoaded] = useState(false)
  const [myTractsError, setMyTractsError] = useState<string | null>(null)
  // Read by the map click handler, which is registered once (owner fix
  // 9/9, restored from commit dd69aed): a click may land on the tract's
  // wash OR on one of the land-type polygons drawn on top of it, and only
  // this list carries the full tract record either way resolves against.
  const myTractsRef = useRef<PortfolioTract[]>([])
  myTractsRef.current = myTracts
  const [mapLoaded, setMapLoaded] = useState(false)

  // Fetch the subscriber's tracts the first time the toggle is switched
  // on, then keep them. Failure leaves the toggle on with a message
  // rather than silently drawing nothing. `true` also fetches each
  // tract's land-type polygons (owner fix 9/9, restored from dd69aed) —
  // the Explore map colours them exactly as Configure Map does.
  useEffect(() => {
    // canUseProjectMaps starts false and flips true only after
    // fetchMappingAccess() says so — fetching before that gave every
    // non-firm user a 403 in the console on each Explore load (9/16).
    if (!myTractsOn || myTractsLoaded || !canUseProjectMaps) return
    let stale = false
    ;(async () => {
      try {
        const r = await allTractsGeometry(true)
        if (!stale) { setMyTracts(r.tracts); setMyTractsLoaded(true); setMyTractsError(null) }
      } catch (e: any) {
        if (!stale) setMyTractsError(e?.message || 'Could not load your project maps.')
      }
    })()
    return () => { stale = true }
  }, [myTractsOn, myTractsLoaded, canUseProjectMaps])

  // Paint them, and show or hide the layers together. Restored from
  // commit dd69aed (owner fix 9/9 — the plain pink wash was wrong): a
  // faint blue wash so the tract reads as one object, the LAND TYPES on
  // top in the same colours Configure Map uses, and the tract's own
  // OUTLINE drawn last (blue, green once it's in the report) so it reads
  // over its own land types.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    if (!map.getSource('my-tracts')) return
    const shownTracts = editingTractId ? myTracts.filter(t => t.id !== editingTractId) : myTracts
    const feats = shownTracts.filter(t => t.boundary).map(t => ({
      type: 'Feature' as const,
      geometry: t.boundary,
      properties: {
        tractId: t.id,
        name: t.name || 'Untitled',
        projectName: t.project_name || '',
        inReport: !!reportIds?.has(`cm:${t.id}`),
        acres: t.acres ?? null,
        tillableAcres: t.tillable_acres ?? null,
        county: t.county || '',
        state: t.state || '',
        soilRating: t.soil_rating ?? null,
      },
    }))
    ;(map.getSource('my-tracts') as maplibregl.GeoJSONSource)?.setData(
      { type: 'FeatureCollection', features: feats } as any)
    // Label points: every tract (shown zoomed in) + one project badge on
    // the project's largest tract (shown zoomed out). Owner 9/22.
    // Owner 11/1: a tract label carries the PROJECT name above the tract
    // name when the project holds more than one tract; a one-tract
    // project shows the tract name alone.
    const tractsPerProject = new Map<string, number>()
    // v2: a farm can be in many projects — count it in each one.
    for (const t of myTracts) for (const pid of tractProjectIds(t)) tractsPerProject.set(pid, (tractsPerProject.get(pid) ?? 0) + 1)
    const labelFeats: any[] = shownTracts.filter(t => t.label_point).map(t => ({
      type: 'Feature', geometry: t.label_point,
      properties: {
        kind: 'tract', tractId: t.id, projectId: t.project_id, name: t.name || 'Untitled',
        projectName: t.project_name || '', projectCount: tractsPerProject.get(t.project_id) ?? 1,
        acres: t.acres ?? 0,
      },
    }))
    ;(map.getSource('my-tracts-labels') as maplibregl.GeoJSONSource)?.setData(
      { type: 'FeatureCollection', features: labelFeats } as any)

    // The land types inside each tract, coloured exactly as Configure Map
    // colours them: tillable green, timber red, pasture orange, water
    // blue, other grey.
    const shapeFeats = shownTracts.flatMap(t => (t.polygons || [])
      .filter(sh => sh.geometry)
      .map(sh => ({
        type: 'Feature' as const,
        geometry: sh.geometry,
        properties: {
          tractId: t.id,
          cls: sh.cls,
          color: (CLASS_COLOR as Record<string, string>)[sh.cls] || '#9ca3af',
        },
      })))
    ;(map.getSource('my-tract-shapes') as maplibregl.GeoJSONSource)?.setData(
      { type: 'FeatureCollection', features: shapeFeats } as any)

    const vis = myTractsOn ? 'visible' : 'none'
    for (const id of ['my-tracts-fill', 'my-tract-shapes-fill',
                      'my-tract-shapes-line', 'my-tracts-line']) {
      if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', vis)
    }
    // The names also answer to "Show labels" (owner 12/21).
    setLabelLayerVis(map, 'my-tracts-label', myTractsOn)
  }, [myTracts, myTractsOn, mapLoaded, reportIds, editingTractId])

  // Owner "show on map" chat search: push dots into the owner-parcels
  // source (added once in the map-init block) and zoom to their bbox.
  //
  // Empty result (owner directive 2026-08-04: "If a search yields no
  // results, then the map should not be filtered.") must never touch
  // the map at all — this shape is shared by owner lookup, a
  // locate_place geocode miss, and a lookup_parcel zero match, so this
  // one early-return covers all three. Concretely that means: never
  // call setOwnerParcelsChip (which is what flips ownerSearchActive and
  // hides every tract-pin/parcel-dot layer above), never touch the
  // owner-parcels source, never move the camera. If a PREVIOUS owner
  // search is still active (chip already set, layers already hidden),
  // this leaves it exactly as-is — a deliberate choice not to silently
  // drop the user out of a filter they applied on purpose. The
  // zero-result toast (MapChatPanel.tsx) is the only feedback the user
  // gets for this search.
  useEffect(() => {
    if (!ownerParcelsResult) return
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const { data, reply } = ownerParcelsResult
    if (!data.dots || data.dots.length === 0) return
    // kind/path/owner ride on each feature (11/23): paint is data-driven
    // by kind and the click handler opens the exact parcel by path.
    const features = buildOwnerParcelFeatures(data.dots)
    const src = map.getSource('owner-parcels') as maplibregl.GeoJSONSource | undefined
    if (src) src.setData({ type: 'FeatureCollection', features })
    // Searched PLSS section outline; a result without one clears the old.
    const outline = data.outline && (data.outline.type === 'Polygon' || data.outline.type === 'MultiPolygon') ? data.outline : null
    const outlineSrc = map.getSource('owner-search-outline') as maplibregl.GeoJSONSource | undefined
    if (outlineSrc) {
      outlineSrc.setData(outline
        ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: outline }] }
        : EMPTY_FC)
    }
    const kinds = ownerDotKindsPresent(data.dots)
    setOwnerParcelsChip({ owner: data.owner, count: data.count, totalAcres: data.total_acres, reply, hasAddress: kinds.address, hasMailing: kinds.mailing })
    const fit = data.bbox || outlineBounds(outline)
    if (fit) {
      map.fitBounds(fit, { padding: 100, duration: 900, maxZoom: 14 })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerParcelsResult?.nonce, mapLoaded])

  // Live coverage list — counties whose soils / soils-csb / tillable
  // overlays the backend can serve. Replaces the previous hardcoded
  // 4-county list so adding a county is a backend-only deploy.
  // Defaults to the 4 pilots in case the /coverage endpoint fails so
  // the existing experience never degrades.
  const [overlayCoverage, setOverlayCoverage] = useState<
    Array<{ state: string; county: string }>
  >([
    { state: 'IL', county: 'Hancock' },
    { state: 'IL', county: 'Adams'   },
    { state: 'IA', county: 'Lee'     },
    { state: 'MO', county: 'Clark'   },
  ])

  // 3-tier marker counts and silhouette geometry. Counts come from
  // dedicated server-side aggregation endpoints (filter-aware) so
  // the badges show accurate numbers regardless of what's been
  // loaded into the cell-loader. Silhouette paths + bboxes are
  // loaded once from /data/us-states.json on mount.
  const [stateCounts, setStateCounts] = useState<
    Array<{ state: string; count: number }>
  >([])
  // Read by the county-count view loader (declared before hasActiveFilters).
  const hasActiveFiltersRef = useRef(false)
  // The county whose circle was clicked, drawn as pins below zoom 9 in place
  // of its circle (lib/countyPins). Null = every county shows its circle.
  const [openedCounty, setOpenedCounty] = useState<OpenedCounty | null>(null)
  const circleClickRef = useRef(new LatestClick())
  const [countyCounts, setCountyCounts] = useState<
    Array<{ state: string; county: string; count: number; lat: number; lng: number; dot_count?: number | null }>
  >([])
  // Full nationwide county centroid list (3,221 entries). Loaded once
  // from /data/county-centroids.json so we can render a badge for every
  // county, not just counties returned by the tract-counts API.
  const [allCountyCentroids, setAllCountyCentroids] = useState<
    Array<{ state: string; county: string; lng: number; lat: number }>
  >([])
  const [stateSilhouettes, setStateSilhouettes] = useState<Record<string, string>>({})
  const [stateCentroids, setStateCentroids] = useState<Record<string, [number, number]>>({})
  const [stateBboxes, setStateBboxes] = useState<
    Record<string, [[number, number], [number, number]]>
  >({})
  const [loading, setLoading] = useState(false)
  // State-tier + county-tier count fetch in flight (the state-tract-counts
  // and county-tract-counts effects below, which back the pink circle
  // badges at z<=9). Owner report 2026-08-04: applying a 4-county IL filter
  // at z6-8 left the county circles taking "a LONG time" to appear with NO
  // loading indicator — `dotsLoading` below only ever fires at
  // z>=DURABLE_DOT_MIN_ZOOM (9), so the entire state/county-tier zoom band
  // had no feedback at all. Tracked the same way as durableDotsInflightRef
  // (a plain in-flight counter, immune to fetch supersession) but WITHOUT
  // the dot fetch's map-idle-wait — circle layers here draw at most a few
  // hundred features, so there's no render-settle worth waiting for; the
  // fetch resolving is close enough to "done" for this signal.
  const [countCountsLoading, setCountCountsLoading] = useState(false)
  const countCountsInflightRef = useRef(0)
  // Durable parcel-sale-dot fetch in flight (fetchDurableDotsForBounds) —
  // drives the centered "Loading Ground" wordmark below alongside `loading`
  // so pan/zoom dot fetches, not just the tract fetch, show feedback.
  const [dotsLoading, setDotsLoading] = useState(false)
  // Count of durable-dot fetches actually in flight. The badge is driven off
  // this count (see fetchDurableDotsForBounds' finally), NOT off the fetch
  // generation: the old gen-gated clear was skipped whenever a fetch was
  // superseded, and its replacement is often a gated-out zoom/no-source early
  // return that bumps the gen but never clears — so `dotsLoading` stuck true
  // for ~45s (owner 2026-07-27) even though the fetch itself is ~0.35s. A
  // counter clears reliably the moment no fetch is in flight.
  const durableDotsInflightRef = useRef(0)
  // Anti-flicker layer on top of `dotsLoading` (owner spec 2026-08-04 restyle).
  // `dotsLoading` itself flips true the instant a durable-dot fetch starts and
  // false once the counter above hits 0 AND the map has settled — that logic
  // is untouched. Healthy fetches are ~350ms, well under blink-visibility, so:
  //   - the PILL doesn't show until `dotsLoading` has been true for 400ms
  //     (a fetch that finishes before then never shows anything)
  //   - once shown, it stays up at least 500ms so it can't strobe
  // This effect only reacts to actual false<->true transitions of
  // `dotsLoading` (React bails on a same-value setState re-render), and
  // `dotsLoading` itself already coalesces overlapping/superseded fetches
  // into a single true..false session via the inflight counter — so this
  // stays a single show/hide cycle per session, not per fetch.
  //
  // 2026-08-04: `badgeLoading` widens the trigger to `dotsLoading ||
  // countCountsLoading` — same single delay/min-visible/hard-cap pipeline,
  // now fed by whichever fetch is actually relevant. It's one OR'd boolean,
  // not a second parallel mechanism: which source is "relevant" at the
  // current zoom is decided at render time (see the REGRID_MIN_ZOOM ceiling
  // on the pill JSX below), not here — `countCountsLoading` can only ever be
  // true when a state/county-count fetch is genuinely in flight, and that
  // fetch never runs at the dot tier's zoom the way `dotsLoading` never runs
  // below it, so the two barely overlap in practice.
  const badgeLoading = dotsLoading || countCountsLoading
  const [dotsLoadingVisible, setDotsLoadingVisible] = useState(false)
  const dotsLoadingShowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dotsLoadingHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dotsLoadingShownAtRef = useRef(0)
  useEffect(() => {
    if (badgeLoading) {
      // Starting a new session — cancel any hide-delay left over from a
      // session that had already shown the pill (shouldn't happen given the
      // counter coalescing above, but cheap to guard so the pill can't be
      // yanked away mid-load).
      if (dotsLoadingHideTimerRef.current) {
        clearTimeout(dotsLoadingHideTimerRef.current)
        dotsLoadingHideTimerRef.current = null
      }
      dotsLoadingShowTimerRef.current = setTimeout(() => {
        dotsLoadingShowTimerRef.current = null
        dotsLoadingShownAtRef.current = Date.now()
        setDotsLoadingVisible(true)
      }, 400)
    } else {
      if (dotsLoadingShowTimerRef.current) {
        // Fetch finished before the 400ms show-delay elapsed — the pill
        // never appeared, nothing to hide.
        clearTimeout(dotsLoadingShowTimerRef.current)
        dotsLoadingShowTimerRef.current = null
        return
      }
      // Pill is visible (or its show timer already fired) — enforce the
      // 500ms minimum-visible floor before hiding it.
      const elapsed = Date.now() - dotsLoadingShownAtRef.current
      const remaining = 500 - elapsed
      if (remaining <= 0) {
        setDotsLoadingVisible(false)
      } else {
        dotsLoadingHideTimerRef.current = setTimeout(() => {
          dotsLoadingHideTimerRef.current = null
          setDotsLoadingVisible(false)
        }, remaining)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [badgeLoading])
  // Unmount safety — don't fire a setState after the map unmounts.
  useEffect(() => {
    return () => {
      if (dotsLoadingShowTimerRef.current) clearTimeout(dotsLoadingShowTimerRef.current)
      if (dotsLoadingHideTimerRef.current) clearTimeout(dotsLoadingHideTimerRef.current)
    }
  }, [])
  const [selectedSale, setSelectedSale] = useState<SaleDetail | null>(null)
  // The sale modal's ONE price (owner 11/17): rowPrice reads the record's
  // figures under the shared rules (src/lib/tractPrice.ts).
  const saleModalPrice = rowPrice(selectedSale ?? {})
  // Owner 11/2: a click on one of the user's OWN saved tracts opens the
  // Saved Tract slide-out (all details + reports), like Tract Details.
  const [savedTractOpen, setSavedTractOpen] = useState<{ id: string } | null>(null)
  const parcelClickRef = useRef<((e: any) => void) | null>(null)
  // The PortalTractDetail deed refresh below replaced a matching one for
  // the comp-mode inline popup, which is gone (2026-08-18): comp mode now
  // opens the same slide-out panels explore mode does, so there is no
  // second detail UI holding a stale snapshot of a tract's deeds.
  // Mirror of the effect above, for PortalTractDetail (AUDIT FIX,
  // MEDIUM: this was missing entirely — a PortalTractDetail opened
  // before the tile resolved never updated). PortalTractDetail's data
  // lives in the PARENT's state (/access page.tsx `selectedTract`), so
  // the only way to refresh it is re-invoking onTractSelected with an
  // updated `deeds` — lastPortalSaleRef remembers what we last sent (see
  // its declaration above) so we can patch just that field. Guarded on
  // portalMode/onTractSelected so this is a no-op everywhere else.
  useEffect(() => {
    if (!portalMode || !onTractSelected) return
    const prevSale = lastPortalSaleRef.current
    if (!prevSale || !prevSale.tractId) return
    const deeds = tractDeeds.get(prevSale.tractId)
    if (deeds === prevSale.deeds) return
    const updated: SaleDetail = { ...prevSale, deeds }
    lastPortalSaleRef.current = updated
    onTractSelected(updated)
  }, [tractDeeds, portalMode, onTractSelected])
  const [show3DViewer, setShow3DViewer] = useState(false)
  // Unified land-detail panel (replaces both the Regrid parcel popup and
  // the soil/crop popup). A single click collects features from all visible
  // tile layers and passes them here as bucketed props.
  const [landDetail, setLandDetail] = useState<LandDetailClickData | null>(null)

  // ── Parcel Spotlight veil refs (see the layer-setup + reactive effects
  // near the bottom of the component, and handleParcelGeometryResolved) ──
  // Always mirrors `landDetail` — read inside imperative map callbacks
  // (handleParcelGeometryResolved) that can't close over the latest state
  // directly.
  const landDetailRef = useRef<LandDetailClickData | null>(null)
  // When the current landDetail was set (ms) — pairs a panel with the click
  // whose national-layer lines it should show.
  const landDetailStampRef = useRef(0)
  const nationalPopupRef = useRef<maplibregl.Popup | null>(null)
  // Identity (by object reference — a fresh object per click, same pattern
  // LandDetailPanel's own settledForRef uses) of the selection the veil
  // sources CURRENTLY render — a parcel's LandDetailClickData OR a tract's
  // SaleDetail (generalized 2026-08-17, see VeilSelectionKey). null = veil
  // hidden.
  const veilKeyRef = useRef<VeilSelectionKey | null>(null)
  // In-flight setTimeout for the fade-out-then-clear / dip sequences, so a
  // rapid selection change can cancel a still-pending step instead of
  // racing it.
  const veilTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Cleanup for a pending single-shot centerOnSelection retry (armed
  // when the sale-dot click's own 900ms zoom-in was still easing at
  // selection time — see centerOnSelectionWithRetry below). Removes
  // the still-attached 'moveend' listener; null when no retry is pending.
  const centerRetryCleanupRef = useRef<(() => void) | null>(null)
  // Regrid parcel-fill hover highlight (task #24) must be suppressed while
  // Parcel Spotlight is active — see the effect below and the onMove/
  // onLeave handlers in the Regrid source/layers effect.
  const parcelSelectionActiveRef = useRef(false)
  const hoveredParcelPathRef = useRef<string | null>(null)

  // Entering or exiting comparables mode invalidates the bbox tract
  // cache — the sold-only filter (and the eventual sale_status change)
  // means previously-cached cells return different data. Without this,
  // the user could enter comp mode but the markers still show the
  // pre-filter set (and stay as plain pins, not + buttons).
  useEffect(() => {
    loadedCellsRef.current = new Set()
    tractMapRef.current = new Map()
    tractsGenRef.current++
    setTracts([])
    // Trigger a re-fetch by simulating a moveend from current bounds.
    const map = mapRef.current
    if (map && mapLoaded) {
      const b = map.getBounds()
      loadTractsForBounds({
        min_lat: b.getSouth(),
        max_lat: b.getNorth(),
        min_lng: b.getWest(),
        max_lng: b.getEast(),
      }).catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjectTractId])

  const [soilData, setSoilData] = useState<{ map_units: any[]; avg_slope?: number; rating_label?: string | null } | null>(null)
  const [elevationData, setElevationData] = useState<{ min_ft: number; max_ft: number; relief_ft: number; avg_slope_pct: number } | null>(null)
  const [soilLoading, setSoilLoading] = useState(false)

  // ── Layer control state ─────────────────────────────────────────────
  // baseOverlay: radio-exclusive base overlay ('crops' = Crops by Year CDL,
  //   'ssurgo' = soil types SSURGO, 'nccpi' = NCCPI productivity overlay,
  //   'fsa' = FSA coverage + CLU field lines, 'precip' = PRISM annual
  //   precipitation raster, null = none).
  //   Toggling one off turns the others off.
  // terrain3DOn: independent 3D pitch toggle.
  // Both are now surfaced as tiles inside the Utilities panel (below)
  // rather than their own bottom-left button/popup.
  const [baseOverlay, setBaseOverlay] = useState<'crops' | 'csb' | 'ssurgo' | 'nccpi' | 'fsa' | 'engine' | 'precip' | 'slope' | 'hel' | null>(initialMapSettings.baseOverlay)
  const [selectedCropYear, setSelectedCropYear] = useState<number>(2025)  // newest CSB year (2025 edition, 11/2026)
  // National layers (owner 11/10, nationalLayers.ts). Free overlays that
  // stack (flood, wetlands, public land, …); Slope / HEL ride baseOverlay.
  // Which state / national files exist comes from the tile server listing.
  const [nationalOn, setNationalOnState] = useState<Record<NationalOverlayKey, boolean>>(
    () => Object.fromEntries(NATIONAL_OVERLAY_KEYS.map(k => [k, !!initialMapSettings.overlays[k]])) as Record<NationalOverlayKey, boolean>,
  )
  const setNationalOn = useCallback((changes: Partial<Record<NationalOverlayKey, boolean>>) => {
    setNationalOnState(cur => ({ ...cur, ...changes }))
  }, [])
  const [nationalAvailability, setNationalAvailability] = useState<NationalAvailability>(EMPTY_AVAILABILITY)
  // The places archives in that same listing (none = no Places tile).
  const [placeFiles, setPlaceFiles] = useState<string[]>([])
  const nationalAvailRef = useRef<NationalAvailability>(EMPTY_AVAILABILITY)
  useEffect(() => { nationalAvailRef.current = nationalAvailability }, [nationalAvailability])
  const nationalOnRef = useRef(nationalOn)
  useEffect(() => { nationalOnRef.current = nationalOn }, [nationalOn])
  // "Map layers here" lines from the latest click (t = click time) — shown
  // at the top of the parcel panel that click opened.
  const [nationalHere, setNationalHere] = useState<{ t: number; lng: number; lat: number; lines: Array<{ key: string; line: string }> } | null>(null)
  const [terrain3DOn, setTerrain3DOn] = useState(false)
  const [terrainExaggeration, setTerrainExaggeration] = useState(1.3)

  // ── Annual Precipitation overlay (PRISM, via /api/tiles/overlay-config)
  // overlayConfig is fetched once (see the effect near regridConfig below)
  // and gates the "Annual Precipitation" row: it's only shown when the
  // caller is entitled AND the backend has minted a tiles.precip template.
  // selectedPrecipYear defaults to the newest year in precip_years the
  // first time the config arrives (see the effect that sets it).
  const [overlayConfig, setOverlayConfig] = useState<{
    entitled?: boolean
    tiles?: { precip?: string }
    precip_years?: number[]
    precip_attribution?: string
  } | null>(null)
  const [selectedPrecipYear, setSelectedPrecipYear] = useState<number | null>(null)
  useEffect(() => {
    const years = overlayConfig?.precip_years
    if (selectedPrecipYear === null && years && years.length > 0) {
      setSelectedPrecipYear(Math.max(...years))
    }
  }, [overlayConfig, selectedPrecipYear])

  // ── Aerial imagery year (Esri Wayback archive) ─────────────────────
  // aerialYear: null = "Latest" (the default, current mosaic via TILE_URL).
  // A number is the selected calendar year, swapped in via
  // AERIAL_YEARS/aerialTileUrl. Component state only — no persistence,
  // so every page load starts back on Latest (owner rule).
  const [aerialYear, setAerialYear] = useState<number | null>(null)
  // Read by the paid-imagery swap (attachEsriImagery): while a past year is
  // shown, the session must not put the current imagery back over it.
  const aerialYearRef = useRef<number | null>(null)

  // Swaps the base imagery source's tiles in place (MapLibre GL JS 5:
  // setTiles reloads tiles without touching any other layer/source), then
  // records the choice for the button label. year=null restores TILE_URL
  // ("Latest", the current Esri mosaic).
  const selectAerialYear = useCallback((year: number | null) => {
    const map = mapRef.current
    const source = map?.getSource('osm') as maplibregl.RasterTileSource | undefined
    aerialYearRef.current = year
    if (source) {
      const imagery = currentImagery()
      if (year === null) {
        // "Latest" = the current imagery: the paid session's tiles when it
        // is on (token added by transformRequest), the local placeholder
        // while a signed-in user's session is on its way, else TILE_URL.
        setSourceAttribution(source, imagery.attribution)
        source.setTiles([imagery.mode === 'fallback' ? TILE_URL : imagery.tileUrl])
      } else {
        const match = AERIAL_YEARS.find(y => y.year === year)
        if (match) {
          // Wayback stays keyless exactly as before (no documented way to
          // send the account token to it). Esri attribution while it shows.
          if (imagery.mode === 'esri') {
            setSourceAttribution(source, `${ESRI_ATTRIBUTION_HTML} | World Imagery Wayback: Esri, Maxar, Earthstar Geographics, and the GIS User Community`)
          }
          source.setTiles([aerialTileUrl(match.release)])
        }
      }
    }
    setAerialYear(year)
  }, [])

  // ── Utilities panel (2026-09-08) ────────────────────────────────────
  // Consolidates Layers, Map Year, Set Pin, 3D Map and Goat Search into
  // one slide-out-from-the-right panel, mirroring the mobile app's
  // Utilities control (map-outline icon + wrench badge). Replaces the old
  // separate bottom-left Layers button/panel and Aerial-year button/popup.
  const [utilitiesOpen, setUtilitiesOpen] = useState(false)
  const [utilitiesView, setUtilitiesView] = useState<'menu' | 'layers' | 'places' | 'year' | 'pin' | 'drawArea'>('menu')
  // Map Year picker opened from the Layers panel's "Aerial year" basemap
  // tile returns to Layers after a pick; from the menu tile, to the menu.
  const [yearReturnView, setYearReturnView] = useState<'menu' | 'layers'>('menu')

  // Nav-bar trigger (owner ruling 2026-09-08): PortalNavBar's "Utilities"
  // item bumps utilitiesToggleSignal; this mirrors the removed floating
  // button's own onClick exactly (reset to the menu view, toggle open).
  // Skips the initial mount, same pattern as MapChatPanel's openSignal.
  const utilitiesToggleMountedRef = useRef(false)
  useEffect(() => {
    if (!utilitiesToggleMountedRef.current) {
      utilitiesToggleMountedRef.current = true
      return
    }
    if (utilitiesToggleSignal === undefined) return
    setUtilitiesView('menu')
    setUtilitiesOpen(v => !v)
  }, [utilitiesToggleSignal])

  const drawModeRef = useRef(false)
  const pinModeRef = useRef(false)

  // Mailings (owner 12/4): the paid mailing-list panel. While it is open a
  // map click sets the list's center, so normal click handling is suspended
  // (mapInteractionSuspendedRef below), the same way Set Pin does it.
  const [mailingsOpen, setMailingsOpen] = useState(false)
  const mailingsSignalSeen = useRef(mailingsOpenSignal)
  useEffect(() => {
    if (mailingsOpenSignal === undefined || mailingsOpenSignal === mailingsSignalSeen.current) return
    mailingsSignalSeen.current = mailingsOpenSignal
    setMailingsOpen(o => !o)
  }, [mailingsOpenSignal])
  useEffect(() => { if (mailingsResumeId) setMailingsOpen(true) }, [mailingsResumeId])
  useEffect(() => { onMailingsActiveChange?.(mailingsOpen) }, [mailingsOpen]) // eslint-disable-line react-hooks/exhaustive-deps

  // Escape closes the panel. Owner 11/1: so does ANY click outside it —
  // a parcel, the map, a nav item — the panel must never stay out. The
  // nav's own My Maps trigger is skipped (it toggles the panel itself).
  useEffect(() => {
    if (!utilitiesOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setUtilitiesOpen(false)
    }
    const handlePointerDown = (e: PointerEvent) => {
      // Owner 11/2: while Quick Draw or Set Pin is placing points on the
      // map, the panel must STAY — it shows the figures for what is being
      // drawn. Clicks on the map are the drawing itself, not "outside".
      if (drawModeRef.current || pinModeRef.current) return
      const t = e.target as Element | null
      if (!t) return
      if (t.closest('.gg-utilities-panel')) return
      if (t.closest('[data-gg-utilities-trigger]')) return
      setUtilitiesOpen(false)
    }
    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('pointerdown', handlePointerDown, true)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('pointerdown', handlePointerDown, true)
    }
  }, [utilitiesOpen])

  // ── Pin (2026-09-08) ─────────────────────────────────────────────────
  // Unifies the mobile-share-link pin (sharedPin prop) and a user-dropped
  // pin (the "Set Pin" tile) into one marker/panel — same shape either
  // way, so clicking either kind of pin reopens the same Pin view.
  const [pinMode, setPinMode] = useState(false)
  // savedId/name are set when the pin is one of the user's saved pins (owner 11/23).
  const [pin, setPin] = useState<{ lat: number; lng: number; savedId?: string; name?: string } | null>(null)
  const [pinParcel, setPinParcel] = useState<any>(null)
  const [pinGeo, setPinGeo] = useState<{
    state?: string | null
    state_name?: string | null
    county?: string | null
    civil_township?: string | null
    plss?: { label: string } | null
    city?: string | null
  } | null>(null)
  const [pinLoading, setPinLoading] = useState(false)
  const [pinCopyStatus, setPinCopyStatus] = useState<'idle' | 'copied'>('idle')

  // Seed the pin from a shared link once per distinct coordinate — a
  // fresh link (new lat/lng) always re-seeds even if the user had since
  // cleared/moved a previous pin.
  const seededSharedPinRef = useRef<string | null>(null)
  useEffect(() => {
    if (!sharedPin) return
    const key = `${sharedPin.lat},${sharedPin.lng}`
    if (seededSharedPinRef.current === key) return
    seededSharedPinRef.current = key
    setPin(sharedPin)
  }, [sharedPin])

  // Fetch the pin's address (existing /api/regrid/parcel by-point lookup)
  // and Town/Township/County (new /api/geo/locate) whenever the pin
  // coordinate changes. Cleared immediately so a stale prior pin's data
  // never flashes under the new coordinate.
  // Keyed on the coordinate only: saving or renaming a pin doesn't re-fetch.
  const pinLatKey = pin?.lat
  const pinLngKey = pin?.lng
  useEffect(() => {
    if (pinLatKey == null || pinLngKey == null) {
      setPinParcel(null)
      setPinGeo(null)
      setPinLoading(false)
      return
    }
    let cancelled = false
    setPinParcel(null)
    setPinGeo(null)
    setPinLoading(true)
    const qs = `lat=${pinLatKey}&lng=${pinLngKey}`
    Promise.all([
      fetchWithAuth(`${API_URL}/api/regrid/parcel?${qs}`).then(r => (r.ok ? r.json() : null)).catch(() => null),
      fetchWithAuth(`${API_URL}/api/geo/locate?${qs}`).then(r => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([parcelBody, geoBody]) => {
      if (cancelled) return
      setPinParcel(parcelBody?.parcel || null)
      announceMapVersions(parcelBody?.parcel)
      setPinGeo(geoBody || null)
    }).finally(() => {
      if (!cancelled) setPinLoading(false)
    })
    return () => { cancelled = true }
  }, [pinLatKey, pinLngKey])

  const pinLink = pin
    ? `https://www.groundgoat.com/access?focusLat=${pin.lat.toFixed(6)}&focusLng=${pin.lng.toFixed(6)}&focusZoom=16&pin=1` // num-ok: map coordinate in URL
    : ''

  const handleCopyPinLink = useCallback(async () => {
    if (!pin) return
    try {
      await navigator.clipboard.writeText(pinLink)
      setPinCopyStatus('copied')
      setTimeout(() => setPinCopyStatus('idle'), 1500)
    } catch {
      // clipboard permission denied or unavailable — silently no-op,
      // same as the rest of this file's best-effort clipboard calls.
    }
  }, [pin, pinLink])

  const handleSharePin = useCallback(async () => {
    if (!pin || typeof navigator === 'undefined' || !navigator.share) return
    const addressLine = pinAddressLine(pinParcel) || pinCityLine(pinParcel)
    const countyLine = pinGeo?.county ? `${pinGeo.county} County${pinGeo.state_name ? `, ${pinGeo.state_name}` : ''}` : ''
    const text = [`${pin.lat.toFixed(6)}, ${pin.lng.toFixed(6)}`, addressLine || countyLine].filter(Boolean).join(' — ') // num-ok: map coordinates
    try {
      await navigator.share({ title: 'Ground Goat pin', text, url: pinLink })
    } catch {
      // user canceled the share sheet — nothing to do
    }
  }, [pin, pinParcel, pinGeo, pinLink])

  const handleRemovePin = useCallback(() => {
    setPin(null)
    setUtilitiesOpen(false)
    setUtilitiesView('menu')
  }, [])

  // ── Saved pins (owner 11/23) ─────────────────────────────────────────
  // "allow the user to save that pin location as well as name it", and a
  // My Pins toggle in My Maps (on by default, remembered on this device).
  // Private to the user; the API 403s without a subscription, which hides
  // the save button and the toggle.
  const [savedPins, setSavedPins] = useState<SavedPin[]>([])
  const [savedPinsAvailable, setSavedPinsAvailable] = useState(false)
  const [savedPinsLoaded, setSavedPinsLoaded] = useState(false)
  const [savedPinsError, setSavedPinsError] = useState<string | null>(null)
  const [myPinsOn, setMyPinsOn] = useState(initialMapSettings.showMyPins)
  const toggleMyPins = useCallback(() => {
    setMyPinsOn(v => {
      try { localStorage.setItem('gg_my_pins_layer', v ? 'off' : 'on') } catch { /* private mode */ }
      return !v
    })
    // Hiding My Pins hides them all, including one whose card was open.
    if (myPinsOn) setPin(p => (p?.savedId ? null : p))
  }, [myPinsOn])
  useEffect(() => {
    let live = true
    listSavedPins()
      .then(p => { if (live) { setSavedPins(p); setSavedPinsAvailable(true); setSavedPinsError(null) } })
      .catch((e: any) => {
        if (!live) return
        const msg = String(e?.message || '')
        // 401/403 = this account can't save pins: hide the feature quietly.
        if (/subscription|401|403|404|Not Found|auth|credential/i.test(msg)) setSavedPinsAvailable(false)
        else { setSavedPinsAvailable(true); setSavedPinsError('Could not load your pins.') }
      })
      .finally(() => { if (live) setSavedPinsLoaded(true) })
    return () => { live = false }
  }, [])
  // The Save / Rename name box in the Pin view.
  const [pinNameMode, setPinNameMode] = useState<null | 'save' | 'rename'>(null)
  const [pinNameDraft, setPinNameDraft] = useState('')
  const [pinNameBusy, setPinNameBusy] = useState(false)
  const [pinNameError, setPinNameError] = useState<string | null>(null)
  // A different pin closes the name box.
  useEffect(() => { setPinNameMode(null); setPinNameError(null) }, [pinLatKey, pinLngKey, pin?.savedId])
  const startPinName = useCallback((mode: 'save' | 'rename') => {
    setPinNameMode(mode)
    setPinNameDraft(mode === 'rename' ? (pin?.name || '') : '')
    setPinNameError(null)
  }, [pin])
  const submitPinName = useCallback(async () => {
    if (!pin || !pinNameMode || pinNameBusy) return
    const name = pinNameDraft.replace(/\s+/g, ' ').trim()
    if (!name) { setPinNameError('Enter a name for this pin.'); return }
    if (name.length > SAVED_PIN_NAME_MAX) { setPinNameError(`Keep the name to ${SAVED_PIN_NAME_MAX} characters.`); return }
    setPinNameBusy(true)
    setPinNameError(null)
    try {
      if (pinNameMode === 'save') {
        const saved = await createSavedPin(name, pin.lat, pin.lng)
        setSavedPins(list => [saved, ...list])
        setPin({ lat: saved.lat, lng: saved.lng, savedId: saved.id, name: saved.name })
      } else if (pin.savedId) {
        const saved = await renameSavedPin(pin.savedId, name)
        setSavedPins(list => list.map(p => (p.id === saved.id ? saved : p)))
        setPin({ lat: saved.lat, lng: saved.lng, savedId: saved.id, name: saved.name })
      }
      setPinNameMode(null)
    } catch (e: any) {
      setPinNameError(e?.message || 'Could not save the pin.')
    } finally {
      setPinNameBusy(false)
    }
  }, [pin, pinNameMode, pinNameDraft, pinNameBusy])
  const handleDeleteSavedPin = useCallback(async () => {
    if (!pin?.savedId) return
    if (!window.confirm(`Delete the pin "${pin.name || 'Pin'}"? This can't be undone.`)) return
    try {
      await deleteSavedPin(pin.savedId)
      const gone = pin.savedId
      setSavedPins(list => list.filter(p => p.id !== gone))
      handleRemovePin()
    } catch (e: any) {
      setPinNameError(e?.message || 'Could not delete the pin.')
    }
  }, [pin, handleRemovePin])

  // ── Draw Area (2026-09-08) ───────────────────────────────────────────
  // Web version of the mobile app's Draw Area tile: click to drop dots,
  // a live polygon/line/points overlay tracks them, Finish locks it in
  // and shows acres/points/center/township/county — same shape as the
  // Pin view. drawMode mirrors pinMode's lifecycle (see drawModeActiveRef
  // / mapInteractionSuspendedRef below, and the cursor/click effects
  // further down modeled directly on the pin ones).
  const [drawMode, setDrawMode] = useState(false)
  drawModeRef.current = drawMode
  pinModeRef.current = pinMode
  const [drawPoints, setDrawPoints] = useState<{ lat: number; lng: number }[]>([])
  // Quick Draw history (owner 2026-10-08: "it does not allow deleting dots,
  // moving already-created dots, and Ctrl-Z / Cmd-Z doesn't work"). Every
  // committed change — a dot added, moved or removed — pushes the previous
  // ring here; undo (Cmd/Ctrl-Z, Backspace, the Undo button) pops it. A
  // drag in progress updates drawPoints directly and commits once, on
  // mouseup, so one undo reverses the whole move.
  const drawHistoryRef = useRef<{ lat: number; lng: number }[][]>([])
  const drawPointsRef = useRef<{ lat: number; lng: number }[]>([])
  useEffect(() => { drawPointsRef.current = drawPoints }, [drawPoints])
  const commitDrawPoints = useCallback((next: { lat: number; lng: number }[]) => {
    drawHistoryRef.current.push(drawPointsRef.current)
    if (drawHistoryRef.current.length > 200) drawHistoryRef.current.shift()
    setDrawPoints(next)
  }, [])
  const undoDraw = useCallback(() => {
    const prev = drawHistoryRef.current.pop()
    if (prev) setDrawPoints(prev)
  }, [])
  const resetDraw = useCallback(() => { drawHistoryRef.current = []; setDrawPoints([]) }, [])
  /** Set by the dot drag/delete handlers so the add-a-dot click that
   *  follows the same mouseup is ignored. */
  const suppressNextDrawClickRef = useRef(false)
  const [drawGeo, setDrawGeo] = useState<{
    state_name?: string | null
    county?: string | null
    civil_township?: string | null
    plss?: { label: string } | null
  } | null>(null)
  const [drawGeoLoading, setDrawGeoLoading] = useState(false)
  const [drawCopyStatus, setDrawCopyStatus] = useState<'idle' | 'copied'>('idle')

  // ── Set Pin placement mode (2026-09-08, web-only click-to-place —
  // owner ruling: the mobile app keeps its centre-crosshair, that's a
  // finger UI; web gets a real click-to-place cursor instead) ─────────
  //
  // pinPlacementActiveRef mirrors pinMode into a ref so the many
  // layer-scoped click handlers elsewhere in this file (parcel fill,
  // tract pins/polygons, durable sale dots, CSB fields, soils, today
  // pins, county-count circles — search this file for
  // `mapInteractionSuspendedRef.current) return` to find every guarded
  // handler) can bail out synchronously. MapLibre has no real
  // stopPropagation across independently-registered 'click' listeners
  // (see clickClaimedByLayers above for the same constraint, and its
  // callers for the established "each handler checks a shared flag and
  // returns" pattern this reuses) — a listener added only once
  // placement mode starts would in any case fire AFTER the handlers
  // bound at mount, not before, so a shared ref every handler checks is
  // the only ordering-independent fix.
  //
  // drawModeActiveRef is the same idea for Draw Area (added 2026-09-08):
  // while the user is dropping vertices, map clicks must append a point
  // instead of opening a parcel/tract/dot panel, exactly like pin
  // placement. mapInteractionSuspendedRef ORs the two together — every
  // hover/click handler in this file checks this ONE combined ref (not
  // the two individual ones) so a single guard line covers both
  // "suspend normal map interaction" cases. This also fixes a bug where
  // hover handlers (mouseenter/mousemove/mouseleave — which stomp the
  // placement cursor by unconditionally setting canvas.style.cursor)
  // never checked pinPlacementActiveRef at all; they now check the
  // combined ref too. Search this file for
  // `mapInteractionSuspendedRef.current` to find every guarded site.
  const pinPlacementActiveRef = useRef(false)
  useEffect(() => { pinPlacementActiveRef.current = pinMode }, [pinMode])
  const drawModeActiveRef = useRef(false)
  useEffect(() => { drawModeActiveRef.current = drawMode }, [drawMode])
  const mapInteractionSuspendedRef = useRef(false)
  useEffect(() => { mapInteractionSuspendedRef.current = pinMode || drawMode || !!mappingMode || mailingsOpen }, [pinMode, drawMode, mappingMode, mailingsOpen])

  // Cursor + Escape-to-cancel while in placement mode. The hint pill
  // itself is rendered in JSX below (top-center, under the nav).
  useEffect(() => {
    const map = mapRef.current
    if (!pinMode || !map) return
    const canvas = map.getCanvas()
    const prevCursor = canvas.style.cursor
    canvas.style.cursor = SET_PIN_CURSOR_FALLBACK
    let live = true
    goatSetPinCursor().then(c => { if (live) canvas.style.cursor = c })
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPinMode(false)
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      live = false
      document.removeEventListener('keydown', handleKeyDown)
      canvas.style.cursor = prevCursor
    }
  }, [pinMode])

  // Build the goat-pin cursor ahead of time so it is ready on the first Set Pin.
  useEffect(() => { if (mapLoaded) goatSetPinCursor() }, [mapLoaded])

  // The actual placement click — registered once (persistent, not
  // map.once: a fresh once-listener added when placement mode starts
  // would still fire after the already-bound layer handlers below, per
  // the ordering note above) and self-gated on pinPlacementActiveRef so
  // it only acts while placement mode is on. Global (no layer filter)
  // so clicking anywhere — including empty space, water, whatever —
  // places the pin, matching "click the map to place your pin".
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const handlePlacementClick = (e: maplibregl.MapMouseEvent) => {
      if (!pinPlacementActiveRef.current) return
      const { lat, lng } = e.lngLat
      setPin({ lat, lng })
      setPinMode(false)
      setUtilitiesView('pin')
      setUtilitiesOpen(true)
    }
    map.on('click', handlePlacementClick)
    return () => { map.off('click', handlePlacementClick) }
  }, [mapLoaded])

  // ── Draw Area effects (2026-09-08) — modeled directly on the pin
  // placement cursor/click effects immediately above. ─────────────────

  // Cursor + Escape/Enter/Backspace while drawing. Escape cancels
  // (clears drawPoints, exits draw mode); Enter finishes (needs >= 3
  // points); Backspace undoes the last dot. drawPoints is in the dep
  // array (not a ref) so the Enter/Backspace checks always see the
  // current point count — a fresh closure per point added is cheap here.
  const finishDrawAreaRef = useRef<() => void>(() => {})
  useEffect(() => {
    const map = mapRef.current
    if (!drawMode || !map) return
    const canvas = map.getCanvas()
    const prevCursor = canvas.style.cursor
    canvas.style.cursor = 'crosshair'
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      if ((e.metaKey || e.ctrlKey) && (e.key === 'z' || e.key === 'Z')) {
        e.preventDefault()
        undoDraw()
      } else if (e.key === 'Escape') {
        resetDraw()
        setDrawMode(false)
      } else if (e.key === 'Enter') {
        if (drawPoints.length >= 3) finishDrawAreaRef.current()
      } else if (e.key === 'Backspace') {
        e.preventDefault()
        undoDraw()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      canvas.style.cursor = prevCursor
    }
  }, [drawMode, drawPoints, undoDraw, resetDraw])

  // The actual draw click — registered once, self-gated on
  // drawModeActiveRef, same ordering rationale as the pin's placement
  // click effect above. Appends a dot instead of setting-and-exiting.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const handleDrawClick = (e: maplibregl.MapMouseEvent) => {
      if (!drawModeActiveRef.current) return
      if (suppressNextDrawClickRef.current) { suppressNextDrawClickRef.current = false; return }
      const { lat, lng } = e.lngLat
      commitDrawPoints([...drawPointsRef.current, { lat, lng }])
    }
    map.on('click', handleDrawClick)
    return () => { map.off('click', handleDrawClick) }
  }, [mapLoaded, commitDrawPoints])

  // Existing dots: drag one to move it, click one (no drag) to remove it,
  // right-click removes too. Registered once on the points layer; only
  // live while drawing. mousedown on a dot pauses map panning so the
  // drag moves the dot, not the map.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    let dragging: { index: number; startX: number; startY: number; moved: boolean } | null = null
    const onMouseDown = (e: maplibregl.MapLayerMouseEvent) => {
      if (!drawModeActiveRef.current) return
      const f = e.features && e.features[0]
      if (!f) return
      const index = Number((f.properties as any)?.index)
      if (!Number.isFinite(index)) return
      e.preventDefault()
      map.dragPan.disable()
      dragging = { index, startX: e.point.x, startY: e.point.y, moved: false }
      map.getCanvas().style.cursor = 'grabbing'
    }
    const onMouseMove = (e: maplibregl.MapMouseEvent) => {
      if (!dragging) return
      const dx = e.point.x - dragging.startX, dy = e.point.y - dragging.startY
      if (!dragging.moved && Math.hypot(dx, dy) < 3) return
      if (!dragging.moved) {
        dragging.moved = true
        drawHistoryRef.current.push(drawPointsRef.current) // one undo step for the whole drag
      }
      const idx = dragging.index
      const { lat, lng } = e.lngLat
      setDrawPoints(pts => pts.map((p, i) => (i === idx ? { lat, lng } : p)))
    }
    const onMouseUp = () => {
      if (!dragging) return
      const { index, moved } = dragging
      dragging = null
      map.dragPan.enable()
      map.getCanvas().style.cursor = drawModeActiveRef.current ? 'crosshair' : ''
      suppressNextDrawClickRef.current = true // the click that follows this mouseup must not add a dot
      if (!moved) commitDrawPoints(drawPointsRef.current.filter((_, i) => i !== index)) // a plain click on a dot removes it
    }
    const onContextMenu = (e: maplibregl.MapLayerMouseEvent) => {
      if (!drawModeActiveRef.current) return
      const f = e.features && e.features[0]
      const index = Number((f?.properties as any)?.index)
      if (!Number.isFinite(index)) return
      e.preventDefault()
      commitDrawPoints(drawPointsRef.current.filter((_, i) => i !== index))
    }
    const onEnter = () => { if (drawModeActiveRef.current && !dragging) map.getCanvas().style.cursor = 'grab' }
    const onLeave = () => { if (drawModeActiveRef.current && !dragging) map.getCanvas().style.cursor = 'crosshair' }
    map.on('mousedown', DRAW_AREA_POINTS_LAYER, onMouseDown)
    map.on('mousemove', onMouseMove)
    map.on('mouseup', onMouseUp)
    map.on('contextmenu', DRAW_AREA_POINTS_LAYER, onContextMenu)
    map.on('mouseenter', DRAW_AREA_POINTS_LAYER, onEnter)
    map.on('mouseleave', DRAW_AREA_POINTS_LAYER, onLeave)
    return () => {
      map.off('mousedown', DRAW_AREA_POINTS_LAYER, onMouseDown)
      map.off('mousemove', onMouseMove)
      map.off('mouseup', onMouseUp)
      map.off('contextmenu', DRAW_AREA_POINTS_LAYER, onContextMenu)
      map.off('mouseenter', DRAW_AREA_POINTS_LAYER, onEnter)
      map.off('mouseleave', DRAW_AREA_POINTS_LAYER, onLeave)
      try { map.dragPan.enable() } catch {}
    }
  }, [mapLoaded, commitDrawPoints])

  // Derived GeoJSON for the live overlay: points, an (open) line through
  // them in order, and — only once there are >= 3 — a closed polygon
  // fill. Recomputed only when drawPoints changes, then pushed into the
  // source via setData (source/layers created once below, never
  // recreated), same idiom as DURABLE_DOT_SOURCE/VEIL_SOURCE_ID.
  const drawAreaFC = useMemo<GeoJSON.FeatureCollection>(() => {
    const features: GeoJSON.Feature[] = drawPoints.map((p, i) => ({
      type: 'Feature',
      properties: { index: i },
      geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
    }))
    if (drawPoints.length >= 2) {
      features.push({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: drawPoints.map(p => [p.lng, p.lat]) },
      })
    }
    if (drawPoints.length >= 3) {
      const ring = drawPoints.map(p => [p.lng, p.lat] as [number, number])
      ring.push(ring[0])
      features.push({
        type: 'Feature',
        properties: {},
        geometry: { type: 'Polygon', coordinates: [ring] },
      })
    }
    return { type: 'FeatureCollection', features }
  }, [drawPoints])

  // Source + layers — created once (gated on mapLoaded + !getSource, like
  // the VEIL_SOURCE_ID effect above) and torn down on unmount. Layer
  // order: above the parcel line layer (same beforeId trick as the veil)
  // so the drawn shape is visible while drawing, not hidden under a
  // parcel fill.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    if (map.getSource(DRAW_AREA_SOURCE_ID)) return // already set up

    const beforeId = parcelLayers(map, 'line')[0] || firstSymbolLayerId(map)

    map.addSource(DRAW_AREA_SOURCE_ID, { type: 'geojson', data: EMPTY_FC })
    map.addLayer({
      id: DRAW_AREA_FILL_LAYER,
      type: 'fill',
      source: DRAW_AREA_SOURCE_ID,
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': DRAW_AREA_COLOR, 'fill-opacity': 0.18 },
    }, beforeId)
    map.addLayer({
      id: DRAW_AREA_LINE_LAYER,
      type: 'line',
      source: DRAW_AREA_SOURCE_ID,
      filter: ['==', ['geometry-type'], 'LineString'],
      paint: { 'line-color': DRAW_AREA_COLOR, 'line-width': 2 },
    }, beforeId)
    map.addLayer({
      id: DRAW_AREA_POINTS_LAYER,
      type: 'circle',
      source: DRAW_AREA_SOURCE_ID,
      filter: ['==', ['geometry-type'], 'Point'],
      paint: {
        'circle-radius': 6,
        'circle-color': DRAW_AREA_COLOR,
        'circle-stroke-color': '#fff',
        'circle-stroke-width': 2,
      },
    }, beforeId)

    return () => {
      try {
        if (!map.getStyle()) return
        for (const id of [DRAW_AREA_POINTS_LAYER, DRAW_AREA_LINE_LAYER, DRAW_AREA_FILL_LAYER]) {
          if (map.getLayer(id)) map.removeLayer(id)
        }
        if (map.getSource(DRAW_AREA_SOURCE_ID)) map.removeSource(DRAW_AREA_SOURCE_ID)
      } catch {
        // map already torn down
      }
    }
  }, [mapLoaded])

  // Keep the source's data live as drawPoints changes — never recreates
  // the source/layers, only calls setData, same as other dynamic sources
  // in this file (e.g. DURABLE_DOT_SOURCE, VEIL_SOURCE_ID).
  useEffect(() => {
    const map = mapRef.current
    if (!map || !map.getSource(DRAW_AREA_SOURCE_ID)) return
    ;(map.getSource(DRAW_AREA_SOURCE_ID) as maplibregl.GeoJSONSource).setData(drawAreaFC)
  }, [drawAreaFC])

  // Township/County lookup for the draw-area centroid (simple arithmetic
  // mean of the dot lat/lngs — not the true polygon centroid; simpler,
  // and fine for "which township/county is this area in"). Mirrors the
  // pin's fetch effect: debounced 600ms, deduped on the 4-decimal-place
  // centroid string so it doesn't refire on every added dot if the
  // centroid barely moved.
  const drawGeoKeyRef = useRef<string | null>(null)
  useEffect(() => {
    if (drawPoints.length < 3) {
      drawGeoKeyRef.current = null
      setDrawGeo(null)
      return
    }
    const lat = drawPoints.reduce((s, p) => s + p.lat, 0) / drawPoints.length
    const lng = drawPoints.reduce((s, p) => s + p.lng, 0) / drawPoints.length
    const key = `${lat.toFixed(4)},${lng.toFixed(4)}` // num-ok: map coordinate key
    if (drawGeoKeyRef.current === key) return
    const t = setTimeout(() => {
      drawGeoKeyRef.current = key
      setDrawGeoLoading(true)
      fetchWithAuth(`${API_URL}/api/geo/locate?lat=${lat}&lng=${lng}`)
        .then(r => (r.ok ? r.json() : null))
        .catch(() => null)
        .then(body => setDrawGeo(body))
        .finally(() => setDrawGeoLoading(false))
    }, 600)
    return () => clearTimeout(t)
  }, [drawPoints])

  // Finish: stop adding dots (cursor effect's cleanup restores the
  // previous cursor), keep drawPoints so the shape stays drawn, and fit
  // the map to the drawn area. Kept in a ref (finishDrawAreaRef, wired
  // above) so the Enter-key handler can call the CURRENT version without
  // adding drawPoints-derived callbacks to that effect's deps twice over.
  const handleFinishDrawArea = useCallback(() => {
    setDrawMode(false)
    const map = mapRef.current
    if (map && drawPoints.length >= 3) {
      const lats = drawPoints.map(p => p.lat)
      const lngs = drawPoints.map(p => p.lng)
      const minLat = Math.min(...lats), maxLat = Math.max(...lats)
      const minLng = Math.min(...lngs), maxLng = Math.max(...lngs)
      // Keep the polygon clear of the right-hand Utilities panel (360px CSS
      // width + gutter). On narrow screens the panel is full-width and
      // overlays the map, so a 384px right pad would exceed the map width
      // (MapLibre then refuses to compute a zoom) — pad symmetrically there.
      // One-shot padding on this call only; MapLibre GL JS doesn't persist
      // padding as a sticky camera inset the way the native mobile SDK does.
      const narrow = typeof window !== 'undefined' && window.innerWidth <= 640
      map.fitBounds([[minLng, minLat], [maxLng, maxLat]], {
        padding: { top: 96, right: narrow ? 48 : 360 + 24, bottom: 48, left: 48 },
        duration: 700,
      })
    }
  }, [drawPoints])
  useEffect(() => { finishDrawAreaRef.current = handleFinishDrawArea }, [handleFinishDrawArea])

  const drawCentroid = drawPoints.length > 0
    ? {
        lat: drawPoints.reduce((s, p) => s + p.lat, 0) / drawPoints.length,
        lng: drawPoints.reduce((s, p) => s + p.lng, 0) / drawPoints.length,
      }
    : null
  const drawAcres = drawPoints.length >= 3 ? acresFromRing(drawPoints) : 0
  // Owner 10/2: Quick Draw shows tillable / timber / pasture / water acres
  // and the state soil rating from the engine (IL IA IN MO NE KS), not
  // just total acres. Debounced so a dot-by-dot draw fires one call.
  const [drawEngine, setDrawEngine] = useState<DrawStats | null>(null)
  const [drawEngineLoading, setDrawEngineLoading] = useState(false)
  useEffect(() => {
    if (drawPoints.length < 3) { setDrawEngine(null); return }
    let cancelled = false
    setDrawEngineLoading(true)
    const t = setTimeout(async () => {
      try {
        const ring = drawPoints.map((p) => [p.lng, p.lat])
        ring.push(ring[0])
        const r = await drawStats({ type: 'Polygon', coordinates: [ring] })
        if (!cancelled) setDrawEngine(r)
      } catch {
        if (!cancelled) setDrawEngine(null)
      } finally {
        if (!cancelled) setDrawEngineLoading(false)
      }
    }, 600)
    return () => { cancelled = true; clearTimeout(t) }
  }, [drawPoints])

  const handleCopyDrawStats = useCallback(async () => {
    if (drawPoints.length < 3 || !drawCentroid) return
    const lines = [
      `Acres: ${formatDrawAcres(drawAcres)}`,
      ...drawAreaFigures(drawEngine).map((f) => `${f.label}: ${f.value}`),
      `Points: ${drawPoints.length}`,
      `Center: ${drawCentroid.lat.toFixed(6)}, ${drawCentroid.lng.toFixed(6)}`, // num-ok: map coordinates
    ]
    if (drawGeo?.civil_township) lines.push(`Township: ${drawGeo.civil_township}${drawGeo.plss ? ` · ${drawGeo.plss.label}` : ''}`)
    if (drawGeo?.county) lines.push(`County: ${drawGeo.county} County${drawGeo.state_name ? `, ${drawGeo.state_name}` : ''}`)
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      setDrawCopyStatus('copied')
      setTimeout(() => setDrawCopyStatus('idle'), 1500)
    } catch {
      // clipboard permission denied or unavailable — silently no-op,
      // same as the rest of this file's best-effort clipboard calls.
    }
  }, [drawPoints, drawCentroid, drawAcres, drawGeo, drawEngine])

  const handleClearDrawArea = useCallback(() => {
    setDrawPoints([])
    setDrawGeo(null)
  }, [])

  // Marker for the pin (shared-link OR user-set — same marker either
  // way). Clicking it reopens the Pin view. Extends the pre-9/8
  // sharedPin-only marker effect.
  const pinMarkerRef = useRef<maplibregl.Marker | null>(null)
  useEffect(() => {
    const map = mapRef.current
    if (pinMarkerRef.current) {
      pinMarkerRef.current.remove()
      pinMarkerRef.current = null
    }
    if (!pin || !map || !mapLoaded) return
    // A saved pin is already on the map (its own goat pin) while My Pins is on.
    if (pin.savedId && myPinsOn) return

    const marker = new maplibregl.Marker(goatSetPinMarkerOptions())
      .setLngLat([pin.lng, pin.lat])
      .addTo(map)

    const el = marker.getElement()
    el.setAttribute('role', 'img')
    el.setAttribute('aria-label', `Pin at ${pin.lat}, ${pin.lng} — click to view details`)
    el.style.cursor = 'pointer'
    el.addEventListener('click', (e) => {
      e.stopPropagation()
      setUtilitiesView('pin')
      setUtilitiesOpen(true)
    })

    pinMarkerRef.current = marker

    return () => {
      marker.remove()
      pinMarkerRef.current = null
    }
  }, [pin, mapLoaded, myPinsOn])

  // Saved pins (owner 11/23): a goat pin (owner 12/15) + name label per pin while My
  // Pins is on; a click opens the Pin view with Rename / Delete.
  const savedPinMarkersRef = useRef<maplibregl.Marker[]>([])
  useEffect(() => {
    const map = mapRef.current
    savedPinMarkersRef.current.forEach(m => m.remove())
    savedPinMarkersRef.current = []
    if (!map || !mapLoaded || !myPinsOn || !savedPinsAvailable) return
    for (const sp of savedPins) {
      const marker = new maplibregl.Marker(goatSetPinMarkerOptions())
        .setLngLat([sp.lng, sp.lat])
        .addTo(map)
      const el = marker.getElement()
      el.setAttribute('data-gg-saved-pin', sp.id)
      el.setAttribute('role', 'button')
      el.setAttribute('aria-label', `Saved pin ${sp.name}`)
      el.style.cursor = 'pointer'
      const label = document.createElement('div')
      label.textContent = sp.name
      label.style.cssText = 'position:absolute;left:38px;top:9px;white-space:nowrap;max-width:180px;overflow:hidden;text-overflow:ellipsis;' +
        'padding:2px 6px;border-radius:4px;background:rgba(0,0,0,0.72);color:#fff;font:600 11px/1.3 system-ui,sans-serif;pointer-events:none'
      el.appendChild(label)
      el.addEventListener('click', (e) => {
        e.stopPropagation()
        setPinMode(false)
        setPin({ lat: sp.lat, lng: sp.lng, savedId: sp.id, name: sp.name })
        setUtilitiesView('pin')
        setUtilitiesOpen(true)
      })
      savedPinMarkersRef.current.push(marker)
    }
    return () => {
      savedPinMarkersRef.current.forEach(m => m.remove())
      savedPinMarkersRef.current = []
    }
  }, [savedPins, myPinsOn, savedPinsAvailable, mapLoaded])

  // "while a pin exists or a non-default layer/year is active" — owner spec.
  // Owner 12/3: Set Pin lights the button only while it is ON (placing the
  // pin). It used to stay lit for as long as a pin sat on the map, so it
  // never went back to normal after the pin was set or placing was cancelled.
  const utilitiesActive = pinMode || baseOverlay !== null || terrain3DOn || aerialYear !== null || drawPoints.length > 0

  // Mirrors utilitiesOpen/utilitiesActive up to the nav bar (owner ruling
  // 2026-09-08: the trigger button now lives in PortalNavBar, which has
  // no other way to see this component's internal panel/pin/layer state).
  useEffect(() => {
    onUtilitiesActiveChange?.(utilitiesOpen || utilitiesActive)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [utilitiesOpen, utilitiesActive])

  // Filter options — fetched once on mount, always shows ALL available states/counties
  const [filterOptions, setFilterOptions] = useState<{ states: string[]; counties_by_state: Record<string, string[]>; townships_by_county: Record<string, string[]> }>({ states: [], counties_by_state: {}, townships_by_county: {} })

  useEffect(() => {
    fetch(`${API_URL}/api/map/filter-options`)
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data) setFilterOptions(data) })
      .catch(() => {})
  }, [])

  // Filter state. Declared here (ABOVE the today's-tracts fetch effect
  // below, out of its usual reading-order position) because that effect
  // now depends on `appliedFilters` — a hook referenced in an effect's
  // closure/dep-array must already be initialized by the time that
  // effect statement runs during the component's render pass, or React
  // throws a TDZ "Cannot access before initialization" error.
  // Comp report map (subjectTractId set) opens at "All time" — old recorded
  // sales are the whole point of comparables (owner 2026-08-13) — and its
  // panel must SAY so (owner 2026-09-08). Explore keeps the 6-year default.
  const modeInitialFilters = useMemo<FilterState>(
    () => (subjectTractId ? { ...INITIAL_FILTERS, dateRange: 'all' } : INITIAL_FILTERS),
    [subjectTractId],
  )
  const modeDefaultDateRange = subjectTractId ? 'all' : DEFAULT_DATE_RANGE
  const [filters, setFilters] = useState<FilterState>(modeInitialFilters)
  const [filterOpen, setFilterOpenInternal] = useState(false)
  // Filters to layer on top of appliedFilters the next time the panel
  // opens — see the re-seed effect below. Set by the state badge's
  // "Filter" link so the panel opens with that state already selected.
  const pendingFilterSeedRef = useRef<Partial<FilterState> | null>(null)
  const filtersRef = useRef<FilterState>(modeInitialFilters)
  // Apply-atomic model: `filters` is the DRAFT the panel edits live;
  // `appliedFilters` is the committed snapshot that drives every
  // indicator (count bubbles, Filter-button dot, durable-dot refetch).
  // The two only converge at the same handful of commit points where
  // filtersRef.current is assigned today (Apply, Reset, chat-search
  // commit, external reset) — see each site below. Editing the panel
  // must NEVER touch this.
  const [appliedFilters, setAppliedFilters] = useState<FilterState>(modeInitialFilters)
  // Registry-gated map filters (step 3, 2026-08-15): parcel_data_states off
  // GET /api/regrid/config, mirrored into its OWN early state for the exact
  // TDZ reason documented above `filters`/`appliedFilters` — filterParamString
  // (just below) needs it in a dependency array and is declared here, well
  // before the full regridConfig state + fetch effect further down the
  // component. Set from that SAME fetch (see the regridConfig effect below),
  // not a second network call. The full regridConfig object (declared later)
  // remains the source of truth for parcelDataScope/UI derivations that
  // don't have this ordering constraint.
  const [parcelDataStates, setParcelDataStates] = useState<string[] | undefined>(undefined)

  // ── Map It: one tract's editing session on this map ──────────────
  // Saving turns "Show My Saved Maps" on and refreshes its geometry so
  // the new map is visible immediately; the user never leaves this page.
  const onMapItSaved = useCallback((info: SavedInfo) => {
    // Owner 11/2: stay in Map It after Save — the bar shows the report
    // buttons so the reports can be built right after saving. "Done"
    // leaves and opens the saved tract's panel.
    setMyTractsOn(true)
    refreshMyTracts()
    setSavedPanelNonce(n => n + 1)
    const mode = mappingModeRef.current
    // The server names a project it makes after the tract; a locked
    // project keeps its own name.
    const projName = info.projectName
      || (mode?.projectId && mode.projectId === info.projectId ? mode.projectName : null)
      || info.name || 'your maps'
    const project = info.projectId ? { id: info.projectId, name: projName } : null
    setMapItSaved({ id: info.id, project })
    // Owner 12/1: after a save, ask "add another tract or finished?" —
    // every Map It session except reopening a saved tract (Edit in Map It
    // stays exactly as it was). Only after a successful save: onSaved never
    // fires for a failed one, and the popup goes again on the next edit.
    if (!mode || mode.start.kind === 'tract') {
      showZoomToast(`Saved to ${projName}`)
    } else {
      // (the popup says it — no toast on top of it)
      setSavedPopup({ tractName: info.name, project })
      setPromptStage('saved')
      setPromptAnswer(null)
      clearMapItSearch()
      setChooseArmed(false)
      setProjectTractNames((n) => (n.includes(info.name) ? n : [...n, info.name]))
    }
  }, [])
  // (mirrors the editor's savedId: set on load of a saved tract, on a
  // parcel that already has one, and after the first save)
  const tractEditor = useTractEditor({
    mapRef, enabled: !!mappingMode, start: mappingMode?.start ?? null,
    projectId: mappingMode?.projectId ?? null, projectName: mappingMode?.projectName ?? null,
    onSaved: onMapItSaved,
  })
  useEffect(() => { setEditingTractId(mappingMode ? tractEditor.savedId : null) }, [mappingMode, tractEditor.savedId])

  // ── Map It project workflow (owner 12/1) ──────────────────────────
  const mapItSessionId = tractSessionId(mappingMode?.start as any)
  // A new session: open on the prompt card when asked, forget the last
  // search, and learn the project's tract names for the default name.
  useEffect(() => {
    setPromptStage(mappingMode?.prompt ? 'prompt' : null)
    setPromptAnswer(null); setPromptHint(null); setSavedPopup(null)
    clearMapItSearch()
    const pid = mappingMode?.projectId
    setProjectTractNames([])
    if (!pid || mappingMode?.start.kind === 'tract') return
    let live = true
    getProject(pid).then((r) => { if (live) setProjectTractNames((r.parcels || []).map((t: any) => String(t.name || ''))) })
      .catch(() => { /* the name box still works; a duplicate gets the server's sentence */ })
    return () => { live = false }
  }, [mapItSessionId]) // eslint-disable-line react-hooks/exhaustive-deps
  // Draw or Choose picked (from the card or the bar): shrink to the compact
  // search so the map is clear but the search is still there.
  // A click on a found parcel IS the choice (owner 12/2): once its outline
  // has loaded, close the popup and go straight to Land Types.
  const resultClickRef = useRef(false)
  const justChoseRef = useRef(false)
  useEffect(() => {
    if (!resultClickRef.current || tractEditor.boundary.length === 0) return
    resultClickRef.current = false
    justChoseRef.current = true   // the next effect still sees the old stage this pass
    setPromptStage(null)
    tractEditor.setMode('landtypes')
  }, [tractEditor.boundary.length]) // eslint-disable-line react-hooks/exhaustive-deps
  // Same after the popup's own Draw a tract (Done) or Choose a parcel (the
  // click): the outline is in, so the popup closes and Land Types opens.
  useEffect(() => {
    if (promptStage !== 'compact' || tractEditor.drawing || chooseArmed) return
    if (tractEditor.boundary.length === 0 || tractEditor.mode !== 'outline' || tractEditor.savedId) return
    setPromptStage(null)
    tractEditor.setMode('landtypes')
  }, [promptStage, tractEditor.drawing, chooseArmed, tractEditor.boundary.length]) // eslint-disable-line react-hooks/exhaustive-deps
  // A failed load must not turn a later drawing into an auto-jump.
  useEffect(() => { if (tractEditor.drawing || chooseArmed || !mappingMode) resultClickRef.current = false }, [tractEditor.drawing, chooseArmed, mappingMode])
  useEffect(() => {
    if (justChoseRef.current) { justChoseRef.current = false; return }
    if (resultClickRef.current) return
    if (promptStage === 'prompt' && (tractEditor.drawing || chooseArmed || tractEditor.boundary.length > 0)) setPromptStage('compact')
  }, [promptStage, tractEditor.drawing, chooseArmed, tractEditor.boundary.length])
  // Never show "saved" over unsaved edits.
  useEffect(() => {
    if (promptStage === 'saved' && tractEditor.dirty) { setPromptStage(null); setSavedPopup(null) }
  }, [promptStage, tractEditor.dirty])

  /** Highlights + the briefly-flashed outline for a search answer. */
  const MAPIT_SRC = 'mapit-search', MAPIT_OUTLINE = 'mapit-search-outline'
  const MAPIT_CLICK_LAYERS = ['mapit-search-fill', 'mapit-search-dots']
  const outlineTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  function ensureMapItSearchLayers(map: maplibregl.Map) {
    const before = map.getLayer('cm-frame-fill') ? 'cm-frame-fill' : undefined
    if (!map.getSource(MAPIT_OUTLINE)) map.addSource(MAPIT_OUTLINE, { type: 'geojson', data: EMPTY_FC })
    if (!map.getSource(MAPIT_SRC)) map.addSource(MAPIT_SRC, { type: 'geojson', data: EMPTY_FC })
    const add = (layer: any) => { if (!map.getLayer(layer.id)) map.addLayer(layer, before) }
    // Purple, never pink (owner 12/2): pink is auction tracts and sale dots.
    // The flashed county / township / section outline sits over a dark casing.
    add({ id: 'mapit-search-outline-fill', type: 'fill', source: MAPIT_OUTLINE, paint: { 'fill-color': OWNER_DOT_DEFAULT_COLOR, 'fill-opacity': 0.08 } })
    add({ id: 'mapit-search-outline-casing', type: 'line', source: MAPIT_OUTLINE, paint: { 'line-color': '#000000', 'line-width': 7, 'line-opacity': 0.45 } })
    add({ id: 'mapit-search-outline-line', type: 'line', source: MAPIT_OUTLINE, paint: { 'line-color': OWNER_DOT_DEFAULT_COLOR, 'line-width': 3.5, 'line-opacity': 1 } })
    // Found parcels: a dot each, no outline (the parcel lines are already
    // on the map). The fill is invisible — it only makes a click anywhere
    // inside a found parcel choose it.
    add({ id: 'mapit-search-fill', type: 'fill', source: MAPIT_SRC, filter: ['==', ['get', 'shape'], 1],
          paint: { 'fill-color': '#000000', 'fill-opacity': 0 } })
    add({ id: 'mapit-search-dots', type: 'circle', source: MAPIT_SRC, filter: ['==', ['get', 'shape'], 0],
          paint: { 'circle-color': OWNER_DOT_DEFAULT_COLOR, 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 1.5,
                   'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 4, 14, 7] } })
  }
  function clearMapItSearch() {
    const map = mapRef.current
    if (outlineTimer.current) { clearTimeout(outlineTimer.current); outlineTimer.current = null }
    try {
      ;(map?.getSource(MAPIT_SRC) as maplibregl.GeoJSONSource | undefined)?.setData(EMPTY_FC)
      ;(map?.getSource(MAPIT_OUTLINE) as maplibregl.GeoJSONSource | undefined)?.setData(EMPTY_FC)
    } catch { /* map gone */ }
  }
  /** Fit padding that keeps the result clear of the card (top) and the
   *  Map It bar (bottom). */
  const mapItPadding = () => {
    const h = containerRef.current?.clientHeight ?? 800
    // Below the card as it stands (its height changes with the answer).
    const card = typeof document !== 'undefined' ? document.querySelector('[data-testid="mapit-prompt"]') as HTMLElement | null : null
    const cTop = containerRef.current?.getBoundingClientRect().top ?? 0
    const cardBottom = card ? Math.round(card.getBoundingClientRect().bottom - cTop) + 16 : (portalMode ? 76 : 16) + 230
    const bottom = Math.min(170, Math.round(h * 0.25))
    // Owner 12/7: the Add-a-tract card docks on the right — keep the result
    // clear of its side instead of its bottom (unless the map is too narrow).
    if (card?.dataset.dock === 'right') {
      const w = containerRef.current?.clientWidth ?? 1200
      const side = Math.round(card.getBoundingClientRect().width) + 72
      if (w - side >= 420) return { top: (portalMode ? 76 : 16) + 16, bottom, left: 40, right: side }
    }
    const top = Math.min(Math.max(cardBottom, 60), Math.round(h * 0.45))
    return { top, bottom, left: 40, right: 40 }
  }
  const runMapItSearch = useCallback(async (q: string) => {
    const map = mapRef.current
    setPromptSearching(true)
    let a: MapItSearchAnswer
    try {
      const c = map?.getCenter()
      a = await searchMap(q, c && map ? { lat: c.lat, lng: c.lng, zoom: map.getZoom() } : null)
      if (!a || typeof a.message !== 'string') throw new Error('')
    } catch (e) {
      a = { kind: 'message', message: searchErrorText(e) }
    } finally {
      setPromptSearching(false)
    }
    if (!mappingModeRef.current) return
    setPromptAnswer(a)
    setPromptHint(null)
    if (!map) return
    const moves = a.kind !== 'message' && a.kind !== 'outside' && a.kind !== 'pick'
    if (!moves) return   // a failed search never touches the map or the last highlights
    try {
      ensureMapItSearchLayers(map)
      ;(map.getSource(MAPIT_SRC) as maplibregl.GeoJSONSource).setData(highlightFeatures(a.parcels) as any)
      const outline = a.outline && (a.outline.type === 'Polygon' || a.outline.type === 'MultiPolygon') ? a.outline : null
      ;(map.getSource(MAPIT_OUTLINE) as maplibregl.GeoJSONSource).setData(outline
        ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: outline }] } as any : EMPTY_FC)
      if (outlineTimer.current) clearTimeout(outlineTimer.current)
      if (outline) {
        outlineTimer.current = setTimeout(() => {
          try { (mapRef.current?.getSource(MAPIT_OUTLINE) as maplibregl.GeoJSONSource | undefined)?.setData(EMPTY_FC) } catch { /* gone */ }
        }, 8000)
      }
    } catch { /* style reloading — the camera still moves */ }
    const cam = cameraFor(a)
    if (cam?.kind === 'fit') map.fitBounds(cam.bounds as any, { padding: mapItPadding(), maxZoom: cam.maxZoom, duration: 900 })
    else if (cam?.kind === 'center') map.flyTo({ center: cam.center, zoom: cam.zoom, duration: 900 })
    map.once('moveend', () => setPromptHint(zoomHint(map.getZoom(), promptAnswerRef.current)))
  }, [portalMode]) // eslint-disable-line react-hooks/exhaustive-deps
  // The zoom hint follows the user's own zooming while an answer is up.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mappingMode || !promptAnswer) return
    const on = () => setPromptHint(zoomHint(map.getZoom(), promptAnswerRef.current))
    map.on('zoomend', on)
    return () => { try { map.off('zoomend', on) } catch { /* gone */ } }
  }, [mappingMode, promptAnswer])
  // Highlights stay until a new search, the save, or the end of Map It.
  useEffect(() => { if (!mappingMode) { clearMapItSearch(); setPromptStage(null); setSavedPopup(null) } }, [mappingMode]) // eslint-disable-line react-hooks/exhaustive-deps
  // "Click one to choose it": a click on a highlighted parcel loads it as
  // the tract while nothing is outlined yet (Choose armed has its own
  // handler, which also takes these clicks).
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mappingMode || !promptAnswer?.parcels?.length) return
    const onClick = (e: maplibregl.MapMouseEvent) => {
      const ed = tractEditorRef.current
      if (chooseArmedRef.current || !ed || ed.drawing || ed.savedId || ed.mode !== 'outline' || ed.boundary.length > 0) return
      const layers = MAPIT_CLICK_LAYERS.filter((l) => map.getLayer(l))
      const f = layers.length ? map.queryRenderedFeatures(e.point, { layers })[0] : undefined
      const id = chosenParcelId(f?.properties as any)
      if (id) { resultClickRef.current = true; void ed.loadParcel(id, false) }
    }
    const enter = () => { map.getCanvas().style.cursor = 'pointer' }
    const leave = () => { map.getCanvas().style.cursor = '' }
    map.on('click', onClick)
    for (const l of MAPIT_CLICK_LAYERS) { map.on('mouseenter', l, enter); map.on('mouseleave', l, leave) }
    return () => {
      try {
        map.off('click', onClick)
        for (const l of MAPIT_CLICK_LAYERS) { map.off('mouseenter', l, enter); map.off('mouseleave', l, leave) }
      } catch { /* map torn down */ }
    }
  }, [mappingMode, promptAnswer]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Start an empty session in a project, on the prompt card. */
  const startAddTract = useCallback((p: { id: string; name: string } | null) => {
    setLandDetail(null)
    setMappingMode({ start: { kind: 'empty', key: newSessionKey() }, projectId: p?.id ?? null, projectName: p?.name ?? null, prompt: true })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  /** Leave Map It onto Saved Projects with this project open (its tracts showing). */
  const openProjectInSaved = useCallback((projectId: string | null | undefined) => {
    setMappingMode(null)
    if (!projectId) return
    window.dispatchEvent(new CustomEvent('gg:open-saved-project', { detail: { projectId } }))
  }, [])

  // Reload the saved-maps layer after a save / rename / move / delete.
  function refreshMyTracts() {
    allTractsGeometry(true)
      .then(r => { setMyTracts(r.tracts); setMyTractsLoaded(true); setMyTractsError(null) })
      .catch(() => { /* the layer refreshes on next load */ })
  }

  // Fly to a saved map and outline it for a moment. Turns the layer on
  // and loads the geometry first when it is not there yet.
  const showSavedTract = useCallback(async (tractId: string) => {
    setMyTractsOn(true)
    let list = myTractsRef.current
    if (!list.some(t => t.id === tractId)) {
      try {
        const r = await allTractsGeometry(true)
        list = r.tracts
        setMyTracts(r.tracts); setMyTractsLoaded(true); setMyTractsError(null)
      } catch { return }
    }
    const t = list.find(x => x.id === tractId)
    const map = mapRef.current
    const bb = t?.boundary ? bboxOf(t.boundary.coordinates) : null
    if (!t || !map || !bb) return
    const narrow = (containerRef.current?.clientWidth ?? 800) < 700
    map.fitBounds(bb as any, {
      padding: { top: 90, bottom: 90, left: 60, right: narrow ? 60 : 340 + 60 },
      maxZoom: 17, duration: 800,
    })
    const SRC = 'saved-tract-highlight', LYR = 'saved-tract-highlight-line'
    try {
      if (!map.getSource(SRC)) {
        map.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      }
      if (!map.getLayer(LYR)) {
        map.addLayer({ id: LYR, type: 'line', source: SRC,
          paint: { 'line-color': '#F58CDE', 'line-width': 5, 'line-opacity': 0.95 } })
      }
      const src = map.getSource(SRC) as maplibregl.GeoJSONSource
      src.setData({ type: 'Feature', properties: {}, geometry: t.boundary } as any)
      setTimeout(() => {
        try { (mapRef.current?.getSource(SRC) as maplibregl.GeoJSONSource | undefined)
          ?.setData({ type: 'FeatureCollection', features: [] } as any) } catch { /* map gone */ }
      }, 2600)
    } catch { /* style reloading; the fly-to still happened */ }
  }, [])

  const filterSlide = useSlide(filterOpen, 240)
  // Belt and braces for the sideways-scroll bug above: nothing on this
  // page should ever be scrolled horizontally.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const root = containerRef.current?.parentElement
    if (root && root.scrollLeft) root.scrollLeft = 0
    if (window.scrollX) window.scrollTo(0, window.scrollY)
    if (document.documentElement.scrollLeft) document.documentElement.scrollLeft = 0
  }, [utilitiesOpen, savedPanelOpen, filterOpen])

  useEffect(() => { onMappingModeChange?.(!!mappingMode) }, [!!mappingMode]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onMapItAccessChange?.(canUseProjectMaps) }, [canUseProjectMaps]) // eslint-disable-line react-hooks/exhaustive-deps
  // Map It from the auction tract panel (owner 11/5): seed the editor with
  // the tract's boundary; the rest of the session is the parcel flow.
  useEffect(() => {
    if (!mapItTractRequest || !canUseProjectMaps) return
    setLandDetail(null)
    setMappingMode({
      start: { kind: 'boundary', key: mapItTractRequest.key, geometry: mapItTractRequest.geometry, name: mapItTractRequest.name, state: mapItTractRequest.state, tractId: mapItTractRequest.tractId, statedAcres: mapItTractRequest.statedAcres },
      projectId: null, projectName: null,
    })
  }, [mapItTractRequest?.key]) // eslint-disable-line react-hooks/exhaustive-deps

  // Owner 11/1: a My Maps screen (Saved Projects, Saved Reports, Notes,
  // Products) closes on ANY click outside it (a parcel, the map, a nav
  // item), same rule as the My Maps panel.
  const anyMyMapsScreen = savedPanelOpen || savedReportsOpen || notesPanelOpen || productsPanelOpen
  useEffect(() => {
    if (!anyMyMapsScreen) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null
      if (!t) return
      if (t.closest('[data-gg-mymaps-screen]') || t.closest('[data-gg-reports-panel]')) return
      openMyMapsScreen(null)
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [anyMyMapsScreen, openMyMapsScreen])
  // My Maps counts: fetched each time the menu opens, so they match the screens.
  useEffect(() => {
    if (!utilitiesOpen || (!canUseProjectMaps && !canUseProducts)) return
    let live = true
    myMapsCounts().then((c) => { if (live) setMyMapsCountsState(c) }).catch(() => { /* rows show without numbers */ })
    return () => { live = false }
  }, [utilitiesOpen, canUseProjectMaps, canUseProducts])
  // "‹ My Maps" on every screen: back to the menu (owner 11/15).
  const backToMyMaps = useCallback(() => {
    openMyMapsScreen(null)
    setUtilitiesView('menu')
    setUtilitiesOpen(true)
  }, [openMyMapsScreen]) // eslint-disable-line react-hooks/exhaustive-deps

  // Notes "+ New": the armed banner goes once the tapped parcel's panel opens.
  useEffect(() => { if (noteArmed && landDetail?.startNote) setNoteArmed(false) }, [landDetail, noteArmed])

  // Opening a note from the Notes screen (owner 11/10): ALWAYS flies to its
  // item and opens its panel; if the record can't load, the parcel panel
  // still opens there with the item's notes (never a dead end).
  const openNoteResult = (r: NoteSearchResult) => {
    // Owner 11/10: a Notes search result ALWAYS flies to its item and
    // opens its panel; if the record can't load, the parcel panel
    // still opens there with the item's notes (never a dead end).
    const it = r.item
    setSavedPanelOpen(false)
    setUtilitiesOpen(false)
    if (it.kind === 'saved' && it.id) {
      void showSavedTract(it.id)
      setLandDetail(null)
      setTimeout(() => setSavedTractOpen({ id: it.id! }), 0)
      return
    }
    void (async () => {
      const at = await locateNoteItem(it)
      if (at && mapRef.current) {
        mapRef.current.flyTo({ center: [at.lng, at.lat], zoom: Math.max(mapRef.current.getZoom(), 14.5), duration: 900 })
      }
      if (it.kind === 'tract' && it.id) {
        const open = () => {
          const t = tractMapRef.current.get(it.id!)
          if (!t) return false
          const sd = buildTractSaleDetail(t)
          setLandDetail(null)
          if (portalMode && onTractSelected) { lastPortalSaleRef.current = sd; onTractSelected(sd) } else setSelectedSale(sd)
          return true
        }
        // The tract loads with the view it flew to.
        for (let i = 0; i < 10 && !open(); i++) await new Promise((res) => setTimeout(res, 500))
        if (tractMapRef.current.get(it.id)) return
      }
      setLandDetail({
        parcelProps: null, soilProps: null, csbProps: null, ll_uuid: it.kind === 'parcel' ? it.id : null,
        clickLng: at?.lng ?? null, clickLat: at?.lat ?? null,
        activeOverlay: baseOverlayRef.current, source: 'parcel', tileGeometry: null, noteKey: it.key,
      })
    })()
  }

  // Report card tap (owner 11/22): fly to the row, highlight it, open its panel.
  // Same open paths as a Notes result (openNoteResult above) so a card opens
  // exactly what a tap on the map would.
  const focusNonceRef = useRef<number | null>(null)
  useEffect(() => {
    if (!focusReportRow || !mapLoaded || focusNonceRef.current === focusReportRow.nonce) return
    focusNonceRef.current = focusReportRow.nonce
    const row = focusReportRow.row
    const map = mapRef.current
    if (!map) return
    const pts: [number, number][] = []
    const walk = (c: any) => {
      if (!Array.isArray(c)) return
      if (c.length >= 2 && typeof c[0] === 'number' && typeof c[1] === 'number') { pts.push([c[0], c[1]]); return }
      c.forEach(walk)
    }
    walk(row.polygonCoordinates)
    const lat = typeof row.latitude === 'number' ? row.latitude : null
    const lng = typeof row.longitude === 'number' ? row.longitude : null
    // Room for the report panel on the left and the details panel on the right.
    const padding = { top: 90, bottom: 60, left: 560, right: LAND_DETAIL_PANEL_WIDTH + 40 }
    try {
      if (pts.length >= 3) {
        const xs = pts.map(p => p[0]), ys = pts.map(p => p[1])
        map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding, maxZoom: 16, duration: 900 })
      } else if (lat != null && lng != null) {
        map.flyTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 15), padding, duration: 900 })
      }
    } catch { /* padding larger than the map on a small window */
      if (lat != null && lng != null) map.flyTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 15), duration: 900 })
    }
    setSavedPanelOpen(false)
    setUtilitiesOpen(false)
    if (row.savedId) {
      void showSavedTract(row.savedId)
      setLandDetail(null)
      setTimeout(() => setSavedTractOpen({ id: row.savedId! }), 0)
      return
    }
    if (row.tractId) {
      const tractId = row.tractId
      void (async () => {
        for (let i = 0; i < 10; i++) {
          const t = tractMapRef.current.get(tractId)
          if (t) {
            const sd = buildTractSaleDetail(t)
            setLandDetail(null)
            if (portalMode && onTractSelected) { lastPortalSaleRef.current = sd; onTractSelected(sd) } else setSelectedSale(sd)
            return
          }
          await new Promise(res => setTimeout(res, 500))
        }
      })()
      return
    }
    const isUuid = (v: string | null | undefined) => !!v && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
    const nonce = focusReportRow.nonce
    // Once the map has arrived, open the parcel exactly as a tap on it would
    // (same handler, same tile feature) so the panel shows "Added" and the
    // highlight matches. Falls back to opening by id/point if the parcel's
    // tile feature is not on screen.
    let done = false
    const openParcel = () => {
      if (done || focusNonceRef.current !== nonce) return
      done = true
      try {
        const layers = parcelLayers(map, 'fill')
        if (layers.length && parcelClickRef.current) {
          let feats: maplibregl.MapGeoJSONFeature[] = []
          let point = lat != null && lng != null ? map.project([lng, lat]) : null
          if (point) feats = map.queryRenderedFeatures(point, { layers })
          let f = feats.find(x => (x.properties as any)?.path === row.id) || (row.id.startsWith('/') ? undefined : feats[0])
          if (!f && row.id.startsWith('/')) {
            // Point not inside the parcel (old click point) -> find it by path on screen.
            f = map.queryRenderedFeatures({ layers }).find(x => (x.properties as any)?.path === row.id)
            if (f) {
              const g: any = f.geometry
              const ring = g?.type === 'Polygon' ? g.coordinates[0] : g?.type === 'MultiPolygon' ? g.coordinates[0][0] : null
              if (ring?.length) {
                const cx = ring.reduce((a: number, c: number[]) => a + c[0], 0) / ring.length
                const cy = ring.reduce((a: number, c: number[]) => a + c[1], 0) / ring.length
                point = map.project([cx, cy])
              }
            }
          }
          if (f && point) {
            const lngLat = map.unproject(point)
            parcelClickRef.current({ point, lngLat, features: [f] } as any)
            return
          }
        }
      } catch { /* map torn down; fall through */ }
      setSelectedSale(null)
      onLandDetailOpen?.()
      setLandDetail({
        parcelProps: null, soilProps: null, csbProps: null,
        ll_uuid: isUuid(row.llUuid) ? row.llUuid! : (isUuid(row.id) ? row.id : null),
        clickLng: lng, clickLat: lat,
        activeOverlay: baseOverlayRef.current, source: 'parcel', tileGeometry: null,
      })
    }
    map.once('idle', openParcel)
    map.triggerRepaint() // already there -> still fires idle
    setTimeout(openParcel, 4000)
  }, [focusReportRow, mapLoaded]) // eslint-disable-line react-hooks/exhaustive-deps

  // Saved Projects panel: clicking a project zooms to all of its maps
  // (owner 10/30) and turns the saved-maps layer on.
  const showSavedProject = useCallback(async (projectId: string) => {
    setMyTractsOn(true)
    let list = myTractsRef.current
    if (!list.some(t => tractProjectIds(t).includes(projectId))) {
      try {
        const r = await allTractsGeometry(true)
        list = r.tracts
        setMyTracts(r.tracts); setMyTractsLoaded(true); setMyTractsError(null)
      } catch { return }
    }
    const map = mapRef.current
    if (!map) return
    let w = 180, so = 90, e = -180, n = -90, seen = false
    for (const t of list) {
      if (!tractProjectIds(t).includes(projectId) || !t.boundary) continue
      const bb = bboxOf(t.boundary.coordinates)
      if (!bb) continue
      seen = true
      w = Math.min(w, bb[0][0]); so = Math.min(so, bb[0][1]); e = Math.max(e, bb[1][0]); n = Math.max(n, bb[1][1])
    }
    if (!seen) { showZoomToast('No maps in this project yet.'); return }
    const narrow = (containerRef.current?.clientWidth ?? 800) < 700
    map.fitBounds([[w, so], [e, n]], {
      padding: { top: 90, bottom: 90, left: 60, right: narrow ? 60 : 340 + 60 },
      maxZoom: 16, duration: 800,
    })
  }, [])

  // Owner 11/10: "Open project" on a report's Save confirmation opens the
  // Saved Projects panel on that project and shows its items on the
  // saved-maps layer (fresh geometry: the items were just written).
  useEffect(() => {
    const onOpen = (ev: Event) => {
      const projectId = (ev as CustomEvent<{ projectId?: string }>).detail?.projectId
      if (!projectId) return
      void (async () => {
        try {
          const r = await allTractsGeometry(true)
          myTractsRef.current = r.tracts
          setMyTracts(r.tracts); setMyTractsLoaded(true); setMyTractsError(null)
        } catch { /* showSavedProject fetches again */ }
        setSavedPanelNonce(n => n + 1)
        setSavedPanelFocus({ projectId, n: Date.now() })
        setSavedPanelOpen(true)
        void showSavedProject(projectId)
      })()
    }
    window.addEventListener('gg:open-saved-project', onOpen)
    // A save a reload interrupted finishes now, on its own.
    resumePendingProjectSaves(() => setSavedPanelNonce(n => n + 1))
    return () => window.removeEventListener('gg:open-saved-project', onOpen)
  }, [showSavedProject])

  // Choose Parcel: while armed, the next click on a parcel loads its
  // outline as the tract. The normal parcel handler is suspended
  // (mapInteractionSuspendedRef), so this one gets the click.
  useEffect(() => { if (!mappingMode) setChooseArmed(false) }, [mappingMode])
  useEffect(() => {
    const map = mapRef.current
    if (!chooseArmed || !map) return
    const hint = 'Zoom in until parcel lines show, then click a parcel'
    const onPick = (e: maplibregl.MapMouseEvent) => {
      // A highlighted search result first (clickable at any zoom), then
      // the parcel lines.
      const fillIds = [...['mapit-search-fill', 'mapit-search-dots'].filter((l) => map.getLayer(l)), ...parcelLayers(map, 'fill')]
      const feats = fillIds.length
        ? map.queryRenderedFeatures(e.point, { layers: fillIds }) : []
      const id = chosenParcelId(feats[0]?.properties as any)
      if (!id) { showZoomToast(hint); return }
      setChooseArmed(false)
      void tractEditorRef.current?.loadParcel(String(id), true)
    }
    map.on('click', onPick)
    map.getCanvas().style.cursor = 'crosshair'
    return () => {
      try { map.off('click', onPick); map.getCanvas().style.cursor = '' } catch { /* map torn down */ }
    }
  }, [chooseArmed])
  // Add parcels (owner 12/21): while on, a click on a parcel adds it to
  // the tract (or takes it out if it is already in). Same parcel layers
  // and the same id pick as Choose Parcel.
  const addingParcels = !!mappingMode && tractEditor.adding
  useEffect(() => {
    const map = mapRef.current
    if (!addingParcels || !map) return
    const hint = 'Zoom in until parcel lines show, then click a parcel'
    const onPick = (e: maplibregl.MapMouseEvent) => {
      const ed = tractEditorRef.current
      if (!ed || ed.mode !== 'outline' || ed.drawing) return
      // A corner handle is for dragging, never a parcel pick.
      if (map.getLayer(LYR_VERTS) && map.queryRenderedFeatures(e.point, { layers: [LYR_VERTS] }).length) return
      const fillIds = [...['mapit-search-fill', 'mapit-search-dots'].filter((l) => map.getLayer(l)), ...parcelLayers(map, 'fill')]
      const feats = fillIds.length ? map.queryRenderedFeatures(e.point, { layers: fillIds }) : []
      const id = chosenParcelId(feats[0]?.properties as any)
      if (!id) { showZoomToast(hint); return }
      void ed.toggleParcel(String(id))
    }
    map.on('click', onPick)
    map.getCanvas().style.cursor = 'copy'
    return () => {
      try { map.off('click', onPick); map.getCanvas().style.cursor = '' } catch { /* map torn down */ }
    }
  }, [addingParcels]) // eslint-disable-line react-hooks/exhaustive-deps
  const tractEditorRef = useRef<typeof tractEditor | null>(null)
  tractEditorRef.current = tractEditor
  // While mapping, the other panels stay out of the way.
  useEffect(() => {
    if (!mappingMode) return
    setSavedPanelOpen(false)
    setLandDetail(null)
    setSavedTractOpen(null)
    setUtilitiesOpen(false)
    setFilterOpenInternal(false)
  }, [mappingMode, utilitiesOpen, filterOpen])

  // The saved-tract panel and the other right-hand panels never stack: it
  // closes when the parcel panel, Saved Projects or the My Maps menu opens.
  useEffect(() => { if (landDetail || savedPanelOpen || utilitiesOpen) setSavedTractOpen(null) },
    [landDetail, savedPanelOpen, utilitiesOpen])
  // ...and on any click outside it (same rule as the Saved Projects panel).
  useEffect(() => {
    if (!savedTractOpen) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null
      if (!t) return
      if (t.closest('[data-gg-saved-tract-panel]') || t.closest('[data-gg-reports-panel]')) return
      // A click on a saved tract is handled by the map's own click handler,
      // which swaps the panel to that tract.
      if (t.closest('canvas.maplibregl-canvas') && mapRef.current) {
        const map = mapRef.current
        const rect = (map.getCanvas() as HTMLCanvasElement).getBoundingClientRect()
        const pt: [number, number] = [e.clientX - rect.left, e.clientY - rect.top]
        const layers = ['my-tracts-fill', 'my-tract-shapes-fill'].filter(l => map.getLayer(l))
        if (layers.length && map.queryRenderedFeatures(pt, { layers }).length) return
      }
      setSavedTractOpen(null)
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [savedTractOpen])

  // Fetch today's auction tracts on mount and re-fetch every 10 minutes
  // WHILE THE PAGE IS IN USE so the dots roll over correctly when the user
  // keeps the tab open past midnight (Central Time). Today's green dots are currently ALWAYS-ON
  // (unfiltered) — making them respect the applied filter is a decoupled
  // follow-up that needs the /api/map/tracts/today backend endpoint to
  // accept filter params first (sending them now would be inert and add a
  // blank→repopulate flicker on every Apply). Mount + 10-min refresh only.
  useEffect(() => {
    let cancelled = false
    const fetchToday = async () => {
      try {
        const res = await fetchWithAuth(`${API_URL}/api/map/tracts/today`)
        if (!res.ok) return
        const data: { count: number; tracts: ApiMapTract[] } = await res.json()
        if (!cancelled && Array.isArray(data?.tracts)) {
          setTodayTracts(data.tracts)
        }
      } catch {
        // Silent: this is a non-critical enrichment layer. If it fails the
        // map still renders everything else.
      }
    }
    // Owner 12/2: refresh only while someone is really using the page. A tab
    // left open (hidden, or visible but untouched) used to ask the server
    // every 10 minutes around the clock, which made idle accounts look like
    // the heaviest users. Now: the timer only fetches when the tab is showing
    // AND the person touched it in the last 10 minutes; coming back to a tab
    // whose data is 10+ minutes old refreshes it at once (so the dots still
    // roll over after midnight).
    const REFRESH_MS = 10 * 60 * 1000
    let lastFetch = Date.now()
    let lastActive = Date.now()
    const refreshIfStale = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastFetch < REFRESH_MS) return
      lastFetch = Date.now()
      void fetchToday()
    }
    const onActivity = () => {
      lastActive = Date.now()
      refreshIfStale()
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') onActivity()
    }
    void fetchToday()
    const interval = setInterval(() => {
      if (Date.now() - lastActive < REFRESH_MS) refreshIfStale()
    }, 60 * 1000)
    const activityEvents = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const
    activityEvents.forEach(ev => window.addEventListener(ev, onActivity, { passive: true }))
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      clearInterval(interval)
      activityEvents.forEach(ev => window.removeEventListener(ev, onActivity))
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  // Mutable ref so the unified map-click handler always reads the
  // current overlay without being torn down/re-created on every change.
  const baseOverlayRef = useRef<'crops' | 'csb' | 'ssurgo' | 'nccpi' | 'fsa' | 'engine' | 'precip' | 'slope' | 'hel' | null>(null)
  // Keep baseOverlayRef in sync with baseOverlay state.
  useEffect(() => { baseOverlayRef.current = baseOverlay }, [baseOverlay])

  // Serialized filter params used by the new state/county count
  // endpoints (and any future filter-aware fetcher). Apply-atomic model
  // (owner spec, 2026-07-25): keyed on appliedFilters, NOT the draft
  // `filters` the panel edits — count bubbles must not move until the
  // user hits Apply. Re-computes whenever appliedFilters changes, which
  // causes the count effects below to re-fire automatically. Also
  // re-computes when parcelDataStates loads/changes, so a state that just
  // came into scope forwards soil/tillable params to the count endpoints
  // without needing another Apply — same reason the dots/counts must never
  // disagree (see DEFAULT_PARCEL_SALE_WINDOW_YEARS above).
  const filterParamString = useMemo(() => {
    return new URLSearchParams(buildFilterParams(appliedFilters, parcelDataStates, allowedStates)).toString()
  }, [appliedFilters, parcelDataStates, allowedStates])

  // Load nationwide county centroids ONCE so the county-tier badges
  // can render for every U.S. county.
  useEffect(() => {
    let cancelled = false
    fetch('/data/county-centroids.json')
      .then(r => (r.ok ? r.json() : []))
      .then((data: any) => {
        if (cancelled || !Array.isArray(data)) return
        setAllCountyCentroids(data)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  // Load state silhouettes + bboxes ONCE on mount from us-states.json.
  // Used to render the silhouette badges with bbox-projected sizing.
  useEffect(() => {
    let cancelled = false
    // Retry (owner 10/30): one failed fetch here left every badge
    // without an outline for the whole session.
    const load = async (): Promise<any> => {
      for (let attempt = 0; attempt < 4; attempt++) {
        try { const r = await fetch('/data/us-states.json'); if (r.ok) return await r.json() } catch { /* retry */ }
        await new Promise(res => setTimeout(res, 800 * (attempt + 1)))
      }
      return null
    }
    load()
      .then((geo: any) => {
        if (cancelled || !geo?.features) return
        const paths: Record<string, string> = {}
        const centroids: Record<string, [number, number]> = {}
        const bboxes: Record<string, [[number, number], [number, number]]> = {}
        for (const feat of geo.features) {
          const abbr = ALL_STATE_NAME_TO_ABBR[feat?.properties?.NAME]
          if (!abbr) continue
          const path = featureToSvgPath(feat)
          if (path) paths[abbr] = path
          const bbox = featureBbox(feat)
          if (bbox) {
            bboxes[abbr] = bbox
            centroids[abbr] = [
              (bbox[0][0] + bbox[1][0]) / 2,
              (bbox[0][1] + bbox[1][1]) / 2,
            ]
          }
        }
        setStateSilhouettes(paths)
        setStateCentroids(centroids)
        setStateBboxes(bboxes)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  // Filter-aware state-tier counts. Auto-refetches when filters
  // change, so silhouette badges stay accurate to the user's filter
  // set across the entire DB (not just the cell-loader's loaded set).
  //
  // Clear-then-fetch (2026-07-09 incident): previously this effect left
  // whatever counts were already in state untouched until the new fetch
  // resolved, and a thrown fetch error (network blip, CORS, timeout) was
  // silently swallowed with no fallback — so a filtered chat search that
  // hit either case left the PREVIOUS (often unfiltered/nationwide) pink
  // count bubbles on screen indefinitely, contradicting the toast that
  // honestly reported zero matches. The tract-pin path already avoids
  // this by calling setTracts([]) the instant a filter changes (see
  // tractsGenRef); mirror that here so the count bubbles obey the same
  // "always reflect the active search" rule at every zoom level — they
  // now go blank the moment the filter changes and land on blank (never
  // stale) if the refetch fails outright.
  useEffect(() => {
    let cancel = false
    setStateCounts([])
    // Loading-badge bookkeeping (owner report 2026-08-04) — see
    // countCountsInflightRef's declaration up top for why this is a plain
    // in-flight counter rather than a gen-gated flag: a superseded fetch
    // (rapid filter changes) must still decrement so the badge can't stick.
    countCountsInflightRef.current += 1
    setCountCountsLoading(true)
    fetchWithAuth(`${API_URL}/api/map/state-tract-counts?${filterParamString}`)
      .then(r => r.ok ? r.json() : { states: [] })
      .then(d => { if (!cancel) setStateCounts(d.states || []) })
      .catch(() => { if (!cancel) setStateCounts([]) })
      .finally(() => {
        countCountsInflightRef.current = Math.max(0, countCountsInflightRef.current - 1)
        if (countCountsInflightRef.current === 0) setCountCountsLoading(false)
      })
    return () => { cancel = true }
  }, [filterParamString])

  // Filter-aware county-tier counts (scoped to selected state(s) when set).
  // Same clear-then-fetch / never-stale-on-error rule as the state-tier
  // effect above. Shares countCountsInflightRef with the state-tier fetch
  // above — they're siblings (both back pink circle-tier badges below
  // DURABLE_DOT_MIN_ZOOM) and this endpoint is the one the owner's 2026-08-04
  // report was actually about (4-county IL filter, z6-8, no loading feedback
  // while it ran).
  //
  // By view (lib/countyCountsView, server contract 12/16): every request
  // carries the current view's bounds (padded). What happens next follows
  // the ANSWER, decided in CountyCountsLoader (tested in node):
  //   no scope / no view_honoured (nationwide OFF): exactly today — one
  //   request per filter change, nothing on pan, no re-ask.
  //   view_honoured: a settled pan (500 ms debounce, older request aborted)
  //   asks again only when circles show and the view left the answered area.
  //   "states"/"partial": re-asked after retry_after_ms (else 3 s), up to 5
  //   times per view with back-off, "partial" then every 30 s; a failed
  //   request the same way; a pan/filter change/unmount cancels it; not while
  //   the tab is hidden or no circles show; never two requests in flight.
  // Answers MERGE into the circles on screen (a partial never lowers what
  // is shown); a filter change still clears first (never stale).
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    let disposed = false
    const loader = new CountyCountsLoader()
    const controllers = new Map<number, AbortController>()
    let debounce: ReturnType<typeof setTimeout> | null = null
    let reaskTimer: ReturnType<typeof setTimeout> | null = null
    setCountyCounts([])
    circleClickRef.current.cancel()
    setOpenedCounty(null)

    const viewNow = (): ViewBounds | null => {
      try {
        const b = map.getBounds()
        return { min_lat: b.getSouth(), max_lat: b.getNorth(), min_lng: b.getWest(), max_lng: b.getEast() }
      } catch { return null }
    }
    const circlesNow = () => circlesShown(map.getZoom(), hasActiveFiltersRef.current, TRACT_TIER_MIN)
    const clearReask = () => { if (reaskTimer) { clearTimeout(reaskTimer); reaskTimer = null } }
    const armReask = (ms: number | null) => {
      clearReask()
      if (ms == null || disposed) return
      reaskTimer = setTimeout(() => {
        reaskTimer = null
        // zooming back out, or coming back to the tab, arms it again (settled)
        if (document.hidden || !circlesNow()) return
        const req = loader.onReask(viewNow())
        if (req) send(req)
      }, ms)
    }

    const send = (req: CountyRequest) => {
      // one request in flight: any older one is aborted
      controllers.forEach((c) => c.abort())
      controllers.clear()
      const ac = new AbortController()
      controllers.set(req.id, ac)
      if (!req.quiet) {
        countCountsInflightRef.current += 1
        setCountCountsLoading(true)
      }
      fetchWithAuth(countyCountsUrl(API_URL, {
        stateFilter: appliedFilters.stateFilter, filterParamString, bounds: req.bounds,
      }), { signal: ac.signal })
        .then(r => r.ok ? r.json() : Promise.reject(Object.assign(new Error(`HTTP ${r.status}`), { status: r.status })))
        .then(d => {
          if (disposed || ac.signal.aborted) return
          const out = loader.onAnswer(req.id, d)
          if (!out.apply) return
          setCountyCounts(prev => mergeCountyCounts(prev, d?.counties, out.partial))
          armReask(out.reaskIn)
        })
        .catch((e) => { if (!disposed && !ac.signal.aborted) armReask(loader.onFailed(req.id, e?.status)) })
        .finally(() => {
          controllers.delete(req.id)
          if (req.quiet) return
          countCountsInflightRef.current = Math.max(0, countCountsInflightRef.current - 1)
          if (countCountsInflightRef.current === 0) setCountCountsLoading(false)
        })
    }

    send(loader.start(viewNow()))
    const onMoveEnd = () => {
      if (debounce) clearTimeout(debounce)
      debounce = setTimeout(() => {
        const out = loader.onPan(viewNow(), circlesNow())
        clearReask()
        if (out.request) send(out.request)
        else armReask(out.reaskIn)
      }, 500)
    }
    const onVisible = () => { if (!document.hidden) onMoveEnd() }
    map.on('moveend', onMoveEnd)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      disposed = true
      document.removeEventListener('visibilitychange', onVisible)
      controllers.forEach((c) => c.abort())
      if (debounce) clearTimeout(debounce)
      clearReask()
      map.off('moveend', onMoveEnd)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterParamString, appliedFilters.stateFilter, mapLoaded])

  // Admin parcel-overlay state. Lights up the map with every parcel
  // (boundary + owner + acres). Visible only to groundgoat_admin users.
  // The legacy pmtiles toggle is hard-disabled (the JSX gate is `false`),
  // superseded by the always-on Regrid layer.
  //
  // Architecture: pre-rendered vector tiles (.pmtiles) hosted on the
  // ground-goat-tiles Railway service, one archive per state. The
  // pmtiles JS library wraps the archive as a vector source for
  // MapLibre, which fetches only the tiles in view via HTTP range
  // requests. Same UX as Camo Ag: no loading spinner, no flash on
  // pan, no row caps. Replaces the old per-bbox GeoJSON fetch loop.
  const ADMIN_PARCEL_MIN_ZOOM = 13
  const TILES_BASE_URL =
    process.env.NEXT_PUBLIC_TILES_URL ||
    'https://ground-goat-tiles-production.up.railway.app'
  // States that have a pre-built _soils.pmtiles archive on the tile server.
  // Used for both the Soil Types (ssurgo) and NCCPI overlays.
  const SOIL_PMTILES_STATES = [
    'AL','AR','AZ','CA','CO','CT','DE','FL','GA','IA','ID','IL','IN','KS','KY',
    'LA','MA','MD','ME','MI','MN','MO','MS','MT','NC','ND','NE','NH','NJ','NM',
    'NV','NY','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VA','VT','WA',
    'WI','WV','WY',
  ]
  const FSA_PMTILES_STATES = [
    'AR','AZ','CA','CO','CT','DE','GA','HI','IA','ID','IL','IN','KS','KY',
    'LA','MA','MD','ME','MI','MN','MO','MS','MT','NC','ND','NE','NH','NJ',
    'NM','NV','NY','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VA',
    'VT','WA','WI','WV','WY',
  ]

  // Engine tillable-map overlay (owner 8/25): per-state PMTiles of the
  // classification engine's polygons (layer 'classes', cls property).
  // Add states here ONLY once their archive is on the tiles service
  // (built from the S3 engine export, never from postgis-soils).
  // 9/16: EMPTY on purpose — ks_state.pmtiles (6.97 GB) lived on the old
  // Railway tiles host and was not carried to AWS on 9/1, so every
  // Explore load was fetching a missing file (console 404 on every
  // visit; owner 9/16: no console errors). MapLibre fetches a pmtiles
  // header the moment a source is added, so an entry here must exist
  // on the server. The Layers-panel "Tillable Map" button hides itself
  // while this list is empty.
  const ENGINE_PMTILES_STATES: string[] = []
  const [isAdmin, setIsAdmin] = useState(false)
  // Layers panel and Places: every paying subscriber, Basic included (owner
  // 12/17, 12/28). One rule, canUseLayersAndPlaces (lib/accessGate).
  const [layersEnabled, setLayersEnabled] = useState(false)

  // ── Grain elevators (owner 11/9): a yellow grain-bin pin on every elevator;
  // a click opens ElevatorPanel (its bids + the 15 closest within 75 mi).
  // Everyone who can open the map (owner 11/12; was admins only during the
  // Barchart trial). Its own toggle in My Maps, default on.
  const [elevatorsOn, setElevatorsOn] = useState(initialMapSettings.showElevators)
  const toggleElevators = useCallback(() => {
    setElevatorsOn(v => {
      try { localStorage.setItem('gg_grain_elevators_layer', v ? 'off' : 'on') } catch { /* private mode */ }
      return !v
    })
  }, [])
  const [elevatorPins, setElevatorPinsState] = useState<ElevatorPin[] | null>(null)
  const [elevatorPinsError, setElevatorPinsError] = useState<string | null>(null)
  const [elevatorOpen, setElevatorOpen] = useState<{ id: number } | null>(null)
  useEffect(() => {
    if (!elevatorsOn || elevatorPins) return
    let stale = false
    getElevatorPins()
      .then(r => { if (!stale) { setElevatorPinsState(r.elevators); setElevatorPinsError(null) } })
      .catch((e: any) => { if (!stale) setElevatorPinsError(e?.message || 'Could not load elevators.') })
    return () => { stale = true }
  }, [elevatorsOn, elevatorPins])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded || !elevatorPins) return
    setElevatorPins(map, elevatorPins, elevatorsOn)
    // Owner 11/10: re-declutter the price tags for the new zoom once the map
    // settles, so two nearby elevators never draw overlapping tags.
    const onMoveEnd = () => { try { setElevatorPins(map, elevatorPins, elevatorsOn) } catch { /* torn down */ } }
    map.on('moveend', onMoveEnd)
    return () => { map.off('moveend', onMoveEnd) }
  }, [mapLoaded, elevatorPins, elevatorsOn])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const onClick = (e: maplibregl.MapLayerMouseEvent) => {
      if (mapInteractionSuspendedRef.current) return
      const id = Number(e.features?.[0]?.properties?.id)
      if (!isFinite(id)) return
      setLandDetail(null)
      setUtilitiesOpen(false)
      setSavedPanelOpen(false)
      setSavedTractOpen(null)
      setElevatorOpen({ id })
    }
    const onEnter = () => { if (!mapInteractionSuspendedRef.current) map.getCanvas().style.cursor = 'pointer' }
    const onLeave = () => { if (!mapInteractionSuspendedRef.current) map.getCanvas().style.cursor = '' }
    map.on('click', ELEVATOR_LAYER, onClick)
    map.on('mouseenter', ELEVATOR_LAYER, onEnter)
    map.on('mouseleave', ELEVATOR_LAYER, onLeave)
    return () => {
      try {
        map.off('click', ELEVATOR_LAYER, onClick)
        map.off('mouseenter', ELEVATOR_LAYER, onEnter)
        map.off('mouseleave', ELEVATOR_LAYER, onLeave)
      } catch { /* map torn down */ }
    }
  }, [mapLoaded])
  // Never stacked with the other right-hand panels, and closed by a click
  // anywhere outside it (a click on another elevator pin swaps it instead).
  useEffect(() => { if (landDetail || savedPanelOpen || utilitiesOpen || savedTractOpen) setElevatorOpen(null) },
    [landDetail, savedPanelOpen, utilitiesOpen, savedTractOpen])
  useEffect(() => { if (!elevatorsOn) setElevatorOpen(null) }, [elevatorsOn])
  useEffect(() => {
    if (!elevatorOpen) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null
      if (!t || t.closest('[data-gg-elevator-panel]')) return
      const map = mapRef.current
      if (t.closest('canvas.maplibregl-canvas') && map) {
        const rect = (map.getCanvas() as HTMLCanvasElement).getBoundingClientRect()
        if (clickClaimedByLayers(map, [e.clientX - rect.left, e.clientY - rect.top], [ELEVATOR_LAYER])) return
      }
      setElevatorOpen(null)
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [elevatorOpen])
  // Download/Email Parcel report-button entitlement (owner 2026-08-17:
  // "allow for premium_state and hide for basic_state" — see
  // main._require_report_access). NOT the same rule as layersEnabled
  // above (no firm-level 'firm' subscription bypass, no
  // groundgoat_sales_manager, no @groundgoat.com email bypass) — this is
  // deliberately narrower, so it gets its own state and its own
  // ALLOWED_ROLES-style fallback rather than reusing layersEnabled.
  //
  // Three-value default (null = "not yet resolved") so the buttons never
  // flash visible then disappear: LandDetailPanel only shows them once
  // this resolves to true, and starts hidden while null. Deploy-order
  // safety: REPORT_ALLOWED_ROLES is the same 4 account_types the backend
  // has ALWAYS permitted for reports (works even against the OLD backend,
  // before it starts sending can_use_reports), OR'd with the new
  // can_use_reports field once the backend sends it (covers
  // premium_state). A failed /api/auth/me call resolves to `true`
  // (fail open) rather than staying null forever — an entitled user must
  // never be permanently stranded behind a network hiccup.
  const REPORT_ALLOWED_ROLES = ['groundgoat_admin', 'groundgoat_sales', 'firm_admin', 'firm_user']
  const [canUseReports, setCanUseReports] = useState<boolean | null>(null)
  // Pilot-owner gate for the parcel-enrichment overlay (Hancock IL
  // tillable + PI). STAYS admin-only — this is R&D scratch (the Hancock
  // tillable pilot and the /api/tiles/parcels endpoint, which 404s for
  // non-admins), NOT part of the customer Layers panel. Do not fold it
  // into layersEnabled.
  const isEnrichmentPilot = isAdmin
  // Configurable Mapping entitlement — the ONE gate shared by the "Map
  // Project" tile, the "Map Portfolio" tile, AND the "Show My Project
  // Maps" toggle (owner ruling 9/9). Confirmed against the backend
  // (configurable_mapping.py, has_configurable_mapping, on `main`) rather
  // than guessed: fetchMappingAccess() -> GET /api/mapping/access ->
  // {enabled: has_configurable_mapping(user, db)}, which already returns:
  //   - true, unconditionally, for groundgoat_admin / groundgoat_sales /
  //     groundgoat_sales_manager — "as long as their account status is
  //     Active" is already guaranteed one layer up: get_current_user()
  //     403s an inactive account before this ever runs, so a deactivated
  //     GG account cannot reach ANY authenticated route, this one
  //     included.
  //   - true for every firm_admin / firm_user whose firm's subscription
  //     is active/trialing, and for Premium. Map It is part of the plan,
  //     never a separate charge (owner 12/16).
  //   - false for everyone else (Basic, no plan, expired).
  // That is exactly the owner's spec, so this is a single passthrough of
  // fetchMappingAccess() — no separate client-side account_type check,
  // which is what caused the last bug (a client-side firm_admin/
  // firm_user prefilter that hid the tiles from groundgoat_admin even
  // though the backend already said yes).
  // Owner ruling 9/9: when the gate flips false — entitlement lost mid
  // session, or this account never had it once /api/auth/me + the
  // fetchMappingAccess() check above resolve — force the toggle off.
  // The paint effect already drives layer visibility off myTractsOn, so
  // this alone takes "My Project Maps" off the map; without it, a
  // session where the toggle had been switched on could keep showing
  // the layer with no toggle left on screen to turn it off (the tiles
  // and the toggle row itself are also unmounted by the same
  // canUseProjectMaps check, above and below).
  // Owner 11/1: the layer is ON by default for anyone who can use it. The
  // access check resolves after mount, so the "off" branch below used to
  // win first and the toggle never came back on; now it comes on when
  // access resolves unless the user switched it off themselves (their
  // choice is remembered in localStorage).
  useEffect(() => {
    if (!canUseProjectMaps) { setMyTractsOnState(false); return }
    setMyTractsOnState(savedMapsPrefRef.current)
  }, [canUseProjectMaps])

  // ── Saved map switches (owner 12/24) ── what is on now, as saved.
  // "Show My Saved Maps" is the person's choice (savedMapsPrefRef), never
  // the forced-off state of an account that cannot use saved maps.
  const currentMapSettings = useMemo<ExploreMapSettings>(() => ({
    showParcels, showSales, places, showLabels: labelsOn,
    // myTractsOn is a dependency only to re-read the choice when it changes.
    showSavedMaps: savedMapsPrefRef.current,
    showMyPins: myPinsOn, showElevators: elevatorsOn,
    baseOverlay, overlays: { ...nationalOn },
  }), [showParcels, showSales, places, labelsOn, myTractsOn, myPinsOn, elevatorsOn, baseOverlay, nationalOn]) // eslint-disable-line react-hooks/exhaustive-deps
  // The settings the map was last opened / set with; a difference from it
  // is the person changing a switch (or an action of theirs that turns one
  // on, e.g. saving a map), and only that is saved.
  const knownMapSettingsRef = useRef<ExploreMapSettings>(initialMapSettings)
  const canUseProjectMapsRef = useRef(canUseProjectMaps); canUseProjectMapsRef.current = canUseProjectMaps
  const mapSettingsSyncRef = useRef<SettingsSync | null>(null)
  const applyMapSettings = useCallback((s: ExploreMapSettings) => {
    knownMapSettingsRef.current = s
    setShowParcels(s.showParcels)
    setShowSales(s.showSales)
    setPlaces(s.places)
    setLabelsOn(s.showLabels)
    savedMapsPrefRef.current = s.showSavedMaps
    setMyTractsOnState(canUseProjectMapsRef.current ? s.showSavedMaps : false)
    setMyPinsOn(s.showMyPins)
    if (!s.showMyPins) setPin(p => (p?.savedId ? null : p))
    setElevatorsOn(s.showElevators)
    setBaseOverlay(s.baseOverlay)
    setNationalOnState({ ...s.overlays })
  }, [])
  const mapSettingsFirstUserRef = useRef(mapSettingsUser)
  useEffect(() => {
    // Another person signed in (or out) without the map reloading: open
    // with THEIR copy in this browser (signed out: the page as before).
    if (mapSettingsFirstUserRef.current !== mapSettingsUser) {
      mapSettingsFirstUserRef.current = mapSettingsUser
      applyMapSettings(loadLocalSettings(mapSettingsUser, (k) => { try { return localStorage.getItem(k) } catch { return null } }))
    }
    // Signed out: the page works as it always has; nothing is asked or sent.
    if (!mapSettingsUser) return
    // Nothing is sent or kept once the token names someone else.
    const stillThem = () => readMapSettingsUser() === mapSettingsUser
    const sync = createSettingsSync({
      request: (path, init) => stillThem()
        ? fetchWithAuth(`${API_URL}${path}`, init as RequestInit)
        : Promise.resolve({ ok: false, json: async () => null }),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (t) => clearTimeout(t as ReturnType<typeof setTimeout>),
      storeLocal: (s) => { if (stillThem()) saveLocalSettings(mapSettingsUser, s, (k, v) => localStorage.setItem(k, v)) },
      apply: applyMapSettings,
    })
    mapSettingsSyncRef.current = sync
    void sync.load(knownMapSettingsRef.current)
    const onHide = () => { if (document.visibilityState === 'hidden') sync.flush() }
    const onPageHide = () => sync.flush()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onPageHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onPageHide)
      sync.stop()
      if (mapSettingsSyncRef.current === sync) mapSettingsSyncRef.current = null
    }
  }, [mapSettingsUser, applyMapSettings])
  useEffect(() => {
    if (sameSettings(currentMapSettings, knownMapSettingsRef.current)) return
    knownMapSettingsRef.current = currentMapSettings
    mapSettingsSyncRef.current?.changed(currentMapSettings)
  }, [currentMapSettings])
  // Force-OFF: the legacy state_parcels pmtiles overlay (with its own
  // hover popups) is superseded by the always-on Regrid layer. We keep
  // the code path around for emergency fallback, but hard-disable the
  // toggle so the noisy hover popups never show.
  const [adminParcelOverlay, setAdminParcelOverlay] = useState(false)
  // List of state codes that have a .pmtiles file on the tile server.
  // Populated from the tile server's listing endpoint; hydrated from
  // localStorage immediately for instant button render on subsequent
  // sessions.
  const [adminParcelStates, setAdminParcelStates] = useState<string[]>([])

  // One-time admin check + tile-coverage fetch.
  //
  // We hydrate adminParcelStates from localStorage immediately so the
  // "Show Parcels" button can appear without waiting for the network
  // round-trip. The tile server call refreshes the value in the
  // background — if a new state's tiles have shipped, the layer
  // automatically picks them up.
  useEffect(() => {
    let cancelled = false

    try {
      const cached = localStorage.getItem('gg_admin_parcel_states')
      if (cached) {
        const arr = JSON.parse(cached)
        if (Array.isArray(arr) && arr.every(s => typeof s === 'string')) {
          setAdminParcelStates(arr)
        }
      }
    } catch {/* ignore */}

    ;(async () => {
      try {
        const res = await fetchWithAuth(`${API_URL}/api/auth/me`)
        if (!res.ok) {
          // Don't strand an entitled user behind a transient /me failure —
          // fail open on the report-button gate specifically (isAdmin/
          // layersEnabled intentionally stay at their false defaults here;
          // canUseReports has the stricter "never hide permanently on a
          // failed lookup" requirement, see its declaration above).
          if (!cancelled) setCanUseReports(true)
          return
        }
        const me = await res.json()
        if (cancelled) return
        const admin = me?.account_type === 'groundgoat_admin'
        setIsAdmin(admin)
        setLayersEnabled(canUseLayersAndPlaces(me))
        setCanUseReports(
          REPORT_ALLOWED_ROLES.includes(me?.account_type) || Boolean(me?.can_use_reports)
        )
        // Configurable Mapping — same call /configure-map and
        // /map-portfolio make themselves, with no client-side
        // account_type prefilter; the backend decides who is entitled
        // (see canUseProjectMaps's declaration above for what it
        // actually returns per account class).
        fetchMappingAccess().then(ok => { if (!cancelled) setCanUseProjectMaps(ok) })
        // Products tile: firm admins and firm users (owner 11/15) and
        // Ground Goat admins (owner 11/16: their own shared staff list).
        const firm = me?.account_type === 'firm_admin' || me?.account_type === 'firm_user'
        setIsFirmAccount(firm)
        setCanUseProducts(firm || me?.account_type === 'groundgoat_admin')
        // The tile-server discovery fetch that used to live here has
        // been removed. It populated `adminParcelStates`, which fed
        // the "Show Parcels" admin toggle — but that toggle has been
        // force-OFF for months (JSX gate `false && isAdmin && ...` in
        // the render below, since the always-on Regrid layer
        // superseded the state_parcels pmtiles overlay). Calling
        // `fetch(${TILES_BASE_URL}/)` on every admin map load was
        // therefore dead work, and the tile server's index route
        // doesn't serve CORS headers — so the call produced a noisy
        // console error on every admin session for no functional
        // reason. If we ever re-enable the pmtiles overlay, restore
        // this block AND fix CORS on the tile server.
      } catch {
        /* not fatal */
        if (!cancelled) setCanUseReports(true) // fail open — see above
      }
    })()
    return () => { cancelled = true }
  }, [])

  // Sync external filter open state (portal mode)
  useEffect(() => {
    if (externalFilterOpen !== undefined) {
      setFilterOpenInternal(externalFilterOpen)
    }
  }, [externalFilterOpen])

  // Reset filters from parent (e.g. when launching Find Comparables)
  useEffect(() => {
    if (resetFiltersSignal && resetFiltersSignal > 0) {
      setFilters(modeInitialFilters)
      filtersRef.current = modeInitialFilters
      setAppliedFilters(modeInitialFilters)
      loadedCellsRef.current = new Set()
      tractMapRef.current = new Map()
      tractsGenRef.current++
      setTracts([])
      stateMarkersRef.current.forEach(m => m.remove())
      stateMarkersRef.current = []
      // Refetch tracts for current viewport
      const map = mapRef.current
      if (map) {
        setTimeout(() => {
          const bounds = map.getBounds()
          const south = bounds.getSouth()
          const north = bounds.getNorth()
          const west = bounds.getWest()
          const east = bounds.getEast()
          const cellSize = 0.5
          const startLat = Math.floor(south * 2) / 2
          const startLng = Math.floor(west * 2) / 2
          for (let lat = startLat; lat < north; lat += cellSize) {
            for (let lng = startLng; lng < east; lng += cellSize) {
              loadTractsForBounds({
                min_lat: Math.max(lat, south),
                max_lat: Math.min(lat + cellSize, north),
                min_lng: Math.max(lng, west),
                max_lng: Math.min(lng + cellSize, east),
              })
            }
          }
        }, 100)
      }
    }
  }, [resetFiltersSignal])

  // AI chat applied filters: ONE single wide query, no camera moves
  // up front, then snap-fit to whatever results actually came back.
  // Replaces the previous "zoom out → cell-load every 0.5° cell → fit"
  // dance, which fired hundreds of API calls and made the camera lurch
  // mid-search.
  useEffect(() => {
    // restoring = re-running a request whose download a newer search
    // stopped, because that newer search ended without replacing the map
    // (see chatSearchSettled). Same request, so the filters are already in
    // place; it only downloads again, quietly, with the camera left alone.
    const restoring = chatRestorePendingRef.current
    chatRestorePendingRef.current = null
    const request = restoring ?? applyExternalFilters
    if (!request) return
    // A new chat request (or a restore) owns the map now; nothing older is
    // left to bring back.
    chatInterruptRef.current = null
    lastChatApplyRef.current = request
    const { filters: incoming, clearUnspecified, preserveCamera } = request

    // A regular filter search superseded any owner-parcels dots from a
    // prior "show me X's parcels" query — clear them so stale purple dots
    // don't linger under an unrelated result set.
    if (!restoring) clearOwnerParcels()

    const base = clearUnspecified ? modeInitialFilters : filtersRef.current
    // If this chat filter set changes the state selection without itself
    // specifying the registry-gated fields (soil rating, % tillable, land
    // types), clear those out of `base` too — otherwise a value carried
    // over from the previous state's draft keeps force-hiding dots via
    // shouldHideParcelDotsForFilters even though its control no longer
    // shows for the new state. Mirrors the state-chip handler below.
    // Sits between base and incoming so any value the chat filters DO
    // provide always wins.
    const stateChanging = 'stateFilter' in incoming && incoming.stateFilter !== base.stateFilter
    const registryGatedReset = stateChanging ? {
      ...(incoming.soilRatingMin === undefined ? { soilRatingMin: '' } : {}),
      ...(incoming.soilRatingMax === undefined ? { soilRatingMax: '' } : {}),
      ...(incoming.pctTillableMin === undefined ? { pctTillableMin: '' } : {}),
      ...(incoming.pctTillableMax === undefined ? { pctTillableMax: '' } : {}),
      ...(incoming.tillableAcresMin === undefined ? { tillableAcresMin: '' } : {}),
      ...(incoming.tillableAcresMax === undefined ? { tillableAcresMax: '' } : {}),
      ...(incoming.landTypes === undefined ? { landTypes: [] } : {}),
    } : {}
    const nextFilters = restoring ? filtersRef.current : { ...base, ...registryGatedReset, ...incoming }
    // GAP FIX (2026-08-16, live-verified): on an ADDITIVE turn
    // (clearUnspecified=false), the backend's includeParcelDots reflects
    // ONLY this turn's own delta tool_args — /api/map/chat-filter is
    // deliberately stateless (current_filters is always sent as {} above,
    // "every new search is FRESH") — so it can't see a still-active
    // non-expressible filter (e.g. companyName) that an EARLIER turn set
    // and this turn doesn't repeat (the model legitimately omits fields
    // unchanged from the prior turn). Reproduced live: "land sold by
    // Sullivan Auctioneers" -> includeParcelDots=false, then "and also
    // over 100 acres" -> includeParcelDots=true (that turn's own tool_args
    // never mentioned company_name) flipped sold-parcel dots back ON even
    // though companyName="Sullivan Auctioneers" was still active in the
    // merged FilterState (confirmed: the /api/map/tracts request still
    // carried company_name=Sullivan+Auctioneers) — showing every sold
    // parcel nationwide as if it were part of "Sullivan's" results.
    // Backend "false" is always safe to trust outright (hiding is never
    // wrong); backend "true" gets double-checked here against the FULLY
    // MERGED state via the same local heuristic used as the cold-load
    // fallback below, so a still-active non-expressible field from an
    // earlier turn can still force dots hidden even though this turn's
    // own delta never mentioned it.
    if (!restoring && !clearUnspecified && nextFilters.includeParcelDots === true) {
      const stillUnrepresentable = shouldHideParcelDotsForFilters({
        ...nextFilters,
        parcelDataScope: resolveParcelDataScope(nextFilters.stateFilter, regridConfig?.parcel_data_states),
      })
      if (stillUnrepresentable) nextFilters.includeParcelDots = false
    }
    if (!restoring) {
      setFilters(nextFilters)
      filtersRef.current = nextFilters
      // Chat commits instantly (out of scope for Apply-atomic — see task
      // spec) — but indicators still key off appliedFilters, so commit it
      // here too or count bubbles/Filter-button dot would silently lag a
      // chat search until the next manual Apply.
      setAppliedFilters(nextFilters)
    }

    // Clear current tract markers / cache so the new results render fresh
    loadedCellsRef.current = new Set()
    tractMapRef.current = new Map()
    tractsGenRef.current++
    // Capture the generation THIS search owns. Any tract fetch that was
    // already in flight when the reset above ran (the mount-time initial
    // load, a moveend cell fetch queued right before the user hit Send,
    // or a manual filter-panel action) is now stale — it will see
    // tractsGenRef.current has moved on and will discard its response
    // instead of merging unfiltered rows back into the just-cleared set.
    const myGen = tractsGenRef.current
    setTracts([])

    const map = mapRef.current
    if (!map) return

    // The user already pressed Send → chatSearchStartSignal fired and
    // the animation is already up. Just make sure the start time is set
    // (in case applyExternalFilters fires without a preceding start
    // signal, e.g. the "Clear search" button).
    if (!chatSearching) {
      chatSearchStartedAtRef.current = Date.now()
      setChatSearching(true)
    }

    // Pick the query bbox without moving the camera. State filter →
    // that state's bounds; otherwise continental US (capture matches
    // anywhere). The user's current viewport is irrelevant — we want
    // EVERY match, then we'll fit-to-results.
    const stateFit = (incoming as any).stateFilter as string | undefined
    let qbbox: [[number, number], [number, number]]
    if (preserveCamera) {
      // Find Comps: the user is already on their subject tract. Query only
      // what's on screen (padded) instead of the whole country.
      const cb = map.getBounds()
      const padLat = (cb.getNorth() - cb.getSouth()) * 0.25 || 0.1
      const padLng = (cb.getEast() - cb.getWest()) * 0.25 || 0.1
      qbbox = [
        [cb.getWest() - padLng, cb.getSouth() - padLat],
        [cb.getEast() + padLng, cb.getNorth() + padLat],
      ]
    } else if (stateFit && STATE_BOUNDS[stateFit]) {
      qbbox = STATE_BOUNDS[stateFit]
    } else {
      qbbox = [[-125, 24], [-66, 50]]
    }
    const [[qWest, qSouth], [qEast, qNorth]] = qbbox

    // TIMING FIX (owner complaint 2026-07-09): parcel-sale dots used to
    // load ~10s after tracts because the dots fetch only ever fired off
    // the map's 'moveend' event, and chat search's fitBounds only fires
    // 'moveend' AFTER this tract fetch resolves + a 900ms camera
    // animation — dots were serialized behind tracts, not parallel with
    // them. Fire the SAME qbbox at fetchDurableDotsForBounds right here,
    // alongside the tract fetch kickoff below, so both requests start
    // together. bypassZoomGate: true because we already know the
    // search's target area regardless of the camera's CURRENT zoom (the
    // camera hasn't moved yet — fitBounds happens once tracts resolve).
    //
    // CODE AUDITOR FIX (gen race, 2026-07-09): this effect owns the dots
    // lifecycle for the whole duration of a chat search — clear the
    // accumulator HERE (so stale dots from the previous filter set don't
    // linger) before calling fetchDurableDotsForBounds, which captures
    // the gen this fetch's response will be checked against. The moveend
    // effect below (which also re-runs on this same setFilters-triggered
    // render, since its deps include filters.*) is guarded to skip BOTH
    // its own clear/gen-bump AND its fetch kickoff while chatSearching is
    // true — it used to only guard the kickoff, which still let it bump
    // durableDotsGenRef out from under this fetch's already-captured gen
    // a beat later (same commit, before either fetch resolves), silently
    // discarding this response as "stale" and falling back to the old
    // slow moveend-driven path. See that effect for the matching half of
    // this fix.
    //
    // REGRESSION FIX (owner 2026-07-09, "sold farmland in Hancock County
    // Illinois" hung the overlay 45s): a county-filtered search still
    // queried the FULL STATE bbox here (qbbox = STATE_BOUNDS, since bbox
    // picking predates county awareness) — for Hancock County, IL that's
    // ~198K parcel-sale dots. The overlay used to only wait on the tract
    // fetch (below); a later commit made it also await this dots fetch,
    // so the whole-state dots payload blocked the "no loading state over
    // 5s" rule. Two changes: (1) the overlay no longer waits on dots at
    // all, see the .finally() below — dots always stream in the
    // background, whatever bbox they're scoped to; (2) when the search
    // includes countyFilters, don't fire the upfront whole-state fetch
    // here — there's no county-boundary/bbox dataset client-side to
    // scope it tightly (countyCentroids, used for the camera pan above,
    // only has point centroids, not extents). Instead the county-scoped
    // fetch is fired from inside the tract-fetch .then() below, using the
    // ACCEPTED tracts' bbox padded ~20% — that's already computed there
    // for fitBounds, guaranteed small (just the results about to be on
    // screen), and needs no new lookup table. Non-county searches
    // (state-only / nationwide) keep the original upfront parallel fetch
    // since a state bbox (or smaller) was never the slow case.
    const hasCountyFilter = (nextFilters.countyFilters?.length ?? 0) > 0
    // Same signal drives the "large searches take longer" overlay copy —
    // county-scoped searches are small/fast and never show it.
    setChatSearchLargeArea(!hasCountyFilter)
    setOpenedCounty(null)
    durableDotsByIdRef.current.clear(); durableDotsPushedSizeRef.current = -1
    // CODE AUDITOR FIX (2026-07-09): clearing the JS accumulator above
    // isn't enough on its own — the rendered GeoJSONSource still holds
    // the PREVIOUS search's dots until something calls setData again.
    // For a county-filtered search that ends with zero accepted tracts,
    // neither dots-fetch path below ever fires (the upfront fetch is
    // skipped for county searches, and the accepted-bbox fetch only
    // fires inside the `accepted.length > 0` branch), so the old dots
    // stayed on screen next to a "No tracts matched" toast. Clear the
    // source atomically right alongside the accumulator so there's never
    // a stale-dots gap, regardless of which path (or neither) re-fills it.
    ;(map.getSource(DURABLE_DOT_SOURCE) as maplibregl.GeoJSONSource)?.setData(EMPTY_FC)
    // A stale search's coincident-deed fold must not linger into the new
    // result set (new tracts, new dots — the old suppression/panel data
    // no longer applies to either) — un-suppress everything, including
    // any Regrid labels already hidden, not just the local bookkeeping.
    // fetchDurableDotsForBounds below will re-derive both once the fresh
    // dots land.
    clearAllDeedSuppression()
    if (!hasCountyFilter) {
      // DOTS ARE VIEWPORT-SCOPED, ALWAYS (owner incident 2026-08-06:
      // "Loading Ground" stuck for 4+ minutes).
      //
      // This used to reuse qbbox, the TRACT query's bbox — which for a
      // "clear search" (the bubble's X, and Find Comps, which clears the
      // same way) is the whole continental US. Tracts are few, so a wide
      // tract query is cheap. Dots are not: parcel_sale_dots holds 2.46M
      // rows, and a 3x4-degree viewport alone measures 140,297 dots / 21MB
      // of JSON. A continental bbox is effectively the entire table —
      // hundreds of MB to transfer, parse, and turn into GeoJSON features
      // on the main thread. That is the stall, and no zoom gate caught it
      // because this call passes bypassZoomGate.
      //
      // The map can only ever DRAW the dots inside the viewport, so fetch
      // exactly that (padded, so a small pan doesn't refetch). Nothing is
      // capped or paginated — panning still loads every dot it reaches,
      // via the normal moveend fetch.
      const vb = map.getBounds()
      const padLat = (vb.getNorth() - vb.getSouth()) * 0.25 || 0.1
      const padLng = (vb.getEast() - vb.getWest()) * 0.25 || 0.1
      // The view clipped to the search area — or, when the map is still
      // somewhere else (owner 12/23: the map was on Story County, IA when
      // "hunting land sales in kentucky" ran, and the clip came out
      // inside-out: min_lat 41.71 > max_lat 39.15, 0 dots), the search area
      // itself. Never an inside-out box (lib/mapBox.ts).
      const firstBox = searchDotsBox(
        { south: vb.getSouth() - padLat, north: vb.getNorth() + padLat, west: vb.getWest() - padLng, east: vb.getEast() + padLng },
        { south: qSouth, north: qNorth, west: qWest, east: qEast },
      )
      if (firstBox) fetchDurableDotsForBounds(firstBox, { bypassZoomGate: true })
    }

    // Single wide-bbox query with the new filter set. The backend always
    // returns every matching tract in the bbox (no limit/cap applies).
    // include_polygons=true is required: isAcceptableMapTract rejects
    // any tract whose polygon_coordinates is null, and chat-search
    // pre-marks every cell in the queried bbox as "loaded" so the
    // cell-loader won't refetch. Without polygons here, every chat
    // result is silently dropped and the user sees zero pins — even
    // though the count badges (which come from a different endpoint)
    // claim matches exist.
    const filterParams = buildFilterParams(nextFilters, regridConfigRef.current?.parcel_data_states, allowedStates)
    const extra = Object.entries(filterParams)
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')
    const url = `${API_URL}/api/map/tracts?min_lat=${qSouth}&max_lat=${qNorth}&min_lng=${qWest}&max_lng=${qEast}&include_polygons=true${extra ? '&' + extra : ''}`

    // Held in chatTractsSlotRef so the next search can stop it the moment
    // it is sent (and next() stops any download still running from before).
    const ac = chatTractsSlotRef.current.next()
    fetchWithAuth(url, { signal: ac.signal })
      .then(r => r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))
      .then((data: MapTractsResponse) => {
        // Stopped (a newer search was sent, or a clear) — drop it.
        if (ac.signal.aborted) return
        // A newer reset (another chat search, a manual filter-panel
        // action, comp-mode toggle, etc.) superseded this fetch while it
        // was in flight — tractMapRef / loadedCellsRef now belong to that
        // newer generation. Discard silently instead of merging this
        // response's rows into it; the fresher generation's own fetch
        // owns the map now.
        if (myGen !== tractsGenRef.current) return

        const result = data.tracts || []
        // Apply the same accept-rules as the cell-loader so the chat path
        // doesn't accidentally render stale auctions, polygon-less tracts,
        // or anything else the cell-loader would have hidden. Without this
        // step, "Clear search" + a continental-US wide query renders
        // phantom dots from past auctions that vanish on refresh.
        const isUpcomingFilter = nextFilters.dateRange === 'upcoming'
        const now = new Date()
        const accepted: ApiMapTract[] = []
        for (const t of result) {
          if (t.id && isAcceptableMapTract(t, isUpcomingFilter, now)) {
            tractMapRef.current.set(t.id, t)
            accepted.push(t)
          }
        }
        setTracts(Array.from(tractMapRef.current.values()))

        // The fetch succeeded, so we have ALL matches in the queried bbox
        // (the backend never caps results) — pre-mark every 0.5° cell
        // inside the queried bbox as loaded so the post-fitBounds moveend
        // doesn't waste round-trips re-fetching ground we've already covered.
        const r = (v: number) => Math.round(v * 2) / 2
        const cellSize = 0.5
        const startLat = Math.floor(qSouth * 2) / 2
        const startLng = Math.floor(qWest * 2) / 2
        for (let lat = startLat; lat < qNorth; lat += cellSize) {
          for (let lng = startLng; lng < qEast; lng += cellSize) {
            const minLat = Math.max(lat, qSouth)
            const maxLat = Math.min(lat + cellSize, qNorth)
            const minLng = Math.max(lng, qWest)
            const maxLng = Math.min(lng + cellSize, qEast)
            const gridKey = `${r(minLat)},${r(minLng)},${r(maxLat)},${r(maxLng)}`
            loadedCellsRef.current.add(gridKey)
          }
        }

        // Snap-fit camera to the bounding box of actual ACCEPTED results
        // (not raw API rows — those can include polygon-less tracts whose
        // lat/lng would skew the bbox).
        if (accepted.length > 0) {
          const lats: number[] = []
          const lngs: number[] = []
          for (const t of accepted) {
            if (typeof t.latitude === 'number' && typeof t.longitude === 'number') {
              lats.push(t.latitude); lngs.push(t.longitude)
            }
          }
          if (lats.length > 0) {
            let minLat = Math.min(...lats), maxLat = Math.max(...lats)
            let minLng = Math.min(...lngs), maxLng = Math.max(...lngs)
            if (minLat === maxLat) { minLat -= 0.05; maxLat += 0.05 }
            if (minLng === maxLng) { minLng -= 0.05; maxLng += 0.05 }
            // preserveCamera (Find Comps): never move the camera — the
            // caller is about to zoom to the subject tract itself. A
            // restore never moves it either: the user has been looking at
            // this map since.
            if (!hasCountyFilter) {
              if (!preserveCamera && !restoring) {
                map.fitBounds([[minLng, minLat], [maxLng, maxLat]], {
                  padding: 100, duration: 900, maxZoom: 12,
                })
              }
            } else {
              // A county search frames the WHOLE county (owner 12/22: "Blue
              // Earth MN" zoomed tight on its 3 tracts and none of the
              // county's sales were on screen until zooming out) — the box is
              // the county outline plus the tracts, and the county's sales
              // are loaded for that same box. Background work — NOT awaited,
              // doesn't block or extend the chatSearching overlay. If the
              // outline can't be found the tracts' box (padded 20% per side)
              // is used, as before.
              const t0 = { south: minLat, north: maxLat, west: minLng, east: maxLng }
              void (async () => {
                const outlines = await loadCountyOutlines()
                if (ac.signal.aborted || myGen !== tractsGenRef.current) return
                const county = countySearchBounds(nextFilters.countyFilters || [], nextFilters.stateFilter || '', outlines, STATE_FIPS_TO_ABBR)
                const latPad = (maxLat - minLat) * 0.2 || 0.05
                const lngPad = (maxLng - minLng) * 0.2 || 0.05
                const box = county
                  ? unionArea(padArea(county), t0)
                  : { south: minLat - latPad, north: maxLat + latPad, west: minLng - lngPad, east: maxLng + lngPad }
                if (!preserveCamera && !restoring) {
                  map.fitBounds(county ? [[box.west, box.south], [box.east, box.north]] : [[minLng, minLat], [maxLng, maxLat]], {
                    padding: county ? 60 : 100, duration: 900, maxZoom: 12,
                  })
                }
                fetchDurableDotsForBounds(box, { bypassZoomGate: true })
              })()
            }
          }
        } else {
          // Zero-result honesty (owner rule: wrong/misleading data is
          // never acceptable — a silently empty map after a search reads
          // as "still loading" or "broken", not "no matches"). Surface
          // an honest toast. Seller/buyer are called out specifically
          // because coverage is partial today, not because the search
          // itself did anything wrong.
          const askedSellerOrBuyer = !!(nextFilters.seller || nextFilters.buyer)
          // A restore stays quiet: the toast on screen is about the newer
          // search the user just ran.
          const sayNoMatch = (salesShown: boolean) => {
            if (restoring || Object.keys(incoming || {}).length === 0) return
            // The county's parcel sales on the map are a complete answer:
            // no message (owner 12/23), never "no auction tracts matched".
            const msg = noMatchMessage(askedSellerOrBuyer, salesShown)
            if (msg) onChatSearchError?.(msg, 'info')
          }
          // A county or state with no auction tracts still has its parcel
          // sales (owner 12/22: "Contra Costa County, CA" left the camera on
          // the whole country and never asked for its sales; owner 12/23:
          // "hunting land sales in Kentucky" said "Nothing matched" while
          // Kentucky has 1,234 sales). Find the county's outline anywhere in
          // the country, else the state's box, go there, and load its sales.
          // Nothing is said until the sales have answered.
          void (async () => {
            const countyArea = hasCountyFilter
              ? countySearchBounds(nextFilters.countyFilters || [], nextFilters.stateFilter || '', await loadCountyOutlines(), STATE_FIPS_TO_ABBR)
              : null
            if (ac.signal.aborted || myGen !== tractsGenRef.current) return
            const area = searchAreaBounds(countyArea, nextFilters.stateFilter || '', STATE_SEARCH_BOUNDS)
            if (area) {
              const box = padArea(area)
              if (!preserveCamera && !restoring) {
                map.fitBounds([[box.west, box.south], [box.east, box.north]], { padding: 60, duration: 900, maxZoom: 12 })
              }
              await fetchDurableDotsForBounds(box, { bypassZoomGate: true })
            }
            // The camera's own move asks for the same place's dots again;
            // wait until every dots request has answered before saying
            // what is on the map (at most 20 s, the dots request's limit).
            for (let waited = 0; durableDotsInflightRef.current > 0 && waited < 20_000; waited += 250) {
              await new Promise(r => setTimeout(r, 250))
              if (ac.signal.aborted || myGen !== tractsGenRef.current) return
            }
            if (ac.signal.aborted || myGen !== tractsGenRef.current) return
            let dotsVisible = false
            try { dotsVisible = map.getLayoutProperty(DURABLE_DOT_LAYER, 'visibility') !== 'none' } catch {/* torn down */}
            const resultsShown = dotsVisible && durableDotsByIdRef.current.size > 0
            if (!mayShowNoMatch({ stillLoading: durableDotsInflightRef.current > 0, resultsShown })) return
            sayNoMatch(false)
          })()
        }
      })
      .catch(e => {
        // Same staleness guard as the success path — a newer reset already
        // owns the map, so a failure here belongs to a superseded search
        // and shouldn't surface an error toast for what the user isn't
        // even looking at anymore.
        // Owner 11/3: this same path also runs for a plain CLEAR (closing a
        // comp report, leaving comp mode: clearActiveSearch → {} filters).
        // No search ran then, so a transient load failure must never say
        // "Search worked…" — the viewport cell-loader refills on its own.
        const wasASearch = Object.keys(incoming || {}).length > 0 && !restoring
        if (e.name !== 'AbortError' && !ac.signal.aborted && myGen === tractsGenRef.current) {
          console.error('chat search load:', e)
          if (wasASearch) onChatSearchError?.(GOAT_SEARCH_MAP_LOAD_TEXT, 'err')
        }
      })
      .finally(() => {
        // Same staleness guard again: search A's fetch settling (success,
        // failure, or abort) must not stop the searching-overlay for a
        // newer search B that's still in flight — that would re-arm the
        // moveend cell-loader mid-search-B, before B's own camera-fit has
        // happened. Only the generation that currently owns the map is
        // allowed to turn the overlay off.
        //
        // REGRESSION FIX (owner 2026-07-09, HARD RULE: no user-facing
        // loading state may ever exceed 5s): a prior commit made this
        // ALSO wait on the dots fetch ("tracts and parcel-sale dots must
        // appear together") so the overlay wouldn't drop before both
        // landed. For a state-wide dots query (~198K rows, county-filter
        // case above didn't exist yet) that fetch alone took ~45s,
        // hanging the overlay for that whole time. Dots are visually
        // secondary (small background points vs. the tract polygons/list
        // the user is waiting on) and fetchDurableDotsForBounds already
        // streams them in and paints the source directly — nothing here
        // needs to await it. Overlay now stops purely on the tract
        // fetch's own settle, same as before that commit; dots still
        // fetch in parallel/background (see above) and simply appear
        // whenever they land.
        // Stopped because a NEWER search was sent: that search owns the
        // overlay now, so this one must not turn it off.
        chatTractsSlotRef.current.done(ac)
        if (myGen === tractsGenRef.current && !ac.signal.aborted) stopChatSearchingSoon()
      })

    return () => ac.abort()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applyExternalFilters?.nonce, chatRestoreNonce])

  // Zoom to location from parent (portal mode).
  // Depends on mapLoaded because mapRef.current is only assigned inside the
  // map 'load' handler — a deep-link (e.g. the staging "View on Map" button)
  // sets zoomToLocation before the map finishes loading, so without the
  // mapLoaded dependency the flyTo would be skipped and never retried. When
  // the map finishes loading this effect re-runs with the still-set target.
  const lastFlownRef = useRef<{ lat: number; lng: number; zoom: number } | null>(null)
  useEffect(() => {
    if (!shouldFly(zoomToLocation, !!mapRef.current && mapLoaded, lastFlownRef.current)) return
    const target = zoomToLocation!
    lastFlownRef.current = target
    mapRef.current!.flyTo({
      center: [target.lng, target.lat],
      zoom: target.zoom,
      duration: 1500,
    })
    onZoomToLocationDone?.()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoomToLocation, mapLoaded])

  // Fit map to polygon bounds (e.g. when the user picks a listing or
  // tract from a slide-out pane). Computes the bbox client-side so we
  // never zoom past the polygon. `nonce` lets the same coords retrigger.
  useEffect(() => {
    if (!zoomToBoundsSignal?.coords?.length) return
    const map = mapRef.current
    if (!map) return
    let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity
    // Ring-aware: coords may be a single flat ring or a multi-piece list of
    // rings. toTractRings normalizes either shape to a list of rings so the
    // bbox spans ALL pieces of a multi-ring tract (previously this
    // destructured each top-level element as [lng, lat] directly, so for a
    // multi-ring tract every "point" was actually a whole ring/array, the
    // typeof guard skipped all of them, and fitBounds silently never fired).
    for (const ring of toTractRings(zoomToBoundsSignal.coords)) {
      for (const [lng, lat] of ring) {
        if (typeof lng !== 'number' || typeof lat !== 'number') continue
        if (lng < minLng) minLng = lng
        if (lng > maxLng) maxLng = lng
        if (lat < minLat) minLat = lat
        if (lat > maxLat) maxLat = lat
      }
    }
    if (!Number.isFinite(minLng)) return
    map.fitBounds(
      [[minLng, minLat], [maxLng, maxLat]],
      { padding: 80, duration: 1200, maxZoom: 16 },
    )
  }, [zoomToBoundsSignal?.nonce])

  // Shared-pin marker (/go Set-Pin share, sharedPin prop) — a DOM Marker,
  // the same pink goat pin as Set Pin and the mobile app's dropped pin
  // (owner 12/15), tip on the point, so a shared pin reads the
  // same on both surfaces. No interaction beyond showing where the sender
  // meant — this isn't the tract-pin click system, just a marker.
  const sharedPinMarkerRef = useRef<maplibregl.Marker | null>(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return

    sharedPinMarkerRef.current?.remove()
    sharedPinMarkerRef.current = null
    if (!sharedPin) return

    const opts = goatSetPinMarkerOptions()
    opts.element.classList.add('gg-shared-pin')
    const marker = new maplibregl.Marker(opts)
      .setLngLat([sharedPin.lng, sharedPin.lat])
      .addTo(map)
    sharedPinMarkerRef.current = marker

    return () => {
      marker.remove()
      if (sharedPinMarkerRef.current === marker) sharedPinMarkerRef.current = null
    }
  }, [mapLoaded, sharedPin])

  // Shared-area outline (/go Quick-Draw share, sharedArea prop). Lazily
  // creates the source/layers on first use (mirrors the tract-polygons
  // effect above) rather than adding them in the mount-time 'load' handler
  // — keeps this feature fully self-contained. Same #F58CDE fill/line the
  // mobile app's own Draw Area layer uses (ExploreMapView.js), so a shared
  // area reads the same on both surfaces.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return

    const geometry = sharedArea && sharedArea.length >= 3 ? ringsToGeometry(sharedArea) : null
    const data: GeoJSON.FeatureCollection = geometry
      ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: geometry as GeoJSON.Geometry }] }
      : EMPTY_FC

    const src = map.getSource('shared-area') as maplibregl.GeoJSONSource
    if (src) {
      src.setData(data)
    } else {
      map.addSource('shared-area', { type: 'geojson', data })
      map.addLayer({
        id: 'shared-area-fill',
        type: 'fill',
        source: 'shared-area',
        paint: { 'fill-color': '#F58CDE', 'fill-opacity': 0.18 },
      })
      map.addLayer({
        id: 'shared-area-line',
        type: 'line',
        source: 'shared-area',
        paint: { 'line-color': '#F58CDE', 'line-width': 3 },
      })
    }

    if (sharedArea && sharedArea.length >= 3) {
      let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity
      for (const [lng, lat] of sharedArea) {
        if (lng < minLng) minLng = lng
        if (lng > maxLng) maxLng = lng
        if (lat < minLat) minLat = lat
        if (lat > maxLat) maxLat = lat
      }
      if (Number.isFinite(minLng)) {
        map.fitBounds([[minLng, minLat], [maxLng, maxLat]], { padding: 80, duration: 1200, maxZoom: 17 })
      }
    }
  }, [mapLoaded, sharedArea])

  const setFilterOpen = (open: boolean) => {
    setFilterOpenInternal(open)
    onFilterOpenChange?.(open)
  }

  // Apply-atomic model (owner spec, 2026-07-25): when the panel OPENS,
  // re-seed the draft `filters` from the committed `appliedFilters` so the
  // panel always reflects what's actually live on the map. Without this,
  // draft edits abandoned via the X (closed without Apply) would linger and
  // silently get committed on a later Apply — there'd be no way to tell a
  // stale unapplied edit from the live filter. Mirrors the mobile panels'
  // re-seed keyed on `visible` (ExploreFilterPanel.js, ResultsScreen.js).
  // Keyed on filterOpen ONLY — it must NOT re-run while the panel is open
  // (that would wipe the user's in-progress edits mid-session).
  //
  // OWNER BUG (2026-07-31): a state badge's "Filter" link sets the draft
  // state and THEN opens the panel — and this effect, running on the
  // open, overwrote that draft with appliedFilters, so the panel slid out
  // with no state selected. The re-seed itself is correct and stays; the
  // badge click now leaves its selection in pendingFilterSeedRef and the
  // re-seed layers it ON TOP of appliedFilters. The ref is cleared on
  // every open AND close, so a seed can never leak into a later opening.
  useEffect(() => {
    if (filterOpen) {
      const seed = pendingFilterSeedRef.current
      setFilters(seed ? { ...appliedFilters, ...seed } : appliedFilters)
    }
    pendingFilterSeedRef.current = null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterOpen])

  // Selection / report state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [selectedTracts, setSelectedTracts] = useState<SaleDetail[]>([])
  const [sendingEmail, setSendingEmail] = useState(false)
  const [emailSent, setEmailSent] = useState(false)

  // Fetch soil & elevation data when a tract is selected
  useEffect(() => {
    if (!selectedSale?.tractId) return
    setSoilData(null)
    setElevationData(null)
    setSoilLoading(true)

    Promise.all([
      fetchWithAuth(`${API_URL}/api/tracts/${selectedSale.tractId}/soil-data`).then(r => r.ok ? r.json() : null).catch(() => null),
      fetchWithAuth(`${API_URL}/api/tracts/${selectedSale.tractId}/elevation`).then(r => r.ok ? r.json() : null).catch(() => null),
    ]).then(([soil, elevation]) => {
      if (soil) {
        setSoilData({
          map_units: soil.soil_map_units || [],
          avg_slope: soil.elevation_stats?.avg_slope_pct,
          rating_label: soil.rating_label ?? null,
        })
      }
      if (elevation?.elevation_stats) {
        setElevationData({
          min_ft: elevation.elevation_stats.min_ft,
          max_ft: elevation.elevation_stats.max_ft,
          relief_ft: elevation.elevation_stats.relief_ft,
          avg_slope_pct: elevation.elevation_stats.avg_slope_pct,
        })
      }
      setSoilLoading(false)
    })
  }, [selectedSale?.tractId])

  const toggleSelection = (tract: SaleDetail) => {
    // Basic: "+ Add to Report" opens the upgrade screen (owner 11/30).
    // Per state too (mixed plans, 11/30): a Basic-state sale opens the upgrade.
    if (!selectedIds.has(tract.id) && !guardReport(undefined, tract.state)) return
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(tract.id)) {
        next.delete(tract.id)
        setSelectedTracts(prev => prev.filter(t => t.id !== tract.id))
      } else {
        next.add(tract.id)
        setSelectedTracts(prev => [...prev, tract])
      }
      return next
    })
  }

  const handleEmailReport = async () => {
    setSendingEmail(true)
    try {
      const comparables = selectedTracts.map(t => ({
        county: t.county,
        state: t.state,
        tract_number: '—',
        total_acres: t.totalAcres?.toString() || '—',
        tillable_acres: t.tillableAcres?.toString() || null,
        pct_tillable: t.pctTillable?.toString() || null,
        soil_rating: t.soilRating?.toString() || null,
        price_per_acre: t.pricePerAcre?.toString() || null,
        price_per_tillable_acre: t.pricePerTillableAcre?.toString() || null,
        price_per_soil_rating: t.pricePerSoilRating?.toString() || null,
        sale_price: t.salePrice?.toString() || null,
        auction_datetime: t.auctionDate || null,
        company_name: t.companyName || null,
      }))
      const resp = await reportJobFetch('comparables', 'email', { comparables })
      if (resp.ok) {
        setEmailSent(true)
        setTimeout(() => setEmailSent(false), 3000)
      }
    } catch (err) {
      console.error('Failed to email report:', err)
    } finally {
      setSendingEmail(false)
    }
  }

  // Apply-atomic model (owner spec, 2026-07-25): the ONE place a draft
  // filter edit is allowed to touch the map. Everything the panel changed
  // while open (state/county/township chips, range fields, etc. — all
  // draft-only now, see the chip onClicks below) takes effect here, all
  // at once: commit draft→applied, wipe every layer, fly to the target
  // location, refetch. Nothing about this list is optional — a partial
  // clear would leave stale dots/tracts from the PRE-apply filter mixed
  // with the new set.
  const applyFilters = () => {
    clearOwnerParcels()

    // GAP FIX (2026-08-16): a manual Filter Panel Apply must always
    // supersede any backend-authoritative includeParcelDots ruling left
    // over from an earlier Goat Search chat turn — the panel has no
    // control for this flag, so without this a stale true/false from a
    // prior chat search (e.g. "land sold by Sullivan" -> false) would
    // keep dots hidden/shown forever even after the user removes that
    // filter through the panel. null falls back to the local heuristic
    // (shouldHideParcelDotsForFilters), exactly like a cold load or a
    // filter state that never went through chat. Applied to the draft
    // AND filtersRef so the effect-based gate and the pan-path gate
    // (which read appliedFilters/filtersRef respectively) can never
    // disagree right after a manual Apply.
    const committed = { ...filters, includeParcelDots: null }

    // a. Commit: draft becomes the applied snapshot every indicator reads.
    filtersRef.current = committed
    setFilters(committed)
    setAppliedFilters(committed)

    // b. CLEAR everything off the map — tract layer, durable parcel-sale
    // dots, and today's green dots — before firing any refetch, so there
    // is never a frame where old-filter dots sit next to new-filter tracts.
    // Applied again with nothing changed: what is drawn is already right, and
    // no filter change follows to load the dots again (12/28).
    if (JSON.stringify(committed) !== JSON.stringify(appliedFilters)) {
      loadedCellsRef.current = new Set()
      tractMapRef.current = new Map()
      tractsGenRef.current++
      setTracts([])
      durableDotsByIdRef.current.clear(); durableDotsPushedSizeRef.current = -1
      const durableSrc = mapRef.current?.getSource(DURABLE_DOT_SOURCE)
      if (durableSrc && 'setData' in durableSrc) {
        (durableSrc as maplibregl.GeoJSONSource).setData(EMPTY_FC)
      }
    }
    // Today's green dots are always-on (unfiltered) for now — do NOT clear
    // them on Apply (would blank then repopulate = flicker). They become
    // filter-aware only once the backend today endpoint accepts params.

    const map = mapRef.current
    const inCompMode = !!subjectTractIdRef.current

    // c. FLY-TO. Comp mode keeps the camera on the subject tract — never
    // yank it to a state/county filter (owner guardrail). Explore mode:
    // county filter wins (existing centroid-based fly, unchanged); else
    // a state-only filter fits across the selected states' STATE_BOUNDS
    // (this branch used to live in the state chip's onClick — it now
    // only fires here, on Apply, per the atomic model).
    let targetBounds: { min_lat: number; max_lat: number; min_lng: number; max_lng: number } | null = null
    if (!inCompMode && map && filters.countyFilters.length > 0 && filters.stateFilter) {
      // Picked counties may belong to different states (rare but
      // possible via Goat Search). Build "County, ST" keys per the
      // countyCentroids file format.
      const states = filters.stateFilter.split(',').filter(Boolean)
      const lookups: [number, number][] = []
      for (const county of filters.countyFilters) {
        for (const st of states) {
          const key = `${county}, ${st}`
          const c = countyCentroids[key]
          if (c) { lookups.push(c); break }  // [lat, lng]
        }
      }
      if (lookups.length === 1) {
        // Single county. Build an explicit county-sized bbox around the
        // centroid and fitBounds to it (like the multi-county/state-only
        // branches below) instead of a bare easeTo + relying on its
        // moveend to trigger the refetch at the end of this function.
        // LIVE BUG (2026-07-25): the old easeTo-only approach sometimes
        // never moved the camera at all — its moveend either didn't fire
        // in time or was superseded by something else — so the
        // `!targetBounds` fetch below ran at the STALE pre-apply
        // viewport (e.g. IA+Adams County apply kept fetching central
        // Illinois). fitBounds + an explicit targetBounds makes both the
        // camera move and the refetch deterministic and independent of
        // moveend timing, and guarantees a real fly-to even when the
        // county has zero results (no empty-result fitBounds elsewhere
        // can "win" a race against a fetch that was never queued here).
        const [lat, lng] = lookups[0]
        const pad = 0.35
        const bounds: [[number, number], [number, number]] = [
          [lng - pad, lat - pad],
          [lng + pad, lat + pad],
        ]
        map.fitBounds(bounds, { padding: 60, duration: 1000, maxZoom: 11 })
        targetBounds = { min_lat: lat - pad, max_lat: lat + pad, min_lng: lng - pad, max_lng: lng + pad }
      } else if (lookups.length > 1) {
        // Multiple counties — fit across each county's FOOTPRINT, not
        // its centroid.
        //
        // OWNER BUG (2026-07-31): filtering IL + Knox & Warren zoomed in
        // far past both counties. The old code fitted the box spanning
        // the two CENTROIDS — for Knox [40.9322, -90.2128] and Warren
        // [40.8478, -90.6117] that's 0.40° x 0.08°, a sliver thinner
        // than one county — and 80px of padding can't recover the ~0.2°
        // of county still hanging off each edge. The old comment claimed
        // "centroids are interior points so padding keeps each county's
        // edges on screen"; that was simply wrong.
        //
        // We have no per-county bbox data (countyCentroids is centroids
        // only), so expand each centroid by the SAME ±0.35° half-county
        // pad the single-county branch above already uses, then fit the
        // union. Two adjacent IL counties now frame with margin instead
        // of overshooting. maxZoom mirrors the single-county branch so a
        // duplicate/degenerate selection can't punch through it either.
        const pad = 0.35
        let minLng = 180, minLat = 90, maxLng = -180, maxLat = -90
        for (const [lat, lng] of lookups) {
          if (lng - pad < minLng) minLng = lng - pad
          if (lat - pad < minLat) minLat = lat - pad
          if (lng + pad > maxLng) maxLng = lng + pad
          if (lat + pad > maxLat) maxLat = lat + pad
        }
        map.fitBounds([[minLng, minLat], [maxLng, maxLat]], { padding: 80, duration: 1000, maxZoom: 11 })
        targetBounds = { min_lat: minLat, max_lat: maxLat, min_lng: minLng, max_lng: maxLng }
      } else {
        // Not in the Midwest list (owner 12/22: a California county never
        // moved the map): find its outline anywhere in the country.
        const wantCounties = filters.countyFilters
        const wantStates = filters.stateFilter
        void loadCountyOutlines().then(outlines => {
          if (filtersRef.current.countyFilters !== wantCounties) return   // a newer Apply
          const area = countySearchBounds(wantCounties, wantStates, outlines, STATE_FIPS_TO_ABBR)
          const m = mapRef.current
          if (!area || !m) return
          const box = padArea(area)
          m.fitBounds([[box.west, box.south], [box.east, box.north]], { padding: 60, duration: 1000, maxZoom: 11 })
          loadTractsForBounds({ min_lat: box.south, max_lat: box.north, min_lng: box.west, max_lng: box.east })
          void fetchDurableDotsForBounds(box, { bypassZoomGate: true })
        })
        targetBounds = null
      }
    } else if (!inCompMode && map && filters.stateFilter) {
      // State-only filter (no county narrowing) — fit across every
      // selected state's bounds. Moved from the state chip's onClick
      // (was: instant-apply on chip click); same STATE_BOUNDS math.
      const states = filters.stateFilter.split(',').filter(Boolean)
      let minLng = 180, minLat = 90, maxLng = -180, maxLat = -90
      for (const s of states) {
        const b = STATE_BOUNDS[s]
        if (b) {
          if (b[0][0] < minLng) minLng = b[0][0]
          if (b[0][1] < minLat) minLat = b[0][1]
          if (b[1][0] > maxLng) maxLng = b[1][0]
          if (b[1][1] > maxLat) maxLat = b[1][1]
        }
      }
      if (minLng < 180) {
        map.fitBounds([[minLng, minLat], [maxLng, maxLat]], { padding: 40, duration: 1000 })
        targetBounds = { min_lat: minLat, max_lat: maxLat, min_lng: minLng, max_lng: maxLng }
      }
    }

    // Refetch tracts for whichever viewport the user is about to see.
    // Single-county/multi-county/state-only all set targetBounds above,
    // so this always fires a manual load at the destination the camera
    // is flying to — never dependent on moveend timing. Only comp-mode/
    // no-location-filter cases fall through to the current viewport.
    if (!targetBounds && map) {
      const bounds = map.getBounds()
      targetBounds = {
        min_lat: bounds.getSouth(),
        max_lat: bounds.getNorth(),
        min_lng: bounds.getWest(),
        max_lng: bounds.getEast(),
      }
    }
    if (targetBounds) loadTractsForBounds(targetBounds)

    setFilterOpen(false)
    onFiltersApplied?.({ stateFilter: filters.stateFilter, countyFilters: filters.countyFilters })
  }

  const resetFilters = () => {
    clearOwnerParcels()
    setFilters(modeInitialFilters)
    filtersRef.current = modeInitialFilters
    setAppliedFilters(modeInitialFilters)
    // Clear cached data so it refetches without filters
    loadedCellsRef.current = new Set()
    tractMapRef.current = new Map()
    tractsGenRef.current++
    setTracts([])
    // Atomic reset (owner spec): clear durable dots the same way Apply
    // does, so nothing from the old filter lingers. Today's green dots are
    // always-on (unfiltered) — leave them in place (clearing would flicker).
    durableDotsByIdRef.current.clear(); durableDotsPushedSizeRef.current = -1
    const durableSrc = mapRef.current?.getSource(DURABLE_DOT_SOURCE)
    if (durableSrc && 'setData' in durableSrc) {
      (durableSrc as maplibregl.GeoJSONSource).setData(EMPTY_FC)
    }
    const map = mapRef.current
    if (map) {
      const bounds = map.getBounds()
      loadTractsForBounds({
        min_lat: bounds.getSouth(),
        max_lat: bounds.getNorth(),
        min_lng: bounds.getWest(),
        max_lng: bounds.getEast(),
      })
    }
    setFilterOpen(false)
    onFiltersApplied?.({ stateFilter: '', countyFilters: [] })
  }

  const currentTier = currentZoomTier(currentZoom)

  // Drives both the "Clear search" affordance and the county-tier
  // pink-count-bubble/plain-name-label swap below — a filter this list
  // misses means the bubble layer silently stays on plain county names
  // (or "Clear search" stays hidden) even though a search narrowed the
  // results. Must cover every field buildFilterParams sends, chat-only
  // fields included (2026-07-09 audit: countyFilters, near*/radiusMiles,
  // corners*, and pricePerSoilRating* were missing).
  // Apply-atomic model (owner spec, 2026-07-25): reads appliedFilters,
  // NOT the draft `filters` — this indicator must not move while the
  // panel is being edited, only on Apply/Reset/chat-search commit.
  // Compared against the DEFAULT sentinel, not 'all' — otherwise the map
  // reports active filters on a cold load, before the user has touched
  // anything. Explicitly choosing All time IS an active filter.
  const hasActiveFilters = appliedFilters.dateRange !== modeDefaultDateRange || appliedFilters.stateFilter !== '' ||
    appliedFilters.countyFilters.length > 0 ||
    appliedFilters.townshipFilters.length > 0 ||
    // Always sent when set (mapFilterParams.ts), so always an active filter.
    anyParcelDataFilterSet(appliedFilters) ||
    appliedFilters.acreageMin !== '' || appliedFilters.acreageMax !== '' ||
    appliedFilters.statuses.length > 0 ||
    appliedFilters.landTypes.length > 0 ||
    appliedFilters.listingType !== '' ||
    appliedFilters.pricePerAcreMin !== '' || appliedFilters.pricePerAcreMax !== '' ||
    appliedFilters.salePriceMin !== '' || appliedFilters.salePriceMax !== '' ||
    appliedFilters.askingPriceMin !== '' || appliedFilters.askingPriceMax !== '' ||
    (appliedFilters.nearLat !== '' && appliedFilters.nearLng !== '' && appliedFilters.radiusMiles !== '') ||
    appliedFilters.cornersMin !== '' || appliedFilters.cornersMax !== '' ||
    appliedFilters.companyName !== '' || appliedFilters.buyer !== '' || appliedFilters.seller !== '' ||
    appliedFilters.hasHouse !== null || appliedFilters.hasBuildings !== null ||
    appliedFilters.hasPolygon !== null || appliedFilters.keyword !== ''
  hasActiveFiltersRef.current = hasActiveFilters

  const activeFilterCount = useMemo(
    () => countActiveFilters(appliedFilters, DEFAULT_DATE_RANGE),
    [appliedFilters],
  )
  useEffect(() => { onActiveFilterCountChange?.(activeFilterCount) }, [activeFilterCount, onActiveFilterCountChange])

  const polygonGeoJSON = useMemo(() => {
    const fc = buildExplorePolygonGeoJSON(tracts)
    // Today's-auction tracts get their boundary too.
    //
    // OWNER BUG 2026-08-06: of five green "auction today" dots, three drew a
    // polygon and later none did. Today's tracts come from their OWN
    // endpoint (/api/map/tracts/today, always-on and unfiltered) and are
    // deliberately NOT merged into `tracts` — see todayTractsByIdRef's
    // comment. This memo built polygons from `tracts` alone, so a green dot
    // only ever got a boundary when the SAME tract happened to also arrive
    // via the viewport/cell fetch and pass isAcceptableMapTract under the
    // active filters. That is chance, not design: it explains both the 3-of-5
    // and the 0-of-5.
    //
    // The today payload already carries polygon_coordinates (backend
    // get_map_tracts_today selects Tract.polygon_coordinates), so the data
    // was in the browser the whole time and simply never reached the layer.
    // Deduped by id so a tract present in BOTH sets is not drawn twice.
    const haveIds = new Set(
      fc.features.map((f: any) => f.properties?.tractId ?? f.id),
    )
    const todayOnly = todayTracts.filter(t => !haveIds.has(t.id))
    if (todayOnly.length > 0) {
      const todayFc = buildExplorePolygonGeoJSON(todayOnly)
      ;(fc.features as any[]).push(...todayFc.features)
    }
    // Overlay the user's currently-pinned tract polygon (clicked from a
    // slide-out) regardless of whether it passed isAcceptableMapTract.
    // Some listings have tracts whose status would normally exclude them
    // from the upcoming/auctions filter (e.g. one tract already sold);
    // when the user explicitly clicks that tract, they expect to see the
    // boundary draw. We dedupe by id so we don't render twice if it's
    // already in the filtered set.
    // Ring-aware: pinnedTractPolygon.coords may be a single flat ring or a
    // multi-piece list of rings. ringsToGeometry normalizes+closes every
    // ring and returns a Polygon (1 ring) or MultiPolygon (>1 ring) — the
    // previous code always wrapped the raw coords as a single ring, which
    // silently dropped multi-ring tracts (outer array length < 3 rings) and
    // would have corrupted 3+ ring tracts (each ring treated as one point).
    const pinnedGeometry = pinnedTractPolygon?.coords ? ringsToGeometry(pinnedTractPolygon.coords) : null
    if (pinnedGeometry && pinnedTractPolygon) {
      const existingIds = new Set(
        fc.features.map((f: any) => f.properties?.tractId ?? f.id),
      )
      if (!existingIds.has(pinnedTractPolygon.id)) {
        (fc.features as any[]).push({
          type: 'Feature',
          id: pinnedTractPolygon.id,
          geometry: pinnedGeometry,
          properties: {
            tractId: pinnedTractPolygon.id,
            status: 'pinned',
          },
        })
      }
    }
    return fc
  }, [tracts, pinnedTractPolygon, todayTracts])

  // ── Native tract-pin GeoJSON (drives the tract-pin-circles/labels
  // layers via setData). One Point per tract with status / pre-formatted
  // priceLabel-acres label / tractId + the co-located offset spiral.
  // EXCLUDES today's-auction tracts (rendered by the native today-pin layer)
  // and the subject tract (its own highlight in comp mode), matching the
  // old DOM loop's `continue` guards exactly.
  // Show Sales (owner 12/24): what the switch lets the map draw — one rule,
  // deriveSalesVisibility (Find Comps / a live Goat Search keep theirs).
  const salesVis = deriveSalesVisibility({
    showSales, compMode: !!subjectTractId, searchActive: searchActive || chatSearching,
    statusFilter: appliedFilters.statuses,
  })
  const soldPinsOn = salesVis.soldPins
  const tractPinGeoJSON = useMemo(() => {
    const todayIds = new Set(todayTracts.map(t => t.id))
    const visible = tracts.filter(t => {
      if (todayIds.has(t.id)) return false
      if (subjectTractId && t.id === subjectTractId) return false
      // Show Sales off: no pink Sold pin, label or click target.
      if (!soldPinsOn && isSoldPinStatus(derivePinStatus(t.sale_status, t.listing_type))) return false
      return true
    })
    return buildExplorePointGeoJSON(visible)
  }, [tracts, todayTracts, subjectTractId, soldPinsOn])

  // Today's-auction green dots as a native GL GeoJSON FC (true lat/lng, no
  // clustering) — drives the today-pin-core / today-pin-pulse circle layers.
  const todayPinGeoJSON = useMemo(
    () => buildTodayPointGeoJSON(todayTracts),
    [todayTracts],
  )

  // ── County COUNT bubbles GeoJSON (filter-active). One Point per county
  // with a matching count + real polygon centroid from the
  // /county-tract-counts endpoint.
  //
  // Position (owner complaint 2026-07-09): the backend used to anchor this
  // at avg(matched-tract lat/lng), which skews toward wherever the search
  // results happen to cluster inside the county (reported: bottom-right
  // corner of Hancock County, IL for a "sold" search). The backend now
  // returns the real county-polygon centroid (ST_Centroid over Soils DB
  // county_boundaries) instead — see get_county_tract_counts /
  // _get_county_dot_counts_and_centroids in ground-goat-backend main.py.
  // Nothing to change here beyond consuming c.lat/c.lng as before.
  //
  // Count (owner complaint 2026-07-09): must be tracts + sold PARCELS
  // combined, not tracts alone. dot_count is additive on the backend
  // response (count itself stays tract-only for the mobile app, which
  // reads the same endpoint and still labels it "tracts" — see backend
  // comment) so this combines them client-side for the website's own
  // (word-free) bubble label.
  // Find Comps, a Goat Search and Mailings draw as if no county were open.
  const drawnCounty = subjectTractId || searchActive || mailingsOpen ? null : openedCounty
  const drawnCountyRef = useRef(drawnCounty)
  drawnCountyRef.current = drawnCounty
  const countyCountGeoJSON = useMemo((): GeoJSON.FeatureCollection => {
    // Owner 12/22 ("it fills the map with circles and numbers"): the
    // unfiltered nationwide counts loaded with the page sat in this source
    // while the circles were hidden. A search that matched nothing turned the
    // circles on in the same moment it emptied the data, and the map drew the
    // old 2,405 counties until the next zoom. With no filter the circles are
    // never shown, so the source holds nothing then.
    if (!hasActiveFilters) return EMPTY_FC
    // Show Sales off: never a circle whose number counts hidden sales.
    if (!salesVis.countyCountCircles) return EMPTY_FC
    const addDots = salesVis.countyCountAddsSaleDots
    const circleCount = (c: (typeof countyCounts)[number]) => countyCircleCount(addDots ? c : { ...c, dot_count: null })
    return {
      type: 'FeatureCollection',
      features: countyCounts
        // Include parcel-ONLY counties (tract count 0 but dot_count > 0, e.g.
        // Greene IN) — the backend now returns them so the circle shows
        // wherever sold-parcel dots render, per "the circle must equal the
        // dots underneath." Was `c.count` alone, which dropped them.
        .filter(c => circleCount(c) != null && c.lat != null && c.lng != null)
        // An opened county shows its pins instead.
        .filter(c => !(drawnCounty && c.state === drawnCounty.state && c.county === drawnCounty.county))
        .map(c => ({
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: [c.lng, c.lat] },
          properties: {
            count: circleCount(c) as number,
            state: c.state,
            county: c.county,
          },
        })),
    }
  }, [countyCounts, hasActiveFilters, salesVis.countyCountCircles, salesVis.countyCountAddsSaleDots, drawnCounty])
  const countyCirclesHaveData = countyCountGeoJSON.features.length > 0

  // Load tracts for a bounding box
  const CELL_LIMIT = 1000
  const loadTractsForBounds = useCallback(async (bounds: {
    min_lat: number; max_lat: number; min_lng: number; max_lng: number
  }, county?: string): Promise<ApiMapTract[] | undefined> => {
    // `county` (a circle click): only that county's tracts, at any zoom.
    const { min_lat, max_lat, min_lng, max_lng } = bounds
    // Never an inside-out, zero-area or non-number box (owner 12/23).
    if (!isUsableBox({ south: min_lat, north: max_lat, west: min_lng, east: max_lng })) return

    // Skip the tract API call if we're below the tract-pin zoom.
    // Tract pins / polygons don't render below z=9 (TRACT_TIER_MIN),
    // so loading them at state/county tier is wasted Railway compute,
    // wasted bandwidth, and a stalled "Loading…" affordance for data
    // the user can't see yet. 8.5 = small preload margin so the data
    // is already in the local cache the instant pins appear at z=9.
    const map = mapRef.current
    if (!county && map && map.getZoom() < 8.5) return

    // Use precise bounds rounded to 0.5 degrees for cache keys
    const r = (v: number) => Math.round(v * 2) / 2
    const gridKey = `${county ?? ''}${r(min_lat)},${r(min_lng)},${r(max_lat)},${r(max_lng)}`
    // Already loaded with a complete (non-capped) result — skip.
    if (!county && loadedCellsRef.current.has(gridKey)) return
    // Already in flight — skip duplicate concurrent fetch.
    if (!county && loadingCellsRef.current.has(gridKey)) return
    loadingCellsRef.current.add(gridKey)

    // Capture the generation this fetch started under. If a filter
    // reset / chat search / comp-mode toggle bumps tractsGenRef while
    // this request is in flight, the response below is stale — it was
    // built from a filter set that's no longer current — and must be
    // discarded rather than merged into (or cached against) the newer
    // generation's result set. See tractsGenRef's declaration for the
    // 2026-07-09 incident this guards against.
    const myGen = tractsGenRef.current

    // Did this fetch return a complete result? Only then do we mark the
    // cell as fully loaded. Failed fetches and capped results stay
    // un-cached so future moveends can retry. Without this, a transient
    // network error or a dense cell that hits the limit silently leaves
    // a region permanently empty on the map.
    let cellComplete = false
    try {
      setLoading(true)
      const filterParams = buildFilterParams(filtersRef.current, regridConfigRef.current?.parcel_data_states, allowedStates)
      // In comparables mode, only show sold tracts. Force this
      // unconditionally (not just when unset) — comp mode is an
      // invariant, not a default: a Live/Listed status pill left active
      // from the explore map must not leak a non-sold status into the
      // comp query, since there is no server-side sold-only enforcement
      // on /api/map/tracts.
      if (subjectTractIdRef.current) {
        filterParams.sale_status = 'sold'
      }
      if (county) filterParams.county_name = county
      const extraParams = Object.entries(filterParams).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')
      // Always request polygons — isAcceptableMapTract filters out tracts
      // without polygon_coordinates (used for centroid + boundary draws),
      // so omitting polygons would render an empty map. The earlier "skip
      // polygons at low zoom" optimization broke pin rendering and is
      // reverted; the real perf bottleneck is DB-side I/O contention,
      // not response size.
      const url = `${API_URL}/api/map/tracts?min_lat=${min_lat}&max_lat=${max_lat}&min_lng=${min_lng}&max_lng=${max_lng}&limit=${CELL_LIMIT}&include_polygons=true${extraParams ? '&' + extraParams : ''}`
      const response = await fetchWithAuth(url)
      if (response.ok) {
        const data: MapTractsResponse = await response.json()
        // A newer reset superseded this fetch while it was in flight —
        // its filters (and tractMapRef itself) are no longer current.
        // Discard the response instead of merging stale rows into the
        // newer generation's result set or marking this cell "loaded"
        // under filters it was never actually fetched with.
        if (data.tracts && myGen === tractsGenRef.current) {
          // Cap detection: if we got exactly CELL_LIMIT rows, the bbox
          // probably has more matches we didn't see. Keep the cell
          // un-cached so a deeper zoom can re-query and pick them up.
          cellComplete = data.tracts.length < CELL_LIMIT
          const isUpcomingFilter = filtersRef.current.dateRange === 'upcoming'
          const now = new Date()
          for (const t of data.tracts) {
            if (isAcceptableMapTract(t, isUpcomingFilter, now)) {
              tractMapRef.current.set(t.id, t)
            }
          }
          setTracts(Array.from(tractMapRef.current.values()))
          if (county) return data.tracts.filter(t => isAcceptableMapTract(t, isUpcomingFilter, now))
        }
      }
    } catch (err) {
      console.error('Failed to load map tracts:', err)
      // cellComplete stays false → cell will retry on next moveend.
    } finally {
      loadingCellsRef.current.delete(gridKey)
      if (cellComplete && myGen === tractsGenRef.current) loadedCellsRef.current.add(gridKey)
      setLoading(false)
    }
  }, [])

  // Handle map move — debounced viewport loading with sub-cell splitting
  const handleMoveEnd = useCallback(() => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
    debounceTimerRef.current = setTimeout(() => {
      const map = mapRef.current
      if (!map) return
      // While a chat search is in flight, skip cell loads — the chat
      // handler does ONE wide query and then snap-fits the camera. The
      // resulting fitBounds fires moveend, which would otherwise queue
      // up hundreds of redundant cell loads.
      if (chatSearchingRef.current) return
      const bounds = map.getBounds()
      const south = bounds.getSouth()
      const north = bounds.getNorth()
      const west = bounds.getWest()
      const east = bounds.getEast()

      // Split viewport into 0.5 degree cells (~35 miles) and load each
      const cellSize = 0.5
      const startLat = Math.floor(south * 2) / 2
      const startLng = Math.floor(west * 2) / 2
      for (let lat = startLat; lat < north; lat += cellSize) {
        for (let lng = startLng; lng < east; lng += cellSize) {
          loadTractsForBounds({
            min_lat: Math.max(lat, south),
            max_lat: Math.min(lat + cellSize, north),
            min_lng: Math.max(lng, west),
            max_lng: Math.min(lng + cellSize, east),
          })
        }
      }
    }, 500)
  }, [loadTractsForBounds])

  // Calculate initial center from home county or, falling back, the
  // home state's bbox center. Initial zoom is set to land in state
  // tier (z <= STATE_TIER_MAX) whenever a home state is known, so
  // the user opens the map already seeing their state's silhouette
  // badge instead of dropping into the tract tier.
  const initialCenter = useMemo((): [number, number] => {
    if (homeState && homeCounty) {
      const stateAbbr = STATE_ABBR[homeState] || homeState
      const key = `${homeCounty}, ${stateAbbr}`
      const centroid = countyCentroids[key]
      if (centroid) {
        return [centroid[1], centroid[0]] // [lng, lat] — countyCentroids stores [lat, lng]
      }
    }
    if (homeState) {
      const stateAbbr = STATE_ABBR[homeState] || homeState
      const bounds = STATE_BOUNDS[stateAbbr]
      if (bounds) {
        return [
          (bounds[0][0] + bounds[1][0]) / 2,
          (bounds[0][1] + bounds[1][1]) / 2,
        ]
      }
    }
    return MAP_CENTER
  }, [homeState, homeCounty])

  const initialZoom = homeState ? 5 : MAP_INITIAL_ZOOM

  // Initialize map
  useEffect(() => {
    if (!containerRef.current) return

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: {
        version: 8,
        sources: {
          // Current imagery: the paid Esri session's tiles if it is already
          // here, the local placeholder (no network) while a signed-in
          // user's session is on its way, else TILE_URL exactly as before;
          // attachEsriImagery below swaps it once the session settles.
          osm: currentImagery().mode !== 'fallback' ? imageryRasterSource() : {
            type: 'raster',
            tiles: [TILE_URL],
            tileSize: 256,
            attribution: TILE_ATTRIBUTION,
          },
        },
        layers: [
          {
            id: 'osm-tiles',
            type: 'raster',
            source: 'osm',
            minzoom: 0,
            maxzoom: 19,
          },
        ],
        glyphs: GLYPH_URL,
      },
      center: initialCenter,
      zoom: initialZoom,
      maxZoom: 18,
      // Cap VRAM consumption from unbounded tile caching during heavy
      // terrain panning — without this the tile cache grows until the
      // GPU runs out of memory and loses the WebGL context.
      maxTileCacheSize: 200,
      transformRequest: (url: string, resourceType?: maplibregl.ResourceType) => {
        // Our own tiles that need the sign-in go first: esriTransformRequest
        // also answers for our tiles, without the sign-in.
        if (url.includes(`${API_URL}/api/tiles/soils/`) || url.includes(`${API_URL}/api/tiles/soils-full/`) || url.includes(`${API_URL}/api/tiles/csb-fields/`) || url.includes(`${API_URL}/api/tiles/nccpi/`) || url.includes(`${API_URL}/api/regrid/tile/`)) return ownTileRequest(url)
        // Paid Esri imagery tiles get the current session token here only.
        const esri = esriTransformRequest(url, resourceType)
        if (esri) return esri
        return { url: sameOrigin(url) }
      },
    })

    map.addControl(new maplibregl.NavigationControl(), 'top-right')
    const unwatchPopups = keepPopupsClear(map)
    const detachImagery = attachEsriImagery(map, 'osm', () => aerialYearRef.current !== null)

    // WebGL context-loss recovery. Without preventDefault() the browser
    // marks the canvas permanently lost; with it, the driver can restore
    // the context. On restore, trigger a full style repaint so tiles
    // and terrain re-upload cleanly instead of leaving a black canvas.
    const canvas = map.getCanvas()
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault()
      console.warn('[ExploreMap] WebGL context lost — waiting for restore')
    })
    canvas.addEventListener('webglcontextrestored', () => {
      console.warn('[ExploreMap] WebGL context restored — repainting')
      try {
        // Re-trigger a render pass so MapLibre re-uploads all GPU resources.
        map.triggerRepaint()
      } catch {/* map may be mid-destroy */}
    })

    map.on('load', () => {
      mapRef.current = map
      setMapLoaded(true)

      // On maps 640px wide or narrower MapLibre's attribution starts
      // EXPANDED and only collapses on the first drag. Expanded, it spans
      // most of the bottom edge and covers the bottom-left controls (the
      // aerial-year button). Collapse it to its ⓘ toggle right away; the
      // full credit line is still one tap away.
      const collapseNarrowAttribution = () => {
        if (map.getCanvasContainer().offsetWidth <= 640) {
          map.getContainer()
            .querySelector('.maplibregl-ctrl-attrib.maplibregl-compact')
            ?.classList.remove('maplibregl-compact-show')
        }
      }
      collapseNarrowAttribution()
      map.on('resize', collapseNarrowAttribution)

      // ── Terrain DEM source (Terrarium encoding) ──────────────────
      // Added here once so the 3D terrain effect can reference it.
      // Public tiles — no auth header needed.
      // minzoom:5 prevents MapLibre from requesting DEM tiles at continental
      // scales where terrain is not meaningfully visible; maxzoom:15 matches the
      // native AWS Terrarium tile resolution (z16 returns 404s) — using the real
      // max eliminates the overzoom/stair-step/curtain artifacts that appeared
      // under the tilted 3D camera when zoomed past the old z13 cap.
      map.addSource('terrarium-dem', {
        type: 'raster-dem',
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        encoding: 'terrarium',
        minzoom: 5,
        maxzoom: 15,
        tileSize: 256,
      })

      // Add county boundaries
      map.addSource('counties', {
        type: 'geojson',
        data: '/data/us-counties.json',
      })
      // County outlines (owner 10/26): the old 35% grey hairline was invisible
      // on imagery. Now a solid white line over a dark casing — unmistakably
      // different from the dashed sky-blue township outlines added the same day.
      map.addLayer({
        id: 'county-borders-casing',
        type: 'line',
        source: 'counties',
        minzoom: 5,
        layout: { 'line-join': 'round' },
        paint: {
          'line-color': 'rgba(0,0,0,0.55)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.6, 7, 2.6, 10, 4.2, 13, 5.5],
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0.4, 7, 0.8],
        },
      })
      map.addLayer({
        id: 'county-borders',
        type: 'line',
        source: 'counties',
        minzoom: 5,
        layout: { 'line-join': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.6, 7, 1.2, 10, 2.0, 13, 2.8],
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0.5, 7, 0.9],
        },
      })

      // State boundaries
      map.addSource('states', {
        type: 'geojson',
        data: '/data/us-states.json',
      })
      map.addLayer({
        id: 'state-borders',
        type: 'line',
        source: 'states',
        paint: {
          'line-color': '#bbbbbb',
          'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.8, 5, 1.5, 7, 2.0, 10, 2.5],
          'line-opacity': 0.6,
        },
      })

      // Major highways as landmarks (owner 10/8) — under everything added
      // after this point (town labels, pins, parcels, drawn areas).
      addHighways(map)
      // Street names from z14 (owner 11/23). Starts here, low in the stack;
      // placeStreetNames() lifts it to just under the parcel labels once
      // the parcel layers mount.
      addStreetNames(map, undefined, () => placeStreetNames(map, parcelLayers(map, 'label')))
      // Township outlines + names (owner 10/26): right above highways, below labels/pins.
      addTownships(map)

      // ── Register stretchable dark-pill sprite (county labels) ──────
      // MapLibre has no native text-background, so a 9-slice pill image
      // is drawn behind the name via icon-image + icon-text-fit:'both'.
      try {
        if (!map.hasImage('aem-pill-county')) {
          const p = makePillSprite({ border: '#f58cde' })
          map.addImage('aem-pill-county', p.image as any, p.options)
        }
      } catch {/* image already added by a racing call */}

      // ── Native marker GeoJSON sources (driven by setData effects) ───
      // The subscriber's OWN tracts, drawn from Configurable Mapping.
      // Off unless the Utilities panel's "Show My Project Maps" toggle
      // turns them on.
      map.addSource('my-tracts', { type: 'geojson', data: EMPTY_FC })
      // Owner 9/22: label points for the user's project tracts — ONE badge
      // per project (its name) when zoomed out, the tract names once
      // zoomed in. Same rule and zoom split as the Map Portfolio.
      map.addSource('my-tracts-labels', { type: 'geojson', data: EMPTY_FC })
      map.addSource('my-tract-shapes', { type: 'geojson', data: EMPTY_FC })
      map.addSource('tract-pins', { type: 'geojson', data: EMPTY_FC })
      map.addSource('county-counts', { type: 'geojson', data: EMPTY_FC })

      // County NAME labels — restyled dark pill. Only between the
      // county tier and the tract tier; text-allow-overlap:false declutters
      // automatically. Hidden via setLayoutProperty when a filter is active
      // (the county-COUNT bubbles show instead).
      map.addLayer({
        id: 'county-labels',
        type: 'symbol',
        source: 'counties',
        minzoom: COUNTY_TIER_MIN,
        maxzoom: TRACT_TIER_MIN,
        layout: {
          'text-field': ['get', 'NAME'],
          'text-font': ['Open Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 6, 10, 9, 13],
          'text-anchor': 'center',
          'text-max-width': 8,
          'text-allow-overlap': false,
          'icon-image': 'aem-pill-county',
          'icon-text-fit': 'both',
          'icon-text-fit-padding': [3, 7, 3, 7],
          'icon-allow-overlap': false,
          'icon-optional': false,
        },
        paint: {
          'text-color': '#ffffff',
          'text-halo-color': 'rgba(0,0,0,0.4)',
          'text-halo-width': 0.6,
        },
      })

      // ── Town vector labels (phase 2, 2026-08-17) ──────────────────────
      // Replaces the blurry CartoDB raster 'city-label-tiles' for TOWN
      // names (that raster is now capped to z14+, kept only for its road
      // names — see minzoom comment on that layer above). Data is
      // public/data/town-centroids.json — 19,484 US Census Gazetteer
      // place centroids + population, phase 1, public domain. It's a flat
      // {state,name,lng,lat,pop} record array, not GeoJSON, so it can't
      // use the `data: <url>` shorthand the county/state sources above
      // do (MapLibre requires the fetched body to already be GeoJSON) —
      // fetch once and convert to a Point FeatureCollection instead.
      //
      // OWNER STYLING RULING: pill-shaped, WHITE background, BLACK text,
      // PINK outline — deliberately the inverse of the county badge (dark
      // bg, white text) so the two read as two different kinds of thing
      // at a glance. Pink is the same #f58cde the county pill's border
      // and the app's gg-pink token both already use (tailwind.config.js).
      fetch('/data/town-centroids.json')
        .then(r => (r.ok ? r.json() : []))
        .then((rows: any[]) => {
          if (!Array.isArray(rows) || !map.getStyle()) return
          const fc: GeoJSON.FeatureCollection = {
            type: 'FeatureCollection',
            features: rows
              .filter(r => typeof r?.lng === 'number' && typeof r?.lat === 'number')
              .map(r => ({
                type: 'Feature',
                properties: { name: r.name, pop: r.pop ?? 0 },
                geometry: { type: 'Point', coordinates: [r.lng, r.lat] },
              })),
          }
          if (map.getSource('towns')) {
            (map.getSource('towns') as maplibregl.GeoJSONSource).setData(fc)
            return
          }
          map.addSource('towns', { type: 'geojson', data: fc })
          try {
            if (!map.hasImage('aem-pill-town')) {
              const tp = makePillSprite({ border: '#f58cde', fill: '#ffffff' })
              map.addImage('aem-pill-town', tp.image as any, tp.options)
            }
          } catch {/* image already added by a racing call */}
          // Inserted directly below 'county-labels' so it starts life
          // right where it belongs in the stack; liftMarkerLayers (called
          // right after) re-lifts the whole marker group on top of the
          // basemap/overlays/veil, landing town-labels just above
          // county-labels — see the TOWN_LABEL layer-order comment on
          // MARKER_LAYERS_BOTTOM_TO_TOP above for the full z-order
          // reasoning and its one documented trade-off.
          map.addLayer({
            id: 'town-labels',
            type: 'symbol',
            source: 'towns',
            minzoom: TOWN_LABEL_MIN_ZOOM,
            // Exclude the 8 pop=0 Census rows at every zoom, then gate the
            // rest by the population/zoom ladder above.
            filter: ['all', ['>', ['get', 'pop'], 0], TOWN_LABEL_ZOOM_STEP_FILTER],
            layout: {
              // Owner 11/21: subtle, like Google Maps satellite — plain white
              // text with a thin dark halo, no pill (was a white pill with a
              // pink outline and black bold text).
              'text-field': ['get', 'name'],
              'text-font': ['Open Sans Regular'],
              'text-size': ['interpolate', ['linear'], ['zoom'], 6, 11, 10, 13, 14, 14],
              'text-anchor': 'center',
              'text-max-width': 8,
              // MapLibre's built-in symbol collision (shared across every
              // symbol layer in the style) is what keeps towns from
              // overlapping each other, county badges, and tract labels —
              // no manual declutter logic needed.
              'text-allow-overlap': false,
            },
            paint: {
              'text-color': '#ffffff',
              'text-halo-color': 'rgba(0,0,0,0.75)',
              'text-halo-width': 1.2,
              'text-halo-blur': 0.5,
            },
          }, 'county-labels')
          liftMarkerLayers(map)
        })
        .catch(() => {/* town labels are a visual enhancement, never block the map */})

      // County COUNT bubbles (filter-active): pink circle + number.
      // Visibility toggled by setLayoutProperty(hasActiveFilters).
      map.addLayer({
        id: 'county-count-circles',
        type: 'circle',
        source: 'county-counts',
        maxzoom: TRACT_TIER_MIN,
        layout: { visibility: 'none' },
        paint: {
          'circle-color': '#F58CDE',
          'circle-radius': 16,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2,
        },
      })
      map.addLayer({
        id: 'county-count-labels',
        type: 'symbol',
        source: 'county-counts',
        maxzoom: TRACT_TIER_MIN,
        layout: {
          visibility: 'none',
          // Owner rule (2026-07-09): number only, no "TRACTS" word — the
          // count is now tracts + sold parcel-sale dots combined (see
          // countyCountGeoJSON above), so labeling it "tracts" would be
          // wrong as well as unwanted.
          // number-format adds thousands separators (1,402); small values
          // like 6 render unchanged.
          'text-field': ['number-format', ['get', 'count'], {}],
          'text-font': ['Open Sans Bold'],
          'text-size': 11,
          'text-anchor': 'center',
          'text-allow-overlap': true,
        },
        paint: { 'text-color': '#ffffff' },
      })

      // ── My Project Maps — ground this subscriber drew in Configurable
      // Mapping. Added BEFORE the tract pins so an auction pin is never
      // buried under one of these. Visibility is driven by the Utilities
      // panel's "Show My Project Maps" toggle; the layers themselves are
      // never recreated. Rendering restored from commit dd69aed (owner
      // fix 9/9 — a plain pink wash was wrong and too faint): a faint
      // blue wash so the tract reads as one object, then the LAND TYPES
      // on top in the same colours Configure Map uses — a field must be
      // the same colour on both maps or the two disagree.
      map.addLayer({
        id: 'my-tracts-fill',
        type: 'fill',
        source: 'my-tracts',
        layout: { visibility: 'none' },
        paint: { 'fill-color': '#2563eb', 'fill-opacity': 0.10 },
      })
      map.addLayer({
        id: 'my-tract-shapes-fill',
        type: 'fill',
        source: 'my-tract-shapes',
        layout: { visibility: 'none' },
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.45 },
      })
      map.addLayer({
        id: 'my-tract-shapes-line',
        type: 'line',
        source: 'my-tract-shapes',
        layout: { visibility: 'none' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 1, 'line-opacity': 0.9 },
      })
      // The tract OUTLINE last, so it reads over its own land types. Blue,
      // turning green once the tract is in the report.
      map.addLayer({
        id: 'my-tracts-line',
        type: 'line',
        source: 'my-tracts',
        layout: { visibility: 'none' },
        paint: {
          'line-color': ['case', ['boolean', ['get', 'inReport'], false], '#22c55e', '#2563eb'],
          'line-width': ['case', ['boolean', ['get', 'inReport'], false], 4, 3],
        },
      })
      // Owner 9/22: zoomed out, the PROJECT name (one badge per project,
      // on its largest tract); zoomed in past 13, the tract names — the
      // same split the Map Portfolio uses.
      // Owner 11/1: the tract label sits in a black rounded box at the
      // same opacity as the Saved Projects panel (0.92). The box is a
      // stretchable image fitted to the text (icon-text-fit).
      if (!map.hasImage('gg-label-box')) {
        const c = document.createElement('canvas'); c.width = 48; c.height = 48
        const ctx = c.getContext('2d')
        if (ctx) {
          const r = 12, w = 48, h = 48
          ctx.fillStyle = 'rgba(0,0,0,0.92)'
          ctx.beginPath()
          ctx.moveTo(r, 0); ctx.lineTo(w - r, 0); ctx.quadraticCurveTo(w, 0, w, r)
          ctx.lineTo(w, h - r); ctx.quadraticCurveTo(w, h, w - r, h)
          ctx.lineTo(r, h); ctx.quadraticCurveTo(0, h, 0, h - r)
          ctx.lineTo(0, r); ctx.quadraticCurveTo(0, 0, r, 0); ctx.closePath(); ctx.fill()
          map.addImage('gg-label-box', ctx.getImageData(0, 0, 48, 48),
            { pixelRatio: 2, stretchX: [[12, 36]], stretchY: [[12, 36]], content: [12, 12, 36, 36] })
        }
      }
      map.addLayer({
        id: 'my-tracts-label',
        type: 'symbol',
        source: 'my-tracts-labels',
        // Owner 12/21: blue outlines at every zoom, the names only zoomed
        // way in (src/lib/mapLabels.ts SAVED_PROJECT_LABEL_MIN_ZOOM).
        minzoom: SAVED_PROJECT_LABEL_MIN_ZOOM,
        // Owner 11/1: ONE label style at every zoom (no separate
        // zoomed-out project badge): bold project name over the regular
        // tract name when the project has several tracts, else the tract
        // name alone.
        filter: ['==', ['get', 'kind'], 'tract'],
        layout: {
          visibility: 'none',
          'text-field': ['case', ['>', ['get', 'projectCount'], 1],
            ['format',
              ['get', 'projectName'], { 'text-font': ['literal', ['Open Sans Bold']] },
              '\n', {},
              ['get', 'name'], { 'text-font': ['literal', ['Open Sans Regular']] }],
            ['format', ['get', 'name'], { 'text-font': ['literal', ['Open Sans Regular']] }]],
          'text-font': ['Open Sans Semibold'],
          'text-size': 12,
          'text-max-width': 12,
          'text-justify': 'center',
          'text-line-height': 1.25,
          // Owner 11/1: boxes must never pile up. Collisions are resolved
          // by the map: the larger tract's label is placed first and wins;
          // a label that would overlap it hides until the user zooms in.
          // This layer is lifted above the parcel labels, so it also wins
          // against them (see MARKER_LAYERS_BOTTOM_TO_TOP).
          'text-allow-overlap': false,
          'text-ignore-placement': false,
          'symbol-sort-key': ['-', 0, ['get', 'acres']],
          // Owner 11/2: when the spot over the tract is taken (an auction
          // pin's price label, another box), the label shifts to a side
          // instead of vanishing.
          'text-variable-anchor': ['center', 'top', 'bottom', 'left', 'right'],
          'text-radial-offset': 0.9,
          'icon-image': 'gg-label-box',
          'icon-text-fit': 'both',
          'icon-text-fit-padding': [3, 6, 3, 6],
          'icon-allow-overlap': false,
          'icon-ignore-placement': false,
        },
        paint: {
          'text-color': '#ffffff',
        },
      })

      // ── Tract pins (the crux) — circles + price/acres labels. Both
      // gated minzoom:TRACT_TIER_MIN. Driven by setData from the
      // tractPinGeoJSON memo; layers are NEVER recreated.
      map.addLayer({
        id: 'tract-pin-circles',
        type: 'circle',
        source: 'tract-pins',
        minzoom: pinMinZoom({ comp: !!subjectTractIdRef.current }, TRACT_PIN_MIN_ZOOM),
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 4, 14, 7],
          // In the comp report -> green, exactly like a selected parcel
          // dot. `highlighted` is the same feature-state the report-
          // highlight effect already drives off reportIds, so nothing new
          // has to be tracked. Otherwise fall back to the status colour.
          'circle-color': buildTractPinColorExpr(reportIds),
          // White ring in both states now that the FILL carries "in report".
          // A pink ring around a green pin read as two conflicting signals.
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': [
            'case',
            ['boolean', ['feature-state', 'highlighted'], false], 3,
            2,
          ],
        },
      })
      map.addLayer({
        id: 'tract-pin-labels',
        type: 'symbol',
        source: 'tract-pins',
        minzoom: pinMinZoom({ comp: !!subjectTractIdRef.current }, TRACT_PIN_MIN_ZOOM),
        // Auction tracts have their own layer below (owner 12/11).
        filter: TRACT_PIN_LABEL_BASE_FILTER as any,
        layout: {
          visibility: labelLayerVisibility(labelsOnRef.current),
          'text-field': ['get', 'pinLabel'],
          'text-font': ['Open Sans Bold'],
          'text-size': 11,
          'text-anchor': 'bottom',
          'text-offset': [0, -0.7],
          // Owner 12/8/2026: the tract's price/acres label is ALWAYS shown,
          // on top of the tract, and the parcel label stays visible under
          // the pink shape (as it was before the 6/12 GPU-label rebuild).
          // With overlap off + optional on, a nearby owner-name label made
          // the map drop this one at zoom 14+. It now neither yields to
          // other labels nor hides them, except one: a town's name
          // ('cooperative' = hide only under a label placed earlier that
          // allows no overlap; owner 12/29).
          'text-overlap': 'cooperative',
          'text-ignore-placement': true,
        },
        paint: {
          'text-color': '#ffffff',
          'text-halo-color': 'rgba(0,0,0,0.85)',
          'text-halo-width': 1.4,
        },
      })
      // Owner 12/11: an auction tract's label, worded like the app:
      //   Sullivan Auctioneers / Tract 2 · 88.52 ac / $14,105/ac · Sold Dec 11, 2026
      // Full text from the parcel owner label zoom (AUCTION_LABEL_FULL_ZOOM);
      // below it (comp report / Goat Search) the short price/acres label.
      // Shown over other labels (owner 12/8), town names excepted; MapLibre still tries each
      // anchor for a free spot first — above the dot, then below, then
      // beside — so it does not cover the next tract's label. It takes part
      // in placement (ignore-placement off), and it sits above the parcel
      // label layers, so a parcel owner label that would print under it
      // yields instead of overlapping.
      map.addLayer({
        id: 'tract-pin-labels-auction',
        type: 'symbol',
        source: 'tract-pins',
        minzoom: pinMinZoom({ comp: !!subjectTractIdRef.current }, TRACT_PIN_MIN_ZOOM),
        filter: TRACT_PIN_AUCTION_LABEL_BASE_FILTER as any,
        layout: {
          visibility: labelLayerVisibility(labelsOnRef.current),
          'text-field': ['step', ['zoom'], ['get', 'pinLabel'], AUCTION_LABEL_FULL_ZOOM, ['get', 'pinLabelFull']] as any,
          'text-font': ['Open Sans Bold'],
          'text-size': 11,
          'text-variable-anchor': [...AUCTION_LABEL_ANCHORS],
          'text-radial-offset': 0.7,
          'text-justify': 'auto',
          'text-max-width': 16,
          // Never on a town's name: another spot, else hidden (12/29).
          'text-overlap': 'cooperative',
          'text-ignore-placement': false,
        },
        paint: {
          'text-color': '#ffffff',
          'text-halo-color': 'rgba(0,0,0,0.85)',
          'text-halo-width': 1.4,
        },
      })
      // Dots (circle layers) take no part in label placement, so a 3-line
      // label could sit on the next tract's dot. This draws nothing (clear
      // text); it only reserves each auction dot's middle so a label that
      // would cover it moves to its next spot. Above the label layer so it
      // is placed first. Clicks still go to tract-pin-circles.
      map.addLayer({
        id: 'tract-pin-dots-auction-keepout',
        type: 'symbol',
        source: 'tract-pins',
        minzoom: pinMinZoom({ comp: !!subjectTractIdRef.current }, TRACT_PIN_MIN_ZOOM),
        filter: TRACT_PIN_AUCTION_LABEL_BASE_FILTER as any,
        layout: {
          'text-field': 'O',
          'text-font': ['Open Sans Bold'],
          'text-size': 9,
          'text-anchor': 'center',
          'text-padding': 0,
          'text-allow-overlap': true,
          'text-ignore-placement': false,
        },
        paint: {
          'text-color': 'rgba(0,0,0,0)',
        },
      })
      // Comp-mode-only "+" glyph on the SAME source/points as
      // tract-pin-circles — companion symbol layer, exactly the
      // DURABLE_DOT_PLUS_LAYER pattern (see that layer's comment), so
      // tract comps match parcel comps and mobile's comp map (both show
      // "+"). Explore mode never shows this — tract-pin-labels' own
      // price/acre text is untouched in both modes; this just adds the
      // "+" on top of the pin in comp mode. No separate click handler —
      // it sits on tract-pin-circles' existing point, whose onClick
      // (below) already opens the Add-to-Report popup in comp mode.
      // No zoom-gating change: TRACT_TIER_MIN is fine here (tract pins
      // use GG's own polygon data, not Regrid tiles, so they don't have
      // the "+" -without-an-outline problem the parcel dots had).
      map.addLayer({
        id: 'tract-pin-plus',
        type: 'symbol',
        source: 'tract-pins',
        minzoom: pinMinZoom({ comp: !!subjectTractIdRef.current }, TRACT_PIN_MIN_ZOOM),
        layout: {
          'text-field': '+',
          'text-font': ['Open Sans Bold'],
          'text-size': 10, // matches DURABLE_DOT_PLUS_LAYER's sizing
          'text-anchor': 'center',
          'text-allow-overlap': true,
          'text-ignore-placement': true,
          'visibility': subjectTractIdRef.current ? 'visible' : 'none',
        },
        paint: {
          'text-color': '#ffffff',
        },
      })

      // ── Today's-auction green dots — NATIVE GL layer (replaces the old DOM
      // markers + JS clustering). Rendered as circle layers so every dot sits
      // EXACTLY on its stored lat/lng at every zoom (no cluster-centroid drift)
      // and stays fully opaque in 3D (DOM markers faded behind the terrain mesh).
      // Visible at ALL zooms (no minzoom) so today's auctions are always shown.
      map.addSource('today-pins', { type: 'geojson', data: EMPTY_FC })
      // Pulsing halo behind the core — the "live / auctioning now" affordance.
      // Radius + opacity are animated by the rAF effect below (only while there
      // are today dots). GL layer so the dot POSITION stays shader-exact at
      // every zoom; the pulse is the one thing that needs animation.
      map.addLayer({
        id: 'today-pin-pulse',
        type: 'circle',
        source: 'today-pins',
        paint: {
          'circle-color': '#22C55E',
          'circle-radius': 8,
          'circle-opacity': 0.35,
          'circle-stroke-width': 0,
        },
      })
      // Solid green core dot.
      map.addLayer({
        id: 'today-pin-core',
        type: 'circle',
        source: 'today-pins',
        paint: {
          'circle-color': '#16A34A',
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 5, 9, 6, 14, 8],
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2,
        },
      })

      // ── Owner "show on map" dots — chat search for a specific
      // owner's parcels ("show me William Sullivan's parcels near
      // Carthage IL"). Distinct blue (matches parcel-sale-dots-durable-
      // circle's every-zoom native-layer pattern) so it never reads as
      // an auction (green pulse) or a sold parcel (pink #f58cde).
      // Static — no pulse, since pulse means "live today" elsewhere on
      // this map. No minzoom: visible at every zoom so a wide owner
      // bbox doesn't vanish when the fitBounds lands on a zoomed-out
      // view. Driven by setData only; never recreated (see the
      // ownerParcelsResult effect above, right after mapLoaded).
      // Searched PLSS section outline (11/23), just under the dots.
      map.addSource('owner-search-outline', { type: 'geojson', data: EMPTY_FC })
      map.addLayer({
        id: 'owner-search-outline-fill',
        type: 'fill',
        source: 'owner-search-outline',
        paint: { 'fill-color': SEARCH_RESULT_COLOR, 'fill-opacity': 0.08 },
      })
      map.addLayer({
        id: 'owner-search-outline-line',
        type: 'line',
        source: 'owner-search-outline',
        paint: { 'line-color': SEARCH_RESULT_COLOR, 'line-width': 2.5 },
      })
      map.addSource('owner-parcels', { type: 'geojson', data: EMPTY_FC })
      // Styled by dot kind (11/23): searched address = big dark purple on
      // top, same-mailing-address = light purple, the rest unchanged.
      map.addLayer({
        id: 'owner-parcels-dots',
        type: 'circle',
        source: 'owner-parcels',
        layout: { 'circle-sort-key': ['get', 'sort'] },
        paint: ownerDotPaint() as any,
      })
      // Tap a search dot (any zoom) -> that parcel's panel, same as a
      // durable sale dot. SALE_DOT_LAYERS lists this layer so the parcel
      // fill / overlay handlers defer to it (one click, one panel).
      map.on('click', 'owner-parcels-dots', (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
        if (mapInteractionSuspendedRef.current) return
        const f = e.features?.[0]
        if (!f || f.geometry.type !== 'Point') return
        if (clickClaimedByLayers(map, e.point, [ELEVATOR_LAYER, 'tract-pin-circles', 'tract-polygon-fill'])) return
        const [lng, lat] = f.geometry.coordinates as [number, number]
        const props: any = f.properties || {}
        const path = typeof props.path === 'string' && props.path ? props.path : null
        const ll_uuid = ownerDotLlUuid(props.id, path)
        setSelectedSale(null)
        onLandDetailOpen?.()
        let tileGeometry: GeoJSON.Polygon | GeoJSON.MultiPolygon | null = null
        try {
          if (parcelLayers(map, 'fill').length) {
            const underFeat = map.queryRenderedFeatures(e.point, { layers: parcelLayers(map, 'fill') })[0]
            const g = underFeat?.geometry as GeoJSON.Geometry | undefined
            if (g && (g.type === 'Polygon' || g.type === 'MultiPolygon')) tileGeometry = g
          }
        } catch {/* layer torn down mid-click */}
        setLandDetail({
          // path (when sent) makes the backend open this exact parcel.
          parcelProps: { ll_uuid, centroid_lat: lat, centroid_lng: lng, ...(path ? { path } : {}) },
          soilProps: null,
          csbProps: null,
          ll_uuid,
          clickLng: lng,
          clickLat: lat,
          activeOverlay: baseOverlayRef.current,
          source: 'parcel',
          tileGeometry,
          startNote: noteArmedRef.current || undefined,
        })
        map.easeTo({ center: [lng, lat], zoom: 14.5, duration: 900 })
      })
      map.on('mouseenter', 'owner-parcels-dots', () => { if (mapInteractionSuspendedRef.current) return; map.getCanvas().style.cursor = 'pointer' })
      map.on('mouseleave', 'owner-parcels-dots', () => { if (mapInteractionSuspendedRef.current) return; map.getCanvas().style.cursor = '' })

      // Initial load
      const bounds = map.getBounds()
      loadTractsForBounds({
        min_lat: bounds.getSouth(),
        max_lat: bounds.getNorth(),
        min_lng: bounds.getWest(),
        max_lng: bounds.getEast(),
      })
    })

    map.on('zoomend', () => {
      setCurrentZoom(map.getZoom())
    })

    map.on('moveend', handleMoveEnd)

    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current)
      detachImagery()
      unwatchPopups()
      map.remove()
      mapRef.current = null
      setMapLoaded(false)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Add/update polygon source
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return

    const polySource = map.getSource('tract-polygons') as maplibregl.GeoJSONSource
    if (polySource) {
      polySource.setData(polygonGeoJSON)
    } else {
      map.addSource('tract-polygons', {
        type: 'geojson',
        data: polygonGeoJSON,
      })
      // minzoom matches TRACT_TIER_MIN so polygon outlines only render
      // when tract pins do — at the state/county tiers there's no
      // benefit to drawing thousands of tiny pink squares behind the
      // badges, and it adds visual noise + paint cost for nothing.
      map.addLayer({
        id: 'tract-polygon-fill',
        type: 'fill',
        source: 'tract-polygons',
        minzoom: TRACT_TIER_MIN,
        // Created lazily (first polygon batch), so the owner-search gate's
        // effect may already have run — stamp the current gate state here
        // or a search-in-progress would show polygons the pins are hiding.
        layout: { visibility: (ownerSearchActiveRef.current || !salesShownRef.current) ? 'none' : 'visible' },
        paint: {
          'fill-color': '#F58CDE',
          // Bumped 0.08 → 0.20 per user 2026-05-15 — when zoomed in
          // far enough to see Regrid parcel borders, the tract pink
          // was barely visible against the black grid.
          'fill-opacity': 0.20,
        },
      })
      map.addLayer({
        id: 'tract-polygon-line',
        type: 'line',
        source: 'tract-polygons',
        minzoom: TRACT_TIER_MIN,
        layout: { visibility: (ownerSearchActiveRef.current || !salesShownRef.current) ? 'none' : 'visible' },
        paint: {
          'line-color': '#F58CDE',
          'line-width': 3,
          'line-opacity': 1.0,
        },
      })
      // Always push the tract polygon to the TOP of the layer stack
      // after creation, even if Regrid was added after us (its
      // beforeId guard misses when Regrid mounts first).
      if (parcelLayers(map, 'fill').length) {
        map.moveLayer('tract-polygon-fill')
        map.moveLayer('tract-polygon-line')
      }
      // Keep native marker layers (pins/labels/today pulse) above the
      // polygons we just lifted.
      liftMarkerLayers(map)
    }
  }, [mapLoaded, polygonGeoJSON])

  // Render neighboring parcels overlay
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    // map.getLayer dereferences map.style internally — guard against
    // a map that's mid-teardown (e.g. cross-route navigation racing
    // with this effect re-running).
    if (!map.getStyle()) return

    // Remove existing neighbor layers/source
    if (map.getLayer('neighbor-polygon-label')) map.removeLayer('neighbor-polygon-label')
    if (map.getLayer('neighbor-polygon-fill')) map.removeLayer('neighbor-polygon-fill')
    if (map.getLayer('neighbor-polygon-line')) map.removeLayer('neighbor-polygon-line')
    if (map.getSource('neighbor-parcels')) map.removeSource('neighbor-parcels')

    if (!neighborParcels || neighborParcels.length === 0) return

    // Build GeoJSON FeatureCollection. Owner and acres go in as separate
    // properties — the symbol layer's `format` expression composes them
    // into a two-line label at render time. Done this way (instead of a
    // pre-baked "Owner\nAcres" string) so we can style the acres line at a
    // smaller font scale and skip the second line entirely when acres is
    // missing without re-baking the source.
    const features = neighborParcels.map((p, i) => {
      const acresNum = typeof p.acres === 'number'
        ? p.acres
        : (p.acres != null ? Number(p.acres) : NaN)
      const acresStr = !isNaN(acresNum) && acresNum > 0
        ? `${formatAcres(acresNum)} ac`
        : ''
      const ownerStr = (p.owner || 'Coming Soon').trim()
      return {
        type: 'Feature' as const,
        properties: {
          owner: ownerStr,
          acres_str: acresStr,
          county: p.county || '',
          state: p.state || '',
          township: p.township || '',
          source: p.source || '',
          index: i,
        },
        geometry: {
          type: 'Polygon' as const,
          coordinates: [p.geometry],
        },
      }
    })

    map.addSource('neighbor-parcels', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features },
    })

    // Fill: ambient 8% so the parcel grid reads at a glance, but light
    // enough that the imagery still shines through. Hover bumps to brand
    // pink at 25% so the active parcel "lights up" against the blue.
    map.addLayer({
      id: 'neighbor-polygon-fill',
      type: 'fill',
      source: 'neighbor-parcels',
      paint: {
        'fill-color': [
          'case',
          ['boolean', ['feature-state', 'hover'], false],
          '#F58CDE',
          '#60A5FA',
        ],
        'fill-opacity': [
          'case',
          ['boolean', ['feature-state', 'hover'], false],
          0.25,
          0.08,
        ],
      },
    })

    // Outline: solid (not dashed — dashes read as "tentative"). Lighter
    // blue-400 so it sits comfortably on green/brown aerial without
    // tinting the whole scene cyan.
    map.addLayer({
      id: 'neighbor-polygon-line',
      type: 'line',
      source: 'neighbor-parcels',
      paint: {
        'line-color': '#60A5FA',
        'line-width': 1.5,
        'line-opacity': 0.85,
      },
    })

    // Always-on owner + acres label. MapLibre auto-places the label at
    // the polygon's pole-of-inaccessibility (most-interior point), which
    // beats the geometric centroid for L- and U-shaped parcels.
    // `text-allow-overlap: false` lets MapLibre drop labels that would
    // collide so the map stays readable when zoomed out. Min zoom 11 so
    // we don't paint a wall of names at the lowest zoom levels.
    map.addLayer({
      id: 'neighbor-polygon-label',
      type: 'symbol',
      source: 'neighbor-parcels',
      minzoom: 11,
      layout: {
        visibility: labelLayerVisibility(labelsOnRef.current),
        // Two-line owner + acres label, explicitly composed via `format`.
        // The acres section drops out (zero-length string) when no acreage
        // came back from Regrid — single-line owner only in that case. The
        // acres line renders at 0.85× scale so the owner stays the visual
        // anchor. Empty-string `format` sections render nothing, including
        // the leading newline.
        'text-field': [
          'format',
          ['get', 'owner'], { 'font-scale': 1.0 },
          [
            'case',
            ['>', ['length', ['coalesce', ['get', 'acres_str'], '']], 0],
            ['concat', '\n', ['get', 'acres_str']],
            '',
          ],
          { 'font-scale': 0.85 },
        ],
        'text-font': ['Open Sans Regular'],
        'text-size': [
          'interpolate', ['linear'], ['zoom'],
          11, 10,
          14, 12,
          17, 14,
        ],
        'text-anchor': 'center',
        'text-justify': 'center',
        // 16 fits "Sold: 10/16/2012" on ONE line. It used to read
        // "Sale Date: 10/16/2012" at max-width 9, which wrapped mid-date to
        // "10/" + "16/2012" (owner, 2026-08-24). Widening to 24 fixed the wrap
        // but made owner names far too wide, so the LABEL was shortened instead
        // and the width raised only as far as the shorter string needs.
        // "Sold:" also matches what both mobile maps already say.
        'text-max-width': 16,
        'text-line-height': 1.15,
        'text-allow-overlap': false,
        'text-ignore-placement': false,
        'text-padding': 2,
      },
      paint: {
        'text-color': '#ffffff',
        'text-halo-color': 'rgba(0,0,0,0.85)',
        'text-halo-width': 1.4,
        'text-halo-blur': 0.4,
      },
    })

    // Hover popup for neighbor parcels
    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      className: 'neighbor-popup',
    })

    const onMouseMove = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
      if (mapInteractionSuspendedRef.current) return
      if (!e.features?.length) return
      const props = e.features[0].properties
      map.getCanvas().style.cursor = 'pointer'
      // Owner 12/1: Regrid is not mentioned anywhere a user can see.
      const attribution = ''
      // Popup content: owner, acres, plus county and township when
      // available (nice-to-have — they often won't be populated for
      // parcels coming from local cache rather than a live Regrid call).
      const rows: string[] = []
      if (props.acres) rows.push(`<div style="color:#6b7280;">${fmtAcres(props.acres)} ac</div>`)
      if (props.county) {
        const cs = `${props.county} County${props.state ? `, ${props.state}` : ''}`
        rows.push(`<div style="color:#6b7280;">${cs}</div>`)
      }
      if (props.township) {
        const tw = /township/i.test(props.township) ? props.township : `${props.township} Township`
        rows.push(`<div style="color:#6b7280;">${tw}</div>`)
      }

      popup
        .setLngLat(e.lngLat)
        .setHTML(`
          <div style="font-size:12px;color:#111;background:#fff;padding:10px 14px;border-radius:10px;min-width:160px;max-width:240px;box-shadow:0 4px 12px rgba(0,0,0,0.15);">
            <div style="font-weight:600;margin-bottom:4px;">${props.owner}</div>
            ${rows.join('')}
            ${attribution}
          </div>
        `)
        .addTo(map)
    }

    const onMouseLeave = () => {
      if (mapInteractionSuspendedRef.current) return
      map.getCanvas().style.cursor = ''
      popup.remove()
    }

    map.on('mousemove', 'neighbor-polygon-fill', onMouseMove)
    map.on('mouseleave', 'neighbor-polygon-fill', onMouseLeave)

    return () => {
      map.off('mousemove', 'neighbor-polygon-fill', onMouseMove)
      map.off('mouseleave', 'neighbor-polygon-fill', onMouseLeave)
      popup.remove()
    }
  }, [mapLoaded, neighborParcels])

  // ─────────────────────────────────────────────────────────────────
  // Admin parcel overlay — vector tiles via pmtiles.
  //
  // For each state that has a .pmtiles archive on the tile server we
  // add a vector source + 3 layers (fill / line / owner+acres label).
  // MapLibre + the pmtiles JS library handle everything else: the
  // browser fetches just the tiles in view via HTTP range requests,
  // caches them, and renders. No fetch loop, no GeoJSON, no flash.
  //
  // We register the pmtiles protocol once per page (via a module-level
  // ref) since maplibregl.addProtocol is global. Re-registering would
  // throw.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    if (!isAdmin || !adminParcelOverlay) return
    if (adminParcelStates.length === 0) return

    // Register pmtiles protocol once. Stash on window so a remount
    // after a hot-reload doesn't try to re-register and throw.
    const w = window as any
    if (!w.__ggPmtilesRegistered) {
      maplibregl.addProtocol('pmtiles', new PMTilesProtocol().tile as any)
      w.__ggPmtilesRegistered = true
    }

    const sourceIds: string[] = []
    const layerIds: string[] = []
    const popup = new maplibregl.Popup({
      closeButton: false, closeOnClick: false, className: 'neighbor-popup',
    })
    let hoveredKey: string | null = null  // 'WI:1234' style, source+id

    for (const st of adminParcelStates) {
      const sourceId = `admin-parcels-${st}`
      const fillId = `admin-parcel-fill-${st}`
      const lineId = `admin-parcel-line-${st}`
      const labelId = `admin-parcel-label-${st}`

      map.addSource(sourceId, {
        type: 'vector',
        url: `pmtiles://${TILES_BASE_URL}/tiles/${st}.pmtiles`,
        promoteId: { parcels: 'id' },
      } as any)
      sourceIds.push(sourceId)

      map.addLayer({
        id: fillId,
        type: 'fill',
        source: sourceId,
        'source-layer': 'parcels',
        minzoom: ADMIN_PARCEL_MIN_ZOOM,
        // Staff parcel overlay follows Show Parcels too (owner 12/24).
        layout: { visibility: parcelsShownRef.current ? 'visible' : 'none' },
        paint: {
          'fill-color': '#EC4899',  // brand pink-500
          'fill-opacity': [
            'case',
            ['boolean', ['feature-state', 'hover'], false],
            0.22,
            0.06,
          ],
        },
      })
      layerIds.push(fillId)

      map.addLayer({
        id: lineId,
        type: 'line',
        source: sourceId,
        'source-layer': 'parcels',
        minzoom: ADMIN_PARCEL_MIN_ZOOM,
        layout: { visibility: parcelsShownRef.current ? 'visible' : 'none' },
        paint: {
          'line-color': '#000000',
          'line-width': 2.2,
          'line-opacity': 0.85,
        },
      })
      layerIds.push(lineId)

      map.addLayer({
        id: labelId,
        type: 'symbol',
        source: sourceId,
        'source-layer': 'parcels',
        minzoom: ADMIN_PARCEL_MIN_ZOOM,
        layout: {
          visibility: labelLayerVisibility(labelsOnRef.current, parcelsShownRef.current),
          'text-field': [
            'format',
            // Owner name (bold, full size). Parcels without an
            // owner_name in state_parcels fall back to "Coming Soon"
            // so the label communicates "we know about this parcel,
            // we just don't have the owner yet" instead of an empty
            // tile.
            ['coalesce', ['get', 'owner'], 'Coming Soon'], {
              'font-scale': 1.0,
              'text-font': ['literal', ['Open Sans Bold']],
            },
            // Acres on its own line below the owner. Always shown
            // when present (matches user expectation: "I want acres
            // to show directly on the map under the owner name").
            [
              'case',
              ['has', 'acres'],
              [
                'concat',
                '\n',
                ['concat', ['number-format', ['get', 'acres'], { 'min-fraction-digits': 1, 'max-fraction-digits': 1 }], ' ac'],
              ],
              '',
            ],
            { 'font-scale': 0.85 },
          ],
          'text-font': ['Open Sans Regular'],
          'text-size': [
            'interpolate', ['linear'], ['zoom'],
            13, 10,
            15, 12,
            17, 14,
          ],
          'text-anchor': 'center',
          'text-justify': 'center',
          'text-max-width': 9,
          'text-line-height': 1.15,
          'text-allow-overlap': false,
          'text-ignore-placement': false,
          'text-padding': 2,
        },
        paint: {
          'text-color': '#ffffff',
          'text-halo-color': 'rgba(0,0,0,0.85)',
          'text-halo-width': 1.4,
          'text-halo-blur': 0.4,
        },
      })
      layerIds.push(labelId)
    }

    // Hover handlers — bind to every state's fill layer at once.
    // The popup always shows when a feature is under the cursor; the
    // hover-color fill only kicks in when the feature has an id we
    // can target with setFeatureState. (MVT features sometimes come
    // through without an id — promoteId on the source helps but isn't
    // a guarantee, so we treat hover-color as best-effort.)
    const onMove = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
      if (mapInteractionSuspendedRef.current) return
      if (!e.features?.length) return
      const f = e.features[0]
      const props: any = f.properties || {}
      const fid = (f as any).id
      const sid = (f as any).source as string | undefined
      map.getCanvas().style.cursor = 'pointer'

      // Hover fill color (best-effort — only works when fid + sid are
      // both available and stable across pans).
      if (sid && fid != null) {
        const key = `${sid}:${fid}`
        if (hoveredKey && hoveredKey !== key) {
          const [prevSid, prevIdStr] = hoveredKey.split(':')
          map.setFeatureState(
            { source: prevSid, sourceLayer: 'parcels', id: prevIdStr },
            { hover: false },
          )
        }
        hoveredKey = key
        map.setFeatureState(
          { source: sid, sourceLayer: 'parcels', id: fid },
          { hover: true },
        )
      }

      // Popup: owner, acres, plus county and township when available.
      // No owner_2 or PID — those add noise. County/township are
      // nice-to-haves: render only if the tile actually carries them.
      const owner = props.owner || 'Coming Soon'
      const rows: string[] = []
      if (props.acres != null) rows.push(`<div style="color:#6b7280;">${formatAcres(Number(props.acres))} ac</div>`)
      if (props.county) {
        const cs = `${props.county} County${props.state ? `, ${props.state}` : ''}`
        rows.push(`<div style="color:#6b7280;">${cs}</div>`)
      }
      if (props.township) {
        const tw = /township/i.test(props.township) ? props.township : `${props.township} Township`
        rows.push(`<div style="color:#6b7280;">${tw}</div>`)
      }

      popup
        .setLngLat(e.lngLat)
        .setHTML(`
          <div style="font-size:12px;color:#111;background:#fff;padding:10px 14px;border-radius:10px;min-width:160px;max-width:260px;box-shadow:0 4px 12px rgba(0,0,0,0.15);">
            <div style="font-weight:600;margin-bottom:4px;">${owner}</div>
            ${rows.join('')}
          </div>
        `)
        .addTo(map)
    }
    const onLeave = () => {
      if (mapInteractionSuspendedRef.current) return
      map.getCanvas().style.cursor = ''
      if (hoveredKey) {
        const [prevSid, prevIdStr] = hoveredKey.split(':')
        map.setFeatureState(
          { source: prevSid, sourceLayer: 'parcels', id: prevIdStr },
          { hover: false },
        )
        hoveredKey = null
      }
      popup.remove()
    }
    const fillLayerIds = adminParcelStates.map(s => `admin-parcel-fill-${s}`)
    for (const id of fillLayerIds) {
      map.on('mousemove', id, onMove)
      map.on('mouseleave', id, onLeave)
    }

    return () => {
      // Cleanup is best-effort. If the map is mid-teardown, getLayer
      // dereferences a now-undefined .style and throws — bubbling that
      // up unmounts the whole route tree and shows Next.js's red error
      // page. Wrap in try/catch + an early style check.
      try {
        if (!map.getStyle()) return
        for (const id of fillLayerIds) {
          map.off('mousemove', id, onMove)
          map.off('mouseleave', id, onLeave)
        }
        popup.remove()
        for (const id of layerIds) {
          if (map.getLayer(id)) map.removeLayer(id)
        }
        for (const id of sourceIds) {
          if (map.getSource(id)) map.removeSource(id)
        }
      } catch (err) {
        // map already torn down — nothing to clean up.
      }
    }
  }, [mapLoaded, isAdmin, adminParcelOverlay, adminParcelStates, TILES_BASE_URL])

  // ─────────────────────────────────────────────────────────────────
  // Regrid nationwide parcels — vector tiles from tiles.regrid.com.
  //
  // Replaces the per-state pmtiles overlay for all logged-in users:
  // boundaries render at zoom >= REGRID_MIN_ZOOM; owner/acres/$/date
  // text labels stay gated higher at REGRID_LABEL_MIN_ZOOM so dense
  // text doesn't clutter the map at browse zoom. Clicking a parcel
  // pops a panel with the full Premium Schema record from our
  // /api/regrid/parcel cache.
  //
  // Cost-shape:
  //  - Vector tiles: cheap (~$0.00075 each pre-paid), MapLibre caches
  //    them client-side so panning is mostly free.
  //  - Record fetches on click: expensive (~$0.1125 each pre-paid) —
  //    handled by the backend cache so repeat clicks within 30 days
  //    are free.
  //
  // The tile URL template (with token baked in) comes from the
  // /api/regrid/config endpoint; we fetch it on map mount so the
  // token never appears in the frontend bundle.
  // ─────────────────────────────────────────────────────────────────
  // Map Phase 3 (2026-07-02): lowered 12 → 11 for parity with mobile —
  // Regrid serves NO tiles below z11 (verified against their CDN), so
  // 12 was one zoom level of pure dead air where the source was
  // "active" but every tile request came back empty. z9-10 (below
  // Regrid's real floor) is now covered by a SEPARATE durable-table
  // dot layer (see PARCEL_SALE_DOT_DURABLE_LAYER below) instead of
  // trying to push the Regrid source itself down to z9.
  const REGRID_MIN_ZOOM = 11
  // Label sub-layers. OWNER, 2026-07-31, in two rounds:
  //   - at 14 for everything: "a little too far in"
  //   - tried 11 (matching mobile explore, which runs the owner name
  //     alongside the boundaries): "that zoom level is too far out now"
  //   - settled on 12 (owner's call, after seeing 13 deployed).
  //
  // So: an owner-name-only layer covers 12 -> 14, and the full four-part
  // label (owner + acres + $/ac + sale date) takes over at 14. maxzoom on
  // the owner layer equals the combined layer's minzoom, so the handoff is
  // exact and the name is never drawn twice.
  //
  // NOTE this is deliberately NOT mobile-identical: mobile explore starts
  // its owner label at REGRID_MIN_ZOOM (11). The owner reviewed both and
  // chose 11 on mobile / 12 on web — a phone viewport holds far fewer
  // parcels at a given zoom, so the same number reads as much denser on a
  // desktop map. Don't "fix" this to match without asking.
  const REGRID_LABEL_MIN_ZOOM = 14
  const REGRID_OWNER_LABEL_MIN_ZOOM = 12
  const [placesSearch, setPlacesSearch] = useState(false) // the Places search box (server's say)
  const [regridConfig, setRegridConfig] = useState<{
    tile_url_template: string
    // Custom-source tiles name their MVT layer with the source UUID;
    // default tile uses 'parcels'. Optional so older backend responses
    // (without this field) still type-check.
    source_layer?: string
    is_sandbox: boolean
    has_token: boolean
    attribution: string
    // State-plan gate (basic_state / premium_state subscribers).
    // unlimited=true → no filter; otherwise show only parcels whose
    // path starts with /us/<abbrev>/ for one of these.
    unlimited?: boolean
    subscribed_state_abbrevs?: string[]
    // Registry-gated map filters (step 3, 2026-08-15): states where
    // GET /api/map/parcel-sale-dots + the county-count endpoint actually
    // understand pct_tillable_min/max, land_types, and soil_rating_min/max
    // (backend teaches these params state-by-state as the parcel soil/
    // land-type backfill lands, not all-at-once nationwide). Drives
    // parcelDataScope below — when the applied state filter resolves to
    // exactly one state in this list, the % Tillable / soil-rating /
    // land-type map controls unhide by default. (Since 2026-11-17 the soil
    // / tillable / $-per-soil-point PARAMS are sent in every scope — see
    // src/lib/mapFilterParams.ts; this list only gates dots + defaults.) Absent
    // or empty on older backend responses → no state is ever in scope,
    // same fail-closed default as unlimited/subscribed_state_abbrevs above.
    parcel_data_states?: string[]
    // Pre-built per-state parcel archives (STATE_TILES_CONTRACT.md §3).
    // Present → one source per state (src/lib/parcelSources.ts); absent →
    // the legacy single source, exactly as before.
    state_tiles?: StateTilesConfig | null
  } | null>(null)
  regridConfigRef.current = regridConfig
  // Newest config fetched (fresh state-tile tokens). A token refresh only
  // swaps tile URLs in place (setTiles) — it does NOT go through
  // setRegridConfig, so the parcel layers never tear down mid-session.
  const latestRegridConfigRef = useRef<typeof regridConfig>(null)

  // Memoized MapLibre filter expression for the state-plan gate.
  // null = unlimited (no filter applied). The tile carries
  // `path` = "/us/<state>/<county>/..." in lowercase; slice(4,6)
  // yields the 2-letter state.
  // A user with every state (staff, firms, a nationwide plan: allowedStates
  // null from /me) is never dimmed, even when the tile config came from a
  // host that has not flipped the nationwide switch yet (CONTRACT §1: both
  // answers are valid while hosts disagree).
  const regridStateFilter = useMemo<any | null>(() => {
    if (allowedStates == null) return null
    if (!regridConfig || regridConfig.unlimited) return null
    const states = (regridConfig.subscribed_state_abbrevs || []).map((s) => s.toLowerCase())
    if (states.length === 0) return null
    return ['in', ['slice', ['get', 'path'], 4, 6], ['literal', states]]
  }, [regridConfig, allowedStates])

  // Plain-JS mirror of regridStateFilter's ['slice',['get','path'],4,6]
  // membership test — click handlers on the Regrid fill/dot layers use
  // this (not the MapLibre expression) to no-op a click on a dimmed
  // out-of-state feature (spec §1's follow-through note, §6): those
  // layers no longer hard-`filter` those features out, so a click still
  // fires and must be rejected here instead of opening LandDetailPanel
  // for land the subscription doesn't cover.
  const isRegridPropsInAllowedState = (props: any): boolean => {
    if (allowedStates == null) return true
    if (!regridConfig || regridConfig.unlimited) return true
    const states = regridConfig.subscribed_state_abbrevs
    if (!states || states.length === 0) return true
    const path = String(props?.path || '')
    const seg = path.slice(4, 6).toLowerCase()
    return states.some((s) => s.toLowerCase() === seg)
  }

  // Registry-gated map filters (step 3, 2026-08-15): resolved from the
  // DRAFT `filters.stateFilter` (not appliedFilters) — same convention the
  // SOIL_FILTER_ENABLED range-filter condition below already uses — so the
  // % Tillable / soil-rating / land-type controls unhide the instant the
  // user picks a registry state in the panel, before they hit Apply. Fetch
  // call sites (buildFilterParams, shouldHideParcelDotsForFilters) each
  // resolve their OWN scope from whichever FilterState (appliedFilters /
  // filtersRef) actually drives that fetch — see resolveParcelDataScope.
  const parcelDataScope = useMemo(
    () => resolveParcelDataScope(filters.stateFilter, regridConfig?.parcel_data_states),
    [filters.stateFilter, regridConfig]
  )
  // Range rows for soil / tillable / $ per soil point in the filter panel —
  // see parcelDataControls in src/lib/mapFilterParams.ts.
  const panelParcelControls = parcelDataControls(filters, appliedFilters, parcelDataScope, {
    soil: SOIL_FILTER_ENABLED, tillable: TILLABLE_FILTER_ENABLED,
  })

  useEffect(() => {
    let cancelled = false
    let refreshTimer: ReturnType<typeof setTimeout> | null = null
    let refreshAtMs: number | null = null
    const schedule = (data: any) => {
      if (refreshTimer) clearTimeout(refreshTimer)
      refreshTimer = null
      // State-tile tokens last 24 h — re-fetch before expires_at.
      const delay = parcelConfigRefreshDelayMs(data)
      if (delay == null) { refreshAtMs = null; return }
      refreshAtMs = Date.now() + delay
      refreshTimer = setTimeout(() => { void fetchConfig() }, delay)
    }
    const fetchConfig = async () => {
      try {
        // header_auth=1 → backend returns a clean tile_url_template with
        // no embedded ?t= token; auth is sent via Authorization header in
        // transformRequest instead. Accept as long as tile_url_template is
        // present — has_token will be false in this mode.
        const res = await fetchWithAuth(`${API_URL}/api/regrid/config?header_auth=1`)
        if (!res.ok) { if (!cancelled && refreshAtMs != null) refreshTimer = setTimeout(() => { void fetchConfig() }, 60_000); return }
        const data = await res.json()
        if (!cancelled) setPlacesSearch(placesSearchOn(data))
        if (!cancelled && data?.tile_url_template) {
          const prev = latestRegridConfigRef.current
          latestRegridConfigRef.current = data
          schedule(data)
          // Same states, new tokens → swap the tile URLs in place.
          const map = mapRef.current
          if (prev && map && refreshParcelSourceTiles(map, prev, data)) return
          setRegridConfig(data)
          // Mirror into the early-declared state too — see
          // parcelDataStates' declaration up near `filters` for why.
          setParcelDataStates(data?.parcel_data_states)
        }
      } catch {
        // Silent — Regrid is enrichment. The map still works without it.
      }
    }
    // A laptop asleep past the refresh time: the timer fires late, so
    // re-fetch as soon as the tab is visible again.
    const onVisible = () => {
      if (document.visibilityState === 'visible' && refreshAtMs != null && Date.now() >= refreshAtMs) void fetchConfig()
    }
    document.addEventListener('visibilitychange', onVisible)
    fetchConfig()
    return () => {
      cancelled = true
      if (refreshTimer) clearTimeout(refreshTimer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  // Overlay tile config (soils/csb/nccpi/fsa/precip bootstrap) — mirrors
  // the regridConfig fetch above. entitled=false (non-premium/basic_state
  // callers) still returns 200 with an empty tiles object, so the
  // "Annual Precipitation" row simply never renders rather than the map
  // erroring — same fail-quiet posture as the Regrid fetch's catch below.
  useEffect(() => {
    let cancelled = false
    const fetchOverlayConfig = async () => {
      try {
        const res = await fetchWithAuth(`${API_URL}/api/tiles/overlay-config`)
        if (!res.ok) return
        const data = await res.json()
        if (!cancelled) setOverlayConfig(data)
      } catch {
        // Silent — precipitation is enrichment, not required for the map.
      }
    }
    fetchOverlayConfig()
    return () => { cancelled = true }
  }, [])

  // Register the Regrid source + layers when both the map and the
  // config are ready. Tear down on unmount.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded || !regridConfig?.tile_url_template) return

    // One source per subscribed state when the config carries state_tiles
    // (pre-built archives, owner 11/22); else the legacy single
    // 'regrid-parcels' source exactly as before. Same layers per source —
    // see src/lib/parcelSources.ts.
    const specs = parcelSourceSpecs(latestRegridConfigRef.current ?? regridConfig, {
      legacyMinzoom: REGRID_MIN_ZOOM,
      // Source maxzoom 14 (legacy): MapLibre over-zooms (reuses) z=14 tiles
      // for zooms 15-21. State archives go to 15 (config maxzoom).
      legacyMaxzoom: 14,
      legacyLabelLayer: PARCEL_LABEL_POINT_LAYER,
    })
    if (!specs.length) return
    // Already mounted (HMR / duplicate run) — nothing to add.
    if (specs.every((sp) => map.getLayer(parcelLayerId(sp, 'fill')))) return

    // Custom Regrid sources name their internal MVT layer after the
    // source UUID (not 'parcels' like the default endpoint). Backend
    // ships the actual name in regridConfig.source_layer; fall back
    // to 'parcels' for the legacy default tile path.
    const sourceLayer = specs[0].sourceLayer
    const FILL_LAYERS = specs.map((sp) => parcelLayerId(sp, 'fill'))

    // `path` is the feature identity used for hover (task #24) — promoted on
    // both the polygon layer and gg_label_points (owner 11/21: ONE point per
    // parcel, labels and sale dots draw from it). Required attribution per
    // Schedule A §7.
    for (const sp of specs) {
      const existing: any = map.getSource(sp.id)
      // A source can outlive its layers when another effect's layer (sale
      // dots) still read it at cleanup time — reuse it, with fresh tiles.
      if (existing) { try { existing.setTiles?.(sp.source.tiles) } catch {/* torn down */} }
      else map.addSource(sp.id, sp.source as any)
    }

    // Insert Regrid BELOW the existing tract polygons (the auction /
    // sold listings) so those remain visually on top — per product
    // requirement. If the tract-polygon layer isn't present yet (it
    // mounts lazily when bounds tracts arrive), we fall back to
    // appending at the top of the stack and it'll get the right order
    // on the next re-render of either effect.
    const beforeId = map.getLayer('tract-polygon-fill') ? 'tract-polygon-fill' : undefined

    // Fill: nearly-invisible, exists purely so clicks register on the
    // parcel polygon. State_parcels uses pink @ 6%; we'll match.
    //
    // State-gate DIMMING, not filtering (spec §1, owner 2026-09-15 item
    // 18): a restricted user (regridStateFilter non-null) used to have
    // out-of-state parcels hard-`filter`ed out entirely. Now they stay
    // rendered, just paint-dimmed near-invisible — the source is
    // nationwide, so "outside" data already exists client-side, it was
    // only ever hidden. Unlimited users (regridStateFilter null, no
    // restriction) keep the exact old expressions, unchanged.
    for (const sp of specs) if (!map.getLayer(parcelLayerId(sp, 'fill'))) map.addLayer({
      id: parcelLayerId(sp, 'fill'),
      type: 'fill',
      source: sp.id,
      'source-layer': sp.sourceLayer,
      minzoom: REGRID_MIN_ZOOM,
      // Show Parcels (owner 12/24): the switch's state when the layer is made.
      layout: { visibility: parcelsShownRef.current ? 'visible' : 'none' },
      paint: {
        'fill-color': '#EC4899',
        // Owner 12/21: no fill change on hover any more — the white
        // outline below shows the hovered parcel (src/lib/parcelHover.ts).
        'fill-opacity': regridStateFilter
          ? ['case', regridStateFilter, PARCEL_FILL_OPACITY, 0.02]
          : PARCEL_FILL_OPACITY,
      },
    }, beforeId)

    // Boundary lines — match the state_parcel look exactly: solid
    // black, slightly thicker than 1px so they read at all zooms.
    for (const sp of specs) if (!map.getLayer(parcelLayerId(sp, 'line'))) map.addLayer({
      id: parcelLayerId(sp, 'line'),
      type: 'line',
      source: sp.id,
      'source-layer': sp.sourceLayer,
      minzoom: REGRID_MIN_ZOOM,
      layout: { visibility: parcelsShownRef.current ? 'visible' : 'none' },
      paint: {
        'line-color': '#000000',
        // 2.2 px; the hovered parcel's widens into the dark edge of the
        // white hover outline (owner 12/21, src/lib/parcelHover.ts).
        'line-width': parcelLineWidthExpr(),
        // Dimmed, not hidden, out-of-state (see FILL_LAYER's comment above).
        'line-opacity': regridStateFilter ? ['case', regridStateFilter, 0.85, 0.12] : 0.85,
      },
    }, beforeId)

    // Hover outline (owner 12/21): white, drawn over the boundary lines,
    // invisible except under the hovered parcel (feature-state, so a hover
    // is one setFeatureState — no tile fetch, no re-layout).
    for (const sp of specs) if (!map.getLayer(parcelLayerId(sp, 'hover'))) map.addLayer({
      id: parcelLayerId(sp, 'hover'),
      type: 'line',
      source: sp.id,
      'source-layer': sp.sourceLayer,
      minzoom: REGRID_MIN_ZOOM,
      layout: { ...PARCEL_HOVER_LINE_LAYOUT, visibility: parcelsShownRef.current ? 'visible' : 'none' },
      paint: parcelHoverLinePaint(),
    }, beforeId)

    // Owner + acres label — bound DIRECTLY to the Regrid vector tile
    // source. Multi-tile parcels will get N labels (one per clipped
    // piece), which is the trade-off for reliable rendering. The
    // earlier dedup-via-GeoJSON-source approach kept silently
    // dropping labels in prod and we've spent too long on it; one
    // working label per piece beats zero labels everywhere.
    for (const sp of specs) if (!map.getLayer(parcelLayerId(sp, 'label'))) map.addLayer({
      id: parcelLayerId(sp, 'label'),
      type: 'symbol',
      source: sp.id,
      'source-layer': sp.labelLayer,
      minzoom: REGRID_OWNER_LABEL_MIN_ZOOM,
      layout: {
        // "Show labels" switch (owner 12/21) AND Show Parcels (owner 12/24).
        visibility: labelLayerVisibility(labelsOnRef.current, parcelsShownRef.current),
        // Four segments: owner (bold) → acres → $/acre → sale date.
        // Total sale price was removed 2026-05-26 — the per-acre
        // figure is what buyers compare on. Each conditional segment
        // evaluates to '' when its underlying property is missing so
        // a parcel without sale data shows just owner + acres.
        // All non-owner rows are 1.0 scale (bumped from 0.85) so the
        // numbers are legible at browse zoom.
        // Acres / $ per acre (or total price) / sale date: the server's
        // gg_label_* strings, printed as sent (src/lib/parcelLabel.ts).
        // Show Sales off (owner 12/26): owner + acres only, no last sale.
        'text-field': parcelLabelTextField('Sold: ', salesShownRef.current),
        // Tiny lots only get the room bigger parcels leave (12/29).
        'symbol-sort-key': parcelLabelSortKey(),
        'text-font': ['Open Sans Regular'],
        'text-size': [
          'interpolate', ['linear'], ['zoom'],
          14, 10,
          16, 12,
          18, 14,
        ],
        // Label sits AT the parcel's geometric centroid — the point
        // feature we emit per-uuid is already the area-weighted
        // centroid of all the parcel's clipped pieces, so anchor at
        // center with no offset.
        'text-anchor': 'center',
        'text-justify': 'center',
        'text-max-width': 9,
        'text-line-height': 1.15,
        // Regrid labels MUST NOT overlap each other — at low zoom
        // the map otherwise turns into a wall of white text. With
        // allow-overlap=false MapLibre drops the labels that would
        // collide; as the user zooms in, more parcels gain enough
        // space and the dropped labels reappear. ignore-placement=
        // false means Regrid labels also reserve their footprint
        // so the soil-rating labels (which are set to
        // text-ignore-placement=true below) can't overdraw them.
        'text-allow-overlap': false,
        'text-ignore-placement': false,
        'text-padding': 4,
      },
      paint: {
        'text-color': '#ffffff',
        'text-halo-color': 'rgba(0,0,0,0.85)',
        'text-halo-width': 1.4,
        'text-halo-blur': 0.4,
        // Comp-map coincident-dot collapse: a parcel whose sale dot sits
        // inside a GG tract's polygon has its owner/acres/$-acre/date
        // label folded into that tract's click panel instead (see
        // recomputeCoincidentDeeds above — reads owner/path straight off
        // this SAME tile source's rendered features, synchronously). We
        // can't FILTER this layer by ll_uuid — confirmed unreliable on
        // custom Regrid tile features (see the promoteId comment in this
        // same effect, which hit the identical wall for hover-
        // highlighting and switched to `path`) — so suppression is
        // feature-state driven instead, keyed on the same `path` id
        // promoteId already uses.
        // The label's placement footprint is still reserved even at
        // opacity 0 (allow-overlap/ignore-placement stay false above),
        // which is an accepted trade-off: the tract's own pink polygon
        // already visually dominates that spot, so it's very unlikely to
        // be the label that would've won the space anyway.
        // Dimmed (not hidden) out-of-state, same state-gate treatment as
        // FILL_LAYER/LINE_LAYER above — dotSuppressed still wins outright
        // (0) since that's an unrelated coincident-dot rule, not the
        // state gate.
        'text-opacity': regridStateFilter ? [
          'case',
          ['boolean', ['feature-state', 'dotSuppressed'], false], 0,
          regridStateFilter, 1,
          0.15,
        ] : [
          'case',
          ['boolean', ['feature-state', 'dotSuppressed'], false], 0,
          1,
        ],
      },
    }, beforeId)
    // SINGLE LABEL LAYER (owner ruling 2026-08-06). There used to be a
    // second, owner-ONLY layer covering z13-14, with this combined layer
    // (owner + acres + $/ac + sale date) only starting at 14 — added
    // 2026-07-31 in "Parcel owner labels: z13, not z11".
    //
    // Owner: "The old version always showed owner name, acres, sale date,
    // and sale price. There was no zoom level that only showed the owner
    // name previously." Crossing z14 also meant tearing down one symbol
    // layer and laying out another over thousands of parcels, which is
    // work landing at exactly the zoom people work at.
    //
    // One layer, full text, from REGRID_OWNER_LABEL_MIN_ZOOM up. No
    // handoff, and the label never changes shape as you zoom.

    // Push tract polygons to the TOP of the layer stack — if Regrid
    // arrived after tract-polygon-* mounted, beforeId above missed
    // and Regrid landed on top. moveLayer (no second arg) lifts the
    // tract layers above everything.
    if (map.getLayer('tract-polygon-fill')) map.moveLayer('tract-polygon-fill')
    if (map.getLayer('tract-polygon-line')) map.moveLayer('tract-polygon-line')
    // Keep native marker layers above the polygons we just lifted.
    liftMarkerLayers(map)
    // Street names: above the parcel lines, below the parcel labels.
    placeStreetNames(map, parcelLayers(map, 'label'))

    // Parcel Spotlight veil bug fix (2026-08-15 regression), 2nd half — see
    // the matching comment on the veil's own layer-setup effect near the
    // bottom of this component for the full race explanation. That effect
    // now prefers 'regrid-parcels-line' as its beforeId when this effect
    // already won the race; this half covers the opposite ordering (veil
    // effect ran first, before regrid-parcels-line existed, so its
    // firstSymbolLayerId() fallback landed the veil above the basemap but
    // below every overlay/parcel fill added afterward). Once
    // regrid-parcels-line exists (guaranteed here), reposition the veil
    // group to sit directly below it — above every parcel/overlay fill
    // (matching the veil's own "ABOVE parcel/dot/tract fills" spec), below
    // the boundary lines/labels that must stay readable over the dim.
    // Idempotent and a safe no-op if the veil hasn't been created yet
    // (this effect won the race — the other half then lands it correctly).
    //
    // Self-healing, staggered retries (2026-08-15, same regression): a
    // single synchronous correction here — even deferred one rAF — was
    // measured to NOT reliably stick. Initial mount fires a dozen-plus
    // layer-creation effects (soils, nccpi, fsa, tract polygons, sale
    // dots, this one) back to back, and something in that burst keeps
    // re-landing above the veil after a single corrective pass. Retrying
    // the same idempotent moveLayer on a short staggered schedule (next
    // frame, then a few more times over ~3s) guarantees the LAST
    // correction wins once the mount burst has genuinely settled, without
    // having to prove exactly which later effect was the culprit. Each
    // pass is 4 cheap moveLayer calls — imperceptible even run several
    // times. try/catch + getStyle() guard covers the map having been
    // torn down before a later retry fires.
    const correctVeilPosition = () => {
      try {
        if (!map.getStyle()) return
        // Lowest parcel line layer (state sources add all fills, then all
        // lines, then all labels — so this sits above every parcel fill).
        const firstLine = parcelLayers(map, 'line')[0]
        if (firstLine) {
          for (const id of [VEIL_FILL_LAYER, SELECT_FILL_LAYER, SELECT_GLOW_LAYER, SELECT_LINE_LAYER]) {
            if (map.getLayer(id)) map.moveLayer(id, firstLine)
          }
        }
      } catch {/* map torn down between schedule and fire */}
    }
    requestAnimationFrame(correctVeilPosition)
    for (const delay of [100, 300, 800, 1500, 3000]) {
      setTimeout(correctVeilPosition, delay)
    }

    // Hover highlight — track which feature is under the cursor so
    // the fill brightens on hover. `path` promotion above (NOT ll_uuid,
    // which custom Regrid tiles never populate on tile features) means
    // setFeatureState targets the parcel reliably even across tiles.
    // hoveredParcelPathRef (component-level, not a local var) so Parcel
    // Spotlight's activation effect can clear a stuck hover highlight the
    // instant a selection opens — see that effect near the bottom of the
    // component.
    const onMove = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
      if (mapInteractionSuspendedRef.current) return
      if (!e.features?.length) return
      map.getCanvas().style.cursor = 'pointer'
      // Parcel Spotlight active: the pink selection layers replace this
      // highlight, so don't paint a second, competing one underneath them.
      if (parcelSelectionActiveRef.current) return
      const newPath = (e.features[0].properties as any)?.path as string | undefined
      if (!newPath || newPath === hoveredParcelPathRef.current) return
      if (hoveredParcelPathRef.current) {
        setParcelFeatureState(map, hoveredParcelPathRef.current, [sourceLayer], { hover: false })
      }
      hoveredParcelPathRef.current = newPath
      setParcelFeatureState(map, newPath, [sourceLayer], { hover: true })
    }
    const onLeave = () => {
      if (mapInteractionSuspendedRef.current) return
      map.getCanvas().style.cursor = ''
      if (hoveredParcelPathRef.current) {
        setParcelFeatureState(map, hoveredParcelPathRef.current, [sourceLayer], { hover: false })
        hoveredParcelPathRef.current = null
      }
    }

    // Click — open the unified LandDetailPanel. Query all overlay layers
    // at the click point so the panel can show soil + crop data alongside
    // the parcel data without a competing anchored Popup.
    const onClick = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
      // Set Pin placement / Draw Area mode (2026-09-08): this click places
      // a pin or a draw-area dot instead — see mapInteractionSuspendedRef's
      // declaration for why every click handler in this file checks it
      // rather than relying on listener registration order.
      if (mapInteractionSuspendedRef.current) return
      const f = e.features?.[0]
      if (!f) return
      // If the click also landed on a top-of-stack pin, that layer's own
      // handler opens its popup. Don't ALSO open the detail panel or the
      // user gets two stacked cards.
      // A tract ALWAYS wins over the parcel underneath it: if the click also
      // landed on a tract pin OR a tract polygon, that layer's own handler opens
      // the tract details. Never open the parcel/land panel for land that has a
      // tract on top of it.
      // Sale dots outrank the parcel fill (see SALE_DOT_LAYERS): all three
      // sale-dot layers must be here, not just parcel-sale-pin-plus.
      const topPinLayers = [ELEVATOR_LAYER, ...SALE_DOT_LAYERS, 'tract-pin-circles', 'tract-polygon-fill']
      if (clickClaimedByLayers(map, e.point, topPinLayers) || placeAt(map, e.point)) return
      const parcelProps: any = f.properties || {}
      // State-gate click guard (spec §6): this fill layer no longer hard-
      // filters out-of-state parcels (see the paint-opacity dimming
      // above), so a click on a dimmed feature still fires here — treat
      // it the same as a disabled control, not a valid parcel click.
      if (!isRegridPropsInAllowedState(parcelProps)) return
      const ll_uuid = (parcelProps.ll_uuid as string | undefined) || null
      // Parcel Spotlight veil: this IS the tile-clipped geometry (see the
      // interface comment on LandDetailClickData.tileGeometry) — the only
      // click site where queryRenderedFeatures hands us the polygon
      // directly, since every other 'parcel'-source click is on a Point
      // (sale-dot) layer.
      const rawGeom = f.geometry as GeoJSON.Geometry | undefined
      const tileGeometry: GeoJSON.Polygon | GeoJSON.MultiPolygon | null =
        (rawGeom && (rawGeom.type === 'Polygon' || rawGeom.type === 'MultiPolygon')) ? rawGeom : null

      // Also query soil layers and CSB at the same point so the panel
      // gets point-specific soil type and crop history.
      // Per-state PMTiles layers: soils-full-fill-{ST} and explore-nccpi-fill-{ST}.
      const soilLayerIds = [
        'parcel-enrichment-ssurgo-soils-fill',
        ...SOIL_PMTILES_STATES.map(st => `soils-full-fill-${st}`),
        ...SOIL_PMTILES_STATES.map(st => `explore-nccpi-fill-${st}`),
      ].filter(id => map.getLayer(id))
      const csbLayerIds = ['csb-fields-fill'].filter(id => map.getLayer(id))

      let soilProps: Record<string, any> | null = null
      let csbProps: Record<string, any> | null = null
      try {
        if (soilLayerIds.length) {
          const soilFeats = map.queryRenderedFeatures(e.point, { layers: soilLayerIds })
          if (soilFeats.length) soilProps = soilFeats[0].properties || {}
        }
        if (csbLayerIds.length) {
          const csbFeats = map.queryRenderedFeatures(e.point, { layers: csbLayerIds })
          if (csbFeats.length) csbProps = csbFeats[0].properties || {}
        }
      } catch {/* layers torn down mid-click */}

      // One click, one panel (task #26): opening the parcel/land panel
      // must close any tract or comp popup left open from a previous click,
      // AND (portalMode) tell the parent to close its Tract Detail slide-out.
      setSelectedSale(null)
      onLandDetailOpen?.()
      setLandDetail({
        parcelProps,
        soilProps,
        csbProps,
        ll_uuid,
        // Bug fix 2026-07-15: custom Regrid tiles carry neither ll_uuid
        // nor a centroid on ordinary parcel-fill clicks — the raw click
        // point is the only reliable report target LandDetailPanel can
        // fall back to (fetchData's lat/lng lookup + the footer's
        // reportPoint gate).
        clickLng: e.lngLat.lng,
        clickLat: e.lngLat.lat,
        activeOverlay: baseOverlayRef.current,
        source: 'parcel',
        tileGeometry,
        startNote: noteArmedRef.current || undefined,
      })
    }

    // One listener over every state's fill layer (MapLibre accepts a list).
    map.on('mousemove', FILL_LAYERS, onMove)
    map.on('mouseleave', FILL_LAYERS, onLeave)
    parcelClickRef.current = onClick
    map.on('click', FILL_LAYERS, onClick)

    // NOTE: previously had a dedup pump that wrote one Point per
    // ll_uuid into a separate GeoJSON source so the label layer
    // would render only one label per parcel. After multiple bug
    // rounds where labels silently disappeared on prod, we abandoned
    // the dedup approach in favour of binding the label symbol
    // directly to the Regrid vector tile source above. Multi-tile
    // parcels now show one label per clipped piece — visible
    // duplicates on a few large parcels are the cost of reliable
    // rendering on every parcel.

    return () => {
      try {
        if (!map.getStyle()) return
        map.off('mousemove', FILL_LAYERS, onMove)
        map.off('mouseleave', FILL_LAYERS, onLeave)
        map.off('click', FILL_LAYERS, onClick)
        for (const sp of specs) {
          for (const kind of ['owner-label', 'label', 'hover', 'line', 'fill'] as const) {
            const id = parcelLayerId(sp, kind)
            if (map.getLayer(id)) map.removeLayer(id)
          }
        }
        // Layers on other effects (sale dots) read these sources; remove
        // the source only once nothing references it.
        const style = map.getStyle()
        for (const sp of specs) {
          const inUse = (style?.layers || []).some((l: any) => l.source === sp.id)
          if (!inUse && map.getSource(sp.id)) map.removeSource(sp.id)
        }
      } catch {
        // map already torn down
      }
    }
  }, [mapLoaded, regridConfig])

  // ─────────────────────────────────────────────────────────────────
  // Parcel-with-sale markers. One pink dot over every Regrid parcel in
  // the USA where the vector tile reports saleprice > 0. NO API calls —
  // we read straight off the same Regrid vector source we already loaded
  // for the parcel boundary layer. Coverage = every parcel in Regrid's
  // nationwide dataset.
  //
  // TWO visual modes on the SAME symbol layer:
  //   • Explore map (default): pink dot only, styled to match the Sold
  //     tract HTML pins (#f58cde, white ring).
  //   • Comparables mode (subjectTractId set): the pink dot + a white "+"
  //     overlaid on top, so admin can scan the area for comps.
  // The mode is driven off subjectTractId — same trigger the HTML tract
  // markers use to flip between labeled-pin and "+"-button form.
  // ─────────────────────────────────────────────────────────────────
  const PARCEL_SALE_PLUS_LAYER = 'parcel-sale-pin-plus'
  // Acreage floor: only parcels with a recorded sale AND >= 10 acres
  // (ll_gisacre, gisacre fallback) get a marker. Per user spec.
  const PARCEL_MIN_SALE_ACRES = 10
  // icon-size for the dot image (36px @ pixelRatio 2 = 18px base).
  // RESTORED 2026-07-26 (audit fix — see PARCEL_SALE_PLUS_LAYER's addLayer
  // below): a maplibre `circle` layer bound to this POLYGON source draws a
  // dot at every ring vertex of every parcel, not one dot per parcel. Only
  // a `symbol` layer with 'point' placement renders exactly one icon per
  // feature (at its point-on-surface), so the layer is back to type
  // 'symbol' and these icon-size constants are back in use.
  const PARCEL_DOT_ICON_SIZE = 0.78  // ≈14px — matches the 14px sold pin
  const PARCEL_COMP_ICON_SIZE = 1.2  // ≈22px — matches the comp "+" button
  // Re-enabled 2026-05-31. The original placement bug (pins landing on
  // neighboring parcels) came from a -42px text-translate that has since
  // been removed — the marker now sits AT the polygon centroid.
  //
  // DISABLED 2026-08-03 (owner bug report): this layer reads straight off
  // the live Regrid vector tile and its only filter is
  // buildRegridSaleDotFilter (saleprice/acreage/saledate/price — no
  // location fields at all) plus regridStateFilter (the subscription
  // state gate, not the user's county/state filter choice). Once zoomed
  // to REGRID_MIN_ZOOM (11) — exactly where Regrid's parcel boundary
  // lines start rendering — this layer took over from DURABLE_DOT_LAYER
  // (capped to maxzoom REGRID_MIN_ZOOM below) and showed pink dots for
  // EVERY county/state, ignoring an active county filter (e.g. McDonough
  // County, IL). Mobile hit the identical bug 2026-07-26 and fixed it the
  // next day by reverting to a single sale-dot layer — the durable one,
  // fed by /api/map/parcel-sale-dots with the same buildFilterParams the
  // tract fetch uses, uncapped (no maxzoom) — see ExploreMapView.js's
  // "THE ONLY sale-dot layer again" comment. Website never got that
  // revert. Porting it here: this flag now disables
  // PARCEL_SALE_PLUS_LAYER entirely (its mount/filter-sync/mode-sync
  // effects below all early-return on this flag), and DURABLE_DOT_LAYER /
  // DURABLE_DOT_PLUS_LAYER are uncapped again so they keep rendering
  // (filter-correct) above z11 instead of handing off to this layer.
  // ON as of 2026-08-06 (owner ruling). The dot now comes from the SAME
  // tile feature as the label, so "label shows a price and a date" and
  // "there is a dot" are the same fact — they cannot drift the way a
  // separate database table drifted from the tile. Disabled 2026-08-03
  // only because the filter was location-blind; see the location block in
  // buildRegridSaleDotFilter, which fixes exactly that.
  //
  // Below REGRID_MIN_ZOOM there are no tiles, so DURABLE_DOT_LAYER still
  // owns z9-11 off /api/map/parcel-sale-dots and is capped at
  // REGRID_MIN_ZOOM (see syncDurableDotLayers) so the two never
  // double-draw the same parcel.
  const REGRID_SALE_PINS_ENABLED = true

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded || !regridConfig?.tile_url_template) return
    if (!REGRID_SALE_PINS_ENABLED) return

    // Bulletproof the dot icon against style reloads. MapLibre clears all
    // addImage() images whenever the style reloads (basemap switch, etc.),
    // but this effect's deps don't re-fire on a style reload — so the
    // icon would silently go missing. On the explore map the marker is
    // icon-only, so a missing icon = NO dots at all (in comp mode the "+"
    // text still renders, which is why comp mode looked fine while
    // explore showed nothing). styleimagemissing re-creates the dot on
    // demand any time MapLibre asks for it.
    const onStyleImageMissing = (ev: { id: string }) => {
      if (ev.id === PARCEL_SALE_DOT_IMAGE) ensureParcelSaleDotImage(map)
      if (ev.id === PARCEL_SALE_DOT_SELECTED_IMAGE) ensureParcelSaleDotSelectedImage(map)
    }
    map.on('styleimagemissing', onStyleImageMissing)

    // The Regrid source itself is added by the layer-mount effect
    // above. We piggyback on it — but the source might not exist yet
    // (its effect runs on the same render). Wait one tick if missing.
    let timer: any = null
    // One sale-dot layer per parcel source (per-state archives, 11/22) —
    // same specs as the boundary-layer mount above.
    const specs = parcelSourceSpecs(latestRegridConfigRef.current ?? regridConfig, { legacyLabelLayer: PARCEL_LABEL_POINT_LAYER })
    const SALE_LAYERS = specs.map((sp) => parcelLayerId(sp, 'sale'))

    const mount = () => {
      if (!specs.length) return
      if (!specs.every((sp) => map.getSource(sp.id))) {
        timer = setTimeout(mount, 50)
        return
      }
      // saleprice > 0 AND (ll_gisacre >= 20 OR gisacre >= 20), with
      // an optional saledate window from the user's timeframe filter.
      // The expression is computed against the LIVE filter state (not
      // the captured render-time value) so that if the user already had
      // a filter applied when the map mounted, the layers come up with
      // the right expression. A separate effect below keeps both
      // layers in sync as the filter changes.
      const filterExpr: any = buildRegridSaleDotFilter(saleDotFilters(filtersRef.current, !!subjectTractIdRef.current), PARCEL_MIN_SALE_ACRES)

      // IMPORTANT: this is a SYMBOL layer (icon at the polygon centroid),
      // NOT a circle layer. A maplibre `circle` layer bound to a POLYGON
      // source renders a dot at every vertex of every parcel — that
      // produced strings of pink dots tracing the boundary lines. A
      // symbol layer with the default 'point' placement renders exactly
      // ONE marker at each polygon's label anchor, inside its parcel.
      //
      // The icon is the pink dot (matches the Sold tract pins). In
      // comparables mode we overlay a white "+" via text-field (set by
      // the mode-sync effect below) and bump icon-size up to the comp
      // "+"-button size.
      //
      // allow-overlap + ignore-placement are ON so EVERY priced parcel
      // shows a marker — per user spec "all parcels that have a price
      // should have a pin/+". Collision de-cluttering was hiding most of
      // them, which read as "not enough plus signs".
      ensureParcelSaleDotImage(map)
      ensureParcelSaleDotSelectedImage(map)
      const inCompModeNow = !!subjectTractIdRef.current
      for (const sp of specs) if (!map.getLayer(parcelLayerId(sp, 'sale'))) {
        // State-gate DIMMING, not filtering (spec §1, owner 2026-09-15
        // item 18): filterExpr (the real sale/date/price/acreage filters)
        // stays a hard `filter` — regridStateFilter no longer joins it
        // here. Out-of-state dots stay rendered, just paint-dimmed near-
        // invisible below (icon-opacity/text-opacity), same treatment as
        // the parcel fill/line/label layers above.
        map.addLayer({
          id: parcelLayerId(sp, 'sale'),
          // RESTORED 2026-07-26 (owner: "pink dots come from what's on the
          // map" — every displayed sold parcel, owner+$/acre+saledate label
          // included, must have a dot). Was hidden 2026-07-04 ('visibility':
          // 'none', see git history) because DURABLE_DOT_LAYER was uncapped
          // and this layer would double-render the same parcels at
          // z>=REGRID_MIN_ZOOM. Fixed here by zoom-partitioning instead of
          // hiding: DURABLE_DOT_LAYER's maxzoom is now capped to
          // REGRID_MIN_ZOOM (see its setLayerZoomRange call below), so the
          // two layers never overlap — durable owns z9-11, this layer owns
          // z>=11, matching the live Regrid tile floor.
          //
          // AUDIT FIX 2026-07-26 round 2: a same-day change briefly swapped
          // this to a plain `circle` layer (styled like DURABLE_DOT_LAYER)
          // to visually match the durable dot with no seam at the zoom
          // boundary. That is WRONG — this source (REGRID_SOURCE /
          // 'regrid-parcels') is POLYGON geometry, and a maplibre `circle`
          // layer bound to a polygon source draws a circle at EVERY RING
          // VERTEX of every feature, not one dot per parcel — it rendered a
          // ring of dots tracing each parcel's boundary instead of a single
          // marker. Reverted to 'symbol': a symbol layer with the default
          // 'point' placement renders exactly ONE icon at each polygon's
          // point-on-surface. Kept everything else from that change
          // (un-hidden, minzoom: REGRID_MIN_ZOOM, the durable-layer zoom
          // cap, the coincident-deed opacity suppression) — see icon-opacity
          // / text-opacity in paint below for the suppression, now
          // expressed in symbol-layer terms since a symbol layer has no
          // circle paint.
          type: 'symbol',
          source: sp.id,
          'source-layer': sp.labelLayer,
          // owner 11/12: sale dots wait for the parcel labels; comp mode
          // keeps the Regrid tile floor (11) — owner 11/16.
          minzoom: tileDotMinZoom({ comp: inCompModeNow }, REGRID_OWNER_LABEL_MIN_ZOOM),
          filter: filterExpr,
          layout: {
            'icon-image': buildParcelSaleDotIconExpr(reportIds),
            'icon-size': inCompModeNow ? PARCEL_COMP_ICON_SIZE : PARCEL_DOT_ICON_SIZE,
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
            // "+" only in comp mode; empty string = dot only on explore.
            'text-field': inCompModeNow ? '+' : '',
            'text-font': ['Open Sans Bold'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 12, 13, 16, 17],
            'text-allow-overlap': true,
            'text-ignore-placement': true,
            // Initial visibility mirrors the sync effect below: hidden when
            // the filter gate says hide OR when parcel-data filters are
            // already active at mount (a Goat Search can land before this
            // layer mounts — without this the layer would appear visible
            // until the next filter change re-ran the sync effect).
            'visibility': (!salesShownRef.current || shouldHideParcelDotsForFilters(filtersRef.current as any) || parcelDataDotFiltersActive(filtersRef.current)) ? 'none' : 'visible',
          },
          paint: {
            'text-color': '#ffffff',
            // Coincident-deed suppression (BUG FIX 2026-07-26, kept from
            // the reverted change, re-expressed for a symbol layer): this
            // layer shares the SAME 'regrid-parcels' source/source-layer —
            // and therefore the same `path`-promoted feature id — as the
            // Regrid label layer above, which already hides a parcel's
            // label via 'dotSuppressed' feature-state whenever its sale is
            // folded into a tract's Recorded Deeds panel instead
            // (recomputeCoincidentDeeds sets/clears this feature-state,
            // keyed on `path`). Symbol layers have no circle-opacity —
            // icon-opacity/text-opacity are the equivalent, covering both
            // the dot icon and the comp-mode "+" glyph so a suppressed
            // parcel never shows either. Explore mode is unaffected:
            // recomputeCoincidentDeeds only ever sets dotSuppressed when
            // subjectTractIdRef is set (comp mode), and clears it all on
            // comp-mode exit (clearAllDeedSuppression), so every
            // standalone sold-parcel dot in explore mode keeps opacity 1.
            // Dimmed (not hidden) out-of-state — dotSuppressed still wins
            // outright (0), same as LABEL_LAYER's text-opacity above.
            'icon-opacity': regridStateFilter ? [
              'case',
              ['boolean', ['feature-state', 'dotSuppressed'], false], 0,
              regridStateFilter, 1,
              0.15,
            ] : [
              'case',
              ['boolean', ['feature-state', 'dotSuppressed'], false], 0,
              1,
            ],
            'text-opacity': regridStateFilter ? [
              'case',
              ['boolean', ['feature-state', 'dotSuppressed'], false], 0,
              regridStateFilter, 1,
              0.15,
            ] : [
              'case',
              ['boolean', ['feature-state', 'dotSuppressed'], false], 0,
              1,
            ],
          },
        })
      }
    }
    mount()

    // Click — open the SAME full parcel-detail popup the parcel boundary
    // opens (address, township, property use, last sale, etc.), per user:
    // the dot should show the detailed card, not the lighter sale-only one.
    // We fetch the full Premium Schema record from our backend cache (which
    // hits Regrid only on a cache miss), showing a loading card immediately.
    //
    // ONE popup at a time: we keep a single instance and remove the
    // previous before opening a new one, so rapid clicks don't stack
    // multiple cards on the map. The 'regrid-parcel-popup' className
    // applies the styled-card CSS (transparent content box, no default
    // white padding) — without it the dark header overflowed maplibre's
    // default popup box and looked broken.
    let activePopup: maplibregl.Popup | null = null
    const onPinClick = async (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
      // Set Pin placement / Draw Area mode (2026-09-08) — see
      // mapInteractionSuspendedRef.
      if (mapInteractionSuspendedRef.current) return
      const f = e.features?.[0]
      if (!f) return
      // A tract ALWAYS wins over the sale-dot underneath it (task #26
      // priority: tract pin/polygon > sale dot > parcel fill > overlays).
      // If the click also landed on a tract pin or tract polygon, that
      // layer's own onClick (below) opens the tract details — don't ALSO
      // open the parcel/comp popup here.
      if (clickClaimedByLayers(map, e.point, [ELEVATOR_LAYER, 'tract-pin-circles', 'tract-polygon-fill'])) return
      const props: any = f.properties || {}
      // State-gate click guard (spec §6) — same reasoning as FILL_LAYER's
      // onClick above: this dot is dimmed, not filtered out, for an
      // out-of-state parcel, so a click still fires and must no-op here.
      if (!isRegridPropsInAllowedState(props)) return
      const ll_uuid = props.ll_uuid as string | undefined
      const lng = e.lngLat.lng
      const lat = e.lngLat.lat

      // COMP MODE and EXPLORE MODE now take the SAME path: open the
      // unified LandDetailPanel. Comp mode used to branch here into a
      // small anchored CompInlinePopup, which showed less parcel data
      // than the panel and was a second, parallel detail UI to keep in
      // sync. Owner ruling 2026-08-17: "I like the slide-out panel, so
      // let's change the comp mode explore map so it shows the slide-out
      // panel instead of the pop up." The panel collapses its action row
      // to a single Add to Report button via its `compMode` prop, which
      // is exactly what the popup offered for a parcel (its 3D and
      // Details buttons were already conditional on tractId/listingId and
      // so never rendered for a parcel).
      //
      // The popup's add-to-report payload is not lost: LandDetailPanel's
      // handleToggleReport builds the same SaleDetail shape buildParcelSale
      // did, off the same authoritative /api/regrid/parcel record, and
      // keys it with the same reportId the dot layers match on.
      if (activePopup) { try { activePopup.remove() } catch {/* gone */} activePopup = null }


      // Explore mode: open the unified LandDetailPanel (no competing Popup).
      // One click, one panel (task #26): clear any open tract modal / comp
      // popup left over from a previous click, AND (portalMode) tell the
      // parent to close its Tract Detail slide-out.
      setSelectedSale(null)
      onLandDetailOpen?.()
      // Parcel Spotlight veil: this "+" pin's OWN tile feature is a Point
      // (no polygon to punch a hole with), but the pin sits on top of the
      // Regrid parcel-fill polygon underneath it — an extra same-point
      // query against that layer gets the veil its immediate tile-clipped
      // geometry too, instead of leaving it dark until the authoritative
      // fetch resolves (defect: veil absent through the whole loading
      // phase for every sale-dot click).
      let tileGeometry: GeoJSON.Polygon | GeoJSON.MultiPolygon | null = null
      try {
        if (parcelLayers(map, 'fill').length) {
          const underFeat = map.queryRenderedFeatures(e.point, { layers: parcelLayers(map, 'fill') })[0]
          const g = underFeat?.geometry as GeoJSON.Geometry | undefined
          if (g && (g.type === 'Polygon' || g.type === 'MultiPolygon')) tileGeometry = g
        }
      } catch {/* layer torn down mid-click */}
      setLandDetail({
        parcelProps: props,
        soilProps: null,
        csbProps: null,
        ll_uuid: ll_uuid || null,
        // Bug fix 2026-07-15: this "+" pin's tile props don't reliably
        // carry ll_uuid either — same click-point fallback as the
        // FILL_LAYER handler above (lat/lng are already read into
        // local vars a few lines up for the comp-mode branch).
        clickLng: lng,
        clickLat: lat,
        activeOverlay: baseOverlayRef.current,
        source: 'parcel',
        tileGeometry,
        startNote: noteArmedRef.current || undefined,
      })
    }
    const setPointer = () => { if (mapInteractionSuspendedRef.current) return; map.getCanvas().style.cursor = 'pointer' }
    const clearPointer = () => { if (mapInteractionSuspendedRef.current) return; map.getCanvas().style.cursor = '' }
    map.on('mouseenter', SALE_LAYERS, setPointer)
    map.on('mouseleave', SALE_LAYERS, clearPointer)
    map.on('click', SALE_LAYERS, onPinClick)

    return () => {
      if (timer) clearTimeout(timer)
      if (activePopup) { try { activePopup.remove() } catch {/* gone */} activePopup = null }
      try {
        map.off('styleimagemissing', onStyleImageMissing)
        if (!map.getStyle()) return
        map.off('mouseenter', SALE_LAYERS, setPointer)
        map.off('mouseleave', SALE_LAYERS, clearPointer)
        map.off('click', SALE_LAYERS, onPinClick)
        for (const id of SALE_LAYERS) if (map.getLayer(id)) map.removeLayer(id)
        // The boundary effect leaves a source behind while these layers
        // still read it; drop it now if nothing else does.
        const style = map.getStyle()
        for (const sp of specs) {
          const inUse = (style?.layers || []).some((l: any) => l.source === sp.id)
          if (!inUse && map.getSource(sp.id)) map.removeSource(sp.id)
        }
      } catch {/* map already torn down */}
    }
  }, [mapLoaded, regridConfig])

  // Keep the Regrid sale-pin layers' filter in sync with the timeframe
  // preset. Without this, the pink + dots showed every historical sale
  // forever — even when the user picked "Last 6 months" — because the
  // maplibre filter is set at addLayer() time and isn't reactive.
  useEffect(() => {
    if (!REGRID_SALE_PINS_ENABLED) return
    const map = mapRef.current
    if (!map || !mapLoaded) return
    // Apply-atomic model: read appliedFilters (NOT the draft `filters`) so
    // this layer's filter only changes on Apply — the twin of the parcel
    // boundary/fill/label filter effect below. (Layer is currently always
    // hidden, but keep it consistent so a future re-enable can't leak.)
    const saleExpr: any = buildRegridSaleDotFilter(saleDotFilters(appliedFilters, !!subjectTractIdRef.current), PARCEL_MIN_SALE_ACRES)
    // State gate is a paint-opacity dim now (spec §1), not a hard filter —
    // see the addLayer mount effect above. Only the real sale/date/price/
    // acreage filter goes through setFilter here.
    for (const SALE_ID of parcelLayers(map, 'sale')) {
      try { map.setFilter(SALE_ID, saleExpr) } catch {/* layer torn down */}
    }
  }, [mapLoaded, appliedFilters.dateRange, appliedFilters.dateFrom, appliedFilters.dateTo, appliedFilters.salePriceMin, appliedFilters.salePriceMax, appliedFilters.acreageMin, appliedFilters.acreageMax])

  // RESTORED 2026-07-26 (audit fix — see PARCEL_SALE_PLUS_LAYER's addLayer
  // above, reverted back to a 'symbol' layer): this layer's icon-size and
  // text-field are set once at addLayer() time from inCompModeNow, which
  // is only read at layer-creation time — so this effect keeps them in
  // sync any time subjectTractId changes after that (mode flips between
  // explore's plain dot and comp mode's dot + "+" without recreating the
  // layer). The layer is un-hidden now (no more 'visibility': 'none'), so
  // this toggle is live again, not the dead/no-op branch it was when the
  // layer was permanently hidden.
  useEffect(() => {
    if (!REGRID_SALE_PINS_ENABLED) return
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const inComp = !!subjectTractId
    for (const SALE_ID of parcelLayers(map, 'sale')) {
      try {
        map.setLayoutProperty(SALE_ID, 'text-field', inComp ? '+' : '')
        map.setLayoutProperty(SALE_ID, 'icon-size', inComp ? PARCEL_COMP_ICON_SIZE : PARCEL_DOT_ICON_SIZE)
      } catch {/* layer torn down */}
    }
  }, [mapLoaded, subjectTractId])

  // ─────────────────────────────────────────────────────────────────
  // Durable-table parcel-sale dots — THE ONLY sale-dot layer in EXPLORE
  // mode (owner directive 2026-07-04: "the dots should never change... as
  // soon as I'm zoomed in enough to see dots, they should never go away no
  // matter how much I zoom in"). Reads OUR OWN durable copy of parcel-sale
  // data (backend /api/map/parcel-sale-dots → regrid_parcels on the Soils
  // DB, kept fresh by a write-through sync on every Regrid tile fetch)
  // instead of Regrid tiles directly, at every zoom >= DURABLE_DOT_MIN_ZOOM
  // in explore mode — no upper bound. Replaces the two-layer design
  // shipped 2026-07-02 (this layer capped at z11 handing off to the live
  // PARCEL_SALE_PLUS_LAYER Regrid-tile layer) — that handoff produced a
  // visible pop (different rendering pipeline, tile-load latency) exactly
  // at the boundary. At high zoom the viewport is tiny so the row count
  // fetched stays small on its own; no row cap is ever applied (owner
  // standing rule).
  //
  // COMP MODE (AUDIT FIX 2026-07-04 round 2): this layer's onClick
  // branches on subjectTractIdRef.current to open the same comp
  // add-to-report popup PARCEL_SALE_PLUS_LAYER's onPinClick used to open,
  // so PARCEL_SALE_PLUS_LAYER is now hidden unconditionally (both modes —
  // see its mode-sync effect above) to avoid double-rendering the same
  // parcels at z>=REGRID_MIN_ZOOM.
  //
  // COMP MODE MINZOOM (OWNER RULING 2026-07-25, supersedes the 2026-07-11
  // comp-mode z11 floor): tract dots and parcel-sale dots must appear at
  // the SAME zoom on every map. Comp mode now shares explore's
  // DURABLE_DOT_MIN_ZOOM (9) floor instead of REGRID_MIN_ZOOM (11) — set
  // via setLayerZoomRange in the mode-sync effect right below the mount
  // effect. Below z11 the Regrid parcel-boundary layer still renders
  // nothing (empirically 204 at z10, and that tile floor stays put — see
  // REGRID_MIN_ZOOM's own comment), so a dot at z9-10.99 in comp mode has
  // no outline under it yet; the click handler below compensates by
  // zooming to REGRID_MIN_ZOOM before opening the popup ("zoom to it +
  // open" per owner decision) instead of gating the dot's visibility.
  // This layer also carries a companion symbol layer,
  // DURABLE_DOT_PLUS_LAYER, with a white "+" text-field visible ONLY in
  // comp mode — plain pink circles read as "no dots" per the bug report.
  //
  // Fade only on the way OUT (zooming below DURABLE_DOT_MIN_ZOOM), which
  // now applies identically in both modes since comp mode's floor matches
  // explore's: circle-opacity/circle-stroke-opacity interpolate 0 at z8.8
  // to fully opaque at z9.3. Above z9.3 the style is 100% constant — same
  // radius/color/stroke at every zoom.
  //
  // Styled identical to the live sale-dot pin (#f58cde pink, white
  // ring) so there's no visual seam between explore and comp mode.
  //
  // Click behavior branches on comp mode (AUDIT FIX 2026-07-04 round 2 —
  // the owner directive has no comp-mode exception, so this layer is now
  // uncapped and click-correct in BOTH modes, not just explore):
  //   EXPLORE: opens the unified LandDetailPanel (unchanged).
  //   COMP: opens the SAME LandDetailPanel, narrowed to a single
  //   "Add to Report" button by its compMode prop — identical to what
  //   clicking the "+" pin does, which is the point —
  //   the durable payload's `id` IS the ll_uuid, so /api/regrid/parcel
  //   resolves the full record the same way.
  // ─────────────────────────────────────────────────────────────────
  const DURABLE_DOT_SOURCE = 'parcel-sale-dots-durable'
  const DURABLE_DOT_LAYER = 'parcel-sale-dots-durable-circle'
  // Comp-mode-only "+" glyph, symbol layer on the SAME source/points as
  // DURABLE_DOT_LAYER — mirrors mobile's ComparablesMapView.js durable-dot
  // pattern (parcel-sale-dots-durable-symbol). Explore mode never shows
  // this (visibility toggled by the mode-sync effect below); comp mode
  // needs it so a comp dot reads as "tap to add" instead of a plain pink
  // circle (bug report: "reads as no dots"). No separate click handler —
  // it sits exactly on top of DURABLE_DOT_LAYER's circle at the same
  // point, so that layer's existing onClick (below) already fires for
  // clicks on the glyph.
  const DURABLE_DOT_PLUS_LAYER = 'parcel-sale-dots-durable-symbol'
  // Owner 11/12: the pink parcel-sale dots appeared "too soon" at z9; they
  // now first show at the same zoom as the parcel owner labels. The green
  // today's-auction dots (today-pin-*) stay visible at every zoom.
  const DURABLE_DOT_MIN_ZOOM = REGRID_OWNER_LABEL_MIN_ZOOM
  // During a Goat Search the search's sale dots load and draw at any zoom
  // (owner 11/13). Read through a ref: the fetch is a stable callback.
  const searchActiveRef = useRef(searchActive)
  searchActiveRef.current = searchActive
  // With a filter on the pins start where the count circles stop. Mailings
  // keeps the normal floor.
  const filteredFrom = hasActiveFilters && !mailingsOpen ? CIRCLES_STOP_ZOOM : null
  const filteredFromRef = useRef(filteredFrom)
  filteredFromRef.current = filteredFrom
  // Comp-report mode: z9 again (owner 11/16), see pinMinZoom.
  const durableDotMinZoom = () => pinMinZoom(
    { search: searchActiveRef.current, comp: !!subjectTractIdRef.current, filteredFrom: filteredFromRef.current },
    DURABLE_DOT_MIN_ZOOM,
  )
  // What draws: the same, or lower while a clicked county is open.
  const durableDotDrawZoom = () => Math.min(durableDotMinZoom(), drawnCountyRef.current?.from ?? Infinity)
  // Where the tile dots take over: the loaded dots stop exactly there (they
  // stopped at 11 while the tile dots start at 12, so neither drew between).
  const durableDotMaxZoom = () => tileDotMinZoom({ comp: !!subjectTractIdRef.current }, REGRID_OWNER_LABEL_MIN_ZOOM)
  const DURABLE_DOT_MIN_ACRES = 10 // owner rule: never show parcel dots under 10 acres

  // Selected comps recolour their dot (owner, 2026-08-05: "when I add a
  // parcel to the report, the plus sign icon used to change to blue but
  // that's not working anymore"). The web dot's circle-color was a hardcoded
  // pink with no selected state at all, so nothing could ever recolour it —
  // mobile has had this since launch (ComparablesMapView.js ~2097:
  // `['case', ['==', ['get','selected'], 1], '#16A34A', '#F58CDE']`).
  //
  // Driven by a paint expression rather than a `selected` feature property,
  // because these features live in the append-only durableDotsByIdRef
  // accumulator — baking selection into them would mean rebuilding and
  // re-pushing the whole union on every add/remove. setPaintProperty
  // recolours in place and touches no data.
  //
  // Colour matches mobile (#16A34A) so the two platforms agree; the owner
  // remembered it as blue, so this is the one thing to confirm.
  const DURABLE_DOT_COLOR = '#f58cde'
  const DURABLE_DOT_SELECTED_COLOR = COMP_SELECTED_COLOR

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    // Colour off the REAL report, not just this component's local set.
    //
    // OWNER BUG 2026-08-06 ("the plus icon doesn't turn green when I add a
    // parcel or tract to the comp report"): this read only `selectedIds`,
    // which is ExploreMap's own legacy selection state, updated by
    // toggleSelection in its internal comp panel. The actual Add-to-Report
    // flow (the comp popup's onAddToReport) calls onToggleReport, which
    // lives on the /access page and updates `reportIds` — it never touches
    // selectedIds. So the set driving the colour was never the set the user
    // was adding to, and the dot stayed pink no matter what. Union of both,
    // so either path recolours. reportIds carries the parcel's ll_uuid for a
    // dot and the tract id for a tract, which is exactly what these features
    // are keyed by.
    const ids = Array.from(new Set([
      ...Array.from(selectedIds),
      ...(reportIds ? Array.from(reportIds) : []),
    ]))
    const colorExpr: any = ids.length
      ? ['case', ['in', ['get', 'id'], ['literal', ids]],
         DURABLE_DOT_SELECTED_COLOR, DURABLE_DOT_COLOR]
      : DURABLE_DOT_COLOR
    // DURABLE_DOT_LAYER is the only circle layer that renders comp dots —
    // parcel-sale-pin-plus is a symbol ("+" glyph) drawn on top of it and
    // has no circle-color to set.
    // Tile sale-dot layer (z>=REGRID_MIN_ZOOM) picks the green sprite for
    // parcels in the report — same trigger, different mechanism, because a
    // symbol layer's icon can't be recoloured by paint.
    for (const SALE_ID of parcelLayers(map, 'sale')) {
      try {
        map.setLayoutProperty(
          SALE_ID, 'icon-image', buildParcelSaleDotIconExpr(reportIds),
        )
      } catch {/* layer torn down mid-update */}
    }
    // Tract pins, same trigger. This MUST live in this effect: its deps
    // include reportIds. The first attempt put it in the filter-sync effect
    // (deps: mapLoaded / regridStateFilter / appliedFilters.*), which never
    // re-runs when a tract is added to the report — so the colour was
    // computed once at mount, with an empty report, and never updated.
    if (map.getLayer('tract-pin-circles')) {
      try {
        map.setPaintProperty('tract-pin-circles', 'circle-color', buildTractPinColorExpr(reportIds))
      } catch {/* layer torn down mid-update */}
    }
    if (!map.getLayer(DURABLE_DOT_LAYER)) return
    try { map.setPaintProperty(DURABLE_DOT_LAYER, 'circle-color', colorExpr) }
    catch {/* layer torn down mid-update */}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIds, reportIds, mapLoaded, subjectTractId])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return

    if (!map.getSource(DURABLE_DOT_SOURCE)) {
      map.addSource(DURABLE_DOT_SOURCE, { type: 'geojson', data: EMPTY_FC })
    }
    // OWNER RULING 2026-07-25 (supersedes the 2026-07-11 comp-mode z11
    // floor): comp mode now shares explore's DURABLE_DOT_MIN_ZOOM (9)
    // floor for the dot itself — tract dots and parcel-sale dots must
    // appear at the same zoom everywhere. Below REGRID_MIN_ZOOM (11) the
    // Regrid parcel-boundary layer still renders nothing (empirically 204
    // at z10), so a comp dot at z9-10.99 has no parcel outline under it
    // yet and can't be opened in place; the click handler below zooms to
    // REGRID_MIN_ZOOM first, then opens ("zoom to it + open"). Retained
    // as a variable (rather than inlining DURABLE_DOT_MIN_ZOOM below)
    // since the "+" glyph layer further down still branches on comp mode.
    const inCompModeAtMount = !!subjectTractIdRef.current
    // Captured BEFORE addLayer() below — the click-handler registration
    // further down must run exactly once (on first mount), but it used
    // to share this same `!map.getLayer(DURABLE_DOT_LAYER)` check, which
    // would now always read false there since the layer was just added
    // a few lines above it.
    const isFirstMount = !map.getLayer(DURABLE_DOT_LAYER)
    if (isFirstMount) {
      map.addLayer({
        id: DURABLE_DOT_LAYER,
        type: 'circle',
        source: DURABLE_DOT_SOURCE,
        // No maxzoom — uncapped in BOTH explore and comp mode. The owner
        // directive ("dots should never change... never go away no matter
        // how much I zoom in") has no comp-mode exception, and the
        // 2026-07-25 ruling extends that to minzoom too: DURABLE_DOT_MIN_ZOOM
        // now applies in BOTH modes (was REGRID_MIN_ZOOM in comp mode —
        // see the mode-sync effect below, kept in sync there for symmetry
        // even though it's now a constant across the mode flip).
        minzoom: durableDotMinZoom(),
        // Show Sales (owner 12/24): the switch's state when the layer is made.
        layout: { visibility: salesShownRef.current ? 'visible' : 'none' },
        paint: {
          // Matches ensureParcelSaleDotImage: #f58cde fill, white ring.
          'circle-color': DURABLE_DOT_COLOR,
          'circle-radius': 6,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 2,
          'circle-opacity': saleDotFade(durableDotMinZoom()) as any,
          'circle-stroke-opacity': saleDotFade(durableDotMinZoom()) as any,
        },
      })
    }
    if (!map.getLayer(DURABLE_DOT_PLUS_LAYER)) {
      map.addLayer({
        id: DURABLE_DOT_PLUS_LAYER,
        type: 'symbol',
        source: DURABLE_DOT_SOURCE,
        // OWNER RULING 2026-07-25: the "+" must show whenever the dot
        // shows, so this layer now shares DURABLE_DOT_MIN_ZOOM with
        // DURABLE_DOT_LAYER (was pinned to REGRID_MIN_ZOOM). It's still
        // ONLY ever visible in comp mode (layout.visibility gated below),
        // just no longer gated to a higher zoom than the dot itself.
        minzoom: durableDotMinZoom(),
        layout: {
          'text-field': '+',
          'text-font': ['Open Sans Bold'],
          'text-size': 10, // sized to sit inside the 6px-radius / 12px dot
          'text-allow-overlap': true,
          'text-ignore-placement': true,
          'visibility': inCompModeAtMount ? 'visible' : 'none',
        },
        paint: {
          'text-color': '#ffffff',
        },
      })
    }
    if (isFirstMount) {
      let activePopup: maplibregl.Popup | null = null
      const onClick = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
        // Set Pin placement / Draw Area mode (2026-09-08) — see
        // mapInteractionSuspendedRef.
        if (mapInteractionSuspendedRef.current) return
        const f = e.features?.[0]
        if (!f || f.geometry.type !== 'Point') return
        // Task #26: this layer's minzoom (9) overlaps tract-pin-circles'
        // (minzoom TRACT_TIER_MIN=9) — a tract pin can sit directly over a
        // durable dot at those zooms. Tract always wins; defer to its own
        // onClick (tract-pin-circles / tract-polygon-fill handler).
        if (clickClaimedByLayers(map, e.point, [ELEVATOR_LAYER, 'tract-pin-circles', 'tract-polygon-fill'])) return
        const [lng, lat] = f.geometry.coordinates as [number, number]
        const props: any = f.properties || {}
        const ll_uuid = props.id as string | undefined

        // Comp mode keeps the zoom-in-then-open behaviour but no longer
        // branches to a separate popup — both modes open LandDetailPanel
        // (see the matching note in PARCEL_SALE_PLUS_LAYER's onPinClick).
        if (subjectTractIdRef.current && map.getZoom() < REGRID_MIN_ZOOM) {
          // OWNER RULING 2026-07-25 ("zoom to it + open"): the dot shows
          // as low as z9 in comp mode, but the Regrid parcel-boundary tile
          // it sits on only renders at REGRID_MIN_ZOOM (11), so ease the
          // camera in first and then fall through to the same open path.
          map.easeTo({ center: [lng, lat], zoom: REGRID_MIN_ZOOM, duration: 900 })
        }
        if (activePopup) { try { activePopup.remove() } catch {/* gone */} activePopup = null }


        // EXPLORE MODE: open the unified LandDetailPanel (unchanged). The
        // durable payload's `id` IS the ll_uuid — /api/regrid/parcel
        // accepts it directly, so LandDetailPanel's own fetchData resolves
        // the full record itself.
        // One click, one panel: clear any open tract modal / comp popup,
        // AND (portalMode) tell the parent to close its Tract Detail slide-out.
        setSelectedSale(null)
        onLandDetailOpen?.()
        // Parcel Spotlight veil: same fix as PARCEL_SALE_PLUS_LAYER above —
        // this dot's own tile feature is a Point, but the Regrid parcel
        // fill polygon underneath it is one extra same-point query away,
        // so the veil doesn't have to sit dark through the whole loading
        // phase waiting on the authoritative fetch.
        let tileGeometry: GeoJSON.Polygon | GeoJSON.MultiPolygon | null = null
        try {
          if (parcelLayers(map, 'fill').length) {
            const underFeat = map.queryRenderedFeatures(e.point, { layers: parcelLayers(map, 'fill') })[0]
            const g = underFeat?.geometry as GeoJSON.Geometry | undefined
            if (g && (g.type === 'Polygon' || g.type === 'MultiPolygon')) tileGeometry = g
          }
        } catch {/* layer torn down mid-click */}
        setLandDetail({
          parcelProps: { ll_uuid: props.id, centroid_lat: lat, centroid_lng: lng },
          soilProps: null,
          csbProps: null,
          ll_uuid: props.id || null,
          // ll_uuid is already guaranteed here, but every 'parcel'-source
          // setLandDetail call carries the click point for consistency.
          clickLng: lng,
          clickLat: lat,
          activeOverlay: baseOverlayRef.current,
          source: 'parcel',
          tileGeometry,
          startNote: noteArmedRef.current || undefined,
        })
        // Owner spec 2026-07-02: strong zoom-in ALONGSIDE the details panel
        // (not either/or) — z14.5 puts the parcel + its labels on screen.
        map.easeTo({ center: [lng, lat], zoom: 14.5, duration: 900 })
      }
      const setPointer = () => { if (mapInteractionSuspendedRef.current) return; map.getCanvas().style.cursor = 'pointer' }
      const clearPointer = () => { if (mapInteractionSuspendedRef.current) return; map.getCanvas().style.cursor = '' }
      map.on('click', DURABLE_DOT_LAYER, onClick)
      map.on('mouseenter', DURABLE_DOT_LAYER, setPointer)
      map.on('mouseleave', DURABLE_DOT_LAYER, clearPointer)
    }

    return () => {
      try {
        if (!map.getStyle()) return
        if (map.getLayer(DURABLE_DOT_PLUS_LAYER)) map.removeLayer(DURABLE_DOT_PLUS_LAYER)
        if (map.getLayer(DURABLE_DOT_LAYER)) map.removeLayer(DURABLE_DOT_LAYER)
        if (map.getSource(DURABLE_DOT_SOURCE)) map.removeSource(DURABLE_DOT_SOURCE)
      } catch {/* map already torn down */}
    }
  }, [mapLoaded])

  // Keep the durable-dot "+" glyph in sync with comp mode, on every
  // subjectTractId change (mount always happens in whatever mode is
  // active at the time, captured above as inCompModeAtMount — this effect
  // covers a mode flip on an already-mounted map). OWNER RULING 2026-07-25:
  // DURABLE_DOT_LAYER's zoom range stays at the DURABLE_DOT_MIN_ZOOM=9
  // floor in BOTH modes now (was raised to REGRID_MIN_ZOOM=11 in comp
  // mode — see the mount effect above for the superseded rationale and
  // the click handler for how comp mode now handles the sub-z11 gap
  // instead: zoom to it, then open). setLayerZoomRange is still called
  // here every mode flip for symmetry with the "+" glyph's visibility
  // toggle below, even though the range itself no longer varies by mode.
  // Goat Search / filter-panel gate (owner bug report 2026-07-21): a
  // search that constrains LISTINGS/TRACTS can NEVER be satisfied by a
  // raw Regrid sale parcel — see shouldHideParcelDotsForFilters'
  // docstring (src/lib/parcelDotsFilterGate.ts) for the full field-list
  // rationale and the future-evolution note (delete a field from that
  // ONE shared list, not from every map, once the backend endpoint
  // understands it). FilterState's field names match ParcelDotsGateInput
  // 1:1 (both mirror get_map_parcel_sale_dots' query params), so this is
  // a direct pass-through — no per-map adapter needed here. This effect
  // reacts to the SAME filter fields the moveend-fetch effect below
  // reacts to, and re-applies visibility on every one of their changes,
  // not just on mount, so panning after a search can't un-hide them.
  // Owner-search gate (see ownerSearchActive above) ORs in here so the
  // durable/parcel-sale dot layers hide for the SAME reason a
  // filter-panel search would hide them, and restore correctly the
  // instant ownerSearchActive goes false again — one boolean, one
  // effect, no separate restore path to keep in sync.
  // Apply-atomic model (owner spec 2026-07-25): the durable-dot HIDE gate
  // reads appliedFilters, NOT the draft `filters` the panel edits — the
  // pink dots must not vanish/reappear while the user is mid-edit; they
  // only change on Apply, same as every other layer. parcelDataScope is
  // resolved from that same applied state (registry-gated map filters,
  // 2026-08-15) so the gate's soil/tillable/land-type carve-out only
  // fires when the backend actually understands those params for the
  // applied state.
  // Backend-authoritative override (2026-08-16): when the current Goat
  // Search response has ruled explicitly (includeParcelDots is a real
  // boolean, not null/undefined), that ruling wins outright — the
  // backend resolver knows edge cases (sold-predicate framing, the
  // exactly-one-state soil_rating rule) this client heuristic can't
  // perfectly replicate. null/undefined means no chat response has set
  // it (cold load, or a Filter-Panel-only search, which never goes
  // through chat) — fall back to the local heuristic exactly as before.
  const hideParcelDotsForFilters = (
    appliedFilters.includeParcelDots != null
      ? !appliedFilters.includeParcelDots
      : shouldHideParcelDotsForFilters({
          ...appliedFilters,
          parcelDataScope: resolveParcelDataScope(appliedFilters.stateFilter, regridConfig?.parcel_data_states),
        })
  ) || nameDotsOn || !salesShown // Show Sales off (owner 12/24)

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const inComp = !!subjectTractId
    try {
      syncDurableDotLayers(map, DURABLE_DOT_LAYER, DURABLE_DOT_PLUS_LAYER, durableDotDrawZoom(), {
        inComp,
        hide: hideParcelDotsForFilters,
        // Tile dots own z>=durableDotMaxZoom(); cap here so one parcel is never
        // drawn by both layers at the same zoom — EXCEPT when parcel-data
        // filters are active: the tile layer stands down (it can't express
        // them) and the server-filtered durable dots own every zoom.
        maxZoom: (REGRID_SALE_PINS_ENABLED && !parcelDataDotFiltersActive(appliedFilters)) ? durableDotMaxZoom() : 24,
      })
      // AUDIT FIX 2026-07-26: PARCEL_SALE_PLUS_LAYER (the live-tile dot
      // layer that owns z>=REGRID_MIN_ZOOM) was never wired to this gate —
      // a Listed/Live status filter or an active owner search hid
      // DURABLE_DOT_LAYER at z9-11 but left this layer's sold-parcel dots
      // showing at z>=11, the exact zoom band real usage happens in. Same
      // boolean, same reasoning as DURABLE_DOT_LAYER above: hide on a
      // status filter that excludes sold parcels, or while an owner search
      // is active (matches mobile's ExploreMapView.js, which already gates
      // its live-tile layer on hideDurableDotsForFilters || ownerSearchActive).
      for (const SALE_ID of parcelLayers(map, 'sale')) {
        // Hidden when the gate says hide, AND when parcel-data filters
        // (PI / %-tillable / tillable acres / land types) are active —
        // the tile features can't express those, so the server-filtered
        // durable dots own every zoom instead (uncapped above).
        //
        // WHY VISIBILITY, NOT setFilter: the first version of this fix
        // swapped the layer's filter to a constant-false expression using
        // ['literal', 1] — but MapLibre's `literal` op is only valid for
        // arrays/objects, so setFilter THREW, the silent catch around it
        // swallowed the throw, and the old filter stayed: dots kept
        // rendering and the owner tested a "fixed" build that behaved
        // identically (2026-08-18). setLayoutProperty('visibility') has
        // no expression to mis-type.
        const _dataDotStandDown = parcelDataDotFiltersActive(appliedFilters)
        // Deploy/runtime beacon (2026-08-18): after two rounds of "is the
        // fix even live?", this line is the arbiter — it survives
        // minification, so its presence in the served bundle proves the
        // deploy, and its console output proves the code path ran.
        console.info('[dotfix-20260818] tile-dot layer', _dataDotStandDown ? 'stand-down' : 'active')
        map.setLayoutProperty(
          SALE_ID, 'visibility',
          (hideParcelDotsForFilters || _dataDotStandDown) ? 'none' : 'visible',
        )
      }
    } catch {/* layer torn down */}
  }, [
    mapLoaded, subjectTractId, hideParcelDotsForFilters, searchActive, filteredFrom, drawnCounty,
    appliedFilters.soilRatingMin, appliedFilters.soilRatingMax,
    appliedFilters.pctTillableMin, appliedFilters.pctTillableMax,
    appliedFilters.tillableAcresMin, appliedFilters.tillableAcresMax,
    appliedFilters.landTypes, appliedFilters.listingType,
    appliedFilters.pricePerAcreMin, appliedFilters.pricePerAcreMax,
    appliedFilters.askingPriceMin, appliedFilters.askingPriceMax,
    appliedFilters.pricePerSoilRatingMin, appliedFilters.pricePerSoilRatingMax,
    appliedFilters.nearLat, appliedFilters.nearLng, appliedFilters.radiusMiles,
    appliedFilters.cornersMin, appliedFilters.cornersMax,
    appliedFilters.companyName, appliedFilters.buyer, appliedFilters.seller,
    appliedFilters.hasHouse, appliedFilters.hasBuildings, appliedFilters.hasPolygon, appliedFilters.keyword,
    appliedFilters.includeParcelDots,
  ])

  // LIVE-VERIFIED FINDING (production, 8/8 durable-dot uuids): the async
  // /api/regrid/parcel?ll_uuid= lookup 404s for EVERY durable-dot uuid —
  // that endpoint's cache/live-Regrid/durable-fallback chain is keyed off
  // a different parcel universe than parcel_sale_dots. It is NOT used for
  // owner/path resolution any more (removed). Instead, owner + `path` are
  // read SYNCHRONOUSLY off the live Regrid TILE feature at the dot's own
  // point (queryRenderedFeatures against 'regrid-parcels-fill') — verified
  // live to carry `owner`, `path`, `saleprice`, `saledate`, `gisacre`/
  // `ll_gisacre`, `parcelnumb` (no ll_uuid, which is exactly why the
  // hover-highlight effect above promotes `path`, not `ll_uuid`, as this
  // source's feature id). No network call, no race — just needs the tile
  // covering that point to be loaded, which it normally is at comp zoom
  // (>=REGRID_MIN_ZOOM=11). MOBILE PARITY: ComparablesMapView.js should
  // read owner/path the same way — query the live Regrid tile at the
  // dot's projected point — NOT call the parcel-detail endpoint for this.
  //
  // (suppressedPathsRef / deedPathByUuidRef / resolvedDeedUuidsRef are
  // declared up near tractDeeds, at the top of the component.)

  // Un-suppress every currently-hidden Regrid label and reset all deed
  // bookkeeping. Called from THREE places: comp-mode exit
  // (recomputeCoincidentDeeds below), a chat search applying a new
  // filter set, and a filter-panel change (both further below) — any of
  // these invalidates the previous coincident-deed fold, and the labels
  // it hid must actually come back (AUDIT FIX, HIGH: dotSuppressed used
  // to be a one-way ratchet — set but never cleared here, so hidden
  // labels stayed blank all session, including leaking past comp-mode
  // exit into explore mode).
  const clearAllDeedSuppression = useCallback(() => {
    const map = mapRef.current
    if (map) {
      const sourceLayer = parcelSourceLayer(regridConfigRef.current)
      for (const path of Array.from(suppressedPathsRef.current)) {
        try {
          removeParcelFeatureState(map, path, [sourceLayer, PARCEL_LABEL_POINT_LAYER], 'dotSuppressed')
        } catch {/* source torn down */}
      }
    }
    suppressedPathsRef.current = new Set()
    suppressedDeedUuidsRef.current = new Set()
    resolvedDeedUuidsRef.current = new Set()
    deedPathByUuidRef.current = new Map()
    setTractDeeds(new Map())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Re-derive the coincident-deed set from the two live accumulators
  // (durableDotsByIdRef, tractMapRef) and push the result to both the
  // durable-dot GL source (suppressing coincident dots) and tractDeeds
  // state (feeding the click panel). Called with no arguments — always
  // reads the CURRENT ref contents rather than taking them as params, so
  // it can't go stale no matter which of the several triggers fired
  // (dots merged, tracts loaded, subjectTractId changed, sourcedata retry
  // for a tile that wasn't loaded yet).
  //
  // IDEMPOTENT BY DESIGN (AUDIT FIX, HIGH): this function used to call
  // setData/setTractDeeds/setFeatureState UNCONDITIONALLY every time it
  // ran. Combined with the (now-removed) 'idle' retry listener, that was
  // an infinite loop — setData on a GL source briefly un-idles the map,
  // which re-fires 'idle', which called this again, which called setData
  // again. Every branch below now diffs the freshly-computed result
  // against what's ACTUALLY committed (suppressedDeedUuidsRef/
  // suppressedPathsRef/tractDeedsRef) and skips the corresponding
  // mutation when nothing changed — a repeat call with no new
  // information now does ZERO setState/setData/setFeatureState calls.
  // Comp-map-only: explore mode always shows every dot (spec constraint).
  const recomputeCoincidentDeeds = useCallback(() => {
    const map = mapRef.current
    if (!map) return
    const src = map.getSource(DURABLE_DOT_SOURCE) as maplibregl.GeoJSONSource | undefined
    const sourceLayer = parcelSourceLayer(regridConfigRef.current)

    if (!subjectTractIdRef.current) {
      // Explore mode (or comp mode just exited via subjectTractId->null)
      // — nothing should ever stay suppressed here, so un-hide any label
      // still hidden from a just-exited comp mode (AUDIT FIX), then
      // ALWAYS push the full accumulated dot set to the source. BUG FIX
      // (2026-07-13, owner: explore map showing no parcel-sale dots):
      // this used to setData ONLY inside the `size > 0` un-suppress
      // branch, so a fresh explore-mode fetch (nothing ever suppressed,
      // size always 0) populated durableDotsByIdRef but never reached
      // the GL source — dots were fetched and silently dropped. No loop
      // risk: nothing listens on DURABLE_DOT_SOURCE's own data event to
      // re-call this (see call sites: the two fetch call sites, the
      // tracts/subjectTractId effect, and the comp-mode-only sourcedata
      // listener gated on the 'regrid-parcels' source, none of which
      // fire off this source's setData).
      if (suppressedDeedUuidsRef.current.size > 0 || suppressedPathsRef.current.size > 0) {
        clearAllDeedSuppression()
      }
      if (src) {
        // Skip the push entirely when the accumulator hasn't grown — see
        // durableDotsPushedSizeRef. This is the common case while zooming
        // or panning over ground whose dots are already loaded.
        const size = durableDotsByIdRef.current.size
        if (durableDotsPushedSizeRef.current !== size) {
          src.setData({
            type: 'FeatureCollection',
            features: Array.from(durableDotsByIdRef.current.values()),
          })
          durableDotsPushedSizeRef.current = size
        }
      }
      return
    }

    // tract.polygon_coordinates is fetched via include_polygons=true on
    // every tract bounds request (both explore and comp mode), so every
    // tract currently in tractMapRef has boundary data to test against —
    // no separate polygon fetch needed here.
    const tractList = Array.from(tractMapRef.current.values()).filter(t => t.polygon_coordinates)
    const newDeeds = new Map<string, RecordedDeed[]>()
    const newSuppressedUuids = new Set<string>()
    const newSuppressedPaths = new Set<string>()

    for (const dotFeature of Array.from(durableDotsByIdRef.current.values())) {
      if (dotFeature.geometry.type !== 'Point') continue
      const [lng, lat] = dotFeature.geometry.coordinates as [number, number]
      for (const t of tractList) {
        if (!pointInBoundary([lng, lat], t.polygon_coordinates)) continue
        const props = dotFeature.properties as any
        const uuid = props.id as string
        newSuppressedUuids.add(uuid)

        // Owner + path: read straight off the live Regrid TILE feature —
        // synchronous, no /api/regrid/parcel call (see comment above).
        let owner: string | null = null
        let path: string | null = null
        let tileFound = false
        if (resolvedDeedUuidsRef.current.has(uuid)) {
          // Already found the tile feature on a prior pass — reuse the
          // owner we read then instead of re-querying every recompute
          // (and so a dot that's scrolled off-screen, tile unloaded,
          // doesn't flicker back to the loading skeleton).
          tileFound = true
          outer: for (const list of Array.from(tractDeedsRef.current.values())) {
            for (const d of list) {
              if (d.ll_uuid === uuid) { owner = d.owner; break outer }
            }
          }
        } else {
          try {
            const point = map.project([lng, lat])
            const fillIds = parcelLayers(map, 'fill')
            const feats = fillIds.length ? map.queryRenderedFeatures(point, { layers: fillIds }) : []
            if (feats.length) {
              tileFound = true
              const tileProps: any = feats[0].properties || {}
              owner = tileProps.owner || null
              path = tileProps.path || null
              resolvedDeedUuidsRef.current.add(uuid)
            }
          } catch {/* map mid-teardown / layer not ready yet */}
        }
        if (path) deedPathByUuidRef.current.set(uuid, path)
        const knownPath = path || deedPathByUuidRef.current.get(uuid) || null
        if (knownPath) newSuppressedPaths.add(knownPath)

        if (props.display == null && !deedDisplayAskedRef.current.has(uuid)) {
          // Loaded in a wide view (no print text): ask once for the small box
          // around this dot, which always carries the text.
          deedDisplayAskedRef.current.add(uuid)
          const c = (dotFeature.geometry as any)?.coordinates
          if (Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number') {
            setTimeout(() => { fetchDeedDisplayRef.current?.(uuid, c[0], c[1]) }, 0)
          }
        }
        const list = newDeeds.get(t.id) || []
        list.push({
          ll_uuid: uuid,
          saleprice: props.saleprice ?? null,
          saledate: props.saledate ?? null,
          acres: props.acres ?? null,
          display: props.display ?? null,
          priceMode: props.price_mode === 'total' || props.price_mode === 'per_acre' ? props.price_mode : null,
          owner,
          // Pending ONLY until the tile feature itself is found — once
          // found, even a parcel with no `owner` property shows the
          // static "Owner unknown" text (below), never a perpetual
          // skeleton just because the tile happens to lack that field.
          ownerLoading: !tileFound,
        })
        newDeeds.set(t.id, list)
        break // a dot belongs to at most one tract — first containing match wins
      }
    }

    // --- Idempotency gate ------------------------------------------
    // Compare each of the three "did anything actually change" signals
    // independently, then only touch the piece(s) that did.
    const uuidsChanged = !setsEqual(newSuppressedUuids, suppressedDeedUuidsRef.current)
    const pathsChanged = !setsEqual(newSuppressedPaths, suppressedPathsRef.current)

    // Reference-stability pass: reuse the PREVIOUS array for any tract
    // whose deed list is unchanged BY VALUE, so PortalTractDetail's
    // live-refresh effect's `deeds === prevSale.deeds` guard
    // correctly sees "no change" and doesn't re-invoke
    // setCompPopup/onTractSelected on every tick (AUDIT FIX, HIGH — part
    // of the same infinite-loop report: a fresh array reference every
    // pass, even with identical content, churned those two effects too).
    const prevTractDeeds = tractDeedsRef.current
    const stableDeeds = new Map<string, RecordedDeed[]>()
    let tractDeedsChanged = newDeeds.size !== prevTractDeeds.size
    for (const [tractId, deeds] of Array.from(newDeeds.entries())) {
      const prevList = prevTractDeeds.get(tractId)
      if (prevList && recordedDeedsEqual(prevList, deeds)) {
        stableDeeds.set(tractId, prevList)
      } else {
        stableDeeds.set(tractId, deeds)
        tractDeedsChanged = true
      }
    }
    if (!tractDeedsChanged) {
      for (const tractId of Array.from(prevTractDeeds.keys())) {
        if (!stableDeeds.has(tractId)) { tractDeedsChanged = true; break }
      }
    }

    // Comp-mode regression (owner 2026-09-02, IA CSR2 60-72 / 80-100%
    // tillable): a fresh fetch whose dots fall inside NO tract polygon
    // changes none of the suppression sets, so this early return fired
    // BEFORE the setData below and the newly fetched dots never reached
    // the GL source — county circles counted 74 parcels while the zoomed-in
    // map drew nothing. Explore mode (branch above) never had this gap.
    // A different dot count than last pushed is a change too.
    const compSize = durableDotsByIdRef.current.size
    const sizeChanged = durableDotsPushedSizeRef.current !== compSize
    if (!uuidsChanged && !pathsChanged && !tractDeedsChanged && !sizeChanged) {
      // Nothing changed at all — a bare retry (sourcedata) with no new
      // information (e.g. a tile finished loading for a parcel that
      // isn't even one of ours). Skip EVERY mutation below so this can
      // never itself trigger another 'sourcedata'/'idle' cycle.
      return
    }

    suppressedDeedUuidsRef.current = newSuppressedUuids
    if (tractDeedsChanged) setTractDeeds(stableDeeds)

    if (pathsChanged) {
      // Diff feature-state against what's ACTUALLY set right now: add
      // newly-suppressed paths, REMOVE ones that no longer qualify
      // (AUDIT FIX, HIGH — previously one-way; a label stayed hidden
      // forever once suppressed, even after its dot no longer coincided
      // with any tract).
      for (const path of Array.from(newSuppressedPaths)) {
        if (!suppressedPathsRef.current.has(path)) {
          try {
            setParcelFeatureState(map, path, [sourceLayer, PARCEL_LABEL_POINT_LAYER], { dotSuppressed: true })
          } catch {/* source torn down */}
        }
      }
      for (const path of Array.from(suppressedPathsRef.current)) {
        if (!newSuppressedPaths.has(path)) {
          try {
            removeParcelFeatureState(map, path, [sourceLayer, PARCEL_LABEL_POINT_LAYER], 'dotSuppressed')
          } catch {/* source torn down */}
        }
      }
      suppressedPathsRef.current = newSuppressedPaths
    }

    // Push when the SUPPRESSED set changed (a deed folded into a tract) OR
    // when the accumulator itself grew.
    //
    // OWNER BUG 2026-08-06 (comp "+" dots "have never worked"): this used to
    // fire on `uuidsChanged` alone. Suppression only changes when a dot's
    // centroid falls inside a comp tract's polygon — rare, and usually never
    // — so in the normal case a comp-mode fetch merged its dots into the
    // accumulator and then dropped them on the floor: the GL source was never
    // updated, so no dot and no "+" appeared. Explore mode always pushed,
    // which is exactly why the same parcel showed a pink dot the moment you
    // left comp mode.
    if (src && (uuidsChanged || sizeChanged)) {
      const features = Array.from(durableDotsByIdRef.current.values())
        .filter(f => !newSuppressedUuids.has((f.properties as any)?.id))
      src.setData({ type: 'FeatureCollection', features })
      durableDotsPushedSizeRef.current = compSize
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Shared durable-dots fetch, parameterized by explicit bounds so it can
  // be called two ways:
  //   1. Viewport pans (moveend effect below) — debounced, zoom-gated,
  //      uses the current camera bounds.
  //   2. A chat search's OWN target bbox (chat-search-apply effect,
  //      "AI chat applied filters" above) — immediate, no debounce, no
  //      zoom-gate — fired in PARALLEL with the tract fetch instead of
  //      waiting for fitBounds' 'moveend' to settle.
  //
  // TIMING FIX (owner complaint 2026-07-09): tracts loaded instantly but
  // parcel-sale dots appeared ~10s later. Root cause: the dots fetch only
  // ever fired off 'moveend', and chat search's fitBounds only fires
  // 'moveend' AFTER the tract fetch resolves + a 900ms camera animation —
  // so dots were serialized behind tracts (tract-fetch latency + 900ms
  // animation + this effect's own 500ms debounce), not fetched in
  // parallel with them. Extracting this as a bounds-parameterized
  // function lets the chat-search effect call it directly, using the
  // SAME qbbox the tract fetch uses, at the same moment — see that
  // effect for the call site.
  // One dot's print text, from the small box around it (a small box always
  // carries the text). Its own request: it never supersedes or is superseded by
  // the viewport's dot load, and it only fills in text for dots already held.
  fetchDeedDisplayRef.current = async (uuid: string, lng: number, lat: number) => {
    let got = false
    try {
      const pad = 0.01
      const qs = new URLSearchParams({
        min_lat: String(lat - pad), max_lat: String(lat + pad),
        min_lng: String(lng - pad), max_lng: String(lng + pad),
      })
      const res = await fetchWithAuth(`${API_URL}/api/map/parcel-sale-dots?${qs.toString()}`)
      if (res.ok) {
        const data = await res.json()
        for (const d of (data?.dots || []) as any[]) {
          const held = durableDotsByIdRef.current.get(d.id)
          if (!held || d.display == null) continue
          if ((held.properties as any)?.display == null) {
            held.properties = { ...(held.properties as any), display: d.display, price_mode: d.price_mode ?? (held.properties as any)?.price_mode ?? null }
            if (d.id === uuid) got = true
          }
        }
        if (got) recomputeCoincidentDeeds()
      }
    } catch {/* asked again later */}
    // Text arrived: forget the ask (a filter change may reload this dot without it).
    // No text: wait before asking again so a failing request can never loop.
    if (got) deedDisplayAskedRef.current.delete(uuid)
    else setTimeout(() => deedDisplayAskedRef.current.delete(uuid), 30000)
  }

  const fetchDurableDotsForBounds = useCallback(async (
    bounds: { south: number; north: number; west: number; east: number },
    opts?: { bypassZoomGate?: boolean; county?: string },
  ): Promise<PointLike[] | undefined> => {
    const map = mapRef.current
    if (!map) return
    // OWNER RULING 2026-07-25: comp mode's floor now matches explore's —
    // DURABLE_DOT_MIN_ZOOM (9) in BOTH modes (was REGRID_MIN_ZOOM=11 in
    // comp mode — see the mount effect above). Gating the fetch itself
    // (not just the layer's minzoom) avoids firing bbox requests below
    // the zoom range the layer will actually render.
    // Never an inside-out, zero-area or non-number box (owner 12/23) — the
    // settled camera's moveend asks again with a real one.
    if (!isUsableBox(bounds)) return
    const zoomFloor = durableDotMinZoom()
    if (!opts?.bypassZoomGate && map.getZoom() < zoomFloor) return
    // Zoomed far out during a search: never ask for a continent of dots.
    if (bounds.north - bounds.south > SALE_DOTS_MAX_SPAN_LAT || bounds.east - bounds.west > SALE_DOTS_MAX_SPAN_LNG) return
    // CEILING REMOVED 2026-08-03 (owner bug report — reverts the
    // 2026-07-26 ceiling): that cap assumed PARCEL_SALE_PLUS_LAYER (live
    // Regrid-tile dots) took over at z>=REGRID_MIN_ZOOM, but that layer's
    // filter is location-blind (buildRegridSaleDotFilter has no
    // county/state check) — it showed EVERY county's dots once zoomed
    // in far enough to see Regrid's parcel lines, ignoring an active
    // county filter. PARCEL_SALE_PLUS_LAYER is now disabled
    // (REGRID_SALE_PINS_ENABLED = false) and DURABLE_DOT_LAYER is
    // uncapped again, so this fetch must keep running above
    // REGRID_MIN_ZOOM too, or panning at high zoom would stop
    // accumulating dots for the layer that's now rendering there.
    if (!map.getSource(DURABLE_DOT_SOURCE)) return
    // Defensive re-assertion (owner ask 2026-07-21): visibility is set by
    // the dedicated filter-reactive effect above, but every moveend/pan-
    // triggered call into this function re-checks it too, so a stale
    // 'visible' state can never survive a pan even if something else
    // touched this layer's layout between renders.
    try {
      // Owner-search gate (owner bug report 2026-07-24): OR'd in via the
      // ref, not the ownerSearchActive const, since this is a stable
      // useCallback([] deps) that can't close over state — see
      // ownerSearchActiveRef's declaration up near ownerParcelsChip.
      // Panning during an owner search must never resurrect these dots.
      // regridConfigRef (not the regridConfig state) for the same
      // stable-deps reason — see its declaration.
      // Same backend-authoritative override as the filter-reactive effect
      // above — filtersRef.current mirrors appliedFilters (only moves at
      // Apply/Reset/chat-commit, see the "Apply-atomic model" note on the
      // moveend effect below), so reading includeParcelDots off it here
      // is equivalent, just via the stable ref this stable-deps callback
      // requires.
      const hideForFilters = (
        filtersRef.current.includeParcelDots != null
          ? !filtersRef.current.includeParcelDots
          : shouldHideParcelDotsForFilters({
              ...filtersRef.current,
              parcelDataScope: resolveParcelDataScope(filtersRef.current.stateFilter, regridConfigRef.current?.parcel_data_states),
            })
      ) || ownerSearchActiveRef.current || !salesShownRef.current
      // Below the old floor, never download dots the filters hide.
      if (hideForFilters && !opts?.bypassZoomGate && zoomFloor === CIRCLES_STOP_ZOOM && !subjectTractIdRef.current
        && map.getZoom() < DURABLE_DOT_MIN_ZOOM) return
      const inComp = !!subjectTractIdRef.current
      // Same one helper the filter-reactive effect uses — the pan path
      // must never compute this differently from the effect, which is
      // exactly how the "+" ended up hidden over a visible dot.
      syncDurableDotLayers(map, DURABLE_DOT_LAYER, DURABLE_DOT_PLUS_LAYER, durableDotDrawZoom(), {
        inComp,
        hide: hideForFilters,
        // Same data-filter exception as the mount effect above — the pan
        // path must never compute this differently.
        maxZoom: (REGRID_SALE_PINS_ENABLED && !parcelDataDotFiltersActive(filtersRef.current)) ? durableDotMaxZoom() : 24,
      })
    } catch {/* layer torn down */}
    // Show Sales off (owner 12/24): no dots are fetched, so the map is
    // lighter too (a live Goat Search counts as shown, see salesShown).
    if (!salesShownRef.current) return
    const { from, to, upcomingOnly } = resolveDateWindow(filtersRef.current)
    // An "upcoming" date window (e.g. the Goat Search "auctions in Kansas
    // today") is an AUCTION-date concept. On the explore map it correctly
    // means "no recorded past sale can qualify", so the block below wipes
    // the dots. In COMP mode those past sales are the entire point — they
    // are the comparables being added to the report — so an upcoming window
    // must not apply to them at all.
    //
    // This is why searching and then clicking Find Comps left no "+" dots:
    // the accumulator was cleared and the fetch skipped outright. Clearing
    // the search fixed it only because that reset dateRange back to 'all'.
    const inCompDots = !!subjectTractIdRef.current
    if (upcomingOnly && !inCompDots) {
      // Same rule as buildRegridSaleDotFilter: "upcoming" can't match
      // recorded past sales — nothing can qualify, so clear BOTH the
      // layer and the accumulator (unlike a plain zoom-out/pan, this is
      // a real "no dots qualify" state, not a viewport gap).
      durableDotsByIdRef.current.clear(); durableDotsPushedSizeRef.current = -1
      // Coincident-deed suppression must reset in lockstep — with the
      // accumulator empty, recomputeCoincidentDeeds clears tractDeeds and
      // writes the (now-empty) source data in one pass instead of a raw
      // setData(EMPTY_FC) that would leave stale folded deeds in the panel.
      recomputeCoincidentDeeds()
      return
    }
    const gen = ++durableDotsGenRef.current
    // The bump above already made any older dots request's answer useless —
    // stop that download instead of letting it run to the end (12/19). Our
    // own signal switches off fetchWithAuth's 20 s timeout, so arm the same
    // 20 s here.
    const dotsAc = durableDotsSlotRef.current.next()
    const dotsTimer = setTimeout(() => { try { dotsAc.abort() } catch {/* settled */} }, 20_000)
    // Balanced increment/decrement guard for the in-flight counter that drives
    // the "Loading Ground" badge. Set true only once the increment below runs,
    // so a throw before it can't cause a spurious decrement in the finally.
    let counted = false
    try {
      // Task #30: dots used to ignore the filter panel entirely (bbox
      // only) — filtering to a county/township or a non-Sold status
      // still showed dots everywhere. buildFilterParams already
      // produces the same location/status/acreage/price/date params
      // the tract fetch sends; the backend now understands them for
      // this endpoint too (see get_map_parcel_sale_dots in main.py).
      const filterParams = buildFilterParams(filtersRef.current, regridConfigRef.current?.parcel_data_states, allowedStates)
      const qs = new URLSearchParams({
        min_lat: String(bounds.south),
        max_lat: String(bounds.north),
        min_lng: String(bounds.west),
        max_lng: String(bounds.east),
        ...filterParams,
      })
      // has_polygon is a tract-only concept (dots have no polygon) —
      // strip it so it doesn't silently no-op server-side.
      qs.delete('has_polygon')
      if (opts?.county) qs.set('county_name', opts.county)
      // This build can ask again for one dot's print text (fetchDeedDisplayRef),
      // so the server may leave it out of a very wide view.
      qs.set('lite_ok', '1')
      // Strip the SERVER-side date window too when it's an upcoming-auction
      // one and we're in comp mode. buildFilterParams turns "upcoming" into
      // date_from = today, which would make the endpoint return only sales
      // dated today or later — i.e. nothing. Same rule as the client-side
      // filter below; both halves have to agree or the fetch comes back
      // empty and the layer has nothing to draw.
      if (upcomingOnly && inCompDots) { qs.delete('date_from'); qs.delete('date_to') }
      // COMP MODE IS EXEMPT from the default 6-year parcel window. Owner
      // 2026-08-13: "do not change the comp report map because we are going to
      // leave it as-is." On this site the comp report map IS this component
      // with a subject tract set (there is no separate ComparablesMap), and as
      // the note above says, old recorded sales are the entire point of the
      // comparables flow — capping them at 6 years would gut it.
      if (inCompDots) qs.delete('parcel_sale_from')
      // Only the actual network fetch drives the loading indicator — every
      // early return above (no map, zoom gate, no source, upcomingOnly) is
      // BEFORE this point and never sets it, so a superseded/gated call can
      // never leave the wordmark stuck on. finally below always clears it
      // for the latest generation, covering the early `return`s after this
      // line (!res.ok, stale gen) as well as the success path.
      durableDotsInflightRef.current += 1
      counted = true
      setDotsLoading(true)
      const res = await fetchWithAuth(`${API_URL}/api/map/parcel-sale-dots?${qs.toString()}`, { signal: dotsAc.signal })
      if (!res.ok) return
      const data = await res.json()
      if (gen !== durableDotsGenRef.current || dotsAc.signal.aborted) return // stale — a newer fetch OR filter change superseded this one
      const dots: any[] = data?.dots || []
      const filtered = dots.filter(d => {
        if (d.lat == null || d.lng == null) return false
        if (d.acres == null || d.acres < DURABLE_DOT_MIN_ACRES) return false
        // Same reasoning as the upcomingOnly guard above: an upcoming
        // auction window would exclude every historical sale, so it is not
        // applied to comp dots. A real user-chosen comp date range (a past
        // window) still filters normally, which is what the owner wants
        // filters for.
        const applyDates = !(upcomingOnly && inCompDots)
        if (applyDates && from && (!d.saledate || d.saledate < from)) return false
        if (applyDates && to && (!d.saledate || d.saledate > to)) return false
        return true
      })
      // Accumulate across pans; reset on filter change (owner: dots must
      // never reload once loaded). Merge this viewport's dots into the
      // id-keyed accumulator, then render the ENTIRE union — not just
      // what this fetch returned — so dots already loaded off-screen
      // never disappear/re-fetch when panned back into view.
      // CODE AUDITOR FIX (round 2): re-check gen immediately before the
      // merge, not only right after the response arrives — a filter
      // change bumps durableDotsGenRef too (see the moveend effect and
      // the chat-search effect below), so this guard also catches a
      // stale PRE-filter-change fetch that would otherwise pollute the
      // just-cleared accumulator with dots that no longer qualify.
      if (gen !== durableDotsGenRef.current) return
      for (const d of filtered) {
        // A wide view comes back without the print text (server: "lite"), so a
        // dot that already has its text keeps it.
        const held = durableDotsByIdRef.current.get(d.id)?.properties as any
        const heldDisplay = held?.display ?? null
        durableDotsByIdRef.current.set(d.id, {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [d.lng, d.lat] },
          properties: {
            id: d.id, saleprice: d.saleprice, saledate: d.saledate, acres: d.acres,
            // the server's print strings ride along (read from the ref, never queried back)
            display: d.display ?? heldDisplay, price_mode: d.price_mode ?? null,
            openedIn: opts?.county ?? held?.openedIn, // drawn below zoom 9 while that county is open
          },
        })
      }
      // recomputeCoincidentDeeds owns pushing the (possibly suppressed)
      // feature set to the GL source — see its definition above for why
      // a raw setData here would miss the comp-map coincident-dot fold.
      if (opts?.county) durableDotsPushedSizeRef.current = -1 // same dots, new tag: push them again
      recomputeCoincidentDeeds()
      return filtered
    } catch {/* transient fetch failure or stopped — next moveend (or the caller) retries */}
    finally {
      clearTimeout(dotsTimer)
      durableDotsSlotRef.current.done(dotsAc)
      // Clear the "Loading Ground" badge off the IN-FLIGHT COUNTER, not the
      // fetch generation. The old clear was gen-gated (`gen === current`), so a
      // superseded fetch skipped it entirely and relied on its replacement to
      // own the badge — but that replacement is often a gated-out zoom/no-source
      // early return that bumps the gen and never clears, leaving the badge
      // stuck ~45s (owner 2026-07-27) even though the fetch is ~0.35s. The
      // counter clears the moment NO durable fetch is in flight — reliably,
      // regardless of supersession. We still wait for the map's next 'idle' so
      // the badge covers the dot RENDER (not just the fetch — a dense county can
      // draw up to ~10k dots), with a hard cap so it can never stick, and a
      // final in-flight recheck so a fetch that starts mid-wait keeps it up.
      // `counted` keeps the increment/decrement balanced even if a throw landed
      // before the increment above.
      if (counted) {
        durableDotsInflightRef.current = Math.max(0, durableDotsInflightRef.current - 1)
        if (durableDotsInflightRef.current === 0) {
          const map = mapRef.current
          if (!map) {
            setDotsLoading(false)
          } else {
            let done = false
            const clearBadge = () => {
              if (done) return
              done = true
              try { map.off('idle', clearBadge) } catch {/* map torn down */}
              clearTimeout(cap)
              // A newer fetch may have started while we waited for 'idle' —
              // only drop the badge if nothing is in flight now.
              if (durableDotsInflightRef.current === 0) setDotsLoading(false)
            }
            // 9s hard cap (owner 2026-07-30 raised this from 5s and set mobile's
            // 12s to the same number, so the two surfaces match). This cap only
            // starts once the counter hit 0 — the
            // fetch(es) are already DONE, so it bounds only the render-settle
            // wait (GL circle layers draw in ms, so 'idle' virtually always
            // fires first); it never truncates an in-flight load. The debounced
            // (500ms) moveend fetch (~0.35s each) can't overlap, so the counter
            // returns to 0 between settles and this cap applies per settle.
            const cap = setTimeout(clearBadge, 9000)
            map.once('idle', clearBadge)
          }
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Pin zoom floors by mode (pinMinZoom). Goat Search (owner 11/13): while a
  // search is on the map its tract pins and sale dots show at any zoom.
  // Comp report (owner 11/16): while building one they show from z9 again,
  // as before 11/12, and the Regrid-tile dots take over at z11. Either way
  // the dots then load for the current view. Leaving both restores the
  // Explore floors (z12) exactly.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const mode = { search: searchActive, comp: !!subjectTractId, filteredFrom }
    const tractFloor = Math.min(pinMinZoom(mode, TRACT_PIN_MIN_ZOOM), drawnCounty?.from ?? Infinity)
    // A filter alone brings the pins, not their price labels: those pile up
    // on each other this far out, so they keep their zoom.
    const labelFloor = pinMinZoom({ ...mode, filteredFrom: null }, TRACT_PIN_MIN_ZOOM)
    for (const id of ['tract-pin-circles', 'tract-pin-labels', 'tract-pin-labels-auction', 'tract-pin-dots-auction-keepout', 'tract-pin-plus']) {
      try { if (map.getLayer(id)) map.setLayerZoomRange(id, /label|keepout/.test(id) ? labelFloor : tractFloor, 24) } catch {/* torn down */}
    }
    try {
      if (map.getLayer(DURABLE_DOT_LAYER)) {
        const fade: any = saleDotFade(durableDotDrawZoom())
        map.setPaintProperty(DURABLE_DOT_LAYER, 'circle-opacity', fade)
        map.setPaintProperty(DURABLE_DOT_LAYER, 'circle-stroke-opacity', fade)
        const own = openedFilter(drawnCounty, ['==', ['get', 'openedIn'], drawnCounty?.name ?? '']) as any
        map.setFilter(DURABLE_DOT_LAYER, own)
      }
    } catch {/* torn down */}
    try {
      for (const SALE_ID of parcelLayers(map, 'sale')) {
        map.setLayerZoomRange(SALE_ID, tileDotMinZoom(mode, REGRID_OWNER_LABEL_MIN_ZOOM), 24)
      }
    } catch {/* torn down */}
    if (mode.search || mode.comp) {
      const b = map.getBounds()
      void fetchDurableDotsForBounds({ south: b.getSouth(), north: b.getNorth(), west: b.getWest(), east: b.getEast() })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchActive, subjectTractId, mapLoaded, filteredFrom, drawnCounty])

  // Mailings closed: load the pins its map did without.
  const mailingsWasOpenRef = useRef(false)
  useEffect(() => {
    const was = mailingsWasOpenRef.current
    mailingsWasOpenRef.current = mailingsOpen
    const map = mapRef.current
    if (!was || mailingsOpen || !map || !hasActiveFiltersRef.current) return
    const b = map.getBounds()
    void fetchDurableDotsForBounds({ south: b.getSouth(), north: b.getNorth(), west: b.getWest(), east: b.getEast() })
  }, [mailingsOpen, fetchDurableDotsForBounds])

  // A count circle was clicked: show that county's matching sales and tracts
  // (what its number counts), wherever they are in the county.
  const openCountyCircleRef = useRef<(state: string, county: string, center: [number, number]) => void>(() => {})
  openCountyCircleRef.current = async (state, county, center) => {
    const map = mapRef.current
    if (!map) return
    if (ownerSearchActive) { // owner results hide the pink pins: same move as before
      map.easeTo({ center, zoom: 10, duration: 800 })
      return
    }
    const isLatest = circleClickRef.current.begin()
    const searchAtClick = searchActiveRef.current
    const name = clickedCountyName(state, county)
    const outline = countySearchBounds([name], '', await loadCountyOutlines(), STATE_FIPS_TO_ABBR)
    const area = outline ? padArea(outline)
      : { south: center[1] - 1, north: center[1] + 1, west: center[0] - 1, east: center[0] + 1 }
    if (!isLatest()) return
    const wantDots = salesVis.countyCountAddsSaleDots && !hideParcelDotsForFilters
      && filtersRef.current.dateRange !== 'upcoming'   // past sales never match an upcoming window
    const [dots, countyTracts] = await Promise.all([
      wantDots ? fetchDurableDotsForBounds(area, { bypassZoomGate: true, county: name }) : undefined,
      loadTractsForBounds({ min_lat: area.south, max_lat: area.north, min_lng: area.west, max_lng: area.east }, name),
    ])
    // The user moved, clicked another circle, changed the filters or opened
    // another mode meanwhile: the map is theirs.
    if (!isLatest() || mapRef.current !== map || mapInteractionSuspendedRef.current
      || subjectTractIdRef.current || searchActiveRef.current !== searchAtClick) return
    const complete = countyTracts && (dots || !wantDots)
    // No answer, or nothing found: frame the whole county and leave its circle on.
    const found = (complete && pointsBox([
      ...(dots ?? []),
      ...countyTracts.map(t => {
        const at = resolveTractDotLngLat(t.latitude, t.longitude, t.polygon_coordinates)
        return { lat: at?.[1], lng: at?.[0] }
      }),
    ])) || null
    const box = found ?? area
    const bounds: [[number, number], [number, number]] = [[box.west, box.south], [box.east, box.north]]
    // more room at the top: the menu bar lies over the map
    const fit = { padding: { top: 100, bottom: 60, left: 60, right: 60 }, maxZoom: COUNTY_CLICK_MAX_ZOOM }
    const from = found ? openedFrom(map.cameraForBounds(bounds, fit)?.zoom ?? CIRCLES_STOP_ZOOM) : null
    map.fitBounds(bounds, { ...fit, duration: 800 })
    setOpenedCounty(from == null ? null : { state, county, name, from, tractIds: (countyTracts ?? []).map(t => t.id) })
  }
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const click = circleClickRef.current
    const onMoveStart = () => click.cancel()
    const onMoveEnd = () => setOpenedCounty(o => openedAfterMove(o, map.getZoom()))
    map.on('movestart', onMoveStart)
    map.on('moveend', onMoveEnd)
    return () => { map.off('movestart', onMoveStart); map.off('moveend', onMoveEnd) }
  }, [mapLoaded])

  // Map versions (public_sources/map_flip.py): a county update moves its state's map pointer in the
  // SAME database commit as the parcels, dots and labels. Every minute while the map is open (and
  // whenever a parcel response names a newer version) a state on screen whose version moved switches
  // its tiles to that version's file in place (setTiles: tiles on screen stay until the new ones are
  // drawn), the API dots are read again, and the open panel re-reads its record — tiles, dots, labels
  // and panel all come from the one committed version. Off unless the config names versions.
  const fetchDurableDotsRef = useRef(fetchDurableDotsForBounds)
  fetchDurableDotsRef.current = fetchDurableDotsForBounds
  useEffect(() => {
    if (!mapLoaded) return
    let cancelled = false
    const apply = (versions: MapVersions | null | undefined) => {
      const prev = latestRegridConfigRef.current
      const map = mapRef.current
      if (!prev || !map || !versions) return
      const next = withMapVersions(prev, versions)
      if (next === prev) return
      const moved = Object.keys(next.state_tiles?.states || {}).filter(
        (st) => next.state_tiles!.states[st]?.version !== prev.state_tiles?.states?.[st]?.version)
      latestRegridConfigRef.current = next
      if (!refreshParcelSourceTiles(map, prev, next)) setRegridConfig(next)
      try {
        const b = map.getBounds()
        void fetchDurableDotsRef.current({ south: b.getSouth(), north: b.getNorth(), west: b.getWest(), east: b.getEast() })
      } catch {/* torn down */}
      try { window.dispatchEvent(new CustomEvent(MAP_VERSION_MOVED_EVENT, { detail: { states: moved } })) } catch {/* old browser */}
    }
    const poll = async () => {
      const cfg = latestRegridConfigRef.current
      if (cancelled || !cfg?.state_tiles?.url_template_versioned) return
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      try {
        const res = await fetchWithAuth(`${API_URL}/api/regrid/map-versions`)
        if (!res.ok || cancelled) return
        const body = await res.json()
        apply(body?.versions)
      } catch {/* the next poll tries again */}
    }
    const onParcel = (e: Event) => apply((e as CustomEvent).detail?.versions)
    const timer = setInterval(() => { void poll() }, MAP_VERSION_POLL_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') void poll() }
    window.addEventListener(MAP_VERSIONS_EVENT, onParcel)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      clearInterval(timer)
      window.removeEventListener(MAP_VERSIONS_EVENT, onParcel)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [mapLoaded])

  // Fetch durable dots on moveend at every zoom >= DURABLE_DOT_MIN_ZOOM, no
  // upper bound, in BOTH explore and comp mode (AUDIT FIX 2026-07-04 round
  // 2 — the owner directive has no comp-mode exception). At high zoom the
  // viewport is tiny so the row count fetched stays small on its own, and
  // no row cap is ever applied (owner standing rule).
  // No cache cells (unlike tract loading) — the payload is tiny points,
  // so one bbox request per settle is cheap. Applies the SAME saledate
  // windowing the live Regrid sale-dot filter uses (resolveDateWindow),
  // relevant only while PARCEL_SALE_PLUS_LAYER still exists as a
  // (now-hidden) layer in comp mode — see that layer's mode-sync effect.
  //
  // Debounced + generation-guarded the same way handleMoveEnd debounces
  // loadTractsForBounds above: rapid pan/zoom fires many moveends, and
  // without a debounce + staleness guard a slow early response could
  // land AFTER a fresher one and overwrite the dot layer with outdated
  // bounds' data. durableDotsGenRef increments on every actual fetch
  // kickoff; a response only applies if it's still the latest generation.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return

    // CODE AUDITOR FIX (gen race, 2026-07-09): while a chat search is in
    // flight, the chat-search-apply effect already cleared the
    // accumulator and captured its OWN gen inside fetchDurableDotsForBounds
    // (see that effect — it fires FIRST, since it's declared earlier and
    // its setFilters call is what triggers THIS effect's re-run in the
    // same commit). If this effect unconditionally cleared + bumped the
    // gen again here, it would invalidate that already-in-flight,
    // correctly-scoped fetch: React flushes this effect's body
    // synchronously, well before either fetch's network response
    // arrives, so durableDotsGenRef would already have moved past the
    // chat fetch's captured gen by the time that response lands — its
    // staleness check (`gen !== durableDotsGenRef.current`) would then
    // discard a perfectly good result as "stale," dots would never
    // populate from the parallel fetch, and the only thing left to
    // populate them would be the OLD moveend-after-fitBounds path —
    // exactly the ~10s-lag behavior this was supposed to fix. (The
    // previous version of this guard only skipped the fetch KICKOFF
    // below, not this clear/bump — that was the bug: the bump still ran.)
    //
    // So: skip the clear + gen-bump entirely while chatSearchingRef is
    // true — the chat effect already did its own clear before calling
    // fetchDurableDotsForBounds, so no stale dots survive. Off a normal
    // (non-chat) filter-panel change, chatSearchingRef is false and this
    // runs exactly as before: clear, bump, debounced viewport fetch.
    if (!chatSearchingRef.current) {
      // Accumulate across pans; reset on filter change (owner: dots must
      // never reload once loaded). This effect's own re-run (its deps are
      // the filter fields below) IS the filter-change signal, so clearing
      // the accumulator here — once per effect run, before the first fetch
      // — drops the old union exactly when the qualifying set can differ.
      durableDotsByIdRef.current.clear(); durableDotsPushedSizeRef.current = -1
      // Same rationale as the chat-search-apply clear above: a filter
      // change invalidates the old coincident-deed fold too (different
      // dots/tracts may qualify now) — un-suppress any hidden labels,
      // not just the local bookkeeping.
      clearAllDeedSuppression()
      // CODE AUDITOR FIX (round 2): bumping the gen ONLY at fetch kickoff
      // (below) doesn't protect against a fetch that was in flight from the
      // PREVIOUS filter — that response's gen was already "latest" the
      // instant it fired, so the staleness check at response-time passed
      // and it merged filter-violating dots into the just-cleared
      // accumulator. Bumping here too, on every effect re-run (= every
      // filter change), immediately invalidates any older in-flight fetch's
      // captured gen before it ever gets to the merge step.
      durableDotsGenRef.current++
    }

    const fetchDurableDots = () => {
      if (durableDotsDebounceRef.current) clearTimeout(durableDotsDebounceRef.current)
      durableDotsDebounceRef.current = setTimeout(() => {
        const b = map.getBounds()
        fetchDurableDotsForBounds({ south: b.getSouth(), north: b.getNorth(), west: b.getWest(), east: b.getEast() })
      }, 500)
    }

    // TIMING FIX (owner complaint 2026-07-09): a chat search already owns
    // the dots fetch for this filter change (see the chat-search-apply
    // effect, which fires fetchDurableDotsForBounds immediately with its
    // own qbbox, in parallel with the tract fetch). Firing the debounced
    // viewport-based fetch here TOO would race it — the map's camera is
    // still at its PRE-search position/zoom when this effect runs (the
    // fitBounds animation hasn't started yet), so this fetch would either
    // no-op (zoom < DURABLE_DOT_MIN_ZOOM) or fetch the wrong region. Skip
    // the initial kickoff during an active chat search; 'moveend' stays
    // registered so once fitBounds' animation completes AND the search
    // has settled, a normal pan resumes the usual debounced-refresh
    // behavior with no missed refresh (this is a harmless top-up fetch
    // against the already-populated set, not a second source of truth).
    if (!chatSearchingRef.current) {
      fetchDurableDots()
    }
    map.on('moveend', fetchDurableDots)
    return () => {
      map.off('moveend', fetchDurableDots)
      if (durableDotsDebounceRef.current) clearTimeout(durableDotsDebounceRef.current)
    }
  }, [
    // Apply-atomic model (owner spec, 2026-07-25): every field below reads
    // appliedFilters, NOT the draft `filters` — this effect's body reads
    // filtersRef.current (which only moves at Apply/Reset/chat-commit),
    // so its dep array must match: durable dots refetch ONLY on Apply,
    // never while the panel is being edited. If this drifted back to
    // `filters.*`, editing the draft would clear+refetch dots again,
    // which is exactly the "nothing until Apply" rule this whole
    // rearchitecture exists to enforce.
    mapLoaded,
    appliedFilters.dateRange, appliedFilters.dateFrom, appliedFilters.dateTo,
    appliedFilters.stateFilter, appliedFilters.countyFilters, appliedFilters.townshipFilters,
    appliedFilters.statuses,
    appliedFilters.acreageMin, appliedFilters.acreageMax,
    appliedFilters.salePriceMin, appliedFilters.salePriceMax,
    // The rest of buildFilterParams' surface (2026-07-09 audit): without
    // these, a chat search that changes ONLY e.g. seller/listingType (no
    // state/status/date/county/acreage/price change) never clears the
    // accumulator — stale dots from the PREVIOUS filter set keep
    // rendering, unfiltered, until some other dimension happens to
    // change too. The backend endpoint itself doesn't understand
    // seller/buyer/companyName/listingType yet (parcel_sale_dots has no
    // such columns — see get_map_parcel_sale_dots in ground-goat-backend
    // main.py), so those specific fields can't actually narrow this
    // layer server-side, but re-running on every filter change at least
    // stops old, no-longer-matching dots from lingering on screen.
    appliedFilters.landTypes, appliedFilters.listingType,
    appliedFilters.pctTillableMin, appliedFilters.pctTillableMax,
    appliedFilters.tillableAcresMin, appliedFilters.tillableAcresMax,
    appliedFilters.soilRatingMin, appliedFilters.soilRatingMax,
    appliedFilters.pricePerAcreMin, appliedFilters.pricePerAcreMax,
    appliedFilters.askingPriceMin, appliedFilters.askingPriceMax,
    appliedFilters.pricePerSoilRatingMin, appliedFilters.pricePerSoilRatingMax,
    appliedFilters.nearLat, appliedFilters.nearLng, appliedFilters.radiusMiles,
    appliedFilters.cornersMin, appliedFilters.cornersMax,
    appliedFilters.companyName, appliedFilters.buyer, appliedFilters.seller,
    appliedFilters.hasHouse, appliedFilters.hasBuildings, appliedFilters.keyword,
    appliedFilters.includeParcelDots,
    fetchDurableDotsForBounds,
  ])

  // Show Sales turned back on (owner 12/24): load the dots for the view now
  // (none were fetched while it was off), without waiting for a pan.
  const prevSalesShownRef = useRef(salesShown)
  useEffect(() => {
    const was = prevSalesShownRef.current
    prevSalesShownRef.current = salesShown
    const map = mapRef.current
    if (!map || !mapLoaded || was || !salesShown) return
    const b = map.getBounds()
    void fetchDurableDotsForBounds({ south: b.getSouth(), north: b.getNorth(), west: b.getWest(), east: b.getEast() })
  }, [salesShown, mapLoaded, fetchDurableDotsForBounds])

  // Show Sales (owner 12/26): the white parcel labels print the last sale
  // ("Sold: date", "$/Acre") only while sales are shown. Find Comps and a
  // live Goat Search count as shown (salesShown), so theirs never change.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    try {
      for (const id of parcelLayers(map, 'label')) {
        map.setLayoutProperty(id, 'text-field', parcelLabelTextField('Sold: ', salesShown))
      }
    } catch {/* layer torn down */}
  }, [salesShown, mapLoaded, regridConfig])

  // Re-run the coincident-deed fold whenever the loaded tract set changes
  // (new tract polygons arrive as the user pans, so a dot fetched BEFORE
  // its overlapping tract's polygon loaded needs a second pass once that
  // polygon shows up) or comp mode toggles on/off (subjectTractId). The
  // durable-dots effects above already call recomputeCoincidentDeeds every
  // time the DOT side of the pair changes; this is the TRACT side.
  useEffect(() => {
    recomputeCoincidentDeeds()
  }, [tracts, subjectTractId, recomputeCoincidentDeeds])

  // Retry the owner TILE lookup (see recomputeCoincidentDeeds) once the
  // Regrid tile covering a coincident dot's point finishes loading — a
  // dot can be detected (point-in-polygon needs only the tract polygon +
  // the dot's own lat/lng, both already in hand) before its tile has
  // actually loaded, so the very first recompute pass for it leaves
  // owner pending (ownerLoading:true, ONLY acres/$/date shown).
  //
  // AUDIT FIX (HIGH — infinite idle loop): this used to ALSO listen on
  // 'idle' as a catch-all, unconditionally calling recompute on every
  // idle tick. recomputeCoincidentDeeds calls src.setData, and a GL
  // source setData briefly leaves the map "not idle" and then re-fires
  // 'idle' once it settles — idle -> recompute -> setData -> idle was an
  // infinite loop for the entire time comp mode was active (continuous
  // repaint/CPU churn + a React re-render every tick). recompute is now
  // idempotent on its own (see its diff-by-value guards), which alone
  // breaks the loop, but 'idle' fires far more often than genuinely
  // useful here, so it's removed entirely rather than relying only on
  // the idempotency check to make each tick a no-op. Listening ONLY on
  // 'sourcedata' for the specific source we care about, AND only while
  // something is still actually pending, means this effect goes
  // completely quiet once every coincident deed has resolved. Comp-mode-
  // only; doesn't even attach in explore mode.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded || !subjectTractId) return
    const hasPendingOwner = () => {
      for (const list of Array.from(tractDeedsRef.current.values())) {
        if (list.some(d => d.ownerLoading)) return true
      }
      return false
    }
    const onSourceData = (e: maplibregl.MapSourceDataEvent) => {
      if (!isParcelSourceId(e.sourceId) || !e.isSourceLoaded) return
      if (!hasPendingOwner()) return
      recomputeCoincidentDeeds()
    }
    map.on('sourcedata', onSourceData)
    return () => {
      map.off('sourcedata', onSourceData)
    }
  }, [mapLoaded, subjectTractId, recomputeCoincidentDeeds])

  // Regrid parcel fill / line / label layers.
  //
  // OWNER DECISION 2026-07-30: parcel tiles and their owner/acres labels
  // are BASE MAP REFERENCE, not search results. They must ALWAYS draw once
  // the user zooms past REGRID_MIN_ZOOM, whether or not each parcel would
  // satisfy the active filter or Goat Search. Only the DOTS answer to the
  // filter (see shouldHideParcelDotsForFilters + the durable-dot effects).
  //
  // Before this, buildRegridParcelFilter(appliedFilters) was pushed onto
  // these three layers, so filtering blanked the parcel grid underneath —
  // e.g. the "Upcoming" preset set upcomingOnly and hid EVERY parcel (a
  // recorded sale can't match a future auction), leaving the user zoomed
  // in on bare satellite with no boundaries to orient by.
  //
  // regridStateFilter STAYS. It is not a user filter — it's the
  // subscription state gate, and a subscriber must never see parcels
  // outside the states they pay for.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const expr: any = regridStateFilter ?? null
    for (const id of expandParcelLayerIds(map, REGRID_PARCEL_LAYER_IDS)) {
      if (map.getLayer(id)) {
        try { map.setFilter(id, expr as any) } catch {/* layer torn down */}
      }
    }
  }, [mapLoaded, regridStateFilter])

  // ─────────────────────────────────────────────────────────────────
  // Parcel-enrichment overlay (Hancock IL pilot)
  //
  // Toggles a green tillable-acres overlay + a per-parcel PI choropleth
  // (red→amber→green for low/mid/high productivity). Data comes from
  // /api/map/parcel-enrichment which 404s for everyone except me
  // (jmurphy@groundgoat.com) AND when the backend ENABLE_PARCEL_ENRICHMENT
  // flag is set. The button is also hidden for non-pilot accounts so
  // the unfinished feature doesn't appear in the UI for customers.
  //
  // Fetching is bbox-scoped + debounced on viewport changes; results
  // are stored as a single GeoJSON FeatureCollection swapped into the
  // tillable + parcel-fill sources via setData (no source/layer
  // teardown — much smoother than rebuilding on every pan).
  // ─────────────────────────────────────────────────────────────────
  const [enrichmentOverlay, setEnrichmentOverlay] = useState<boolean>(() => {
    try { return localStorage.getItem('gg_enrichment_overlay') === '1' } catch { return false }
  })
  // Which cropland / soil source feeds the visual:
  //   • 'cdl'        — USDA CDL 2024+2025 union, per-parcel intersected (default)
  //   • 'worldcover' — ESA WorldCover 2021 raw cropland polygons at 10 m
  //   • 'ssurgo'     — SSURGO mukey polygons clipped to FSA CLU + ≥65% CDL coverage
  //   • 'ssurgo_csb' — SSURGO clipped to FSA CLU + ≥65% CSB cropland coverage
  //                    (uses USDA Crop Sequence Boundaries instead of CDL for
  //                     the classification; should exclude waterway / house FSAs
  //                     that the CDL rule misclassifies as tillable)
  // Persisted in localStorage so the operator's last choice sticks
  // across reloads. WorldCover + SSURGO blobs are lazy-loaded.
  const [tillableSource, setTillableSource] = useState<'cdl' | 'worldcover' | 'ssurgo' | 'ssurgo_csb'>(() => {
    try {
      const v = localStorage.getItem('gg_tillable_source')
      // WorldCover toggle was removed from the cycle (slow lazy-load,
      // not the visual we want). If a user has it persisted, reset
      // to CDL on next load. The 'worldcover' type stays in the union
      // so the underlying WorldCover layers / visibility checks still
      // compile — they just never become visible because the toggle
      // can't land on 'worldcover' anymore.
      if (v === 'ssurgo') return 'ssurgo'
      if (v === 'ssurgo_csb') return 'ssurgo_csb'
      return 'cdl'
    } catch { return 'cdl' }
  })
  const worldcoverLoadedRef = useRef<boolean>(false)
  const ssurgoLoadedRef = useRef<boolean>(false)
  const ssurgoCsbLoadedRef = useRef<boolean>(false)
  // Cache of the latest viewport's enrichment payload, keyed loosely
  // by bbox-rounded so we don't refetch on micro-pans.
  const enrichmentLastBboxRef = useRef<string>('')
  const enrichmentAvailableRef = useRef<boolean>(true)

  // Tiny inline toast — used when user enables Soil Maps but the
  // current zoom is below the soils-layer minzoom (6). The soils
  // overlay won't render until they zoom in, so we tell them.
  const [zoomToast, setZoomToast] = useState<string | null>(null)
  const zoomToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const showZoomToast = useCallback((msg: string) => {
    setZoomToast(msg)
    if (zoomToastTimerRef.current) clearTimeout(zoomToastTimerRef.current)
    zoomToastTimerRef.current = setTimeout(() => setZoomToast(null), 4000)
  }, [])

  // Persistent toast: shown while an overlay is active AND zoom is below its useful min.
  const [zoomTooFar, setZoomTooFar] = useState<string | null>(null)
  // Loading spinner: shown while overlay tiles are still fetching.
  const [overlayLoading, setOverlayLoading] = useState<string | null>(null)

  // Track overlay tile loading state.
  const overlayLoadingRef = useRef<string | null>(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded || !baseOverlay) {
      setOverlayLoading(null)
      overlayLoadingRef.current = null
      return
    }
    // Determine which source IDs to watch for this overlay.
    const watchSources: string[] = (() => {
      switch (baseOverlay) {
        case 'ssurgo': return ['parcel-enrichment-ssurgo-soils']
        case 'crops': return ['csb-fields']
        case 'nccpi': return SOIL_PMTILES_STATES.map(st => `explore-nccpi-${st}`)
        case 'fsa': return FSA_PMTILES_STATES.map(st => `explore-fsa-${st}`)
        case 'engine': return ENGINE_PMTILES_STATES.map(st => `explore-engine-${st}`)
        case 'precip': return ['precip-src']
        default: return []
      }
    })()
    if (watchSources.length === 0) return

    const overlayLabel = (() => {
      switch (baseOverlay) {
        case 'ssurgo': return 'Soil Types'
        case 'nccpi': return 'NCCPI'
        case 'fsa': return 'FSA'
        case 'crops': return 'Crops'
        case 'precip': return 'Precipitation'
        default: return 'Overlay'
      }
    })()

    // Check if already loaded.
    const allLoaded = () => watchSources.every(sid => {
      const src = map.getSource(sid) as any
      return !src || map.isSourceLoaded(sid)
    })

    // Listeners registered when tiles are actually in-flight.
    let loadListenersActive = false
    const onData = (e: any) => {
      if (!watchSources.includes(e.sourceId)) return
      if (allLoaded()) {
        setOverlayLoading(null)
        overlayLoadingRef.current = null
      }
    }
    const onIdle = () => {
      if (allLoaded()) {
        setOverlayLoading(null)
        overlayLoadingRef.current = null
      }
    }
    const attachLoadListeners = () => {
      if (loadListenersActive) return
      loadListenersActive = true
      map.on('sourcedata', onData)
      map.on('idle', onIdle)
    }
    const detachLoadListeners = () => {
      if (!loadListenersActive) return
      loadListenersActive = false
      map.off('sourcedata', onData)
      map.off('idle', onIdle)
    }

    // Re-evaluate loading state when the user zooms or pans into range.
    // This handles the case where the overlay was enabled below its minzoom,
    // so no tiles were loading at effect setup time — they start loading only
    // after the user zooms in past the source minzoom.
    const checkLoadState = () => {
      if (allLoaded()) {
        // Nothing in-flight: hide spinner, detach load listeners.
        setOverlayLoading(null)
        overlayLoadingRef.current = null
        detachLoadListeners()
      } else {
        // Tiles are now loading — show spinner and wait for them to finish.
        setOverlayLoading(overlayLabel)
        overlayLoadingRef.current = overlayLabel
        attachLoadListeners()
      }
    }

    if (!allLoaded()) {
      // Tiles already loading at setup time — start spinner immediately.
      setOverlayLoading(overlayLabel)
      overlayLoadingRef.current = overlayLabel
      attachLoadListeners()
    }
    // Whether or not tiles are loading now, register zoom/move listeners so
    // we catch the transition when the user zooms past the source's minzoom.
    map.on('zoomend', checkLoadState)
    map.on('moveend', checkLoadState)

    return () => {
      map.off('zoomend', checkLoadState)
      map.off('moveend', checkLoadState)
      detachLoadListeners()
      setOverlayLoading(null)
      overlayLoadingRef.current = null
    }
  }, [baseOverlay, mapLoaded])

  // Sync baseOverlay (layer panel radio) → enrichmentOverlay / tillableSource.
  // This is separate from the soilMapsOpen effect so the layer panel
  // can drive the overlay independently of the nav-bar button.
  // 'nccpi'/'fsa'/null = categorical soils fill off.
  useEffect(() => {
    if (baseOverlay === 'crops' || baseOverlay === 'csb') {
      setEnrichmentOverlay(true)
      setTillableSource('ssurgo_csb')
    } else if (baseOverlay === 'ssurgo') {
      setEnrichmentOverlay(true)
      setTillableSource('ssurgo')
    } else {
      // null, 'nccpi', or 'fsa' = categorical soils fill off
      setEnrichmentOverlay(false)
    }
  }, [baseOverlay])

  // When the coverage list grows (e.g. the live fetch returns more
  // counties than the seed defaults), invalidate the per-variant
  // "already loaded" gates so the consumer effects re-fetch with the
  // expanded list. Without this, the soils/soils-csb/worldcover effects
  // bail on the first run with only the 4 pilots and never pick up
  // newly-deployed counties like McDonough.
  useEffect(() => {
    ssurgoLoadedRef.current = false
    ssurgoCsbLoadedRef.current = false
    worldcoverLoadedRef.current = false
    enrichmentAvailableRef.current = true
  }, [overlayCoverage])

  // Persist toggle state to localStorage.
  useEffect(() => {
    try { localStorage.setItem('gg_enrichment_overlay', enrichmentOverlay ? '1' : '0') } catch {}
  }, [enrichmentOverlay])
  useEffect(() => {
    try { localStorage.setItem('gg_tillable_source', tillableSource) } catch {}
  }, [tillableSource])

  // Register the source + layers (empty at first). They sit visible:false
  // until the toggle is on, so we can swap data with setData without
  // re-adding layers on every toggle flip.
  //
  // ONLY two layers now:
  //   • green fill on the tillable polygons (parcel ∩ CSB cropland),
  //     so trees / water / buildings show the satellite underneath.
  //   • red lines on the FSA 2008 CLU field outlines.
  //
  // The earlier per-parcel PI choropleth was painting WHOLE parcels
  // (including obvious wooded/water portions) — that's what the user
  // was correctly calling out. Removed entirely; PI lives in the
  // click-popup now, not on the map fill.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    if (!layersEnabled) return

    const SRC_TILLABLE = 'parcel-enrichment-tillable'
    const SRC_TILLABLE_WC = 'parcel-enrichment-tillable-worldcover'
    const SRC_FSA = 'parcel-enrichment-fsa-clu'
    const SRC_LABELS = 'parcel-enrichment-labels'
    const SRC_LABELS_WC = 'parcel-enrichment-labels-worldcover'
    const SRC_SOILS = 'parcel-enrichment-ssurgo-soils'
    const LYR_TILL_FILL = 'parcel-enrichment-tillable-fill'
    const LYR_TILL_FILL_WC = 'parcel-enrichment-tillable-worldcover-fill'
    const LYR_FSA_LINE = 'parcel-enrichment-fsa-clu-line'
    const LYR_LABELS = 'parcel-enrichment-labels-text'
    const LYR_LABELS_WC = 'parcel-enrichment-labels-worldcover-text'
    const LYR_SOILS_FILL = 'parcel-enrichment-ssurgo-soils-fill'
    const LYR_SOILS_LINE = 'parcel-enrichment-ssurgo-soils-line'
    const LYR_SOILS_LABEL = 'parcel-enrichment-ssurgo-soils-label'

    if (!map.getSource(SRC_TILLABLE)) {
      map.addSource(SRC_TILLABLE, {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      })
    }
    if (!map.getSource(SRC_TILLABLE_WC)) {
      map.addSource(SRC_TILLABLE_WC, {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      })
    }
    if (!map.getSource(SRC_FSA)) {
      map.addSource(SRC_FSA, {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      })
    }
    if (!map.getSource(SRC_LABELS)) {
      map.addSource(SRC_LABELS, {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      })
    }
    if (!map.getSource(SRC_LABELS_WC)) {
      map.addSource(SRC_LABELS_WC, {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      })
    }
    if (!map.getSource(SRC_SOILS)) {
      // Vector tile source backed by the FastAPI MVT endpoint. Each
      // tile only ships the soil polygons in that tile's bounds, so
      // 316 counties is no different from 1 county on the client side.
      // Replaces the old fetch-every-county GeoJSON merge that crashed
      // browsers past ~6 counties.
      // Source minzoom 10 sits between the tract-pin tier
      // (TRACT_TIER_MIN=9) and the Regrid tier (REGRID_MIN_ZOOM=11).
      // Layers fade their opacity from 0 → full across z=10 → z=11.5,
      // so the overlay smoothly materializes as the user zooms in
      // rather than popping on. Source minzoom matches the fade
      // start so tiles are pre-fetched in the fade-in window.
      // Empirical cost per MVT tile at central-IL bounds:
      //   z=8 → 12 MB, 8.0s server-time per tile (~16 in a viewport)
      //   z=9 → 2.8 MB, 0.6s
      //   z=10 → 76 KB, 70ms       ← chosen (fade start)
      //   z=11 → 45 KB, 70ms
      //   z=12 → 23 KB, 60ms
      map.addSource(SRC_SOILS, {
        type: 'vector',
        tiles: [`${API_URL}/api/tiles/soils/{z}/{x}/{y}.mvt`],
        minzoom: 6,
        maxzoom: 16,
      })
    }
    // ── Per-state PMTiles sources for Soil Types + NCCPI overlays ───
    // Register pmtiles protocol if not already done (the admin parcel
    // overlay effect also registers it, but may not have run yet if
    // the user isn't an admin or adminParcelOverlay is off).
    const w = window as any
    if (!w.__ggPmtilesRegistered) {
      maplibregl.addProtocol('pmtiles', new PMTilesProtocol().tile as any)
      w.__ggPmtilesRegistered = true
    }
    // Track per-state source/layer IDs so cleanup can remove them all.
    const soilPmSourceIds: string[] = []
    const soilPmLayerIds: string[] = []
    const nccpiPmSourceIds: string[] = []
    const nccpiPmLayerIds: string[] = []
    const soilsFullFillLayerIds: string[] = []

    for (const st of SOIL_PMTILES_STATES) {
      // ── Soil Types (ssurgo / all-land) ────────────────────────────
      // Each state gets its own pmtiles source + fill + line layers.
      // source-layer must be 'soils' (matches the pmtiles archive).
      const soilSrcId = `soils-full-${st}`
      const soilFillId = `soils-full-fill-${st}`
      const soilLineId = `soils-full-line-${st}`
      if (!map.getSource(soilSrcId)) {
        map.addSource(soilSrcId, {
          type: 'vector',
          url: `pmtiles://${TILES_BASE_URL}/tiles/${st}_soils.pmtiles`,
        } as any)
      }
      soilPmSourceIds.push(soilSrcId)
      if (!map.getLayer(soilFillId)) {
        map.addLayer({
          id: soilFillId,
          type: 'fill',
          source: soilSrcId,
          'source-layer': 'soils',
          minzoom: 6,
          layout: {
            visibility: (enrichmentOverlay && tillableSource === 'ssurgo') ? 'visible' : 'none',
          },
          paint: {
            // 16-color categorical palette keyed on mukey % 16.
            // mukey is a STRING in PMTiles-encoded vector tiles — wrap
            // with to-number so the % operator works correctly.
            'fill-color': [
              'step',
              ['%', ['to-number', ['get', 'mukey'], 0], 16],
              '#c94040',   // 0  — red (dark)
              1,  '#d4753a', // 1  — orange (dark)
              2,  '#c4b030', // 2  — yellow (dark)
              3,  '#5aaa2e', // 3  — lime (dark)
              4,  '#29a068', // 4  — teal (dark)
              5,  '#2878c8', // 5  — blue (dark)
              6,  '#6050c0', // 6  — violet (dark)
              7,  '#b03890', // 7  — magenta (dark)
              8,  '#e06060', // 8  — red (light)
              9,  '#e0a060', // 9  — orange (light)
              10, '#d8d055', // 10 — yellow (light)
              11, '#80cc55', // 11 — lime (light)
              12, '#50c090', // 12 — teal (light)
              13, '#5598e0', // 13 — blue (light)
              14, '#9080d8', // 14 — violet (light)
              15, '#d060b0', // 15 — magenta (light)
            ],
            'fill-opacity': [
              'interpolate', ['linear'], ['zoom'],
              6, 0,
              7, 0.60,
            ],
          },
        })
      }
      soilPmLayerIds.push(soilFillId)
      soilsFullFillLayerIds.push(soilFillId)
      if (!map.getLayer(soilLineId)) {
        map.addLayer({
          id: soilLineId,
          type: 'line',
          source: soilSrcId,
          'source-layer': 'soils',
          minzoom: 6,
          layout: {
            visibility: (enrichmentOverlay && tillableSource === 'ssurgo') ? 'visible' : 'none',
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-color': 'rgba(0,0,0,0.12)',
            'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.4, 16, 1.2],
          },
        })
      }
      soilPmLayerIds.push(soilLineId)

      // ── NCCPI productivity choropleth ──────────────────────────────
      // Same per-state pmtiles archive — different paint keyed on the
      // 'nccpi' property (0..1 float). source-layer is 'soils' (same
      // archive). nccpi is a STRING in encoded tiles — wrap with
      // to-number to guarantee the interpolate expression works.
      const nccpiSrcId = `explore-nccpi-${st}`
      const nccpiFillId = `explore-nccpi-fill-${st}`
      const nccpiLineId = `explore-nccpi-line-${st}`
      if (!map.getSource(nccpiSrcId)) {
        map.addSource(nccpiSrcId, {
          type: 'vector',
          url: `pmtiles://${TILES_BASE_URL}/tiles/${st}_soils.pmtiles`,
        } as any)
      }
      nccpiPmSourceIds.push(nccpiSrcId)
      if (!map.getLayer(nccpiFillId)) {
        map.addLayer({
          id: nccpiFillId,
          type: 'fill',
          source: nccpiSrcId,
          'source-layer': 'soils',
          minzoom: 6,
          layout: { visibility: 'none' },
          paint: {
            'fill-color': ['interpolate', ['linear'], ['to-number', ['get', 'nccpi'], 0],
              0,   '#d73027',
              25,  '#fc8d59',
              50,  '#fee08b',
              75,  '#91cf60',
              100, '#1a9850',
            ],
            'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0, 7, 0.65],
          },
        })
      }
      nccpiPmLayerIds.push(nccpiFillId)
      if (!map.getLayer(nccpiLineId)) {
        map.addLayer({
          id: nccpiLineId,
          type: 'line',
          source: nccpiSrcId,
          'source-layer': 'soils',
          minzoom: 6,
          layout: {
            visibility: 'none',
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-color': 'rgba(0,0,0,0.12)',
            'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.4, 16, 1.2],
          },
        })
      }
      nccpiPmLayerIds.push(nccpiLineId)
    }

    // ── Per-state PMTiles sources for FSA overlay ─────────────────────
    const fsaPmSourceIds: string[] = []
    const fsaPmLayerIds: string[] = []
    for (const st of FSA_PMTILES_STATES) {
      const fsaSrcId = `explore-fsa-${st}`
      const fsaLineId = `explore-fsa-line-${st}`
      if (!map.getSource(fsaSrcId)) {
        map.addSource(fsaSrcId, {
          type: 'vector',
          url: `pmtiles://${TILES_BASE_URL}/tiles/${st.toUpperCase()}_fsa.pmtiles`,
          maxzoom: 14,
        } as any)
      }
      fsaPmSourceIds.push(fsaSrcId)
      if (!map.getLayer(fsaLineId)) {
        map.addLayer({
          id: fsaLineId,
          type: 'line',
          source: fsaSrcId,
          'source-layer': 'fsa',
          minzoom: 6,
          layout: {
            visibility: 'none',
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-color': '#22d3ee',
            'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.3, 10, 0.8, 14, 1.5],
            'line-opacity': 0.9,
          },
        })
      }
      fsaPmLayerIds.push(fsaLineId)
      // TODO: grey no-data fill for AL, FL, AK — not in the 2008 CLU release
    }

    // ── Per-state PMTiles sources for the engine tillable-map overlay ──
    for (const st of ENGINE_PMTILES_STATES) {
      const engSrcId = `explore-engine-${st}`
      const engFillId = `explore-engine-fill-${st}`
      if (!map.getSource(engSrcId)) {
        map.addSource(engSrcId, {
          type: 'vector',
          url: `pmtiles://${TILES_BASE_URL}/tiles/${st}.pmtiles`,
        } as any)
      }
      if (!map.getLayer(engFillId)) {
        map.addLayer({
          id: engFillId,
          type: 'fill',
          source: engSrcId,
          'source-layer': 'classes',
          minzoom: 8,
          layout: { visibility: 'none' },
          paint: {
            'fill-color': ['match', ['get', 'cls'],
              'tillable', '#3caa28',
              'pasture', '#eb9620',
              'timber', '#e12d23',
              'waterway', '#d73cc8',
              'water', '#3c6edc',
              '#999999'],
            'fill-opacity': ['match', ['get', 'cls'],
              'tillable', 0.4,
              'pasture', 0.45,
              0.55],
          },
        })
      }
    }

    // Tillable polygons — solid green so the eye reads "this portion
    // of the parcel is farmed". Anything NOT in this source (trees,
    // water, buildings, roads) just shows the satellite imagery.
    // Two parallel sources/layers — the operator picks CDL or
    // WorldCover via the data-source toggle; only one is visible at
    // a time. WorldCover uses a slightly different shade so a quick
    // glance tells the operator which is active.
    if (!map.getLayer(LYR_TILL_FILL)) {
      map.addLayer({
        id: LYR_TILL_FILL,
        type: 'fill',
        source: SRC_TILLABLE,
        layout: {
          visibility: (enrichmentOverlay && tillableSource === 'cdl') ? 'visible' : 'none',
        },
        paint: {
          'fill-color': '#00e64d',
          'fill-opacity': 0.55,
          'fill-outline-color': 'rgba(0,200,60,0.9)',
        },
      })
    }
    if (!map.getLayer(LYR_TILL_FILL_WC)) {
      map.addLayer({
        id: LYR_TILL_FILL_WC,
        type: 'fill',
        source: SRC_TILLABLE_WC,
        layout: {
          visibility: (enrichmentOverlay && tillableSource === 'worldcover') ? 'visible' : 'none',
        },
        paint: {
          // Slightly more teal so it's obvious when the operator is
          // looking at WorldCover vs CDL.
          'fill-color': '#00ccff',
          'fill-opacity': 0.55,
          'fill-outline-color': 'rgba(0,160,200,0.9)',
        },
      })
    }
    // SSURGO mukey polygons — Land ID-style soil-type view. Each
    // mukey is a real vector polygon coloured by a hash of its
    // string so we get stable distinct earth-tone shades without
    // any per-mukey palette work. A subtle outline plus a musym
    // text label make the visual match Surety / Land ID / Beacon
    // soil reports.
    //
    // Toggled separately from the green tillable fill via the
    // `tillableSource === 'ssurgo'` selection in the data-source
    // toggle. Same Soils button turns the whole overlay on/off.
    if (!map.getLayer(LYR_SOILS_FILL)) {
      map.addLayer({
        id: LYR_SOILS_FILL,
        type: 'fill',
        source: SRC_SOILS,
        'source-layer': 'soils',
        minzoom: 10,
        layout: {
          // Clipped (FSA + ≥65% CDL) SSURGO fill now drives ONLY the
          // 'csb' / Tillable Ground overlay (tillableSource ==='ssurgo_csb').
          // The all-land soils-full-fill below drives Soil Types ('ssurgo').
          visibility: (enrichmentOverlay && tillableSource === 'ssurgo_csb') ? 'visible' : 'none',
        },
        paint: {
          // Map mukey → a full-360° 16-color categorical palette so every
          // soil map unit gets a visually distinct, stable color. Using a
          // fixed step palette (mukey % 16) avoids HSL-concat expression
          // fragility and is tsc-clean.
          // 16 colors: 8 primary hues × 2 lightness levels (~45% and ~63%)
          // spanning the full hue wheel — red, orange, yellow, lime, teal,
          // blue, violet, magenta at saturated, readable values.
          'fill-color': [
            'step',
            ['%', ['to-number', ['get', 'mukey']], 16],
            '#c94040',   // 0  — red (dark)
            1,  '#d4753a', // 1  — orange (dark)
            2,  '#c4b030', // 2  — yellow (dark)
            3,  '#5aaa2e', // 3  — lime (dark)
            4,  '#29a068', // 4  — teal (dark)
            5,  '#2878c8', // 5  — blue (dark)
            6,  '#6050c0', // 6  — violet (dark)
            7,  '#b03890', // 7  — magenta (dark)
            8,  '#e06060', // 8  — red (light)
            9,  '#e0a060', // 9  — orange (light)
            10, '#d8d055', // 10 — yellow (light)
            11, '#80cc55', // 11 — lime (light)
            12, '#50c090', // 12 — teal (light)
            13, '#5598e0', // 13 — blue (light)
            14, '#9080d8', // 14 — violet (light)
            15, '#d060b0', // 15 — magenta (light)
          ],
          // Fade in from invisible at z=10 to 60% opacity at z=11.5.
          // The smooth ramp means zooming in/out animates the overlay
          // in/out instead of popping on at a hard threshold.
          'fill-opacity': [
            'interpolate', ['linear'], ['zoom'],
            10, 0,
            11.5, 0.60,
          ],
        },
      })
    }
    if (!map.getLayer(LYR_SOILS_LINE)) {
      map.addLayer({
        id: LYR_SOILS_LINE,
        type: 'line',
        source: SRC_SOILS,
        'source-layer': 'soils',
        minzoom: 10,
        layout: {
          visibility: (enrichmentOverlay && tillableSource === 'ssurgo_csb') ? 'visible' : 'none',
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': 'rgba(0,0,0,0.12)',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.4, 16, 1.2],
        },
      })
    }
    if (!map.getLayer(LYR_SOILS_LABEL)) {
      map.addLayer({
        id: LYR_SOILS_LABEL,
        type: 'symbol',
        source: SRC_SOILS,
        'source-layer': 'soils',
        layout: {
          visibility: (enrichmentOverlay && tillableSource === 'ssurgo_csb') ? 'visible' : 'none',
          'text-field': ['coalesce', ['get', 'musym'], ''],
          'text-font': ['Open Sans Bold'],
          'text-size': [
            'interpolate', ['linear'], ['zoom'],
            13, 9,
            15, 11,
            17, 13,
          ],
          'text-anchor': 'center',
          'text-allow-overlap': false,
          'text-ignore-placement': true,
          'text-padding': 2,
        },
        paint: {
          'text-color': '#1a1207',
          'text-halo-color': 'rgba(255, 250, 235, 0.9)',
          'text-halo-width': 1.4,
          // Fade labels in z=12.5 → z=13.5 so they don't pop at the
          // hard minzoom boundary (matches the fill/line fade pattern).
          'text-opacity': [
            'interpolate', ['linear'], ['zoom'],
            12.5, 0,
            13.5, 1,
          ],
          'text-halo-blur': 0.3,
        },
        // Layer minzoom matches the fade-in floor so labels can render
        // (transparently) at z=12.5 and ramp to full by z=13.5.
        minzoom: 12.5,
      })
    }
    // ── CSB crop-field vector tile source + fill layer ────────────
    // Backed by the /api/tiles/csb-fields/{z}/{x}/{y}.mvt endpoint.
    // source-layer: 'csb_fields'. Properties: csbid, acres,
    // cdl2017..cdl2024 (USDA CDL integer codes; 0/null = no data).
    // Auth header is attached via transformRequest above.
    const SRC_CSB_FIELDS = 'csb-fields'
    const LYR_CSB_FIELDS_FILL = 'csb-fields-fill'
    if (!map.getSource(SRC_CSB_FIELDS)) {
      map.addSource(SRC_CSB_FIELDS, {
        type: 'vector',
        tiles: [`${API_URL}/api/tiles/csb-fields/{z}/{x}/{y}.mvt`],
        minzoom: 10,
        maxzoom: 14,
      })
    }
    if (!map.getLayer(LYR_CSB_FIELDS_FILL)) {
      map.addLayer({
        id: LYR_CSB_FIELDS_FILL,
        type: 'fill',
        source: SRC_CSB_FIELDS,
        'source-layer': 'csb_fields',
        minzoom: 10,
        layout: { visibility: 'none' },
        paint: {
          // Initial fill-color for the default year (2024).
          // On year-selector change, setPaintProperty updates this in-place
          // without any tile refetch. See the selectedCropYear effect below.
          'fill-color': buildCropColorExpr(2024),
          'fill-opacity': 0.65,
          // Subtle hairline so field edges read cleanly over satellite.
          'fill-outline-color': 'rgba(255,255,255,0.25)',
        },
      })
    }

    // ── CSB fields click → LandDetailPanel ──────────────────────────
    // When a CSB crop field is clicked we open the panel with the crop
    // data pre-populated. If a Regrid parcel fill is also under the
    // click, the parcel fill's onClick fires first (it sits on top in
    // the layer stack) and already calls setLandDetail with the parcel
    // props + csb data from queryRenderedFeatures. In that case the
    // CSB field handler sees a non-empty landDetail already set and
    // can safely skip. We use the same "query regrid to check for
    // parcel" approach as onSoilsFullClick.
    const onCsbFieldClick = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
      // Set Pin placement / Draw Area mode (2026-09-08) — see
      // mapInteractionSuspendedRef.
      if (mapInteractionSuspendedRef.current) return
      if (!e.features?.length) return
      const csbProps: any = e.features[0].properties || {}
      // Task #26: CSB (minzoom 10, uncapped) overlaps tract layers
      // (minzoom 9) and the sale-dot layers (durable, uncapped in explore
      // mode; parcel-sale-pin-plus, comp-mode-only "+" pin) at the same
      // click point. All of those outrank CSB in the priority chain (tract
      // > sale dot > parcel fill > overlays) — if any is under the click,
      // its own handler owns the panel.
      const regridLayers = parcelLayers(map, 'fill')
      let hasParcel = false
      try {
        if (regridLayers.length) {
          hasParcel = map.queryRenderedFeatures(e.point, { layers: regridLayers }).length > 0
        }
      } catch {/* layer torn down */}
      if (hasParcel) return
      if (clickClaimedByLayers(map, e.point, [
        ELEVATOR_LAYER, 'tract-pin-circles', 'tract-polygon-fill',
        'parcel-sale-pin-plus', DURABLE_DOT_LAYER, DURABLE_DOT_PLUS_LAYER, 'owner-parcels-dots',
      ]) || placeAt(map, e.point)) return

      // One click, one panel: clear any open tract modal / comp popup,
      // AND (portalMode) tell the parent to close its Tract Detail slide-out.
      setSelectedSale(null)
      onLandDetailOpen?.()
      setLandDetail({
        parcelProps: null,
        soilProps: null,
        csbProps,
        ll_uuid: null,
        // No parcel underlies an overlay-only click — no report to offer,
        // so no click point either (footer stays hidden, as before).
        clickLng: null,
        clickLat: null,
        activeOverlay: baseOverlayRef.current,
        source: 'overlay',
      })
    }
    map.on('click', LYR_CSB_FIELDS_FILL, onCsbFieldClick)
    map.on('mouseenter', LYR_CSB_FIELDS_FILL, () => { if (mapInteractionSuspendedRef.current) return; map.getCanvas().style.cursor = 'pointer' })
    map.on('mouseleave', LYR_CSB_FIELDS_FILL, () => { if (mapInteractionSuspendedRef.current) return; map.getCanvas().style.cursor = '' })

    // FSA 2008 Common Land Unit field outlines.
    // Kept as an invisible layer so the source data stays loaded for any
    // downstream consumer, but the red lines are no longer drawn on the
    // map (user-requested 2026-05-29). The actual field boundaries are
    // still used server-side to clip the soil polygons before bake.
    if (!map.getLayer(LYR_FSA_LINE)) {
      map.addLayer({
        id: LYR_FSA_LINE,
        type: 'line',
        source: SRC_FSA,
        layout: { visibility: enrichmentOverlay ? 'visible' : 'none' },
        paint: {
          'line-color': '#d63333',
          'line-width': 1.0,
          'line-opacity': 0,
        },
      })
    }
    // Per-parcel soil-rating label, centered at the parcel centroid.
    // One symbol per parcel showing the rating-type + score
    // (e.g. "PI 132.4", "CSR2 74.5", "NCCPI 81.2"). Hidden below
    // zoom 14 to avoid clutter at county-scale views — the labels
    // are useful when the operator is actually looking at fields.
    // Shared label-layer paint/layout. We define it twice (one per
    // source) so we can flip them independently when the CDL ↔
    // WorldCover toggle changes — only the active source shows.
    const labelLayoutBase: any = {
      'text-field': ['concat',
        ['get', 'rt'], ' ',
        ['to-string', ['get', 'r']],
      ],
      'text-font': ['Open Sans Bold'],
      'text-size': [
        'interpolate', ['linear'], ['zoom'],
        13, 11,
        15, 13,
        17, 15,
      ],
      'text-anchor': 'center',
      // Soil-rating labels still dedupe AMONG THEMSELVES (no two PI
      // labels overlap), but they must not BLOCK the Regrid parcel
      // labels which are the primary identifier. ignore-placement=true
      // means soil labels don't reserve a collision footprint, so
      // MapLibre will happily draw the Regrid label on top.
      'text-allow-overlap': false,
      'text-ignore-placement': true,
      'text-padding': 2,
      'symbol-sort-key': ['*', -1, ['get', 'r']],
    }
    const labelPaintBase: any = {
      'text-color': '#ffffff',
      'text-halo-color': 'rgba(0,0,0,0.85)',
      'text-halo-width': 1.6,
      'text-halo-blur': 0.4,
    }
    if (!map.getLayer(LYR_LABELS)) {
      map.addLayer({
        id: LYR_LABELS,
        type: 'symbol',
        source: SRC_LABELS,
        layout: {
          ...labelLayoutBase,
          visibility: (enrichmentOverlay && tillableSource === 'cdl') ? 'visible' : 'none',
        },
        paint: labelPaintBase,
        minzoom: 13.5,
      })
    }
    if (!map.getLayer(LYR_LABELS_WC)) {
      map.addLayer({
        id: LYR_LABELS_WC,
        type: 'symbol',
        source: SRC_LABELS_WC,
        layout: {
          ...labelLayoutBase,
          visibility: (enrichmentOverlay && tillableSource === 'worldcover') ? 'visible' : 'none',
        },
        paint: labelPaintBase,
        minzoom: 13.5,
      })
    }

    // ── Soil Types (all-land) click → LandDetailPanel ──────────────
    // The Regrid parcel fill layer may or may not be under the click
    // (Soil Types is visible over all land, not just parcels). When
    // both are hit, the parcel fill layer's own onClick fires first
    // and calls setLandDetail with parcel context. When ONLY the soil
    // polygon is hit (no Regrid parcel), we open the panel with soil
    // context only so the user still gets the muname/musym info.
    const onSoilsFullClick = (e: maplibregl.MapMouseEvent & { features?: maplibregl.MapGeoJSONFeature[] }) => {
      // Set Pin placement / Draw Area mode (2026-09-08) — see
      // mapInteractionSuspendedRef.
      if (mapInteractionSuspendedRef.current) return
      if (!e.features?.length) return
      const soilProps: any = e.features[0].properties || {}
      // Query whether the Regrid fill also underlies this point. If so,
      // the parcel fill onClick already fired (higher z-order) — don't
      // double-open a panel.
      const regridLayers = parcelLayers(map, 'fill')
      let hasParcel = false
      try {
        if (regridLayers.length) {
          hasParcel = map.queryRenderedFeatures(e.point, { layers: regridLayers }).length > 0
        }
      } catch {/* layer torn down */}
      if (hasParcel) return  // parcel click already handled it
      // Task #26: soils fill spans all zooms — also defer to tract layers
      // and the sale-dot layers (both outrank overlays in priority).
      if (clickClaimedByLayers(map, e.point, [
        ELEVATOR_LAYER, 'tract-pin-circles', 'tract-polygon-fill',
        'parcel-sale-pin-plus', DURABLE_DOT_LAYER, DURABLE_DOT_PLUS_LAYER, 'owner-parcels-dots',
      ]) || placeAt(map, e.point)) return

      // One click, one panel: clear any open tract modal / comp popup,
      // AND (portalMode) tell the parent to close its Tract Detail slide-out.
      setSelectedSale(null)
      onLandDetailOpen?.()
      setLandDetail({
        parcelProps: null,
        soilProps,
        csbProps: null,
        ll_uuid: null,
        // No parcel underlies an overlay-only click — no report to offer,
        // so no click point either (footer stays hidden, as before).
        clickLng: null,
        clickLat: null,
        activeOverlay: baseOverlayRef.current,
        source: 'overlay',
      })
    }
    // Bind the soilsFullClick handler to every per-state fill layer.
    for (const fillId of soilsFullFillLayerIds) {
      map.on('click', fillId, onSoilsFullClick)
      map.on('mouseenter', fillId, () => { if (mapInteractionSuspendedRef.current) return; map.getCanvas().style.cursor = 'pointer' })
      map.on('mouseleave', fillId, () => { if (mapInteractionSuspendedRef.current) return; map.getCanvas().style.cursor = '' })
    }

    return () => {
      try {
        if (!map.getStyle()) return
        for (const fillId of soilsFullFillLayerIds) {
          map.off('click', fillId, onSoilsFullClick)
        }
        map.off('click', LYR_CSB_FIELDS_FILL, onCsbFieldClick)
        for (const id of [
          LYR_LABELS, LYR_LABELS_WC, LYR_FSA_LINE,
          LYR_TILL_FILL, LYR_TILL_FILL_WC,
          LYR_SOILS_LABEL, LYR_SOILS_LINE, LYR_SOILS_FILL,
          LYR_CSB_FIELDS_FILL,
          ...soilPmLayerIds,
          ...nccpiPmLayerIds,
          ...fsaPmLayerIds,
        ]) {
          if (map.getLayer(id)) map.removeLayer(id)
        }
        for (const id of [
          SRC_TILLABLE, SRC_TILLABLE_WC, SRC_FSA,
          SRC_LABELS, SRC_LABELS_WC, SRC_SOILS,
          SRC_CSB_FIELDS,
          ...soilPmSourceIds,
          ...nccpiPmSourceIds,
          ...fsaPmSourceIds,
        ]) {
          if (map.getSource(id)) map.removeSource(id)
        }
      } catch {/* map torn down */}
    }
  }, [mapLoaded, layersEnabled])

  // Toggle layer visibility when the user flips the overlay button.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    if (!layersEnabled) return
    const vis = enrichmentOverlay ? 'visible' : 'none'
    // FSA always follows the overall toggle. Tillable + labels each
    // have CDL and WorldCover variants — only the matching pair is
    // visible at a time.
    if (map.getLayer('parcel-enrichment-fsa-clu-line')) {
      try { map.setLayoutProperty('parcel-enrichment-fsa-clu-line', 'visibility', vis) } catch {/* */}
    }
    const cdlVis = (enrichmentOverlay && tillableSource === 'cdl') ? 'visible' : 'none'
    const wcVis  = (enrichmentOverlay && tillableSource === 'worldcover') ? 'visible' : 'none'
    // 'ssurgo_csb' previously showed the clipped SSURGO fill — that is now
    // REPLACED by the CSB fields layer (csb-fields-fill). The old clipped
    // SSURGO layers (parcel-enrichment-ssurgo-soils-*) are kept hidden.
    const soilsVis = 'none'  // clipped SSURGO layers never shown anymore
    const soilsFullVis = (enrichmentOverlay && tillableSource === 'ssurgo') ? 'visible' : 'none'
    // CSB crop-field fill: visible when baseOverlay === 'crops' (or legacy 'csb').
    const csbFieldsVis = (baseOverlay === 'crops' || baseOverlay === 'csb') ? 'visible' : 'none'
    for (const [id, v] of [
      ['parcel-enrichment-tillable-fill', cdlVis],
      ['parcel-enrichment-labels-text', cdlVis],
      ['parcel-enrichment-tillable-worldcover-fill', wcVis],
      ['parcel-enrichment-labels-worldcover-text', wcVis],
      ['parcel-enrichment-ssurgo-soils-fill', soilsVis],
      ['parcel-enrichment-ssurgo-soils-line', soilsVis],
      ['parcel-enrichment-ssurgo-soils-label', soilsVis],
      ['csb-fields-fill', csbFieldsVis],
    ] as const) {
      if (map.getLayer(id)) {
        try { map.setLayoutProperty(id, 'visibility', v) } catch {/* */}
      }
    }
    // Per-state PMTiles Soil Types layers — toggle visibility as a group.
    for (const st of SOIL_PMTILES_STATES) {
      for (const id of [`soils-full-fill-${st}`, `soils-full-line-${st}`]) {
        if (map.getLayer(id)) {
          try { map.setLayoutProperty(id, 'visibility', soilsFullVis) } catch {/* */}
        }
      }
    }
  }, [enrichmentOverlay, tillableSource, baseOverlay, mapLoaded, layersEnabled])

  // Toggle NCCPI layer visibility — iterate over per-state pmtiles layers.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const nccpiOn = baseOverlay === 'nccpi'
    const nccpiVis = nccpiOn ? 'visible' : 'none'
    for (const st of SOIL_PMTILES_STATES) {
      const fillId = `explore-nccpi-fill-${st}`
      const lineId = `explore-nccpi-line-${st}`
      try {
        if (map.getLayer(fillId)) map.setLayoutProperty(fillId, 'visibility', nccpiVis)
        if (map.getLayer(lineId)) map.setLayoutProperty(lineId, 'visibility', nccpiVis)
      } catch {/* layer not ready */}
    }
    if (nccpiOn && map.getZoom() < 6) {
      showZoomToast('Zoom in to view NCCPI')
    }
  }, [baseOverlay, mapLoaded, showZoomToast])

  // Toggle FSA overlay layer visibility — iterate over per-state pmtiles layers.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const fsaOn = baseOverlay === 'fsa'
    const fsaVis = fsaOn ? 'visible' : 'none'
    for (const st of FSA_PMTILES_STATES) {
      const lineId = `explore-fsa-line-${st}`
      try {
        if (map.getLayer(lineId)) map.setLayoutProperty(lineId, 'visibility', fsaVis)
      } catch {/* layer not ready */}
    }
    if (fsaOn && map.getZoom() < 6) {
      showZoomToast('Zoom in to view FSA field boundaries')
    }
    const engOn = baseOverlay === 'engine'
    const engVis = engOn ? 'visible' : 'none'
    for (const st of ENGINE_PMTILES_STATES) {
      const fillId = `explore-engine-fill-${st}`
      try {
        if (map.getLayer(fillId)) map.setLayoutProperty(fillId, 'visibility', engVis)
      } catch {/* layer not ready */}
    }
    if (engOn && map.getZoom() < 8) {
      showZoomToast('Zoom in to view the tillable map')
    }
  }, [baseOverlay, mapLoaded, showZoomToast])

  // Persistent "zoom in" toast — shows while an overlay is active AND
  // the current zoom is below the overlay's min useful zoom.
  // Clears automatically when the user zooms in enough or turns off the overlay.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return

    const checkZoom = () => {
      if (!baseOverlay) { setZoomTooFar(null); return }
      const zoom = map.getZoom()
      const minZooms: Record<string, number> = {
        ssurgo: 6,
        nccpi: 6,
        crops: 10,
        csb: 10,
        fsa: 6,
        slope: NATIONAL_LAYERS.slope.minzoom,
        hel: NATIONAL_LAYERS.hel.minzoom,
      }
      const minZ = minZooms[baseOverlay]
      if (minZ !== undefined && zoom < minZ) {
        const labels: Record<string, string> = {
          ssurgo: 'Soil Types',
          nccpi: 'NCCPI',
          crops: 'Crops by Year',
          csb: 'Crops by Year',
          fsa: 'FSA',
          slope: 'Slope',
          hel: 'Highly erodible land',
        }
        setZoomTooFar(`Zoom in to see ${labels[baseOverlay] ?? baseOverlay}`)
      } else {
        setZoomTooFar(null)
      }
    }

    checkZoom()
    map.on('zoom', checkZoom)
    return () => {
      map.off('zoom', checkZoom)
      setZoomTooFar(null)
    }
  }, [baseOverlay, mapLoaded])

  // Recolor the CSB fields layer when the selected crop year changes.
  // setPaintProperty recolors in-place — no tile refetch.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    if (!map.getLayer('csb-fields-fill')) return
    try {
      map.setPaintProperty('csb-fields-fill', 'fill-color', buildCropColorExpr(selectedCropYear))
    } catch {/* layer not ready */}
  }, [selectedCropYear, mapLoaded])

  // ── Layer opacity (Layers panel v2, owner 11/10) ──────────────────
  // One opacity per overlay, remembered per layer in localStorage
  // (gg_layer_opacity_<key>); default = the paint value each layer has
  // always had. Only the opacity paint property is touched. Re-applied
  // whenever the overlay switches (the precip layer is re-added on each
  // activation) or the year changes.
  const [overlayOpacity, setOverlayOpacity] = useState<Record<OpacityLayerKey, number>>(() => ({ ...OVERLAY_DEFAULT_OPACITY }))
  useEffect(() => { setOverlayOpacity(loadOverlayOpacity()) }, [])
  const overlayOpacityRef = useRef(overlayOpacity)
  useEffect(() => { overlayOpacityRef.current = overlayOpacity }, [overlayOpacity])
  const setOverlayOpacityFor = useCallback((key: OpacityLayerKey, value: number) => {
    setOverlayOpacity(o => ({ ...o, [key]: value }))
    saveOverlayOpacity(key, value)
  }, [])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const states = { soil: SOIL_PMTILES_STATES, fsa: FSA_PMTILES_STATES, engine: ENGINE_PMTILES_STATES, national: nationalAvailability }
    for (const key of Object.keys(overlayOpacity) as OpacityLayerKey[]) {
      applyOverlayOpacity(map, key, overlayOpacity[key], states)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayOpacity, mapLoaded, baseOverlay, selectedPrecipYear, layersEnabled, nationalOn, nationalAvailability])

  // ── Annual Precipitation (PRISM) raster overlay ─────────────────────
  // Public PNG raster tiles (z3-10, 256px) from overlayConfig.tiles.precip,
  // a URL template containing a literal "{year}" placeholder swapped for
  // selectedPrecipYear. Mounts precip-src/precip-tiles when baseOverlay
  // becomes 'precip'; tears both down when the overlay is deselected
  // (mirrors every other baseOverlay's on/off effect in this file).
  // On a year change while already active, reuses the existing source and
  // calls setTiles — same in-place-swap technique as selectAerialYear
  // above — rather than removing/re-adding the layer.
  // No dedicated unmount cleanup: like the soils/nccpi/fsa/csb sources,
  // this source+layer live until the whole map is torn down elsewhere.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const SRC = 'precip-src'
    const LAYER = 'precip-tiles'
    const template = overlayConfig?.tiles?.precip
    const active = baseOverlay === 'precip' && !!template && selectedPrecipYear !== null

    if (!active) {
      if (map.getLayer(LAYER)) map.removeLayer(LAYER)
      if (map.getSource(SRC)) map.removeSource(SRC)
      return
    }

    const url = template!.replace('{year}', String(selectedPrecipYear))
    const existingSource = map.getSource(SRC) as maplibregl.RasterTileSource | undefined
    if (existingSource) {
      existingSource.setTiles([url])
    } else {
      map.addSource(SRC, {
        type: 'raster',
        tiles: [url],
        tileSize: 256,
        minzoom: 3,
        maxzoom: 10,
        // Surfaces automatically in the built-in attribution control,
        // same mechanism as the Regrid parcel-source credit above.
        attribution: `Rainfall &copy; ${overlayConfig?.precip_attribution || 'PRISM Group, Oregon State University'}`,
      } as any)
    }
    if (!map.getLayer(LAYER)) {
      map.addLayer({
        id: LAYER,
        type: 'raster',
        source: SRC,
        paint: { 'raster-opacity': overlayOpacityRef.current.precip, 'raster-resampling': 'linear' },
      })
    }
  }, [mapLoaded, baseOverlay, overlayConfig, selectedPrecipYear])

  // ── National layers (owner 11/10) ─────────────────────────────────
  // 1. Which files exist: the tile server's own listing (refreshed every
  //    10 min so states the builders upload tonight appear without a reload).
  useEffect(() => {
    if (!layersEnabled) return
    let cancelled = false
    const load = () => {
      fetchTileFiles()
        .then(files => {
          if (cancelled) return
          setNationalAvailability(parseAvailability(files))
          const next = placeFilesIn(files)
          setPlaceFiles(cur => (cur.join() === next.join() ? cur : next))
        })
        .catch(() => { /* enrichment only — silent, like the overlay config */ })
    }
    load()
    const t = window.setInterval(load, 10 * 60 * 1000)
    return () => { cancelled = true; window.clearInterval(t) }
  }, [layersEnabled])

  // 2. Mount lazily on first ON, then only show / hide. Slope + HEL follow
  //    baseOverlay (one soil fill at a time); the rest follow nationalOn.
  const nationalWasOnRef = useRef<Partial<Record<NationalLayerKey, boolean>>>({})
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded || !layersEnabled) return
    const w = window as any
    if (!w.__ggPmtilesRegistered) {
      maplibregl.addProtocol('pmtiles', new PMTilesProtocol().tile as any)
      w.__ggPmtilesRegistered = true
    }
    const before = parcelLayers(map, 'fill')[0]
      || (map.getLayer('tract-polygon-fill') ? 'tract-polygon-fill' : undefined)
    for (const key of Object.keys(NATIONAL_LAYERS) as NationalLayerKey[]) {
      const states = nationalAvailability[key] || []
      const on = (key === 'slope' || key === 'hel')
        ? baseOverlay === key
        : !!nationalOn[key as NationalOverlayKey]
      const active = on && isLayerAvailable(nationalAvailability, key)
      if (active) {
        try {
          addNationalLayer(map, key, states, overlayOpacityRef.current[key] ?? NATIONAL_LAYERS[key].defaultOpacity, true, before)
        } catch (err) { console.warn('national layer', key, err) }
        // Zoom hint once, when the layer is switched on below its zoom.
        if (!nationalWasOnRef.current[key] && map.getZoom() < NATIONAL_LAYERS[key].minzoom && key !== 'slope' && key !== 'hel') {
          showZoomToast(`Zoom in to view ${NATIONAL_LAYERS[key].name}`)
        }
      }
      setNationalLayerVisible(map, key, states, active)
      nationalWasOnRef.current[key] = active
    }
  }, [mapLoaded, layersEnabled, nationalOn, nationalAvailability, baseOverlay, showZoomToast])

  // 3. Click → small info popup listing every national layer under the
  //    point (flood zone, wetland type, public unit, PLSS section, …). It
  //    sits beside whatever panel the click also opens (parcel / soils);
  //    pins and sale dots keep the click to themselves.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const popup = new maplibregl.Popup({ closeButton: true, closeOnClick: true, maxWidth: '260px', className: 'gg-nl-popup' })
    nationalPopupRef.current = popup
    const onClick = (e: maplibregl.MapMouseEvent) => {
      if (mapInteractionSuspendedRef.current) return
      const av = nationalAvailRef.current
      const onKeys = (Object.keys(NATIONAL_LAYERS) as NationalLayerKey[]).filter(k =>
        (k === 'slope' || k === 'hel') ? baseOverlayRef.current === k : !!nationalOnRef.current[k as NationalOverlayKey])
      const ids = onKeys.flatMap(k => nationalClickLayerIds(k, av[k] || [])).filter(id => map.getLayer(id))
      if (!ids.length) { setNationalHere(null); return }
      const clickT = Date.now()
      if (clickClaimedByLayers(map, e.point, [
        ELEVATOR_LAYER, 'tract-pin-circles', 'tract-polygon-fill', 'today-pin-core',
        'parcel-sale-pin-plus', DURABLE_DOT_LAYER, DURABLE_DOT_PLUS_LAYER, 'owner-parcels-dots',
      ]) || placeAt(map, e.point)) { setNationalHere(null); return }
      let feats: maplibregl.MapGeoJSONFeature[] = []
      try {
        // Areas: exactly the clicked point. Points (airports): a
        // small box so a dot is easy to hit.
        const pad = 6
        const pts = ids.filter(id => id.endsWith('-circle'))
        const areas = ids.filter(id => !id.endsWith('-circle'))
        feats = [
          ...(pts.length ? map.queryRenderedFeatures([[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]], { layers: pts }) : []),
          ...(areas.length ? map.queryRenderedFeatures(e.point, { layers: areas }) : []),
        ]
      } catch { return }
      setNationalHere({ t: clickT, lng: e.lngLat.lng, lat: e.lngLat.lat, lines: mapLayersHere(feats as any) })
      const seen = new Set<string>()
      const entries: Array<{ key: NationalLayerKey; heading: string; lines: string[] }> = []
      for (const f of feats) {
        const key = keyForLayerId(f.layer.id)
        if (!key) continue
        const d = describeNationalFeature(key, (f.properties || {}) as any, (f as any).sourceLayer)
        if (!d) continue
        const sig = `${key}|${d.heading}`
        if (seen.has(sig)) continue
        seen.add(sig)
        // PLSS: the section line reads first ("Section 22 · T5N R6W").
        if (key === 'plss' && (f as any).sourceLayer === 'section') entries.unshift({ key, ...d })
        else entries.push({ key, ...d })
        if (entries.length >= 5) break
      }
      if (!entries.length) return
      // A parcel / soils panel opened by this same click carries the lines
      // itself ("Map layers here"); the popup shows alone only where no
      // panel opens (water, public land with no parcel).
      const at = e.lngLat
      window.setTimeout(() => {
        if (landDetailRef.current && landDetailStampRef.current >= clickT - 50) return
        popup.setLngLat(at).setHTML(nationalPopupHtml(entries)).addTo(map)
      }, 300)
    }
    map.on('click', onClick)
    return () => { map.off('click', onClick); popup.remove() }
  }, [mapLoaded])

  // ── Places (owner 12/28, placesLayer.ts) ──────────────────────
  // Same gate and file listing as the other map layers. Archives are added
  // for the states in view as the map moves; hiding places removes them all.
  const placesOn = places !== 'none' && layersEnabled && placeFiles.length > 0
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    if (!placesOn) { removePlaces(map); return }
    const w = window as any
    if (!w.__ggPmtilesRegistered) {
      maplibregl.addProtocol('pmtiles', new PMTilesProtocol().tile as any)
      w.__ggPmtilesRegistered = true
    }
    let live = true
    const cats = placeCatsFor(places)
    const sync = () => { if (live) syncPlaces(map, placeFiles, cats) }
    loadPlaceIcons(map).then(() => {
      if (!live) return
      sync()
      map.on('moveend', sync)
    }).catch(() => { /* map torn down */ })
    return () => { live = false; map.off('moveend', sync) }
  }, [mapLoaded, placesOn, placeFiles, places])
  // Choosing a kind too far out to see a town's places goes to the person, closer
  // (owner 12/30, lib/placeSearch.ts). Never for a map that is already close, and
  // never after they moved it themselves meanwhile.
  const [placeFound, setPlaceFound] = useState(false) // the search box's own pin is on the map
  const placesMoveRef = useRef(0) // the newest choice that may move the map
  const meRef = useRef<[number, number] | null>(null) // the person, once known: the search box measures from there
  const mapSpot = (map: maplibregl.Map) => ({ zoom: map.getZoom(), center: map.getCenter().toArray() as [number, number] })
  const choosePlaces = (c: PlacesChoice) => {
    setPlaces(c)
    setFoundNote(null) // a kind chosen, or Hide Places
    setUtilitiesOpen(false)
    const move = ++placesMoveRef.current
    const map = mapRef.current
    if (!map || !townView(c, mapSpot(map), null)) return
    const from = JSON.stringify(mapSpot(map))
    void whereAmI(navigator, localStorage, true).then((me) => {
      if (me) meRef.current = me
      if (move !== placesMoveRef.current || mapRef.current !== map || JSON.stringify(mapSpot(map)) !== from) return
      map.flyTo({ ...townView(c, mapSpot(map), me)!, duration: 1200 })
    })
  }
  useEffect(() => { // opening Places never asks; it only uses what is already allowed
    if (utilitiesOpen && utilitiesView === 'places') void whereAmI(navigator, localStorage, false).then((me) => { if (me) meRef.current = me })
  }, [utilitiesOpen, utilitiesView])
  const placesOrigin = () => meRef.current ?? (mapRef.current ? mapSpot(mapRef.current).center : null)
  // A row from the search box: the panel closes. A place or an address: the map goes there,
  // its pin drops, and once the map rests its pop-up opens. A town, county or ZIP: the whole
  // of it, no pin. A category: as if it was clicked in the panel.
  const [foundNote, setFoundNote] = useState<string | null>(null) // "x not found, showing …"
  const pickFoundPlace = (row: SearchRow) => {
    setFoundNote(fallbackNote(row))
    const map = mapRef.current
    if (!map) return
    foundPopupRef.current?.remove()
    clearFoundPlace()
    if (row.does === 'kind') { choosePlaces(row.choice); return }
    const move = ++placesMoveRef.current
    setUtilitiesOpen(false)
    if (row.does === 'area') {
      if (row.box) map.fitBounds(row.box, { padding: 60, duration: 1400 })
      else if (row.at) map.flyTo({ center: row.at, zoom: SEARCH_ZOOM.area, duration: 1400 })
      return
    }
    setLandDetail(null)
    const feature = foundPlace(row)
    void loadPlaceIcons(map).then(() => {
      if (move !== placesMoveRef.current || mapRef.current !== map) return
      showFoundPlace(map, feature)
      setPlaceFound(true)
      map.stop() // so the next moveend is this flight's
      map.once('moveend', () => {
        if (move !== placesMoveRef.current || !map.getBounds().contains(row.at)) return
        foundPopupRef.current = openPlacePopup(map, { geometry: feature.geometry, properties: feature.properties! }, feature.properties!, clearFoundPlace)
      })
      map.flyTo({ center: row.at, zoom: row.zoom, duration: 1400 })
    })
  }
  // Tap a place → its pop-up. Pins, tracts and sale dots drawn above keep
  // the tap; the ground under the place (parcel, soil, saved map) yields.
  const foundPopupRef = useRef<maplibregl.Popup | null>(null)
  const clearFoundPlace = useCallback(() => { if (mapRef.current) showFoundPlace(mapRef.current, null); setPlaceFound(false) }, [])
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded || !(placesOn || placeFound)) return
    let popup: maplibregl.Popup | null = null
    let taps = 0 // a newer tap anywhere stops one still waiting for its place's details
    const onClick = (e: maplibregl.MapMouseEvent) => {
      const tap = ++taps
      if (mapInteractionSuspendedRef.current) return
      const f = placeAt(map, e.point)
      if (!f || clickClaimedByLayers(map, e.point, [
        ELEVATOR_LAYER, ...SALE_DOT_LAYERS, 'tract-pin-circles', 'tract-polygon-fill', 'today-pin-core', 'county-count-circles',
      ])) return
      setLandDetail(null)
      popup?.remove()
      const alive = () => tap === taps && !mapInteractionSuspendedRef.current
      placeFields(f, alive).then((fields) => { if (fields && alive()) popup = openPlacePopup(map, f, fields, fields.found ? clearFoundPlace : undefined) })
    }
    // Hand cursor over a place. Not mouseenter/mouseleave: those look the
    // places up on every mouse move of a drag too.
    let over = false
    const onMove = (e: maplibregl.MapMouseEvent) => {
      if (map.isMoving() || mapInteractionSuspendedRef.current) return
      const now = !!placeAt(map, e.point, 0)
      if (now === over) return
      over = now
      map.getCanvas().style.cursor = now ? 'pointer' : ''
    }
    map.on('click', onClick)
    map.on('mousemove', onMove)
    return () => {
      taps++
      popup?.remove()
      map.off('click', onClick)
      map.off('mousemove', onMove)
      if (over && !mapInteractionSuspendedRef.current) map.getCanvas().style.cursor = ''
    }
  }, [mapLoaded, placesOn, placeFound, clearFoundPlace])

  // ── 3D Terrain — all-zoom implementation ────────────────────────────
  //
  // Design goals:
  //   • 3D works at ANY zoom (no hard gate, no "zoom in" toast).
  //   • Exaggeration scales by zoom so continental view is subtle and
  //     close-up view is full-strength — prevents the visual absurdity
  //     of mountains looking like needles at z=4.
  //   • No feedback loop: zoom handlers call map.setTerrain() directly
  //     and NEVER call React setState, so they cannot re-trigger effects.
  //   • DEM source has minzoom:5/maxzoom:15 (set at addSource time) —
  //     z15 is the native AWS Terrarium max (z16 404s); using it prevents
  //     overzoom/curtain artifacts under the tilted 3D camera at close zoom.
  //   • Max pitch is clamped by zoom so the horizon doesn't pull in a
  //     huge tile footprint at continental scale.
  //
  // Zoom-scale factor: ramps from 0.25 at z<=4 up to 1.0 at z>=10.
  // The user's slider (1.0–3.0) is the base; effective = base × factor.

  /** Compute the zoom-scaled terrain exaggeration (never setState). */
  const computeEffectiveExaggeration = useCallback((baseExag: number, zoom: number): number => {
    // Linear ramp: 0.25 at z=4 or below, 1.0 at z=10 or above.
    const factor = Math.min(1.0, Math.max(0.25, (zoom - 4) / (10 - 4) * (1.0 - 0.25) + 0.25))
    return baseExag * factor
  }, [])

  // Ref for current exaggeration value so the zoom handler can read it
  // without being part of its dependency array (avoids re-registering on
  // every slider tick).
  const terrainExaggerationRef = useRef(terrainExaggeration)
  useEffect(() => { terrainExaggerationRef.current = terrainExaggeration }, [terrainExaggeration])

  // Ref for terrain on/off so the zoom handler can read it without
  // closing over stale state.
  const terrain3DOnRef = useRef(terrain3DOn)
  useEffect(() => { terrain3DOnRef.current = terrain3DOn }, [terrain3DOn])

  // 3D terrain toggle effect.
  // When turning ON: apply terrain immediately at any zoom, then easeTo pitch.
  // When turning OFF: clear terrain, reset pitch + bearing.
  // terrainExaggeration intentionally NOT in dep array — slider changes are
  // handled by the separate slider effect so easeTo doesn't re-fire.
  //
  // NOTE: county labels and tract pins are native GPU GeoJSON layers —
  // MapLibre draws them on the 3D terrain mesh for free, nothing to
  // suppress. The State silhouettes are DOM markers; hide those while 3D is
  // active so they don't reproject incorrectly on the terrain mesh. Today's
  // green dots have TWO renderers now (DOM marker in 2D so they paint above
  // the state silhouettes; native GL circle layer in 3D so they stay opaque
  // on the terrain mesh instead of fading like other DOM markers) — flip
  // between them here, same place the silhouette DOM markers are toggled.
  // 3D state the camera was last set for (null until the map has loaded).
  // The camera only moves when this really changes — see lib/terrainCamera.ts
  // (a startup "flatten" easeTo used to cancel the deep-link flyTo).
  // Keyed by map instance so a re-created map counts as a first run.
  const terrainCameraAppliedRef = useRef<{ map: unknown; on: boolean } | null>(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const applied = terrainCameraAppliedRef.current
    const prevOn = applied && applied.map === map ? applied.on : null
    const cameraMove = terrainCameraMove(prevOn, terrain3DOn, map.getPitch(), map.getBearing())
    terrainCameraAppliedRef.current = { map, on: terrain3DOn }
    try {
      if (terrain3DOn) {
        if (map.getSource('terrarium-dem')) {
          const eff = computeEffectiveExaggeration(terrainExaggeration, map.getZoom())
          map.setTerrain({ source: 'terrarium-dem', exaggeration: eff })
        }
        // Clamp pitch based on zoom: shallower at low zoom reduces horizon footprint.
        const z = map.getZoom()
        const targetPitch = z < 6 ? 30 : z < 9 ? 40 : 45
        if (cameraMove === 'tilt') map.easeTo({ pitch: targetPitch, duration: 600 })
        // Suppress state silhouette DOM markers in 3D mode (big shapes that
        // distort on the terrain mesh).
        stateMarkersRef.current.forEach(m => {
          const el = m.getElement()
          if (el) el.style.display = 'none'
        })
        // Today's-auction dots: hide the DOM markers, show the GL layer.
        todayMarkersRef.current.forEach(m => {
          const el = m.getElement()
          if (el) el.style.display = 'none'
        })
        if (map.getLayer('today-pin-pulse')) map.setLayoutProperty('today-pin-pulse', 'visibility', 'visible')
        if (map.getLayer('today-pin-core')) map.setLayoutProperty('today-pin-core', 'visibility', 'visible')
      } else {
        map.setTerrain(null)
        if (cameraMove === 'flatten') map.easeTo({ pitch: 0, bearing: 0, duration: 600 })
        // Restore state silhouette DOM markers when leaving 3D mode.
        stateMarkersRef.current.forEach(m => {
          const el = m.getElement()
          if (el) el.style.display = ''
        })
        // Today's-auction dots: restore the DOM markers, hide the GL layer
        // (also the correct initial 2D state on mount — this branch runs
        // once mapLoaded flips true since terrain3DOn defaults to false).
        todayMarkersRef.current.forEach(m => {
          const el = m.getElement()
          if (el) el.style.display = ''
        })
        if (map.getLayer('today-pin-pulse')) map.setLayoutProperty('today-pin-pulse', 'visibility', 'none')
        if (map.getLayer('today-pin-core')) map.setLayoutProperty('today-pin-core', 'visibility', 'none')
      }
    } catch {/* map not ready */}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terrain3DOn, mapLoaded])

  // Slider effect: re-apply terrain with new base exaggeration (no easeTo).
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded || !terrain3DOn) return
    try {
      if (map.getSource('terrarium-dem')) {
        const eff = computeEffectiveExaggeration(terrainExaggeration, map.getZoom())
        map.setTerrain({ source: 'terrarium-dem', exaggeration: eff })
      }
    } catch {/* map not ready */}
  }, [terrainExaggeration, terrain3DOn, mapLoaded, computeEffectiveExaggeration])

  // Zoom handler: update terrain exaggeration once per zoom gesture (on
  // zoomend) so the scale factor stays correct after the user zooms.
  // Firing on every 'zoom' frame called setTerrain 60×/sec, re-uploading
  // the terrain mesh to the GPU on each call — the primary crash trigger.
  // Reads refs — NEVER calls setState — so it cannot trigger a React
  // re-render loop.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const onZoomEnd = () => {
      if (!terrain3DOnRef.current) return
      try {
        if (map.getSource('terrarium-dem')) {
          const eff = computeEffectiveExaggeration(terrainExaggerationRef.current, map.getZoom())
          map.setTerrain({ source: 'terrarium-dem', exaggeration: eff })
        }
      } catch {/* map not ready */}
    }
    map.on('zoomend', onZoomEnd)
    return () => { map.off('zoomend', onZoomEnd) }
  }, [mapLoaded, computeEffectiveExaggeration])

  // ─────────────────────────────────────────────────────────────────
  // Enforce canonical map-layer stack order.
  //
  // Bottom → top:
  //   1. MapLibre basemap (implicit, managed by the style)
  //   2. Soil Map (green tillable fill — CDL + WorldCover variants)
  //   3. FSA red lines
  //   4. Soil Map Labels (PI / CSR2 / NCCPI)
  //   5. Regrid parcel boundaries (fill + line)
  //   6. Regrid parcel labels (owner / acres / sale date)
  //   7. Tract polygons + dots (auction listings — anchored above,
  //      stay on top automatically because we moveLayer everything
  //      below to BEFORE 'tract-polygon-fill')
  //
  // Without this, ordering would depend on which effect mounted
  // first — e.g. Regrid labels could end up under the green soil
  // fill, or FSA lines could cover the soil-rating labels.
  // ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!mapLoaded) return
    const map = mapRef.current
    if (!map) return
    // Defer one frame so any addLayer calls just triggered by the
    // effects above have a chance to finish before we re-order.
    const t = window.setTimeout(() => {
      let style: any
      try { style = map.getStyle() } catch { return }
      if (!style) return
      // Bottom-to-top in the desired stack. Moving each one BEFORE
      // tract-polygon-fill (or to the top if tracts haven't mounted)
      // means the LAST one moved ends up closest to the anchor —
      // i.e. just below tracts — which is exactly Regrid Parcel
      // Labels per the spec above.
      const nl = (keys: NationalLayerKey[]) => keys.flatMap(k => nationalLayerIds(k, nationalAvailRef.current[k] || []))
      const desiredBottomToTop = [
        // Annual Precipitation (PRISM) raster — sits directly above the
        // satellite/Wayback imagery + terrain (which aren't in this list;
        // they're the implicit bottom of the stack) and below every other
        // overlay/parcel/tract layer below. Mutually exclusive with the
        // soils/nccpi/csb/fsa overlays via baseOverlay, so its exact
        // position relative to them never matters in practice — it's
        // listed first purely so it never floats above them if that ever
        // changes.
        'precip-tiles',
        // Light pollution raster (national layers, owner 11/10) — just above
        // the imagery, under every vector overlay.
        ...nl(['light']),
        // SSURGO soil polygons (Land ID-style) — fill + outline
        // share the same z-slot as the green tillable; only one
        // is visible at a time depending on the data-source toggle.
        'parcel-enrichment-ssurgo-soils-fill',
        // Per-state PMTiles Soil Types (soils-full-{ST}) — same z-slot.
        // Only one of the soil fills is visible at a time.
        ...SOIL_PMTILES_STATES.map(st => `soils-full-fill-${st}`),
        ...SOIL_PMTILES_STATES.map(st => `soils-full-line-${st}`),
        'parcel-enrichment-ssurgo-soils-line',
        // Per-state PMTiles NCCPI choropleth — only one overlay visible at a time.
        // Must be reordered below tracts too, else it floats over tract
        // polygons + Regrid labels.
        ...SOIL_PMTILES_STATES.map(st => `explore-nccpi-fill-${st}`),
        ...SOIL_PMTILES_STATES.map(st => `explore-nccpi-line-${st}`),
        // Crops by Year (CSB crop-field fill) — field-level, minzoom 10.
        // Only one base overlay visible at a time.
        'csb-fields-fill',
        // FSA CLU field lines — per-state PMTiles, above NCCPI and CSB.
        ...FSA_PMTILES_STATES.map(st => `explore-fsa-line-${st}`),
        // National layers (owner 11/10): Slope / HEL sit in the soil-fill
        // slot (one base overlay at a time); the free overlays stack above
        // it — big land areas first, flood / wetlands, then line work.
        ...nl(['slope', 'hel', 'public', 'protected', 'tribal', 'grazing', 'wetlands', 'flood', 'plss', 'railroads', 'transmission']),
        'parcel-enrichment-tillable-fill',
        'parcel-enrichment-tillable-worldcover-fill',
        'parcel-enrichment-fsa-clu-line',
        // Soil-type musym labels (SSURGO) sit above FSA but below
        // Regrid labels.
        'parcel-enrichment-ssurgo-soils-label',
        'parcel-enrichment-labels-text',
        'parcel-enrichment-labels-worldcover-text',
        ...parcelLayers(map, 'fill'),
        ...parcelLayers(map, 'line'),
        // White hover outline over every boundary line (owner 12/21).
        ...parcelLayers(map, 'hover'),
        ...parcelLayers(map, 'label'),
        // Point layers (airports, places) above the parcel labels, below pins.
        ...nl(['airports']),
        ...placeLayerIds(map),
      ]
      const tractAnchor = map.getLayer('tract-polygon-fill') ? 'tract-polygon-fill' : undefined
      for (const id of desiredBottomToTop) {
        if (!map.getLayer(id)) continue
        try { map.moveLayer(id, tractAnchor) } catch {/* mid-teardown */}
      }
      // Native marker layers must sit ABOVE the tract polygons (which are
      // themselves moved to the top elsewhere). Lift them so the pulsing
      // today dots end up the single most-prominent thing on the map —
      // matching the old z-order (today > tract pins > county/state).
      liftMarkerLayers(map)
    }, 50)
    return () => window.clearTimeout(t)
  }, [
    mapLoaded, regridConfig, isEnrichmentPilot,
    enrichmentOverlay, tillableSource,
    baseOverlay,
    nationalOn, nationalAvailability,
    // Deliberately NOT including tracts.length — that state changes
    // every viewport tick and would cause our reorder to thrash
    // (potentially racing with the Regrid label refresh). Tracts get
    // added with no beforeId by default so they naturally stack on
    // top of whatever we've already ordered.
  ])

  // ONE-SHOT county-wide fetch when the overlay turns on.
  //
  // Previously this re-fetched on every moveend, replacing the entire
  // GeoJSON source each time — which caused the strobing "glitch" on
  // pan/zoom. Now we pull the WHOLE county once, cache in the source,
  // and let MapLibre's GPU handle the pan/zoom. No more glitch.
  //
  // Today's coverage:
  //   • Hancock IL  — Bulletin 811 PI
  //   • Lee IA      — CSR2 (Corn Suitability Rating, mapunit.iacornsr)
  //   • Clark MO    — NCCPI v3 (component-weighted overall score × 100)
  //
  // All three are fired in parallel and merged into shared GeoJSON
  // sources so the operator can pan between them without separate
  // toggle flips. Add more counties by appending to ENRICHMENT_COUNTIES
  // and running scripts/county_pipeline.py for each.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    if (!isEnrichmentPilot || !enrichmentOverlay) return
    if (!enrichmentAvailableRef.current) return  // backend 404'd; don't keep retrying

    const COUNTIES = overlayCoverage

    let cancelled = false

    const fetchCounty = async (state: string, county: string): Promise<{
      tillable: any[]; fsa: any[]; labels: any[]; got404: boolean; got503: boolean;
    }> => {
      // Pre-baked single-blob endpoint — backend ships gzipped, the
      // browser caches public-1d. After the first fetch, all
      // subsequent toggle-ons are instant from disk cache. The
      // browser handles Content-Encoding: gzip transparently.
      try {
        const res = await fetchWithAuth(
          `${API_URL}/api/map/county-overlay/${state}/${encodeURIComponent(county)}`
        )
        if (res.status === 404) {
          return { tillable: [], fsa: [], labels: [], got404: true, got503: false }
        }
        if (res.status === 503) {
          // Bake still warming on the backend. Frontend won't loop;
          // the user can hit the toggle again in a few seconds.
          return { tillable: [], fsa: [], labels: [], got404: false, got503: true }
        }
        if (!res.ok) {
          return { tillable: [], fsa: [], labels: [], got404: false, got503: false }
        }
        const data = await res.json()
        return {
          tillable: data?.tillable?.features || [],
          fsa: data?.fsa_clu?.features || [],
          labels: (data?.labels?.features || [])
              .map((f: any) => ({
            ...f,
            properties: {
              ...(f.properties || {}),
              // Bake the display string here so the label expression
              // doesn't have to do a to-string round-trip per render.
              // owner 12/24: a 0 rating is no rating: the same label as a missing one
              r: typeof f.properties?.r === 'number'
                ? (isNoRating(f.properties.r) ? null : fmtRating(f.properties.r))
                : f.properties?.r,
            },
          })),
          got404: false, got503: false,
        }
      } catch {
        return { tillable: [], fsa: [], labels: [], got404: false, got503: false }
      }
    }

    ;(async () => {
      const results = await Promise.all(
        COUNTIES.map(c => fetchCounty(c.state, c.county))
      )
      if (cancelled) return
      // Don't latch enrichmentAvailableRef off when SOME counties 404
      // (newer counties may only have soils-csb data, no legacy
      // tillable/fsa overlay). Only kill the loop if EVERY county
      // 404'd — meaning the backend is missing all coverage.
      if (results.length > 0 && results.every(r => r.got404)) {
        enrichmentAvailableRef.current = false
        return
      }
      // 503 = bake still warming. Don't latch enrichmentAvailableRef
      // off — just render whatever DID load and let a retry click
      // pick up the missing county.
      const tillableFeats = results.flatMap(r => r.tillable)
      const fsaFeats = results.flatMap(r => r.fsa)
      const labelFeats = results.flatMap(r => r.labels)
      const tSrc = map.getSource('parcel-enrichment-tillable') as any
      const fSrc = map.getSource('parcel-enrichment-fsa-clu') as any
      const lSrc = map.getSource('parcel-enrichment-labels') as any
      if (tSrc?.setData) tSrc.setData({ type: 'FeatureCollection', features: tillableFeats })
      if (fSrc?.setData) fSrc.setData({ type: 'FeatureCollection', features: fsaFeats })
      if (lSrc?.setData) lSrc.setData({ type: 'FeatureCollection', features: labelFeats })
    })()

    return () => { cancelled = true }
  }, [mapLoaded, isEnrichmentPilot, enrichmentOverlay, overlayCoverage])

  // Lazy-fetch the WorldCover blob the first time the operator
  // switches the data-source toggle. Each county is ~7–12MB gzipped
  // and ships straight from the backend's in-memory cache (the
  // committed pre-bake under data/county_overlay_worldcover/). After
  // the first fetch the browser caches the response for a day, so
  // re-toggling is instant.
  useEffect(() => {
    if (!isEnrichmentPilot) return
    if (tillableSource !== 'worldcover') return
    if (worldcoverLoadedRef.current) return
    const map = mapRef.current
    if (!map || !mapLoaded) return

    const COUNTIES = overlayCoverage.map(c => `${c.state}/${c.county}`)
    let cancelled = false

    ;(async () => {
      const tillableOut: any[] = []
      const labelsOut: any[] = []
      try {
        const results = await Promise.all(COUNTIES.map(async key => {
          const res = await fetchWithAuth(
            `${API_URL}/api/map/county-overlay/${key}/worldcover`
          )
          if (!res.ok) return { tillable: [], labels: [] }
          const data = await res.json()
          return {
            tillable: data?.tillable?.features || [],
            labels: (data?.labels?.features || [])
              .map((f: any) => ({
              ...f,
              properties: {
                ...(f.properties || {}),
                // owner 12/24: a 0 rating is no rating: the same label as a missing one
                r: typeof f.properties?.r === 'number'
                  ? (isNoRating(f.properties.r) ? null : fmtRating(f.properties.r))
                  : f.properties?.r,
              },
            })),
          }
        }))
        for (const r of results) {
          tillableOut.push(...r.tillable)
          labelsOut.push(...r.labels)
        }
      } catch { /* silent */ }
      if (cancelled) return
      const tSrc = map.getSource('parcel-enrichment-tillable-worldcover') as any
      const lSrc = map.getSource('parcel-enrichment-labels-worldcover') as any
      if (tSrc?.setData) tSrc.setData({ type: 'FeatureCollection', features: tillableOut })
      if (lSrc?.setData) lSrc.setData({ type: 'FeatureCollection', features: labelsOut })
      worldcoverLoadedRef.current = true
    })()

    return () => { cancelled = true }
  }, [tillableSource, isEnrichmentPilot, mapLoaded, overlayCoverage])

  // Lazy-fetch the SSURGO (Land ID-style) soil polygons the first
  // time the data-source toggle hits 'ssurgo' OR 'ssurgo_csb'.
  // Same lazy-load pattern as the WorldCover blob above; the soils
  // blob is the heaviest of the three (~10-15MB gzipped) since
  // SSURGO ships 20K+ vector polygons per county.
  //
  // 'ssurgo'     → /soils endpoint (FSA + ≥65% CDL coverage)
  // 'ssurgo_csb' → /soils-csb endpoint (FSA + ≥65% CSB cropland
  //                coverage, with non-cropland CSB sub-regions
  //                punched as smooth internal holes — should
  //                exclude waterway / house FSAs that CDL keeps)
  //
  // The two variants share the same MapLibre source + layers, so
  // switching between them only re-fetches; layers stay registered.
  // SSURGO soils overlay now uses a vector tile source — MapLibre
  // fetches /api/tiles/soils/{z}/{x}/{y}.mvt automatically based on
  // viewport. No per-county GeoJSON fetch + merge needed. The source
  // was added once in the map-init block above. The per-county
  // fetch + Promise.allSettled loop was removed when the overlay
  // went MVT-only to scale past ~6 counties.

  // ── Native tract-pin source: setData only (NEVER recreate the layer).
  // The tract-pin-circles / tract-pin-labels layers were registered once
  // in map-init; here we just push fresh data whenever the memo changes.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const src = map.getSource('tract-pins') as maplibregl.GeoJSONSource | undefined
    if (src) src.setData(tractPinGeoJSON)
  }, [mapLoaded, tractPinGeoJSON])

  // Keep tract-pin-plus's "+" visibility in sync with comp mode, on every
  // subjectTractId change (map-init only sets the INITIAL visibility from
  // subjectTractIdRef.current — this covers a mode flip on an
  // already-mounted map, same as the DURABLE_DOT_PLUS_LAYER mode-sync
  // effect above). tract-pin-labels' price/acre text is never touched —
  // explore mode's label is unchanged, comp mode just adds the "+" on top.
  // ownerSearchActive ANDs in here too (owner bug report 2026-07-24): an
  // owner-parcels search must hide the "+" glyph the same as every other
  // tract-pin layer, even in comp mode — see ownerSearchActive's
  // declaration up near ownerParcelsChip for the single-source-of-truth
  // rationale.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    if (!map.getLayer('tract-pin-plus')) return
    try {
      map.setLayoutProperty('tract-pin-plus', 'visibility', (subjectTractId && !ownerSearchActive) ? 'visible' : 'none')
    } catch {/* layer torn down */}
  }, [mapLoaded, subjectTractId, ownerSearchActive])

  // Owner-search-only display gate, tract-pin-circles/-labels half (owner
  // bug report 2026-07-24): these two layers have no other visibility
  // effect (they're 'visible' from map-init and never toggled elsewhere),
  // so this is their sole source of truth. Hides both while
  // ownerSearchActive is true and restores 'visible' the instant it goes
  // false — see ownerSearchActive's declaration up near ownerParcelsChip.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    try {
      if (map.getLayer('tract-pin-circles')) {
        map.setLayoutProperty('tract-pin-circles', 'visibility', nameDotsOn ? 'none' : 'visible')
      }
      if (map.getLayer('tract-pin-dots-auction-keepout')) {
        map.setLayoutProperty('tract-pin-dots-auction-keepout', 'visibility', nameDotsOn ? 'none' : 'visible')
      }
      // The two text layers also answer to "Show labels" (owner 12/21).
      for (const id of ['tract-pin-labels', 'tract-pin-labels-auction']) setLabelLayerVis(map, id, !nameDotsOn)
      // The pink tract polygon fill/outline must hide with the pins —
      // they're the same "pink tract" visual as far as an owner search
      // is concerned (mobile gates its tract-polygon layers the same way).
      // Show Sales off (owner 12/24: "when sales dots are hidden, this
      // should also hide the auction pink boundaries") hides them too; the
      // tract pins themselves stay.
      const polyVis = (nameDotsOn || !salesShown) ? 'none' : 'visible'
      if (map.getLayer('tract-polygon-fill')) {
        map.setLayoutProperty('tract-polygon-fill', 'visibility', polyVis)
      }
      if (map.getLayer('tract-polygon-line')) {
        map.setLayoutProperty('tract-polygon-line', 'visibility', polyVis)
      }
    } catch {/* layer torn down */}
  }, [mapLoaded, nameDotsOn, salesShown])

  // ── Tract-pin interactions (click → detail/comp popup; hover cursor).
  // The report row for a tract — ONE builder shared by the tract click
  // handler (+ Report in the slide-out) and drag-to-report, so a dragged
  // tract is byte-identical to a clicked one.
  const buildTractSaleDetail = (tract: ApiMapTract): SaleDetail => {
  // The tract's ONE price (owner 11/17): the backend's display figures —
  // never the listing's asking price over this tract's acres.
  const price = apiTractPrice(tract)
  const markerPpa = price.pricePerAcre
  const markerBasis = price.basis

  return {
    id: tract.id,
    listingId: tract.listing_id,
    tractId: tract.id,
    auctionDate: tract.auction_date,
    totalAcres: tract.total_acres,
    tillableAcres: tract.tillable_acres,
    companyName: tract.company_name,
    salePrice: tract.sale_price,
    pricePerAcre: markerPpa,
    priceBasis: markerBasis,
    county: tract.county,
    state: tract.state,
    township: tract.township,
    soilRating: tract.soil_rating,
    // Rate metrics for the popup. soilRatingType names the rating so the
    // row can read "Price/PI" in IL and "Price/CSR2" in IA — sent by the
    // API rather than mapped client-side, so the app and the website
    // cannot disagree about what a state's rating is called.
    soilRatingType: tract.soil_rating_type,
    polygonCoordinates: tract.polygon_coordinates,
    saleStatus: tract.sale_status,
    listingType: tract.listing_type,
    askingPrice: tract.asking_price,
    landType: tract.land_type,
    landTypes: tract.land_types,
    pctTillable: tract.pct_tillable,
    pricePerTillableAcre: price.pricePerTillableAcre,
    pricePerSoilRating: price.pricePerSoilRating,
    price,
    sourceUrl: tract.source_url,
    // Coincident recorded deed(s) — see recomputeCoincidentDeeds. Read
    // from the ref (not the `tractDeeds` state directly) because this
    // handler is registered in an effect that doesn't re-run on every
    // deed resolution.
    deeds: tractDeedsRef.current.get(tract.id),
  }
  }

  // Wired ONCE per mapLoaded. Reads the full SaleDetail from
  // tractMapRef.current (keyed by tractId) so the GeoJSON feature stays
  // lean. Mirrors the old DOM onClick downstream logic exactly:
  //   comp mode  → onTractSelected (narrowed action bar)
  //   portalMode → onTractSelected
  //   otherwise  → setSelectedSale
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return

    const onClick = (e: maplibregl.MapLayerMouseEvent) => {
      // Set Pin placement / Draw Area mode (2026-09-08) — see
      // mapInteractionSuspendedRef.
      if (mapInteractionSuspendedRef.current) return
      // A grain elevator pin drawn on top takes the click (its own handler).
      if (clickClaimedByLayers(map, e.point, [ELEVATOR_LAYER])) return
      const f = e.features?.[0]
      if (!f) return
      const tractId = (f.properties?.tractId as string) || ''
      const tract = tractMapRef.current.get(tractId)
      if (!tract) return

      const saleData: SaleDetail = buildTractSaleDetail(tract)

      // Task #26 (one click, one panel): tract is top priority — it wins
      // over any sale-dot or parcel/overlay panel already open from a
      // previous click.
      setLandDetail(null)
      // Owner fix 9/9: opening a tract detail must close the Utilities
      // panel first — otherwise the detail panel renders hidden behind it.
      setUtilitiesOpen(false)
      if (subjectTractIdRef.current && portalMode && onTractSelected) {
        // Comp mode now opens the SAME left slide-out a tract opens in
        // explore mode, instead of an inline anchored popup (owner ruling
        // 2026-08-17 — the popup showed less than the slide-out and was a
        // second detail UI to keep in sync). The parent narrows the action
        // bar to the popup's three buttons via its own comp-mode flag; see
        // TractDetailActionBar's `compMode`.
        //
        // subjectTractId is only ever set from /access, which also passes
        // portalMode, so this branch is what actually runs in comp mode —
        // but it is guarded on both rather than assuming, and falls
        // through to the standalone modal below if that ever stops holding.
        lastPortalSaleRef.current = saleData
        onTractSelected(saleData)
      } else if (portalMode && onTractSelected) {
        lastPortalSaleRef.current = saleData
        onTractSelected(saleData)
      } else {
        setSelectedSale(saleData)
      }
    }

    const onEnter = () => { if (mapInteractionSuspendedRef.current) return; map.getCanvas().style.cursor = 'pointer' }
    const onLeave = () => { if (mapInteractionSuspendedRef.current) return; map.getCanvas().style.cursor = '' }

    // ── My Project Maps: opens the SAME detail panel a normal tract
    // does — restored from history (commits 6ce0e53, dd69aed; owner fix
    // 9/9 replaced the earlier "click adds it to the report" behavior,
    // e781c43, which the owner never wanted duplicated — Add to Report is
    // that panel's own button, one way to build a comparable, not two).
    // A click may land on the tract's blue wash OR on one of the
    // land-type polygons drawn on top of it; only `myTractsRef` carries
    // the full tract record, so it is resolved by id either way rather
    // than trusting whichever feature happened to be hit.
    const onMyTractClick = (e: any) => {
      if (mapInteractionSuspendedRef.current) return
      if (clickClaimedByLayers(map, e.point, [ELEVATOR_LAYER]) || placeAt(map, e.point)) return
      const f = e.features?.[0]
      if (!f) return
      const hitId = f.properties?.tractId
      const t = myTractsRef.current.find(x => x.id === hitId)
      if (!t) return
      // Owner 11/2: open the Saved Tract slide-out (details + reports).
      setLandDetail(null)
      setUtilitiesOpen(false)
      setSavedPanelOpen(false)
      setSavedTractOpen({ id: t.id })
    }
    for (const lyr of ['my-tracts-fill', 'my-tract-shapes-fill']) {
      map.on('click', lyr, onMyTractClick)
      map.on('mouseenter', lyr, onEnter)
      map.on('mouseleave', lyr, onLeave)
    }

    map.on('click', 'tract-pin-circles', onClick)
    map.on('mouseenter', 'tract-pin-circles', onEnter)
    map.on('mouseleave', 'tract-pin-circles', onLeave)
    // Same handler on the tract POLYGON fill — clicking anywhere on a tract
    // boundary (not just the pin) opens the tract details. Polygon features
    // carry properties.tractId (buildExplorePolygonGeoJSON), so onClick resolves
    // the tract identically.
    map.on('click', 'tract-polygon-fill', onClick)
    map.on('mouseenter', 'tract-polygon-fill', onEnter)
    map.on('mouseleave', 'tract-polygon-fill', onLeave)
    return () => {
      for (const lyr of ['my-tracts-fill', 'my-tract-shapes-fill']) {
        map.off('click', lyr, onMyTractClick)
        map.off('mouseenter', lyr, onEnter)
        map.off('mouseleave', lyr, onLeave)
      }
      map.off('click', 'tract-pin-circles', onClick)
      map.off('mouseenter', 'tract-pin-circles', onEnter)
      map.off('mouseleave', 'tract-pin-circles', onLeave)
      map.off('click', 'tract-polygon-fill', onClick)
      map.off('mouseenter', 'tract-polygon-fill', onEnter)
      map.off('mouseleave', 'tract-polygon-fill', onLeave)
    }
  }, [mapLoaded, portalMode, onTractSelected])

  // Quick lookup of today's tracts by id. Today's tracts are fetched
  // separately (/api/map/tracts/today) and are NOT in tractMapRef, so the
  // today-pin click handler resolves the full tract from here.
  const todayTractsByIdRef = useRef<Map<string, ApiMapTract>>(new Map())
  useEffect(() => {
    todayTractsByIdRef.current = new Map(todayTracts.map(t => [t.id, t]))
  }, [todayTracts])

  // Push today's-auction points into the native today-pins source. Each dot
  // sits on its true stored lat/lng at every zoom (no cluster-centroid drift,
  // the bug that dragged a Kansas dot to Texas when zoomed out), and being a
  // GL circle layer it stays fully opaque in 3D (DOM markers faded behind the
  // terrain mesh).
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const src = map.getSource('today-pins') as maplibregl.GeoJSONSource | undefined
    if (src) src.setData(todayPinGeoJSON)
  }, [mapLoaded, todayPinGeoJSON])

  // Pulse the today-pin halo (radius + fade) — restores the "live" pulse the
  // old DOM markers had, now on the GL layer (whose dot position is
  // shader-exact at every zoom). Runs only while there are today dots AND the
  // layer is shown (3D; in 2D the dots are DOM markers) — see mapAnimation.ts.
  const hasTodayDots = todayTracts.length > 0
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded || !hasTodayDots) return
    const PERIOD = 1600 // ms per pulse
    return animateMapLayers(map, ['today-pin-pulse'], (ts) => {
      const phase = (ts % PERIOD) / PERIOD // 0..1
      map.setPaintProperty('today-pin-pulse', 'circle-radius', 6 + phase * 16)          // 6 → 22 px
      map.setPaintProperty('today-pin-pulse', 'circle-opacity', 0.45 * (1 - phase))     // 0.45 → 0
    })
  }, [mapLoaded, hasTodayDots])

  // Shared today-pin click dispatch. A green dot represents the WHOLE
  // auction (not a single tract), so a click opens the full Listing Details
  // — except in the firm portal, where onTractSelected keeps the portal flow
  // intact. (Per user 2026-06-05.) Extracted to a callback so BOTH the GL
  // today-pin-core layer (3D mode) and the DOM today-marker (2D mode, added
  // below so the dots paint above the state silhouettes) resolve a click
  // identically.
  const handleTodayPinClick = useCallback((tractId: string) => {
    const tract = todayTractsByIdRef.current.get(tractId)
    if (!tract) return

    if (portalMode && onTractSelected) {
      const price = apiTractPrice(tract)
      const ppa = price.pricePerAcre
      const ppaBasis = price.basis
      // Task #26 (one click, one panel): tract is top priority — opening
      // the portal Tract Detail panel must close the parcel/land panel
      // and any comp popup left over from a previous click.
      setLandDetail(null)
      setSelectedSale(null)
      const todaySaleData: SaleDetail = {
        id: tract.id,
        listingId: tract.listing_id,
        tractId: tract.id,
        auctionDate: tract.auction_date,
        totalAcres: tract.total_acres,
        tillableAcres: tract.tillable_acres,
        companyName: tract.company_name,
        salePrice: tract.sale_price,
        pricePerAcre: ppa,
        priceBasis: ppaBasis,
        county: tract.county,
        state: tract.state,
        township: tract.township,
        soilRating: tract.soil_rating,
        // Rate metrics for the popup. soilRatingType names the rating so the
        // row can read "Price/PI" in IL and "Price/CSR2" in IA — sent by the
        // API rather than mapped client-side, so the app and the website
        // cannot disagree about what a state's rating is called.
        soilRatingType: tract.soil_rating_type,
        polygonCoordinates: tract.polygon_coordinates,
        saleStatus: tract.sale_status,
        listingType: tract.listing_type,
        askingPrice: tract.asking_price,
        landType: tract.land_type,
        landTypes: tract.land_types,
        pctTillable: tract.pct_tillable,
        pricePerTillableAcre: price.pricePerTillableAcre,
        pricePerSoilRating: price.pricePerSoilRating,
        price,
        sourceUrl: tract.source_url,
        deeds: tractDeedsRef.current.get(tract.id),
      }
      lastPortalSaleRef.current = todaySaleData
      onTractSelected(todaySaleData)
      return
    }
    if (tract.listing_id) {
      window.location.href = `/access?listing=${encodeURIComponent(tract.listing_id)}`
    }
  }, [portalMode, onTractSelected])

  // today-pin-core interactions — GL layer path, active in 3D mode (the DOM
  // today-marker below handles clicks in 2D).
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return

    const onClick = (e: maplibregl.MapLayerMouseEvent) => {
      // Set Pin placement / Draw Area mode (2026-09-08) — see
      // mapInteractionSuspendedRef.
      if (mapInteractionSuspendedRef.current) return
      // A grain elevator pin drawn on top takes the click (its own handler).
      if (clickClaimedByLayers(map, e.point, [ELEVATOR_LAYER])) return
      const f = e.features?.[0]
      if (!f) return
      const tractId = (f.properties?.tractId as string) || ''
      handleTodayPinClick(tractId)
    }

    const onEnter = () => { if (mapInteractionSuspendedRef.current) return; map.getCanvas().style.cursor = 'pointer' }
    const onLeave = () => { if (mapInteractionSuspendedRef.current) return; map.getCanvas().style.cursor = '' }

    map.on('click', 'today-pin-core', onClick)
    map.on('mouseenter', 'today-pin-core', onEnter)
    map.on('mouseleave', 'today-pin-core', onLeave)
    return () => {
      map.off('click', 'today-pin-core', onClick)
      map.off('mouseenter', 'today-pin-core', onEnter)
      map.off('mouseleave', 'today-pin-core', onLeave)
    }
  }, [mapLoaded, handleTodayPinClick])

  // Today's-auction green dots — DOM marker path, active in 2D mode. Built
  // from the SAME todayPinGeoJSON that feeds the today-pins GL source above
  // (identical per-tract lng/lat, including the co-location fan-out for
  // stacked auctions), so the DOM dot and the GL dot never disagree on
  // position. Uses plain marker.setLngLat per tract — no clustering, no
  // manual projection — which is why the state-name badges (also DOM
  // markers) don't drift on zoom; this follows the same pattern. Mirrors the
  // today-pins source-update effect's deps (mapLoaded, todayPinGeoJSON).
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return

    todayMarkersRef.current.forEach(m => m.remove())
    todayMarkersRef.current = []

    for (const feature of todayPinGeoJSON.features) {
      const geom = feature.geometry
      if (!geom || geom.type !== 'Point') continue
      const [lng, lat] = geom.coordinates as [number, number]
      const tractId = (feature.properties?.tractId as string) || ''

      const el = document.createElement('div')
      el.className = 'gg-today-dot-shell'
      // 3D mode uses the GL layer instead (stays opaque on the terrain
      // mesh) — if this effect rebuilds while 3D is active (today dots
      // refetched), keep the new markers hidden until 2D is restored.
      if (terrain3DOnRef.current) el.style.display = 'none'

      const halo = document.createElement('div')
      halo.className = 'gg-today-dot-halo'
      el.appendChild(halo)

      const core = document.createElement('div')
      core.className = 'gg-today-dot-core'
      el.appendChild(core)

      // Click/hover mirror the today-pin-core GL layer's behavior exactly
      // (via the shared handleTodayPinClick callback) so switching between
      // 2D DOM markers and 3D GL circles never changes what a click does.
      // Mailings / Set Pin / Draw Area (owner 12/18): a click here is a plain
      // map click, so it must NOT open the tract panel. This DOM marker sits
      // above the map canvas, so it does not go through the layer handlers'
      // mapInteractionSuspendedRef check unless it does it itself. Returning
      // without stopPropagation lets the click reach the map and set or move
      // the Mailing pin.
      el.addEventListener('click', () => {
        if (mapInteractionSuspendedRef.current) return
        handleTodayPinClick(tractId)
      })
      el.addEventListener('mouseenter', () => { if (mapInteractionSuspendedRef.current) return; map.getCanvas().style.cursor = 'pointer' })
      el.addEventListener('mouseleave', () => { if (mapInteractionSuspendedRef.current) return; map.getCanvas().style.cursor = '' })

      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([lng, lat])
        .addTo(map)
      todayMarkersRef.current.push(marker)
    }

    return () => {
      todayMarkersRef.current.forEach(m => m.remove())
      todayMarkersRef.current = []
    }
  }, [mapLoaded, todayPinGeoJSON, handleTodayPinClick])

  // ── Report numbers on the map (owner 2026-10-29): the same yellow box and
  // black number as the card, at each report row's coordinate, so the user
  // can tell which parcel/tract is which. DOM markers: a handful at most.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    reportNumberMarkersRef.current.forEach(m => m.remove())
    reportNumberMarkersRef.current = []
    const centroidOf = (poly: any): [number, number] | null => {
      // polygon_coordinates is a ring [[lng,lat],...] or a list of rings
      if (!Array.isArray(poly) || !poly.length) return null
      const ring: any[] = Array.isArray(poly[0]) && Array.isArray(poly[0][0]) ? poly[0] : poly
      const pts = ring.filter((p: any) => Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number')
      if (pts.length < 3) return null
      const sx = pts.reduce((a: number, p: any) => a + p[0], 0), sy = pts.reduce((a: number, p: any) => a + p[1], 0)
      return [sx / pts.length, sy / pts.length]
    }
    ;(reportRows || []).forEach((row, i) => {
      let lat = row.latitude, lng = row.longitude
      if (typeof lat !== 'number' || typeof lng !== 'number' || !isFinite(lat) || !isFinite(lng)) {
        // A tract added from the auction panel's tract card has a boundary
        // but no coordinate — put the number at the boundary's centre.
        const c = centroidOf((row as any).polygonCoordinates)
        if (!c) return
        lng = c[0]; lat = c[1]
      }
      const el = document.createElement('div')
      el.textContent = String(i + 1)
      Object.assign(el.style, {
        minWidth: '32px', height: '32px', padding: '0 7px', borderRadius: '7px',
        background: '#FFD60A', color: '#000', border: '2px solid #C9A100',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontFamily: 'system-ui, -apple-system, sans-serif', fontWeight: '800', fontSize: '14px', lineHeight: '1',
        boxShadow: '0 2px 6px rgba(0,0,0,0.5)', pointerEvents: 'none', boxSizing: 'border-box',
      } as CSSStyleDeclaration)
      const marker = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat([lng, lat]).addTo(map)
      reportNumberMarkersRef.current.push(marker)
    })
    return () => {
      reportNumberMarkersRef.current.forEach(m => m.remove())
      reportNumberMarkersRef.current = []
    }
  }, [mapLoaded, reportRows])

  // ── Report-highlight (portal mode): drive the tract-pin-circles pink
  // stroke via setFeatureState({highlighted}) instead of mutating DOM.
  // Re-applies on every reportIds change AND after the source reloads
  // (tractPinGeoJSON dep) since setData clears feature-state.
  const prevHighlightedRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    if (!map.getSource('tract-pins')) return
    // Clear previously-highlighted features that are no longer selected.
    const next = (portalMode && reportIds) ? reportIds : new Set<string>()
    prevHighlightedRef.current.forEach(id => {
      if (!next.has(id)) {
        try { map.setFeatureState({ source: 'tract-pins', id }, { highlighted: false }) } catch {}
      }
    })
    next.forEach(id => {
      try { map.setFeatureState({ source: 'tract-pins', id }, { highlighted: true }) } catch {}
    })
    prevHighlightedRef.current = new Set(next)
  }, [mapLoaded, portalMode, reportIds, tractPinGeoJSON])

  // ── Comparable-visibility: a layer `filter` on both tract-pin layers
  // restricts to the comparable panel's visible IDs. null = show all.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    if (!map.getLayer('tract-pin-circles')) return
    const filter = comparableVisibleIds
      ? (['in', ['get', 'tractId'], ['literal', Array.from(comparableVisibleIds)]] as any)
      // An opened county: below zoom 9 only its own tracts.
      : openedFilter(drawnCounty, ['in', ['get', 'tractId'], ['literal', drawnCounty?.tractIds ?? []]]) as any
    try {
      map.setFilter('tract-pin-circles', filter)
      // The label layers keep their plain / auction split (owner 12/11).
      const withBase = (base: unknown) => (filter ? ['all', base, filter] : base) as any
      map.setFilter('tract-pin-labels', withBase(TRACT_PIN_LABEL_BASE_FILTER))
      map.setFilter('tract-pin-labels-auction', withBase(TRACT_PIN_AUCTION_LABEL_BASE_FILTER))
      map.setFilter('tract-pin-dots-auction-keepout', withBase(TRACT_PIN_AUCTION_LABEL_BASE_FILTER))
    } catch {/* layer not ready */}
  }, [mapLoaded, comparableVisibleIds, drawnCounty])

  // Create dedicated subject tract marker in comparables mode
  const subjectMarkerRef = useRef<maplibregl.Marker | null>(null)
  useEffect(() => {
    const map = mapRef.current
    // Remove previous subject marker
    if (subjectMarkerRef.current) {
      subjectMarkerRef.current.remove()
      subjectMarkerRef.current = null
    }
    if (!portalMode || !subjectTractLocation || !map) return

    // Create a prominent subject tract marker
    const el = document.createElement('div')
    el.style.display = 'flex'
    el.style.flexDirection = 'column'
    el.style.alignItems = 'center'
    // Above the state shapes (10) and today dots (11), under the profile button (15).
    el.style.zIndex = '12'

    // Label
    const label = document.createElement('div')
    label.textContent = 'SUBJECT TRACT'
    label.style.cssText = `
      background: rgba(14,165,233,0.2);
      border: 2px solid #0EA5E9;
      color: #0EA5E9;
      font-size: 11px;
      font-weight: 800;
      padding: 3px 10px;
      border-radius: 6px;
      margin-bottom: 4px;
      white-space: nowrap;
      letter-spacing: 0.5px;
      text-shadow: 0 1px 3px rgba(0,0,0,0.5);
      backdrop-filter: blur(4px);
    `
    el.appendChild(label)

    // Pin with pulsing ring
    const pinContainer = document.createElement('div')
    pinContainer.style.cssText = 'position: relative; width: 24px; height: 24px;'

    // Pulsing ring
    const ring = document.createElement('div')
    ring.style.cssText = `
      position: absolute;
      inset: -8px;
      border-radius: 50%;
      border: 2px solid #0EA5E9;
      animation: subjectPulse 2s ease-out infinite;
    `
    pinContainer.appendChild(ring)

    // Second ring (delayed)
    const ring2 = document.createElement('div')
    ring2.style.cssText = `
      position: absolute;
      inset: -8px;
      border-radius: 50%;
      border: 2px solid #0EA5E9;
      animation: subjectPulse 2s ease-out 1s infinite;
    `
    pinContainer.appendChild(ring2)

    // Main pin
    const pin = document.createElement('div')
    pin.style.cssText = `
      width: 24px;
      height: 24px;
      border-radius: 50%;
      background: #0EA5E9;
      border: 3px solid #fff;
      box-shadow: 0 0 0 4px rgba(14,165,233,0.4), 0 0 20px 6px rgba(14,165,233,0.5);
      position: relative;
      z-index: 1;
    `
    pinContainer.appendChild(pin)
    el.appendChild(pinContainer)

    // Add CSS animation if not already present
    if (!document.getElementById('subject-pulse-style')) {
      const style = document.createElement('style')
      style.id = 'subject-pulse-style'
      style.textContent = `
        @keyframes subjectPulse {
          0% { transform: scale(1); opacity: 0.8; }
          100% { transform: scale(2.5); opacity: 0; }
        }
      `
      document.head.appendChild(style)
    }

    const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' })
      .setLngLat([subjectTractLocation.lng, subjectTractLocation.lat])
      .addTo(map)

    subjectMarkerRef.current = marker

    return () => {
      marker.remove()
      subjectMarkerRef.current = null
    }
  }, [portalMode, subjectTractLocation])

  // Shared-link pin marker: see the unified `pin` marker effect declared
  // alongside the pin/Utilities-panel state above (it now covers both a
  // shared-link pin and a user-dropped "Set Pin" pin with one marker).

  // ─────────────────────────────────────────────────────────────
  // 3-tier zoom system: state silhouettes → county squares → tract
  // pins. Hard-gated so only one tier's markers are in the DOM at
  // any zoom. Each tier's effect tears down its own markers (with
  // fade-out) and rebuilds when its data or the active tier changes.
  // ─────────────────────────────────────────────────────────────

  // STATE BADGES — silhouette + count, sized to the projected bbox
  // of each state so the silhouette sits over its real on-map
  // footprint. Inner sized inline; resize wired to map "move" so
  // badges stay locked to their footprints during pan/zoom.
  //
  // FADE BAND: once the live zoom crosses FADE_START the badges
  // fade out smoothly (opacity driven by the real-time "zoom" event,
  // NOT by React state so there's no per-frame setState). The per-frame
  // bbox resize is suppressed above FADE_START — that resize is the
  // root cause of the mid-zoom glitch. Badges are fully gone at
  // FADE_END (≤ STATE_TIER_MAX=6), so the glitch zone is never reached.
  const FADE_START = 5.0   // fully opaque at or below this zoom
  const FADE_END   = 5.8   // fully transparent at or above this zoom

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return

    fadeOutAndRemove(stateMarkersRef.current)
    stateMarkersRef.current = []
    // Owner screenshot (2026-07-10): a filter or Goat Search result
    // overlaps the state silhouettes/labels/Filter-badges/goat icons at
    // low zoom, cluttering the map on top of the actual result bubbles.
    // Reuse the SAME hasActiveFilters signal the county count-bubble
    // layer gates on (line ~6317) so the two stay consistent — hide the
    // whole silhouette overlay whenever a filter/search is active, show
    // it again once cleared. Doesn't touch the result bubbles/pins.
    if (currentTier !== 'state' || hasActiveFilters) return

    const sized: Array<{
      inner: HTMLElement
      bbox: [[number, number], [number, number]]
    }> = []
    const MIN_BADGE_PX = 70
    const SHRINK_FACTOR = 0.92

    const sizeBadge = (
      inner: HTMLElement,
      bbox: [[number, number], [number, number]],
    ) => {
      const tl = map.project([bbox[0][0], bbox[1][1]])
      const br = map.project([bbox[1][0], bbox[0][1]])
      let w = Math.max(MIN_BADGE_PX, Math.abs(br.x - tl.x) * SHRINK_FACTOR)
      let h = Math.max(MIN_BADGE_PX, Math.abs(br.y - tl.y) * SHRINK_FACTOR)
      // Clamp (owner 10/30): a badge stretched past ~1000 px mid zoom-out
      // is what made Chrome paint the shadow's blur region as a black
      // rectangle. Badges are fading out at those zooms anyway.
      const MAX_BADGE_PX = 1000
      const over = Math.max(w, h) / MAX_BADGE_PX
      if (over > 1) { w /= over; h /= over }
      inner.style.width = `${w}px`
      inner.style.height = `${h}px`
    }

    // Render a badge for EVERY state with a known silhouette/centroid,
    // not just states that have tracts in the DB. Once the Regrid API
    // is wired up we'll have data for every state, so badges should
    // appear nationwide regardless of current tract count.
    const allStates = Array.from(new Set<string>([
      ...Object.keys(stateSilhouettes),
      ...Object.keys(stateCentroids),
      ...stateCounts.map(s => s.state),
    ]))
    // Restricted user (spec §3, owner 2026-09-15 item 18): this badge's
    // "Filter" link is itself a quick state-filter (seeds stateFilter to
    // the clicked state and zooms in) — nationwide badges here would let
    // a restricted user "quick-filter" into a state their plan doesn't
    // cover. Scope the badge grid to allowedStates the same way the
    // Filter Panel's state chips are scoped below.
    const scopedStates = allowedStates ? allStates.filter(s => allowedStates.includes(s)) : allStates
    for (const state of scopedStates) {
      let lng: number | undefined
      let lat: number | undefined
      const c = stateCentroids[state]
      if (c) {
        lng = c[0]; lat = c[1]
      } else {
        const bounds = STATE_BOUNDS[state]
        if (!bounds) continue
        lng = (bounds[0][0] + bounds[1][0]) / 2
        lat = (bounds[0][1] + bounds[1][1]) / 2
      }

      const silhouettePath = stateSilhouettes[state]
      const bbox = stateBboxes[state]

      const maskId = `aem-cut-${state}`

      const el = document.createElement('div')
      el.className = 'aem-marker-shell'
      const inner = document.createElement('div')
      inner.className = 'aem-state-badge'
      // Hovering shadow: render the silhouette TWICE inside one SVG.
      // First copy is a translated + blurred shadow, masked so only
      // the part OUTSIDE the silhouette draws. Second copy is the
      // 62%-opacity silhouette on top. Result: shadow appears only
      // along the bottom-right edge, silhouette stays see-through,
      // state appears to lift off the map.
      // Owner 10/30: same look as before, WITHOUT the SVG blur filter —
      // Chrome painted the filter's whole region as a dark rectangle
      // when a badge was stretched large mid zoom-out (reproduced in a
      // headless run after restoring feGaussianBlur). The soft edge is
      // now three masked offset copies at fading opacity: no filter,
      // nothing can paint outside the state outline, and the shadow stays
      // on through zoom animations (owner 10/30). A state with no
      // outline draws NO shape (the old rounded-rectangle fallback is
      // what overlapping bounding boxes would look like).
      inner.innerHTML = `
        <svg class="aem-state-shape" viewBox="0 0 100 100"
             preserveAspectRatio="none">
          ${silhouettePath ? `
            <defs>
              <mask id="${maskId}" maskUnits="userSpaceOnUse"
                    x="-50" y="-50" width="200" height="200">
                <rect x="-50" y="-50" width="200" height="200" fill="white"/>
                <path d="${silhouettePath}" fill="black"/>
              </mask>
            </defs>
            <g class="aem-shadow" mask="url(#${maskId})" pointer-events="none">
              <path d="${silhouettePath}" fill="rgba(0,0,0,0.18)" transform="translate(4.5 6)" stroke="none"/>
              <path d="${silhouettePath}" fill="rgba(0,0,0,0.30)" transform="translate(3.6 4.8)" stroke="none"/>
              <path d="${silhouettePath}" fill="rgba(0,0,0,0.55)" transform="translate(2.6 3.5)" stroke="none"/>
            </g>
            <path d="${silhouettePath}"
                  fill="rgba(10,10,12,0.62)"
                  stroke="none" />
          ` : ''}
        </svg>
        <div class="aem-state-overlay">
          <img src="/goat-icon-white.png" alt="" class="aem-state-goat" />
          <div class="aem-state-name">${abbrToName(state)}</div>
          <a class="aem-state-link" data-action="filter">Filter</a>
        </div>
      `
      el.appendChild(inner)

      el.addEventListener('click', (ev) => {
        // Mailings (owner 12/18): zoomed far out the state badge sits under
        // the click, so it must neither zoom nor open the filter — the click
        // goes on to the map and sets or moves the Mailing pin.
        if (mapInteractionSuspendedRef.current) return
        const target = ev.target as HTMLElement
        const isFilterLink = target?.closest('[data-action="filter"]')
        ev.stopPropagation()
        if (isFilterLink) {
          // Registry-gated fields cleared here too (same reason as the
          // state-chip handler in the panel) — this seed jumps straight to
          // a single new state, so a soil/tillable/land-type value left
          // over from wherever the user was before must not keep
          // force-hiding dots via shouldHideParcelDotsForFilters once its
          // control is gone. Feeds both consumers below (the direct
          // setFilters here AND the re-seed effect that layers this same
          // object onto appliedFilters when the panel opens), so one fix
          // covers both paths.
          const seed = {
            stateFilter: state,
            countyFilters: [],
            townshipFilters: [],
            soilRatingMin: '',
            soilRatingMax: '',
            pctTillableMin: '',
            pctTillableMax: '',
            tillableAcresMin: '',
            tillableAcresMax: '',
            landTypes: [],
          }
          // Direct set covers the panel-already-open case (the re-seed
          // effect is keyed on filterOpen and won't run); the ref covers
          // the normal closed -> open case, where it would otherwise be
          // overwritten by appliedFilters.
          pendingFilterSeedRef.current = seed
          setFilters(prev => ({ ...prev, ...seed }))
          setFilterOpen(true)
        }
        map.easeTo({ center: [lng!, lat!], zoom: 7, duration: 900 })
      })

      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([lng, lat])
        .addTo(map)
      // Screen readers and keyboards (WCAG 2.5.3, 2.1.1): the badge is
      // named by the words it shows, and Enter/Space does what a click
      // on the badge does (zoom to the state).
      el.setAttribute('aria-label', `${abbrToName(state)} Filter`)
      el.tabIndex = 0
      el.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault()
          el.click()
        }
      })
      stateMarkersRef.current.push(marker)
      if (bbox) {
        sized.push({ inner, bbox })
        sizeBadge(inner, bbox)
      } else {
        inner.style.width = '100px'
        inner.style.height = '100px'
      }
    }

    // Per-frame move handler: resize badges to their projected bbox
    // ONLY when zoom is below the fade threshold. Above FADE_START the
    // badges are fading/gone and re-stretching them every frame is what
    // causes the mid-zoom glitch — skip it entirely.
    // Owner 10/30: resize on EVERY move while the badge is still visible
    // (below FADE_END), not only below FADE_START — a zoom-out that
    // settled in the fade band left badges stretched to the size they
    // were created at, overlapping their neighbours.
    const onMove = () => {
      const z = map.getZoom()
      if (z < FADE_END) {
        for (const { inner, bbox } of sized) sizeBadge(inner, bbox)
      }
    }
    map.on('move', onMove)
    map.on('moveend', onMove)

    // Live-zoom opacity: drive fade via direct DOM style manipulation
    // on the inner badge element. No React setState — that would cause
    // a per-frame re-render and a perf regression.
    const allInners = stateMarkersRef.current.map(m => {
      const shell = m.getElement()
      return shell?.firstElementChild as HTMLElement | null
    })
    const onZoomLive = () => {
      const z = map.getZoom()
      let opacity: number
      if (z <= FADE_START) {
        opacity = 1
      } else if (z >= FADE_END) {
        opacity = 0
      } else {
        opacity = 1 - (z - FADE_START) / (FADE_END - FADE_START)
      }
      for (const inner of allInners) {
        if (inner) inner.style.opacity = String(opacity)
      }
    }
    map.on('zoom', onZoomLive)

    return () => {
      map.off('move', onMove)
      map.off('moveend', onMove)
      map.off('zoom', onZoomLive)
      fadeOutAndRemove(stateMarkersRef.current)
      stateMarkersRef.current = []
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stateCounts, mapLoaded, currentTier, stateSilhouettes, stateBboxes, hasActiveFilters, allowedStates])

  // ── County COUNT bubbles (filter-active): setData + click. Visibility
  // is toggled by the hasActiveFilters effect below (setLayoutProperty),
  // and the county-NAME labels are hidden in the same effect so the two
  // never stack on a centroid.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const src = map.getSource('county-counts') as maplibregl.GeoJSONSource | undefined
    if (src) src.setData(countyCountGeoJSON)
  }, [mapLoaded, countyCountGeoJSON])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const onClick = (e: maplibregl.MapLayerMouseEvent) => {
      // Set Pin placement / Draw Area mode (2026-09-08) — see
      // mapInteractionSuspendedRef.
      if (mapInteractionSuspendedRef.current) return
      // A grain elevator pin drawn on top takes the click (its own handler).
      if (clickClaimedByLayers(map, e.point, [ELEVATOR_LAYER])) return
      const f = e.features?.[0]
      if (!f) return
      const geom = f.geometry as GeoJSON.Point
      const at = geom.coordinates as [number, number]
      // Find Comps keeps its own move; everywhere else the click frames the
      // county's matching sales.
      if (subjectTractIdRef.current) map.easeTo({ center: at, zoom: 10, duration: 800 })
      else openCountyCircleRef.current(String(f.properties?.state ?? ''), String(f.properties?.county ?? ''), at)
    }
    const onEnter = () => { if (mapInteractionSuspendedRef.current) return; map.getCanvas().style.cursor = 'pointer' }
    const onLeave = () => { if (mapInteractionSuspendedRef.current) return; map.getCanvas().style.cursor = '' }
    map.on('click', 'county-count-circles', onClick)
    map.on('mouseenter', 'county-count-circles', onEnter)
    map.on('mouseleave', 'county-count-circles', onLeave)
    return () => {
      map.off('click', 'county-count-circles', onClick)
      map.off('mouseenter', 'county-count-circles', onEnter)
      map.off('mouseleave', 'county-count-circles', onLeave)
    }
  }, [mapLoaded])

  // "Show labels" switch (owner 12/21): apply to every parcel/tract text
  // layer on the map now. Layers added later read labelsOnRef when they are
  // created; layers with their own show/hide rule keep it (labelBaseVisRef).
  // Read-before-write: a visibility write re-runs label placement, so only
  // layers that actually change are touched.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    try {
      for (const id of parcelTractLabelLayers(map.getStyle()?.layers as { id: string }[])) {
        const want = labelLayerVisibility(labelsOn, labelBaseVisRef.current.get(id) ?? true)
        if ((map.getLayoutProperty(id, 'visibility') ?? 'visible') !== want) map.setLayoutProperty(id, 'visibility', want)
      }
    } catch {/* map torn down */}
  }, [labelsOn, mapLoaded])

  // Show Parcels (owner 12/24): every parcel source's fill, lines, hover
  // outline and labels. Hidden layers take no clicks or hovers, so with it
  // off a tap on empty ground opens nothing (as below parcel zoom); tract
  // pins, sale dots and search results still open their panels. Layers made
  // later read parcelsShownRef. The labels keep answering to "Show labels"
  // too (their base rule here is "parcels shown").
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    const vis = parcelsShown ? 'visible' : 'none'
    try {
      for (const kind of ['fill', 'line', 'hover'] as const) {
        for (const id of parcelLayers(map, kind)) {
          if ((map.getLayoutProperty(id, 'visibility') ?? 'visible') !== vis) map.setLayoutProperty(id, 'visibility', vis)
        }
      }
      for (const kind of ['label', 'owner-label'] as const) {
        for (const id of parcelLayers(map, kind)) setLabelLayerVis(map, id, parcelsShown)
      }
      // Staff parcel overlay (admin-parcel-*-{st}) follows the switch too.
      for (const l of (map.getStyle()?.layers || []) as { id: string }[]) {
        if (/^admin-parcel-(fill|line)-[a-z]{2}$/.test(l.id)) {
          if ((map.getLayoutProperty(l.id, 'visibility') ?? 'visible') !== vis) map.setLayoutProperty(l.id, 'visibility', vis)
        } else if (/^admin-parcel-label-[a-z]{2}$/.test(l.id)) {
          setLabelLayerVis(map, l.id, parcelsShown)
        }
      }
    } catch {/* map torn down */}
  }, [parcelsShown, mapLoaded, regridConfig, setLabelLayerVis, adminParcelOverlay, adminParcelStates])

  // ── Filter-aware visibility swap (no layer recreation): when a filter
  // is active, show the pink county-COUNT bubbles and HIDE the plain
  // county-NAME labels; otherwise the reverse. Native minzoom/maxzoom on
  // each layer still governs the tier within these visibility states.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    // Nothing to count = no circle layer at all, so no circle drawn from
    // older data can ever stay on screen (owner 12/22).
    const countVis = hasActiveFilters && countyCirclesHaveData ? 'visible' : 'none'
    // Owner 2026-07-27: county NAME badges must stay visible even when a
    // filter is active (was hidden here so only the count circles showed).
    // Their own minzoom/maxzoom tier still governs WHEN they appear; this
    // only stops the filter state from suppressing them.
    const nameVis = 'visible'
    for (const [id, v] of [
      ['county-count-circles', countVis],
      ['county-count-labels', countVis],
      ['county-labels', nameVis],
    ] as const) {
      if (map.getLayer(id)) {
        try { map.setLayoutProperty(id, 'visibility', v) } catch {/* */}
      }
    }
    // Owner 2026-07-27: when the count circle is showing (filter active),
    // the name pill and the circle share the county centroid and collide —
    // text-allow-overlap:false then suppressed the NAME entirely (numbered
    // county showed no name). Push the name pill BELOW the circle and let it
    // overlap so it always renders under the number. No filter → no circle →
    // name centered at the centroid as before.
    if (map.getLayer('county-labels')) {
      try {
        map.setLayoutProperty('county-labels', 'text-offset', hasActiveFilters ? [0, 2.4] : [0, 0])
        map.setLayoutProperty('county-labels', 'text-allow-overlap', hasActiveFilters)
        map.setLayoutProperty('county-labels', 'icon-allow-overlap', hasActiveFilters)
      } catch {/* */}
    }
  }, [mapLoaded, hasActiveFilters, countyCirclesHaveData])

  // ─────────────────────────────────────────────────────────────────
  // Parcel Spotlight veil (owner-approved 2026-08-15). Sources/layers are
  // created ONCE, here, and torn down in this same effect's cleanup.
  //
  // Bug fix (2026-08-15 regression, "veil never renders"): this effect
  // only depends on `mapLoaded`, but the Regrid parcel layers (and the
  // soil/tillable overlay fills) depend on `mapLoaded && regridConfig` —
  // regridConfig is an extra async fetch, so on a real page load which of
  // these two effects runs FIRST is a genuine race, not a fixed order.
  // Declaration order in this file does NOT decide it (that was the
  // previous, incorrect assumption here — effects fire in declaration
  // order only within the same commit; these two fire on whichever
  // render each one's own deps first become truthy on, which differ).
  // When the veil effect wins the race, firstSymbolLayerId(map) finds no
  // real symbol layer yet (the only layers that exist are the raster
  // basemap + line borders) and returns undefined, so the veil gets
  // appended at the CURRENT top of the stack — which every layer added by
  // every later effect (with no beforeId of its own) then piles on top
  // of, burying the veil under every parcel fill and every soil/tillable
  // overlay fill permanently. regrid-parcels-fill is near-invisible so
  // this went unnoticed; any overlay fill toggled on paints solid color
  // right over the dim and the veil reads as "never rendering."
  // Fix, two-sided so it's correct regardless of which effect wins:
  //   1. Here: prefer 'regrid-parcels-line' as beforeId when it already
  //      exists (this effect lost the race) — lands the veil correctly on
  //      the very first paint.
  //   2. In the Regrid layer-registration effect above (search "Parcel
  //      Spotlight veil bug fix"): once regrid-parcels-line exists,
  //      reposition the veil group there if it was already created (this
  //      effect won the race) — corrects it after the fact.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !mapLoaded) return
    if (map.getSource(VEIL_SOURCE_ID)) return // already set up

    const beforeId = parcelLayers(map, 'line')[0] || firstSymbolLayerId(map)

    map.addSource(VEIL_SOURCE_ID, { type: 'geojson', data: EMPTY_FC })
    map.addSource(SELECT_SOURCE_ID, { type: 'geojson', data: EMPTY_FC })

    // Veil fill — opacity starts at 0 and is only ever changed via
    // setPaintProperty (see showOrMoveVeil/hideVeil below), each preceded
    // by a matching fill-opacity-transition so every state change animates
    // at the spec'd duration (or instantly under reduced motion).
    map.addLayer({
      id: VEIL_FILL_LAYER,
      type: 'fill',
      source: VEIL_SOURCE_ID,
      paint: { 'fill-color': VEIL_COLOR, 'fill-opacity': 0 },
    }, beforeId)

    // Selected-parcel highlight: fill, then a wide/blurred glow line, then
    // a crisp line on top of the glow. No click handler on any of these —
    // fill layers don't intercept pointer events unless one is attached,
    // so clicks pass straight through to the parcel-fill layer underneath.
    map.addLayer({
      id: SELECT_FILL_LAYER,
      type: 'fill',
      source: SELECT_SOURCE_ID,
      paint: { 'fill-color': SELECT_COLOR, 'fill-opacity': 0.12 },
    }, beforeId)
    map.addLayer({
      id: SELECT_GLOW_LAYER,
      type: 'line',
      source: SELECT_SOURCE_ID,
      paint: { 'line-color': SELECT_COLOR, 'line-width': 6, 'line-blur': 4, 'line-opacity': 0.5 },
    }, beforeId)
    map.addLayer({
      id: SELECT_LINE_LAYER,
      type: 'line',
      source: SELECT_SOURCE_ID,
      paint: { 'line-color': SELECT_COLOR, 'line-width': 2.5, 'line-opacity': 1 },
    }, beforeId)

    return () => {
      if (veilTimerRef.current) { clearTimeout(veilTimerRef.current); veilTimerRef.current = null }
      veilKeyRef.current = null
      try {
        if (!map.getStyle()) return
        for (const id of [SELECT_LINE_LAYER, SELECT_GLOW_LAYER, SELECT_FILL_LAYER, VEIL_FILL_LAYER]) {
          if (map.getLayer(id)) map.removeLayer(id)
        }
        for (const id of [SELECT_SOURCE_ID, VEIL_SOURCE_ID]) {
          if (map.getSource(id)) map.removeSource(id)
        }
      } catch {
        // map already torn down
      }
    }
  }, [mapLoaded])

  // Imperative veil transitions. Both are stable (empty deps — everything
  // they touch is a ref or a map/module constant) so they're safe to hand
  // to LandDetailPanel as a prop without retriggering its fetch effect.
  const showOrMoveVeil = useCallback((
    geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon,
    key: VeilSelectionKey,
    panelWidthShift: number,
    opts: { silent?: boolean } = {},
  ) => {
    const map = mapRef.current
    if (!map || !map.getSource(VEIL_SOURCE_ID)) return
    const veilSrc = map.getSource(VEIL_SOURCE_ID) as maplibregl.GeoJSONSource
    const selectSrc = map.getSource(SELECT_SOURCE_ID) as maplibregl.GeoJSONSource
    if (veilTimerRef.current) { clearTimeout(veilTimerRef.current); veilTimerRef.current = null }

    if (opts.silent) {
      // Authoritative geometry replacing this SAME selection's already-
      // shown tile-clipped shape — a silent shape correction, no
      // animation (spec point 3: "REPLACE the source data").
      veilSrc.setData(buildVeilFeatureCollection(geometry))
      selectSrc.setData(buildSelectFeatureCollection(geometry))
      veilKeyRef.current = key
      return
    }

    // Center-on-select camera move: once per genuinely NEW selection (this
    // read happens before veilKeyRef.current is reassigned below, and the
    // opts.silent branch above — the authoritative-geometry swap for the
    // SAME selection — already returned, so reaching here with an
    // unchanged key only happens on a harmless re-fire of this same
    // selection, e.g. the selection effect re-running because regridConfig
    // changed underneath it). See centerOnSelection's own doc comment for
    // the padding/isEasing reasoning, and centerOnSelectionWithRetry's for
    // why a retry is armed when the initial attempt is skipped for
    // still-easing (the sale-dot click path's own zoom-in racing this).
    if (veilKeyRef.current !== key) {
      centerOnSelectionWithRetry(map, geometry, key, panelWidthShift, veilKeyRef, centerRetryCleanupRef)
    }

    const reduced = veilPrefersReducedMotion()
    const isMove = veilKeyRef.current !== null && veilKeyRef.current !== key

    if (isMove && !reduced) {
      // 150ms dip: ease down, swap geometry at the bottom (hidden by the
      // dim, so the shape change itself is never visible), ease back up.
      setVeilOpacityTransition(map, VEIL_DIP_STEP_MS)
      try { map.setPaintProperty(VEIL_FILL_LAYER, 'fill-opacity', VEIL_DIP_OPACITY) } catch {/* */}
      veilTimerRef.current = setTimeout(() => {
        veilSrc.setData(buildVeilFeatureCollection(geometry))
        selectSrc.setData(buildSelectFeatureCollection(geometry))
        setVeilOpacityTransition(map, VEIL_DIP_STEP_MS)
        try { map.setPaintProperty(VEIL_FILL_LAYER, 'fill-opacity', VEIL_MAX_OPACITY) } catch {/* */}
        veilTimerRef.current = null
      }, VEIL_DIP_STEP_MS)
      veilKeyRef.current = key
      return
    }

    // OPEN (veil currently hidden), or a move under reduced motion: set
    // the new geometry immediately and fade/snap the opacity to target.
    veilSrc.setData(buildVeilFeatureCollection(geometry))
    selectSrc.setData(buildSelectFeatureCollection(geometry))
    setVeilOpacityTransition(map, reduced ? 0 : VEIL_FADE_IN_MS)
    try { map.setPaintProperty(VEIL_FILL_LAYER, 'fill-opacity', VEIL_MAX_OPACITY) } catch {/* */}
    veilKeyRef.current = key
  }, [])

  const hideVeil = useCallback(() => {
    const map = mapRef.current
    veilKeyRef.current = null
    if (veilTimerRef.current) { clearTimeout(veilTimerRef.current); veilTimerRef.current = null }
    if (centerRetryCleanupRef.current) { centerRetryCleanupRef.current(); centerRetryCleanupRef.current = null }
    if (!map || !map.getSource(VEIL_SOURCE_ID)) return
    const reduced = veilPrefersReducedMotion()
    setVeilOpacityTransition(map, reduced ? 0 : VEIL_FADE_OUT_MS)
    try { map.setPaintProperty(VEIL_FILL_LAYER, 'fill-opacity', 0) } catch {/* */}
    const clearData = () => {
      const veilSrc = map.getSource(VEIL_SOURCE_ID) as maplibregl.GeoJSONSource | undefined
      const selectSrc = map.getSource(SELECT_SOURCE_ID) as maplibregl.GeoJSONSource | undefined
      veilSrc?.setData(EMPTY_FC)
      selectSrc?.setData(EMPTY_FC)
      veilTimerRef.current = null
    }
    if (reduced) clearData()
    else veilTimerRef.current = setTimeout(clearData, VEIL_FADE_OUT_MS)
  }, [])

  // Reactive: THE single source of truth for "what should the veil show
  // right now", combining THREE mutually-exclusive selection states —
  // `landDetail` (parcel path, both modes), `selectedSale` (tract path on
  // the non-portal explore map, generalized 2026-08-17 — see the
  // tract-pin-circles/tract-polygon-fill click handler below, the only
  // place selectedSale is ever set to a real value), and
  // `externalTractSelection` (tract path in portalMode — the click handler
  // hands the tract off to the PARENT's `selectedTract` instead of setting
  // selectedSale; the parent mirrors it back down through this prop so the
  // veil still has something to key off of even though it doesn't own
  // that panel). Every call site that sets one of these always nulls/skips
  // the others for the same click, so at most one is ever non-null here.
  // This MUST stay one effect rather than split one-per-state: a
  // parcel→tract (or tract→parcel) handoff has to read as a single
  // showOrMoveVeil call with the OLD key still in veilKeyRef so it takes
  // the dip-transition branch — independent effects would have the losing
  // one call hideVeil() first (clearing veilKeyRef to null) and the
  // winning one then see "veil hidden" and fade in from scratch instead of
  // dipping.
  //
  // Also mirrors `landDetail` into landDetailRef (race-guard for
  // handleParcelGeometryResolved below).
  useEffect(() => {
    landDetailRef.current = landDetail
    landDetailStampRef.current = landDetail ? Date.now() : 0
    // Panel closed → its "Map layers here" lines go with it. Panel opened
    // (even late, after an async lookup) → it carries the lines, so the
    // stand-alone national-layer popup goes away.
    if (!landDetail) setNationalHere(null)
    else nationalPopupRef.current?.remove()
    parcelSelectionActiveRef.current = !!(landDetail && landDetail.source === 'parcel')

    if (landDetail && landDetail.source === 'parcel') {
      // Suppress any stuck Regrid hover highlight the instant a selection
      // opens (spec point 2) — the pink selection layers own this parcel's
      // emphasis now.
      const map = mapRef.current
      if (map && hoveredParcelPathRef.current) {
        try {
          setParcelFeatureState(map, hoveredParcelPathRef.current, [parcelSourceLayer(regridConfig)], { hover: false })
        } catch {/* source/layer not ready */}
        hoveredParcelPathRef.current = null
      }
      // Sale-dot 'parcel' clicks carry no tileGeometry (their tile feature
      // is a Point, not the parcel polygon) — those leave the veil exactly
      // as it was until handleParcelGeometryResolved's authoritative
      // geometry lands.
      if (landDetail.tileGeometry) {
        showOrMoveVeil(landDetail.tileGeometry, landDetail, LAND_DETAIL_PANEL_WIDTH)
      }
      return
    }

    // Tract selection, either surface. polygonCoordinates is ALREADY the
    // authoritative boundary (the same data tract-polygon-fill itself
    // renders from), so unlike parcels there's no tile-clipped/
    // authoritative-geometry two-step — one call is the whole story.
    const tractSelection = selectedSale || externalTractSelection || null
    if (tractSelection) {
      // panelWidthShift: 0 on the non-portal explore map (the tract detail
      // there is a screen-centered modal — no single side to shift toward,
      // see centerOnSelection's doc comment); negative (dodge LEFT) in
      // portalMode, where externalTractSelection is the only one of the
      // two that can be set.
      const panelWidthShift = externalTractSelection ? -PORTAL_TRACT_PANEL_WIDTH : 0
      const geometry = ringsToGeometry(tractSelection.polygonCoordinates)
      if (geometry) {
        showOrMoveVeil(geometry, tractSelection, panelWidthShift)
      } else if (veilKeyRef.current !== null) {
        // No usable boundary for this tract — spec: no veil at all rather
        // than a full-screen dim.
        hideVeil()
      }
      return
    }

    // Nothing selected (closed entirely, or an overlay-only soil/CSB
    // click, which sets landDetail.source to 'overlay').
    if (veilKeyRef.current !== null) hideVeil()
  }, [landDetail, selectedSale, externalTractSelection, regridConfig, showOrMoveVeil, hideVeil])

  // Fired by LandDetailPanel once ITS OWN /api/regrid/parcel fetch settles
  // with the authoritative `_geometry` (or null). Stable identity (useCallback)
  // so passing it as a prop never retriggers the panel's fetch effect.
  const handleParcelGeometryResolved = useCallback((
    geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon | null,
    forClickData: LandDetailClickData,
  ) => {
    // Stale resolution from a click the user has since moved on from
    // (closed the panel, or selected a different parcel) — ignore.
    if (landDetailRef.current !== forClickData) return
    if (!geometry) {
      // No authoritative geometry at all for the CURRENT selection. If the
      // veil is showing this selection's own tile-clipped shape already,
      // leave it — that's still a real (if seam-prone) hole, better than
      // nothing. Otherwise (veil hidden, or still showing a stale prior
      // parcel) there is truly no geometry to show: hide it (spec point 3:
      // "no veil, panel opens normally").
      if (veilKeyRef.current !== forClickData) hideVeil()
      return
    }
    // Already showing THIS selection's tile geometry → silent shape
    // correction. Otherwise (veil hidden, or showing a different parcel —
    // the sale-dot-click path, which had no immediate geometry) → a normal
    // open/move transition.
    const silent = veilKeyRef.current === forClickData
    showOrMoveVeil(geometry, forClickData, LAND_DETAIL_PANEL_WIDTH, { silent })
  }, [showOrMoveVeil, hideVeil])

  const getStatusLabel = (status: string | null | undefined) => {
    if (!status) return 'Unknown'
    switch (status.toLowerCase()) {
      case 'sold': return 'Sold'
      case 'auction': return 'Auction'
      case 'listed': return 'Listed'
      case 'active': return 'Active'
      case 'pending': return 'Pending'
      case 'no_sale': return 'No Sale'
      case 'live': return 'Live'
      default: return status
    }
  }

  // ── Drag-to-report (owner 2026-10-27) ────────────────────────────────
  // Hold half a second on a tract, sale dot, sale pin or parcel, drag the
  // chip onto the report panel, release. Candidates come from the same
  // layers the click handlers use, in the same priority (tract first).
  const dragChip = useDragToReport({
    map: mapLoaded ? mapRef.current : null,
    container: containerRef.current,
    enabled: !!onDragToReport,
    candidateAt: (point) => {
      const map = mapRef.current
      if (!map || mapInteractionSuspendedRef.current) return null
      const q = (layers: string[]) => {
        const live = layers.filter(l => { try { return !!map.getLayer(l) } catch { return false } })
        return live.length ? map.queryRenderedFeatures([point.x, point.y] as any, { layers: live }) : []
      }
      const lngLat = map.unproject([point.x, point.y] as any)
      const acresText = (a: unknown) => (typeof a === 'number' && a > 0 ? ` · ${formatAcres(a)} ac` : '')
      // 1. our tracts
      const tf = q(['tract-pin-circles', 'tract-polygon-fill'])[0]
      const tract = tf ? tractMapRef.current.get((tf.properties?.tractId as string) || '') : null
      if (tract) {
        return {
          id: tract.id,
          title: (tract as any).company_name || null,
          label: `${tract.county || 'Tract'}, ${tract.state || ''}${acresText(tract.total_acres)}`,
          resolve: async () => buildTractSaleDetail(tract),
        }
      }
      // 2. parcel sale dots / pins (carry the Regrid ll_uuid)
      const df = q(['parcel-sale-dots-durable-circle', ...parcelLayers(map, 'sale')])[0]
      const dp: any = df?.properties || {}
      const dotUuid: string | null = (dp.id as string) || (dp.ll_uuid as string) || null
      // 3. any Regrid parcel fill
      const pf = dotUuid ? null : q(parcelLayers(map, 'fill'))[0]
      const pp: any = pf?.properties || {}
      if (!dotUuid && (!pf || !isRegridPropsInAllowedState(pp))) return null
      const uuid = dotUuid || (pp.ll_uuid as string) || null
      const reportId = uuid || (pp.path as string) || `parcel:${lngLat.lng.toFixed(6)},${lngLat.lat.toFixed(6)}` // num-ok: map coordinate id
      const county = (dp.county || pp.county || '') as string
      const st = (dp.state || pp.state2 || pp.state || '') as string
      // Acres in the drag chip: the server's string (dot display from the
      // accumulator, or the tile's gg_label_acres) — never formatted here.
      const dotDisplay = dotUuid ? (durableDotsByIdRef.current.get(dotUuid)?.properties as any)?.display : null
      const acresStr = String(dotDisplay?.acres ?? pp.gg_label_acres ?? '')
      return {
        id: reportId,
        title: ((dp.owner || pp.owner || '') as string).trim() || null,
        label: `${county || 'Parcel'}${st ? `, ${st}` : ''}${acresStr && acresStr !== '\u2014' ? ` · ${acresStr} ac` : ''}`,
        resolve: () => buildParcelReportRow({
          ll_uuid: uuid, lat: lngLat.lat, lng: lngLat.lng, tileProps: pf ? pp : null, reportId,
        }),
      }
    },
    onStart: onDragToReportStart,
    onDrop: async (cand) => {
      if (cand.id && reportIds?.has(cand.id)) return  // already on the report
      const row = await cand.resolve()
      if (row) onDragToReport?.(row as SaleDetail)
    },
  })

  return (
    <div className="comparables-map-container" style={{ height, overflow: 'clip' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      {/* Drag-to-report chip — follows the pointer; pink when over the panel */}
      {dragChip && (
        <div
          style={{
            position: 'fixed', zIndex: 1000, pointerEvents: 'none',
            left: dragChip.x + 14, top: dragChip.y - 18,
            padding: '8px 12px', borderRadius: dragChip.title && !dragChip.over && !dragChip.busy ? 12 : 999,
            background: dragChip.over ? '#F58CDE' : 'rgba(10,10,12,0.92)',
            border: `1.5px solid ${dragChip.over ? '#C563AD' : 'rgba(255,255,255,0.25)'}`,
            boxShadow: '0 8px 24px rgba(0,0,0,0.5)', color: dragChip.over ? '#0a0a0a' : '#fff',
            fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap',
            transform: dragChip.over ? 'scale(1.06)' : 'scale(1)', transition: 'background 120ms, transform 120ms',
          }}
        >
          {dragChip.busy ? 'Adding…' : dragChip.over ? '+ Add to report' : (
            <>
              {/* Owner 11/2: owner (parcel) / listing company (tract) above the acres */}
              {dragChip.title && (
                <div style={{ fontSize: 12, fontWeight: 700, maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis' }}>{dragChip.title}</div>
              )}
              <div style={{ fontWeight: dragChip.title ? 500 : 700, opacity: dragChip.title ? 0.85 : 1 }}>{dragChip.label}</div>
            </>
          )}
        </div>
      )}

      {/* Owner 11/9: grain elevator slide-out (everyone since 11/12). */}
      {!mappingMode && (
        <ElevatorPanel
          elevatorId={elevatorOpen?.id ?? null}
          onClose={() => setElevatorOpen(null)}
          onSelect={({ id, lat, lng }) => {
            setElevatorOpen({ id })
            mapRef.current?.easeTo({ center: [lng, lat], duration: 600 })
          }}
        />
      )}

      {/* Owner 11/2: Saved Tract slide-out — a click on one of the user's own
          saved tracts. Same gate as the parcel panel (canUseReports); the
          saved-maps layer itself only exists for canUseProjectMaps users. */}
      {canUseProjectMaps && !mappingMode && (
        <SavedTractPanel
          tractId={savedTractOpen?.id ?? null}
          onClose={() => setSavedTractOpen(null)}
          canUseReports={Boolean(canUseReports)}
          compMode={Boolean(subjectTractId)}
          reportIds={reportIds}
          onToggleReport={onToggleReport}
          onEditInMapIt={(d) => {
            setSavedTractOpen(null)
            setMappingMode({
              start: { kind: 'tract', id: d.id },
              projectId: d.project?.id ?? null,
              projectName: d.project?.name ?? null,
            })
          }}
          onOpenProjects={(projectId) => {
            setSavedTractOpen(null)
            setSavedPanelFocus({ projectId, n: Date.now() })
            setSavedPanelOpen(true)
          }}
          onFindComparables={onFindParcelComparables ? (p) => {
            setSavedTractOpen(null)
            onFindParcelComparables({ ll_uuid: `cm:${p.saved_id}`, county: p.county, state: p.state, lat: p.lat, lng: p.lng, saved_id: p.saved_id })
          } : undefined}
          onShowParcel={(llUuid, at) => {
            setSavedTractOpen(null)
            setUtilitiesOpen(false)
            setLandDetail({
              parcelProps: null, soilProps: null, csbProps: null, ll_uuid: llUuid,
              clickLng: at?.lng ?? null, clickLat: at?.lat ?? null,
              activeOverlay: baseOverlayRef.current, source: 'parcel', tileGeometry: null,
            })
          }} />
      )}

      {/* State-gate banner (spec §2, owner 2026-09-15 item 18): always
          visible for any restricted user (non-null allowedStates), never
          viewport-triggered — a restricted user should never wonder why
          the map looks sparse the instant they land, and a banner that
          flickers in/out while panning near a state line would be worse
          than one that's just always there. Top-center is the only free
          overlay slot: Goat Search owns bottom-center
          (MapChatPanel.tsx), the legend owns bottom-left, the filter
          button owns top-right. zIndex 15 sits below the "Loading
          Ground" pill/zoom toast just below (zIndex 20) and every side
          panel (z-390+), but above the map canvas itself. */}
      {allowedStates != null && allowedStates.length > 0 && (
        <div
          role="status"
          style={{
            position: 'absolute',
            // Portal (/access) draws its own top-centre toolbar at top 16,
            // 48px tall — proven on the sandbox 9/16: the banner was hidden
            // behind it. Sit just below it there; 16 elsewhere.
            top: portalMode ? 76 : 16,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 15,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            backgroundColor: 'rgba(0,0,0,0.78)',
            border: '1px solid rgba(233,30,140,0.35)',
            borderRadius: 8,
            padding: '8px 16px',
            color: '#fff',
            fontSize: 13,
            boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
            maxWidth: '92vw',
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="#F58CDE" style={{ flexShrink: 0 }}>
            <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" />
          </svg>
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            Your plan covers {formatStateList(allowedStates)}.
            <Link
              href="/account/subscription"
              style={{ color: '#f58cde', textDecoration: 'underline', marginLeft: 8 }}
            >
              Add a state
            </Link>
          </span>
        </div>
      )}

      {/* "Loading Ground" pill — owner-approved restyle 2026-08-04, widened
          2026-08-04 to also cover the county/state count-badge fetch. Shown
          whenever EITHER durable parcel-sale dots (`dotsLoading`, set from
          inside fetchDurableDotsForBounds — covers pan/zoom, not just a
          filter Apply) OR the state/county-tier count fetch
          (`countCountsLoading`, set from the state-tract-counts /
          county-tract-counts effects — covers Apply at the circle tiers) are
          loading. The two are OR'd into one `badgeLoading` boolean feeding
          the SAME anti-flicker pipeline (see its declaration near
          `dotsLoading`) — there's still exactly one pill mechanism.

          Owner report 2026-08-04: applying a 4-county IL filter at z6-8 (the
          county-circle tier, BELOW DURABLE_DOT_MIN_ZOOM) took "a LONG time"
          with no loading indicator at all — `dotsLoading` alone never fires
          below z9, so that entire zoom band had zero feedback. The two raw
          signals are naturally close to zoom-exclusive by how their fetches
          are triggered (dots never fetch below z9; the count fetch is what
          renders at/below z9), so a single REGRID_MIN_ZOOM(11) ceiling below
          — unchanged, restored 2026-08-04 after the badge was firing
          continuously through z13-z20 — is enough to keep the pill out of
          the parcel-tier zoom range without needing a separate floor per
          source.

          The old full-viewport dim+blur scrim is gone — it was
          pointerEvents:none (blocked nothing) and only washed out the map;
          the pill alone now carries contrast. Repositioned to the top-center
          toast slot this file already uses for the "zoom in to view soil
          maps" hint (see zoomToast below) — same top:72/left:50%/
          translateX(-50%) anchoring and role="status" aria-live="polite".

          Anti-flicker: `dotsLoadingVisible` (not `badgeLoading` directly)
          gates render — see the effect near the dotsLoading state decl for
          the 400ms show-delay / 500ms minimum-visible logic. Healthy fetches
          (~350ms) never show the pill at all.

          Shimmer text keeps the website's pink/white/pink gradient sweep
          (owner explicitly prefers this over mobile's solid-pink-plus-shine-
          bar) but now only animates under prefers-reduced-motion:
          no-preference — reduced-motion users get static pink text. */}
      {dotsLoadingVisible
        && currentZoom < REGRID_MIN_ZOOM && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'absolute',
            top: 72,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 20,
            background: 'rgba(20,20,20,0.82)',
            backdropFilter: 'blur(4px)',
            padding: '8px 18px',
            borderRadius: 9999,
            boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
            pointerEvents: 'none',
          }}
        >
          <style>{`
            @keyframes ggLoadingShimmer {
              0%   { background-position: 200% center; }
              100% { background-position: -200% center; }
            }
            .gg-loading-shimmer-text {
              font-size: 13px;
              font-weight: 700;
              color: #ff6bc4;
            }
            @media (prefers-reduced-motion: no-preference) {
              .gg-loading-shimmer-text {
                background-image: linear-gradient(100deg, rgba(236,72,153,0.65) 0%, #ffffff 42%, #ff9ed6 58%, rgba(236,72,153,0.65) 100%);
                background-size: 200% auto;
                background-clip: text;
                -webkit-background-clip: text;
                -webkit-text-fill-color: transparent;
                color: transparent;
                animation: ggLoadingShimmer 1.6s linear infinite;
              }
            }
          `}</style>
          <span className="gg-loading-shimmer-text">Loading Ground</span>
        </div>
      )}

      {/* Inline toast — fades in/out, used today only for the
          "zoom in to view soil maps" hint when the user enables Soil
          Maps below the soils minzoom. Auto-dismisses in 4s.
          top: 72 keeps it clear of the portal top menu bar (~56-64px)
          so the message reads cleanly instead of overlapping the nav. */}
      {zoomToast && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'absolute',
            top: 72,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 1000,
            background: 'rgba(20, 25, 30, 0.92)',
            color: 'white',
            padding: '10px 16px',
            borderRadius: 8,
            fontSize: 13,
            fontWeight: 500,
            boxShadow: '0 4px 16px rgba(0,0,0,0.25)',
            pointerEvents: 'none',
            backdropFilter: 'blur(4px)',
          }}
        >
          {zoomToast}
        </div>
      )}

      {/* The search fell back to a town or state: said until the next search or ×. */}
      {foundNote && (
        <div
          role="status"
          data-testid="places-fallback"
          style={{
            position: 'absolute', top: zoomTooFar || zoomToast ? 120 : 72, left: '50%', transform: 'translateX(-50%)', zIndex: 998,
            display: 'flex', alignItems: 'center', gap: 10, width: 'max-content', maxWidth: '90%',
            background: 'rgba(20, 25, 30, 0.92)', color: 'white', padding: '10px 16px', borderRadius: 8,
            fontSize: 13, fontWeight: 500, boxShadow: '0 4px 16px rgba(0,0,0,0.25)',
          }}
        >
          <span>{foundNote}</span>
          <button type="button" onClick={() => setFoundNote(null)} aria-label="Close" style={{ fontSize: 18, lineHeight: 1 }}>×</button>
        </div>
      )}

      {/* Persistent toast: visible while an overlay is active and the map
          is zoomed out too far to render it. Clears automatically on zoom-in
          or overlay toggle. White bg / black text per spec. */}
      {zoomTooFar && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'absolute',
            top: 72,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 999,
            background: '#ffffff',
            color: '#111111',
            padding: '10px 20px',
            borderRadius: 8,
            fontSize: 13,
            fontWeight: 500,
            boxShadow: '0 4px 20px rgba(0,0,0,0.18), 0 1px 4px rgba(0,0,0,0.12)',
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
          }}
        >
          {zoomTooFar}
        </div>
      )}

      {/* Loading spinner: shown while overlay tiles are still being fetched.
          Positioned below the zoom toast (top: 120) to avoid overlap. */}
      {overlayLoading && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'absolute',
            top: 120,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 1001,
            background: 'rgba(20, 25, 30, 0.92)',
            color: 'white',
            padding: '10px 16px',
            borderRadius: 8,
            fontSize: 13,
            fontWeight: 500,
            boxShadow: '0 4px 16px rgba(0,0,0,0.25)',
            pointerEvents: 'none',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <div style={{
            width: 14,
            height: 14,
            border: '2px solid rgba(255,255,255,0.3)',
            borderTopColor: '#fff',
            borderRadius: '50%',
            animation: 'spin 1s linear infinite',
            flexShrink: 0,
          }} />
          {`Loading ${overlayLoading}…`}
        </div>
      )}

      {/* Unified land-detail slide-out panel. Replaces the old anchored
          Regrid parcel popup + the soil/crop popup. Docked to the right
          edge so it never overlaps map content. */}
      <LandDetailPanel
        clickData={mappingMode ? null : landDetail}
        onClose={() => setLandDetail(null)}
        // Lines belong to the click that opened this panel: same click point
        // (parcel / sale-dot clicks carry it), or — for overlay-only clicks
        // with no point — a panel opened at that click.
        mapLayersHere={landDetail && nationalHere && (
          landDetail.clickLng != null && landDetail.clickLat != null
            ? Math.abs(landDetail.clickLng - nationalHere.lng) < 0.003 && Math.abs(landDetail.clickLat - nationalHere.lat) < 0.003
            : landDetailStampRef.current >= nationalHere.t - 50
        ) ? nationalHere.lines : null}
        onGeometryResolved={handleParcelGeometryResolved}
        onToggleReport={onToggleReport}
        reportIds={reportIds}
        canUseReports={Boolean(canUseReports)}
        /* Comp mode collapses the action row to a single Add to Report
           button. Driven off subjectTractId (the same signal that turns
           the dots into "+" pickers) rather than a separate flag, so the
           panel can never disagree with the map about which mode the
           user is in. This covers BOTH parcel entry points — the "+" and
           a plain click on the parcel fill — since they now share this
           one panel. */
        compMode={Boolean(subjectTractId)}
        onShowOwnedGround={onShowOwnedGround}
        onMapIt={canUseProjectMaps ? (llUuid) => { setLandDetail(null); setMappingMode({ start: { kind: 'parcel', ll_uuid: llUuid }, projectId: null, projectName: null }) } : undefined}
        onFindComparables={onFindParcelComparables ? (p) => {
          setLandDetail(null)
          onFindParcelComparables(p)
        } : undefined}
      />

      {/* Map It: the in-map tract editor. Normal map interaction is
          suspended while this is up (mapInteractionSuspendedRef). */}
      {/* Map It project workflow card (owner 12/1; Add-a-tract docks right 12/7): never
          a modal — the map stays free to pan and zoom under it. */}
      {mappingMode && promptStage && (
        <MapItPrompt
          key={`mapit-prompt:${mapItSessionId ?? ''}`}
          stage={promptStage}
          projectName={mappingMode.projectName || savedPopup?.project?.name || 'this project'}
          top={portalMode ? 76 : 16}
          answer={promptAnswer}
          stateLimited={allowedStates != null}
          hint={promptHint}
          searching={promptSearching}
          onSearch={(q) => { void runMapItSearch(q) }}
          onNewSearch={() => { setPromptAnswer(null); setPromptHint(null); clearMapItSearch() }}
          onDraw={() => { setChooseArmed(false); if (!tractEditor.drawing) tractEditor.startDrawTract(); setPromptStage('compact') }}
          onChoose={() => { tractEditor.cancelDraft(); setChooseArmed(true); setPromptStage('compact') }}
          // Cancel right after Create keeps the named, empty project: back to
          // Saved Projects with it open.
          onCancel={() => openProjectInSaved(mappingMode.projectId)}
          drawing={tractEditor.drawing}
          choosing={chooseArmed}
          saved={savedPopup ? { tractName: savedPopup.tractName, projectName: savedPopup.project?.name || '' } : null}
          onAddAnother={() => startAddTract(savedPopup?.project
            ?? (mappingMode.projectId ? { id: mappingMode.projectId, name: mappingMode.projectName || 'this project' } : null))}
          onFinished={() => openProjectInSaved(savedPopup?.project?.id ?? mappingMode.projectId)}
          onReports={savedPopup?.project && tractEditor.savedId ? () => {
            openReports({
              target: { type: 'farm', parcelId: tractEditor.savedId!, title: savedPopup.tractName || tractEditor.defaultName || 'Farm',
                        meta: `${fmtAcres(tractEditor.boundaryAcres)} ac`, projectId: savedPopup.project!.id, projectName: savedPopup.project!.name },
              backLabel: 'Map It', canUseReports: Boolean(canUseReports), canUseMapIt: true,
            })
            // Owner 12/7: the "saved" question goes away once Reports opens.
            setPromptStage(null); setSavedPopup(null)
          } : undefined}
          onKeepEditing={() => { setPromptStage(null); setSavedPopup(null) }} />
      )}
      {/* The bar waits for the popup's answer (owner 12/2): the popup already
          asks "draw or choose", so the bar would ask the same thing twice. */}
      {/* One thing at a time (owner 12/2): while the saved popup asks
          "add another / finished", the bar is hidden (kept mounted so
          Cancel = keep editing brings it back as it was). */}
      {mappingMode && promptStage !== 'prompt' && (
        <div style={{ display: promptStage === 'saved' ? 'none' : 'contents' }}>
        <MapItToolbar
          // One toolbar per session: its name box / project pick start fresh
          // for "Add another tract".
          key={`mapit-bar:${mapItSessionId ?? ''}`}
          suggestedName={mappingMode.projectId && mappingMode.start.kind !== 'tract'
            ? uniqueTractName(tractEditor.defaultName, projectTractNames) : tractEditor.defaultName}
          editor={tractEditor} onExit={() => setMappingMode(null)}
          onDone={(id) => { setMappingMode(null); setSavedTractOpen({ id }) }}
          startKind={mappingMode.start.kind === 'boundary' ? 'parcel' : mappingMode.start.kind}
          lockedProject={mappingMode.projectId
            ? { id: mappingMode.projectId, name: mappingMode.projectName || 'this project' } : null}
          savedProject={mapItSaved?.project ?? null}
          canUseReports={Boolean(canUseReports)}
          choosing={chooseArmed}
          onToggleChoose={() => {
            if (!chooseArmed) { tractEditor.cancelDraft(); if (tractEditor.adding) tractEditor.setAdding(false) }
            setChooseArmed(v => !v)
          }}
          onToggleAdding={() => {
            if (!tractEditor.adding) { tractEditor.cancelDraft(); setChooseArmed(false) }
            tractEditor.setAdding(!tractEditor.adding)
          }} />
        </div>
      )}

      {/* Reports panel (owner 11/15): every report starts here — opened by
          the parcel / tract / saved-tract panels, the Map It bar and Saved
          Projects via openReports(). Over whatever opened it. */}
      <ReportsPanel />

      {/* My Maps screens (owner 11/15): one design, "‹ My Maps" back on each.
          Hidden while mapping. */}
      {canUseProducts && !mappingMode && (
        <ProductsPanel open={productsPanelOpen} addNonce={productsAddNonce}
                       onClose={() => setProductsPanelOpen(false)} onBack={backToMyMaps} />
      )}
      {canUseProjectMaps && !mappingMode && (
        <NotesPanel open={notesPanelOpen} isFirm={isFirmAccount}
                    onClose={() => setNotesPanelOpen(false)} onBack={backToMyMaps}
                    onOpen={(r) => { setNotesPanelOpen(false); openNoteResult(r) }}
                    onNewNote={() => { setNotesPanelOpen(false); setUtilitiesOpen(false); setLandDetail(null); setSavedTractOpen(null); setNoteArmed(true) }} />
      )}
      {/* Saved Projects slide-out: opened from the My Maps menu tile
          (owner 10/30: no floating button on the map). Hidden while mapping. */}
      {canUseProjectMaps && !mappingMode && (
        <SavedProjectsPanel
          open={savedPanelOpen}
          onClose={() => setSavedPanelOpen(false)}
          reloadNonce={savedPanelNonce}
          newProjectNonce={savedPanelNewProject}
          onBack={backToMyMaps}
          isFirm={isFirmAccount}
          focus={savedPanelFocus}
          onShowTract={(id) => { void showSavedTract(id) }}
          onShowProject={(id) => { void showSavedProject(id) }}
          onOpenSavedReport={onOpenSavedReport ? (id) => { setSavedPanelOpen(false); onOpenSavedReport(id) } : undefined}
          onChanged={refreshMyTracts}
          onEditTract={(t) => {
            setSavedPanelOpen(false)
            setMappingMode({ start: { kind: 'tract', id: t.id }, projectId: t.projectId, projectName: t.projectName })
          }}
          onAddTract={(p) => {
            setSavedPanelOpen(false)
            startAddTract(p)
          }}
          // Owner 12/1: + New → name → Create goes straight on to adding
          // the first tract (draw or choose a parcel).
          onProjectCreated={(p) => {
            setSavedPanelOpen(false)
            refreshMyTracts()
            startAddTract(p)
          }} />
      )}
      {/* Owner 11/3: Saved Reports slide-out, opened from the My Maps tile. */}
      {canUseProjectMaps && !mappingMode && onOpenSavedReport && (
        <SavedReportsPanel
          open={savedReportsOpen}
          isFirm={isFirmAccount}
          onClose={() => setSavedReportsOpen(false)}
          onBack={backToMyMaps}
          onNewReport={onOpenReportPanel ? () => { setSavedReportsOpen(false); onOpenReportPanel() } : undefined}
          onOpenReport={(id) => { setSavedReportsOpen(false); onOpenSavedReport(id) }} />
      )}

      {/* Notes "+ New" (owner 11/15): a note always belongs to a place, so
          the next parcel tapped opens with a new note started. */}
      {noteArmed && (
        <div data-testid="note-armed-banner"
             style={{ position: 'absolute', top: 72, left: '50%', transform: 'translateX(-50%)', zIndex: 560, display: 'flex', alignItems: 'center', gap: 10,
                      background: '#0B0B0B', color: '#fff', borderRadius: 12, padding: '10px 12px 10px 14px', boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
                      border: '1px solid rgba(255,255,255,0.14)', fontSize: 14, maxWidth: 'calc(100% - 24px)' }}>
          <StickyNote size={16} color="#F58CDE" style={{ flex: 'none' }} />
          <span>Tap the parcel this note is for.</span>
          <button type="button" data-testid="note-armed-cancel" onClick={() => setNoteArmed(false)}
                  style={{ height: 32, padding: '0 12px', borderRadius: 8, border: 'none', background: '#E4E4E7', color: '#000', fontWeight: 600, cursor: 'pointer', fontSize: 13 }}>
            Cancel
          </button>
        </div>
      )}

      {/* Goat Search animation overlay — renders while a chat-driven
          search is in flight. Pure visual sugar; pointer-events:none so
          the map under it stays interactive. No dimming/blur — keeps
          the map fully visible. */}
      {chatSearching && (
        <div
          style={{
            position: 'absolute', inset: 0,
            pointerEvents: 'none', zIndex: 8,
            overflow: 'hidden',
          }}
        >
          {/* Radar-pulse rings expanding from center */}
          {[0, 0.6, 1.2].map(delay => (
            <div
              key={delay}
              style={{
                position: 'absolute',
                top: '50%', left: '50%',
                width: 80, height: 80,
                marginLeft: -40, marginTop: -40,
                border: '2px solid rgba(245, 140, 222, 0.8)',
                borderRadius: '50%',
                animation: 'goatPulse 1.8s ease-out infinite',
                animationDelay: `${delay}s`,
                opacity: 0,
              }}
            />
          ))}
          {/* Sparkles drifting up at random horizontal positions */}
          {[12, 27, 41, 58, 73, 87].map((leftPct, i) => (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: `${leftPct}%`, bottom: -10,
                width: 6, height: 6,
                background: 'rgba(245, 140, 222, 0.95)',
                borderRadius: '50%',
                boxShadow: '0 0 12px rgba(245, 140, 222, 0.9)',
                animation: 'goatSparkle 2.2s ease-in infinite',
                animationDelay: `${i * 0.18}s`,
                opacity: 0,
              }}
            />
          ))}
          {/* Centered "Searching the map…" pill */}
          <div
            style={{
              position: 'absolute',
              top: 24, left: '50%',
              transform: 'translateX(-50%)',
              background: 'rgba(0,0,0,0.78)',
              border: '1px solid rgba(245, 140, 222, 0.45)',
              padding: '8px 18px',
              borderRadius: 9999,
              color: '#fff', fontSize: 13, fontWeight: 600,
              backdropFilter: 'blur(8px)',
              filter: 'drop-shadow(0 3px 10px rgba(0,0,0,0.5))',
              animation: 'goatPillShine 2s ease-in-out infinite',
              display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2,
            }}
          >
            <span>✨ Searching the map…</span>
            {/* Owner addition (2026-07-09): only for state-wide/nationwide
                searches (hasCountyFilter false, see the dots-bbox-scoping
                fix above) — county-scoped searches are already fast and
                never show this. Secondary line, same font family, smaller
                and lighter than the pill's primary text — no new visual
                language. */}
            {chatSearchLargeArea && (
              <span style={{ fontSize: 11, fontWeight: 400, opacity: 0.75 }}>
                Large searches cover a lot of ground — this can take a few extra seconds.
              </span>
            )}
          </div>
          <style>{`
            @keyframes goatPulse {
              0%   { opacity: 0; transform: scale(0.4); }
              30%  { opacity: 0.9; }
              100% { opacity: 0; transform: scale(8); }
            }
            @keyframes goatSparkle {
              0%   { opacity: 0; transform: translateY(0) scale(0.5); }
              30%  { opacity: 1; transform: translateY(-30vh) scale(1); }
              100% { opacity: 0; transform: translateY(-90vh) scale(0.3); }
            }
            @keyframes goatPillShine {
              0%, 100% { box-shadow: 0 0 0 rgba(245,140,222,0.0); }
              50%      { box-shadow: 0 0 22px rgba(245,140,222,0.55); }
            }
          `}</style>
        </div>
      )}

      {/* Loading indicator */}
      {loading && (
        <div style={{
          position: 'absolute',
          top: 16,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 10,
          background: 'rgba(0,0,0,0.8)',
          backdropFilter: 'blur(4px)',
          color: '#fff',
          fontSize: 13,
          padding: '8px 16px',
          borderRadius: 9999,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
        }}>
          <div style={{
            width: 16,
            height: 16,
            border: '2px solid rgba(255,255,255,0.3)',
            borderTopColor: '#fff',
            borderRadius: '50%',
            animation: 'spin 1s linear infinite',
          }} />
          Loading tracts...
        </div>
      )}

      {/* Neighbors loading pill — shows while the scraper fetches + enriches.
          First-time views in a fresh area can take 5-10s for soil/tillable
          enrichment; this gives the user explicit feedback that work is
          happening. Tints blue to match the Neighbors pin color. */}
      {neighborsLoading && (
        <div style={{
          position: 'absolute',
          top: loading ? 56 : 16,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 10,
          background: 'rgba(37, 99, 235, 0.92)',
          backdropFilter: 'blur(4px)',
          color: '#fff',
          fontSize: 13,
          padding: '8px 16px',
          borderRadius: 9999,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          boxShadow: '0 4px 12px rgba(37, 99, 235, 0.25)',
        }}>
          <div style={{
            width: 16,
            height: 16,
            border: '2px solid rgba(255,255,255,0.35)',
            borderTopColor: '#fff',
            borderRadius: '50%',
            animation: 'spin 1s linear infinite',
          }} />
          Loading neighbors...
        </div>
      )}

      {/* Admin Parcel Overlay Toggle — DISABLED. Superseded by the
          always-on Regrid layer. Set the JSX gate to `false` so the
          button never renders, but keep the surrounding code intact in
          case we ever need to re-enable a state_parcels fallback. */}
      {false && isAdmin && (
        <button
          onClick={() => setAdminParcelOverlay(v => {
            const next = !v
            try { localStorage.setItem('gg_admin_parcel_overlay', next ? '1' : '0') } catch {}
            return next
          })}
          style={{
            position: 'absolute',
            bottom: 24,
            right: 16,
            zIndex: 10,
            height: 40,
            padding: '0 14px',
            borderRadius: 8,
            border: 'none',
            backgroundColor: adminParcelOverlay ? '#F59E0B' : 'rgba(0,0,0,0.85)',
            color: '#fff',
            fontSize: 13,
            fontWeight: 600,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            boxShadow: '0 4px 12px rgba(0,0,0,0.35)',
          }}
          title={
            adminParcelStates.length > 0
              ? `Show every parcel (${adminParcelStates.join(', ')}) — admin only`
              : 'Show every parcel — admin only'
          }
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <line x1="3" y1="9"  x2="21" y2="9"  />
            <line x1="3" y1="15" x2="21" y2="15" />
            <line x1="9"  y1="3" x2="9"  y2="21" />
            <line x1="15" y1="3" x2="15" y2="21" />
          </svg>
          {adminParcelOverlay ? 'Parcels' : 'Show parcels'}
        </button>
      )}

      {/* Soil overlay toggles are in the in-map Layer Panel below. */}

      {/* Utilities trigger now lives in the top pill nav (PortalNavBar,
          "Utilities" item next to Watchlist — owner ruling 2026-09-08).
          This floating map button was removed so there is exactly one
          trigger; the panel/click-catcher/pin-mode UI below are unchanged,
          just no longer opened from here. See utilitiesToggleSignal
          effect above for the nav-bar wiring. */}

      {/* No click-catcher behind the Utilities panel (owner 2026-09-08:
          the map must stay fully usable — pan/zoom/click — while the
          panel is open). The panel closes via its X or Escape. */}

      {/* Utilities Panel — slides in from the right (owner 2026-09-08:
          mirrors the mobile app's Utilities sheet). Holds Layers, Map
          Year, Set Pin, 3D Map and Goat Search, replacing the old
          separate bottom-left Layers button/panel and Aerial-year
          button/popup. 360px wide, 100% on narrow screens (see the
          gg-utilities-panel media query below). */}
      <style>{`
        .gg-utilities-panel { width: 360px; }
        @media (max-width: 640px) { .gg-utilities-panel { width: 100%; } }
      `}</style>
      <div
        role="dialog"
        aria-label="Utilities"
        data-gg-right-panel=""
        className="gg-utilities-panel"
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          zIndex: 400,
          background: '#000',
          display: 'flex',
          flexDirection: 'column',
          transform: utilitiesOpen ? 'translateX(0)' : 'translateX(100%)',
          // Owner 10/30: the closed panel used to sit just off the right
          // edge and the page could scroll sideways to it (My Maps "stuck"
          // beside Saved Projects). Hidden once closed, so nothing can
          // focus it or scroll it into view; the container also clips.
          visibility: utilitiesOpen ? 'visible' : 'hidden',
          transition: utilitiesOpen ? 'transform 220ms ease' : 'transform 220ms ease, visibility 0s linear 220ms',
          pointerEvents: utilitiesOpen ? 'auto' : 'none',
          boxShadow: '-4px 0 24px rgba(0,0,0,0.5)',
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '16px 16px 12px',
          borderBottom: '1px solid #222',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {utilitiesView !== 'menu' && (
              <button
                // Owner 11/11: Map Year's back goes to Layers.
                onClick={() => setUtilitiesView(utilitiesView === 'year' && layersEnabled ? 'layers' : 'menu')}
                aria-label="Back"
                style={{ width: 28, height: 28, borderRadius: '50%', border: 'none', background: 'rgba(255,255,255,0.08)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <ArrowLeft size={16} />
              </button>
            )}
            <span style={{ color: '#fff', fontSize: 16, fontWeight: 700 }}>
              {utilitiesView === 'layers' ? 'Layers' : utilitiesView === 'places' ? PLACE_LABELS.tool : utilitiesView === 'year' ? 'Map Year' : utilitiesView === 'pin' ? (pin?.savedId ? 'Saved Pin' : 'Pin') : utilitiesView === 'drawArea' ? 'Quick Draw' : 'My Maps'}
            </span>
          </div>
          <button
            onClick={() => {
              // Owner 10/2: closing the panel mid-Quick Draw is the same as
              // Cancel — the drawing never lingers on the map.
              if (utilitiesView === 'drawArea') { resetDraw(); setDrawMode(false); setUtilitiesView('menu') }
              setUtilitiesOpen(false)
            }}
            aria-label="Close"
            style={{ width: 28, height: 28, borderRadius: '50%', border: 'none', background: 'rgba(255,255,255,0.08)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', fontSize: 14 }}
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: 16 }}>
          {utilitiesView === 'menu' && (
            <>
              {/* Owner 11/15 (mockup "My Maps option 3"): labeled sections —
                  Create, My Saved (with counts), Map Tools, Show on Map. Every
                  row keeps the gate its old tile had. */}
              {(canUseProjectMaps || canUseProducts) && (
                <>
                  <MyMapsSectionLabel first>Create</MyMapsSectionLabel>
                  <div style={{ display: 'grid', gridTemplateColumns: canUseProjectMaps && canUseProducts ? 'repeat(2, minmax(0, 1fr))' : '1fr', gap: 10 }}>
                    {/* Owner 11/2: New Project opens Saved Projects with its name box. */}
                    {canUseProjectMaps && (
                      <MyMapsCreateButton testId="mymaps-new-project" label="New Project"
                        onClick={() => { openMyMapsScreen('projects'); setSavedPanelNewProject(n => n + 1) }} />
                    )}
                    {canUseProducts && (
                      <MyMapsCreateButton testId="mymaps-new-product" label="New Product"
                        onClick={() => { openMyMapsScreen('products'); setProductsAddNonce(n => n + 1) }} />
                    )}
                  </div>
                </>
              )}
              {canUseProjectMaps && (
                <>
                  <MyMapsSectionLabel>My Saved</MyMapsSectionLabel>
                  <div style={{ borderRadius: 12, background: '#161616', border: '1px solid rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                    {/* Owner 10/30: Saved Projects opens from here, never a floating map button. */}
                    <MyMapsRow testId="mymaps-saved-projects" icon={<SavedProjectsIcon size={20} />} label="Saved Projects"
                               count={myMapsCountsState?.projects} onClick={() => openMyMapsScreen('projects')} />
                    {/* Owner 11/3: every comp report this account emailed, downloaded or saved. */}
                    {onOpenSavedReport && (
                      <MyMapsRow testId="mymaps-saved-reports" icon={<SavedReportsIcon size={20} />} label="Saved Reports"
                                 count={myMapsCountsState?.saved_reports} onClick={() => openMyMapsScreen('reports')} />
                    )}
                    {/* Owner 11/10: every note (own + firm) across items. */}
                    <MyMapsRow testId="mymaps-notes" icon={<StickyNote size={20} />} label="Notes"
                               count={myMapsCountsState?.notes} onClick={() => openMyMapsScreen('notes')} last={!canUseProducts} />
                    {/* Owner 11/13: the firm's product list (firm admins and users); GG admins 11/16. */}
                    {canUseProducts && (
                      <MyMapsRow testId="mymaps-products" icon={<ProductsIcon size={20} />} label="Products"
                                 count={myMapsCountsState?.products} onClick={() => openMyMapsScreen('products')} last />
                    )}
                  </div>
                </>
              )}
              <MyMapsSectionLabel first={!canUseProjectMaps && !canUseProducts}>Map Tools</MyMapsSectionLabel>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                {layersEnabled && (
                  <UtilityTile
                    icon={<LayersIcon size={20} />}
                    label="Layers"
                    // Owner 11/11: lit whenever ANY layer in the panel is on.
                    active={baseOverlay !== null || Object.values(nationalOn).some(Boolean) || (canUseProjectMaps && myTractsOn) || elevatorsOn}
                    onClick={() => setUtilitiesView('layers')}
                  />
                )}
                {/* Same gate as Layers (owner 12/28). */}
                {layersEnabled && placeFiles.length > 0 && (
                  <UtilityTile
                    icon={<PlacesIcon size={20} />}
                    label={PLACE_LABELS.tool}
                    active={placesOn}
                    onClick={() => setUtilitiesView('places')}
                  />
                )}
                <UtilityTile
                  icon={<CalendarIcon size={20} />}
                  label="Map Year"
                  active={aerialYear !== null}
                  onClick={() => { setYearReturnView('menu'); setUtilitiesView('year') }}
                />
                <UtilityTile
                  icon={<GoatPinIcon height={20} />}
                  label="Set Pin"
                  active={pinMode}
                  onClick={() => { setUtilitiesOpen(false); setDrawMode(false); setPinMode(true) }}
                />
                <UtilityTile
                  icon={(
                    <div style={{ position: 'relative' }}>
                      <MapDrawIcon size={20} />
                      <PlusIcon size={10} style={{ position: 'absolute', bottom: -2, right: -4 }} />
                    </div>
                  )}
                  label="Quick Draw"
                  active={drawMode || drawPoints.length > 0}
                  onClick={() => {
                    setPinMode(false)
                    // Owner 2026-09-08: the panel STAYS OPEN while drawing —
                    // it shows the instructions, then live stats, then the
                    // Finish button once there are 3 dots. (An existing
                    // area reopens straight to its stats; "Clear" there
                    // then this tile again starts a new one.)
                    setUtilitiesView('drawArea')
                    if (drawPoints.length === 0) setDrawMode(true)
                  }}
                />
                <UtilityTile
                  icon={<Box3DIcon size={20} />}
                  label="3D Map"
                  active={terrain3DOn}
                  onClick={() => setTerrain3DOn(v => !v)}
                />
                <UtilityTile
                  icon={<SearchIcon size={20} />}
                  label="Goat Search"
                  onClick={() => { setUtilitiesOpen(false); onOpenGoatSearch?.() }}
                />
              </div>
              <MyMapsSectionLabel>Show on Map</MyMapsSectionLabel>
              {/* Show Parcels / Show Sales (owner 12/24: "the screen is too
                  busy"). On by default, saved for this person on the website
                  (the app keeps its own). */}
              {([
                { id: 'parcels', label: 'Show Parcels', on: showParcels, toggle: () => setShowParcels(v => !v),
                  swatch: <span aria-hidden style={{ width: 14, height: 14, borderRadius: 2, flexShrink: 0, border: '2px solid #fff', background: 'rgba(236,72,153,0.25)' }} /> },
                { id: 'sales', label: 'Show Sales', on: showSales, toggle: () => setShowSales(v => !v),
                  swatch: <span aria-hidden style={{ width: 12, height: 12, margin: '0 1px', borderRadius: '50%', flexShrink: 0, backgroundColor: '#F58CDE', border: '1.5px solid #fff' }} /> },
              ]).map(row => (
                <div
                  key={row.id}
                  data-testid={`mymaps-show-${row.id}`}
                  onClick={row.toggle}
                  style={{ display: 'flex', alignItems: 'center', height: 40, padding: '0 2px', cursor: 'pointer', gap: 8 }}
                >
                  {row.swatch}
                  <span style={{ flex: 1, color: 'rgba(255,255,255,0.85)', fontSize: 13 }}>{row.label}</span>
                  <button
                    role="switch"
                    aria-checked={row.on}
                    aria-label={row.label}
                    onClick={e => { e.stopPropagation(); row.toggle() }}
                    style={{
                      width: 32, height: 18, borderRadius: 9, flexShrink: 0, border: 'none', padding: 0, cursor: 'pointer',
                      background: row.on ? '#F58CDE' : 'rgba(255,255,255,0.18)',
                      position: 'relative', transition: 'background 0.15s',
                    }}
                  >
                    <span style={{
                      position: 'absolute', top: 2, left: row.on ? 16 : 2, width: 14, height: 14,
                      borderRadius: '50%', background: '#fff', transition: 'left 0.15s',
                    }} />
                  </button>
                </div>
              ))}
              {/* ── Show My Project Maps — restored from history (commits
                  e781c43, 182d91e: "My Tracts"). Draws the ground this
                  subscriber drew in Configurable Mapping (fill, outline,
                  name) on the Explore map; clicking one opens the tract
                  detail panel. Its own toggle rather than a Layers
                  overlay: overlays are mutually exclusive with each other,
                  and this has to sit on top of whichever one is up.
                  SAME gate as the two tiles above (owner ruling 9/9: the
                  toggle must never be visible, or the layer showing, for
                  an account that can't reach Configurable Mapping at
                  all) — see the force-off effect below the toggle. */}
              {canUseProjectMaps && (
                <>
                  <div
                    onClick={() => toggleMyTracts()}
                    style={{ display: 'flex', alignItems: 'center', height: 40, padding: '0 2px', cursor: 'pointer', gap: 8 }}
                  >
                    <span style={{ width: 14, height: 14, borderRadius: 2, flexShrink: 0, backgroundColor: '#2563eb', border: '1px solid rgba(255,255,255,0.2)' }} />
                    <span style={{ flex: 1, color: 'rgba(255,255,255,0.85)', fontSize: 13 }}>Show My Saved Maps</span>
                    <button
                      role="switch"
                      aria-checked={myTractsOn}
                      aria-label="Show My Saved Maps"
                      onClick={e => { e.stopPropagation(); toggleMyTracts() }}
                      style={{
                        width: 32, height: 18, borderRadius: 9, flexShrink: 0, border: 'none', padding: 0, cursor: 'pointer',
                        background: myTractsOn ? '#F58CDE' : 'rgba(255,255,255,0.18)',
                        position: 'relative', transition: 'background 0.15s',
                      }}
                    >
                      <span style={{
                        position: 'absolute', top: 2, left: myTractsOn ? 16 : 2, width: 14, height: 14,
                        borderRadius: '50%', background: '#fff', transition: 'left 0.15s',
                      }} />
                    </button>
                  </div>
                  {myTractsOn && (
                    <div style={{ padding: '2px 2px 0', color: 'rgba(255,255,255,0.45)', fontSize: 10 }}>
                      {myTractsError
                        ? myTractsError
                        : !myTractsLoaded
                        ? 'Loading your project maps…'
                        : myTracts.length === 0
                        ? 'You have not saved any project maps yet.'
                        : `${myTracts.length} project map${myTracts.length === 1 ? '' : 's'}`}
                    </div>
                  )}
                </>
              )}
              {/* My Pins (owner 11/23): the user's saved pins, on by default. */}
              {savedPinsAvailable && (
                <>
                  <div
                    data-testid="mymaps-my-pins"
                    onClick={() => toggleMyPins()}
                    style={{ display: 'flex', alignItems: 'center', height: 40, padding: '0 2px', cursor: 'pointer', gap: 8 }}
                  >
                    <GoatPinIcon height={16} />
                    <span style={{ flex: 1, color: 'rgba(255,255,255,0.85)', fontSize: 13 }}>My Pins</span>
                    {savedPinsLoaded && !savedPinsError && (
                      <span data-testid="mymaps-my-pins-count" style={{ fontSize: 13, color: '#A1A1AA', marginRight: 4 }}>{fmtCount(savedPins.length)}</span>
                    )}
                    <button
                      role="switch"
                      aria-checked={myPinsOn}
                      aria-label="My Pins"
                      onClick={e => { e.stopPropagation(); toggleMyPins() }}
                      style={{
                        width: 32, height: 18, borderRadius: 9, flexShrink: 0, border: 'none', padding: 0, cursor: 'pointer',
                        background: myPinsOn ? '#F58CDE' : 'rgba(255,255,255,0.18)',
                        position: 'relative', transition: 'background 0.15s',
                      }}
                    >
                      <span style={{
                        position: 'absolute', top: 2, left: myPinsOn ? 16 : 2, width: 14, height: 14,
                        borderRadius: '50%', background: '#fff', transition: 'left 0.15s',
                      }} />
                    </button>
                  </div>
                  {myPinsOn && (savedPinsError || (savedPinsLoaded && savedPins.length === 0)) && (
                    <div style={{ padding: '2px 2px 0', color: 'rgba(255,255,255,0.45)', fontSize: 10 }}>
                      {savedPinsError || 'No saved pins yet. Use Set Pin, then Save pin.'}
                    </div>
                  )}
                </>
              )}
              {/* Grain elevator pins (owner 11/9) — everyone since 11/12. */}
              {
                <>
                  <div
                    onClick={() => toggleElevators()}
                    style={{ display: 'flex', alignItems: 'center', height: 40, padding: '0 2px', cursor: 'pointer', gap: 8 }}
                  >
                    <span style={{ width: 14, height: 14, borderRadius: 2, flexShrink: 0, backgroundColor: '#FFD21F', border: '1px solid rgba(0,0,0,0.6)' }} />
                    <span style={{ flex: 1, color: 'rgba(255,255,255,0.85)', fontSize: 13 }}>Grain Elevators</span>
                    <button
                      role="switch"
                      aria-checked={elevatorsOn}
                      aria-label="Grain Elevators"
                      onClick={e => { e.stopPropagation(); toggleElevators() }}
                      style={{
                        width: 32, height: 18, borderRadius: 9, flexShrink: 0, border: 'none', padding: 0, cursor: 'pointer',
                        background: elevatorsOn ? '#F58CDE' : 'rgba(255,255,255,0.18)',
                        position: 'relative', transition: 'background 0.15s',
                      }}
                    >
                      <span style={{
                        position: 'absolute', top: 2, left: elevatorsOn ? 16 : 2, width: 14, height: 14,
                        borderRadius: '50%', background: '#fff', transition: 'left 0.15s',
                      }} />
                    </button>
                  </div>
                  {elevatorsOn && (
                    <div style={{ padding: '2px 2px 0', color: 'rgba(255,255,255,0.45)', fontSize: 10 }}>
                      {elevatorPinsError
                        ? elevatorPinsError
                        : !elevatorPins
                        ? 'Loading elevators…'
                        : `${fmtCount(elevatorPins.length)} elevators · zoom in to see pins`}
                    </div>
                  )}
                </>
              }
              {/* Show labels (owner 12/21): last switch, on by default. Off
                  hides parcel and tract text (owner, acres, $/acre, sold
                  date, tract price tags, project names); lines and pins stay. */}
              <div
                data-testid="mymaps-show-labels"
                onClick={() => toggleLabels()}
                style={{ display: 'flex', alignItems: 'center', height: 40, padding: '0 2px', cursor: 'pointer', gap: 8 }}
              >
                <span aria-hidden style={{ width: 14, height: 14, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 11, fontWeight: 700, lineHeight: 1 }}>Aa</span>
                <span style={{ flex: 1, color: 'rgba(255,255,255,0.85)', fontSize: 13 }}>Show labels</span>
                <button
                  role="switch"
                  aria-checked={labelsOn}
                  aria-label="Show labels"
                  onClick={e => { e.stopPropagation(); toggleLabels() }}
                  style={{
                    width: 32, height: 18, borderRadius: 9, flexShrink: 0, border: 'none', padding: 0, cursor: 'pointer',
                    background: labelsOn ? '#F58CDE' : 'rgba(255,255,255,0.18)',
                    position: 'relative', transition: 'background 0.15s',
                  }}
                >
                  <span style={{
                    position: 'absolute', top: 2, left: labelsOn ? 16 : 2, width: 14, height: 14,
                    borderRadius: '50%', background: '#fff', transition: 'left 0.15s',
                  }} />
                </button>
              </div>
              {terrain3DOn && (
                <div style={{ display: 'flex', alignItems: 'center', height: 40, gap: 8, marginTop: 14 }}>
                  <span style={{ color: 'rgba(255,255,255,0.4)', fontSize: 9, flexShrink: 0 }}>Flat</span>
                  <input
                    type="range"
                    min={1.0}
                    max={3.0}
                    step={0.1}
                    value={terrainExaggeration}
                    onChange={e => setTerrainExaggeration(Number(e.target.value))}
                    style={{ flex: 1, accentColor: '#F58CDE', cursor: 'pointer' }}
                  />
                  <span style={{ color: 'rgba(255,255,255,0.6)', fontSize: 9, flexShrink: 0, minWidth: 28, textAlign: 'right' }}>{terrainExaggeration.toFixed(1)}×{/* num-ok: 3D exaggeration factor */}</span>
                </div>
              )}
              {/* Tract Status dot key (owner 11/16: moved here from Layers). */}
              <MyMapsSectionLabel>Tract Status</MyMapsSectionLabel>
              <div data-testid="mymaps-tract-status" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px 12px', padding: '0 2px' }}>
                {[...TRACT_STATUS_ROWS, ...ownerSearchLegend].map(({ label, color }) => (
                  <div key={label} style={{ display: 'flex', alignItems: 'center', height: 28, gap: 8 }}>
                    <span style={{ width: 12, height: 12, borderRadius: '50%', backgroundColor: color, flexShrink: 0, border: '1.5px solid rgba(255,255,255,0.5)' }} />
                    <span style={{ color: 'rgba(255,255,255,0.8)', fontSize: 12 }}>{label}</span>
                  </div>
                ))}
              </div>
            </>
          )}

          {utilitiesView === 'layers' && layersEnabled && (
            <LayersPanel
              baseOverlay={baseOverlay}
              setBaseOverlay={setBaseOverlay}
              engineAvailable={ENGINE_PMTILES_STATES.length > 0}
              // Only once the overlay-config fetch confirms this caller is
              // entitled to precipitation tiles (backend omits tiles.precip
              // entirely for non-entitled callers) — same gate as before.
              precipAvailable={!!overlayConfig?.tiles?.precip}
              precipYears={overlayConfig?.precip_years ?? []}
              selectedPrecipYear={selectedPrecipYear}
              setSelectedPrecipYear={setSelectedPrecipYear}
              precipAttribution={overlayConfig?.precip_attribution}
              cropYears={[2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025]}
              selectedCropYear={selectedCropYear}
              setSelectedCropYear={setSelectedCropYear}
              opacity={overlayOpacity}
              onOpacityChange={setOverlayOpacityFor}
              savedMaps={{
                available: canUseProjectMaps,
                on: myTractsOn,
                toggle: toggleMyTracts,
                status: myTractsError
                  ? myTractsError
                  : !myTractsLoaded
                  ? 'Loading your project maps…'
                  : myTracts.length === 0
                  ? 'You have not saved any project maps yet.'
                  : `${myTracts.length} project map${myTracts.length === 1 ? '' : 's'}`,
              }}
              elevators={{
                available: true,
                on: elevatorsOn,
                toggle: toggleElevators,
                status: elevatorPinsError
                  ? elevatorPinsError
                  : !elevatorPins
                  ? 'Loading elevators…'
                  : `${fmtCount(elevatorPins.length)} elevators · zoom in to see pins`,
              }}
              aerialYear={aerialYear}
              onSelectSatellite={() => selectAerialYear(null)}
              onOpenAerialYear={() => { setYearReturnView('layers'); setUtilitiesView('year') }}
              nationalAvailability={nationalAvailability}
              nationalOn={nationalOn}
              setNationalOn={setNationalOn}
            />
          )}

          {/* Choosing closes My Maps, so the places show on the map. */}
          {utilitiesView === 'places' && layersEnabled && placeFiles.length > 0 && (
            <PlacesPanel choice={places} onChoose={choosePlaces} searchable={placesSearch}
                         origin={placesOrigin} onPick={pickFoundPlace} onAsk={() => setFoundNote(null)} />
          )}

          {utilitiesView === 'year' && (
            <>
              <div style={{ color: '#fff', fontSize: 13, fontWeight: 700, marginBottom: 4 }}>
                Aerial imagery year
              </div>
              <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: 11, marginBottom: 10 }}>
                Esri archive. Rural ground is re-flown every year or two, so nearby years can look the same.
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
                {([{ year: null as number | null, label: 'Latest' }, ...(currentImagery().waybackEnabled ? AERIAL_YEARS : []).map(y => ({ year: y.year as number | null, label: String(y.year) }))]).map(({ year, label }) => {
                  const selected = aerialYear === year
                  return (
                    <button
                      key={label}
                      onClick={() => { selectAerialYear(year); setUtilitiesView(yearReturnView); setYearReturnView('menu') }}
                      aria-pressed={selected}
                      style={{
                        height: 34,
                        borderRadius: 6,
                        border: 'none',
                        backgroundColor: selected ? '#F58CDE' : 'rgba(255,255,255,0.08)',
                        color: selected ? '#fff' : 'rgba(255,255,255,0.85)',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
            </>
          )}

          {utilitiesView === 'pin' && pin && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {pin.savedId && pinNameMode !== 'rename' && (
                <div>
                  <div style={{ color: 'rgba(255,255,255,0.40)', fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 4 }}>Name</div>
                  <div data-testid="saved-pin-name" style={{ color: '#fff', fontSize: 16, fontWeight: 700, wordBreak: 'break-word' }}>{pin.name}</div>
                </div>
              )}
              {pinNameMode && (
                <form
                  onSubmit={e => { e.preventDefault(); submitPinName() }}
                  style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
                >
                  <label htmlFor="gg-pin-name" style={{ color: 'rgba(255,255,255,0.40)', fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.8 }}>
                    Pin name
                  </label>
                  <input
                    id="gg-pin-name"
                    data-testid="pin-name-input"
                    autoFocus
                    value={pinNameDraft}
                    maxLength={SAVED_PIN_NAME_MAX}
                    placeholder="e.g. North field gate"
                    onFocus={e => e.currentTarget.select()}
                    onChange={e => { setPinNameDraft(e.target.value); setPinNameError(null) }}
                    onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setPinNameMode(null) } }}
                    style={{ height: 40, borderRadius: 8, border: '1px solid #D4D4D8', background: '#fff', color: '#000', padding: '0 12px', fontSize: 14, fontFamily: 'inherit', outline: 'none' }}
                  />
                  {pinNameError && <div style={{ color: '#f87171', fontSize: 12 }}>{pinNameError}</div>}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <button type="button" onClick={() => setPinNameMode(null)} style={{ ...pinActionButtonStyle, background: '#E4E4E7', borderColor: '#E4E4E7', color: '#000' }}>
                      Cancel
                    </button>
                    <button type="submit" data-testid="pin-name-save" disabled={pinNameBusy || !pinNameDraft.trim()}
                            style={{ ...pinActionButtonStyle, background: '#F58CDE', borderColor: '#F58CDE', color: '#000', opacity: pinNameBusy || !pinNameDraft.trim() ? 0.6 : 1 }}>
                      {pinNameBusy ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                </form>
              )}
              {!pinNameMode && !pin.savedId && savedPinsAvailable && (
                <button type="button" data-testid="pin-save" onClick={() => startPinName('save')}
                        style={{ ...pinActionButtonStyle, background: '#F58CDE', borderColor: '#F58CDE', color: '#000' }}>
                  <MapPinIcon size={14} /> Save pin
                </button>
              )}
              <div>
                <div style={{ color: 'rgba(255,255,255,0.40)', fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 4 }}>Coordinates</div>
                <div style={{ color: '#fff', fontSize: 14, fontWeight: 600 }}>{pin.lat.toFixed(6)}, {pin.lng.toFixed(6)}{/* num-ok: map coordinates */}</div>
              </div>

              <div>
                <div style={{ color: 'rgba(255,255,255,0.40)', fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 4 }}>Address</div>
                {pinLoading ? (
                  <div style={{ color: 'rgba(255,255,255,0.5)', fontSize: 13 }}>Loading…</div>
                ) : (
                  <>
                    <div style={{ color: '#fff', fontSize: 13 }}>{pinAddressLine(pinParcel) || 'No street address on record'}</div>
                    {pinCityLine(pinParcel) && (
                      <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, marginTop: 2 }}>{pinCityLine(pinParcel)}</div>
                    )}
                  </>
                )}
              </div>

              {!pinLoading && pinGeo?.city && (
                <div>
                  <div style={{ color: 'rgba(255,255,255,0.40)', fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 4 }}>Town</div>
                  <div style={{ color: '#fff', fontSize: 13 }}>{pinGeo.city}</div>
                </div>
              )}

              {!pinLoading && pinGeo?.civil_township && (
                <div>
                  <div style={{ color: 'rgba(255,255,255,0.40)', fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 4 }}>Township</div>
                  <div style={{ color: '#fff', fontSize: 13 }}>{pinGeo.civil_township}{pinGeo.plss ? ` · ${pinGeo.plss.label}` : ''}</div>
                </div>
              )}

              {!pinLoading && pinGeo?.county && (
                <div>
                  <div style={{ color: 'rgba(255,255,255,0.40)', fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 4 }}>County</div>
                  <div style={{ color: '#fff', fontSize: 13 }}>{pinGeo.county} County{pinGeo.state_name ? `, ${pinGeo.state_name}` : ''}</div>
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                <button onClick={handleCopyPinLink} style={pinActionButtonStyle}>
                  <CopyIcon size={14} /> {pinCopyStatus === 'copied' ? 'Copied' : 'Copy link'}
                </button>
                {typeof navigator !== 'undefined' && !!navigator.share && (
                  <button onClick={handleSharePin} style={pinActionButtonStyle}>
                    <ShareIcon size={14} /> Share
                  </button>
                )}
                <button
                  onClick={() => window.open(`https://www.google.com/maps/dir/?api=1&destination=${pin.lat},${pin.lng}`, '_blank', 'noopener,noreferrer')}
                  style={pinActionButtonStyle}
                >
                  <DirectionsIcon size={14} /> Directions
                </button>
                {pin.savedId ? (
                  <>
                    {!pinNameMode && (
                      <button data-testid="pin-rename" onClick={() => startPinName('rename')} style={pinActionButtonStyle}>
                        <PencilIcon size={14} /> Rename
                      </button>
                    )}
                    {!pinNameMode && pinNameError && <div style={{ color: '#f87171', fontSize: 12 }}>{pinNameError}</div>}
                    <button data-testid="pin-delete" onClick={handleDeleteSavedPin} style={{ ...pinActionButtonStyle, color: '#f87171', borderColor: 'rgba(248,113,113,0.4)' }}>
                      <TrashIcon size={14} /> Delete pin
                    </button>
                  </>
                ) : (
                  <button onClick={handleRemovePin} style={{ ...pinActionButtonStyle, color: '#f87171', borderColor: 'rgba(248,113,113,0.4)' }}>
                    <TrashIcon size={14} /> Remove
                  </button>
                )}
              </div>
            </div>
          )}

          {utilitiesView === 'drawArea' && (drawMode || drawPoints.length > 0) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {drawMode && (
                <div style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13, lineHeight: 1.45 }}>
                  {drawPoints.length < 3
                    ? `Click the map to add dots. ${3 - drawPoints.length} more to make an area.`
                    : 'Keep adding dots, or tap Finish. Drag a dot to move it; click a dot to remove it.'}
                </div>
              )}
              <div>
                <div style={{ color: 'rgba(255,255,255,0.40)', fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 4 }}>Acres</div>
                <div style={{ color: '#fff', fontSize: 24, fontWeight: 700 }}>
                  {drawPoints.length >= 3 ? formatDrawAcres(drawAcres) : '—'}
                </div>
              </div>

              {drawPoints.length >= 3 && (() => {
                const figures = drawAreaFigures(drawEngine, drawEngineLoading)
                if (!figures.length) return !drawEngineLoading && !drawEngine ? (
                  <div style={{ color: 'rgba(255,255,255,0.5)', fontSize: 11 }}>
                    Land types could not be loaded for this area — try a smaller area.
                  </div>
                ) : null
                return (
                  <div data-testid="draw-figures" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    {figures.map(({ key, label, value }) => (
                      <div key={key} style={key === 'soil' ? { gridColumn: '1 / -1' } : undefined}>
                        <div style={{ color: 'rgba(255,255,255,0.40)', fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 2 }}>{label}</div>
                        <div style={{ color: '#fff', fontSize: 13 }}>{value}</div>
                      </div>
                    ))}
                  </div>
                )
              })()}

              <div>
                <div style={{ color: 'rgba(255,255,255,0.40)', fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 4 }}>Points</div>
                <div style={{ color: '#fff', fontSize: 13 }}>{drawPoints.length}</div>
              </div>

              {drawCentroid && (
                <div>
                  <div style={{ color: 'rgba(255,255,255,0.40)', fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 4 }}>Center</div>
                  <div style={{ color: '#fff', fontSize: 13 }}>{drawCentroid.lat.toFixed(6)}, {drawCentroid.lng.toFixed(6)}{/* num-ok: map coordinates */}</div>
                </div>
              )}

              {drawGeoLoading && (
                <div style={{ color: 'rgba(255,255,255,0.5)', fontSize: 13 }}>Loading…</div>
              )}

              {!drawGeoLoading && drawGeo?.civil_township && (
                <div>
                  <div style={{ color: 'rgba(255,255,255,0.40)', fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 4 }}>Township</div>
                  <div style={{ color: '#fff', fontSize: 13 }}>{drawGeo.civil_township}{drawGeo.plss ? ` · ${drawGeo.plss.label}` : ''}</div>
                </div>
              )}

              {!drawGeoLoading && drawGeo?.county && (
                <div>
                  <div style={{ color: 'rgba(255,255,255,0.40)', fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 4 }}>County</div>
                  <div style={{ color: '#fff', fontSize: 13 }}>{drawGeo.county} County{drawGeo.state_name ? `, ${drawGeo.state_name}` : ''}</div>
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                {drawMode ? (
                  <>
                    <button onClick={undoDraw} disabled={drawPoints.length === 0 && drawHistoryRef.current.length === 0} style={pinActionButtonStyle}>
                      Undo
                    </button>
                    {drawPoints.length >= 3 && (
                      <button
                        onClick={handleFinishDrawArea}
                        style={{ ...pinActionButtonStyle, background: '#F58CDE', borderColor: '#F58CDE', color: '#0a0a0a', fontWeight: 700 }}
                      >
                        Finish
                      </button>
                    )}
                    <button
                      onClick={() => { resetDraw(); setDrawMode(false); setUtilitiesView('menu') }}
                      style={{ ...pinActionButtonStyle, color: '#f87171', borderColor: 'rgba(248,113,113,0.4)' }}
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    <button onClick={handleCopyDrawStats} style={pinActionButtonStyle}>
                      <CopyIcon size={14} /> {drawCopyStatus === 'copied' ? 'Copied' : 'Copy stats'}
                    </button>
                    <button onClick={handleClearDrawArea} style={{ ...pinActionButtonStyle, color: '#f87171', borderColor: 'rgba(248,113,113,0.4)' }}>
                      <TrashIcon size={14} /> Clear
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Set Pin placement mode (owner ruling 2026-09-08: click-to-place
          on web, NOT the mobile app's centre-crosshair — that's a
          finger-based UI and stays untouched on mobile). The cursor
          becomes a pin (see the pinMode cursor/click effects declared
          alongside the pin state above) and the next click on the map
          places the pin — that click is kept from also opening a
          parcel/tract/dot panel via pinPlacementActiveRef, which every
          other click handler in this file checks first. This hint pill
          is the only visible placement-mode UI left on the map. */}
      {mailingsOpen && (
        <MailingsPanel map={mapRef.current} mapLoaded={mapLoaded} resumeOrderId={mailingsResumeId}
                       onClose={() => setMailingsOpen(false)} />
      )}
      {pinMode && <MapHint>Click the map to place your pin · Esc to cancel</MapHint>}

      {/* Draw Area mode (2026-09-08) — modeled directly on the Set Pin
          hint pill above. Clicks are kept from also opening a
          parcel/tract/dot panel via mapInteractionSuspendedRef, the same
          combined ref pin placement uses. */}
      {drawMode && <MapHint>Click the map to add dots · Drag a dot to move it · Click a dot to remove it · ⌘Z / Ctrl+Z undo · Enter to finish · Esc to cancel</MapHint>}

      {/* Filter Button */}
      <button
        onClick={() => setFilterOpen(!filterOpen)}
        style={{
          position: 'absolute',
          top: portalMode ? 70 : 120,
          right: 10,
          zIndex: 10,
          width: 36,
          height: 36,
          borderRadius: 6,
          border: 'none',
          backgroundColor: hasActiveFilters ? '#F58CDE' : 'rgba(0,0,0,0.75)',
          color: '#fff',
          fontSize: 18,
          cursor: 'pointer',
          display: portalMode ? 'none' : 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 2px 6px rgba(0,0,0,0.3)',
        }}
        title="Filters"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
        </svg>
        <FilterCountBadge count={activeFilterCount} />
      </button>

      {/* Filter Panel */}
      {filterSlide.mounted && (
        <div data-gg-right-panel="" className={portalMode ? 'fixed' : 'absolute'} style={{
          position: portalMode ? 'fixed' : 'absolute',
          top: 0,
          right: 0,
          width: portalMode ? 480 : 320,
          bottom: 0,
          backgroundColor: '#000',
          zIndex: portalMode ? 520 : 100,
          overflowY: 'auto',
          boxShadow: '-4px 0 20px rgba(0,0,0,0.5)',
          display: 'flex',
          flexDirection: 'column',
          // Owner 10/30: slide in/out like the Utilities panel, never pop.
          transform: filterSlide.shown ? 'translateX(0)' : 'translateX(100%)',
          transition: 'transform 240ms ease',
        }}>
          {/* Header */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 20px',
            borderBottom: '1px solid rgba(255,255,255,0.1)',
          }}>
            <span style={{ color: '#fff', fontSize: 18, fontWeight: 700 }}>Filters</span>
            {/* Match the canonical pane close-button style used by
                PortalListPanel etc. — 32×32 rounded square with
                bg-white/5 + hover-white/10. Inline-styled because the
                Filters pane doesn't use Tailwind. */}
            <button
              onClick={() => setFilterOpen(false)}
              aria-label="Close"
              style={{
                width: 32, height: 32, borderRadius: 8,
                background: 'rgba(255,255,255,0.05)',
                border: 'none', cursor: 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: '#888', fontSize: 18, lineHeight: 1,
                transition: 'background 0.15s',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.10)' }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.05)' }}
            >
              ✕
            </button>
          </div>

          <div style={{ padding: '16px 20px', flex: 1, overflowY: 'auto' }}>
            {/* Date Range */}
            <div style={{ marginBottom: 24 }}>
              <div style={{ color: '#CCCCCC', fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 10 }}>Status</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 24 }}>
                {[
                  { label: 'Listed', value: 'listed' },
                  { label: 'Live', value: 'auction,live,pending' },
                  { label: 'Sold', value: 'sold' },
                ].map(opt => {
                  const isActive = filters.statuses.includes(opt.value)
                  return (
                    <button
                      key={opt.value}
                      onClick={() => {
                        setFilters(f => ({
                          ...f,
                          statuses: isActive
                            ? f.statuses.filter(s => s !== opt.value)
                            : [...f.statuses, opt.value]
                        }))
                      }}
                      style={{
                        padding: '6px 14px',
                        borderRadius: 20,
                        border: `1px solid ${isActive ? '#F58CDE' : 'rgba(255,255,255,0.2)'}`,
                        backgroundColor: isActive ? 'rgba(233,30,140,0.2)' : 'transparent',
                        color: isActive ? '#F58CDE' : '#BBBBBB',
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
              <div style={{ color: '#CCCCCC', fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 10 }}>Date Range</div>
              {[
                { label: 'Upcoming', value: 'upcoming' },
                { label: 'Last month', value: '1month' },
                { label: 'Last 6 months', value: '6months' },
                { label: 'Last 1 year', value: '1year' },
                { label: 'Last 18 months', value: '18months' },
                { label: 'Last 2 years', value: '2years' },
                { label: 'Last 6 years', value: DEFAULT_DATE_RANGE },
                { label: 'All time', value: 'all' },
                { label: 'Custom range…', value: 'custom' },
              ].map(opt => (
                <div
                  key={opt.value}
                  onClick={() => setFilters(f => ({
                    ...f,
                    dateRange: opt.value,
                    // Leaving 'custom' clears the date inputs so the user
                    // doesn't get silent stale filtering after switching back.
                    dateFrom: opt.value === 'custom' ? f.dateFrom : '',
                    dateTo: opt.value === 'custom' ? f.dateTo : '',
                  }))}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', cursor: 'pointer',
                  }}
                >
                  <div style={{
                    width: 18, height: 18, borderRadius: '50%',
                    border: `2px solid ${filters.dateRange === opt.value ? '#F58CDE' : 'rgba(255,255,255,0.3)'}`,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    flexShrink: 0,
                  }}>
                    {filters.dateRange === opt.value && (
                      <div style={{ width: 10, height: 10, borderRadius: '50%', backgroundColor: '#F58CDE' }} />
                    )}
                  </div>
                  <span style={{ color: '#BBBBBB', fontSize: 14 }}>{opt.label}</span>
                </div>
              ))}

              {/* Custom-range date inputs — only visible when the radio is on
                  'custom'. Either bound can be left blank for a one-sided
                  window (e.g. "since March 2024" with no end). */}
              {filters.dateRange === 'custom' && (
                <div style={{ marginTop: 10, marginLeft: 28, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <label style={{ color: '#888', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 }}>From</label>
                    <input
                      type="date"
                      value={filters.dateFrom}
                      onChange={(e) => setFilters(f => ({ ...f, dateFrom: e.target.value }))}
                      style={{
                        padding: '6px 10px',
                        borderRadius: 8,
                        border: '1px solid rgba(255,255,255,0.15)',
                        backgroundColor: 'rgba(255,255,255,0.05)',
                        color: '#fff',
                        fontSize: 13,
                        colorScheme: 'dark',
                      }}
                    />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <label style={{ color: '#888', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5 }}>To</label>
                    <input
                      type="date"
                      value={filters.dateTo}
                      onChange={(e) => setFilters(f => ({ ...f, dateTo: e.target.value }))}
                      style={{
                        padding: '6px 10px',
                        borderRadius: 8,
                        border: '1px solid rgba(255,255,255,0.15)',
                        backgroundColor: 'rgba(255,255,255,0.05)',
                        color: '#fff',
                        fontSize: 13,
                        colorScheme: 'dark',
                      }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* State Filter — every state with auctions or parcel data.
                Restricted user (spec §3): narrow to allowed_states — no
                separate "All" affordance exists to remove, each state is
                already an independent toggle, so restricting this array
                is sufficient. */}
            {(() => {
              const states = filterStateChoices(filterOptions.states, parcelDataStates, allowedStates)
              if (states.length === 0) return null
              return (
                <div style={{ marginBottom: 24 }}>
                  <div style={{ color: '#CCCCCC', fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 10 }}>State</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {states.map(st => {
                      const activeStates = filters.stateFilter ? filters.stateFilter.split(',') : []
                      const isActive = activeStates.includes(st)
                      return (
                        <button
                          key={st}
                          onClick={() => {
                            // Apply-atomic model (owner spec, 2026-07-25): draft-only.
                            // No filtersRef write, no cache clear, no camera move —
                            // the map doesn't react until Apply commits this draft
                            // (see applyFilters, which now owns the state-bounds
                            // fitBounds logic that used to fire right here).
                            const current = filters.stateFilter ? filters.stateFilter.split(',') : []
                            const next = isActive ? current.filter(s => s !== st) : [...current, st]
                            // Registry-gated fields (soil rating, % tillable, land
                            // types) are only meaningful for parcel-data states —
                            // clear them on any state change so a value left over
                            // from the old state doesn't keep force-hiding dots via
                            // shouldHideParcelDotsForFilters after its control has
                            // vanished from the panel. Mirrors mobile's
                            // ExploreFilterPanel.js state-chip handler.
                            const newFilters = {
                              ...filters,
                              stateFilter: next.join(','),
                              countyFilters: [],
                              townshipFilters: [],
                              soilRatingMin: '',
                              soilRatingMax: '',
                              pctTillableMin: '',
                              pctTillableMax: '',
                              tillableAcresMin: '',
                              tillableAcresMax: '',
                              landTypes: [],
                            }
                            setFilters(newFilters)
                          }}
                          style={{
                            padding: '6px 14px',
                            borderRadius: 20,
                            border: `1px solid ${isActive ? '#F58CDE' : 'rgba(255,255,255,0.2)'}`,
                            backgroundColor: isActive ? 'rgba(233,30,140,0.2)' : 'transparent',
                            color: isActive ? '#F58CDE' : '#BBBBBB',
                            fontSize: 13,
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          {st}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })()}

            {/* County Filter — from API for selected state(s) */}
            {filters.stateFilter && (() => {
              const activeStates = filters.stateFilter.split(',').filter(Boolean).map(s => s.toUpperCase())
              const countySet = new Set<string>()
              activeStates.forEach(st => {
                // Show ALL counties in the state (static canonical list), not just
                // counties that happen to have a GG listing — so the admin can
                // navigate to any county (e.g. to compare against Regrid tiles).
                // Fall back to the data-derived list only if the static list is
                // somehow empty for this state code.
                const stateCounties = getCountiesForState(st)
                const list = stateCounties.length > 0 ? stateCounties : (filterOptions.counties_by_state[st] || [])
                list.forEach(c => countySet.add(c))
              })
              const counties = Array.from(countySet).sort()
              if (counties.length === 0) return null
              return (
                <div style={{ marginBottom: 24 }}>
                  <div style={{ color: '#CCCCCC', fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 10 }}>
                    County{filters.countyFilters.length > 0 ? ` (${filters.countyFilters.length} selected)` : ''}
                  </div>
                  <div style={{ maxHeight: 160, overflowY: 'auto', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, padding: 8 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {counties.map(county => {
                        const isActive = filters.countyFilters.includes(county)
                        return (
                          <button
                            key={county}
                            onClick={() => {
                              // Draft-only (Apply-atomic model) — see state chip above.
                              const newCounties = isActive
                                ? filters.countyFilters.filter(c => c !== county)
                                : [...filters.countyFilters, county]
                              const newFilters = { ...filters, countyFilters: newCounties, townshipFilters: [] }
                              setFilters(newFilters)
                            }}
                            style={{
                              padding: '4px 10px',
                              borderRadius: 14,
                              border: `1px solid ${isActive ? '#F58CDE' : 'rgba(255,255,255,0.15)'}`,
                              backgroundColor: isActive ? 'rgba(233,30,140,0.2)' : 'transparent',
                              color: isActive ? '#F58CDE' : '#BBBBBB',
                              fontSize: 12,
                              fontWeight: 500,
                              cursor: 'pointer',
                            }}
                          >
                            {county}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </div>
              )
            })()}

            {/* Township — only show when county is selected, derived from API data */}
            {filters.countyFilters.length > 0 && (() => {
              const st = filters.stateFilter?.toUpperCase()
              const townshipSet = new Set<string>()
              if (st && filterOptions.townships_by_county) {
                filters.countyFilters.forEach(county => {
                  const key = `${st}|${county}`
                  const twps = filterOptions.townships_by_county[key]
                  if (twps) twps.forEach(t => townshipSet.add(t))
                })
              }
              const townships = Array.from(townshipSet).sort()

              if (townships.length === 0) return null

              return (
                <div style={{ marginBottom: 20 }}>
                  <div style={{ color: '#CCCCCC', fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 10 }}>
                    Township{filters.townshipFilters.length > 0 ? ` (${filters.townshipFilters.length} selected)` : ''}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 160, overflowY: 'auto' }}>
                    {townships.map(twp => {
                      const isActive = filters.townshipFilters.includes(twp)
                      return (
                        <button
                          key={twp}
                          onClick={() => {
                            // Draft-only (Apply-atomic model) — see state chip above.
                            const newTownships = isActive
                              ? filters.townshipFilters.filter(t => t !== twp)
                              : [...filters.townshipFilters, twp]
                            const newFilters = { ...filters, townshipFilters: newTownships }
                            setFilters(newFilters)
                          }}
                          style={{
                            padding: '4px 10px',
                            borderRadius: 14,
                            border: `1px solid ${isActive ? '#F58CDE' : 'rgba(255,255,255,0.15)'}`,
                            backgroundColor: isActive ? 'rgba(233,30,140,0.2)' : 'transparent',
                            color: isActive ? '#F58CDE' : '#BBBBBB',
                            fontSize: 12,
                            fontWeight: 500,
                            cursor: 'pointer',
                          }}
                        >
                          {twp}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })()}

            {/* Range filters */}
            {[
              // Soil rating / % tillable / tillable acres / $ per soil point:
              // which rows show is decided in src/lib/mapFilterParams.ts
              // (parcelDataControls). Same defaults as before (soil and %
              // tillable for a registry state, or behind their feature
              // flags), PLUS any pair that is set in the draft or the
              // applied filters — those params are always sent now, so a
              // Goat Search value must always be visible and clearable.
              // Label stays generic ("Soil Rating"; see
              // src/lib/soilRatingLabel.ts) except across states, where the
              // backend filters NCCPI and the label says so.
              ...(panelParcelControls.soil ? [panelParcelControls.soil] : []),
              { label: 'Acreage', minKey: 'acreageMin' as keyof FilterState, maxKey: 'acreageMax' as keyof FilterState },
              ...panelParcelControls.tillable,
            ].map(({ label, minKey, maxKey }) => (
              <div key={label} style={{ marginBottom: 20 }}>
                <div style={{ color: '#CCCCCC', fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 10 }}>{label}</div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <input
                    type="number"
                    placeholder="Min"
                    value={filters[minKey] as string}
                    onChange={e => setFilters(f => ({ ...f, [minKey]: e.target.value }))}
                    style={{
                      flex: 1, padding: '8px 12px', borderRadius: 8,
                      border: '1px solid rgba(255,255,255,0.15)',
                      backgroundColor: 'rgba(255,255,255,0.05)',
                      color: '#fff', fontSize: 14, outline: 'none',
                    }}
                  />
                  <span style={{ color: '#999999', fontSize: 13 }}>to</span>
                  <input
                    type="number"
                    placeholder="Max"
                    value={filters[maxKey] as string}
                    onChange={e => setFilters(f => ({ ...f, [maxKey]: e.target.value }))}
                    style={{
                      flex: 1, padding: '8px 12px', borderRadius: 8,
                      border: '1px solid rgba(255,255,255,0.15)',
                      backgroundColor: 'rgba(255,255,255,0.05)',
                      color: '#fff', fontSize: 14, outline: 'none',
                    }}
                  />
                </div>
              </div>
            ))}

            {/* Land Type — every state (owner 12/23). The server answers it
                everywhere: exact land types where the land is mapped, all
                land over 10 acres where it isn't yet, so the control is
                never a no-op. Wired straight to filters.landTypes, already
                sent unconditionally by buildFilterParams. */}
            {(
              <div style={{ marginBottom: 24 }}>
                <div style={{ color: '#CCCCCC', fontSize: 12, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 10 }}>Land Type</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {(['Farm', 'Recreational', 'Pasture'] as const).map(lt => {
                    const isActive = filters.landTypes.includes(lt)
                    return (
                      <button
                        key={lt}
                        onClick={() => {
                          // Draft-only (Apply-atomic model) — same pattern
                          // as the state/county chips above.
                          const next = isActive
                            ? filters.landTypes.filter(t => t !== lt)
                            : [...filters.landTypes, lt]
                          setFilters(f => ({ ...f, landTypes: next }))
                        }}
                        style={{
                          padding: '6px 14px',
                          borderRadius: 20,
                          border: `1px solid ${isActive ? '#F58CDE' : 'rgba(255,255,255,0.2)'}`,
                          backgroundColor: isActive ? 'rgba(233,30,140,0.2)' : 'transparent',
                          color: isActive ? '#F58CDE' : '#BBBBBB',
                          fontSize: 13,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        {lt}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Buildings filter intentionally removed until the
                has_buildings tract data is cleaned up. The hasBuildings
                filter state + buildFilterParams plumbing is left intact
                (defaults to null = no-op) so re-enabling is UI-only. */}
          </div>

          {/* Action buttons */}
          <div style={{
            padding: '16px 20px',
            borderTop: '1px solid rgba(255,255,255,0.1)',
            display: 'flex',
            gap: 10,
          }}>
            <button
              onClick={resetFilters}
              style={{
                flex: 1, padding: '12px 0', borderRadius: 10,
                border: '1px solid rgba(255,255,255,0.2)',
                backgroundColor: 'transparent',
                color: '#BBBBBB',
                fontSize: 14, fontWeight: 600, cursor: 'pointer',
              }}
            >
              Reset
            </button>
            <button
              onClick={applyFilters}
              style={{
                flex: 1, padding: '12px 0', borderRadius: 10,
                border: 'none',
                backgroundColor: '#F58CDE',
                color: '#0a0a0a',
                fontSize: 14, fontWeight: 700, cursor: 'pointer',
              }}
            >
              Apply
            </button>
          </div>
        </div>
      )}

      {/* Tract count */}
      {!portalMode && (
        <div style={{
          position: 'absolute',
          bottom: 16,
          right: 16,
          zIndex: 10,
          background: 'rgba(0,0,0,0.8)',
          backdropFilter: 'blur(4px)',
          color: 'rgba(255,255,255,0.7)',
          fontSize: 12,
          padding: '6px 12px',
          borderRadius: 9999,
        }}>
          {fmtCount(tracts.length)} tracts
        </div>
      )}

      {/* Legend — migrated into the Layers view of the Utilities panel
          above. A compact fallback dot-legend is shown for non-pilot
          users (no Layers tile, so no other way to see the tract status
          key). Sits at bottom:60 (not 16) because the Utilities button
          always occupies bottom:16 left:16. */}
      {!layersEnabled && (
        <div style={{
          position: 'absolute',
          bottom: 60,
          left: 16,
          zIndex: 10,
          background: 'rgba(0,0,0,0.8)',
          backdropFilter: 'blur(4px)',
          borderRadius: 8,
          padding: '8px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
        }}>
          {[
            { label: 'Sold',            color: '#f58cde' },
            { label: 'Auction',         color: '#2563eb' },
            { label: 'Listed',          color: '#eab308' },
            { label: "Today's Auctions", color: '#22c55e' },
            { label: 'No Sale',         color: '#9ca3af' },
            ...ownerSearchLegend,
          ].map(({ label, color }) => (
            <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{
                width: 10, height: 10, borderRadius: '50%',
                backgroundColor: color, border: '1.5px solid #fff',
                display: 'inline-block',
              }} />
              <span style={{ color: '#fff', fontSize: 11, fontWeight: 500 }}>{label}</span>
            </div>
          ))}
        </div>
      )}

      {/* Sale Detail Modal — styling shared via ComparablesMap.css */}
      {selectedSale && (
        <div className="sale-modal-overlay" onClick={() => setSelectedSale(null)}>
          <div className="sale-modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="sale-modal-header">
              <h3 className="sale-modal-title">Tract Sale</h3>
            </div>
            <div className="sale-modal-body">
              {/* Owner 12/26: a line we have no value for is not shown at all
                  (no "Date —", no "Status Unknown"). The soil rating below
                  keeps its dash by owner rule (no tillable = dash). */}
              {shownValue(getStatusLabel(selectedSale.saleStatus)) && (
              <div className="sale-modal-row">
                <span className="sale-modal-label">Status</span>
                <span className="sale-modal-value">{getStatusLabel(selectedSale.saleStatus)}</span>
              </div>
              )}
              {shownValue(formatDate(selectedSale.auctionDate)) && (
              <div className="sale-modal-row">
                <span className="sale-modal-label">Date</span>
                <span className="sale-modal-value">{formatDate(selectedSale.auctionDate)}</span>
              </div>
              )}
              {selectedSale.totalAcres ? (
              <div className="sale-modal-row">
                <span className="sale-modal-label">Acres</span>
                <span className="sale-modal-value">
                  {formatAcres(selectedSale.totalAcres) + ' ac'}
                </span>
              </div>
              ) : null}
              {shownValue(selectedSale.companyName) && (
                <div className="sale-modal-row">
                  <span className="sale-modal-label">Listing Company</span>
                  <span className="sale-modal-value">{selectedSale.companyName}</span>
                </div>
              )}
              {/* The row's ONE price (owner 11/17, rowPrice): total + $/acre
                  from the record; <10 ac or no ag type → the total only. */}
              {saleModalPrice.totalPrice ? (
                <div className="sale-modal-row">
                  <span className="sale-modal-label">{saleModalPrice.basis === 'asking' ? totalLabelFor(saleModalPrice) : 'Total Sale Price'}</span>
                  <span className="sale-modal-value">{formatCurrency(saleModalPrice.totalPrice)}</span>
                </div>
              ) : null}
              {saleModalPrice.mode !== 'total' && saleModalPrice.pricePerAcre ? (
                <div className="sale-modal-row">
                  <span className="sale-modal-label">
                    Price/Acre
                    {selectedSale.priceBasis && (
                      <span className={`ml-1 text-[9px] font-semibold uppercase px-1 py-0.5 rounded ${selectedSale.priceBasis === 'sold' ? 'bg-green-500/15 text-green-600' : 'bg-amber-500/15 text-amber-600'}`}>
                        {selectedSale.priceBasis === 'sold' ? 'Sold' : 'Asking'}
                      </span>
                    )}
                  </span>
                  <span className="sale-modal-value">{formatCurrency(saleModalPrice.pricePerAcre)}/ac</span>
                </div>
              ) : null}
              {shownValue(selectedSale.county) && (
              <div className="sale-modal-row">
                <span className="sale-modal-label">County</span>
                <span className="sale-modal-value">{selectedSale.county}</span>
              </div>
              )}
              {shownValue(selectedSale.state) && (
              <div className="sale-modal-row">
                <span className="sale-modal-label">State</span>
                <span className="sale-modal-value">{selectedSale.state}</span>
              </div>
              )}
              {shownValue(normalizeTownship(selectedSale.township)) && (
              <div className="sale-modal-row">
                <span className="sale-modal-label">Township</span>
                <span className="sale-modal-value">{normalizeTownship(selectedSale.township)}</span>
              </div>
              )}
              {selectedSale.tillableAcres ? (
                <div className="sale-modal-row">
                  <span className="sale-modal-label">Tillable Acres</span>
                  <span className="sale-modal-value">{formatTillable(selectedSale.totalAcres, selectedSale.tillableAcres, selectedSale.pctTillable).inlineText}</span>
                </div>
              ) : null}
              {/* Owner 12/10 + 12/20: the soil rating is shown on every screen,
                  a dash when there is no tillable ground / no rating (same
                  rule and same value as the tract panel and the PDF).
                  Owner 12/26: ground not mapped (tillable AND rating
                  unknown) shows no rating row (soilRatingShown). */}
              {soilRatingShown(selectedSale.soilRating, selectedSale.tillableAcres) && (
              <div className="sale-modal-row">
                <span className="sale-modal-label">{soilRatingLabel(selectedSale)}</span>
                <span className="sale-modal-value">
                  {selectedSale.soilRating && tillablePctShown(selectedSale.totalAcres, selectedSale.tillableAcres, selectedSale.pctTillable)
                    ? fmtRating(selectedSale.soilRating) : '—'}
                </span>
              </div>
              )}
              {saleModalPrice.pricePerTillableAcre ? (
                <div className="sale-modal-row">
                  <span className="sale-modal-label">
                    $/Tillable Acre
                    {selectedSale.priceBasis && (
                      <span className={`ml-1 text-[9px] font-semibold uppercase px-1 py-0.5 rounded ${selectedSale.priceBasis === 'sold' ? 'bg-green-500/15 text-green-600' : 'bg-amber-500/15 text-amber-600'}`}>
                        {selectedSale.priceBasis === 'sold' ? 'Sold' : 'Asking'}
                      </span>
                    )}
                  </span>
                  <span className="sale-modal-value">{formatCurrency(saleModalPrice.pricePerTillableAcre)}/ac</span>
                </div>
              ) : null}
              {saleModalPrice.pricePerSoilRating ? (
                <div className="sale-modal-row">
                  <span className="sale-modal-label">
                    {perSoilRatingLabel(selectedSale)}
                    {selectedSale.priceBasis && (
                      <span className={`ml-1 text-[9px] font-semibold uppercase px-1 py-0.5 rounded ${selectedSale.priceBasis === 'sold' ? 'bg-green-500/15 text-green-600' : 'bg-amber-500/15 text-amber-600'}`}>
                        {selectedSale.priceBasis === 'sold' ? 'Sold' : 'Asking'}
                      </span>
                    )}
                  </span>
                  <span className="sale-modal-value">{formatCurrency(saleModalPrice.pricePerSoilRating)}</span>
                </div>
              ) : null}

              {/* Soil & Land Data Section */}
              {soilLoading && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '16px 0' }}>
                  <div style={{
                    width: 16, height: 16,
                    border: '2px solid #e0e0e0', borderTopColor: '#F58CDE',
                    borderRadius: '50%', animation: 'spin 1s linear infinite',
                  }} />
                  <span style={{ color: '#999', fontSize: 13 }}>Loading soil & land data...</span>
                </div>
              )}
              {!soilLoading && (soilData || elevationData) && (
                <div style={{ marginTop: 8 }}>
                  <div style={{ color: '#1a1a1a', fontSize: 16, fontWeight: 700, marginBottom: 8, paddingTop: 8, borderTop: '1px solid #eee' }}>
                    Soil & Land Data
                  </div>
                  {elevationData && elevationData.min_ft != null && (
                    <div className="sale-modal-row">
                      <span className="sale-modal-label">Elevation</span>
                      <span className="sale-modal-value">
                        {/* num-ok: elevation feet, not a land figure */}{Math.round(elevationData.min_ft)} - {Math.round(elevationData.max_ft)} ft
                        {elevationData.relief_ft > 0 ? ` (${Math.round(elevationData.relief_ft)} ft relief)` : ''}
                      </span>
                    </div>
                  )}
                  {elevationData?.avg_slope_pct != null && (
                    <div className="sale-modal-row">
                      <span className="sale-modal-label">Avg Slope</span>
                      <span className="sale-modal-value">{elevationData.avg_slope_pct}%</span>
                    </div>
                  )}
                  {soilData?.map_units && soilData.map_units.length > 0 && (
                    soilData.map_units.map((unit: any, idx: number) => (
                      <div key={idx} style={{ padding: '10px 0', borderBottom: '1px solid #eee' }}>
                        {/* A soil's own name is never run through the missing
                            check (a soil may really be named "Unknown"). */}
                        {!!(unit.name || unit.musym) && (
                        <div style={{ color: '#1a1a1a', fontSize: 13, fontWeight: 600, marginBottom: 2 }}>
                          {unit.name || unit.musym}
                        </div>
                        )}
                        <div style={{ display: 'flex', gap: 12 }}>
                          <span style={{ color: '#999', fontSize: 12 }}>{soilUnitRatingText(unit, soilData.rating_label)}</span>
                          {unit.drainage_class && <span style={{ color: '#999', fontSize: 12 }}>{unit.drainage_class}</span>}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* Ground Truth — USDA NASS county yields, cash rent, state
                  landvalue. Same gating surface as Soil & Land Data above:
                  the page-level role gate decides who reaches this modal at
                  all (ALLOWED_ROLES on /listings + /access). The panel
                  itself self-hides when the tract has no resolved
                  state/county or no NASS data exists. */}
              {selectedSale.tractId && (
                <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid #eee' }}>
                  <GroundTruthPanel tractId={selectedSale.tractId} theme="light" />
                </div>
              )}

              {/* NDVI — Sentinel-2 vegetation history. Self-hides when
                  no observations have been ingested yet for this tract. */}
              {selectedSale.tractId && (
                <div style={{ marginTop: 16 }}>
                  <NdviPanel tractId={selectedSale.tractId} theme="light" />
                </div>
              )}
            </div>

            {/* View 3D Terrain */}
            {selectedSale.polygonCoordinates && selectedSale.polygonCoordinates.length > 2 ? (
              <button
                className="sale-modal-action-btn"
                style={{ backgroundColor: '#F58CDE', color: '#0a0a0a', marginBottom: '8px' }}
                onClick={() => setShow3DViewer(true)}
              >
                🏔 View 3D Terrain
              </button>
            ) : (
              <div style={{ textAlign: 'center', padding: '12px 20px', color: '#999', fontSize: 13, fontStyle: 'italic' }}>
                No map boundaries available
              </div>
            )}

            {/* View Listing */}
            {selectedSale.listingId && (
              portalMode && onViewListing ? (
                <button
                  className="sale-modal-action-btn"
                  style={{ marginBottom: '8px' }}
                  onClick={() => {
                    onViewListing(selectedSale.listingId!)
                    setSelectedSale(null)
                  }}
                >
                  {(selectedSale.listingType || '').toLowerCase() === 'private_treaty' ? 'View Listing' : 'View Auction'} →
                </button>
              ) : (
                <a
                  href={`/access?listing=${encodeURIComponent(selectedSale.listingId)}`}
                  className="sale-modal-action-btn"
                  style={{ textDecoration: 'none', marginBottom: '8px' }}
                >
                  {(selectedSale.listingType || '').toLowerCase() === 'private_treaty' ? 'View Listing' : 'View Auction'} →
                </a>
              )
            )}

            {/* View Details (external link to source) */}
            {selectedSale.companyName && selectedSale.sourceUrl && (
              <button
                className="sale-modal-action-btn"
                style={{
                  backgroundColor: 'transparent',
                  color: '#F58CDE',
                  border: '1px solid #F58CDE',
                  marginBottom: '8px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
                onClick={() => window.open(selectedSale.sourceUrl!, '_blank')}
              >
                View Auction
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                  <polyline points="15 3 21 3 21 9" />
                  <line x1="10" y1="14" x2="21" y2="3" />
                </svg>
              </button>
            )}

            {/* Add to Report */}
            <button
              className="sale-modal-action-btn"
              style={{
                backgroundColor: selectedIds.has(selectedSale.id) ? 'rgba(233,30,140,0.08)' : 'rgba(0,0,0,0.05)',
                color: selectedIds.has(selectedSale.id) ? '#F58CDE' : '#333',
                border: selectedIds.has(selectedSale.id) ? '1px solid #F58CDE' : '1px solid rgba(0,0,0,0.15)',
                marginBottom: '16px',
              }}
              onClick={() => {
                toggleSelection(selectedSale)
                setSelectedSale(null)
              }}
            >
              {selectedIds.has(selectedSale.id) ? '− Remove from Report' : '+ Add to Report'}
            </button>
            {/* Owner 12/1: no × on a popup — text-only Cancel at the very bottom. */}
            <PopupCancel tone="light" onClick={() => setSelectedSale(null)} testId="sale-modal-cancel" style={{ marginTop: -8, marginBottom: 8 }} />
          </div>
        </div>
      )}

      {/* 3D Terrain Viewer */}
      <Tract3DModal
        tractId={selectedSale?.tractId || selectedSale?.id || ''}
        tractName={`${selectedSale?.county || ''}, ${selectedSale?.state || ''}`}
        isOpen={show3DViewer}
        onClose={() => setShow3DViewer(false)}
      />
    </div>
  )
}

// Polygon centroid + (unsigned) area in degree². Used to dedupe
// Regrid tile-clipped parcels into one label per parcel: we group
// the clipped pieces by ll_uuid, compute (centroid, area) for each
// piece, then take the area-weighted average of the centroids to
// get the parcel's "true" centroid even when it spans tiles.
// Formula is the standard shoelace-based polygon centroid — handles
// arbitrary convex/concave shapes correctly.
function _polygonCentroidAndArea(geom: any): { centroid: [number, number]; area: number } {
  if (!geom) return { centroid: [0, 0], area: 0 }
  if (geom.type === 'Polygon') {
    const ring = geom.coordinates?.[0]
    if (!ring || ring.length < 4) return { centroid: [0, 0], area: 0 }
    return _ringCentroidAndArea(ring)
  }
  if (geom.type === 'MultiPolygon') {
    let totalA = 0, sx = 0, sy = 0
    for (const poly of geom.coordinates || []) {
      const ring = poly?.[0]
      if (!ring || ring.length < 4) continue
      const { centroid, area } = _ringCentroidAndArea(ring)
      if (area > 0) {
        sx += centroid[0] * area
        sy += centroid[1] * area
        totalA += area
      }
    }
    if (totalA <= 0) return { centroid: [0, 0], area: 0 }
    return { centroid: [sx / totalA, sy / totalA], area: totalA }
  }
  return { centroid: [0, 0], area: 0 }
}

function _ringCentroidAndArea(ring: number[][]): { centroid: [number, number]; area: number } {
  let A = 0, cx = 0, cy = 0
  // Iterate vertex pairs around the ring. Assumes first == last (typical
  // closed GeoJSON); if not, the last-to-first segment is still
  // accounted for by the modulo on the index.
  const n = ring.length - 1
  for (let i = 0; i < n; i++) {
    const [x0, y0] = ring[i]
    const [x1, y1] = ring[i + 1]
    const cross = x0 * y1 - x1 * y0
    A += cross
    cx += (x0 + x1) * cross
    cy += (y0 + y1) * cross
  }
  A /= 2
  if (Math.abs(A) < 1e-15) {
    // Degenerate ring — fall back to the first vertex so we at least
    // emit a sensible label position.
    return { centroid: [ring[0][0], ring[0][1]], area: 0 }
  }
  return { centroid: [cx / (6 * A), cy / (6 * A)], area: Math.abs(A) }
}
