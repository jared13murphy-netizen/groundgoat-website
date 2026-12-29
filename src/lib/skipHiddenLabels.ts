/**
 * Labels that lost their spot cost nothing to draw (12/29).
 *
 * MapLibre keeps every label of a tile on the graphics card and paints the ones
 * without room fully transparent. Chicago at zoom 12 has 84,000 parcel labels
 * and room for 175, so each frame painted 84,000 labels on top of each other
 * to show 175. This adds one line to MapLibre's text shader: a label whose
 * opacity is 0 is moved off screen, so it is never painted. What is on screen
 * does not change.
 *
 * Call right after `new maplibregl.Map(...)` (shaders are built on the first
 * frame). If MapLibre ever changes that shader the text is left as it is: the
 * map works, just slower, and skipHiddenLabels.test.mts fails.
 */
const FADE = 'v_data1=vec3(gamma_scale,size,interpolated_fade_opacity);'

export function withoutHiddenLabels(shader: string): string {
  return shader.replace(FADE, `${FADE}if(interpolated_fade_opacity<=0.0)gl_Position=vec4(2.0,2.0,2.0,1.0);`)
}

export function skipHiddenLabels(map: { getCanvas(): HTMLCanvasElement }): void {
  const canvas = map.getCanvas()
  // The same context MapLibre just made (a canvas has only one).
  const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl')) as WebGLRenderingContext | null
  if (!gl) return
  const shaderSource = gl.shaderSource.bind(gl)
  gl.shaderSource = (shader, source) => shaderSource(shader, withoutHiddenLabels(source))
}
