/**
 * The one map pin: a teardrop whose tip is the bottom centre of the image.
 * The grain elevators (grainBids.ts) and Places (placesLayer.ts) both draw it,
 * and the app's PNGs are built from this same function. Import-free, and no
 * outside names inside drawPinBody: the app's icon build runs it on its own.
 */
/** Size of the image, CSS px, before a layer's icon-size. */
export const PIN_W = 30
export const PIN_H = 40

/** Draws the empty pin at `s`x and says where its picture goes (centre). */
export function drawPinBody(
  ctx: CanvasRenderingContext2D, s: number,
  fill: string | ((top: number, bottom: number) => CanvasGradient), outline: string,
): { cx: number; cy: number } {
  const w = 30 * s, h = 40 * s
  const cx = w / 2, r = 13 * s, cy = r + 1.5 * s
  ctx.beginPath()
  ctx.arc(cx, cy, r, Math.PI * 0.82, Math.PI * 0.18)
  ctx.quadraticCurveTo(cx + r * 0.55, cy + r * 1.25, cx, h - 1.5 * s)
  ctx.quadraticCurveTo(cx - r * 0.55, cy + r * 1.25, cx - r * Math.cos(Math.PI * 0.18), cy + r * Math.sin(Math.PI * 0.18))
  ctx.closePath()
  ctx.fillStyle = typeof fill === 'string' ? fill : fill(cy - r, h)
  ctx.fill()
  ctx.lineWidth = 1.5 * s
  ctx.strokeStyle = outline
  ctx.stroke()
  return { cx, cy }
}

/** A Places pin: the kind's colour, white outline and the kind's glyph, all as in
 *  its circle in the panel (owner 12/30: the same glyph colour, so it is drawn as
 *  the file has it). 13 px on the map, the size it had in the old circles, so its
 *  lines are as heavy as before. */
export function drawPlacePin(ctx: CanvasRenderingContext2D, s: number, color: string, glyph: CanvasImageSource | null): void {
  const { cx, cy } = drawPinBody(ctx, s, color, '#ffffff')
  if (!glyph) return
  const size = 15.3 * s
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(glyph, cx - size / 2, cy - size / 2, size, size)
}
