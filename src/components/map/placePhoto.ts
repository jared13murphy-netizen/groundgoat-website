/**
 * The picture at the top of a place's pop-up. ONE place to change where it
 * comes from: return its address and the pop-up shows it once it has
 * loaded; null (every place, for now) = the card without a photo.
 */
export type PlacePhoto = { url: string; alt: string }

export async function placePhoto(_place: { lat: number; lng: number; name: string; cat: string }): Promise<PlacePhoto | null> {
  return null
}
