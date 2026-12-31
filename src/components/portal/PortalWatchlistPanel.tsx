'use client'

import AddToCalendarButton from '@/components/AddToCalendarButton'
import { useState, useCallback } from 'react'
import { motion } from 'framer-motion'
import Image from 'next/image'
import { X, Bookmark, Loader2, Calendar, Building2, MapPin } from 'lucide-react'
import { shownAcres } from '@/lib/shownAcres'
import { formatAcres } from '@/lib/format'
import { formatStateList } from '@/lib/stateAccess'
import { formatAuctionDateForViewer } from '@/lib/auctionTime'
import { fmtMoney } from '@/lib/numberFormat'
import { shownValue, firstShown } from '@/lib/missingValue'

const FALLBACK_IMAGE = 'https://images.unsplash.com/photo-1500382017468-9049fed747ef?w=600'

// Landscape twin of a marketing image (same file name + '-wide.jpg', written by
// the staging service beside the portrait one). Used for wide boxes.
function wideMarketingImage(url?: string | null): string | null {
  if (!url || !/\.jpg$/i.test(url)) return null
  return url.replace(/\.jpg$/i, '-wide.jpg')
}


interface WatchlistListing {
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
  company?: { id: string; name: string }
  company_name?: string
  tract_count?: number
}

interface PortalWatchlistPanelProps {
  listings: WatchlistListing[]
  loading: boolean
  onClose: () => void
  onRemoveListing: (listingId: string) => void
  onSelectListing: (listingId: string) => void
  /** Premium_state gate (owner 2026-09-15, item 18): non-null = this
      user only sees these states — drives the scope line under the
      header. null = unlimited (staff/firms). See @/lib/stateAccess. */
  allowedStates?: string[] | null
}

function formatDate(listing: WatchlistListing): string {
  const raw = listing.auction_datetime || listing.auction_date
  if (!raw) return ''
  return formatAuctionDateForViewer(raw, listing.state)
}

function formatPrice(price?: number): string {
  if (!price) return ''
  return fmtMoney(price)
}

function WatchlistCard({ listing, onRemove, onSelect }: {
  listing: WatchlistListing
  onRemove: (id: string) => void
  onSelect: (id: string) => void
}) {
  const [imgError, setImgError] = useState(false)
  const imgSrc = (!imgError && (wideMarketingImage(listing.marketing_image_url) || listing.primary_image_url)) || FALLBACK_IMAGE
  const handleImgError = useCallback(() => setImgError(true), [])
  const companyName = firstShown(listing.company?.name, listing.company_name)

  return (
    <div
      onClick={() => onSelect(listing.id)}
      className="bg-white/[0.03] rounded-xl overflow-hidden border border-transparent hover:bg-white/[0.06] hover:border-gg-pink/20 cursor-pointer group transition"
    >
      {/* Image with remove button */}
      <div className="relative h-32 w-full bg-gg-gray-800">
        <Image
          src={imgSrc}
          alt={`${listing.county}, ${listing.state}`}
          fill
          className="object-cover"
          sizes="450px"
          onError={handleImgError}
        />
        {/* Remove bookmark button */}
        <button
          onClick={(e) => { e.stopPropagation(); onRemove(listing.id) }}
          className="absolute top-2 right-2 p-2 bg-black/40 backdrop-blur-sm rounded-lg hover:bg-black/60 transition z-10"
          title="Remove from watchlist"
        >
          <Bookmark size={14} className="text-gg-pink fill-gg-pink" />
        </button>
        {/* Add to Calendar (owner 10/23): beside every watchlist button */}
        <div className="absolute top-2 right-12 z-10">
          <AddToCalendarButton listingId={listing.id} />
        </div>
      </div>

      {/* Card body — subtle dark gradient (#1a1a1a → #3a3a3a) matching
          the upcoming-auctions / private-treaty / results cards. */}
      <div className="p-3.5 bg-gradient-to-b from-gg-gray-800 to-[#222222] text-white">
        <div className="text-sm font-semibold group-hover:text-gg-pink transition">
          {shownAcres(listing, listing.total_acres).acres ? `${formatAcres(shownAcres(listing, listing.total_acres).acres ?? undefined)} ${shownAcres(listing, listing.total_acres).sold ? 'sold ac' : 'ac'} — ` : ''}{listing.county}
        </div>
        <div className="text-xs text-gg-gray-300 mt-0.5 flex items-center gap-1">
          <MapPin size={11} />
          {listing.county}, {listing.state}
        </div>

        {shownValue(companyName) && (
          <div className="text-xs text-gg-gray-300 flex items-center gap-1 mt-1.5">
            <Building2 size={11} />
            {companyName}
          </div>
        )}

        {/* Date or price */}
        {listing.listing_type === 'auction' && formatDate(listing) ? (
          <div className="flex items-center gap-1.5 text-xs text-gg-gray-300 mt-2">
            <Calendar size={11} className="text-gg-pink" />
            {formatDate(listing)}
          </div>
        ) : listing.asking_price ? (
          <div className="text-xs text-gg-pink font-semibold mt-2">
            {formatPrice(listing.asking_price)}
          </div>
        ) : null}
      </div>
    </div>
  )
}

export default function PortalWatchlistPanel({ listings, loading, onClose, onRemoveListing, onSelectListing, allowedStates }: PortalWatchlistPanelProps) {
  return (
    <motion.div
      initial={{ x: -480 }}
      animate={{ x: 0 }}
      exit={{ x: -480 }}
      transition={{ type: 'spring', damping: 28, stiffness: 300 }}
      data-gg-left-panel="" className="fixed top-0 left-0 bottom-0 w-[440px] z-[510] bg-black border-r border-white/10 shadow-2xl flex flex-col"
    >
      {/* Header */}
      <div className="pt-8 px-5 pb-4 border-b border-white/5 flex items-center justify-between shrink-0">
        <div>
          <h2 className="text-lg font-semibold">Watchlist</h2>
          <p className="text-xs text-gg-gray-400 mt-0.5">
            {listings.length} listing{listings.length !== 1 ? 's' : ''} saved
          </p>
          {/* Restricted-user scope line (spec §4). Watchlisted listings are
              already in-state (the user could only have watched one they
              could see) — this is informational, not a filter. */}
          {allowedStates && allowedStates.length > 0 && (
            <p className="text-[11px] text-gg-gray-500 uppercase tracking-wide mt-1">
              {formatStateList(allowedStates)} watchlist
            </p>
          )}
        </div>
        <button
          onClick={onClose}
          className="w-8 h-8 rounded-lg bg-white/5 flex items-center justify-center hover:bg-white/10 transition"
        >
          <X size={16} className="text-gg-gray-400" />
        </button>
      </div>

      {/* Cards */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {loading ? (
          <div className="flex items-center justify-center h-40">
            <Loader2 className="animate-spin text-gg-pink" size={28} />
          </div>
        ) : listings.length === 0 ? (
          <div className="text-center py-16">
            <Bookmark size={40} className="text-gg-gray-600 mx-auto mb-3" />
            <p className="text-sm text-gg-gray-500">No saved listings</p>
            <p className="text-xs text-gg-gray-600 mt-1">Tap the bookmark icon on any listing to save it here</p>
          </div>
        ) : (
          listings.map(listing => (
            <WatchlistCard
              key={listing.id}
              listing={listing}
              onRemove={onRemoveListing}
              onSelect={onSelectListing}
            />
          ))
        )}
      </div>
    </motion.div>
  )
}
