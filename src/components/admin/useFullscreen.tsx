'use client'
/**
 * Full screen for one element (owner 11/30: a full-screen button for the
 * Command Center page and for its map). Uses the browser's Fullscreen API,
 * with the webkit-prefixed calls older Safari (iPad) still needs. Escape or
 * the same button leaves full screen.
 */
import { useCallback, useEffect, useState } from 'react'

type FsDoc = Document & {
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => Promise<void> | void
  webkitFullscreenEnabled?: boolean
}
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void }

const fsElement = (): Element | null => {
  if (typeof document === 'undefined') return null
  const d = document as FsDoc
  return d.fullscreenElement ?? d.webkitFullscreenElement ?? null
}

export function useFullscreen(ref: React.RefObject<HTMLElement | null>) {
  const [on, setOn] = useState(false)
  const [supported, setSupported] = useState(false)
  useEffect(() => {
    const d = document as FsDoc
    setSupported(!!(d.fullscreenEnabled || d.webkitFullscreenEnabled))
    const sync = () => setOn(!!ref.current && fsElement() === ref.current)
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('webkitfullscreenchange', sync)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('webkitfullscreenchange', sync)
    }
  }, [ref])
  const toggle = useCallback(async () => {
    const el = ref.current as FsEl | null
    if (!el) return
    const d = document as FsDoc
    try {
      if (fsElement() === el) {
        await (d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.())
      } else if (el.requestFullscreen) {
        await el.requestFullscreen()
      } else {
        await el.webkitRequestFullscreen?.()
      }
    } catch { /* the browser refused (e.g. not from a click): nothing to do */ }
  }, [ref])
  return { on, toggle, supported }
}

/** The two-arrow expand / collapse icon. */
export function FsIcon({ on }: { on: boolean }) {
  return on ? (
    <svg viewBox="0 0 16 16" width="1em" height="1em" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M6 1v5H1M10 1v5h5M6 15v-5H1M10 15v-5h5" />
    </svg>
  ) : (
    <svg viewBox="0 0 16 16" width="1em" height="1em" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <path d="M1 6V1h5M15 6V1h-5M1 10v5h5M15 10v5h-5" />
    </svg>
  )
}
