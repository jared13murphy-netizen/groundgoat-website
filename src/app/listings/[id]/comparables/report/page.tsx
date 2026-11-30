'use client'

import { pptaOk, ppratingOk } from '@/lib/priceRules'
import { useSearchParams, useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { ArrowLeft, Mail, Download, Check } from 'lucide-react'
import { fetchWithAuth } from '@/lib/fetchWithAuth'
import reportJobEnqueue from '@/lib/reportJobs'
import { ensureReportAccess } from '@/lib/reportGate'
import { formatAcres, toNum } from '@/lib/format'
import CompSummaryGrid from '@/components/CompSummaryGrid'
import { formatTillable } from '@/lib/tillable'
import { formatAuctionDateTimeForViewer } from '@/lib/auctionTime'
import { soilRatingLabel, perSoilRatingLabel, avgSoilRatingLabel } from '@/lib/soilRatingLabel'
import SubjectStrip from '@/components/portal/SubjectStrip'
import NotesStep from '@/components/notes/NotesStep'
import { DEFAULT_NOTES_PRINT, noteItemsForReportBody, notesPrintBody, type NotesPrint } from '@/lib/notes'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://practical-serenity-production.up.railway.app'

interface Comparable {
  id: string
  county: string
  state: string
  total_acres: number | null
  tillable_acres: number | null
  soil_rating: number | null
  soil_rating_type?: string | null
  price_per_acre: number | null
  sale_price: number | null
  auction_date: string | null
  company_name: string | null
  image_url?: string | null
}

function fmt(n: number | null | undefined): string {
  if (!n) return '—'
  return '$' + Math.round(n).toLocaleString()
}

function fmtNum(n: number | null | undefined, decimals = 1): string {
  if (!n) return '—'
  return n.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

function fmtDate(d: string | null | undefined): string {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export default function ComparablesReportPage({ params }: { params: { id: string } }) {
  const searchParams = useSearchParams()
  const router = useRouter()
  const [comparables, setComparables] = useState<Comparable[]>([])
  const [subject, setSubject] = useState<any>(null)
  const [sending, setSending] = useState(false)
  const [downloading, setDownloading] = useState(false)
  // "Notes on this report" (owner 11/10): which timeline entries print.
  const [notesPrint, setNotesPrint] = useState<NotesPrint>(DEFAULT_NOTES_PRINT)

  useEffect(() => {
    // Read from sessionStorage (set by comparables page)
    const stored = sessionStorage.getItem('comparablesReport')
    if (stored) {
      try {
        const data = JSON.parse(stored)
        if (data.subject) {
          const s = data.subject
          setSubject({
            ...s.tract,
            county: s.listing?.county,
            state: s.listing?.state,
            company_name: s.listing?.company_name,
            auction_datetime: s.listing?.auction_datetime,
          })
        }
        if (data.comparables) {
          setComparables(data.comparables)
        }
      } catch (e) {
        console.error('Failed to parse report data:', e)
      }
      return
    }

    // Fallback: fetch from API if no sessionStorage data
    const tractId = searchParams.get('tractId')
    if (!tractId) return

    fetchWithAuth(`${API_URL}/api/listings/${params.id}`).then(res => res.json()).then(data => {
      const tract = data.tracts?.find((t: any) => t.id === tractId)
      if (tract) {
        setSubject({ ...tract, county: data.county, state: data.state, company_name: data.company_name, auction_datetime: data.auction_datetime })
      }
    })
  }, [params.id, searchParams])


  // Build the request body shared by the email + download endpoints.
  const buildReportBody = () => ({
    listing_id: params.id,
    tract_id: subject?.id || null,
    subject_county: subject?.county || null,
    subject_state: subject?.state || null,
    subject_acres: subject?.total_acres ? String(subject.total_acres) : null,
    subject_tillable_pct: subject?.tillable_acres && subject?.total_acres
      ? String(Math.round((subject.tillable_acres / subject.total_acres) * 100)) + '%'
      : null,
    subject_soil_rating: subject?.soil_rating ? String(subject.soil_rating) : null,
    subject_auction_date: subject?.auction_datetime || null,
    subject_company: subject?.company_name || null,
    comparables: comparables.map(c => ({
      tract_id: c.id,
      county: c.county || '',
      state: c.state || '',
      total_acres: c.total_acres,
      tillable_acres: c.tillable_acres,
      pct_tillable: c.tillable_acres && c.total_acres ? Math.round((c.tillable_acres / c.total_acres) * 100) : null,
      soil_rating: c.soil_rating,
      price_per_acre: c.price_per_acre,
      price_per_tillable_acre: c.price_per_acre && c.total_acres && pptaOk(c.tillable_acres, c.total_acres)
        ? (c.price_per_acre * c.total_acres) / c.tillable_acres! : null,
      price_per_soil_rating: c.soil_rating && c.price_per_acre && c.soil_rating > 0 && ppratingOk(c.tillable_acres, c.total_acres)
        ? c.price_per_acre / c.soil_rating : null,
      sale_price: c.sale_price,
      auction_date: c.auction_date,
      company_name: c.company_name,
    })),
    notes_print: notesPrintBody(notesPrint),
  })

  // Fire-and-forget (owner, 2026-09-01: never trap the user on a
  // "Building..." button). This only enqueues the job — ReportJobsIndicator
  // (mounted in the root layout) owns polling, the download hand-off, and
  // the "sent" confirmation from here on, so the user is free to navigate
  // away immediately. The button just flashes a brief "Queued ✓".
  const handleEmail = async () => {
    // Basic State: the upgrade screen opens instead (owner 11/30).
    if (!(await ensureReportAccess())) return
    setSending(true)
    try {
      const res = await reportJobEnqueue('comparables', 'email', buildReportBody())
      if (!res.ok) {
        const errText = await res.text()
        console.error('Email API error:', res.status, errText)
        alert(`Failed to send email: ${res.status}`)
        setSending(false)
        return
      }
      setTimeout(() => setSending(false), 1500)
    } catch (e) {
      console.error('Email error:', e)
      alert('Failed to send email: ' + (e instanceof Error ? e.message : 'unknown error'))
      setSending(false)
    }
  }

  const handleDownload = async () => {
    // Basic State: the upgrade screen opens instead (owner 11/30).
    if (!(await ensureReportAccess())) return
    setDownloading(true)
    try {
      const res = await reportJobEnqueue('comparables', 'download', buildReportBody())
      if (!res.ok) {
        alert(`Failed to generate PDF: ${res.status}`)
        setDownloading(false)
        return
      }
      setTimeout(() => setDownloading(false), 1500)
    } catch (e) {
      console.error('Download error:', e)
      alert('Failed to generate PDF: ' + (e instanceof Error ? e.message : 'unknown error'))
      setDownloading(false)
    }
  }

  return (
    <div className="min-h-screen bg-gg-black text-white pt-28">
      <div className="max-w-3xl mx-auto px-4 pb-12">
        {/* Header */}
        <div className="flex items-center gap-4 mb-6">
          <button onClick={() => router.back()} className="text-gray-400 hover:text-white">
            <ArrowLeft size={24} />
          </button>
          <h1 className="text-2xl font-display font-bold">Comp Report</h1>
        </div>

        {/* Subject Tract — must match the PDF's strip pixel-for-pixel in
            content and order: Total Acres, Tillable Acres, % Tillable,
            then the state's native soil-rating tile (e.g. CSR2 in Iowa).
            SubjectStrip (shared with the portal panels) owns the
            null-vs-0 handling and the tillable/pct fallback math. */}
        {subject && (
          <div className="bg-gg-gray-900 rounded-xl p-4 mb-6 border-l-4 border-gg-pink">
            <p className="text-sm text-gray-400 mb-1">Subject Tract</p>
            <h2 className="text-xl font-bold">{subject.county}, {subject.state}</h2>
            <SubjectStrip
              variant="flex"
              totalAcres={subject.total_acres}
              tillableAcres={subject.tillable_acres}
              pctTillable={subject.pct_tillable}
              soilRating={subject.soil_rating}
              soilRatingType={subject.soil_rating_type}
              state={subject.state}
            />
            {subject.auction_datetime && (
              <p className="text-sm text-gray-400 mt-2">{formatAuctionDateTimeForViewer(subject.auction_datetime, subject.state, { month: 'long', day: 'numeric', year: 'numeric' })} · {subject.company_name}</p>
            )}
          </div>
        )}

        {/* Summary */}
        <div className="mb-6">
          <h3 className="text-lg font-semibold mb-3">
            Summary <span className="text-sm font-normal text-gg-pink ml-2">{comparables.length} sales</span>
          </h3>
          <CompSummaryGrid
            comps={comparables}
            tone="page"
            soilLabel={avgSoilRatingLabel(subject, comparables)}
            perSoilLabel={'Avg ' + perSoilRatingLabel(subject, comparables)}
          />
        </div>

        {/* Comparable Sales */}
        <h3 className="text-lg font-semibold mb-3">Comparable Sales</h3>
        <div className="space-y-3 mb-6">
          {comparables.map(c => {
            const pctTillable = c.tillable_acres && c.total_acres ? Math.round((c.tillable_acres / c.total_acres) * 100) : null
            // One rule (owner 11/17, priceRules): >= 1 ac and >= 25% tillable.
            const pricePerTillable = c.price_per_acre && c.total_acres && pptaOk(c.tillable_acres, c.total_acres)
              ? (c.price_per_acre * c.total_acres) / c.tillable_acres! : null
            const pricePerSoil = c.soil_rating && c.price_per_acre && ppratingOk(c.tillable_acres, c.total_acres) ? c.price_per_acre / c.soil_rating : null

            return (
              <div key={c.id} className="bg-gg-gray-900 rounded-xl p-4">
                <div className="flex gap-3">
                  {c.image_url && (
                    <img
                      src={c.image_url}
                      alt=""
                      className="w-20 h-20 rounded-lg object-cover flex-shrink-0"
                    />
                  )}
                  <div className="flex-1">
                    <h4 className="font-semibold">{c.county}, {c.state}</h4>
                    <p className="text-sm text-gg-pink">{fmtDate(c.auction_date)}</p>
                    <p className="text-sm text-gray-400">{c.company_name}</p>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-2 mt-3 text-center text-sm">
                  <div><span className="font-bold">{formatAcres(c.total_acres)}</span><br /><span className="text-xs text-gray-400">Acres</span></div>
                  <div><span className="font-bold">{fmt(c.price_per_acre)}</span><br /><span className="text-xs text-gray-400">$/Acre</span></div>
                  <div><span className="font-bold">{pctTillable ? pctTillable + '%' : '—'}</span><br /><span className="text-xs text-gray-400">% Tillable</span></div>
                  <div><span className="font-bold">{fmtNum(c.soil_rating)}</span><br /><span className="text-xs text-gray-400">{soilRatingLabel(c)}</span></div>
                </div>
                <div className="grid grid-cols-3 gap-2 mt-2 text-center text-sm">
                  <div><span className="font-bold">{fmt(pricePerTillable)}</span><br /><span className="text-xs text-gray-400">$/Till. Acre</span></div>
                  <div><span className="font-bold">{fmt(pricePerSoil)}</span><br /><span className="text-xs text-gray-400">{perSoilRatingLabel(c)}</span></div>
                  <div><span className="font-bold">{fmt(c.sale_price)}</span><br /><span className="text-xs text-gray-400">Sale Price</span></div>
                </div>
              </div>
            )
          })}
        </div>

        {/* Action buttons. Download is web-only; Email works for both web
            and mobile and produces the same PDF attachment. */}
        <div className="mb-3">
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', color: '#A1A1AA', marginBottom: 8 }}>NOTES TO INCLUDE</div>
          <NotesStep items={noteItemsForReportBody(buildReportBody()) || []} value={notesPrint} onChange={setNotesPrint} maxListHeight={260} />
        </div>
        <div className="flex gap-3">
          <button
            onClick={handleDownload}
            disabled={downloading || sending}
            className="flex-1 py-3 rounded-xl bg-white/10 border border-white/15 text-white font-semibold flex items-center justify-center gap-2 hover:bg-white/15 disabled:opacity-50"
          >
            {downloading ? <Check size={18} /> : <Download size={18} />}
            {downloading ? 'Queued ✓' : 'Download PDF'}
          </button>
          <button
            onClick={handleEmail}
            disabled={sending || downloading}
            className="flex-1 py-3 rounded-xl bg-gg-pink text-gg-black font-semibold flex items-center justify-center gap-2 hover:bg-gg-pink/90 disabled:opacity-50"
          >
            {sending ? <Check size={18} /> : <Mail size={18} />}
            {sending ? 'Queued ✓' : 'Email Report'}
          </button>
        </div>
      </div>
    </div>
  )
}
