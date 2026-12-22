// Mailings center marker (owner 12/14): a pin in the brand pink with the
// goat-only logo (/goat-icon-white.png, the same asset the map and Command
// Center use) in the round head, and a soft shadow under the tip.
//
// Geometry, in CSS pixels (the SVG is vector, so it is sharp on any screen;
// the 3000 px logo is scaled down, never up):
//   box 40 x 54, head circle centre (20, 19) r 17, tip at (20, 50); the
//   sides are the tangents from the tip to the circle (5.79/34.21, 28.32),
//   shadow ellipse centred on the tip, 3 px of it below the tip.
// MapLibre anchors the BOTTOM-CENTRE of the box at the point; the tip is
// H - TIP_Y = 4 px above the bottom, so the offset moves the box down by that
// much and the tip lands exactly on the chosen coordinate at every zoom.

export const MAIL_PIN_PINK = '#F58CDE'      // gg-pink (tailwind)
export const MAIL_PIN_GOAT = '#0A0A0A'      // gg-black: solid goat on pink
const W = 40
const H = 54
const TIP_Y = 50
export const MAIL_PIN_TIP_OFFSET: [number, number] = [0, H - TIP_Y]

// The logo PNG is 3000 x 3099; its white shape becomes a solid-colour goat
// through a luminance mask (the drawing itself is the asset, unchanged).
const GOAT_W = 21
const GOAT_H = GOAT_W * 3099 / 3000

function svg(kind: 'pin' | 'circle', maskId: string): string {
  const head = kind === 'pin'
    // Two straight sides tangent to the head circle, meeting at the tip.
    ? `<path d="M20 ${TIP_Y} L5.79 28.32 A17 17 0 1 1 34.21 28.32 Z" fill="${MAIL_PIN_PINK}"/>`
    : `<circle cx="20" cy="27" r="18" fill="${MAIL_PIN_PINK}"/>`
  const cy = kind === 'pin' ? 19 : 27
  const gx = 20 - GOAT_W / 2
  const gy = cy - GOAT_H / 2 - 0.5
  const shadow = kind === 'pin'
    ? `<ellipse cx="20" cy="${TIP_Y}" rx="7" ry="2.6" fill="#000" opacity="0.32" filter="url(#${maskId}-blur)"/>`
    : `<ellipse cx="20" cy="48" rx="13" ry="3" fill="#000" opacity="0.30" filter="url(#${maskId}-blur)"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true" focusable="false" style="display:block;overflow:visible">
<defs>
<filter id="${maskId}-blur" x="-50%" y="-200%" width="200%" height="500%"><feGaussianBlur stdDeviation="1.4"/></filter>
<mask id="${maskId}" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}">
<image href="/goat-icon-white.png" x="${gx.toFixed(2)}" y="${gy.toFixed(2)}" width="${GOAT_W}" height="${GOAT_H.toFixed(2)}" preserveAspectRatio="xMidYMid meet"/><!-- num-ok: SVG pixels -->
</mask>
</defs>
${shadow}
${head}
<rect x="0" y="0" width="${W}" height="${H}" fill="${MAIL_PIN_GOAT}" mask="url(#${maskId})"/>
</svg>`
}

let seq = 0

/** The marker element: give it to `new maplibregl.Marker({ element, anchor: 'bottom', offset: MAIL_PIN_TIP_OFFSET })`. */
export function mailingsPinElement(kind: 'pin' | 'circle' = 'pin'): HTMLDivElement {
  const el = document.createElement('div')
  el.className = 'gg-mailings-pin'
  el.style.width = `${W}px`
  el.style.height = `${H}px`
  el.innerHTML = svg(kind, `gg-mail-goat-${++seq}`)
  return el
}

/** Fallback circle (not used on the map): its centre (20, 27) sits on the point. */
export const MAIL_CIRCLE_OFFSET: [number, number] = [0, H - 27]
