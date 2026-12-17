// 3D terrain on/off -> camera move. Import-free so node can test it directly.
//
// Bug (12/16): on a fresh load of /access?focusLat=..&focusLng=..&focusZoom=..
// (and /go share links, admin "View on Map") the focus effect started its
// flyTo, and a few ms later the 3D effect's first run (3D off, map just
// loaded) called easeTo({pitch:0,bearing:0}), which cancels any running
// camera animation, so the map stayed on the home view. The 3D effect must
// move the camera only when the user really changes 3D, and never to
// "flatten" a map that is already flat.

export type TerrainCameraMove = 'tilt' | 'flatten' | 'none'

/**
 * @param prevOn  3D state the camera was last set for; null on the first run
 *                (map just loaded, nothing applied yet)
 * @param nextOn  3D state now
 * @param pitch   current map pitch (degrees)
 * @param bearing current map bearing (degrees)
 */
export function terrainCameraMove(prevOn: boolean | null, nextOn: boolean, pitch: number, bearing: number): TerrainCameraMove {
  if (nextOn) return prevOn === true ? 'none' : 'tilt'
  // 3D off: flatten only when the user turned it off and the map is tilted
  // or rotated. First run (prevOn null) or no change -> leave the camera alone.
  if (prevOn !== true) return 'none'
  const flat = Math.abs(pitch) < 0.01 && Math.abs(bearing) < 0.01
  return flat ? 'none' : 'flatten'
}
