// Regression 12/16: the 3D effect's first run must not move the camera (its
// easeTo cancelled the deep-link flyTo). Run: node src/lib/terrainCamera.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { terrainCameraMove } from './terrainCamera.ts'

// fresh load, 3D off, flat map -> no camera move (the bug)
assert.equal(terrainCameraMove(null, false, 0, 0), 'none')
// first run even if somehow tilted -> still none (nothing was turned off)
assert.equal(terrainCameraMove(null, false, 30, 10), 'none')
// mapLoaded re-run / unrelated re-run with 3D unchanged -> none
assert.equal(terrainCameraMove(false, false, 0, 0), 'none')
assert.equal(terrainCameraMove(true, true, 45, 0), 'none')
// user turns 3D on -> tilt
assert.equal(terrainCameraMove(false, true, 0, 0), 'tilt')
assert.equal(terrainCameraMove(null, true, 0, 0), 'tilt')
// user turns 3D off while tilted or rotated -> flatten
assert.equal(terrainCameraMove(true, false, 45, 0), 'flatten')
assert.equal(terrainCameraMove(true, false, 0, 20), 'flatten')
assert.equal(terrainCameraMove(true, false, 0, -20), 'flatten')
// user turns 3D off on an already flat map -> nothing to do
assert.equal(terrainCameraMove(true, false, 0, 0), 'none')

// wiring: both camera moves in ExploreMap are gated by the decision
const src = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
assert.ok(src.includes("if (cameraMove === 'tilt') map.easeTo({ pitch: targetPitch, duration: 600 })"))
assert.ok(src.includes("if (cameraMove === 'flatten') map.easeTo({ pitch: 0, bearing: 0, duration: 600 })"))
assert.equal((src.match(/map\.easeTo\(\{ pitch: 0, bearing: 0/g) || []).length, 1)
console.log('terrainCamera ok')
