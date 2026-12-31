'use client'

import AddToCalendarButton from '@/components/AddToCalendarButton'
import { useState, useCallback, useEffect, useRef } from 'react'
import { motion } from 'framer-motion'
import Image from 'next/image'
import AuctionCountdown from '@/components/AuctionCountdown'
import { X, Calendar, Building2, DollarSign, Loader2, MapPin, Bookmark, Pencil, Search } from 'lucide-react'
import Link from 'next/link'
import PortalListingDetail from './PortalListingDetail'
import { getStatusBadge } from '@/lib/listingStatusBadge'
import { shownAcres } from '@/lib/shownAcres'
import { soldFigures } from '@/lib/soldFigures'
import { formatAcres, toNum } from '@/lib/format'
import { formatTillable, tillablePctShown } from '@/lib/tillable'
import { listingMatchesSearch } from '@/lib/listingSearch'
import { soilRatingLabel } from '@/lib/soilRatingLabel'
import { formatStateList } from '@/lib/stateAccess'
import { listingPriceMode, totalPriceOf, totalPriceLabel } from '@/lib/priceDisplay'
import { formatAuctionDateForViewer, formatAuctionTimeForViewer } from '@/lib/auctionTime'
import { fmtCount, fmtMoney, fmtRating } from '@/lib/numberFormat'
import { shownValue, soilRatingShown, firstShown } from '@/lib/missingValue'

type TabType = 'auctions' | 'private_treaty' | 'results'

interface Listing {
  id: string
  county: string
  state: string
  total_acres: number
  sold_acres?: number | string | null
  listing_type: string
  status: string
  auction_datetime?: string
  auction_date?: string
  primary_image_url?: string
  marketing_image_url?: string
  asking_price?: number
  sale_price?: number
  price_per_acre?: number
  company?: { id: string; name: string }
  company_name?: string
  tract_count?: number
  tracts?: { id: string; tillable_acres?: number; soil_rating?: number; csr2?: number; total_acres?: number; price_per_acre?: number; soil_rating_type?: string | null }[]
  is_incomplete?: boolean
  incomplete_reason?: string
  watch_count?: number
}

interface PortalListPanelProps {
  listings: Listing[]
  loading: boolean
  activeTab: TabType
  onClose: () => void
  onTractSelected?: (tract: any) => void
  /** Forwarded to PortalListingDetail — fired when the listing's
      full payload (including tract polygons) finishes loading.
      Lets the access page zoom the map to the first tract. */
  onListingLoaded?: (listing: any) => void
  onFindComparables?: (tractId: string, county: string, state: string) => void
  activeFilters?: { stateFilter: string; countyFilters: string[] }
  onClearFilters?: () => void
  userAccountType?: string
  watchlistIds?: Set<string>
  onToggleWatchlist?: (listingId: string) => void
  /** Premium_state gate (owner 2026-09-15, item 18): non-null = this
      user only sees these states — drives the scope line under the
      tab title and the restricted empty-state copy. null = unlimited
      (staff/firms). See @/lib/stateAccess. */
  allowedStates?: string[] | null
  /** Paged loading (owner: no cap on Auctions / Results). The page owns the
      data; the panel shows a sentinel at the bottom of the scroll area that
      calls onLoadMore() while hasMore && !loadingMore. */
  hasMore?: boolean
  loadingMore?: boolean
  onLoadMore?: () => void
  /** True while a server-side search refetch is in flight. */
  searching?: boolean
  /** Raw (un-debounced) search text, so the page can search the server. */
  onSearchChange?: (q: string) => void
  /** Total rows matching the current server-side filters, when known. */
  total?: number | null
}

const FALLBACK_IMAGE = 'https://images.unsplash.com/photo-1500382017468-9049fed747ef?w=600'

// Landscape twin of a marketing image (same file name + '-wide.jpg', written by
// the staging service beside the portrait one). Used for wide boxes.
function wideMarketingImage(url?: string | null): string | null {
  if (!url || !/\.jpg$/i.test(url)) return null
  return url.replace(/\.jpg$/i, '-wide.jpg')
}


const TAB_TITLES: Record<TabType, string> = {
  auctions: 'Upcoming Auctions',
  private_treaty: 'Private Treaty',
  results: 'Recent Results',
}

// Tab-appropriate noun for the restricted scope line / empty-state copy
// (spec §4): "Illinois auctions", "No results in Illinois right now...".
const TAB_NOUNS: Record<TabType, string> = {
  auctions: 'auctions',
  private_treaty: 'listings',
  results: 'results',
}

// Viewer's own time zone (owner 11/24); midnight in the auction's zone = no time.
function formatDate(listing: Listing): string {
  const raw = listing.auction_datetime || listing.auction_date
  return raw ? formatAuctionDateForViewer(raw, listing.state) : ''
}

function formatTime(listing: Listing): string {
  return formatAuctionTimeForViewer(listing.auction_datetime, listing.state)
}

function formatPrice(price?: number): string {
  if (!price) return '—'
  return fmtMoney(price)
}

export function getListingTillableAcres(tracts?: { tillable_acres?: number; total_acres?: number }[]): number | null {
  if (!tracts?.length) return null
  // toNum, not raw +. The API sends DECIMALs as strings, so `0 + "59.94"`
  // concatenated to "059.94" — the leading zero the owner reported — and a
  // two-tract listing silently produced a nonsense total. See lib/format.ts.
  // getListingSoilRating below already did this correctly with Number();
  // these two sums were the ones that missed it.
  const total = tracts.reduce((sum, t) => sum + (toNum(t.tillable_acres) ?? 0), 0)
  return total > 0 ? total : null
}

function getListingAvgPricePerAcre(listing: Listing): { avg: number | null; isAverage: boolean } {
  // The listing's ONE $/acre (owner 11/17): the backend's figure — Σ price ÷
  // Σ acres over its sold tracts that have a price (display_price_per_acre
  // also carries the asking rate). Never a client average of tract $/acre,
  // which weighted a 2-acre tract like a 500-acre one.
  const listingPpa = toNum((listing as { display_price_per_acre?: number | null }).display_price_per_acre)
    ?? toNum(listing.price_per_acre)
  return { avg: listingPpa || null, isAverage: !!listingPpa && (listing.tract_count || 1) > 1 }
}

export function getListingSoilRating(tracts?: { tillable_acres?: number; total_acres?: number; soil_rating?: number; csr2?: number }[]): number | null {
  if (!tracts?.length) return null
  let weightedSum = 0
  let totalWeight = 0
  for (const t of tracts) {
    // Owner 11/21 (4b): a tract whose tillable % is not shown has no rating.
    if (!tillablePctShown(t.total_acres, t.tillable_acres, null)) continue
    const r = Number(t.soil_rating) > 0 ? Number(t.soil_rating) : (Number(t.csr2) > 0 ? Number(t.csr2) : null)
    if (r === null) continue
    const w = Number(t.tillable_acres) > 0 ? Number(t.tillable_acres) : Number(t.total_acres)
    if (!(w > 0)) continue
    weightedSum += r * w
    totalWeight += w
  }
  if (totalWeight === 0) return null
  // Unrounded; printed once with fmtRating (owner 12/21).
  return weightedSum / totalWeight
}

function ListingCard({ listing, activeTab, onClick, isWatchlisted, onToggleWatchlist, isAdmin }: { listing: Listing; activeTab: TabType; onClick: () => void; isWatchlisted?: boolean; onToggleWatchlist?: (id: string) => void; isAdmin?: boolean }) {
  const hasCompany = !!(listing.company?.name || listing.company_name)
  // Each failed load steps to the next candidate: marketing image → tract
  // image → stock photo. Previously one error jumped straight to the stock
  // photo, and if that failed too (owner 10/16: fast scrolling on Auctions /
  // Results while the image resizer was overloaded) the card was left showing
  // a broken-image icon. Past the last candidate we render no <Image> at all,
  // so the card's grey background shows instead.
  const imgCandidates = [
    wideMarketingImage(listing.marketing_image_url),
    listing.primary_image_url,
    FALLBACK_IMAGE,
  ].filter((u, i, arr): u is string => !!u && arr.indexOf(u) === i)
  const [imgIndex, setImgIndex] = useState(0)
  const imgSrc = imgCandidates[imgIndex]
  const handleImgError = useCallback(() => setImgIndex((i) => i + 1), [])

  return (
    <div
      onClick={hasCompany ? onClick : undefined}
      className={`bg-white/[0.03] rounded-xl overflow-hidden border border-transparent transition ${
        hasCompany ? 'hover:bg-white/[0.06] hover:border-gg-pink/20 cursor-pointer group' : 'opacity-80'
      }`}
    >
      {/* Image */}
      <div className="relative h-36 w-full bg-gg-gray-800">
        {imgSrc && (
          <Image
            key={imgSrc}
            src={imgSrc}
            alt={`${listing.county}, ${listing.state}`}
            fill
            className="object-cover"
            sizes="500px"
            quality={70}
            onError={handleImgError}
          />
        )}
        {/* Bookmark button */}
        {onToggleWatchlist && (
          <button
            onClick={(e) => { e.stopPropagation(); onToggleWatchlist(listing.id) }}
            className="absolute top-2 left-2 p-2 bg-black/40 backdrop-blur-sm rounded-lg hover:bg-black/60 transition z-10"
          >
            <Bookmark size={14} className={isWatchlisted ? 'text-gg-pink fill-gg-pink' : 'text-white'} />
          </button>
        )}
        {/* Add to Calendar (owner 10/23): beside every watchlist button */}
        {onToggleWatchlist && activeTab !== 'results' && (
          <div className="absolute top-2 left-12 z-10">
            <AddToCalendarButton listingId={listing.id} />
          </div>
        )}
        {/* "x watching" attached to the watchlist button (owner 9/13): same row, right of it */}
        {!!listing.watch_count && (
          <span className={`absolute top-2 ${onToggleWatchlist && activeTab !== 'results' ? 'left-[88px]' : 'left-12'} z-10 h-[30px] flex items-center px-2 rounded-lg bg-black/40 backdrop-blur-sm text-white text-xs font-semibold pointer-events-none`}>
            {listing.watch_count} watching
          </span>
        )}
        {listing.is_incomplete && (
          <span className="absolute top-2 left-2 text-[10px] px-2 py-1 rounded-full font-bold uppercase bg-orange-500/90 text-white shadow-lg">
            Details Coming Soon
          </span>
        )}
        {listing.status?.toLowerCase() !== 'live' && (
          <AuctionCountdown variant="card" value={listing.auction_datetime || listing.auction_date} />
        )}
        {(() => {
          // Always show a status badge so card and detail-page badges
          // tell the same story; getStatusBadge picks the right color
          // (sold→pink, auction→blue, live→green, etc.) to match the
          // map pin palette.
          const badge = getStatusBadge(listing.status, listing.listing_type)
          return (
            <span
              className={`absolute top-2 right-2 text-[10px] px-2 py-0.5 rounded-full font-semibold uppercase shadow-lg ${badge.className}`}
            >
              {badge.label}
            </span>
          )
        })()}
      </div>

      {/* Card body — subtle dark gradient: #1a1a1a top → #3a3a3a
          (gg-gray-600) bottom. Enough delta to pop off the black panel
          but stays in the dark zone, so all text stays light. */}
      <div className="p-4 bg-gradient-to-b from-gg-gray-800 to-[#222222] text-white">
        {/* Title */}
        <div className={`text-sm font-semibold ${hasCompany ? 'group-hover:text-gg-pink' : ''} transition`}>
          {shownAcres(listing, listing.total_acres).acres ? `${formatAcres(shownAcres(listing, listing.total_acres).acres ?? undefined)} ${shownAcres(listing, listing.total_acres).sold ? 'sold ac' : 'ac'} — ` : ''}{listing.county}
        </div>
        <div className="text-xs text-gg-gray-300 mt-0.5 flex items-center gap-1">
          <MapPin size={11} />
          {listing.county}, {listing.state}
        </div>

        {/* Company */}
        {firstShown(listing.company?.name, listing.company_name) && (
          <div className="text-xs text-gg-gray-300 flex items-center gap-1 mt-2">
            <Building2 size={11} />
            {firstShown(listing.company?.name, listing.company_name)}
          </div>
        )}

        {/* Watch count */}

        {/* Admin: Edit Listing shortcut */}
        {isAdmin && (
          <Link
            href={`/admin/listings/${listing.id}`}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 mt-2 text-[10px] font-semibold text-gg-pink/70 hover:text-gg-pink transition"
          >
            <Pencil size={10} />
            Edit Listing
          </Link>
        )}

        {/* Auction date/time - prominent calendar style for auctions */}
        {activeTab === 'auctions' && (
          <div className="flex items-center gap-3 mt-3 bg-gg-pink/10 rounded-lg px-3 py-2.5 -mx-1 border border-gg-pink/30">
            <div className="flex items-center justify-center bg-gg-pink rounded-lg w-11 h-11 shrink-0">
              <span className="text-sm font-black text-white">
                {formatAuctionDateForViewer(listing.auction_datetime || listing.auction_date, listing.state, { weekday: 'short' }).toUpperCase()}
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-sm font-bold text-white">{formatDate(listing)}{formatTime(listing) ? ` at ${formatTime(listing)}` : ''}</span>
            </div>
          </div>
        )}

        {/* Stats row. Owner 12/26: a figure we don't have is not shown (no
            "Acres —"), and when no tile shows the strip itself (border,
            padding) does not render either. */}
        {(() => {
          const isAuction = activeTab === 'auctions'
          const shown = shownAcres(listing, listing.total_acres)
          const showAcres = !!shown.acres
          const showTracts = !listing.is_incomplete && !!listing.tract_count
          // A price over the sold tracts only: the figures beside it are that same set.
          const sold = soldFigures(listing)
          const tillableFmt = !isAuction || listing.is_incomplete ? null
            : !sold ? formatTillable(listing.total_acres, getListingTillableAcres(listing.tracts), null)
              : sold.tillableAcres ? formatTillable(sold.acres, sold.tillableAcres, sold.pctTillable) : null
          const showTillable = !!tillableFmt && !!shownValue(tillableFmt.acresText)
          // Soil rating: dash only on ground we know (soilRatingShown) — an
          // incomplete or unmapped listing shows no rating tile.
          const tillKnown = !listing.is_incomplete && !!listing.tracts?.some((tr) => tr.tillable_acres != null && String(tr.tillable_acres) !== '')
          const rating = listing.is_incomplete ? null : sold ? sold.soilRating : getListingSoilRating(listing.tracts)
          const showRating = isAuction && soilRatingShown(rating, tillKnown && !sold ? (getListingTillableAcres(listing.tracts) ?? 0) : sold?.tillableAcres ?? null)
          const priceValue = !isAuction
            ? shownValue(formatPrice(activeTab === 'private_treaty' ? listing.asking_price : listing.sale_price)) : null
          if (!showAcres && !showTracts && !showTillable && !showRating && !priceValue) return null
          return (
        <div className={`grid ${isAuction ? 'grid-cols-4' : 'grid-cols-3'} gap-2 pt-3 mt-3 border-t border-white/15`}>
          {showAcres && (
          <div>
            <div className="text-[10px] text-gg-gray-300">{shown.sold ? shown.label : 'Acres'}</div>
            <div className="text-sm font-semibold text-white">{formatAcres(shown.acres ?? undefined)}</div>
          </div>
          )}
          {showTracts && (
            <div>
              <div className="text-[10px] text-gg-gray-300">Tracts</div>
              <div className="text-sm font-semibold text-white">{listing.tract_count}</div>
            </div>
          )}
          {showTillable && tillableFmt && (
            <div>
              <div className="text-[10px] text-gg-gray-300">Tillable</div>
              <div className="text-sm font-semibold text-white">{tillableFmt.acresText}</div>
              {tillableFmt.pctText ? (
                <div className="text-[10px] text-gg-gray-300">{tillableFmt.pctText}</div>
              ) : null}
            </div>
          )}
          {showRating && (
            <div>
              <div className="text-[10px] text-gg-gray-300">{soilRatingLabel(sold?.ratingType ? { soil_rating_type: sold.ratingType } : null, listing.tracts)}</div>
              <div className="text-sm font-semibold text-white">{fmtRating(rating)}</div>
            </div>
          )}
          {/* Owner 12/26: no price on file → no "Asking —" / "Sold —" tile; a
              sold card then shows its Sold badge and the date line below only. */}
          {priceValue && (
            <div>
              <div className="text-[10px] text-gg-gray-300">
                {activeTab === 'private_treaty' ? 'Asking' : 'Sold'}
              </div>
              <div className="text-sm font-semibold text-white">{priceValue}</div>
            </div>
          )}
        </div>
          )
        })()}

        {/* Results: price per acre + date.

            OWNER BUG (2026-07-31): this whole block used to be
            `return ppa.avg ? (...) : null`, so a listing with no price —
            a NO SALE, or a sold auction whose price hasn't been entered
            yet — lost its AUCTION DATE along with the price. The date is
            essential on every results card regardless of outcome (owner:
            "even if it's a no_sale auction, the date needs to be on the
            card"), so the row now always renders whenever there IS a
            date, and only the $/ac part is conditional. */}
        {activeTab === 'results' && (() => {
          const ppa = getListingAvgPricePerAcre(listing)
          const date = formatDate(listing)
          // Owner 11/4: small or non-ag ground shows the total, labelled as such.
          const lv = listing as { price_mode?: 'per_acre' | 'total'; display_total_price?: number | null }
          const lump = (lv.price_mode ?? listingPriceMode(listing)) === 'total' ? (lv.display_total_price ?? totalPriceOf(listing)) : null
          if (!ppa.avg && !lump && !date) return null
          return (
            <div className="mt-3 pt-2 border-t border-white/15">
              <div className="flex items-center gap-1.5 text-xs">
                {lump ? (
                  <>
                    <DollarSign size={12} className="text-gg-gray-300" />
                    <span className="text-gg-pink font-bold text-sm">{formatPrice(lump)}</span>
                    <span className="text-gg-gray-300">{totalPriceLabel(listing.sale_price ? 'sold' : 'asking').toLowerCase()}</span>
                    {date && <span className="text-gg-gray-300">· {date}</span>}
                  </>
                ) : ppa.avg ? (
                  <>
                    <DollarSign size={12} className="text-gg-gray-300" />
                    <span className="text-gg-pink font-bold text-sm">{formatPrice(ppa.avg)}/ac</span>
                    {date && <span className="text-gg-gray-300">· {date}</span>}
                  </>
                ) : (
                  <>
                    <Calendar size={12} className="text-gg-gray-300" />
                    <span className="text-gg-gray-300">{date}</span>
                  </>
                )}
              </div>
              {(soldFigures(listing)?.label || (!lump && ppa.avg && ppa.isAverage)) && (
                <div className="text-[10px] text-gg-gray-300 mt-1 italic">{soldFigures(listing)?.label ?? `Avg of ${listing.tract_count || listing.tracts?.length} tracts`}</div>
              )}
            </div>
          )
        })()}
      </div>
    </div>
  )
}

export default function PortalListPanel({ listings, loading, activeTab, onClose, onTractSelected, onListingLoaded, onFindComparables, activeFilters, onClearFilters, userAccountType, watchlistIds, onToggleWatchlist, allowedStates, hasMore, loadingMore, onLoadMore, searching, onSearchChange, total }: PortalListPanelProps) {
  const [selectedListingId, setSelectedListingId] = useState<string | null>(null)
  // Free-text search over the panel's listings (owner ask 2026-07-28 — parity
  // with the mobile Auctions/Results screens). Filters CLIENT-SIDE over the
  // already-fetched page; it deliberately does not refetch, so typing is
  // instant and costs no API calls. Shared matcher: @/lib/listingSearch.
  const [searchQuery, setSearchQuery] = useState('')
  const visibleListings = listings.filter(l => listingMatchesSearch(l, searchQuery))

  // The client filter above is instant over rows already loaded; this lifts the
  // query to the page, which debounces and searches the server so auctions
  // beyond the loaded rows are found too.
  const updateSearch = (q: string) => {
    setSearchQuery(q)
    onSearchChange?.(q)
  }

  // Infinite scroll: sentinel at the bottom of the list, observed against the
  // scrolling content div. Re-subscribes after each load so a sentinel that is
  // still on screen (short page) triggers the next page immediately.
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const onLoadMoreRef = useRef(onLoadMore)
  onLoadMoreRef.current = onLoadMore
  const canLoadMore = !!hasMore && !loadingMore && !searching && !loading && !selectedListingId
  useEffect(() => {
    const sentinel = sentinelRef.current
    const root = scrollRef.current
    if (!canLoadMore || !sentinel || !root || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => { if (entries.some(e => e.isIntersecting)) onLoadMoreRef.current?.() },
      { root, rootMargin: '400px' },
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [canLoadMore, listings.length, visibleListings.length])

  return (
    <motion.div
      initial={{ x: -500 }}
      animate={{ x: 0 }}
      exit={{ x: -500 }}
      transition={{ type: 'spring', damping: 28, stiffness: 300 }}
      data-gg-left-panel="" className="fixed top-0 left-0 bottom-0 w-[480px] z-[510] bg-black border-r border-white/10 shadow-2xl flex flex-col"
    >
      {/* Header */}
      <div className="pt-8 px-5 pb-4 border-b border-white/5 shrink-0">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">
            {selectedListingId ? (() => {
              const selectedListing = listings.find(l => l.id === selectedListingId)
              const detailTitle = selectedListing?.listing_type === 'auction' ? 'Auction Detail' : 'Listing Detail'
              return detailTitle
            })() : TAB_TITLES[activeTab]}
          </h2>
          <button
            onClick={() => {
              if (selectedListingId) {
                setSelectedListingId(null)
              } else {
                onClose()
              }
            }}
            className="w-8 h-8 rounded-lg bg-white/5 flex items-center justify-center hover:bg-white/10 transition"
          >
            <X size={16} className="text-gg-gray-400" />
          </button>
        </div>
        {/* Restricted-user scope line (spec §4): "Illinois auctions" /
            "Illinois & Iowa auctions" — only for a premium_state
            subscriber, and only on the list view (the detail view has
            its own listing's county/state subtitle already). */}
        {!selectedListingId && allowedStates && allowedStates.length > 0 && (
          <p className="text-[11px] text-gg-gray-500 uppercase tracking-wide mt-1">
            {formatStateList(allowedStates)}{' '}
            {TAB_NOUNS[activeTab]}
          </p>
        )}
        {/* Free-text search (owner ask 2026-07-28, mobile parity). Hidden in
            the listing-detail view, where there's no list to filter. */}
        {!selectedListingId && (
          <div className="relative mt-3">
            <Search
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gg-gray-500 pointer-events-none"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => updateSearch(e.target.value)}
              placeholder="Search by county, state, or company..."
              aria-label="Search listings"
              className="w-full bg-white/5 border border-white/10 rounded-lg pl-9 pr-9 py-2 text-sm text-white placeholder:text-gg-gray-500 focus:outline-none focus:border-gg-pink/50 transition"
            />
            {/* Placeholder deliberately says only "county, state" (owner
                2026-07-28) — auctioneer/company IS still matched by
                listingMatchesSearch, we just don't advertise it in the hint.
                Clear button renders only when there's text, so it's never
                dead chrome. */}
            {searchQuery && (
              <button
                onClick={() => updateSearch('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md flex items-center justify-center text-gg-gray-400 hover:text-white hover:bg-white/10 transition"
              >
                <X size={14} />
              </button>
            )}
          </div>
        )}
        {/* Owner 11/2: the "x of y" count only while a search or a map
            filter is narrowing the list; never on the plain list. */}
        {!selectedListingId && !loading
          && (searchQuery.trim() !== '' || !!activeFilters?.stateFilter || (activeFilters?.countyFilters?.length ?? 0) > 0)
          && (searching || (typeof total === 'number' && total > 0)) && (
          <p className="text-[11px] text-gg-gray-500 mt-2">
            {searching
              ? 'Searching…'
              : `${fmtCount(Math.min(listings.length, total as number))} of ${fmtCount(total)}`}
          </p>
        )}
        {/* Active filters display with clear button */}
        {!selectedListingId && activeFilters && (activeFilters.stateFilter || activeFilters.countyFilters.length > 0) && (
          <div className="flex items-center justify-between mt-2">
            <p className="text-xs text-gg-gray-400">
              Showing{activeFilters.stateFilter ? ` ${activeFilters.stateFilter}` : ''}{activeFilters.countyFilters.length > 0 ? ` · ${activeFilters.countyFilters.join(', ')}` : ''}
            </p>
            {onClearFilters && (
              <button
                onClick={onClearFilters}
                className="text-xs text-gg-pink hover:text-gg-pink/80 font-medium transition"
              >
                Clear Filters
              </button>
            )}
          </div>
        )}
      </div>

      {/* Content */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-4">
        {selectedListingId ? (
          <PortalListingDetail
            listingId={selectedListingId}
            onBack={() => setSelectedListingId(null)}
            onTractSelected={(tract) => {
              onTractSelected?.(tract)
            }}
            onListingLoaded={onListingLoaded}
            onFindComparables={onFindComparables}
            userAccountType={userAccountType}
            isWatchlisted={watchlistIds?.has(selectedListingId!)}
            onToggleWatchlist={onToggleWatchlist}
          />
        ) : loading ? (
          <div className="flex items-center justify-center h-40">
            <Loader2 className="animate-spin text-gg-pink" size={28} />
          </div>
        ) : visibleListings.length === 0 ? (
          <div className="text-center text-gg-gray-500 py-12">
            {/* Distinguish "your search matched nothing" from "there's nothing
                here at all" — otherwise a stray query looks like missing data. */}
            {searchQuery.trim() ? (
              <>
                <p className="text-sm">No listings match &ldquo;{searchQuery.trim()}&rdquo;</p>
                <button
                  onClick={() => updateSearch('')}
                  className="mt-2 text-xs text-gg-pink hover:text-gg-pink/80 font-medium transition"
                >
                  Clear search
                </button>
              </>
            ) : allowedStates && allowedStates.length > 0 && listings.length === 0 ? (
              <p className="text-sm">No {TAB_NOUNS[activeTab]} in {formatStateList(allowedStates)} right now — check back soon.</p>
            ) : (
              <p className="text-sm">No listings found</p>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {visibleListings.map(listing => (
              <ListingCard
                key={listing.id}
                listing={listing}
                activeTab={activeTab}
                onClick={() => setSelectedListingId(listing.id)}
                isWatchlisted={watchlistIds?.has(listing.id)}
                onToggleWatchlist={onToggleWatchlist}
                isAdmin={userAccountType === 'groundgoat_admin'}
              />
            ))}
          </div>
        )}
        {/* Scroll sentinel + "Loading more" row for paged lists. */}
        {!selectedListingId && !loading && listings.length > 0 && (hasMore || loadingMore) && (
          <>
            <div ref={sentinelRef} aria-hidden="true" className="h-px" />
            <div className="flex items-center justify-center gap-2 py-4 text-xs text-gg-gray-500">
              {loadingMore && <Loader2 className="animate-spin text-gg-pink" size={14} />}
              {loadingMore ? 'Loading more…' : ''}
            </div>
          </>
        )}
      </div>
    </motion.div>
  )
}