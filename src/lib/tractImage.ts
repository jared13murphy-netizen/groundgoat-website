// The tract picture's address. The API's image_url carries ?v=<picture>, which
// changes when the picture is redrawn, so a browser never keeps showing the old
// one. Without an image_url, the bare /api/tracts/{id}/image address.

export function tractImageAddress(imageUrl: string | null | undefined, tractId: string, apiUrl: string): string {
  const url = (imageUrl || '').trim() || `${apiUrl}/api/tracts/${tractId}/image`
  // Our own picture endpoint is always asked on the API this page uses (an old
  // row may name a retired host); anything else is used as it is.
  const own = url.indexOf('/api/tracts/')
  if (own < 0) return url
  return `${apiUrl}${url.slice(own)}${url.includes('?') ? '&' : '?'}w=600&q=80`
}
