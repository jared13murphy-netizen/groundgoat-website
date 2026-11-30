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

export default function CcQualityDrawer({ pick, onClose }: { pick: QualityPick; onClose: () => void }) {
  const [d, setD] = useState<any>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  useEffect(() => {
    if (!pick) return
    let alive = true
    setD(null); setErr('')
    fetchWithAuth(`${API_URL}/api/admin/command-center/quality?check=${encodeURIComponent(pick.key)}`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(j => { if (alive) { if (j?.available === false) setErr(j.reason || 'not available'); else setD(j) } })
      .catch(e => { if (alive) setErr(String(e?.message || e)) })
    return () => { alive = false }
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
          <h2>{pick.label}<span className="v-hint">click outside to close</span></h2>
          <div className="q-why">{WHY[pick.key] || ''}</div>
          <div className="v-dk">
            <div><span>{isDupe ? 'Duplicate groups' : isTract ? 'Tracts' : 'Listings'}</span><b>{d ? d.total.toLocaleString('en-US') : DASH}</b></div>
            {isDupe ? <div><span>Listings in them</span><b>{d ? rows.length.toLocaleString('en-US') : DASH}</b></div> : null}
            {d && d.shown < (isDupe ? 0 : d.total) ? <div><span>Showing</span><b>{d.shown.toLocaleString('en-US')}</b></div> : null}
          </div>
          <div className="v-cp">
            <div className="v-cph q-h">
              <span>{isTract ? 'Tract · listing' : 'Listing'}</span><span>Where</span><span>Company</span><span>Auction</span><span>{isTract ? 'Acres' : 'Status'}</span>
            </div>
            <div className="v-cpb">
              {err ? <div className="v-mut v-cpm">{DASH} {err}</div>
                : !d ? <div className="v-mut v-cpm">Loading…</div>
                : !rows.length ? <div className="v-mut v-cpm">Nothing here — this row is 0.</div>
                : rows.map((r, i) => {
                  const newGroup = isDupe && (i === 0 || rows[i - 1].group !== r.group)
                  const href = isTract && r.tract_id ? `/admin/tracts/${r.tract_id}` : r.listing_id ? `/admin/listings/${r.listing_id}` : null
                  return (
                    <React.Fragment key={`${r.tract_id || ''}${r.listing_id || ''}${i}`}>
                      {newGroup && <div className="q-grp">Group {r.group} · {r.title}</div>}
                      <a className="v-cpr q-r" href={href || undefined} target="_blank" rel="noreferrer"
                        title={href ? 'Open in a new tab' : undefined}>
                        <span className="v-cpn">
                          <b>{isTract ? (r.tract || 'Tract') : (r.title || 'Untitled listing')}</b>
                          <i>{isTract ? (r.title || DASH) : r.listing_id?.slice(0, 8)}</i>
                        </span>
                        <span>{r.place || DASH}</span>
                        <span className="q-c" title={r.company || ''}>{r.company || DASH}</span>
                        <span>{day(r.auction)}</span>
                        <span>{isTract ? acres(r.acres) : (r.status || DASH)}</span>
                      </a>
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
