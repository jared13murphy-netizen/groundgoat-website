'use client'

import NotesTimeline from '@/components/notes/NotesTimeline'
import { rowPrice, totalLabelFor } from '@/lib/tractPrice'
import NotesStep from '@/components/notes/NotesStep'
import { DEFAULT_NOTES_PRINT, noteKeyForRow, noteItemsForReportBody, notesPrintBody, type NotesPrint } from '@/lib/notes'
import CardThumb from '@/components/CardThumb'
import { useState } from 'react'
import { motion } from 'framer-motion'
import { X, Mail, Trash2, Check, Mountain, ExternalLink, Download, Bookmark, Loader2 } from 'lucide-react'
import fetchWithAuth from '@/lib/fetchWithAuth'
import useFreshParcelFigures from '@/lib/useFreshParcelFigures'
import SaveReportChooser from './SaveReportChooser'
import reportJobEnqueue from '@/lib/reportJobs'
import { ensureReportAccess } from '@/lib/reportGate'
import { formatAcres } from '@/lib/format'
import { formatAuctionDateTimeForViewer } from '@/lib/auctionTime'
import { soilRatingLabel, perSoilRatingLabel, avgSoilRatingLabel } from '@/lib/soilRatingLabel'
import { rowPctTillable, rowCells, figShown, UPDATING } from '@/lib/parcelFigures'
import SubjectStrip from './SubjectStrip'
import CompSummaryGrid from '@/components/CompSummaryGrid'
import useServerCompTotals from '@/lib/useServerCompTotals'
import type { TractSaleData } from './PortalTractDetail'
import type { ServerDisplay } from '@/lib/parcelFigures'
import { fmtRowDate } from '@/lib/calendarDate'
import { titleCase } from '@/components/map/parcelDetailFields'
import { fmtMoney, fmtPct, fmtRating } from '@/lib/numberFormat'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

function fmt(val?: number | null): string {
  if (!val) return '—'
  return fmtMoney(val)
}

function fmtNum(val?: number | null): string {
  return fmtRating(val)
}

// A parcel sale's bare date is a calendar day; an auction's full timestamp
// keeps the viewer's clock (owner 11/17: comp cards showed sales a day early).
function fmtDate(dateStr?: string | null): string {
  return fmtRowDate(dateStr) ?? '—'
}

// Regrid's ll_uuid is a standard-shaped UUID. A parcel row's `id` (see
// ExploreMap.tsx buildParcelSale/buildDurableSale) is ll_uuid when the
// tile carried one, but falls back to a Regrid tile `path` string or the
// synthetic "parcel:lng,lat" click-point id when it didn't — neither of
// those is a real parcel identity the backend can look up by ll_uuid, so
// only forward values that actually look like one.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function asRealUuid(id: string | null | undefined): string | null {
  return id && UUID_RE.test(id) ? id : null
}

interface SubjectInfo {
  county?: string
  state?: string
  subject_acres?: number
  subject_tillable_acres?: number
  subject_pct_tillable?: number
  subject_soil_rating?: number
  subject_soil_rating_type?: string | null
  /** server figures: parcel subject is being re-measured */
  subject_remeasuring?: boolean | null
  /** server figures.display for a parcel subject — printed verbatim by SubjectStrip */
  subject_display?: ServerDisplay | null
  subject_ll_uuid?: string | null
  subject_township?: string
  subject_land_type?: string
  // IDs needed by the backend to fetch polygon/image/DEM for the PDF
  listing_id?: string | null
  tract_id?: string | null
  subject_auction_date?: string | null
  subject_company?: string | null
  /** 'parcel' when a Regrid parcel (not a tract) is the subject. */
  subject_kind?: string | null
  /** The saved tract (Map It) behind a saved-tract subject. */
  subject_cm_id?: string | null
}

interface PortalComparablesReportPanelProps {
  subjectInfo: SubjectInfo | null
  reportTracts: TractSaleData[]
  onRemoveTract: (id: string) => void
  /** Saves per-row notes (owner 2026-10-29); the page owns the rows. */
  onUpdateTract?: (id: string, patch: Partial<TractSaleData>) => void
  onClose: () => void
  onView3DTerrain?: (tractId: string, tractName: string) => void
  onViewListing?: (listingId: string) => void
  /** Owner 11/22: tapping a card flies the map to that item, highlights it and
   *  opens its details panel (parcel, tract or saved tract). */
  onFocusTract?: (t: TractSaleData) => void
}

export default function PortalComparablesReportPanel({ subjectInfo, reportTracts, onRemoveTract, onUpdateTract, onClose, onView3DTerrain, onViewListing, onFocusTract }: PortalComparablesReportPanelProps) {
  // Owner 11/3: parcel rows re-read their figures from the one parcel record
  // every time this panel opens — never the copy taken when the row was added.
  useFreshParcelFigures(reportTracts, onUpdateTract)
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [downloading, setDownloading] = useState(false)
  // The PDF job was accepted: 'Queued ✓' for a moment (busy until then).
  const [dlQueued, setDlQueued] = useState(false)
  // Owner 11/10: what the report prints from each item's notes timeline.
  const [notesPrint, setNotesPrint] = useState<NotesPrint>(DEFAULT_NOTES_PRINT)


  // The row's ONE price (owner 11/17, src/lib/tractPrice.ts): $/tillable
  // only when tillable >= 1 ac and >= 25% of the acres; $/rating only when
  // tillable >= 25% — the parcel panel's rule, on every row.
  // Parcel rows print the server's strings verbatim (owner 11/20, rowCells);
  // tract rows keep their own formatted numbers. null = nothing to print.
  const shownOrNull = (v: string | null) => (v && figShown(v) ? v : null)
  const getSale = (t: TractSaleData): string | null => {
    const c = rowCells(t, '')
    return shownOrNull(c ? c.sale : t.salePrice ? fmt(t.salePrice) : null)
  }
  const getPricePerTillable = (t: TractSaleData): string | null => {
    const c = rowCells(t, '')
    const v = rowPrice(t).pricePerTillableAcre
    return shownOrNull(c ? c.pricePerTillable : v ? fmt(v) : null)
  }
  const getPricePerSoil = (t: TractSaleData): string | null => {
    const c = rowCells(t, '')
    const v = rowPrice(t).pricePerSoilRating
    return shownOrNull(c ? c.pricePerRating : v ? fmt(v) : null)
  }

  // Build the report request body. Same shape for email + PDF download —
  // backend uses tract_id + subject info to pull polygon/image/DEM and
  // render the subject card and overview map in the PDF.
  const buildReportBody = () => ({
    listing_id: subjectInfo?.listing_id || null,
    tract_id: subjectInfo?.tract_id || null,
    subject_county: subjectInfo?.county || null,
    subject_state: subjectInfo?.state || null,
    // The parcel behind a parcel subject — the server re-reads its tillable /
    // soil rating from the one parcel source at enqueue time (owner 10/13).
    subject_ll_uuid: subjectInfo?.subject_ll_uuid || null,
    subject_cm_id: subjectInfo?.subject_cm_id || null,
    subject_acres: subjectInfo?.subject_acres ? String(subjectInfo.subject_acres) : null,
    subject_tillable_pct: subjectInfo?.subject_pct_tillable
      ? fmtPct(subjectInfo.subject_pct_tillable) : null,
    subject_soil_rating: subjectInfo?.subject_soil_rating != null ? String(subjectInfo.subject_soil_rating) : null,
    subject_auction_date: subjectInfo?.subject_auction_date || null,
    subject_company: subjectInfo?.subject_company || null,
    comparables: reportTracts.map(t => ({
      tract_id: t.tractId || t.id,
      county: t.county || '',
      state: t.state || '',
      total_acres: t.totalAcres,
      tillable_acres: t.tillableAcres,
      pct_tillable: rowPctTillable(t), // unrounded; the PDF rounds once (owner 12/21)
      soil_rating: t.soilRating,
      price_per_acre: t.pricePerAcre,
      price_per_tillable_acre: rowPrice(t).pricePerTillableAcre,
      price_per_soil_rating: rowPrice(t).pricePerSoilRating,
      sale_price: t.salePrice,
      auction_date: t.auctionDate,
      company_name: t.companyName,
      // A comparable is either one of our tracts (tractId set) or a raw
      // Regrid parcel (tractId null) — see the "either OUR TRACTS or a
      // raw Regrid PARCEL" comment on CompInlinePopup in ExploreMap.tsx.
      source: t.savedId ? 'saved' : t.tractId ? 'tract' : 'parcel',
      cm_id: t.savedId || null,
      // Owner 11/11: the parcel's real ll_uuid first (same rule as noteKeyForRow), so its notes print.
      ll_uuid: t.tractId || t.savedId ? null : (asRealUuid(t.llUuid) || asRealUuid(t.id)),
      owner: t.owner ?? null,
      latitude: t.latitude ?? null,
      longitude: t.longitude ?? null,
    })),
    // Notes timeline (owner 11/10): the server reads each item's timeline
    // itself; only the print choice goes up. Internal entries never print.
    notes_print: notesPrintBody(notesPrint),
  })

  // Fire-and-forget (owner, 2026-09-01: never trap the user on a
  // "Building..." button). This only enqueues the job — the floating
  // ReportJobsIndicator (root layout) owns polling, the download
  // hand-off, and the "sent" confirmation from here on, so the user is
  // free to close this panel or navigate away immediately.
  // Owner 11/3: save this report's recipe (subject + rows + notes) so it
  // can be reopened from Saved Projects. Email/Download save it too.
  // Owner 11/10: Save opens a small choice — Save report (the recipe, as
  // before) and/or Save as project. Saving never shows a failure: see
  // SaveReportChooser / src/lib/reportToProject.ts.
  const [chooserOpen, setChooserOpen] = useState(false)
  const buildRecipe = () => {
    const body = buildReportBody() as any
    return {
      subject: {
        subject_kind: body.subject_cm_id ? 'saved' : body.subject_ll_uuid ? 'parcel' : body.tract_id ? 'tract' : null,
        tract_id: body.tract_id, listing_id: body.listing_id, subject_ll_uuid: body.subject_ll_uuid, subject_cm_id: body.subject_cm_id,
        county: body.subject_county, state: body.subject_state, subject_tract_number: body.subject_tract_number,
        subject_company: body.subject_company, subject_auction_date: body.subject_auction_date,
      },
      items: body.comparables,
    }
  }
  // Totals + averages: the server's (POST /api/comparables/summary), debounced on every row change.
  const compTotals = useServerCompTotals(buildReportBody, reportTracts.length)

  const handleEmail = async () => {
    if (!(await ensureReportAccess())) return  // Basic: upgrade screen (owner 11/30)
    setSending(true)
    try {
      const res = await reportJobEnqueue('comparables', 'email', buildReportBody())
      if (!res.ok) {
        setSending(false)
        alert('Failed to send email')
        return
      }
      setSent(true)
      setTimeout(() => { setSending(false); setSent(false) }, 1500)
    } catch (e) {
      console.error('Email error:', e)
      setSending(false)
      alert('Failed to send email')
    }
  }

  const handleDownload = async () => {
    if (!(await ensureReportAccess())) return  // Basic: upgrade screen (owner 11/30)
    setDownloading(true)
    try {
      const res = await reportJobEnqueue('comparables', 'download', buildReportBody())
      if (!res.ok) {
        setDownloading(false)
        alert('Failed to generate PDF')
        return
      }
      setDlQueued(true)
      setTimeout(() => { setDownloading(false); setDlQueued(false) }, 1500)
    } catch (e) {
      console.error('Download error:', e)
      setDownloading(false)
      alert('Failed to generate PDF')
    }
  }

  return (
    <motion.div
      initial={{ x: -420 }}
      animate={{ x: 0 }}
      exit={{ x: -420 }}
      transition={{ type: 'spring', damping: 28, stiffness: 300 }}
      data-report-dropzone
      data-gg-left-panel="" className="fixed top-0 left-0 bottom-0 w-[400px] z-[400] bg-black border-r border-white/10 shadow-2xl flex flex-col"
    >
      {/* Header */}
      {/* pt clears the floating top menu bar (bottom ≈63px): at 1280px and
          narrower it sat on this header's close button and the user could
          not leave comp mode (owner 11/17, Fortress Bank). */}
      <div className="pt-[76px] px-5 pb-4 border-b border-white/5 shrink-0">
        <div className="flex items-center justify-between">
          <div>
            {/* One parcel or tract is not a comparison (owner 11/10). */}
            <h2 className="text-lg font-semibold">{reportTracts.length === 1 ? 'Land Report' : 'Comparable Sales'}</h2>
            <p className="text-xs text-gg-gray-400 mt-0.5">
              Click tracts on the map to build your report
            </p>
          </div>
          <button
            onClick={(e) => { e.stopPropagation(); onClose() }}
            className="w-8 h-8 rounded-lg bg-white/5 flex items-center justify-center hover:bg-white/10 transition relative z-10"
          >
            <X size={16} className="text-gg-gray-400" />
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
        {/* Subject Tract */}
        {subjectInfo && (
          <div className="bg-gg-pink/5 rounded-xl p-4 border border-gg-pink/20">
            <div className="flex items-center gap-2 mb-3">
              <div className="w-2 h-2 rounded-full bg-gg-pink" />
              <span className="text-xs font-semibold text-gg-pink uppercase tracking-wider">{subjectInfo.subject_kind === 'parcel' ? 'Subject Parcel' : 'Subject Tract'}</span>
            </div>
            {/* Owner 11/2: thumbnail of the subject tract / parcel / saved map */}
            {(() => { const k = subjectInfo.tract_id ? 'tract' : subjectInfo.subject_cm_id ? 'saved' : subjectInfo.subject_ll_uuid ? 'parcel' : null
              const id = subjectInfo.tract_id || subjectInfo.subject_cm_id || subjectInfo.subject_ll_uuid || null
              return k && id ? <div className="mb-2"><CardThumb kind={k} id={String(id)} size={96} className="w-full !h-24 object-cover" /></div> : null })()}
            <div className="text-sm font-bold mb-1">
              {titleCase(subjectInfo.county || '')}, {subjectInfo.state}
              {subjectInfo.subject_township ? ` \u00B7 ${subjectInfo.subject_township}` : ''}
            </div>
            {subjectInfo.subject_land_type && (
              <div className="text-xs text-gg-gray-400 mb-2">{subjectInfo.subject_land_type}</div>
            )}
            <SubjectStrip
              totalAcres={subjectInfo.subject_acres}
              tillableAcres={subjectInfo.subject_tillable_acres}
              pctTillable={subjectInfo.subject_pct_tillable}
              soilRating={subjectInfo.subject_soil_rating}
              soilRatingType={subjectInfo.subject_soil_rating_type}
              state={subjectInfo.state}
              remeasuring={subjectInfo.subject_remeasuring}
              display={subjectInfo.subject_display}
              serverOnly={subjectInfo.subject_kind === 'parcel'}
            />
            {subjectInfo.subject_auction_date && (
              <p className="text-xs text-gg-gray-400 mt-2">
                {formatAuctionDateTimeForViewer(subjectInfo.subject_auction_date, subjectInfo.state, { month: 'long', day: 'numeric', year: 'numeric' })}
                {subjectInfo.subject_company ? ` \u00B7 ${subjectInfo.subject_company}` : ''}
              </p>
            )}
          </div>
        )}

                {/* Totals + averages — one shared block for every report surface (owner 2026-10-27) */}
        <CompSummaryGrid
          comps={reportTracts}
          totals={compTotals}
          title="Report Summary"
          soilLabel={avgSoilRatingLabel({ soil_rating_type: subjectInfo?.subject_soil_rating_type, soil_rating: subjectInfo?.subject_soil_rating }, reportTracts)}
          perSoilLabel={'Avg ' + perSoilRatingLabel({ soil_rating_type: subjectInfo?.subject_soil_rating_type, soil_rating: subjectInfo?.subject_soil_rating }, reportTracts)}
        />

        {/* Selected Tracts */}
        {reportTracts.length > 0 ? (
          <div>
            <h3 className="text-xs font-semibold text-gg-gray-400 uppercase tracking-wider mb-3">Selected Sales</h3>
            <div className="space-y-4">
              {reportTracts.map((t, i) => (
                <div
                  key={t.id}
                  data-gg-report-card={t.id}
                  role={onFocusTract ? 'button' : undefined}
                  tabIndex={onFocusTract ? 0 : undefined}
                  // A tap anywhere on the card except its own controls (delete,
                  // notes, 3D, listing) shows the item on the map.
                  onClick={onFocusTract ? (e) => {
                    if ((e.target as HTMLElement).closest('button, a, input, textarea, select, label, [contenteditable="true"]')) return
                    onFocusTract(t)
                  } : undefined}
                  onKeyDown={onFocusTract ? (e) => {
                    if (e.target !== e.currentTarget) return
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onFocusTract(t) }
                  } : undefined}
                  className={`bg-[#161616] rounded-xl border border-white/15 shadow-[0_2px_10px_rgba(0,0,0,0.5)] overflow-hidden${onFocusTract ? ' cursor-pointer hover:border-gg-pink/70 transition-colors' : ''}`}
                >
                  <div className="flex items-start justify-between px-4 pt-3 pb-2">
                    <div>
                      <div className="text-sm font-semibold flex items-center gap-2">
                        <span className="inline-flex items-center justify-center min-w-[22px] h-[22px] px-1 rounded-md bg-[#FFD60A] text-black text-[11px] font-extrabold shrink-0 border-[1.5px] border-[#C9A100]">{i + 1}</span>
                        {t.county}, {t.state}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 text-[10px] text-gg-gray-400">
                        {(() => { const c = rowCells(t, ''); const dt = c ? (figShown(c.date) ? c.date : null) : (t.auctionDate ? fmtDate(t.auctionDate) : null); return dt ? <span className="text-gg-pink font-medium">{dt}</span> : null })()}
                        {/* Tract rows show the listing company; parcel rows (no
                            company, listingId null) show the Regrid owner instead --
                            neither is labeled "Company" here, so this never mislabels
                            a parcel owner. */}
                        {(t.companyName || t.owner) && <span>{'\u00B7'} {t.companyName || t.owner}</span>}
                      </div>
                    </div>
                    <button
                      onClick={() => onRemoveTract(t.id)}
                      className="w-6 h-6 rounded-md bg-white/5 flex items-center justify-center hover:bg-red-500/20 hover:text-red-400 transition text-gg-gray-500"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                  {/* Saved/inline-rendered thumbnail (owner 2026-10-29): parcel rows key
                      on their ll_uuid, tract rows on tractId; hidden until loaded. */}
                  <div className="flex gap-3 px-4 pb-2 items-start">
                    <CardThumb kind={t.savedId ? 'saved' : t.tractId ? 'tract' : 'parcel'} id={t.savedId || t.tractId || t.llUuid || asRealUuid(t.id)} size={64} />
                    <div className="grid grid-cols-4 gap-2 flex-1 min-w-0">
                    <div>
                      <div className="text-[10px] text-gg-gray-500">Acres</div>
                      <div className="text-sm font-medium">{rowCells(t, '')?.acres ?? (t.totalAcres ? formatAcres(t.totalAcres) : '—')}</div>
                    </div>
                    {(() => {
                      // Owner 11/4: <10 ac or no ag type → the total, labelled as such.
                      const rp = rowPrice(t)
                      const total = rp.mode === 'total' && rp.totalPrice
                      const cells = rowCells(t, totalLabelFor(rp))
                      return (
                        <div>
                          <div className="text-[10px] text-gg-gray-500">{cells ? cells.priceLabel : total ? totalLabelFor(rp) : '$/Acre'}</div>
                          <div className="text-sm font-medium text-gg-pink">{cells ? cells.priceValue : fmt(total ? rp.totalPrice : rp.pricePerAcre)}</div>
                        </div>
                      )
                    })()}
                    <div>
                      <div className="text-[10px] text-gg-gray-500">Tillable</div>
                      <div className="text-sm font-medium">
                        {rowCells(t, '')?.tillable ?? (t.remeasuring ? UPDATING : rowPctTillable(t) != null ? fmtPct(rowPctTillable(t)) : '—')}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-gg-gray-500">{soilRatingLabel(t)}</div>
                      <div className="text-sm font-medium">{rowCells(t, '')?.rating ?? (t.remeasuring ? UPDATING : t.soilRating != null ? fmtNum(t.soilRating) : '—')}</div>
                    </div>
                    </div>
                  </div>
                  {(getSale(t) || getPricePerTillable(t) || getPricePerSoil(t)) && (
                    <div className="flex flex-wrap gap-x-4 gap-y-1 px-4 pb-3 pt-1 border-t border-white/5 mt-1">
                      {getSale(t) && (
                        <div className="text-[10px]">
                          <span className="text-gg-gray-500">Sale: </span>
                          <span className="text-white font-medium">{getSale(t)}</span>
                        </div>
                      )}
                      {getPricePerTillable(t) && (
                        <div className="text-[10px]">
                          <span className="text-gg-gray-500">$/Till Ac: </span>
                          <span className="text-white font-medium">{getPricePerTillable(t)}</span>
                        </div>
                      )}
                      {getPricePerSoil(t) && (
                        <div className="text-[10px]">
                          <span className="text-gg-gray-500">{perSoilRatingLabel(t)}: </span>
                          <span className="text-white font-medium">{getPricePerSoil(t)}</span>
                        </div>
                      )}
                    </div>
                  )}
                  {((onView3DTerrain && t.tractId) || (onViewListing && t.listingId && t.companyName)) && (
                    <div className="flex gap-2 px-4 pb-3 pt-2 border-t border-white/5">
                      {/* 3D Map only works for tracts (owner 2026-08-17: "it
                          doesn't work on parcels"). A parcel row has
                          tractId null (see `source: t.tractId ? 'tract' :
                          'parcel'` above) — gate on tractId itself, not the
                          `t.tractId || t.id` fallback this used to use,
                          which showed the button for parcel rows too. */}
                      {onView3DTerrain && t.tractId && (
                        <button
                          onClick={() => onView3DTerrain(t.tractId!, `${t.county}, ${t.state}`)}
                          className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] font-medium rounded-md border transition btn-fill-gray"
                        >
                          <Mountain size={12} />
                          3D Map
                        </button>
                      )}
                      {onViewListing && t.listingId && t.companyName && (
                        <button
                          onClick={() => onViewListing(t.listingId!)}
                          className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] font-medium rounded-md border transition btn-fill-pink"
                        >
                          <ExternalLink size={12} />
                          View Auction
                        </button>
                      )}
                    </div>
                  )}
                
                  {/* Notes timeline (owner 11/10): dated entries on the land itself —
                
                      they follow this parcel/tract into every report and project. */}
                
                  <div className="px-4 pb-3 pt-2 border-t border-white/5">
                
                    <NotesTimeline compact theme="dark" itemKey={noteKeyForRow(t)}
                
                      label={t.companyName || t.owner || null} county={t.county} state={t.state}
                
                      latitude={t.latitude ?? null} longitude={t.longitude ?? null} />
                
                  </div>
                  </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="text-center py-8">
            <p className="text-sm text-gg-gray-500">Click sold tracts on the map</p>
            <p className="text-xs text-gg-gray-600 mt-1">then tap &quot;Add to Report&quot; to build your report</p>
          </div>
        )}
      </div>

      {/* Footer — Download (web) + Email buttons. Both produce the same PDF
          via the backend; mobile callers only see Email since this panel
          is web-only. */}
      {reportTracts.length > 0 && chooserOpen && (
        <div className="px-5 pt-3 shrink-0">
          <SaveReportChooser
            subjectInfo={subjectInfo}
            reportTracts={reportTracts}
            buildRecipe={buildRecipe}
            onClose={() => setChooserOpen(false)}
          />
        </div>
      )}
      {reportTracts.length > 0 && (
        <div className="border-t border-white/5 shrink-0">
        <div className="px-5 pt-3">
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', color: '#A1A1AA', marginBottom: 8 }}>NOTES TO INCLUDE</div>
          <NotesStep items={noteItemsForReportBody(buildReportBody()) || []} value={notesPrint} onChange={setNotesPrint} maxListHeight={200} />
        </div>
        <div className="px-5 py-4 shrink-0 flex gap-2">
          <button
            onClick={async () => {
              // Basic: the upgrade screen opens instead, like Download/Email.
              if (!chooserOpen && !(await ensureReportAccess())) return
              setChooserOpen(v => !v)
            }}
            title="Save this report, or save its parcels and tracts as a project"
            data-testid="save-report"
            className={`py-3 px-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition border ${
              chooserOpen ? 'btn-fill-pink' : 'btn-fill-gray'
            }`}
          >
            <Bookmark size={16} /> Save
          </button>
          <button
            onClick={handleDownload}
            disabled={downloading || sending}
            data-testid="report-download"
            className={`flex-1 py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition border btn-fill-gray ${
              downloading && !dlQueued ? 'cursor-wait' : ''
            }`}
          >
            {downloading && !dlQueued ? (
              <><Loader2 size={16} className="animate-spin" /> Downloading…</>
            ) : downloading ? (
              <><Check size={16} /> Queued ✓</>
            ) : (
              <><Download size={16} /> Download PDF</>
            )}
          </button>
          <button
            onClick={handleEmail}
            disabled={sending || sent || downloading}
            data-testid="report-email"
            className={`flex-1 py-3 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 transition ${
              sent
                ? 'btn-fill-green border'
                : sending
                  ? 'btn-fill-gray border cursor-wait'
                  : 'btn-fill-pink border'
            }`}
          >
            {sent ? (
              <><Check size={16} /> Queued ✓</>
            ) : sending ? (
              <><Loader2 size={16} className="animate-spin" /> Sending…</>
            ) : (
              <><Mail size={16} /> Email Report</>
            )}
          </button>
        </div>
        </div>
      )}
    </motion.div>
  )
}
