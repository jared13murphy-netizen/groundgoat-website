/**
 * Explore map parcel hover look (owner 12/21): no pink fill on hover any
 * more, just a clearly visible outline — white, a little thicker, with a
 * thin dark edge so it still reads on pale fields and snow.
 *
 * How it draws (no extra tile requests, no re-layout on hover):
 *  - the parcel's own black boundary line widens to HOVER.casingWidth for
 *    the hovered parcel only (feature-state 'hover'), which becomes the dark
 *    edge;
 *  - one extra line layer per parcel source draws HOVER.width of white on
 *    top, opacity 0 except for the hovered parcel.
 * Both read the same feature-state the old pink fill used, so hovering is
 * still one setFeatureState call per parcel change.
 *
 * Tune the look here: these numbers are the only place it is set.
 */
export const PARCEL_HOVER_OUTLINE = {
  /** The bright outline. */
  color: '#FFFFFF',
  /** Bright outline width in px. */
  width: 3,
  /** The dark edge each side of it (the parcel's own boundary line, widened). */
  casingColor: '#000000',
  /** Total dark width in px; (casingWidth - width) / 2 shows each side. */
  casingWidth: 5.5,
} as const

/** Parcel fill opacity, hovered or not (the hover fill is gone). */
export const PARCEL_FILL_OPACITY = 0.06
/** Records that share one outline (condo units, common ground) are each their
 *  own feature, so a tint on all of them adds up to solid pink. The parcel
 *  'fill' layer is therefore clear (clicks only); the tint is the 'wash' layer,
 *  on the one feature per outline that the tile build marks gg_first=1. */
export const PARCEL_WASH_FILTER: any = ['==', ['get', 'gg_first'], 1]

/** A parcel with more rings than MapLibre fills (500) is also written as fill-only
 *  copies (gg_fill=1, gg_first=1) that split its ground into pieces the map can fill;
 *  the parcel itself keeps every ring without gg_first. Only the tint draws the copies:
 *  outlines, the clear tap layer, hover and labels skip them, so a piece's cut edge is
 *  never stroked and a tap always lands on the whole parcel. */
export const PARCEL_NOT_FILL_PIECE: any = ['!=', ['get', 'gg_fill'], 1]

/** `filter` for every parcel layer except the tint: no fill-only copies, plus the
 *  state gate when there is one. */
export function parcelLayerFilter(stateFilter?: any): any {
  return stateFilter ? ['all', PARCEL_NOT_FILL_PIECE, stateFilter] : PARCEL_NOT_FILL_PIECE
}

/** Normal parcel boundary width (unchanged from before). */
export const PARCEL_LINE_WIDTH = 2.2

const HOVERED: any = ['boolean', ['feature-state', 'hover'], false]

/** line-width for the parcel boundary layer: widens under the hovered parcel. */
export function parcelLineWidthExpr(): any {
  return ['case', HOVERED, PARCEL_HOVER_OUTLINE.casingWidth, PARCEL_LINE_WIDTH]
}

/** Paint for the white hover outline layer (one per parcel source). */
export function parcelHoverLinePaint(): Record<string, any> {
  return {
    'line-color': PARCEL_HOVER_OUTLINE.color,
    'line-width': PARCEL_HOVER_OUTLINE.width,
    'line-opacity': ['case', HOVERED, 1, 0],
  }
}

/** Layout for the hover outline: round joins so corners don't notch. */
export const PARCEL_HOVER_LINE_LAYOUT = { 'line-join': 'round', 'line-cap': 'round' } as const
