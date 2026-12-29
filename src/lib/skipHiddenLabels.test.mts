// Run: node src/lib/skipHiddenLabels.test.mts
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { skipHiddenLabels, withoutHiddenLabels } from './skipHiddenLabels.ts'

// The installed MapLibre still has the shader line this relies on, exactly once
// (a MapLibre upgrade that changes it must fail here, not slow the map down).
const dist = readFileSync(new URL('../../node_modules/maplibre-gl/dist/maplibre-gl.js', import.meta.url), 'utf8')
assert.equal(dist.split('v_data1=vec3(gamma_scale,size,interpolated_fade_opacity);').length - 1, 1)
assert.equal(withoutHiddenLabels(dist).split('if(interpolated_fade_opacity<=0.0)gl_Position=').length - 1, 1)
// Every other shader is passed through untouched.
assert.equal(withoutHiddenLabels('void main(){}'), 'void main(){}')

const sent: string[] = []
const gl = { shaderSource: (_: any, s: string) => { sent.push(s) } }
skipHiddenLabels({ getCanvas: () => ({ getContext: (t: string) => (t === 'webgl2' ? gl : null) }) } as any)
gl.shaderSource({}, 'v_data1=vec3(gamma_scale,size,interpolated_fade_opacity);}')
assert.match(sent[0], /gl_Position=vec4\(2\.0,2\.0,2\.0,1\.0\);}$/)
skipHiddenLabels({ getCanvas: () => ({ getContext: () => null }) } as any) // no WebGL: no throw

const map = readFileSync(new URL('../components/map/ExploreMap.tsx', import.meta.url), 'utf8')
assert.equal((map.match(/skipHiddenLabels\(map\)/g) || []).length, 1)
console.log('skipHiddenLabels: all passed')
