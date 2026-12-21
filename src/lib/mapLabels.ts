/**
 * Explore map "Show labels" switch (owner 12/21, My Maps → Show on Map,
 * last row). On by default and remembered on this device like the other
 * My Maps switches. Off hides every TEXT label drawn on parcels and tracts
 * — owner name, acres, $/acre, sale price, sold date, tract price/acres
 * and auction labels, saved-project names — while lines, fills, pins and
 * dots stay.
 *
 * Covered layers (every parcel/tract text layer on the Explore map):
 *   parcels-{st}-label / regrid-parcels-label   owner · acres · $/ac · sold
 *   parcels-{st}-owner-label (legacy id kind)   owner (kept for old tiles)
 *   admin-parcel-label-{st}                     staff parcel overlay (owner · acres)
 *   neighbor-polygon-label                      comp-report neighbours (owner · acres)
 *   tract-pin-labels                            tract price / acres
 *   tract-pin-labels-auction                    auction tract company · tract · acres · price/date
 *   my-tracts-label                             saved project / tract names
 * Not covered on purpose (not parcel or tract labels): county and town
 * names, street and highway names, township names, Layers overlays
 * (soils, PLSS, POI…), grain elevator tags, the "+" on comp dots.
 */
export const MAP_LABELS_PREF_KEY = 'gg_map_labels'

export const PARCEL_TRACT_LABEL_LAYER_IDS = [
  'tract-pin-labels',
  'tract-pin-labels-auction',
  'my-tracts-label',
  'neighbor-polygon-label',
] as const

const LABEL_LAYER_PATTERNS = [
  /^(regrid-parcels|parcels-[a-z]{2})-(label|owner-label)$/,
  /^admin-parcel-label-[a-z]{2}$/,
]

/** Is this map layer one of the parcel/tract text labels the switch hides? */
export function isParcelOrTractLabelLayer(id: string): boolean {
  return (PARCEL_TRACT_LABEL_LAYER_IDS as readonly string[]).includes(id)
    || LABEL_LAYER_PATTERNS.some((re) => re.test(id))
}

/** The ids of those layers among a style's layers, in draw order. */
export function parcelTractLabelLayers(layers: { id: string }[] | null | undefined): string[] {
  return (layers || []).filter((l) => isParcelOrTractLabelLayer(l.id)).map((l) => l.id)
}

/**
 * Visibility for a label layer: shown only when the switch is on AND the
 * layer's own rule (e.g. saved projects switched on, no owner search
 * running) wants it shown.
 */
export function labelLayerVisibility(labelsOn: boolean, otherwiseVisible = true): 'visible' | 'none' {
  return labelsOn && otherwiseVisible ? 'visible' : 'none'
}

/** Stored value → on/off. Anything but an explicit 'off' is on (default on). */
export function labelsOnFromStored(stored: string | null | undefined): boolean {
  return stored !== 'off'
}

/**
 * Saved project names (owner 12/21: "only show the blue boundaries when
 * zoomed way out and don't show the label until the user is zoomed way
 * in"). The blue outlines show at every zoom; the names from zoom 15 —
 * where a quarter section (160 ac) is about 220 px across, roughly a
 * third of a laptop map's height, and an 80-acre field about 160 px.
 * Same number in the app (src/utils/pinZooms.js).
 */
export const SAVED_PROJECT_LABEL_MIN_ZOOM = 15
