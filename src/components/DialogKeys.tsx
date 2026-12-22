'use client'

/**
 * Keyboard behaviour for a pop-up (WCAG 2.1.2, 2.4.3): put this anywhere
 * inside the element that has role="dialog". While the pop-up is shown,
 * focus moves into it, Tab stays inside it, Escape closes it, and when it
 * closes focus goes back to the button that opened it. Draws nothing.
 */

import { useEffect, useRef } from 'react'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export default function DialogKeys({ onClose }: { onClose: () => void }) {
  const marker = useRef<HTMLSpanElement>(null)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    const dialog = marker.current?.closest('[role="dialog"]') as HTMLElement | null
    if (!dialog) return
    const opener = document.activeElement as HTMLElement | null
    const items = () =>
      Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null)
    if (!dialog.contains(document.activeElement)) {
      const first = items()[0]
      if (first) first.focus()
      else {
        if (!dialog.hasAttribute('tabindex')) dialog.setAttribute('tabindex', '-1')
        dialog.focus()
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close.current()
        return
      }
      if (e.key !== 'Tab') return
      const list = items()
      if (list.length === 0) {
        e.preventDefault()
        return
      }
      const first = list[0]
      const last = list[list.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      if (opener && document.contains(opener)) opener.focus()
    }
  }, [])

  return <span ref={marker} hidden />
}
