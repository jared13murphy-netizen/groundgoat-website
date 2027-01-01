'use client'

import { sameOrigin } from '@/lib/apiRouteInstall'
import { useState, useEffect, useRef } from 'react'
import { motion } from 'framer-motion'
import { Loader2, Mountain, BarChart3, FileText, Check, Play, Maximize2, Plus, Layers } from 'lucide-react'
import { ACTION_BTN } from '@/components/map/LandDetailPanel'
import fetchWithAuth from '@/lib/fetchWithAuth'
import { openReports } from '@/lib/reportsPanel'
import { formatAcres } from '@/lib/format'
import { tractImageAddress } from '@/lib/tractImage'
import { formatTillable, tillablePctShown } from '@/lib/tillable'
import { formatAuctionDateTimeForViewer } from '@/lib/auctionTime'
import { soilRatingLabel, perSoilRatingLabel, soilUnitRatingText } from '@/lib/soilRatingLabel'
import GroundTruthPanel from './GroundTruthPanel'
import NdviPanel from './NdviPanel'
import AuctionCountdown from '../AuctionCountdown'
import NotesTimeline from '@/components/notes/NotesTimeline'
import { noteKeyForRow } from '@/lib/notes'
import { rowPrice, totalLabelFor } from '@/lib/tractPrice'
import { figDisplay, figShown, type ServerDisplay } from '@/lib/parcelFigures'
import { fmtMoney, fmtPct, fmtRating } from '@/lib/numberFormat'
import { isMissingValue, shownValue, soilRatingShown } from '@/lib/missingValue'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

export interface TractSaleData {
  id: string
  listingId?: string | null
  tractId?: string | null
  /** Regrid ll_uuid of a PARCEL row when the panel resolved one (the row's
      `id` may be a tile path or click point instead) — used for the saved
      card thumbnail and nothing else. */
  llUuid?: string | null
  /** A saved tract (Map It) on the report: its saved-map id. The row's `id`
      is `cm:<savedId>`. Sent to the API as source "saved" + cm_id. */
  savedId?: string | null
  auctionDate?: string | null
  totalAcres?: number | null
  tillableAcres?: number | null
  companyName?: string | null
  /** External listing URL. ExploreMap's tract click handler has always
      populated this (`sourceUrl: tract.source_url`) and CompInlinePopup
      used it as the fallback target for its "Details" button; it was
      simply never declared here. Declared 2026-08-17 so the comp-mode
      action bar can offer the same fallback for a tract that has a
      source URL but no in-app listing. */
  sourceUrl?: string | null
  // Parcel owner (Regrid) — distinct from companyName (a tract's listing
  // company). See ExploreMap.tsx's SaleDetail.owner / buildParcelSale.
  owner?: string | null
  // Click point coordinates — see ExploreMap.tsx's SaleDetail.latitude/
  // longitude for why these are needed (durable-parcel point-in-polygon
  // fallback when there's no real ll_uuid).
  latitude?: number | null
  longitude?: number | null
  salePrice?: number | null
  pricePerAcre?: number | null
  county: string
  state: string
  township?: string | null
  soilRating?: number | null
  /** Names the rating (PI / CSR2 / NCCPI / ...) — sent by the API on the
   *  record itself, never guessed from state. See src/lib/soilRatingLabel.ts. */
  soilRatingType?: string | null
  polygonCoordinates?: [number, number][] | null
  saleStatus?: string | null
  /** User-typed notes for this row on a report card (owner 2026-10-29);
      printed at the top of the row's page in the PDF. */
  notes?: string | null
  listingType?: string | null
  askingPrice?: number | null
  pctTillable?: number | null
  pricePerTillableAcre?: number | null
  pricePerSoilRating?: number | null
  landType?: string | null
  landTypes?: string[] | null
  /** The tract's ONE price (owner 11/17): the backend's display figures
   *  (src/lib/tractPrice.ts apiTractPrice). Every renderer reads rowPrice(). */
  price?: import('@/lib/priceRules').ResolvedTractPrice | null
  /** A parcel row whose server `figures` say it is being re-measured
   *  (src/lib/parcelFigures.ts): tillable / rating read "Updating…". */
  remeasuring?: boolean | null
  /** true = this row's figures came from the server's `figures` object */
  serverFigures?: boolean | null
  /** The server's print strings for this parcel row (figures.display) —
   *  every renderer shows these verbatim (src/lib/parcelFigures.ts rowDisplay). */
  figuresDisplay?: ServerDisplay | null
  // Recorded county-recorder deed(s) folded into this tract on the comp
  // map because a Regrid parcel-sale-dot's centroid sits inside the
  // tract's own polygon — see ExploreMap.tsx's recomputeCoincidentDeeds /
  // RecordedDeed (same shape, kept as a separate type here to match this
  // file's existing pattern of a standalone TractSaleData vs SaleDetail).
  deeds?: RecordedDeed[]
}

export interface RecordedDeed {
  ll_uuid: string
  saleprice: number | null
  saledate: string | null
  acres: number | null
  owner: string | null
  ownerLoading: boolean
  /** The dot's server print strings (figures.display) — shown verbatim. */
  display?: ServerDisplay | null
  priceMode?: 'total' | 'per_acre' | null
}

interface SoilData {
  map_units: any[]
  avg_slope?: number
  /** Server-named rating of map_units[].state_rating ("South Dakota PI"). */
  rating_label?: string | null
}

interface ElevationData {
  min_ft: number
  max_ft: number
  relief_ft: number
  avg_slope_pct: number
}

interface NeighborParcel {
  geometry: [number, number][]
  owner: string
  acres: number | null
  apn: string
  source: string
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
}

interface PortalTractDetailProps {
  tract: TractSaleData
  onBack: () => void
  onViewListing?: (listingId: string) => void
  onView3DTerrain?: (tractId: string, tractName: string) => void
  onToggleReport?: (tract: TractSaleData) => void
  isInReport?: boolean
  onShowNeighbors?: (parcels: NeighborParcel[] | null) => void
  onNeighborsLoadingChange?: (loading: boolean) => void
  showNeighborsButton?: boolean
  /** Same callback the listing detail panel uses — when set, a "Find
      Comparables" button shows in the tract detail and triggers the
      comparables flow with this tract as the subject. */
  onFindComparables?: (tractId: string, county: string, state: string) => void
}

function formatCurrency(value?: number | null): string {
  if (!value) return '—'
  return fmtMoney(value)
}

// Date/time rendering now delegates to lib/auctionTime which converts from
// UTC to the auction's LOCAL timezone (based on the tract's state) and adds
// a tz label like "CDT" so viewers in any timezone see the right clock time.

// Landscape twin of a marketing image (same file name + '-wide.jpg'; the
// scraper's marketing-image renderer writes both beside each other in S3).
// Same helper as src/app/listings/page.tsx and listings/[id]/page.tsx —
// kept as a local copy since these files don't share a media-helpers module.
function wideMarketingImage(url?: string | null): string | null {
  if (!url || !/\.jpg$/i.test(url)) return null
  return url.replace(/\.jpg$/i, '-wide.jpg')
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

// video_url / marketing_image_url come from GET /api/tracts/{id} (fetched
// fresh by this pane — the map click handler that builds TractSaleData
// doesn't carry media fields).
interface TractMedia {
  video_url: string | null
  marketing_image_url: string | null
  image_url: string | null
  id: string
}

function getStatusLabel(status?: string | null): string {
  switch (status?.toLowerCase()) {
    case 'sold': return 'Sold'
    case 'auction': return 'Auction'
    case 'listed': case 'active': return 'Listed'
    case 'live': case 'pending': return 'Live'
    case 'no_sale': return 'No Sale'
    // Owner 12/26: no status on file prints nothing (the badge hides).
    default: return status || ''
  }
}

const STATUS_COLORS: Record<string, string> = {
  sold: 'bg-green-500/15 text-green-400 border-green-500/30',
  auction: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
  listed: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
  active: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
  live: 'bg-red-500/15 text-red-400 border-red-500/30',
  pending: 'bg-yellow-500/15 text-yellow-400 border-yellow-500/30',
  no_sale: 'bg-gray-500/15 text-gray-400 border-gray-500/30',
}

/**
 * Media slot for the Tract Detail slide-out: fly-over video, else the wide
 * marketing image, else the tract satellite image with pink boundary
 * overlay (same /api/tracts/{id}/image resize endpoint as always). Fixed
 * 16:9 so the pane never shifts once media/video-url resolves.
 *
 * Rendered by the slide-out SHELL (src/app/access/page.tsx), ABOVE the
 * pane header (back button / "Tract Detail" title / county subtitle) —
 * owner ruling for parity with the mobile tract sheet: the media must be
 * flush to the pane's top and both side edges, full 480px pane width, with
 * the header sitting below it. It renders only for the tract-detail pane;
 * PortalTractDetail itself no longer renders any media. When the tract has
 * no polygon boundaries (so there isn't even a satellite thumbnail), this
 * renders null and the header stays at the very top exactly as before.
 */
// True when TractMediaSlot will render a media block for this tract (the
// slide-out shell overlays its header on the media only in that case).
export function tractHasMedia(tract: TractSaleData): boolean {
  return !!(tract.polygonCoordinates && tract.polygonCoordinates.length > 0) && !!(tract.tractId || tract.id)
}

export function TractMediaSlot({ tract }: { tract: TractSaleData }) {
  const hasBoundaries = !!(tract.polygonCoordinates && tract.polygonCoordinates.length > 0)
  const mediaTractId = tract.tractId || tract.id

  // Fetched once per tract id; until it resolves (or if the tract has
  // neither), the slot falls through to the tract satellite image so the
  // pane never pops content in late.
  const [media, setMedia] = useState<TractMedia | null>(null)
  const [videoFailed, setVideoFailed] = useState(false)
  const [marketingFailed, setMarketingFailed] = useState(false)
  const [manualPlay, setManualPlay] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    setMedia(null)
    setVideoFailed(false)
    setMarketingFailed(false)
    setManualPlay(false)
    if (!mediaTractId) return
    const controller = new AbortController()
    fetchWithAuth(`${API_URL}/api/tracts/${mediaTractId}`, { signal: controller.signal })
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        setMedia({
          id: mediaTractId,
          video_url: data?.video_url ?? null,
          marketing_image_url: data?.marketing_image_url ?? null,
          image_url: data?.image_url ?? null,
        })
      })
      .catch(() => { // network error: stay on the image fallback
        if (!controller.signal.aborted) {
          setMedia({ id: mediaTractId, video_url: null, marketing_image_url: null, image_url: null })
        }
      })
    return () => controller.abort()
  }, [mediaTractId])

  if (!hasBoundaries || !mediaTractId) return null

  // Asked only once the tract record is in: the bare address could show a
  // browser's old copy first.
  const tractImageUrl = media?.id === mediaTractId
    ? sameOrigin(tractImageAddress(media.image_url, mediaTractId, API_URL))
    : undefined
  const videoUrl = media?.video_url || null
  const wideUrl = wideMarketingImage(media?.marketing_image_url)
  const showVideo = !!videoUrl && !videoFailed
  const showMarketing = !showVideo && !!wideUrl && !marketingFailed
  const posterUrl = wideUrl || tractImageUrl
  const reduceMotion = prefersReducedMotion()

  return (
    <div className="relative w-full aspect-video overflow-hidden bg-gg-gray-900 shrink-0">
      {showVideo ? (
        <>
          <video
            key={`video-${mediaTractId}`}
            ref={videoRef}
            src={videoUrl as string}
            poster={posterUrl}
            autoPlay={!reduceMotion}
            muted
            loop
            playsInline
            preload="metadata"
            className="w-full h-full object-cover block"
            onError={() => setVideoFailed(true)}
          />
          {reduceMotion && !manualPlay && (
            <button
              onClick={() => {
                setManualPlay(true)
                videoRef.current?.play().catch(() => {})
              }}
              aria-label="Play fly-over video"
              className="absolute inset-0 w-full h-full flex items-center justify-center bg-black/25 hover:bg-black/10 transition-colors"
            >
              <span className="w-14 h-14 rounded-full bg-gg-pink text-black flex items-center justify-center shadow-2xl">
                <Play size={24} className="ml-1" fill="currentColor" />
              </span>
            </button>
          )}
          <button
            onClick={() => { videoRef.current?.requestFullscreen?.().catch(() => {}) }}
            aria-label="Full screen"
            /* Bottom corner: the pane header (back / title / watchlist
               bookmark) now overlays the top of the media. */
            className="absolute bottom-2 right-2 w-8 h-8 rounded-lg bg-black/50 hover:bg-black/70 text-white flex items-center justify-center transition-colors"
          >
            <Maximize2 size={16} />
          </button>
        </>
      ) : showMarketing ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={wideUrl as string}
          alt="Tract marketing view"
          className="w-full h-full object-cover block"
          loading="lazy"
          onError={() => setMarketingFailed(true)}
        />
      ) : tractImageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={tractImageUrl}
          alt="Tract satellite view with boundary outline"
          className="w-full h-full object-cover block"
          loading="lazy"
        />
      ) : null}
    </div>
  )
}

export default function PortalTractDetail({ tract, onBack, onViewListing, onView3DTerrain, onToggleReport, isInReport, onShowNeighbors, onNeighborsLoadingChange, showNeighborsButton = false, onFindComparables }: PortalTractDetailProps) {
  const [soilData, setSoilData] = useState<SoilData | null>(null)
  const [elevationData, setElevationData] = useState<ElevationData | null>(null)
  const [soilLoading, setSoilLoading] = useState(false)
  const [neighborsLoading, setNeighborsLoading] = useState(false)
  const [neighborsLoaded, setNeighborsLoaded] = useState(false)
  const [neighborCount, setNeighborCount] = useState(0)

  const hasBoundaries = !!(tract.polygonCoordinates && tract.polygonCoordinates.length > 0)

  useEffect(() => {
    if (!tract.tractId || !hasBoundaries) return
    setSoilData(null)
    setElevationData(null)
    setSoilLoading(true)

    Promise.all([
      fetchWithAuth(`${API_URL}/api/tracts/${tract.tractId}/soil-data`).then(r => r.ok ? r.json() : null).catch(() => null),
      fetchWithAuth(`${API_URL}/api/tracts/${tract.tractId}/elevation`).then(r => r.ok ? r.json() : null).catch(() => null),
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
  }, [tract.tractId])

  // Clear neighbors when tract changes or component unmounts
  useEffect(() => {
    setNeighborsLoaded(false)
    setNeighborCount(0)
    onShowNeighbors?.(null)
    return () => { onShowNeighbors?.(null) }
  }, [tract.tractId])

  const handleShowNeighbors = async () => {
    if (!tract.tractId || neighborsLoading) return
    if (neighborsLoaded) {
      // Toggle off
      onShowNeighbors?.(null)
      setNeighborsLoaded(false)
      setNeighborCount(0)
      return
    }
    setNeighborsLoading(true)
    onNeighborsLoadingChange?.(true)
    try {
      const res = await fetchWithAuth(`${API_URL}/api/tracts/${tract.tractId}/neighbors`)
      if (res.ok) {
        const data = await res.json()
        const parcels = data.neighbors || []
        onShowNeighbors?.(parcels)
        setNeighborCount(parcels.length)
        setNeighborsLoaded(true)
      }
    } catch (e) {
      console.error('Failed to fetch neighbors', e)
    }
    setNeighborsLoading(false)
    onNeighborsLoadingChange?.(false)
  }

  const statusKey = tract.saleStatus?.toLowerCase() || ''
  const price = rowPrice(tract)

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-4"
    >
      {/* The pane title, back button, and "<County> County, <ST>"
          subtitle are now rendered by the slide-out shell in
          /access/page.tsx — not here. This keeps the in-pane content
          consistent with how the Listing Detail / Comp Report panes
          are laid out (single header bar at the top of the pane). */}

      {/* Status + land-type badges. Multi-badge: every land_type the
          tract qualifies for shows up — a 50/50 farm-and-trees parcel
          shows BOTH Farm and Recreational. */}
      <div className="flex flex-wrap gap-2 items-center">
        {shownValue(getStatusLabel(tract.saleStatus)) && (
        <div className={`inline-flex px-3 py-1 rounded-full text-xs font-semibold border ${STATUS_COLORS[statusKey] || 'bg-gray-500/15 text-gray-400 border-gray-500/30'}`}>
          {getStatusLabel(tract.saleStatus)}
        </div>
        )}
        {(() => {
          const types = (tract.landTypes && tract.landTypes.length > 0)
            ? Array.from(new Set([
                ...(tract.landType ? [tract.landType] : []),
                ...tract.landTypes,
              ]))
            : (tract.landType ? [tract.landType] : [])
          return types.map(lt => (
            <span key={lt} className="inline-flex px-3 py-1 rounded-full text-xs font-semibold border bg-gg-pink/15 text-gg-pink border-gg-pink/30">
              {lt}
            </span>
          ))
        })()}
      </div>

      {/* Price highlight — the tract's ONE price (owner 11/17, rowPrice):
          the record's $/acre, or the TOTAL (Sale / Asking Price) under the
          owner's 11/4 rule (<10 ac or no ag land type). */}
      {price.mode === 'total' && price.totalPrice ? (
        <div className="bg-gg-pink/10 rounded-xl p-4 border border-gg-pink/20">
          <div className="text-[10px] text-gg-pink uppercase tracking-wider font-semibold">{totalLabelFor(price)}</div>
          <div className="text-2xl font-bold text-gg-pink mt-1">{formatCurrency(price.totalPrice)}</div>
        </div>
      ) : price.pricePerAcre ? (
        <div className="bg-gg-pink/10 rounded-xl p-4 border border-gg-pink/20">
          <div className="text-[10px] text-gg-pink uppercase tracking-wider font-semibold">
            {price.basis === 'asking' ? 'Asking Price / Acre' : 'Price / Acre'}{price.scope === 'listing' ? ' (whole listing)' : ''}
          </div>
          <div className="text-2xl font-bold text-gg-pink mt-1">{formatCurrency(price.pricePerAcre)}/ac</div>
        </div>
      ) : null}

      {/* Key Metrics — no tile to show → no grid (owner 12/26). */}
      {(shownValue(formatAcres(tract.totalAcres)) || !!price.totalPrice || !!tract.tillableAcres
        || soilRatingShown(tract.soilRating, tract.tillableAcres)) && (
      <div className="grid grid-cols-2 gap-3">
        {shownValue(formatAcres(tract.totalAcres)) && (
        <div className="bg-white/[0.03] rounded-xl p-4 border border-white/5">
          <div className="text-[10px] text-gg-gray-300 uppercase tracking-wider">Acres</div>
          <div className="text-lg font-bold mt-1">{`${formatAcres(tract.totalAcres)} ac`}</div>
        </div>
        )}
        {price.totalPrice ? (
          <div className="bg-white/[0.03] rounded-xl p-4 border border-white/5">
            <div className="text-[10px] text-gg-gray-300 uppercase tracking-wider">{totalLabelFor(price)}</div>
            <div className="text-lg font-bold mt-1">{formatCurrency(price.totalPrice)}</div>
          </div>
        ) : null}
        {tract.tillableAcres ? (() => {
          const tillableFmt = formatTillable(tract.totalAcres, tract.tillableAcres, tract.pctTillable)
          return (
            <div className="bg-white/[0.03] rounded-xl p-4 border border-white/5">
              <div className="text-[10px] text-gg-gray-300 uppercase tracking-wider">Tillable</div>
              <div className="text-lg font-bold mt-1">{tillableFmt.acresText}</div>
              {tillableFmt.pctText ? (
                <div className="text-[10px] text-gg-gray-300 mt-0.5">{tillableFmt.pctText} tillable</div>
              ) : null}
            </div>
          )
        })() : null}
        {/* Owner 12/10 + 12/20: no tillable ground / no rating = a dash, the
            same as the PDF. Owner 12/26: ground not mapped (tillable AND
            rating unknown) shows no rating box (soilRatingShown). */}
        {soilRatingShown(tract.soilRating, tract.tillableAcres) && (
        <div className="bg-white/[0.03] rounded-xl p-4 border border-white/5">
          <div className="text-[10px] text-gg-gray-300 uppercase tracking-wider">{soilRatingLabel(tract)}</div>
          <div className="text-lg font-bold mt-1">
            {tract.soilRating && tillablePctShown(tract.totalAcres, tract.tillableAcres, tract.pctTillable)
              ? fmtRating(tract.soilRating) : '–'}
          </div>
        </div>
        )}
      </div>
      )}

      {/* Detail Rows */}
      {(() => {
        return (
          <div className="bg-white/[0.03] rounded-xl border border-white/5 divide-y divide-white/5">
            {/* Date — always show when we have one, regardless of PT vs
                auction or whether a listing company is attached. The
                label is "Sale Date" when the tract has been sold (the
                auction_datetime IS the sale date for closed auctions),
                otherwise "Auction Date". */}
            {tract.auctionDate && (
              <DetailRow
                label={(tract.saleStatus || '').toLowerCase() === 'sold' ? 'Sale Date' : 'Auction Date'}
                value={formatAuctionDateTimeForViewer(tract.auctionDate, tract.state, { month: 'long', day: 'numeric', year: 'numeric' })}
              />
            )}
            {tract.auctionDate && getStatusLabel(tract.saleStatus) !== 'Live' && (
              <AuctionCountdown
                variant="row"
                value={tract.auctionDate}
                className="flex items-center justify-between px-4 py-3"
                labelClassName="text-xs text-gg-gray-300"
                valueClassName="text-sm font-medium"
              />
            )}
            {/* Price rows — the record's figures (rowPrice), labels by status:
                  sold     → "Sold Price"          + "Sold Price/Acre"
                  no_sale  → "Final Bid Price"     + "Final Bid Price/Acre"
                  asking   → "Listing Total Price" + "Listing Price/Acre"
                             (a multi-tract listing's: "whole listing") */}
            {(() => {
              const status = (tract.saleStatus || '').toLowerCase()
              const total = price.totalPrice
              const ppa = price.mode === 'total' ? null : price.pricePerAcre
              if (!total && !ppa) return null
              const [tLabel, aLabel] = price.basis === 'asking'
                ? [price.scope === 'listing' ? totalLabelFor(price).replace('Asking Price', 'Listing Total Price') : 'Listing Total Price', 'Listing Price/Acre']
                : status === 'no_sale' ? ['Final Bid Price', 'Final Bid Price/Acre']
                : ['Sold Price', 'Sold Price/Acre']
              return (
                <>
                  {total ? <DetailRow label={tLabel} value={formatCurrency(total)} highlight /> : null}
                  {ppa ? <DetailRow label={aLabel} value={formatCurrency(ppa) + '/ac'} highlight /> : null}
                </>
              )
            })()}
            {/* A tract the subscriber drew (Show My Project Maps) has no
                listing company — the name here is their own project, so
                say so. `cm:` ids are minted by the Explore map for
                Configurable Mapping tracts (restored from history, commit
                182d91e). */}
            {tract.companyName && (
              <DetailRow
                label={String(tract.id || '').startsWith('cm:') ? 'Project' : 'Listing Company'}
                value={tract.companyName} />
            )}
            <DetailRow label="County" value={tract.county || '—'} />
            <DetailRow label="State" value={tract.state || '—'} />
            <DetailRow label="Township" value={tract.township || '—'} />
            {tract.pctTillable ? (
              <DetailRow label="% Tillable" value={fmtPct(tract.pctTillable)} />
            ) : null}
            {/* $/tillable acre + $/rating: the record's, under the one rule
                (>= 1 ac and >= 25% tillable; rating >= 25%) — priceRules. */}
            {price.pricePerTillableAcre ? (
              <DetailRow
                label="$/Tillable Acre"
                value={formatCurrency(price.pricePerTillableAcre) + '/ac'}
                highlight
              />
            ) : null}
            {price.pricePerSoilRating ? (
              <DetailRow
                label={perSoilRatingLabel(tract)}
                value={formatCurrency(price.pricePerSoilRating)}
              />
            ) : null}
          </div>
        )
      })()}

      {/* Recorded Deeds — comp-map coincident-dot collapse (see
          ExploreMap.tsx recomputeCoincidentDeeds). A Regrid parcel
          sale-dot that sits inside THIS tract's polygon gets folded here
          instead of showing as its own dot on the map. Deliberately
          styled amber/"County Record", never pink/gg-pink, so this
          county-recorder $/acre can never be mistaken for the tract's
          own auction sold price/acre above. Omitted entirely when the
          tract has no coincident deed. */}
      {tract.deeds && tract.deeds.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-gg-gray-300 uppercase tracking-wider flex items-center gap-1.5">
            <FileText size={14} className="text-amber-400" />
            Recorded Deed{tract.deeds.length > 1 ? 's' : ''} on This Parcel
          </h3>
          <div className="bg-amber-500/[0.06] rounded-xl border border-amber-500/20 divide-y divide-amber-500/10">
            {tract.deeds.map((deed) => {
              // The deed's figures are the server's print strings (owner
              // 11/20) — no $/acre is computed here. price_mode "total"
              // shows the sale price instead of $/acre.
              const dd = { display: deed.display ?? null }
              const acresStr = figDisplay(dd, 'acres')
              const ppaStr = deed.priceMode === 'total' ? figDisplay(dd, 'price') : figDisplay(dd, 'price_per_acre')
              const dateStr = figDisplay(dd, 'sale_date')
              return (
                <div key={deed.ll_uuid} className="px-4 py-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    {deed.owner ? (
                      <span className="text-sm font-bold text-white truncate">{deed.owner}</span>
                    ) : deed.ownerLoading ? (
                      <span className="inline-block h-3.5 w-28 rounded bg-white/10 animate-pulse" />
                    ) : <span />}
                    <span className="shrink-0 text-[9px] font-bold uppercase tracking-wider text-amber-400 border border-amber-500/30 rounded-full px-2 py-0.5">
                      County Record
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gg-gray-300">
                    {figShown(acresStr) && <span>{`${acresStr} ac`}</span>}
                    {figShown(ppaStr) && (
                    <span className="text-amber-400 font-medium">
                      {deed.priceMode !== 'total' ? `${ppaStr}/ac` : ppaStr}{' '}
                      <span className="text-gg-gray-400 font-normal">(recorded)</span>
                    </span>
                    )}
                    {figShown(dateStr) && <span>{dateStr}</span>}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Soil & Elevation Data (only if tract has boundaries) */}
      {hasBoundaries && soilLoading && (
        <div className="flex items-center gap-2 text-sm text-gg-gray-400 py-2">
          <Loader2 className="animate-spin" size={14} />
          Loading soil & land data...
        </div>
      )}

      {hasBoundaries && !soilLoading && (soilData || elevationData) && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-gg-gray-300 uppercase tracking-wider">Soil & Land Data</h3>

          {elevationData && (
            <div className="bg-white/[0.03] rounded-xl border border-white/5 divide-y divide-white/5">
              <DetailRow
                label="Elevation"
                value={/* num-ok: elevation feet, not a land figure */ `${Math.round(elevationData.min_ft)} – ${Math.round(elevationData.max_ft)} ft${elevationData.relief_ft > 0 ? ` (${Math.round(elevationData.relief_ft)} ft relief)` : ''}`}
              />
              {elevationData.avg_slope_pct != null && (
                <DetailRow label="Avg Slope" value={`${elevationData.avg_slope_pct}%`} />
              )}
            </div>
          )}

          {soilData?.map_units && soilData.map_units.length > 0 && (
            <div className="bg-white/[0.03] rounded-xl border border-white/5 overflow-hidden">
              <div className="px-4 py-2.5 border-b border-white/5">
                <span className="text-xs font-semibold text-gg-gray-300">Soil Map Units</span>
              </div>
              {soilData.map_units.map((unit: any, idx: number) => (
                <div key={idx} className={`px-4 py-3 ${idx > 0 ? 'border-t border-white/5' : ''}`}>
                  {/* A soil's own name is never run through the missing check
                      (a soil may really be named "Unknown"). */}
                  {(unit.name || unit.musym) ? <div className="text-sm font-medium">{unit.name || unit.musym}</div> : null}
                  <div className="flex gap-3 mt-1">
                    <span className="text-xs text-gg-gray-300">{soilUnitRatingText(unit, soilData.rating_label)}</span>
                    {unit.drainage_class && <span className="text-xs text-gg-gray-300">{unit.drainage_class}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Ground Truth — USDA NASS county yields, cash rent, state landvalue.
          Panel quietly hides when the tract has no resolved state/county or
          when no NASS data exists (e.g. non-ag-belt states), so it doesn't
          clutter detail views for outliers. */}
      {tract.tractId && <GroundTruthPanel tractId={tract.tractId} />}

      {/* NDVI — Sentinel-2 vegetation health time series, multi-year overlay.
          Panel hides when no observations exist yet (e.g. backfill hasn't
          processed this tract). */}
      {tract.tractId && <NdviPanel tractId={tract.tractId} />}

      {/* Notes timeline (owner 11/10): this auction tract's dated entries.
          pb-12 (owner 11/15): the action bar's 40px fade sat over the
          Notes header when scrolled to the bottom; this lifts it clear. */}
      {noteKeyForRow({ tractId: tract.tractId || tract.id }) && (
        <div data-testid="tract-notes" className="pt-2 pb-12">
          <NotesTimeline theme="dark" itemKey={noteKeyForRow({ tractId: tract.tractId || tract.id })}
                         label={[tract.companyName, tract.county ? `${tract.county} Co` : null].filter(Boolean).join(' · ') || null}
                         county={tract.county || null} state={tract.state || null}
                         latitude={tract.latitude ?? null} longitude={tract.longitude ?? null} />
        </div>
      )}

      {/* Action buttons are rendered OUTSIDE this component, as a
          separate footer in the slide-out pane (see <TractDetailActionBar/>
          and /access/page.tsx). Lifting them out is the only way to
          truly pin them to the pane bottom — `sticky bottom-0` inside
          the scrollable area can't escape the parent's py-4 padding. */}
    </motion.div>
  )
}

// ─────────────────────────────────────────────────────────────────────
// TractDetailActionBar — rendered by the slide-out pane as a footer
// below the scrollable content. Pinned to the pane bottom; a gradient
// overlay above the buttons lets scrolling content fade out behind it.
// ─────────────────────────────────────────────────────────────────────
export interface TractDetailActionBarProps {
  tract: TractSaleData
  onView3DTerrain?: (tractId: string, tractName: string) => void
  onToggleReport?: (tract: TractSaleData) => void
  isInReport?: boolean
  onViewListing?: (listingId: string) => void
  onFindComparables?: (tractId: string, county: string, state: string) => void
  /** Comparables mode (2026-08-17). Comp mode used to show a tract in a
      small inline popup with exactly three actions — 3D, Details, Add to
      Report. That popup was replaced by this slide-out, and the owner
      chose to keep those same three actions rather than inherit the full
      bar ("Match the popup"). So in comp mode: Find Comps, Download
      report and Email me this report are hidden, the report toggle reads
      "Add to Report"/"Added", and the listing button matches the popup's
      looser gate (listingId OR sourceUrl, not listingId AND companyName)
      so it doesn't silently vanish on tracts where the popup showed it. */
  compMode?: boolean
  /** Watching is per auction (listing): the button acts on tract.listingId
      and is hidden when the tract has no listing or no toggle handler. */
  /** Map It on this auction tract (owner 11/5): opens the Explore-map tract
      editor seeded with the tract boundary. Hidden when not passed (no Map It
      access) or when the tract has no boundary; never in comp mode. */
  onMapIt?: (tract: TractSaleData) => void
}

export function TractDetailActionBar({
  tract,
  onView3DTerrain,
  onToggleReport,
  isInReport,
  onViewListing,
  onFindComparables,
  compMode = false,
  onMapIt,
}: TractDetailActionBarProps) {
  const hasBoundaries = !!(tract.polygonCoordinates && tract.polygonCoordinates.length > 0)

  const reportTractId = tract.tractId || tract.id

  return (
    // shrink-0 keeps the row at its natural height; the parent scroll
    // area (flex-1) absorbs the remaining space. The ::before overlay
    // (a 40px tall transparent→black gradient anchored to this bar's
    // top edge) bleeds UP into the scroll area so its bottom content
    // fades out behind the buttons instead of getting hard-clipped.
    <div className="shrink-0 relative bg-black">
      <div className="absolute -top-10 left-0 right-0 h-10 pointer-events-none bg-gradient-to-b from-transparent to-black" />
      {/* Same buttons as the parcel panel (owner 2026-10-28: "make these
          look the same"): pink fill, darker pink border, icon over a
          one-word label, one row — with one difference: View Auction /
          View Listing stays a wide button of its own above the row.
          3D Map needs boundaries, the listing button needs a listing
          (looser in comp mode); Find Comps and Reports are hidden in comp
          mode (owner 11/15: Map It · 3D Map · Find Comps · + Add Comp,
          then one wide Reports button). */}
      <div className="px-5 pt-4 pb-4 flex flex-col gap-2">
        {onViewListing && (
          compMode
            ? Boolean(tract.listingId || tract.sourceUrl)
            : Boolean(tract.listingId && tract.companyName)
        ) && (
          <button
            onClick={() => {
              if (tract.listingId) onViewListing(tract.listingId)
              else if (tract.sourceUrl) window.open(tract.sourceUrl, '_blank', 'noopener,noreferrer')
            }}
            style={{ ...ACTION_BTN, flexDirection: 'row', gap: 8, padding: '12px 10px', fontSize: 13, width: '100%' }}
          >
            {(tract.listingType || '').toLowerCase() === 'private_treaty' ? 'View Listing' : 'View Auction'}
          </button>
        )}

        <div style={{ display: 'flex', gap: 6 }}>
          {hasBoundaries && !compMode && onMapIt && (
            <button
              onClick={() => onMapIt(tract)}
              title="Map It"
              style={ACTION_BTN}
            >
              <Layers size={16} /> Map It
            </button>
          )}

          {hasBoundaries && tract.tractId && onView3DTerrain && (
            <button
              onClick={() => onView3DTerrain(tract.tractId!, `${tract.county}, ${tract.state}`)}
              title="3D Map"
              style={ACTION_BTN}
            >
              <Mountain size={16} /> 3D Map
            </button>
          )}

          {onFindComparables && !compMode && (
            <button
              data-testid="tract-find-comps"
              onClick={() => onFindComparables(tract.id, tract.county, tract.state)}
              title="Find comps for this tract"
              style={ACTION_BTN}
            >
              <BarChart3 size={16} /> Find Comps
            </button>
          )}

          {onToggleReport && (
            <button
              data-testid="tract-add-comp"
              onClick={() => onToggleReport(tract)}
              title={isInReport ? 'Remove from the comp report' : 'Add to the comp report as a comp'}
              style={ACTION_BTN}
            >
              {isInReport ? <Check size={16} /> : <Plus size={16} />}
              {isInReport ? 'Added' : 'Add Comp'}
            </button>
          )}
        </div>

        {/* Reports panel (owner 11/15): every report, its notes and
            Download / Email in one place. */}
        {!compMode && reportTractId && (
          <button
            data-testid="tract-reports"
            onClick={() => openReports({
              target: {
                type: 'tract', tractId: String(reportTractId),
                title: [tract.companyName, tract.county ? `${tract.county} County` : null].filter(Boolean).join(' · ') || 'Tract',
                meta: [tract.state, tract.totalAcres ? `${formatAcres(tract.totalAcres)} ac` : null].filter(Boolean).join(' · ') || undefined,
              },
              backLabel: 'Tract', canUseReports: true, canUseMapIt: Boolean(onMapIt),
            })}
            style={{ ...ACTION_BTN, flexDirection: 'row', gap: 8, padding: '12px 10px', fontSize: 14, width: '100%' }}
          >
            <FileText size={17} /> Reports
          </button>
        )}
      </div>

    </div>
  )
}

function DetailRow({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  // Owner 12/26: no figure → no row (never a label beside a dash / "Unknown").
  if (isMissingValue(value)) return null
  return (
    <div className="flex items-center justify-between px-4 py-3">
      <span className="text-xs text-gg-gray-300">{label}</span>
      <span className={`text-sm font-medium ${highlight ? 'text-gg-pink' : ''}`}>{value}</span>
    </div>
  )
}