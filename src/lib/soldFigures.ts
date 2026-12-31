// When the server says a listing's price covers only its sold tracts
// (figures_scope 'sold_tracts'), the figures beside it are that same set, as sent.
// null = show the listing's own figures, as before (all tracts, or an older server).
const num = (v: unknown): number | null => (Number(v) > 0 ? Number(v) : null)

export interface FigureFields {
  figures_scope?: string | null
  figures_label?: string | null
  figure_acres?: number | string | null
  figure_tillable_acres?: number | string | null
  figure_pct_tillable?: number | null
  figure_soil_rating?: number | null
  figure_soil_rating_type?: string | null
}

export function soldFigures(listing: object | null | undefined) {
  const l = listing as FigureFields | null | undefined
  if (l?.figures_scope !== 'sold_tracts') return null
  return {
    acres: num(l.figure_acres),
    tillableAcres: num(l.figure_tillable_acres),
    pctTillable: num(l.figure_pct_tillable),
    soilRating: num(l.figure_soil_rating),
    ratingType: l.figure_soil_rating_type || null,
    label: l.figures_label || null,
  }
}
