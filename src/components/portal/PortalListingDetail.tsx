'use client'

import AddToCalendarButton from '@/components/AddToCalendarButton'
import { useState, useEffect, useCallback } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { motion } from 'framer-motion'
import {
  MapPin, Calendar, Hourglass, Clock, Building2,
  DollarSign, ExternalLink, Share2, BarChart3, Loader2, RefreshCw, Bookmark
} from 'lucide-react'
import fetchWithAuth from '@/lib/fetchWithAuth'
import { shownAcres } from '@/lib/shownAcres'
import { soldFigures } from '@/lib/soldFigures'
import { formatAcres, toNum } from '@/lib/format'
import { formatTillable, tillablePctShown } from '@/lib/tillable'
import { getStatusBadge } from '@/lib/listingStatusBadge'
import { getListingTillableAcres, getListingSoilRating } from './PortalListPanel'
import { soilRatingLabel } from '@/lib/soilRatingLabel'
import AuctionCountdown from '../AuctionCountdown'
import { listingPriceMode, totalPriceOf, totalPriceLabel } from '@/lib/priceDisplay'
import { formatAuctionDateForViewer, formatAuctionTimeForViewer } from '@/lib/auctionTime'
import { apiTractPrice, totalLabelFor } from '@/lib/tractPrice'
import { fmtMoney, fmtRating } from '@/lib/numberFormat'
import { soldShowingAsking } from '@/lib/priceRules'
import { shownValue, firstShown } from '@/lib/missingValue'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'
const FALLBACK_IMAGE = 'https://images.unsplash.com/photo-1500382017468-9049fed747ef?w=600'

// Landscape twin of a marketing image (same file name + '-wide.jpg', written by
// the staging service beside the portrait one). Used for wide boxes.
function wideMarketingImage(url?: string | null): string | null {
  if (!url || !/\.jpg$/i.test(url)) return null
  return url.replace(/\.jpg$/i, '-wide.jpg')
}


interface Company {
  id: string
  name: string
}

interface Tract {
  id: string
  tract_number?: number
  total_acres?: number
  tillable_acres?: number
  pct_tillable?: number
  soil_rating?: number
  soil_rating_type?: string | null
  csr2?: number
  land_type?: string
  land_types?: string[]
  sale_status?: string
  sale_price?: number
  asking_price?: number
  price_per_acre?: number
  price_per_tillable_acre?: number
  price_per_soil_rating?: number
  // ONE price per tract (owner 11/17, backend tract_price_fields)
  price_basis?: 'sold' | 'asking' | null
  price_scope?: 'tract' | 'listing'
  price_mode?: 'per_acre' | 'total'
  display_price_per_acre?: number | null
  display_total_price?: number | null
  estimated_value_per_acre?: number
  estimate_confidence?: number
  image_url?: string
  marketing_image_url?: string
  township?: string
  county_name?: string
  state_abbr?: string
  source_url?: string
  polygon_coordinates?: [number, number][] | null
}

interface Listing {
  id: string
  title?: string
  county: string
  state: string
  total_acres?: number
  sold_acres?: number
  listing_type: string
  status: string
  auction_datetime?: string
  auction_date?: string
  auction_time?: string
  auction_location?: string
  bidding_url?: string
  source_url?: string
  primary_image_url?: string
  marketing_image_url?: string
  asking_price?: number
  sale_price?: number
  price_per_acre?: number
  price_basis?: 'sold' | 'asking' | null
  price_mode?: 'per_acre' | 'total'
  display_price_per_acre?: number | null
  display_total_price?: number | null
  description?: string
  company?: Company
  company_name?: string
  tracts?: Tract[]
  tract_count?: number
  is_incomplete?: boolean
  incomplete_reason?: string
}

interface PortalListingDetailProps {
  listingId: string
  onBack: () => void
  onTractSelected?: (tract: any) => void
  /** Fired once the listing's full payload (including tracts +
      polygon_coordinates) is loaded. Parents use this to zoom the
      map to the listing's first tract on open. */
  onListingLoaded?: (listing: Listing) => void
  onFindComparables?: (tractId: string, county: string, state: string) => void
  userAccountType?: string
  isWatchlisted?: boolean
  onToggleWatchlist?: (listingId: string) => void
}

const LAND_TYPE_COLORS: Record<string, string> = {
  'Farm': 'bg-green-500',
  'Recreational': 'bg-blue-500',
  'Pasture': 'bg-yellow-500',
  'Commercial': 'bg-purple-500',
  'Residential': 'bg-pink-500',
  'Development': 'bg-red-500',
}

function formatCurrency(value?: number): string {
  if (!value) return '—'
  return fmtMoney(value)
}

// Viewer's own time zone (owner 11/24); midnight in the auction's zone = no time.
function formatDate(dateString?: string, state?: string): string {
  return formatAuctionDateForViewer(dateString, state, { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' })
}

function formatTime(listing: Listing): string {
  return formatAuctionTimeForViewer(listing.auction_datetime, listing.state)
}

export default function PortalListingDetail({ listingId, onBack, onTractSelected, onListingLoaded, onFindComparables, userAccountType, isWatchlisted, onToggleWatchlist }: PortalListingDetailProps) {
  const [listing, setListing] = useState<Listing | null>(null)
  const [loading, setLoading] = useState(true)
  const [heroImgError, setHeroImgError] = useState(false)
  const [rescraping, setRescraping] = useState(false)
  const [rescrapeResult, setRescrapeResult] = useState<{ success: boolean; message: string } | null>(null)

  useEffect(() => {
    fetchListing()
  }, [listingId])

  const fetchListing = async () => {
    setLoading(true)
    try {
      const response = await fetchWithAuth(`${API_URL}/api/listings/${listingId}`)
      if (response.ok) {
        const data = await response.json()
        setListing(data)
        onListingLoaded?.(data)
      }
    } catch (err) {
      console.error('Failed to fetch listing:', err)
    } finally {
      setLoading(false)
    }
  }

  const getCompanyName = () => firstShown(listing?.company?.name, listing?.company_name)

  const getTotalAcres = () => {
    if (listing?.total_acres) return listing.total_acres
    if (listing?.tracts?.length) {
      const sum = listing.tracts.reduce((acc, tract) => acc + (toNum(tract.total_acres) ?? 0), 0)
      if (sum > 0) return sum
    }
    return null
  }

  const getDisplayAcres = () => shownAcres(listing, getTotalAcres())

  const getPricePerAcre = () => {
    // The listing's ONE $/acre (owner 11/17): the backend's display figure —
    // Σ price ÷ Σ acres over the sold tracts that have a price, else asking.
    if (listing?.display_price_per_acre) return listing.display_price_per_acre
    if (listing?.price_per_acre) return listing.price_per_acre
    const acres = getTotalAcres()
    if (listing?.sale_price && acres) return listing.sale_price / acres
    if (listing?.asking_price && acres) return listing.asking_price / acres
    return null
  }

  const handleShare = async () => {
    const url = listing?.source_url || listing?.bidding_url || window.location.href
    const text = `Check out this listing: ${listing?.county} County, ${listing?.state}`
    if (navigator.share) {
      try { await navigator.share({ title: text, url }) } catch {}
    } else {
      await navigator.clipboard.writeText(url)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="animate-spin text-gg-pink" size={28} />
      </div>
    )
  }

  if (!listing) {
    return (
      <div className="text-center py-12">
        <MapPin className="mx-auto text-gg-gray-600 mb-4" size={36} />
        <p className="text-gg-gray-400 text-sm mb-3">Listing not found</p>
        <button onClick={onBack} className="text-gg-pink text-sm hover:underline">Go Back</button>
      </div>
    )
  }

  const isAuction = listing.listing_type === 'auction'
  const { acres: displayAcres, label: acresLabel } = getDisplayAcres()
  // A price over the sold tracts only: the figures beside it are that same set.
  const sold = soldFigures(listing)
  const tillableAcres = sold ? sold.tillableAcres : getListingTillableAcres(listing.tracts)
  const soilRating = sold ? sold.soilRating : getListingSoilRating(listing.tracts)

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.2 }}
    >
      {/* Back button is now rendered by the slide-out shell in
          /access/page.tsx, left of the "Listing Detail" pane title
          (same pattern as the Tract Detail pane). */}

      {/* Hero Image */}
      <div className="relative h-48 bg-gg-gray-800 rounded-xl overflow-hidden mb-4">
        <Image
          src={(!heroImgError && (wideMarketingImage(listing.marketing_image_url) || listing.primary_image_url)) || FALLBACK_IMAGE}
          alt={`${listing.county}, ${listing.state}`}
          fill
          className="object-cover"
          sizes="500px"
          onError={() => setHeroImgError(true)}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />

        {/* Status badge — colors mirror map pin palette so list-card,
            detail page, and map pin all read the same status. */}
        {(() => {
          const badge = getStatusBadge(listing.status, listing.listing_type)
          return (
            <span className={`absolute top-3 right-3 px-3 py-1 rounded-full text-xs font-semibold ${badge.className}`}>
              {badge.label}
            </span>
          )
        })()}

        {/* Share + Bookmark */}
        <div className="absolute top-3 left-3 flex items-center gap-2">
          <button
            onClick={handleShare}
            className="p-2 bg-black/40 backdrop-blur-sm rounded-lg hover:bg-black/60 transition"
          >
            <Share2 size={14} className="text-white" />
          </button>
          {onToggleWatchlist && (
            <button
              onClick={() => onToggleWatchlist(listingId)}
              className="p-2 bg-black/40 backdrop-blur-sm rounded-lg hover:bg-black/60 transition"
            >
              <Bookmark size={14} className={isWatchlisted ? 'text-gg-pink fill-gg-pink' : 'text-white'} />
            </button>
          )}
          {/* Add to Calendar (owner 10/23): beside every watchlist button */}
          {listing?.listing_type !== 'sold' && listing?.status !== 'sold' && (
            <AddToCalendarButton listingId={listingId} stopPropagation={false} />
          )}
        </div>
      </div>

      {/* Title (county/state) lives in the pane header now — see
          /access/page.tsx slide-out shell. Company name still shown
          here as a sub-header beneath the hero image. */}
      {shownValue(getCompanyName()) && (
        <p className="text-gg-pink text-sm flex items-center gap-1.5 mb-4">
          <Building2 size={14} />
          {getCompanyName()}
        </p>
      )}

      {/* Stats Row. Owner 12/26: when no figure in it shows, the box itself
          (border, padding, the "averages" note) does not render. */}
      {(() => {
        const lumpShown = (listing.price_mode ?? listingPriceMode(listing)) === 'total'
          && !!(listing.display_total_price ?? totalPriceOf(listing))
        const anyFigure = !!shownValue(formatAcres(displayAcres ?? undefined))
          || (!listing.is_incomplete && !!(listing.tracts?.length || listing.tract_count))
          || lumpShown || !!getPricePerAcre()
          || (!listing.is_incomplete && tillableAcres != null)
          || (!listing.is_incomplete && soilRating != null)
        if (!anyFigure) return null
        return (
      <div className="flex flex-wrap gap-x-6 gap-y-3 bg-white/[0.03] rounded-xl p-4 border border-white/5 mb-4">
        {shownValue(formatAcres(displayAcres ?? undefined)) && (
        <div className="text-center">
          <div className="text-lg font-bold">{formatAcres(displayAcres ?? undefined)}</div>
          <div className="text-[10px] text-gg-gray-500 uppercase">{acresLabel}</div>
        </div>
        )}
        {!listing.is_incomplete && !!(listing.tracts?.length || listing.tract_count) && (
          <div className="text-center">
            <div className="text-lg font-bold">{listing.tracts?.length || listing.tract_count}</div>
            <div className="text-[10px] text-gg-gray-500 uppercase">Tracts</div>
          </div>
        )}
        {(() => {
          // Owner 11/4: small or non-ag ground shows the total, labelled as such.
          const lump = (listing.price_mode ?? listingPriceMode(listing)) === 'total'
            ? (listing.display_total_price ?? totalPriceOf(listing)) : null
          if (lump) return (
            <div className="text-center">
              <div className="text-lg font-bold text-gg-pink">{formatCurrency(lump)}</div>
              <div className="text-[10px] text-gg-gray-500 uppercase">{totalPriceLabel((listing as { price_basis?: 'sold' | 'asking' | null }).price_basis ?? (listing.sale_price ? 'sold' : 'asking'))}</div>
            </div>
          )
          return getPricePerAcre() ? (
            <div className="text-center">
              <div className="text-lg font-bold text-gg-pink">{formatCurrency(getPricePerAcre()!)}</div>
              <div className="text-[10px] text-gg-gray-500 uppercase">{soldShowingAsking(listing.listing_type, listing.status, (listing as { price_basis?: string | null }).price_basis ?? (listing.sale_price ? 'sold' : 'asking')) ? 'Asking $/Acre' : '$/Acre'}</div>
            </div>
          ) : null
        })()}
        {!listing.is_incomplete && tillableAcres != null && (() => {
          const tillableFmt = sold ? formatTillable(sold.acres, tillableAcres, sold.pctTillable) : formatTillable(getTotalAcres(), tillableAcres, null)
          return (
            <div className="text-center">
              <div className="text-lg font-bold">{tillableFmt.acresText}</div>
              <div className="text-[10px] text-gg-gray-500 uppercase">Tillable{tillableFmt.pctText ? ` · ${tillableFmt.pctText}` : ''}</div>
            </div>
          )
        })()}
        {!listing.is_incomplete && soilRating != null && (
          <div className="text-center">
            <div className="text-lg font-bold">{fmtRating(soilRating)}</div>
            <div className="text-[10px] text-gg-gray-500 uppercase">{soilRatingLabel(sold?.ratingType ? { soil_rating_type: sold.ratingType } : null, listing.tracts)}</div>
          </div>
        )}
        {/* Owner 11/3: a multi-tract auction's figures are averages of all its
            tracts — say so, small and gray, only when there is more than one. */}
        {!listing.is_incomplete && (listing.tracts?.length || listing.tract_count || 0) > 1 && (
          <div className="w-full text-[11px] text-gg-gray-500 pt-1" data-testid="multi-tract-note">
            {sold?.label ?? `Figures above are averages of all ${listing.tracts?.length || listing.tract_count} tracts in this auction.`}
          </div>
        )}
      </div>
        )
      })()}

      {/* Auction/Listing Details */}
      {isAuction ? (
        <div className="bg-white/[0.03] rounded-xl p-4 border border-white/5 mb-4 space-y-3">
          <h3 className="text-sm font-semibold text-gg-gray-300 uppercase tracking-wider">Auction Details</h3>
          {shownValue(formatDate(listing.auction_datetime || listing.auction_date, listing.state)) && (
          <div className="flex items-center gap-3">
            <Calendar size={16} className="text-gg-pink shrink-0" />
            <div>
              <div className="text-[10px] text-gg-gray-500">Date</div>
              <div className="text-sm">{formatDate(listing.auction_datetime || listing.auction_date, listing.state)}</div>
            </div>
          </div>
          )}
          {listing.status?.toLowerCase() !== 'live' && (
            <AuctionCountdown
              variant="row"
              stacked
              icon={<Hourglass size={16} className="text-gg-pink shrink-0" />}
              value={listing.auction_datetime || listing.auction_date}
              className="flex items-center gap-3"
              labelClassName="text-[10px] text-gg-gray-500"
              valueClassName="text-sm"
            />
          )}
          {formatTime(listing) && (
            <div className="flex items-center gap-3">
              <Clock size={16} className="text-gg-pink shrink-0" />
              <div>
                <div className="text-[10px] text-gg-gray-500">Time</div>
                <div className="text-sm">{formatTime(listing)}</div>
              </div>
            </div>
          )}
          {shownValue(listing.auction_location) && (
            <div className="flex items-center gap-3">
              <MapPin size={16} className="text-gg-pink shrink-0" />
              <div>
                <div className="text-[10px] text-gg-gray-500">Location</div>
                <div className="text-sm">{listing.auction_location}</div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white/[0.03] rounded-xl p-4 border border-white/5 mb-4 space-y-3">
          <h3 className="text-sm font-semibold text-gg-gray-300 uppercase tracking-wider">Listing Details</h3>
          {listing.asking_price && (
            <div className="flex items-center gap-3">
              <DollarSign size={16} className="text-gg-pink shrink-0" />
              <div>
                <div className="text-[10px] text-gg-gray-500">Asking Price</div>
                <div className="text-sm">{formatCurrency(listing.asking_price)}</div>
              </div>
            </div>
          )}
          {listing.sale_price && (
            <div className="flex items-center gap-3">
              <DollarSign size={16} className="text-gg-pink shrink-0" />
              <div>
                <div className="text-[10px] text-gg-gray-500">Sale Price</div>
                <div className="text-sm">{formatCurrency(listing.sale_price)}</div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Description */}
      {listing.description && !listing.description.includes("(data from API connector)") && (
        <div className="mb-4">
          <h3 className="text-sm font-semibold text-gg-gray-300 uppercase tracking-wider mb-2">Description</h3>
          <p className="text-sm text-gg-gray-400 leading-relaxed whitespace-pre-line">{listing.description}</p>
        </div>
      )}

      {/* External link */}
      {(listing.bidding_url || listing.source_url) && (
        <a
          href={listing.bidding_url || listing.source_url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-2 w-full py-3 bg-gg-pink text-gg-black font-semibold rounded-xl hover:bg-gg-pink/80 transition text-sm mb-4"
        >
          <ExternalLink size={16} />
          {isAuction || listing.bidding_url ? 'View Auction' : 'View Listing'}
        </a>
      )}

      {/* Rescrape Button — GG Admin only */}
      {userAccountType === 'groundgoat_admin' && listing.source_url && (
        <div>
          {rescrapeResult ? (
            <div className={`px-4 py-3 rounded-xl text-xs font-medium ${
              rescrapeResult.success ? 'bg-green-500/10 text-green-400 border border-green-500/20' : 'bg-red-500/10 text-red-400 border border-red-500/20'
            }`}>
              {rescrapeResult.message}
            </div>
          ) : (
            <button
              onClick={async () => {
                setRescraping(true)
                setRescrapeResult(null)
                try {
                  const res = await fetchWithAuth(`${API_URL}/api/admin/listings/${listingId}/rescrape`, { method: 'POST' })
                  const data = await res.json()
                  setRescrapeResult({
                    success: data.success,
                    message: data.success ? 'Sent to staging for review' : (data.message || data.detail || 'Rescrape failed'),
                  })
                } catch (err) {
                  setRescrapeResult({ success: false, message: 'Failed to contact server' })
                }
                setRescraping(false)
              }}
              disabled={rescraping}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl border text-xs font-semibold transition disabled:opacity-50 btn-fill-gray"
            >
              {rescraping ? (
                <><Loader2 size={14} className="animate-spin" /> Rescraping...</>
              ) : (
                <><RefreshCw size={14} /> Rescrape Listing</>
              )}
            </button>
          )}
        </div>
      )}

      {/* Incomplete Banner */}
      {listing.is_incomplete && (
        <div className="bg-orange-500/10 border border-orange-500/30 rounded-xl px-4 py-3 mb-4">
          <div className="text-orange-400 font-semibold text-sm">Details Coming Soon</div>
          <div className="text-orange-400/70 text-xs mt-1">
            Tract details will be available closer to the auction date. Check back soon for boundaries, soil ratings, and per-tract acreage.
          </div>
        </div>
      )}

      {/* Tracts */}
      {listing.tracts && listing.tracts.length > 0 && !listing.is_incomplete && (
        <div>
          <h3 className="text-sm font-semibold text-gg-gray-300 uppercase tracking-wider mb-3">
            Tracts ({listing.tracts.length})
          </h3>
          <div className="space-y-3">
            {/* Always numerical order, Tract 1 first (owner 9/11): the API now
                orders them too, but never trust payload order for this. */}
            {[...listing.tracts].sort((a, b) => (a.tract_number || 0) - (b.tract_number || 0)).map((tract, index) => {
              const tractPrice = apiTractPrice(tract)
              const handleTractClick = () => {
                if (onTractSelected) {
                  // Mirror the field shape that ExploreMap.createMarker
                  // produces for map-pin clicks (see ExploreMap.tsx where
                  // saleData is built). PortalTractDetail reads landType
                  // / landTypes / pctTillable / etc. to render badges +
                  // sub-stats — without these the panel shows fewer
                  // chips when opened from the listing pane than from
                  // the map.
                  onTractSelected({
                    id: tract.id,
                    listingId: listing.id,
                    tractId: tract.id,
                    auctionDate: listing.auction_datetime || listing.auction_date,
                    totalAcres: tract.total_acres,
                    tillableAcres: tract.tillable_acres,
                    pctTillable: tract.pct_tillable,
                    companyName: getCompanyName(),
                    salePrice: tract.sale_price,
                    // The tract's ONE price (owner 11/17): never the
                    // listing's whole asking price as this tract's.
                    askingPrice: tract.price_scope === 'listing' ? null : (tract.asking_price ?? (listing.tracts?.length === 1 ? listing.asking_price : null)),
                    pricePerAcre: tractPrice.pricePerAcre,
                    pricePerTillableAcre: tractPrice.pricePerTillableAcre,
                    pricePerSoilRating: tractPrice.pricePerSoilRating,
                    price: tractPrice,
                    county: listing.county,
                    state: listing.state,
                    township: tract.township,
                    soilRating: tract.soil_rating,
                    soilRatingType: tract.soil_rating_type,
                    landType: tract.land_type,
                    landTypes: tract.land_types,
                    polygonCoordinates: tract.polygon_coordinates,
                    latitude: (tract as any).latitude ?? null,
                    longitude: (tract as any).longitude ?? null,
                    saleStatus: tract.sale_status || listing.status,
                    listingType: listing.listing_type,
                    sourceUrl: tract.source_url,
                  })
                }
              }

              return (
                <div
                  key={tract.id || index}
                  className={`bg-white/[0.03] rounded-xl overflow-hidden border border-white/5 ${onTractSelected ? 'hover:border-gg-pink/20 hover:bg-white/[0.06] cursor-pointer group' : ''} transition`}
                  onClick={onTractSelected ? handleTractClick : undefined}
                >
                  {/* Tract Image */}
                  {(tract.marketing_image_url || tract.image_url) && (
                    <div className="relative h-32 w-full bg-gg-gray-800">
                      <img
                        src={wideMarketingImage(tract.marketing_image_url) || tract.image_url}
                        alt={`Tract ${tract.tract_number || index + 1}`}
                        className="w-full h-full object-cover"
                        onError={(e) => { (e.target as HTMLImageElement).src = FALLBACK_IMAGE }}
                      />
                    </div>
                  )}

                  {/* Tract body — subtle dark gradient, same as the
                      listing/watchlist cards (#1a1a1a → #3a3a3a). */}
                  <div className="p-4 bg-gradient-to-b from-gg-gray-800 to-[#222222] text-white">
                    {/* Tract Header */}
                    <div className="flex items-center justify-between mb-3">
                      <span className={`text-sm font-semibold ${onTractSelected ? 'group-hover:text-gg-pink' : ''} transition`}>
                        Tract {tract.tract_number || index + 1}
                      </span>
                      <div className="flex items-center gap-2">
                        {tract.land_type && (
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold text-white ${LAND_TYPE_COLORS[tract.land_type] || 'bg-gg-pink'}`}>
                            {tract.land_type}
                          </span>
                        )}
                        {tract.sale_status && ['sold', 'no_sale', 'pending'].includes(tract.sale_status.toLowerCase()) && (() => {
                          const badge = getStatusBadge(tract.sale_status, listing.listing_type)
                          return (
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${badge.className}`}>
                              {badge.label}
                            </span>
                          )
                        })()}
                      </div>
                    </div>

                    {/* Tract Stats */}
                    <div className="grid grid-cols-4 gap-2 text-center">
                      {shownValue(formatAcres(tract.total_acres)) && (
                      <div>
                        <div className="text-sm font-semibold text-white">{formatAcres(tract.total_acres)}</div>
                        <div className="text-[10px] text-gg-gray-300">Acres</div>
                      </div>
                      )}
                      {tract.tillable_acres ? (() => {
                        const tillableFmt = formatTillable(tract.total_acres, tract.tillable_acres, tract.pct_tillable)
                        return (
                          <div>
                            <div className="text-sm font-semibold text-white">{tillableFmt.acresText}</div>
                            <div className="text-[10px] text-gg-gray-300">Tillable{tillableFmt.pctText ? ` · ${tillableFmt.pctText}` : ''}</div>
                          </div>
                        )
                      })() : null}
                      {tract.soil_rating && tillablePctShown(tract.total_acres, tract.tillable_acres, tract.pct_tillable) ? (
                        <div>
                          <div className="text-sm font-semibold text-white">{fmtRating(tract.soil_rating)}</div>
                          <div className="text-[10px] text-gg-gray-300">{soilRatingLabel(tract)}</div>
                        </div>
                      ) : null}
                      {tractPrice.mode === 'total' && tractPrice.totalPrice ? (
                        <div>
                          <div className="text-sm font-semibold text-gg-pink">{formatCurrency(tractPrice.totalPrice)}</div>
                          <div className="text-[10px] text-gg-gray-300">{totalLabelFor(tractPrice)}</div>
                        </div>
                      ) : tractPrice.pricePerAcre ? (
                        <div>
                          <div className="text-sm font-semibold text-gg-pink">{formatCurrency(tractPrice.pricePerAcre)}</div>
                          <div className="text-[10px] text-gg-gray-300">{tractPrice.basis === 'asking' ? 'Asking $/Acre' : '$/Acre'}{tractPrice.scope === 'listing' ? ' (listing)' : ''}</div>
                        </div>
                      ) : null}
                    </div>

                    {/* Find Comparables */}
                    {onFindComparables && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          onFindComparables(
                            tract.id,
                            tract.county_name || listing.county,
                            tract.state_abbr || listing.state
                          )
                        }}
                        className="mt-3 flex items-center justify-center gap-2 w-full py-2 border rounded-lg transition text-xs font-medium btn-fill-pink"
                      >
                        <BarChart3 size={14} />
                        Find Comparables
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </motion.div>
  )
}