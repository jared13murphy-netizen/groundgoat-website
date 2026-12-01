'use client'
/**
 * Quality card → Data accuracy: click a row to see every listing or tract
 * behind its number (owner 11/30). The server lists with the SAME rule the
 * number counts with (command_center.DQ_CHECKS), so the two always agree.
 *
 * Rendered inside the Command Center's .v7 root, so it uses the drawer
 * styles defined there (v-scrim, v-drawer, v-dk, v-cp…) plus a few q- ones.
 */
import React, { useEffect, useState } from 'react'
import fetchWithAuth from '@/lib/fetchWithAuth'

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'https://api.groundgoat.com'
const TZ = 'America/Chicago'
const DASH = '—'

export type QualityPick = { key: string; label: string; value?: number } | null

const day = (iso?: string | null) => {
  if (!iso) return DASH
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? DASH : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: TZ })
}
const acres = (v: any) => (v === null || v === undefined || Number.isNaN(Number(v)) ? DASH : `${Number(v).toLocaleString('en-US', { maximumFractionDigits: 2 })} ac`)

const WHY: Record<string, string> = {
  no_boundary: 'Marked as having a valid boundary, but no boundary shape is saved.',
  flagged_bad: 'Boundary marked as bad (boundary_valid = false).',
  no_location: 'Upcoming listings with no map position — neither the listing nor any of its tracts has coordinates.',
  no_price: 'Auctions that ended more than 2 days ago (not cancelled or no-sale) with no sale price.',
  bad_acres: 'Tracts with total acres of 0 or less.',
  duplicates: 'Open listings sharing the same title, county and state. Each group is one duplicate.',
}

/** Where each problem gets fixed (owner 12/1: "how can she get from this
 *  Command Center screen to a screen where she can add the missing boundary?").
 *  Boundaries go to Missing Boundaries opened on that tract (draw / align /
 *  tillable / soil rating / approve); the rest to the record's edit page. */
function fixLinks(key: string, r: any): { fix: string | null; fixLabel: string; upload: string | null } {
  const lid = r.listing_id, tid = r.tract_id
  if ((key === 'no_boundary' || key === 'flagged_bad') && tid) {
    const q = new URLSearchParams({ ...(lid ? { listing_id: lid } : {}), focus_tract: tid })
    return { fix: `/admin/missing-boundaries?${q}`, fixLabel: 'Draw', upload: `/admin/upload-boundary-tract/${tid}` }
  }
  if (key === 'bad_acres' && tid) return { fix: `/admin/tracts/${tid}`, fixLabel: 'Fix acres', upload: null }
  if (key === 'no_price') return { fix: lid ? `/admin/listings/${lid}` : null, fixLabel: 'Add price', upload: null }
  if (key === 'no_location') return { fix: lid ? `/admin/listings/${lid}` : null, fixLabel: 'Set location', upload: null }
  if (key === 'duplicates') return { fix: lid ? `/admin/listings/${lid}` : null, fixLabel: 'Open', upload: null }
  return { fix: lid ? `/admin/listings/${lid}` : null, fixLabel: 'Open', upload: null }
}

export default function CcQualityDrawer({ pick, onClose }: { pick: QualityPick; onClose: () => void }) {
  const [d, setD] = useState<any>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  const [tick, setTick] = useState(0)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!pick) return
    let alive = true
    setErr(''); setBusy(true)
    fetchWithAuth(`${API_URL}/api/admin/command-center/quality?check=${encodeURIComponent(pick.key)}`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(j => { if (alive) { if (j?.available === false) setErr(j.reason || 'not available'); else setD(j) } })
      .catch(e => { if (alive) setErr(String(e?.message || e)) })
      .finally(() => { if (alive) setBusy(false) })
    return () => { alive = false }
  }, [pick, tick])
  useEffect(() => { setD(null) }, [pick])
  // Coming back from fixing one in another tab: read the list again, so the
  // fixed row drops off without a click.
  useEffect(() => {
    if (!pick) return
    const back = () => { if (document.visibilityState === 'visible') setTick(t => t + 1) }
    window.addEventListener('focus', back)
    document.addEventListener('visibilitychange', back)
    return () => { window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', back) }
  }, [pick])
  const open = !!pick
  const rows: any[] = d?.rows || []
  const isTract = d?.kind === 'tract'
  const isDupe = d?.kind === 'dupe'
  return (
    <>
      <div className={`v-scrim ${open ? 'on' : ''}`} onClick={onClose} />
      <aside className={`v-drawer ${open ? 'on' : ''}`} aria-hidden={!open}>
        {pick && <>
          <h2>{pick.label}
            <button type="button" className="q-refresh" onClick={() => setTick(t => t + 1)} disabled={busy}>{busy ? 'Refreshing…' : 'Refresh'}</button>
            <span className="v-hint">click outside to close</span></h2>
          <div className="q-why">{WHY[pick.key] || ''}</div>
          <div className="v-dk">
            <div><span>{isDupe ? 'Duplicate groups' : isTract ? 'Tracts' : 'Listings'}</span><b>{d ? d.total.toLocaleString('en-US') : DASH}</b></div>
            {isDupe ? <div><span>Listings in them</span><b>{d ? rows.length.toLocaleString('en-US') : DASH}</b></div> : null}
            {d && d.shown < (isDupe ? 0 : d.total) ? <div><span>Showing</span><b>{d.shown.toLocaleString('en-US')}</b></div> : null}
          </div>
          <div className="v-cp">
            <div className="v-cph q-6">
              <span>{isTract ? 'Tract · listing' : 'Listing'}</span><span>Where</span><span>Company</span><span>Auction</span><span>{isTract ? 'Acres' : 'Status'}</span><span>Fix it</span>
            </div>
            <div className="v-cpb">
              {err ? <div className="v-mut v-cpm">{DASH} {err}</div>
                : !d ? <div className="v-mut v-cpm">Loading…</div>
                : !rows.length ? <div className="v-mut v-cpm">Nothing here — this row is 0.</div>
                : rows.map((r, i) => {
                  const newGroup = isDupe && (i === 0 || rows[i - 1].group !== r.group)
                  const fx = fixLinks(pick.key, r)
                  return (
                    <React.Fragment key={`${r.tract_id || ''}${r.listing_id || ''}${i}`}>
                      {newGroup && <div className="q-grp">Group {r.group} · {r.title}</div>}
                      <div className="v-cpr q-6">
                        <span className="v-cpn">
                          <b>{isTract ? (r.tract || 'Tract') : (r.title || 'Untitled listing')}</b>
                          <i>{isTract ? (r.title || DASH) : r.listing_id?.slice(0, 8)}</i>
                        </span>
                        <span>{r.place || DASH}</span>
                        <span className="q-c" title={r.company || ''}>{r.company || DASH}</span>
                        <span>{day(r.auction)}</span>
                        <span>{isTract ? acres(r.acres) : (r.status || DASH)}</span>
                        <span className="q-act">
                          {fx.fix && <a className="q-fix" href={fx.fix} target="_blank" rel="noreferrer" title="Opens in a new tab">{fx.fixLabel}</a>}
                          {fx.upload && <a className="q-up" href={fx.upload} target="_blank" rel="noreferrer"
                            title="Trace the boundary from an auction-website screenshot">Upload</a>}
                        </span>
                      </div>
                    </React.Fragment>
                  )
                })}
            </div>
          </div>
        </>}
      </aside>
    </>
  )
}
