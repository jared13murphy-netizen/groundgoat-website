'use client'

import { homeStateCode } from '@/lib/homeState'
import { pickDotsToAdd, addAllLabel, reportRoom, REPORT_MAX } from '@/lib/addAllLimit'
import AddToCalendarButton from '@/components/AddToCalendarButton'
import { useState, useEffect, useMemo, useRef, Suspense } from 'react'
import { whoAmIOutcome, whoAmIWaitMs } from '@/lib/signinRoute'
import { useRouter, useSearchParams } from 'next/navigation'
import dynamic from 'next/dynamic'
import Image from 'next/image'
import Link from 'next/link'
import { AnimatePresence, motion } from 'framer-motion'
import { Loader2, BarChart3, ArrowLeft, X, Bookmark } from 'lucide-react'
import fetchWithAuth from '@/lib/fetchWithAuth'
import liveEvents from '@/lib/liveEvents'
import { SHOW_PRIVATE_TREATY } from '@/lib/featureFlags'
import { toRings as toTractRings, ringsToGeometry } from '@/lib/polygonRings'
import { getDistanceToCounty, getCountyCoordinates } from '@/data/countyCoordinates'
import PortalNavBar from '@/components/portal/PortalNavBar'
import { keepPageAtTop } from '@/lib/keepPageAtTop'
import PortalKPICards from '@/components/portal/PortalKPICards'
import PortalListPanel from '@/components/portal/PortalListPanel'
import PortalAnalyticsPanel from '@/components/portal/PortalAnalyticsPanel'
import PortalListingDetail from '@/components/portal/PortalListingDetail'
import PortalTractDetail, { TractDetailActionBar, TractMediaSlot, tractHasMedia } from '@/components/portal/PortalTractDetail'
import { guardReport } from '@/lib/reportGate'
import { decodeArea } from '@/lib/shareLink'
import PortalComparablesReportPanel from '@/components/portal/PortalComparablesReportPanel'
import PortalReportPanel from '@/components/portal/PortalReportPanel'
import { buildParcelReportRow } from '@/lib/parcelReportRow'
import { findServerFigures, fromServerFigures } from '@/lib/parcelFigures'
import { getSavedReport } from '@/lib/configurableMapping'
import { rebuildSavedReportRows } from '@/lib/savedReportRows'
import MapChatPanel from '@/components/portal/MapChatPanel'
import PortalWatchlistPanel from '@/components/portal/PortalWatchlistPanel'
import type { TractSaleData } from '@/components/portal/PortalTractDetail'
import type { OwnerParcelsResponse } from '@/components/map/exploreMapTypes'
import { isAllowedForExplore, isAppOnlySubscriber, getAllowedStates, formatStateList } from '@/lib/stateAccess'
import { countyFilterMatches } from '@/lib/countyFilter'
import { useRightPanelInset } from '@/lib/useRightPanelInset'
import { parseFocusParams } from '@/lib/focusTarget'
import { mayLeavePage } from '@/lib/signedOut'
import { createPageReporter, whoReason } from '@/lib/pageOutcome'
import { safeStorage } from '@/lib/safeStorage'

const ExploreMap = dynamic(() => import('@/components/map/ExploreMap'), { ssr: false })
const Tract3DModal = dynamic(() => import('@/components/Tract3DModal'), { ssr: false })

// The My Maps panel ships to everyone (owner 10/8). The flag that hid it on
// production existed only while Configurable Mapping was sandbox-only; keeping
// it would mean the feature is live but unreachable, since My Maps, Quick Draw
// and New Map Project all live in this panel.
const UTILITIES_NAV_ENABLED = true

const LISTINGS_PAGE_SIZE = 40
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

type TabType = 'map' | 'auctions' | 'private_treaty' | 'results'

interface User {
  id: string
  email: string
  first_name: string
  last_name: string
  account_type: string
  home_county?: string
  home_state?: string
  can_use_goat_search?: boolean
  // Premium_state gate (owner 2026-09-15, item 18): 2-letter state
  // abbrevs this account is subscribed to, or null for staff/firms
  // (unlimited — see @/lib/stateAccess). See isAllowedForExplore for
  // the gate that decides who reaches this page at all.
  allowed_states?: string[] | null
  can_use_reports?: boolean
  can_use_web_map?: boolean
}

interface Listing {
  id: string
  county: string
  state: string
  total_acres: number
  listing_type: string
  status: string
  auction_datetime?: string
  auction_date?: string
  auction_time?: string
  primary_image_url?: string
  asking_price?: number
  sale_price?: number
  price_per_acre?: number
  company?: { id: string; name: string }
  company_name?: string
  tract_count?: number
  tracts?: { id: string; township?: string; total_acres?: number }[]
  created_at?: string
  _distance?: number
  watch_count?: number
}

interface AnalyticsData {
  total_listings: number
  total_acres_sold: number
  total_sale_amount: number
}

function AccessPortalPageInner() {
  const router = useRouter()
  // iPad: never leave the one-screen Map page shifted (top menu out of view).
  useEffect(() => keepPageAtTop(), [])
  const searchParams = useSearchParams()
  const [user, setUser] = useState<User | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<TabType>('map')
  const activeTabRef = useRef<TabType>('map')
  activeTabRef.current = activeTab
  const [showListPanel, setShowListPanel] = useState(false)
  const [showAnalyticsPanel, setShowAnalyticsPanel] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)
  const [filterCount, setFilterCount] = useState(0)
  const [activeFilters, setActiveFilters] = useState<{ stateFilter: string; countyFilters: string[] }>({ stateFilter: '', countyFilters: [] })
  const [listings, setListings] = useState<Listing[]>([])
  const [listingsLoading, setListingsLoading] = useState(false)
  // Paged Auctions / Results / Private Treaty lists (owner: no cap, lazy-load
  // on scroll). Total comes from the API's X-Total-Count header.
  const activeFiltersRef = useRef(activeFilters)
  activeFiltersRef.current = activeFilters
  const [listingsTotal, setListingsTotal] = useState<number | null>(null)
  const [listingsHasMore, setListingsHasMore] = useState(false)
  const [listingsLoadingMore, setListingsLoadingMore] = useState(false)
  const [listingsSearching, setListingsSearching] = useState(false)
  const listingsQueryRef = useRef('')
  const listingsGenRef = useRef(0) // bumps on every fresh load; stale responses are dropped
  const listingsPagingRef = useRef<{ tab: TabType; filters: { stateFilter: string; countyFilters: string[] }; q: string; offset: number; hasMore: boolean; loadingMore: boolean }>(
    { tab: 'auctions', filters: { stateFilter: '', countyFilters: [] }, q: '', offset: 0, hasMore: false, loadingMore: false },
  )
  const listingsSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [analyticsData, setAnalyticsData] = useState<AnalyticsData | null>(null)
  const [analyticsLoading, setAnalyticsLoading] = useState(false)
  const [mapListingId, setMapListingId] = useState<string | null>(null)
  const [selectedTract, setSelectedTract] = useState<TractSaleData | null>(null)
  // Owner 11/22: a tapped report card -> the map flies there and opens it.
  const [focusReportRow, setFocusReportRow] = useState<{ row: TractSaleData; nonce: number } | null>(null)
  const [neighborParcels, setNeighborParcels] = useState<any[] | null>(null)
  const [neighborsLoading, setNeighborsLoading] = useState(false)
  // Report state
  const [reportIds, setReportIds] = useState<Set<string>>(new Set())
  const [reportTracts, setReportTracts] = useState<TractSaleData[]>([])
  const [watchlistIds, setWatchlistIds] = useState<Set<string>>(new Set())
  const [watchlistListings, setWatchlistListings] = useState<Listing[]>([])
  const [showWatchlistPanel, setShowWatchlistPanel] = useState(false)
  const [watchlistLoading, setWatchlistLoading] = useState(false)
  const watchTogglePendingRef = useRef<Set<string>>(new Set())
  // Map zoom state
  const [zoomToLocation, setZoomToLocation] = useState<{ lat: number; lng: number; zoom: number } | null>(null)
  // Polygon-bounds zoom: fired when the user picks a listing or a
  // specific tract from the slide-out pane. ExploreMap fits the map
  // to these coords. `nonce` lets the same polygon retrigger if the
  // user clicks it again.
  // `coords` is a single flat ring OR a list of rings (multi-piece tract) —
  // see toRings in @/lib/polygonRings. ExploreMap normalizes either shape.
  const [zoomToBoundsSignal, setZoomToBoundsSignal] = useState<{ coords: [number, number][] | [number, number][][]; nonce: number } | null>(null)
  // Shared-link pin/area (from /go — Quick Draw or Set Pin share). At most
  // one of these is set at a time (a share link is either a pin or an
  // area, never both — see shareLink.ts's buildGoLink). [lng, lat] ring,
  // same convention as everything else that feeds ExploreMap's map layers.
  const [sharedPin, setSharedPin] = useState<{ lat: number; lng: number } | null>(null)
  const [sharedArea, setSharedArea] = useState<[number, number][] | null>(null)
  // Most-recently-clicked tract polygon. Force-rendered on the map even
  // if the tract's status would otherwise be filtered out by the
  // current view (e.g. a sold tract inside an upcoming-auction listing).
  // Same single-ring-or-list-of-rings shape as zoomToBoundsSignal.coords.
  const [pinnedTractPolygon, setPinnedTractPolygon] = useState<{ id: string; coords: [number, number][] | [number, number][][] } | null>(null)
  // Listing meta (county + state) captured when PortalListingDetail
  // finishes its async fetch — used to render the "<County> County,
  // <ST>" subtitle in the slide-out pane header. Cleared whenever
  // mapListingId changes so the subtitle doesn't stale on the next
  // listing's load.
  const [mapListingMeta, setMapListingMeta] = useState<{ county: string; state: string } | null>(null)
  useEffect(() => { setMapListingMeta(null) }, [mapListingId])
  // Premium_state gate (owner 2026-09-15, item 18): null = unlimited
  // (staff/firms), a non-empty array = the states this account may see.
  // See @/lib/stateAccess — this is the ONE place allowed_states is read
  // off `user`; every child panel below receives it as a prop.
  const allowedStates = getAllowedStates(user)
  // /go's out-of-plan redirect (see app/go/page.tsx): a shared pin outside
  // the user's subscribed state(s) lands here with ?outOfPlan=1 instead of
  // focusLat/focusLng — the map falls back to its normal homeState
  // centering (below) and this shows a one-time toast explaining why the
  // shared spot didn't appear. Fires once, same ref pattern as the focus
  // effect above.
  const [outOfPlanToast, setOutOfPlanToast] = useState(false)
  const outOfPlanHandledRef = useRef(false)
  useEffect(() => {
    if (outOfPlanHandledRef.current || !user) return
    if (searchParams.get('outOfPlan') !== '1') return
    outOfPlanHandledRef.current = true
    setOutOfPlanToast(true)
    setTimeout(() => setOutOfPlanToast(false), 6000)
  }, [user, searchParams])
  // Deep-link focus: when the Explore map is opened with
  // ?focusLat=&focusLng=&focusZoom= (e.g. the "View on Map" button on
  // the staging screen), zoom there once the map is mounted. Fires a
  // single time so panning away doesn't get yanked back.
  const focusHandledRef = useRef(false)
  useEffect(() => {
    if (focusHandledRef.current || !user) return
    const focus = parseFocusParams((k) => searchParams.get(k))
    if (!focus) return
    focusHandledRef.current = true
    // Set the target and KEEP it until the map says it flew there
    // (onZoomToLocationDone below). The old 10 s auto-clear dropped the
    // target whenever the map's first load took longer (lib/focusTarget).
    setZoomToLocation(focus)

    // /go share-link extras (Quick Draw or Set Pin) — at most one of these
    // is present. `area` wins if a link somehow carried both, matching
    // buildGoLink's own precedence. Neither ever clears itself: unlike the
    // camera fly-to, the pin/area is the whole point of a shared link and
    // should stay on the map until the user does something that would
    // naturally replace it (there's no such action here yet).
    const areaParam = searchParams.get('area')
    if (areaParam) {
      try {
        // shareLink's wire format is [lat, lng] pairs (Google polyline
        // convention); ExploreMap's ring convention is [lng, lat].
        const ring = decodeArea(areaParam).map(([plat, plng]) => [plng, plat] as [number, number])
        if (ring.length >= 3) setSharedArea(ring)
      } catch {
        // Malformed/truncated area param (e.g. a link cut short by a
        // messaging app) — fail quietly and just show the pin/camera zoom.
      }
    } else if (searchParams.get('pin') === '1') {
      setSharedPin({ lat: focus.lat, lng: focus.lng })
    }
  }, [user, searchParams])
  const zoomToFirstTractWithBoundary = (listing: any) => {
    // Also capture county/state for the pane header subtitle.
    if (listing?.county || listing?.state) {
      setMapListingMeta({ county: listing.county || '', state: listing.state || '' })
    }
    // Ring-shape-agnostic: a tract has a boundary if polygon_coordinates
    // normalizes (single ring OR multi-ring list) to >=1 ring with >=3
    // points. A raw `.length >= 3` on the outer array wrongly rejected
    // multi-ring tracts (2 rings < 3 → skipped, map never zooms there).
    const tract = (listing?.tracts || []).find((t: any) =>
      toTractRings(t?.polygon_coordinates).some((r) => r.length >= 3)
    )
    if (tract) {
      setZoomToBoundsSignal({ coords: tract.polygon_coordinates, nonce: Date.now() })
      setPinnedTractPolygon({ id: tract.id, coords: tract.polygon_coordinates })
    }
  }
  const zoomToTractBoundary = (tract: any) => {
    const coords =
      tract?.polygonCoordinates ?? tract?.polygon_coordinates
    // Same ring-shape-agnostic check as zoomToFirstTractWithBoundary above.
    if (toTractRings(coords).some((r) => r.length >= 3)) {
      setZoomToBoundsSignal({ coords, nonce: Date.now() })
      const tractId = tract?.tractId ?? tract?.id
      if (tractId) {
        setPinnedTractPolygon({ id: tractId, coords })
      }
    }
  }
  // AI chat → map filter pipeline (admin only, see render below)
  const [chatAppliedFilters, setChatAppliedFilters] = useState<{ filters: any; clearUnspecified?: boolean; preserveCamera?: boolean; searchId?: string; nonce: number } | null>(null)
  // AUDIT FIX (2026-07-10): tracks whether the map's CURRENTLY active
  // filters came from a chat map-filter search and haven't since been
  // overridden by a manual Filter Panel apply. Lives here (not inside
  // MapChatPanel) because this is the one place that sees BOTH apply
  // paths — chat via handleChatApplyFilters below, manual via
  // handleFiltersApplied (ExploreMap's onFiltersApplied callback,
  // fired by both its applyFilters() and resetFilters()). A ref inside
  // MapChatPanel can't see the manual path at all, which was the root
  // cause of a ship-blocker: an analytics/out-of-scope chat answer was
  // silently wiping filters the user had just set by hand in the panel.
  const chatFiltersActiveRef = useRef(false)
  const handleChatApplyFilters = (filters: Record<string, any>, clearUnspecified: boolean, preserveCamera = false, searchId?: string) => {
    setChatAppliedFilters({ filters, clearUnspecified, preserveCamera, searchId, nonce: Date.now() })
    // Empty filters here means a chat-side "Clear search" — nothing
    // chat-sourced is left active. Non-empty means a real map-filter
    // search just took ownership of the map's filter state.
    chatFiltersActiveRef.current = Object.keys(filters).length > 0
  }
  // Called when a Goat Search response is an ANALYTICS or OUT-OF-SCOPE
  // answer (a report panel, not a map-filter result). That panel must
  // never sit on top of a PREVIOUS chat search's stale bubbles/pins —
  // but if the user has manually applied filters since (or the active
  // filters were never chat-sourced to begin with), those are the
  // user's own and must be left alone. Only reset when this search's
  // own chat filters are still the thing driving the map.
  //
  // LIGHTWEIGHT RESET (audit fix 2026-07-10): do NOT reuse the chat
  // wide-bbox pipeline (onApplyFilters({}, true) → applyExternalFilters)
  // here — that fires a continental-US /api/map/tracts fetch + a
  // nationwide durable-dots refetch + a camera fitBounds SNAP, all
  // behind the report panel, so the map visibly jumps to a different
  // pan/zoom the instant an analytics answer opens. Bumping
  // resetFiltersSignal instead reuses ExploreMap's existing
  // current-viewport-only reset (used today when leaving Comparables
  // mode): filters go back to INITIAL_FILTERS and the normal
  // viewport cell-loader repaints — no wide fetch, no camera move.
  const handleChatReportResult = () => {
    if (chatFiltersActiveRef.current) {
      setResetFiltersSignal(prev => prev + 1)
      chatFiltersActiveRef.current = false
      // The reset above just reverted the map to its unfiltered default,
      // so the active-search bubble must drop with it — otherwise it
      // keeps showing the old query text over a map it no longer
      // describes. Only inside this branch: an owner-parcels search
      // (chatFiltersActiveRef stays false) leaves its blue dots on the
      // map through an analytics answer, so its bubble must survive too
      // or the dots become unclearable.
      setActiveSearchQuery(null)
    }
  }
  // Bumped on every Goat Search submit — kicks off the map's loading
  // animation BEFORE the chat-filter response comes back, so the user
  // sees feedback immediately instead of staring at the still map for
  // ~1-2s while Claude runs.
  const [chatSearchStartSignal, setChatSearchStartSignal] = useState(0)
  const handleChatSearchStart = () => setChatSearchStartSignal(Date.now())
  // Mirror end-signal — ExploreMap stops the loading animation when this
  // changes. Needed because analytics responses don't apply filters,
  // so the map's own wide-bbox completion path never fires.
  const [chatSearchEndSignal, setChatSearchEndSignal] = useState(0)
  const handleChatSearchEnd = () => setChatSearchEndSignal(Date.now())
  // Once per Goat Search, when it is completely over (12/19 incident fix):
  // tells the map whether the answer replaced what it shows, so downloads
  // of an earlier search that were stopped when this one started can be
  // run again if it did not. A counter, not Date.now(), so two searches in
  // the same millisecond can never collapse into one signal.
  const [chatSearchSettled, setChatSearchSettled] = useState<{ nonce: number; tookOverMap: boolean } | null>(null)
  const handleChatSearchSettled = (tookOverMap: boolean) =>
    setChatSearchSettled(prev => ({ nonce: (prev?.nonce ?? 0) + 1, tookOverMap }))
  // Surfaces a settled-but-unhelpful outcome from the post-chat-search
  // wide-bbox tract fetch — either zero matches ('info') or the fetch
  // itself failing ('err') — by this point the user already saw a
  // "Filters applied" toast from the chat-filter call succeeding, so
  // without this the map silently never updates and looks broken with
  // no explanation.
  const [chatMapError, setChatMapError] = useState<{ message: string; nonce: number; kind: 'info' | 'err' } | null>(null)
  const handleChatSearchError = (message: string, kind: 'info' | 'err' = 'err') =>
    setChatMapError({ message, nonce: Date.now(), kind })
  // Owner "show on map" chat search: renders the owner's parcels as
  // dots + zooms to them. `nonce` lets the same owner retrigger a
  // fitBounds if searched twice in a row.
  const [ownerParcelsResult, setOwnerParcelsResult] = useState<{
    data: OwnerParcelsResponse
    reply: string
    searchId?: string
    nonce: number
  } | null>(null)
  // Where the person asked from ([lng, lat]) — Add All keeps the closest parcels to it.
  const [ownerAnchor, setOwnerAnchor] = useState<[number, number] | null>(null)
  const handleOwnerParcels = (data: OwnerParcelsResponse, reply: string, anchor: [number, number] | null = null, searchId?: string) => {
    setOwnerAnchor(anchor)
    setOwnerParcelsResult({ data, reply, searchId, nonce: Date.now() })
  }
  // Owner 11/2: "Add All to Report" after Show Owned Ground — every dot
  // becomes a report row through the SAME builder the drag/one-by-one
  // path uses (one data path, owner 10/13), four at a time, then the
  // report slide-out opens.
  const [addingAllOwned, setAddingAllOwned] = useState<{ done: number; total: number } | null>(null)
  const addAllOwnedToReport = async () => {
    // At most ADD_ALL_LIMIT parcels, closest to the parcel the person asked
    // from (owner 11/29 — 2,810 lookups closed the app). See lib/addAllLimit.
    const dots = pickDotsToAdd(ownerParcelsResult?.data?.dots, ownerAnchor, reportRoom(reportIds.size))
    if (!dots.length || addingAllOwned) return
    // Basic: the button shows, but opens the upgrade screen (owner 11/30).
    if (!guardReport(user)) return
    setAddingAllOwned({ done: 0, total: dots.length })
    const queue = [...dots]
    const added: TractSaleData[] = []
    const worker = async () => {
      for (;;) {
        const d = queue.shift()
        if (!d) return
        try {
          const row = await buildParcelReportRow({ ll_uuid: null, lat: d.lat, lng: d.lng, tileProps: null })
          if (row) added.push(row as TractSaleData)
        } catch { /* skip that one */ }
        setAddingAllOwned(prev => prev ? { ...prev, done: prev.done + 1 } : prev)
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()])
    setReportIds(prev => { const next = new Set(prev); added.forEach(r => next.add(r.id)); return next })
    setReportTracts(prev => {
      const have = new Set(prev.map(t => t.id))
      return [...prev, ...added.filter(r => !have.has(r.id))].slice(0, REPORT_MAX)
    })
    setAddingAllOwned(null)
    if (added.length) setShowMainReportPanel(true)
  }
  // "Show Owned Ground" (owner spec 2026-08-18) — the parcel panel's
  // button. Deterministic REST call (no LLM), then the result flows into
  // the exact same owner-dots pipeline a Goat Search owner lookup uses.
  // Zero-match never touches the map (same rule as the chat path).
  const handleShowOwnedGround = async (ownerName: string, state?: string | null, county?: string | null, lat?: number | null, lng?: number | null) => {
    try {
      const qs = new URLSearchParams({ owner_name: ownerName })
      if (state) qs.set('state_abbr', state)
      if (county) qs.set('county_name', county)
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        qs.set('lat', String(lat))
        qs.set('lng', String(lng))
      }
      const res = await fetchWithAuth(`${API_URL}/api/parcels/owned-by?${qs.toString()}`)
      if (!res.ok) return
      const body = await res.json()
      const orp = body?.owner_parcels_response
      if (orp?.dots?.length) {
        handleOwnerParcels(orp as OwnerParcelsResponse, body?.reply || `Land owned by ${ownerName}`,
          Number.isFinite(lat) && Number.isFinite(lng) ? [lng as number, lat as number] : null)
        // The active-search bubble is the ONLY way out of owner-search
        // mode (its X calls clearActiveSearch). The chat path sets it via
        // onSearchQueryStart; this button path must too, or the user is
        // stuck with owner dots and no way back (owner 2026-08-18).
        setActiveSearchQuery(`Land owned by ${ownerName}`)
      }
    } catch {/* button is best-effort; map stays as-is on failure */}
  }
  // Active Goat Search bubble (designer spec 2026-07-24) — replaces the
  // old owner chip (ExploreMap.tsx) and MapChatPanel's own "Clear search"
  // pill with one unified bubble. Set ONLY from MapChatPanel's
  // onSearchQueryStart, which itself only fires for the two branches of
  // submit() that actually change the map (owner_parcels_response and a
  // non-empty applied_filters) — never for analytics/out-of-scope/error,
  // which leave no map state for the bubble's X to clear.
  const [activeSearchQuery, setActiveSearchQuery] = useState<string | null>(null)
  // Utilities panel "Goat Search" tile (2026-09-08): bumped to open +
  // focus MapChatPanel's pill, which lives as a sibling of ExploreMap so
  // it can't be reached directly from inside the map component.
  const [goatSearchOpenSignal, setGoatSearchOpenSignal] = useState(0)
  // Utilities nav-bar item (owner ruling 2026-09-08: moved out of a
  // floating map button into PortalNavBar, next to Watchlist). The panel
  // state itself still lives inside ExploreMap — this is only the
  // toggle-in signal + the active-state mirrored back out for styling.
  const [utilitiesToggleSignal, setUtilitiesToggleSignal] = useState(0)
  // Mailings (owner 12/4): the top-bar button bumps this; the map shows the
  // panel. `?mailing=<id>` is the return from the card page.
  const [mailingsOpenSignal, setMailingsOpenSignal] = useState(0)
  const mailingsResumeId = searchParams.get('mailing')
  const [mailingsActive, setMailingsActive] = useState(false)
  const [utilitiesActive, setUtilitiesActive] = useState(false)
  // Map It is editing a tract: the Goat Search dock hides (owner 10/30).
  const [mappingActive, setMappingActive] = useState(false)
  // Map It on an auction tract (owner 11/5): the tract panel asks the map
  // to open its editor on the tract boundary; the map reports the access.
  const [mapItAccess, setMapItAccess] = useState(false)
  const [mapItTractRequest, setMapItTractRequest] = useState<{
    key: string; geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon; name: string; state: string | null
    tractId: string | null; statedAcres: number | null
  } | null>(null)
  // Bubble's X button: clears the bubble AND resets the map's
  // chat-applied filters. handleChatApplyFilters({}, true) bumps
  // chatAppliedFilters' nonce, which ExploreMap's applyExternalFilters
  // effect reacts to — that effect already calls clearOwnerParcels() and
  // resets filters to INITIAL_FILTERS, which (with the owner-search
  // display gate in ExploreMap) also restores every tract-pin/parcel-dot
  // layer an owner search had hidden.
  // preserveCamera: clear the search but leave the camera alone. The
  // bubble's X keeps the default (false); Find Comps passes true.
  const clearActiveSearch = (preserveCamera = false) => {
    setActiveSearchQuery(null)
    handleChatApplyFilters({}, true, preserveCamera)
  }
  // Comparables mode
  const [resetFiltersSignal, setResetFiltersSignal] = useState(0)
  const [subjectTractId, setSubjectTractId] = useState<string | null>(null)
  // Parcel-subject comp mode (owner 10/2): a Regrid parcel instead of a
  // tract is the subject. The map has no subject tract, so it shows the
  // sold comps in the bbox around the parcel.
  const [subjectParcel, setSubjectParcel] = useState<{ ll_uuid: string; county: string; state: string; lat: number | null; lng: number | null; saved_id?: string } | null>(null)
  // True in either comp mode. ExploreMap keys comp mode off `subjectTractId`,
  // so a parcel subject hands it a non-tract sentinel (never a real tract id).
  const compModeOn = Boolean(subjectTractId || subjectParcel)
  // Result bar stays over the visible map, off a right-docked panel's buttons (owner 11/17).
  const rightInset = useRightPanelInset()
  const addAllOwnedLabel = addAllLabel(ownerParcelsResult?.data?.dots?.length || 0, addingAllOwned, reportRoom(reportIds.size))
  const canAddAllOwned = !!ownerParcelsResult?.data?.dots?.length && !compModeOn
  const [subjectTractLocation, setSubjectTractLocation] = useState<{ lat: number; lng: number } | null>(null)
  const [comparablesSubjectInfo, setComparablesSubjectInfo] = useState<any>(null)
  const [showComparablesReportPanel, setShowComparablesReportPanel] = useState(false)
  const [showMainReportPanel, setShowMainReportPanel] = useState(false)
  // 3D viewer state
  const [showReportPanel, setShowReportPanel] = useState(false)
  const [show3DViewer, setShow3DViewer] = useState(false)
  const [viewer3DTractId, setViewer3DTractId] = useState('')
  const [viewer3DTractName, setViewer3DTractName] = useState('')

  // Auth check
  const authCheckLive = useRef(true)
  // What this page ended up showing, told to our server (lib/pageOutcome,
  // 12/23). Observation only: it decides nothing in checkAuth.
  const pageReport = useMemo(() => createPageReporter('access', API_URL), [])
  useEffect(() => {
    authCheckLive.current = true
    pageReport.begin()
    checkAuth()
    return () => { authCheckLive.current = false; pageReport.stop() }
  }, [])

  // Fetch analytics for home county on load + watchlist. The county
  // analytics endpoint is admin-only on the server, so only ask for it as
  // staff — every other user got a 403 in the console on every portal
  // load (owner 9/16: no console errors allowed).
  useEffect(() => {
    if (user) {
      if (user.home_county && user.home_state && user.account_type === 'groundgoat_admin') {
        fetchAnalytics(user.home_county, homeStateCode(user.home_state) || user.home_state)
      }
      fetchWatchlist()
    }
  }, [user])

  // Live updates (owner 9/13, item 13): a watch/unwatch anywhere — phone,
  // another browser, another person — moves the card's "x watching" here
  // the moment it happens. When it was my own account on another device,
  // the bookmark flips too (unless a click here is still in flight).
  useEffect(() => {
    if (!user) return
    liveEvents.connect()
    const off = liveEvents.on('watch_count_changed', (data: any) => {
      const id = String(data.listing_id)
      const count = Math.max(0, Number(data.watch_count) || 0)
      const mine = String(data.user_id) === String(user.id)
      const inFlight = watchTogglePendingRef.current.has(id)
      setListings(prev => prev.map(l => (l.id === id ? { ...l, watch_count: count } : l)))
      setWatchlistListings(prev => prev.map(l => (l.id === id ? { ...l, watch_count: count } : l)))
      if (mine && !inFlight) {
        setWatchlistIds(prev => {
          const next = new Set(prev)
          data.watched ? next.add(id) : next.delete(id)
          return next
        })
        fetchWatchlist() // pulls the full listing row into the watchlist panel
      }
    })
    // A dropped connection can miss events: when it comes back, reload the
    // open tab's list so every count is exact again.
    let wasConnected = liveEvents.isConnected
    const offConn = liveEvents.on('connection_status', ({ connected }: { connected: boolean }) => {
      if (connected && !wasConnected) fetchListings(activeTabRef.current)
      wasConnected = connected
    })
    const onVisible = () => { if (document.visibilityState === 'visible') liveEvents.connect() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { off(); offConn(); document.removeEventListener('visibilitychange', onVisible); liveEvents.disconnect() }
  }, [user])

  const checkAuth = async () => {
    let meStatus: number | null = null // for the page report only
    try {
      const token = safeStorage.get('auth_token')
      if (!token) {
        // A deep link (an old /listings/... link, an email, a staff "View
        // Listing") goes through sign-in and comes back here; a bare /access
        // still goes home as before.
        if (searchParams.get('listing') || searchParams.get('comparablesTractId')) {
          pageReport.report('to_signin', 'no sign-in on this browser, a link to one listing', { left: true })
          router.replace(`/signin?redirect=${encodeURIComponent(`/access?${searchParams.toString()}`)}`)
        } else {
          pageReport.report('to_home', 'no sign-in on this browser', { left: true })
          router.replace('/')
        }
        return
      }

      // Only our server saying "not signed in" sends anyone away (12/23). No
      // answer at all (a network that blocks us, a dropped connection) or a
      // failure on our side is not "signed out": the page keeps its loading
      // state and asks again by itself until it gets a real answer.
      let response: Response | null = null
      for (let attempt = 0; ; attempt++) {
        try { response = await fetchWithAuth(`${API_URL}/api/auth/me`) } catch { response = null }
        meStatus = response ? response.status : null
        const outcome = whoAmIOutcome(response ? response.status : null)
        if (outcome === 'ok') break
        if (outcome === 'signed_out') throw new Error('Not authenticated')
        await new Promise(r => setTimeout(r, whoAmIWaitMs(attempt)))
        if (!authCheckLive.current) return
      }

      const userData = await response!.json()

      // Fail closed: an individual only gets past this gate with the
      // website map AND a non-empty allowed_states array or a nationwide
      // plan (isAllowedForExplore) — a failed /me call above already hits
      // the catch below and redirects home.
      // Owner 10/5: Basic is app-only — no Explore map on the website.
      // /me says so via can_use_web_map (premium/firm/staff). Checked
      // first: the gate below turns Basic away too, but to the home page,
      // and a subscriber belongs on their account page.
      const why = whoReason(meStatus, userData, { map: isAllowedForExplore(userData), appOnly: isAppOnlySubscriber(userData) })
      if (isAppOnlySubscriber(userData)) {
        pageReport.report('to_account', why, { left: true })
        router.replace('/account')
        return
      }
      if (!isAllowedForExplore(userData)) {
        pageReport.report('to_home', why, { left: true })
        router.replace('/')
        return
      }

      setUser(userData)
      pageReport.report('map_shown', why)
    } catch (err) {
      if (mayLeavePage(err)) {
        pageReport.report('to_home', `${whoReason(meStatus)}, our server said not signed in`, { left: true })
        router.replace('/')
      } else {
        pageReport.report('blank_page', `${whoReason(meStatus)}, page error ${(err as any)?.name || 'unknown'}`)
      }
    } finally {
      setAuthLoading(false)
    }
  }

  // Fetches ONE page (LISTINGS_PAGE_SIZE rows) of a tab's list. Auctions and
  // Results filter state / county / search on the server (states=, counties=,
  // q=) so paging stays correct; Private Treaty still filters client-side.
  // `rows` are what survive the client-side filters; `nextOffset` counts the
  // raw rows consumed so the next page never skips or repeats.
  const fetchListingsPage = async (
    tab: TabType,
    filters: { stateFilter: string; countyFilters: string[] },
    q: string,
    offset: number,
  ): Promise<{ rows: Listing[]; nextOffset: number; hasMore: boolean; total: number | null }> => {
    const params = new URLSearchParams({ limit: String(LISTINGS_PAGE_SIZE), offset: String(offset) })
    let url: string
    if (tab === 'private_treaty') {
      params.set('listing_type', 'private_treaty')
      params.set('status', 'listed,live')
      url = `${API_URL}/api/listings?${params}`
    } else {
      if (filters.stateFilter) params.set('states', filters.stateFilter)
      if (filters.countyFilters.length > 0) params.set('counties', filters.countyFilters.join(','))
      if (q.trim()) params.set('q', q.trim())
      if (tab === 'results') params.set('listing_type', 'auction')
      url = `${API_URL}/api/listings/${tab === 'auctions' ? 'upcoming/auctions' : 'recent/results'}?${params}`
    }
    const response = await fetchWithAuth(url)
    if (!response.ok) return { rows: [], nextOffset: offset, hasMore: false, total: null }
    let rows: Listing[] = await response.json()
    const raw = rows.length
    const totalHeader = response.headers.get('X-Total-Count')
    const total = totalHeader !== null && totalHeader !== '' && !isNaN(Number(totalHeader)) ? Number(totalHeader) : null
    const nextOffset = offset + raw
    // Private Treaty has no total header: a full page means there may be more.
    const hasMore = total !== null ? nextOffset < total : raw >= LISTINGS_PAGE_SIZE

    if (tab === 'results') {
      rows = rows.filter((l: Listing) => ['sold', 'no_sale', 'pending'].includes(l.status))
    } else if (tab === 'private_treaty') {
      if (filters.stateFilter) {
        const states = filters.stateFilter.split(',').map(s => s.trim().toUpperCase())
        rows = rows.filter(l => states.includes(l.state?.toUpperCase()))
      }
      if (filters.countyFilters.length > 0) {
        // Goat Search sends "Adams (IL)" / "Adams|IL" when a question pairs
        // counties with different states (owner 11/17) — match county AND state.
        rows = rows.filter(l => countyFilterMatches(filters.countyFilters, l.county, l.state))
      }
    }
    return { rows, nextOffset, hasMore, total }
  }

  // Keep asking for the next page while client-side filtering left this one
  // short (results status filter / Private Treaty state+county), capped.
  const collectListingsPage = async (
    tab: TabType,
    filters: { stateFilter: string; countyFilters: string[] },
    q: string,
    startOffset: number,
    gen: number,
  ) => {
    let offset = startOffset
    let collected: Listing[] = []
    let hasMore = false
    let total: number | null = null
    for (let i = 0; i < 6; i++) {
      const page = await fetchListingsPage(tab, filters, q, offset)
      if (gen !== listingsGenRef.current) break
      collected = collected.concat(page.rows)
      offset = page.nextOffset
      hasMore = page.hasMore
      total = page.total
      if (!hasMore || collected.length >= LISTINGS_PAGE_SIZE) break
    }
    return { rows: collected, nextOffset: offset, hasMore, total }
  }

  const sortByHomeDistance = (rows: Listing[]): Listing[] => {
    if (!(user?.home_state && user?.home_county)) return rows
    return rows
      .map(listing => ({
        ...listing,
        _distance: getDistanceToCounty(homeStateCode(user.home_state) || user.home_state!, user.home_county!, listing.state, listing.county) ?? 999999,
      }))
      .sort((a, b) => (a._distance ?? 999999) - (b._distance ?? 999999))
  }

  // Loads PAGE 0 (replaces the list). `queryOverride` is passed by the search
  // box: it replaces the rows without flashing the full-panel spinner.
  const fetchListings = async (tab: TabType, filtersOverride?: { stateFilter: string; countyFilters: string[] }, queryOverride?: string) => {
    if (tab === 'map') return
    const filters = filtersOverride || activeFiltersRef.current
    const q = queryOverride !== undefined ? queryOverride : listingsQueryRef.current
    const gen = ++listingsGenRef.current
    listingsQueryRef.current = q
    listingsPagingRef.current = { tab, filters, q, offset: 0, hasMore: false, loadingMore: false }
    setListingsLoadingMore(false)
    if (queryOverride !== undefined) setListingsSearching(true)
    else setListingsLoading(true)
    try {
      const page = await collectListingsPage(tab, filters, q, 0, gen)
      if (gen !== listingsGenRef.current) return
      const rows = tab === 'private_treaty' ? sortByHomeDistance(page.rows) : page.rows
      listingsPagingRef.current = { tab, filters, q, offset: page.nextOffset, hasMore: page.hasMore, loadingMore: false }
      setListings(rows)
      setListingsTotal(page.total)
      setListingsHasMore(page.hasMore)
    } catch (err) {
      if (gen !== listingsGenRef.current) return
      console.error('Failed to fetch listings:', err)
    } finally {
      if (gen === listingsGenRef.current) {
        setListingsLoading(false)
        setListingsSearching(false)
      }
    }
  }

  // Appends the next page (called by the list panel's scroll sentinel).
  const loadMoreListings = async () => {
    const paging = listingsPagingRef.current
    if (paging.loadingMore || !paging.hasMore) return
    const gen = listingsGenRef.current
    paging.loadingMore = true
    setListingsLoadingMore(true)
    try {
      const page = await collectListingsPage(paging.tab, paging.filters, paging.q, paging.offset, gen)
      if (gen !== listingsGenRef.current) return
      listingsPagingRef.current = { ...paging, offset: page.nextOffset, hasMore: page.hasMore, loadingMore: false }
      setListings(prev => {
        const seen = new Set(prev.map(l => l.id))
        const merged = prev.concat(page.rows.filter(l => !seen.has(l.id)))
        return paging.tab === 'private_treaty' ? sortByHomeDistance(merged) : merged
      })
      if (page.total !== null) setListingsTotal(page.total)
      setListingsHasMore(page.hasMore)
    } catch (err) {
      if (gen !== listingsGenRef.current) return
      console.error('Failed to load more listings:', err)
      listingsPagingRef.current.loadingMore = false
    } finally {
      if (gen === listingsGenRef.current) setListingsLoadingMore(false)
    }
  }

  // Search box -> server search, debounced 300 ms. A new query resets to page 0.
  const fetchListingsRef = useRef(fetchListings)
  fetchListingsRef.current = fetchListings
  const handleListingsSearchChange = (q: string) => {
    if (listingsSearchTimerRef.current) clearTimeout(listingsSearchTimerRef.current)
    listingsSearchTimerRef.current = setTimeout(() => {
      const tab = activeTabRef.current
      if (tab === 'map' || tab === 'private_treaty') return // PT searches client-side only
      if (q.trim() === listingsQueryRef.current.trim()) return
      fetchListingsRef.current(tab, undefined, q.trim())
    }, 300)
  }

  const fetchWatchlist = async () => {
    setWatchlistLoading(true)
    try {
      const res = await fetchWithAuth(`${API_URL}/api/watchlist`)
      if (res.ok) {
        const data = await res.json()
        // PT hidden 2026-07-20, reversible — guard against a previously-
        // favorited PT listing still showing up client-side.
        const filtered = SHOW_PRIVATE_TREATY
          ? data
          : data.filter((w: any) => w.listing?.listing_type !== 'private_treaty')
        const ids = new Set<string>(filtered.map((w: any) => String(w.listing_id || w.listing?.id)))
        const listings = filtered.map((w: any) => w.listing).filter(Boolean)
        setWatchlistIds(ids)
        setWatchlistListings(listings)
      } else {
        console.error('Watchlist fetch failed:', res.status)
      }
    } catch (err) {
      console.error('Watchlist fetch error:', err)
    } finally {
      setWatchlistLoading(false)
    }
  }

  const handleToggleWatchlist = async (listingId: string) => {
    if (watchTogglePendingRef.current.has(listingId)) return
    watchTogglePendingRef.current.add(listingId)

    const wasWatched = watchlistIds.has(listingId)

    // Optimistic update
    setWatchlistIds(prev => {
      const next = new Set(prev)
      wasWatched ? next.delete(listingId) : next.add(listingId)
      return next
    })
    // Owner 9/13: the card's "x watching" must move the instant the bookmark
    // is tapped, not on the next fetch. Floor at 0; undone below on failure.
    const bumpWatchCount = (delta: number) =>
      setListings(prev => prev.map(l => l.id === listingId
        ? { ...l, watch_count: Math.max(0, (l.watch_count || 0) + delta) }
        : l))
    bumpWatchCount(wasWatched ? -1 : 1)

    try {
      if (wasWatched) {
        const res = await fetchWithAuth(`${API_URL}/api/watchlist/${listingId}`, { method: 'DELETE' })
        if (!res.ok) {
          const errText = await res.text().catch(() => '')
          console.error('Watchlist DELETE failed:', res.status, errText)
          throw new Error('Delete failed')
        }
        setWatchlistListings(prev => prev.filter(l => l.id !== listingId))
      } else {
        const res = await fetchWithAuth(`${API_URL}/api/watchlist`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ listing_id: listingId }),
        })
        if (!res.ok) {
          // Ignore "Already watching" — it means it worked on a previous attempt
          const errText = await res.text().catch(() => '')
          if (res.status === 400 && errText.includes('Already watching')) {
            // already watching — no-op
          } else {
            console.error('Watchlist POST failed:', res.status, errText)
            throw new Error('Add failed')
          }
        }
        // Re-fetch to get full listing data
        await fetchWatchlist()
      }
    } catch (err) {
      bumpWatchCount(wasWatched ? 1 : -1)
      console.error('Watchlist toggle error:', err)
      // Rollback
      setWatchlistIds(prev => {
        const next = new Set(prev)
        wasWatched ? next.add(listingId) : next.delete(listingId)
        return next
      })
    } finally {
      watchTogglePendingRef.current.delete(listingId)
    }
  }

  const fetchAnalytics = async (county: string, state: string) => {
    setAnalyticsLoading(true)
    try {
      const params = new URLSearchParams({ county, state })
      const response = await fetchWithAuth(`${API_URL}/api/admin/county-sales-detail?${params}`)
      if (response.ok) {
        const data = await response.json()
        setAnalyticsData(data)
      }
    } catch {
      // Silent fail
    } finally {
      setAnalyticsLoading(false)
    }
  }

  const handleToggleReport = (tract: TractSaleData) => {
    // The subject parcel is never its own comparable.
    if (subjectParcel && tract.id === subjectParcel.ll_uuid) return
    const isAdding = !reportIds.has(tract.id)
    // Basic: every add button shows, but opens the upgrade screen
    // instead of adding (owner 11/30). Removing is always allowed. Per state
    // too: a sale in one of the person's Basic states opens the upgrade even
    // when they have Premium elsewhere (mixed plans, 11/30).
    if (isAdding && !guardReport(user, tract.state)) return
    // A report holds at most REPORT_MAX sales (owner 11/29). Removing is always allowed.
    if (isAdding && reportIds.size >= REPORT_MAX) {
      window.alert(`A report holds up to ${REPORT_MAX} sales. Remove one to add another.`)
      return
    }
    // Both updaters are PURE and independent. They used to be nested —
    // setReportTracts was called from inside the setReportIds updater —
    // which is a side effect in a place React is allowed to run twice.
    // Under StrictMode it does exactly that, so one click appended the
    // tract to the array twice while the Set (idempotent) took it once:
    // the report showed "2 SALES" for a single parcel, both rows
    // identical. Verified 2026-08-17 in the browser on the comp-mode
    // add path. Do not nest these again.
    setReportIds(prev => {
      const next = new Set(prev)
      if (isAdding) next.add(tract.id)
      else next.delete(tract.id)
      return next
    })
    setReportTracts(prev => (
      isAdding
        // Guarded rather than a bare append: makes the add idempotent so
        // a double-invoke can never duplicate a row again, whatever the
        // caller does.
        ? (prev.some(t => t.id === tract.id) ? prev : [...prev, tract])
        : prev.filter(t => t.id !== tract.id)
    ))
    // Auto-open report panel when adding from main map (not comparables mode)
    if (isAdding && !showComparablesReportPanel) {
      setShowMainReportPanel(true)
    }
  }

  const handleView3DTerrain = (tractId: string, tractName: string) => {
    setViewer3DTractId(tractId)
    setViewer3DTractName(tractName)
    setShow3DViewer(true)
  }

  const handleCreateReport = () => {
    setShowReportPanel(true)
  }

  // Per-row report notes (owner 2026-10-29): the panels own the input, the
  // page owns the rows, so the note lives on the row and rides into the
  // email/download payload.
  const handleUpdateReportTract = (id: string, patch: Partial<TractSaleData>) => {
    setReportTracts(prev => prev.map(t => (t.id === id ? { ...t, ...patch } : t)))
  }
  const handleRemoveFromReport = (tractId: string) => {
    setReportIds(prev => {
      const next = new Set(prev)
      next.delete(tractId)
      return next
    })
    setReportTracts(prev => prev.filter(t => t.id !== tractId))
  }

  // Close all left-side panels to prevent overlap
  const closeAllLeftPanels = () => {
    setShowListPanel(false)
    setMapListingId(null)
    setSelectedTract(null)
    setShowWatchlistPanel(false)
    setShowComparablesReportPanel(false)
    setShowReportPanel(false)
  }

  const handleViewListingFromMap = (listingId: string) => {
    // In comparables mode, layer the listing detail on top of the comp
    // report panel (z-520 over z-400) instead of tearing the comp panel
    // down. Otherwise: clicking "View Details" on a comp popup closes
    // the comp report; Back-to-list then has no comp report to return
    // to, and the close-on-comp-report can't exit comp mode because
    // the panel is already gone.
    if (showComparablesReportPanel) {
      setShowListPanel(false)
      setSelectedTract(null)
      setShowWatchlistPanel(false)
      setShowReportPanel(false)
      setMapListingId(listingId)
      return
    }
    closeAllLeftPanels()
    setMapListingId(listingId)
  }

  const handleTractSelected = (tract: any) => {
    // Just open the tract detail — it sits above everything else via z-index
    setSelectedTract(tract as TractSaleData)
  }

  const handleTabChange = (tab: TabType) => {
    setActiveTab(tab)
    // Close comparables mode first (it also resets map)
    if (showComparablesReportPanel) handleCloseComparables()
    closeAllLeftPanels()
    if (tab !== 'map') {
      setShowListPanel(true)
      fetchListings(tab)
    }
  }

  const handleFilterToggle = () => {
    setFilterOpen(!filterOpen)
  }

  const [comparablesLoading, setComparablesLoading] = useState(false)

  // Shared by both comp entry points (tract and parcel subject).
  const beginCompMode = () => {
    // Show loading, close other panels, switch to map
    setComparablesLoading(true)
    setMapListingId(null)
    setSelectedTract(null)
    setShowListPanel(false)
    setShowReportPanel(false)
    // Hide the generic "main map" report panel — otherwise it would
    // silently sit underneath the comparables panel and re-appear when
    // the user closes comp mode, with subjectInfo=null (no subject card).
    setShowMainReportPanel(false)
    setActiveTab('map')
    // Clear any explore-map status filter (Live/Listed pill) before
    // entering comp mode — otherwise a stale non-sold status survives
    // into the comp query. ExploreMap's own comp-mode override only
    // fires per-fetch inside loadTractsForBounds, which is a second
    // layer of defense; this reset is the one that actually clears the
    // pill's visible/active state instead of just overriding the param.
    // Same signal handleCloseComparables already uses to reset the map
    // cache when LEAVING comp mode.
    setResetFiltersSignal(prev => prev + 1)
    // Clear the Goat Search exactly the way the chip's X does. The owner
    // established the behaviour empirically: with a search active the comp
    // "+" dots don't render, and clicking the X makes them appear. So do
    // literally that, rather than reimplementing the teardown — earlier
    // attempts reset filter state by hand and never reproduced what this
    // call actually achieves (it routes through handleChatApplyFilters with
    // clearUnspecified, which rebuilds from INITIAL_FILTERS and commits
    // draft + applied together).
    // true = clear the search WITHOUT the wide-bbox refit, which would
    // otherwise fit the camera to every result in the country.
    clearActiveSearch(true)
  }

  const handleFindComparables = async (tractId: string, county: string, state: string) => {
    if (!guardReport(user, state)) return
    beginCompMode()
    setSubjectParcel(null)
    setSubjectTractId(tractId)

    // Fetch subject tract info for the panel header
    try {
      const compResponse = await fetchWithAuth(`${API_URL}/api/comparables/tract/${tractId}?months_back=24&include_neighboring=true&limit=1`)
      if (compResponse.ok) {
        const compData = await compResponse.json()
        // Carry tract_id + listing_id forward so the report panel can include
        // them in the email/download payload — backend uses tract_id to fetch
        // the subject's polygon, satellite image, and DEM grid for the PDF.
        const sc = compData.search_criteria || {}
        // The subject's figures (owner 11/19): the server's `figures` when the
        // payload carries them — never recomputed here. Old API: sc as before.
        const sf = findServerFigures(sc, compData?.subject, compData)
        const fig = sf ? fromServerFigures(sf) : null
        setComparablesSubjectInfo({
          ...sc,
          ...(fig ? {
            subject_acres: fig.acres ?? undefined,
            subject_tillable_acres: fig.tillableAcres ?? undefined,
            subject_pct_tillable: fig.pctTillable ?? undefined,
            subject_soil_rating: fig.rating ?? undefined,
            subject_soil_rating_type: fig.ratingLabel,
            subject_remeasuring: fig.remeasuring,
            subject_display: fig.display,
          } : {}),
          county: sc.county || county,
          state: sc.state || state,
          tract_id: tractId,
          listing_id: sc.listing_id || null,
        })

        const subLat = compData.search_criteria?.subject_latitude
        const subLng = compData.search_criteria?.subject_longitude
        if (subLat && subLng) {
          setSubjectTractLocation({ lat: subLat, lng: subLng })
        }

        // Zoom to 11 (the real Regrid source floor — verified against
        // their CDN: z10 returns HTTP 204/empty, z11 returns tiles) so
        // the parcel outlines + "+" comp markers render immediately.
        // Centered on the subject tract.
        const zoomTarget = subLat && subLng
          ? { lat: subLat, lng: subLng, zoom: 13 }
          : (() => {
              const coords = getCountyCoordinates(state, county)
              return coords ? { lat: coords.latitude, lng: coords.longitude, zoom: 12 } : null
            })()

        if (zoomTarget) {
          setZoomToLocation(null)
          setTimeout(() => setZoomToLocation(zoomTarget), 100)
        }
      } else {
        setComparablesSubjectInfo({ county, state, tract_id: tractId })
      }
    } catch (err) {
      console.error('Failed to fetch subject info:', err)
      setComparablesSubjectInfo({ county, state, tract_id: tractId })
    }

    // Clear existing report and show the new panel
    setReportIds(new Set())
    setReportTracts([])
    setShowComparablesReportPanel(true)
    setComparablesLoading(false)
  }

  // Parcel as the comp subject: same teardown as a tract, then the parcel
  // endpoint (same response shape as the tract one) for the subject card.
  // A saved tract (Map It) can be the subject too (owner 11/2): p.saved_id is its
  // id, p.ll_uuid is its report row id `cm:<id>` (so it is never its own comp),
  // and the subject card comes from /api/comparables/saved/{id}.
  const handleFindParcelComparables = async (p: { ll_uuid: string; county: string; state: string; lat: number | null; lng: number | null; saved_id?: string }) => {
    if (!guardReport(user, p.state)) return
    beginCompMode()
    setSubjectTractId(null)
    setSubjectParcel(p)
    try {
      const compUrl = p.saved_id
        ? `${API_URL}/api/comparables/saved/${encodeURIComponent(p.saved_id)}?months_back=24&include_neighboring=true&limit=1`
        : `${API_URL}/api/comparables/parcel/${p.ll_uuid}?months_back=24&include_neighboring=true&limit=1`
      const compResponse = await fetchWithAuth(compUrl)
      if (compResponse.ok) {
        const compData = await compResponse.json()
        const sc = compData.search_criteria || {}
        // The parcel subject's figures: the server's `figures` (+ its print
        // strings) — never recomputed here (owner 11/20).
        const sf = findServerFigures(sc, compData?.subject, compData)
        const fig = sf ? fromServerFigures(sf) : null
        setComparablesSubjectInfo({
          ...sc,
          ...(fig ? {
            subject_acres: fig.acres ?? undefined,
            subject_tillable_acres: fig.tillableAcres ?? undefined,
            subject_pct_tillable: fig.pctTillable ?? undefined,
            subject_soil_rating: fig.rating ?? undefined,
            subject_soil_rating_type: fig.ratingLabel,
            subject_remeasuring: fig.remeasuring,
            subject_display: fig.display,
          } : {}),
          county: sc.county || p.county,
          state: sc.state || p.state,
          tract_id: null,
          listing_id: null,
          subject_kind: p.saved_id ? 'saved' : 'parcel',
          subject_cm_id: p.saved_id || null, subject_ll_uuid: p.saved_id ? null : (p.ll_uuid || null),
        })
        const subLat = sc.subject_latitude ?? p.lat
        const subLng = sc.subject_longitude ?? p.lng
        if (subLat && subLng) {
          setSubjectTractLocation({ lat: subLat, lng: subLng })
          setZoomToLocation(null)
          setTimeout(() => setZoomToLocation({ lat: subLat, lng: subLng, zoom: 13 }), 100)
        }
      } else {
        setComparablesSubjectInfo({ county: p.county, state: p.state, tract_id: null, subject_kind: p.saved_id ? 'saved' : 'parcel', subject_cm_id: p.saved_id || null, subject_ll_uuid: p.saved_id ? null : (p.ll_uuid || null) })
      }
    } catch (err) {
      console.error('Failed to fetch subject parcel info:', err)
      setComparablesSubjectInfo({ county: p.county, state: p.state, tract_id: null, subject_kind: p.saved_id ? 'saved' : 'parcel', subject_cm_id: p.saved_id || null, subject_ll_uuid: p.saved_id ? null : (p.ll_uuid || null) })
    }
    setReportIds(new Set())
    setReportTracts([])
    setShowComparablesReportPanel(true)
    setComparablesLoading(false)
  }

  // Deep-link into comp mode: ?comparablesTractId=&county=&state= (e.g. the
  // "Find Comparables" link on a listing, or the retired
  // /listings/[id]/comparables route redirecting here) opens the REAL comp
  // map — mirrors the focusLat/focusLng pattern above. Fires a single time
  // so it doesn't re-trigger if the user closes comp mode and the params
  // are still in the URL.
  const comparablesParamHandledRef = useRef(false)
  useEffect(() => {
    if (comparablesParamHandledRef.current || !user) return
    const tractId = searchParams.get('comparablesTractId')
    if (!tractId) return
    const county = searchParams.get('county') || ''
    const state = searchParams.get('state') || ''
    comparablesParamHandledRef.current = true
    handleFindComparables(tractId, county, state)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, searchParams])

  // Deep-link a listing: ?listing=<id> opens that listing's panel on the map
  // (the retired /listings/[id] pages redirect here — see next.config.js).
  // Same once-only pattern as the comp-mode link above.
  const listingParamHandledRef = useRef(false)
  useEffect(() => {
    if (listingParamHandledRef.current || !user) return
    const listingId = searchParams.get('listing')
    if (!listingId || searchParams.get('comparablesTractId')) return
    listingParamHandledRef.current = true
    handleViewListingFromMap(listingId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, searchParams])

  // Owner 11/3: reopen a saved report. The subject opens exactly the way a
  // fresh Find Comps does (live figures), then the saved rows — each rebuilt
  // from its live record — replace the report. Nothing cached is shown.
  const handleOpenSavedReport = async (id: string) => {
    if (!guardReport(user)) return
    let data: Awaited<ReturnType<typeof getSavedReport>>
    try { data = await getSavedReport(id) } catch (e) { console.error('saved report load failed', e); return }
    const subj = data.report?.subject || {}
    const rows = await rebuildSavedReportRows(data.report, data.tracts)
    if (subj.subject_kind === 'tract' && subj.tract_id) {
      await handleFindComparables(String(subj.tract_id), subj.county || '', subj.state || '')
    } else if ((subj.subject_kind === 'saved' && subj.subject_cm_id) || (subj.subject_kind === 'parcel' && subj.subject_ll_uuid)) {
      await handleFindParcelComparables({ ll_uuid: subj.subject_ll_uuid || '', county: subj.county || '', state: subj.state || '',
        lat: null, lng: null, saved_id: subj.subject_cm_id || undefined })
    } else {
      setShowComparablesReportPanel(false)
      setShowMainReportPanel(true)
    }
    setReportIds(new Set(rows.map((r) => r.id)))
    setReportTracts(rows)
  }

  const handleCloseComparables = () => {
    setSubjectTractId(null)
    setSubjectParcel(null)
    setSubjectTractLocation(null)
    setComparablesSubjectInfo(null)
    setShowComparablesReportPanel(false)
    // Clear the generic main-map report panel as well; otherwise it
    // would slide in to replace the comp panel because both render the
    // same component (subjectInfo=null), making "close" look broken and
    // hiding the subject card.
    setShowMainReportPanel(false)
    setReportIds(new Set())
    setReportTracts([])
    // Reset map cache so regular tracts reload
    setResetFiltersSignal(prev => prev + 1)
  }

  const handleFiltersApplied = (filters: { stateFilter: string; countyFilters: string[] }) => {
    setActiveFilters(filters)
    // AUDIT FIX (2026-07-10): ExploreMap fires onFiltersApplied from
    // BOTH its manual applyFilters() and its own resetFilters() — either
    // way, the user just took an explicit action in the Filter Panel,
    // so whatever was chat-sourced before no longer reflects the map's
    // active filters. Prevents a later analytics/out-of-scope chat
    // answer from wiping filters the user just set by hand.
    chatFiltersActiveRef.current = false
    // Re-fetch listings with new filters if list panel is open
    if (showListPanel && activeTab !== 'map') {
      fetchListings(activeTab, filters)
    }
  }

  const handleAnalyticsDataLoad = (data: AnalyticsData | null) => {
    if (data) setAnalyticsData(data)
  }

  // Loading state
  if (authLoading) {
    return (
      <div className="h-[calc(100dvh-var(--report-bar-h,0px))] w-screen bg-gg-black flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="animate-spin text-gg-pink mx-auto mb-3" size={32} />
          <p className="text-sm text-gg-gray-400">Loading portal...</p>
        </div>
      </div>
    )
  }

  if (!user) return null

  // Whether any left panel is showing
  const hasLeftPanel = showListPanel || !!mapListingId || !!selectedTract

  return (
    <div className="relative w-screen h-[calc(100dvh-var(--report-bar-h,0px))] overflow-hidden bg-gg-black">
      {/* Full-screen Map */}
      <div className="absolute inset-0">
        <ExploreMap
          height="calc(100dvh - var(--report-bar-h, 0px))"
          // Restricted user: always center on their first subscribed
          // state (spec §8) — home_state/home_county may sit outside
          // their plan, so don't pass a county without a matching
          // state alongside it. Unrestricted: unchanged.
          homeState={allowedStates ? allowedStates[0] : (homeStateCode(user.home_state) || user.home_state)}
          homeCounty={allowedStates ? undefined : user.home_county}
          allowedStates={allowedStates}
          portalMode={true}
          externalFilterOpen={filterOpen}
          onFilterOpenChange={setFilterOpen}
          onActiveFilterCountChange={setFilterCount}
          onViewListing={handleViewListingFromMap}
          onTractSelected={handleTractSelected}
          externalTractSelection={selectedTract}
          onLandDetailOpen={() => setSelectedTract(null)}
          onToggleReport={(tract) => handleToggleReport(tract as unknown as TractSaleData)}
          // Drag-to-report (owner 2026-10-27): same add path as + Report; a
          // drag never removes. The panel opens the moment a drag is captured
          // so there is always a drop target.
          onDragToReport={(row) => { const t = row as unknown as TractSaleData; if (!reportIds.has(t.id)) handleToggleReport(t) }}
          onDragToReportStart={() => { if (!showComparablesReportPanel && guardReport(user)) setShowMainReportPanel(true) }}
          onOpenReportPanel={() => { if (!showComparablesReportPanel && guardReport(user)) setShowMainReportPanel(true) }}
          onView3DTerrain={handleView3DTerrain}
          isInReport={(id) => reportIds.has(id)}
          reportIds={reportIds}
          reportRows={reportTracts}
          focusReportRow={focusReportRow}
          onFiltersApplied={handleFiltersApplied}
          zoomToLocation={zoomToLocation}
          // Cleared only once the map has actually flown there.
          onZoomToLocationDone={() => setZoomToLocation(null)}
          zoomToBoundsSignal={zoomToBoundsSignal}
          pinnedTractPolygon={pinnedTractPolygon}
          sharedPin={sharedPin}
          sharedArea={sharedArea}
          subjectTractId={subjectTractId || (subjectParcel ? `parcel:${subjectParcel.ll_uuid}` : null)}
          onFindParcelComparables={handleFindParcelComparables}
          onOpenSavedReport={(id) => { void handleOpenSavedReport(id) }}
          subjectTractLocation={subjectTractLocation}
          resetFiltersSignal={resetFiltersSignal}
          applyExternalFilters={chatAppliedFilters}
          chatSearchStartSignal={chatSearchStartSignal}
          chatSearchEndSignal={chatSearchEndSignal}
          chatSearchSettled={chatSearchSettled}
          onChatSearchError={handleChatSearchError}
          ownerParcelsResult={ownerParcelsResult}
          searchActive={!!activeSearchQuery && !compModeOn}
          onShowOwnedGround={handleShowOwnedGround}
          comparableVisibleIds={null}
          neighborParcels={neighborParcels}
          neighborsLoading={neighborsLoading}
          onOpenGoatSearch={() => setGoatSearchOpenSignal(n => n + 1)}
          utilitiesToggleSignal={utilitiesToggleSignal}
          mailingsOpenSignal={mailingsOpenSignal}
          mailingsResumeId={mailingsResumeId}
          onMailingsActiveChange={setMailingsActive}
          onUtilitiesActiveChange={setUtilitiesActive}
          onMappingModeChange={setMappingActive}
          mapItTractRequest={mapItTractRequest}
          onMapItAccessChange={setMapItAccess}
        />
      </div>

      {/* Floating Logo (separate from nav bar) */}
      <Link
        href="/access"
        data-gg-map-control=""
        className="fixed top-[calc(0.75rem+var(--report-bar-h,0px))] left-4 z-[390]"
      >
        <img src="/logo-transparent.png" alt="Ground Goat" style={{ width: 140, height: 'auto', filter: 'drop-shadow(0 3px 12px rgba(0,0,0,0.7)) drop-shadow(0 1px 4px rgba(0,0,0,0.5))' }} />
      </Link>

      {/* Floating Nav Bar (shifted right to make room for logo) */}
      <PortalNavBar
        activeTab={activeTab}
        onTabChange={handleTabChange}
        onFilterToggle={handleFilterToggle}
        filterOpen={filterOpen}
        filterCount={filterCount}
        onAnalyticsToggle={() => setShowAnalyticsPanel(!showAnalyticsPanel)}
        analyticsOpen={showAnalyticsPanel}
        onWatchlistToggle={() => setShowWatchlistPanel(!showWatchlistPanel)}
        watchlistOpen={showWatchlistPanel}
        watchlistCount={watchlistIds.size}
        // Same gate as the Goat Search box itself just below (comp mode
        // hides it — owner ruling 2026-08-06 — and the can_use_goat_search/
        // admin gate matches it exactly). Passed as the callback's
        // presence, same idiom as onWatchlistToggle above.
        onGoatSearchToggle={
          !subjectTractId && (user?.can_use_goat_search || user?.account_type === 'groundgoat_admin')
            ? () => setGoatSearchOpenSignal(n => n + 1)
            : undefined
        }
        // Owner 10/5: Utilities hidden on production until the panel's
        // remaining pieces (firm sharing, etc.) are tested. Presence-gated:
        // undefined removes the nav item. Flip UTILITIES_NAV_ENABLED to
        // bring it back.
        mailingsActive={mailingsActive}
        onMailingsToggle={!subjectTractId ? () => { if (!guardReport()) return; handleTabChange('map'); setMailingsOpenSignal(n => n + 1) } : undefined}
        onUtilitiesToggle={UTILITIES_NAV_ENABLED ? () => setUtilitiesToggleSignal(n => n + 1) : undefined}
        utilitiesActive={utilitiesActive}
        user={user}
      />

      {/* Left Panel: Listing List */}
      <AnimatePresence>
        {showListPanel && activeTab !== 'map' && (
          <PortalListPanel
            listings={listings}
            loading={listingsLoading}
            searching={listingsSearching}
            hasMore={listingsHasMore}
            loadingMore={listingsLoadingMore}
            total={listingsTotal}
            onLoadMore={loadMoreListings}
            onSearchChange={handleListingsSearchChange}
            activeTab={activeTab as 'auctions' | 'private_treaty' | 'results'}
            onClose={() => {
              // The panel's search box resets on close; drop the paged query too.
              if (listingsSearchTimerRef.current) clearTimeout(listingsSearchTimerRef.current)
              listingsQueryRef.current = ''
              setShowListPanel(false)
              setActiveTab('map')
            }}
            onTractSelected={(tract) => {
              setSelectedTract(tract as TractSaleData)
              zoomToTractBoundary(tract)
            }}
            onListingLoaded={zoomToFirstTractWithBoundary}
            onFindComparables={handleFindComparables}
            activeFilters={activeFilters}
            onClearFilters={() => {
              setActiveFilters({ stateFilter: '', countyFilters: [] })
              setResetFiltersSignal(prev => prev + 1)
            }}
            userAccountType={user?.account_type}
            watchlistIds={watchlistIds}
            onToggleWatchlist={handleToggleWatchlist}
            allowedStates={allowedStates}
          />
        )}
      </AnimatePresence>

      {/* Right Panel: Analytics */}
      <AnimatePresence>
        {showAnalyticsPanel && (
          <PortalAnalyticsPanel
            county=""
            state=""
            onClose={() => setShowAnalyticsPanel(false)}
            onDataLoad={handleAnalyticsDataLoad}
          />
        )}
      </AnimatePresence>

      {/* Map Listing Detail Panel (from clicking "View Listing" on a map tract) */}
      <AnimatePresence>
        {mapListingId && !showListPanel && (
          <motion.div
            initial={{ x: -500 }}
            animate={{ x: 0 }}
            exit={{ x: -500 }}
            transition={{ type: 'spring', damping: 28, stiffness: 300 }}
            data-gg-left-panel="" className="fixed top-0 left-0 bottom-0 w-[480px] z-[520] bg-black border-r border-white/10 shadow-2xl flex flex-col"
          >
            {/* Header matches the Tract Detail pane: Back button left
                of a bold "Listing Detail" title with the listing's
                "<County> County, <ST>" subtitle underneath. The
                subtitle appears once the async fetch in
                PortalListingDetail fires onListingLoaded (~300ms
                after open); until then it's blank. */}
            <div className="pt-8 px-5 pb-4 border-b border-white/5 shrink-0">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setMapListingId(null)}
                  aria-label="Back"
                  className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 flex items-center justify-center text-gg-gray-300 hover:text-white transition shrink-0"
                >
                  <ArrowLeft size={16} />
                </button>
                <h2 className="text-lg font-bold text-white">Listing Detail</h2>
              </div>
              {mapListingMeta?.county && (
                <p className="text-sm text-white mt-1 ml-11">
                  {mapListingMeta.county} County{mapListingMeta.state ? `, ${mapListingMeta.state}` : ''}
                </p>
              )}
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-4">
              <PortalListingDetail
                listingId={mapListingId}
                onBack={() => setMapListingId(null)}
                onTractSelected={(tract) => {
                  setSelectedTract(tract as TractSaleData)
                  zoomToTractBoundary(tract)
                }}
                onListingLoaded={zoomToFirstTractWithBoundary}
                onFindComparables={handleFindComparables}
                userAccountType={user?.account_type}
                isWatchlisted={watchlistIds.has(mapListingId!)}
                onToggleWatchlist={handleToggleWatchlist}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Tract Detail Slide-out (from clicking map tract or tract in listing detail) */}
      <AnimatePresence>
        {selectedTract && (
          <motion.div
            initial={{ x: -500 }}
            animate={{ x: 0 }}
            exit={{ x: -500 }}
            transition={{ type: 'spring', damping: 28, stiffness: 300 }}
            data-gg-left-panel="" className="fixed top-0 left-0 bottom-0 w-[480px] z-[530] bg-black border-r border-white/10 shadow-2xl flex flex-col"
          >
            {/* Media slot (fly-over video / wide marketing image / tract
                satellite image) — owner ruling for parity with the mobile
                tract sheet: flush to the pane's top and both side edges,
                full pane width, with the header sitting below it. Renders
                only here (never for the Listing Detail or Comparables
                panes above/below). When the tract has no media at all,
                TractMediaSlot renders null and the header below sits at
                the very top exactly as before. */}
            {/* Owner 9/9: the header (back, "Tract Detail", county/state)
                sits ON TOP of the media, top-left, over a soft dark
                gradient so it stays readable on bright imagery. When the
                tract has no media the same header renders in flow at the
                top of the pane exactly as before. pointer-events-none on
                the overlay keeps the media's fullscreen button clickable. */}
            {(() => {
              const overlay = tractHasMedia(selectedTract)
              return (
                <div className="relative shrink-0">
                  <TractMediaSlot tract={selectedTract} />
                  <div
                    className={overlay
                      ? 'absolute inset-x-0 top-0 px-5 pt-4 pb-8 bg-gradient-to-b from-black/75 via-black/35 to-transparent pointer-events-none'
                      : 'pt-8 px-5 pb-4 border-b border-white/5'}
                  >
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => setSelectedTract(null)}
                        aria-label="Back"
                        className={`w-8 h-8 rounded-lg flex items-center justify-center transition shrink-0 pointer-events-auto ${overlay ? 'bg-black/45 hover:bg-black/65 text-white' : 'bg-white/5 hover:bg-white/10 text-gg-gray-300 hover:text-white'}`}
                      >
                        <ArrowLeft size={16} />
                      </button>
                      <h2 className={`text-lg font-bold text-white ${overlay ? 'drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]' : ''}`}>Tract Detail</h2>
                      {/* Watchlist bookmark for the whole auction — the same
                          icon-only bookmark the cards and Listing Detail use,
                          at the top of the pane (owner 9/29), never a text
                          button. Only for signed-in users on a tract that
                          belongs to a listing. */}
                      {user && selectedTract.listingId && (
                        <button
                          onClick={() => handleToggleWatchlist(selectedTract.listingId!)}
                          aria-label={watchlistIds.has(selectedTract.listingId) ? 'Remove from watchlist' : 'Add to watchlist'}
                          className={`ml-auto w-8 h-8 rounded-lg flex items-center justify-center transition shrink-0 pointer-events-auto ${overlay ? 'bg-black/45 hover:bg-black/65' : 'bg-white/5 hover:bg-white/10'}`}
                        >
                          <Bookmark size={14} className={watchlistIds.has(selectedTract.listingId) ? 'text-gg-pink fill-gg-pink' : 'text-white'} />
                        </button>
                      )}
                      {/* Add to Calendar (owner 10/23): beside every watchlist button */}
                      {user && selectedTract.listingId && (
                        <AddToCalendarButton
                          listingId={selectedTract.listingId}
                          tractId={selectedTract.tractId || selectedTract.id}
                          className={`ml-2 w-8 h-8 rounded-lg flex items-center justify-center transition shrink-0 pointer-events-auto ${overlay ? 'bg-black/45 hover:bg-black/65' : 'bg-white/5 hover:bg-white/10'}`}
                        />
                      )}
                    </div>
                    <p className={`text-sm text-white mt-0.5 ml-11 ${overlay ? 'drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]' : ''}`}>
                      {selectedTract.county} County{selectedTract.state ? `, ${selectedTract.state}` : ''}
                    </p>
                  </div>
                </div>
              )
            })()}
            {/* Scrollable content. pb-0 lets the action-bar's gradient
                overlay reach right to the buttons without an extra gap. */}
            <div className="flex-1 overflow-y-auto px-5 pt-4 pb-0">
              <PortalTractDetail
                tract={selectedTract}
                onBack={() => setSelectedTract(null)}
                /* Owner 11/13: with the Auctions list open, View Auction used to
                   only set mapListingId — that panel is hidden while the list
                   is up, so the list's own stale "Auction Detail" (another
                   auction the user had opened earlier) showed instead. Go
                   through the map handler, which clears the list first. */
                onViewListing={(listingId) => handleViewListingFromMap(listingId)}
                onView3DTerrain={handleView3DTerrain}
                /* Owner 11/30: "+ Report" shows for everyone; Basic gets
                   the upgrade screen from handleToggleReport. */
                onToggleReport={(tract) => {
                  handleToggleReport(tract)
                  // Close tract detail panel after adding/removing from report
                  setSelectedTract(null)
                }}
                isInReport={reportIds.has(selectedTract.id)}
                onShowNeighbors={setNeighborParcels}
                onNeighborsLoadingChange={setNeighborsLoading}
                showNeighborsButton={user?.account_type === 'groundgoat_admin'}
                onFindComparables={handleFindComparables}
              />
            </div>
            {/* Action buttons as a TRUE footer of the slide-out — outside
                the scroll area, pinned to the bottom of the pane. */}
            <TractDetailActionBar
              tract={selectedTract}
              onView3DTerrain={handleView3DTerrain}
              /* Owner 11/30: "+ Report" shows for everyone; Basic gets
                 the upgrade screen from handleToggleReport. */
              onToggleReport={(tract) => {
                handleToggleReport(tract)
                setSelectedTract(null)
              }}
              isInReport={reportIds.has(selectedTract.id)}
              onViewListing={(listingId) => handleViewListingFromMap(listingId)}
              onFindComparables={handleFindComparables}
              onMapIt={!mapItAccess ? undefined : (tract) => {
                const geometry = ringsToGeometry(tract.polygonCoordinates)
                if (!geometry) return
                setSelectedTract(null)
                setMapItTractRequest({
                  key: `${tract.id}:${Date.now()}`,
                  geometry: geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon,
                  // No acres in the name: the saved panel shows acres once,
                  // in its Acres card (owner 11/5).
                  name: tract.companyName ? `${tract.companyName} tract` : `${tract.county} County auction tract`,
                  state: tract.state || null,
                  tractId: tract.tractId || tract.id || null,
                  statedAcres: tract.totalAcres ?? null,
                })
              }}
              /* Comp mode (2026-08-17): a tract "+" now opens THIS
                 slide-out instead of the old inline popup, narrowed to
                 the popup's three actions. `subjectTractId` is the same
                 signal ExploreMap uses to turn dots into "+" pickers, so
                 map and panel can't disagree about the mode.
                 Note the `&& !subjectTractId` above: the popup's Add to
                 Report was never premium-gated, so gating it here would
                 remove the only way to add a comparable for anyone who
                 reached comp mode without the flag. */
              compMode={compModeOn}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Comparables Loading Overlay */}
      {comparablesLoading && (
        <div className="fixed inset-0 z-[600] bg-black/60 backdrop-blur-sm flex items-center justify-center">
          <div className="bg-gg-gray-900 rounded-2xl p-8 border border-white/10 text-center shadow-2xl">
            <Loader2 className="animate-spin text-gg-pink mx-auto mb-3" size={36} />
            <p className="text-sm font-medium">Loading Subject...</p>
            <p className="text-xs text-gg-gray-400 mt-1">Preparing comparable sales view</p>
          </div>
        </div>
      )}

      {/* Comparables Report Panel (left side) */}
      <AnimatePresence>
        {showComparablesReportPanel && (
          <PortalComparablesReportPanel
            subjectInfo={comparablesSubjectInfo}
            reportTracts={reportTracts}
            onRemoveTract={(id) => {
              setReportIds(prev => { const next = new Set(prev); next.delete(id); return next })
              setReportTracts(prev => prev.filter(t => t.id !== id))
            }}
            onUpdateTract={handleUpdateReportTract}
            onClose={handleCloseComparables}
            onView3DTerrain={handleView3DTerrain}
            onViewListing={(listingId) => setMapListingId(listingId)}
            onFocusTract={(t) => setFocusReportRow({ row: t, nonce: Date.now() })}
          />
        )}
      </AnimatePresence>

      {/* Watchlist Panel */}
      <AnimatePresence>
        {showWatchlistPanel && (
          <PortalWatchlistPanel
            listings={watchlistListings}
            loading={watchlistLoading}
            onClose={() => setShowWatchlistPanel(false)}
            onRemoveListing={handleToggleWatchlist}
            onSelectListing={(listingId) => {
              closeAllLeftPanels()
              setMapListingId(listingId)
            }}
            allowedStates={allowedStates}
          />
        )}
      </AnimatePresence>

      {/* Report Panel */}
      <AnimatePresence>
        {showReportPanel && (
          <PortalReportPanel
            tracts={reportTracts}
            onClose={() => setShowReportPanel(false)}
            onRemoveTract={handleRemoveFromReport}
            onUpdateTract={handleUpdateReportTract}
            subjectInfo={comparablesSubjectInfo}
          />
        )}
      </AnimatePresence>

      {/* Main Map Report Panel (left side, no subject tract) */}
      <AnimatePresence>
        {showMainReportPanel && !showComparablesReportPanel && (
          <PortalComparablesReportPanel
            subjectInfo={null}
            reportTracts={reportTracts}
            onRemoveTract={(id) => {
              setReportIds(prev => { const next = new Set(prev); next.delete(id); return next })
              setReportTracts(prev => prev.filter(t => t.id !== id))
            }}
            onUpdateTract={handleUpdateReportTract}
            onClose={() => {
              setShowMainReportPanel(false)
              setReportIds(new Set())
              setReportTracts([])
            }}
            onView3DTerrain={handleView3DTerrain}
            onViewListing={(listingId) => setMapListingId(listingId)}
            onFocusTract={(t) => setFocusReportRow({ row: t, nonce: Date.now() })}
          />
        )}
      </AnimatePresence>

      {/* /go out-of-plan toast (spec §7): sits below the map's own
          persistent state-gate banner (ExploreMap.tsx, top:16) so the
          two never overlap. One-time, auto-dismisses. */}
      <AnimatePresence>
        {outOfPlanToast && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            style={{
              position: 'fixed',
              top: 'calc(70px + var(--report-bar-h, 0px))',
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 600,
              backgroundColor: 'rgba(0,0,0,0.85)',
              border: '1px solid rgba(233,30,140,0.35)',
              borderRadius: 8,
              padding: '8px 16px',
              color: '#fff',
              fontSize: 13,
              boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
              maxWidth: '90vw',
              textAlign: 'center',
            }}
          >
            {/* Singular — the redirect lands on allowedStates[0] specifically
                (spec §7's example), not the full plan list. */}
            That spot isn&apos;t in your plan — showing {allowedStates && allowedStates.length ? formatStateList([allowedStates[0]]) : 'your area'} instead.
          </motion.div>
        )}
      </AnimatePresence>

      {/* 3D Terrain Viewer */}
      <Tract3DModal
        tractId={viewer3DTractId}
        tractName={viewer3DTractName}
        isOpen={show3DViewer}
        onClose={() => setShow3DViewer(false)}
      />

      {/* AI Map Search — gated on the backend's can_use_goat_search flag,
          with the admin account_type check kept as an OR fallback so
          admins never lose access if the backend flag isn't present yet
          (deploy-order safety: this frontend change can ship before the
          backend starts sending the field). */}
      {/* HIDDEN IN COMP MODE (owner ruling 2026-08-06). Goat Search fights
          the comparables flow in two ways: a search refits the camera to
          all of its results, throwing the user off the subject tract; and
          most queries set filters a parcel tile cannot answer (soil rating,
          land type, keyword), which hides the comp dots wholesale via
          shouldHideParcelDotsForFilters — leaving a comp map with nothing
          to click and no visible reason why.

          Nothing is lost: the Filters panel stays available in comp mode and
          narrows the dots correctly (county, acreage, price, date). Find
          Comps already clears any active search on entry, so hiding the
          panel here can't strand a search the user can no longer reach. */}
      {/* Owner 2026-09-29: a premium state subscriber has no Goat Search,
          so MapChatPanel — and with it the ONLY control that clears an
          owner search (the bubble's X) — never renders for them. After
          "Show Owned Ground" they were stuck with the owner's dots on the
          map for good. This standalone bubble is the same affordance, in
          the same spot, for anyone who cannot see the chat panel. */}
      {!compModeOn && activeSearchQuery &&
        !(user?.can_use_goat_search || user?.account_type === 'groundgoat_admin') && (
        <div data-gg-map-control="" className="fixed bottom-6 -translate-x-1/2 z-[540] flex flex-col items-center gap-2"
          style={{ left: rightInset ? `calc((100vw - ${rightInset}px) / 2)` : '50%' }}>
          <div
            className="flex items-center gap-2 pl-4 pr-1.5 py-1.5 rounded-full text-[12px] font-medium bg-black/70 border border-gg-pink/40 backdrop-blur-md text-white"
            style={{ maxWidth: 'min(520px, calc(100vw - 96px))', filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.5))' }}
          >
            <span className="truncate">{activeSearchQuery}</span>
            {canAddAllOwned && (
              <button onClick={() => void addAllOwnedToReport()} disabled={!!addingAllOwned}
                className="flex-shrink-0 px-3 py-1 rounded-full bg-gg-pink text-black text-[12px] font-semibold disabled:opacity-60">
                {addAllOwnedLabel}
              </button>
            )}
            <button onClick={() => clearActiveSearch()} aria-label="Clear owned ground"
              className="flex-shrink-0 w-6 h-6 rounded-full bg-white/12 hover:bg-white/20 flex items-center justify-center transition-colors">
              <X size={12} />
            </button>
          </div>
        </div>
      )}
      {!compModeOn &&
        (user?.can_use_goat_search || user?.account_type === 'groundgoat_admin') && (
        <MapChatPanel
          hidden={mappingActive}
          openSignal={goatSearchOpenSignal}
          allowedStates={allowedStates}
          onApplyFilters={handleChatApplyFilters}
          onChatReportResult={handleChatReportResult}
          onSearchStart={handleChatSearchStart}
          onSearchEnd={handleChatSearchEnd}
          onSearchSettled={handleChatSearchSettled}
          mapSearchError={chatMapError}
          onOwnerParcels={handleOwnerParcels}
          onSearchQueryStart={setActiveSearchQuery}
          activeSearchQuery={activeSearchQuery}
          addAllToReport={canAddAllOwned ? { label: addAllOwnedLabel, busy: !!addingAllOwned, run: () => void addAllOwnedToReport() } : null}
          clearActiveSearch={() => clearActiveSearch(true)}  /* owner 10/30: clearing a search must not move the camera */
          hasActiveFilters={
            !!chatAppliedFilters?.filters &&
            Object.keys(chatAppliedFilters.filters).length > 0
          }
          currentFilters={chatAppliedFilters?.filters}
        />
      )}
    </div>
  )
}

export default function AccessPortalPage() {
  return (
    <Suspense fallback={null}>
      <AccessPortalPageInner />
    </Suspense>
  )
}