// iPad (Safari and Chrome are the same engine there): the Map page is one
// fixed screen that must never scroll. After the on-screen keyboard closes,
// or after an accidental page pinch, the browser can leave the page shifted
// a little, which slides the top menu out of view until something forces a
// redraw (Cody Holst, 12/7). Whenever nothing is being typed into and the
// page is shifted, put it back.
export function pageIsShifted(scrollY: number, viewportOffsetTop: number): boolean {
  return Math.abs(scrollY) > 0.5 || Math.abs(viewportOffsetTop) > 0.5
}

export function typingInto(el: Element | null): boolean {
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable === true
}

export function keepPageAtTop(): () => void {
  if (typeof window === 'undefined') return () => {}
  const vv = window.visualViewport
  let timer: ReturnType<typeof setTimeout> | null = null
  const fix = () => {
    // Zoomed in on purpose (pinch): leave it alone — moving the page would fight the user.
    if (vv && vv.scale > 1.01) return
    if (typingInto(document.activeElement)) return
    if (pageIsShifted(window.scrollY, vv ? vv.offsetTop : 0)) window.scrollTo(0, 0)
  }
  const soon = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(fix, 250)      // after the keyboard has finished closing
  }
  window.addEventListener('scroll', soon, { passive: true })
  document.addEventListener('focusout', soon)
  vv?.addEventListener('resize', soon)
  vv?.addEventListener('scroll', soon)
  return () => {
    if (timer) clearTimeout(timer)
    window.removeEventListener('scroll', soon)
    document.removeEventListener('focusout', soon)
    vv?.removeEventListener('resize', soon)
    vv?.removeEventListener('scroll', soon)
  }
}
