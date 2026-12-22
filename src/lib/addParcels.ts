/**
 * Map It "Add parcels" (owner 12/21): while on, a click on a parcel adds it
 * to the tract; a click on a parcel already in the tract takes it out.
 * The geometry is done on the server (PostGIS, /geometry/merge-parcels);
 * these are the small rules around it, kept here so they can be tested.
 */

// @ts-ignore TS5097: the .ts extension lets a bare `node <file>.test.ts` load this (no allowImportingTsExtensions)
import { fmtAcres } from './numberFormat.ts'

/** The server refuses more than this in one tract (MERGE_MAX_PARCELS). */
export const ADD_PARCELS_MAX = 200
/** Past either of these the bar asks the person to check the tract —
 *  a real farm can be this big, so it is a warning, never a block. */
export const ADD_PARCELS_WARN_COUNT = 40
export const ADD_PARCELS_WARN_ACRES = 10000

/** One parcel in the tract: its recorded acres and the acres its own
 *  outline measures (null when unknown, e.g. a saved tract's sources). */
export interface MemberAcres { regrid: number | null; drawn: number | null }

export type ParcelToggle =
  | { op: 'add' | 'remove'; members: Map<string, MemberAcres> }
  | { op: 'refuse'; message: string }

/** What a click on parcel `id` does to the tract's parcel list. */
export function toggleMember(members: Map<string, MemberAcres>, id: string, rec: MemberAcres): ParcelToggle {
  const next = new Map(members)
  if (next.has(id)) {
    next.delete(id)
    return { op: 'remove', members: next }
  }
  if (members.size >= ADD_PARCELS_MAX) {
    return { op: 'refuse', message: `A tract can hold up to ${ADD_PARCELS_MAX} parcels. Save this one and start another tract for the rest.` }
  }
  next.set(id, rec)
  return { op: 'add', members: next }
}

/** The recorded acres the bar shows while the outline is still exactly the
 *  parcels it is made of (same 1% rule as a single parcel); null = show
 *  the measured acres. */
export function recordedAcresFor(members: Map<string, MemberAcres>, measured: number): { regrid: number; drawn: number } | null {
  if (!members.size || !(measured > 0)) return null
  let regrid = 0, drawn = 0
  for (const m of Array.from(members.values())) {
    if (!(m.regrid && m.regrid > 0) || !(m.drawn && m.drawn > 0)) return null
    regrid += m.regrid; drawn += m.drawn
  }
  return Math.abs(drawn - measured) <= 0.01 * drawn ? { regrid, drawn: measured } : null
}

/** The key a parcel is kept under in the tract: its national id
 *  (`regrid_uuid`), which is the same however the parcel was looked up.
 *  `ll_uuid` is the id it was ASKED by — the Explore id when Map It opened
 *  it, the national id when it was clicked on the map — so keyed by that the
 *  first parcel could be added a second time (12/21). Before 12/21 a click
 *  was even kept under the tile path ('/us/ia/butler/...'), which the server
 *  could not find on save, so the saved tract and its reports fell back to
 *  the drawn area (174.72 vs 174.87 ac).
 *  When `members` is given and already holds the parcel under any of its
 *  ids (a saved tract keeps the ids it was saved with), that key is used, so
 *  a second click always takes it out. */
export function memberKey(clicked: string, parcel: { ll_uuid?: unknown; regrid_uuid?: unknown } | null | undefined,
                          members?: Map<string, unknown>): string {
  const ids = [parcel?.regrid_uuid, parcel?.ll_uuid, clicked]
    .map((u) => (u != null ? String(u).trim() : ''))
    .filter(Boolean)
  if (members) for (const id of ids) if (members.has(id)) return id
  return ids[0] || String(clicked)
}

/** How many outline pieces a GeoJSON Polygon / MultiPolygon has. */
export function geometryPieces(g: { type?: string; coordinates?: unknown[] } | null | undefined): number {
  if (!g) return 0
  if (g.type === 'MultiPolygon') return (g.coordinates || []).length
  return g.type === 'Polygon' ? 1 : 0
}

/** The sentence under the bar after an add / remove. `addedPieces` is how
 *  many pieces the added parcel itself has (a parcel can be in two parts):
 *  it only "does not touch the rest" when every one of its pieces stayed
 *  apart from the tract. */
export function addParcelsNotice(o: { op: 'add' | 'remove'; count: number; acres: number; piecesBefore: number; piecesAfter: number; addedPieces?: number }): string {
  const acres = `${fmtAcres(o.acres)} ac`
  const parcels = `${o.count} parcel${o.count === 1 ? '' : 's'}`
  if (o.count >= ADD_PARCELS_WARN_COUNT || o.acres >= ADD_PARCELS_WARN_ACRES) {
    return `That is a lot of ground — ${parcels}, ${acres}. Check the tract is right before you save.`
  }
  if (o.op === 'add' && o.piecesAfter >= o.piecesBefore + Math.max(1, o.addedPieces ?? 1)) {
    return `That parcel does not touch the rest, so it is kept as a separate piece of this tract. ${parcels} · ${acres}.`
  }
  return o.op === 'add' ? `Parcel added. ${parcels} · ${acres}.` : `Parcel taken out. ${parcels} · ${acres}.`
}
