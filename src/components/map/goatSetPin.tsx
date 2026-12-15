'use client'

// Set Pin uses the pink goat pin (owner 12/15: "use this pin instead of the
// red one"). Every piece reuses mailingsPin.ts unchanged, so the Set Pin,
// saved, shared and Mailings pins are one and the same drawing.

import { useEffect, useRef } from 'react'
import { mailingsPinElement, MAIL_PIN_TIP_OFFSET } from './mailingsPin'

/** Marker options: anchor bottom + offset puts the TIP on the coordinate. */
export function goatSetPinMarkerOptions() {
  return {
    element: mailingsPinElement('pin'),
    anchor: 'bottom' as const,
    offset: MAIL_PIN_TIP_OFFSET,
    subpixelPositioning: true,
  }
}

// Placement cursor: the same 40 x 54 pin, hotspot on its tip (20, 50). A
// CSS cursor image cannot load /goat-icon-white.png itself, so the goat is
// scaled down once into a data URI and put in the pin's <image>. Until that
// is ready (or if it fails) the cursor is a plain crosshair.
const TIP_X = 20
const TIP_Y = 50
export const SET_PIN_CURSOR_FALLBACK = 'crosshair'
let cursorPromise: Promise<string> | null = null

export function goatSetPinCursor(): Promise<string> {
  if (cursorPromise) return cursorPromise
  cursorPromise = new Promise<string>(resolve => {
    const img = new Image()
    img.onload = () => {
      try {
        // 3x the 21 px drawn width, so the goat stays sharp on retina.
        const c = document.createElement('canvas')
        c.width = 63
        c.height = Math.round(63 * img.naturalHeight / img.naturalWidth)
        const ctx = c.getContext('2d')
        if (!ctx) { resolve(SET_PIN_CURSOR_FALLBACK); return }
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(img, 0, 0, c.width, c.height)
        const svg = mailingsPinElement('pin').innerHTML
          .replace('href="/goat-icon-white.png"', `href="${c.toDataURL('image/png')}"`)
        resolve(`url("data:image/svg+xml,${encodeURIComponent(svg)}") ${TIP_X} ${TIP_Y}, ${SET_PIN_CURSOR_FALLBACK}`)
      } catch {
        resolve(SET_PIN_CURSOR_FALLBACK)
      }
    }
    img.onerror = () => resolve(SET_PIN_CURSOR_FALLBACK)
    img.src = '/goat-icon-white.png'
  })
  return cursorPromise
}

/** Small goat pin for lists (My Pins row). */
export function GoatPinIcon({ height = 16 }: { height?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const host = ref.current
    if (!host) return
    const svg = mailingsPinElement('pin').firstElementChild
    if (!svg) return
    svg.setAttribute('width', String(height * 40 / 54))
    svg.setAttribute('height', String(height))
    host.replaceChildren(svg)
  }, [height])
  return <span ref={ref} aria-hidden="true" style={{ display: 'inline-block', width: height * 40 / 54, height, flexShrink: 0 }} />
}
