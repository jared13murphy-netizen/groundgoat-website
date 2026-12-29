'use client'
/**
 * Mailings card → click it (owner 12/28): which customers made mailing
 * lists, how many, and how many addresses in all. Uses the Command Center's
 * drawer styles (v-scrim, v-drawer, v-dk, v-cp…). No dollar amounts: staff
 * see this screen.
 */
import React, { useEffect } from 'react'

const TZ = 'America/Chicago'
const DASH = '—'
const n0 = (v: any) => (v == null || !Number.isFinite(Number(v)) ? DASH : Number(v).toLocaleString('en-US')) // num-ok: a count of lists or addresses
const day = (iso?: string | null) => {
  if (!iso) return DASH
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? DASH
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: TZ })
}
type Person = { uid: string; name: string; email?: string | null; lists: number; addresses: number; priced: number; last?: string | null }

function Rows({ people, made }: { people: Person[]; made: boolean }) {
  return (
    <>
      {people.map(p => (
        <div key={p.uid} className={`v-cpr ${made ? 'mcol5' : 'mcol3'}`} data-testid={made ? 'v7-mailing-user' : 'v7-mailing-priced'}>
          <span className="m-who"><b>{p.name}</b>{p.email && p.email !== p.name ? <i>{p.email}</i> : null}</span>
          {made ? <><span>{n0(p.lists)}</span><span>{n0(p.addresses)}</span></> : null}
          <span>{made && !p.priced ? DASH : n0(p.priced)}</span>
          <span>{day(p.last)}</span>
        </div>
      ))}
    </>
  )
}

export default function CcMailingsDrawer({ data, open, onClose }: { data: any | null; open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  const on = open && !!data
  const all: Person[] = data?.users || []
  const made = all.filter(p => p.lists > 0)
  const only = all.filter(p => !p.lists)
  return (
    <>
      <div className={`v-scrim ${on ? 'on' : ''}`} onClick={onClose} />
      <aside className={`v-drawer ${on ? 'on' : ''}`} aria-hidden={!on} data-testid="v7-mailings-drawer">
        {on && <>
          <h2>Mailings<span className="v-hint">click outside to close</span></h2>
          <div className="v-dk">
            <div><span>Lists created</span><b>{n0(data.lists)}</b></div>
            <div><span>Average addresses</span><b>{n0(data.avg_addresses)}</b></div>
            <div><span>Addresses in all</span><b>{n0(data.addresses)}</b></div>
            <div><span>Customers</span><b>{n0(data.people)}</b></div>
          </div>
          <div className="m-scroll">
            <div className="m-h">Created a list</div>
            <div className="v-cp m-cp">
              <div className="v-cph mcol5"><span>Customer</span><span>Lists</span><span>Addresses</span><span>Not taken</span><span>Last list</span></div>
              {made.length ? <Rows people={made} made /> : <div className="v-cpm v-mut">No customer has created a mailing list yet</div>}
            </div>
            {only.length > 0 && <>
              <div className="m-h">Saw the count and price, took no list</div>
              <div className="v-cp m-cp">
                <div className="v-cph mcol3"><span>Customer</span><span>Not taken</span><span>Last tried</span></div>
                <Rows people={only} made={false} />
              </div>
            </>}
            {data.users_more > 0 && <div className="v-mut m-note">and {n0(data.users_more)} more customers</div>}
            <div className="v-mut m-note">Customers only.{data.staff_lists > 0 ? ` ${n0(data.staff_lists)} more ${data.staff_lists === 1 ? 'list was' : 'lists were'} made by staff or test accounts and not counted.` : ''}</div>
          </div>
        </>}
      </aside>
    </>
  )
}
