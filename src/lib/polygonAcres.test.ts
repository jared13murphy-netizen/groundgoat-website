// Map It screen acres == report acres (owner rule: no screen differs). The
// reference figures are the WGS84 geodesic area (pyproj Geod, the same
// ellipsoid PostGIS ST_Area(geography) measures), divided by 4046.8564224.
// Run: node src/lib/polygonAcres.test.ts
import assert from 'node:assert/strict'
import { polygonAcres } from './polygonGeometry.ts'
import { ringAcres } from './staffLandCover.ts'

const near = (got: number, want: number, tol: number, what: string) =>
  assert.ok(Math.abs(got - want) <= tol, `${what}: ${got.toFixed(4)} vs ${want.toFixed(4)}`)

// Minnehaha County SD field (the 12/20 54.55-vs-54.53 case's latitude).
const sd: [number, number][] = [[-96.80, 43.55], [-96.7952, 43.5501], [-96.7950, 43.5468], [-96.7975, 43.5462], [-96.8001, 43.5470]]
near(polygonAcres(sd), 38.5379, 0.001, 'SD open ring')
near(polygonAcres([...sd, sd[0]]), 38.5379, 0.001, 'SD closed ring')
// To the hundredth, as the screen prints it, the same as the report.
assert.equal(polygonAcres(sd).toFixed(2), '38.54')
// The old flat 111,320 m/degree read 38.5518 here (+0.036%), the drift
// behind 54.55 on screen vs 54.53 in the report.
assert.ok(polygonAcres(sd) < 38.545)
assert.equal(polygonAcres([[0, 0], [1, 1]]), 0)
// The staff Workshop's copy is the same calculation.
near(ringAcres(sd), polygonAcres(sd), 1e-9, 'staffLandCover.ringAcres')
console.log('polygonAcres: 7 passed')
