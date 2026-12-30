// Every map file imports MapLibre from HERE, so this runs before the first map.
import maplibregl from 'maplibre-gl'

// ONE tile worker. MapLibre starts one by default, but up to 3 in Safari. In
// 5.20 - 6.15 more than one can blank parcel tiles: a refreshed tile may go to
// a worker that never had it, that worker keeps nothing when the server says
// "unchanged" (same ETag), and the next label or layer change then fails with
// "Should not be trying to reload a tile that was never loaded". Dropping the
// ETag is not enough: a change made while the refresh is still loading fails
// the same way. Cost: the last tiles of a first look at a big city come up to
// a second later in Safari.
// Upstream fix, in 6.16.0 only (no 5.x has it):
// https://github.com/maplibre/maplibre-gl-js/pull/8771
// From 6.16.0 on this line can go, once the refresh-while-changing case is
// tested with 3 workers.
maplibregl.setWorkerCount(1)

// Safari before 15.4 has no Object.hasOwn. Next.js adds it to the page but not
// to workers, and MapLibre 5.24 calls it there for every tile (5.18 did not),
// so those maps would stay empty. Give the worker the same function first.
const HAS_OWN = 'Object.hasOwn||(Object.hasOwn=function(o,k){return Object.prototype.hasOwnProperty.call(o,k)});'
if (typeof window !== 'undefined' && !/\[native code\]/.test(String(Object.hasOwn))) {
  const code = `${HAS_OWN}importScripts(${JSON.stringify(maplibregl.getWorkerUrl())})`
  maplibregl.setWorkerUrl(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })))
}

export default maplibregl
