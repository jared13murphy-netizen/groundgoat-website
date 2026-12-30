'use client'

/**
 * Width (px) of whatever panel is docked on the right edge of the map right
 * now — 0 when none is open (owner 11/17).
 *
 * The Goat Search result bar ("Show me Parcel… · Add All to Report") is
 * centred on the screen and layered above the parcel panel, so it landed
 * right on the panel's Reports / Add Comp buttons and swallowed the click.
 * A Fortress Bank user could not start a comp report. Bars that float over
 * the map centre themselves on the visible map with this instead.
 *
 * Right-docked panels mark themselves with `data-gg-right-panel`; a floating
 * card that is not docked (Mailings) uses the value "card".
 */
import { useEffect, useState } from 'react'

/** A vertical band [top, bottom] in px: only panels reaching into it count. */
export type Band = readonly [number, number]
const inBand = (r: DOMRect, band?: Band) => !band || (r.top < band[1] && r.bottom > band[0])

/** Set on <html> while the top bar lies over the panels (PortalNavBar navOver):
 *  the right panels then start below it (globals.css, "Docked side panels"). */
export const NAV_OVER_ATTR = 'data-gg-nav-over'
/** A docked panel moved down for that reason still counts as in the bar's way.
 *  Otherwise the bar would move back, the panel up, and so on for ever. */
const movedDown = (el: HTMLElement) =>
  document.documentElement.hasAttribute(NAV_OVER_ATTR) && !!el.dataset && 'ggRightPanel' in el.dataset && el.dataset.ggRightPanel !== 'card'

export function rightPanelInset(band?: Band, extra = ''): number {
  if (typeof document === 'undefined') return 0
  let inset = 0
  document.querySelectorAll<HTMLElement>('[data-gg-right-panel]' + extra).forEach(el => {
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.height > 0 && (inBand(r, band) || movedDown(el))) inset = Math.max(inset, window.innerWidth - r.left)
  })
  // A panel covering most of the screen (phones) leaves no map to centre on.
  if (inset > window.innerWidth * 0.75) return 0
  return Math.max(0, Math.round(inset))
}

export function useRightPanelInset(): number {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const update = () => setInset(rightPanelInset())
    update()
    const mo = new MutationObserver(update)
    mo.observe(document.body, { childList: true, subtree: true })
    window.addEventListener('resize', update)
    // The panel slides in; re-measure once it has settled.
    const t = window.setInterval(update, 500)
    return () => { mo.disconnect(); window.removeEventListener('resize', update); window.clearInterval(t) }
  }, [])
  return inset
}

/**
 * Owner 12/23: nothing may cover a primary button. The open Filters panel
 * (fixed, right, 480 px, above the top bar) covered the top bar's Mailings
 * button on every window up to 1440 px wide; the left list panels do the
 * same to the left end of the bar. The top bar centres itself in the space
 * the docked panels leave (`data-gg-right-panel` / `data-gg-left-panel`).
 */
export function leftPanelInset(band?: Band): number {
  if (typeof document === 'undefined') return 0
  let inset = 0
  document.querySelectorAll<HTMLElement>('[data-gg-left-panel]').forEach(el => {
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.height > 0 && inBand(r, band)) inset = Math.max(inset, r.right)
  })
  if (inset > window.innerWidth * 0.75) return 0
  return Math.max(0, Math.round(inset))
}

export type PanelInsets = { left: number, right: number, width: number }

export function usePanelInsets(band?: Band): PanelInsets {
  const [v, setV] = useState<PanelInsets>({ left: 0, right: 0, width: 0 })
  useEffect(() => {
    const update = () => {
      // The top bar also keeps clear of the user menu pill (data-gg-nav-avoid).
      const next = { left: leftPanelInset(band), right: rightPanelInset(band, band ? ', [data-gg-nav-avoid]' : ''), width: window.innerWidth }
      setV(prev => (prev.left === next.left && prev.right === next.right && prev.width === next.width) ? prev : next)
    }
    update()
    const mo = new MutationObserver(update)
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] })
    window.addEventListener('resize', update)
    const t = window.setInterval(update, 250)
    return () => { mo.disconnect(); window.removeEventListener('resize', update); window.clearInterval(t) }
  }, [band?.[0], band?.[1]]) // eslint-disable-line react-hooks/exhaustive-deps
  return v
}

/** Labels off when the full bar would not fit between the panels. */
export function navNeedsCompact(fullWidth: number, insets: PanelInsets, margin = 24): boolean {
  if (!fullWidth || !insets.width) return false
  return fullWidth > insets.width - insets.left - insets.right - margin
}

/** The bar is never pushed off the screen (12/24, seen on a 390 px phone:
 *  keeping clear of the user menu pill left 241 px for a 391 px icons-only
 *  bar, so it hung 75 px off the left edge and the Map button was gone).
 *  When the bar as it is shown now is wider than the space the panels and
 *  the pill leave, it centres on the whole window, as it did before. */
export function navFits(barWidth: number, insets: PanelInsets): boolean {
  if (!barWidth || !insets.width) return true
  return barWidth <= insets.width - insets.left - insets.right
}

/** 12/24: a desktop window (768 px and wider) where the icons-only bar does
 *  not fit between the panels and the user pill (1024 with a list panel;
 *  1280 with a list panel and Filters): the buttons draw closer together,
 *  and if that still does not fit the bar sits above the panels. Phones
 *  keep the whole-window rule above, unchanged. */
export function navTightOrOver(iconsWidth: number, insets: PanelInsets): boolean {
  if (!iconsWidth || insets.width < 768) return false
  return !navFits(iconsWidth, insets)
}
