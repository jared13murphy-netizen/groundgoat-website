'use client'

// Places on the Explore map (owner 12/28, same as the app): a round button
// just above Goat Search and a panel of round icons that slides up. One
// choice at a time; choosing closes the panel.
import { useEffect, useRef, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { EyeOff, Grip, X, createLucideIcon } from 'lucide-react'
import { PLACE_CATS, PLACE_GROUPS, PLACE_LABELS, PLACES_ATTRIBUTION, PLACES_NOTICE, type PlacesChoice } from '@/lib/places'

const PINK = '#F58CDE'
/** The Places icon (owner 12/28): two buildings, the shape of Ionicons
 *  "business-outline" (MIT) that the app uses, made as a lucide icon so it
 *  takes the same size / strokeWidth. Round button + Map Tools tile. */
export const PlacesIcon = createLucideIcon('two-buildings', [
  ['path', { d: 'M8.25 19.5v3M3.75 1.5h9a1.5 1.5 0 0 1 1.5 1.5v19.3125a.1875 .1875 0 0 1 -.1875 .1875H2.25V3a1.5 1.5 0 0 1 1.5 -1.5z', key: 'tall' }],
  ['path', { d: 'M15 9h5.25a1.5 1.5 0 0 1 1.5 1.5v12h-7.5V9.75a.75 .75 0 0 1 .75 -.75z', key: 'low' }],
  ['path', { d: 'M4.5 4.5v.01M4.5 8.25v.01M4.5 12v.01M4.5 15.75v.01M4.5 19.5v.01M8.25 4.5v.01M8.25 8.25v.01M8.25 12v.01M8.25 15.75v.01M12 4.5v.01M12 8.25v.01M12 12v.01M12 15.75v.01M12 19.5v.01M15.75 12v.01M15.75 15.75v.01M15.75 19.5v.01M18.75 12v.01M18.75 15.75v.01M18.75 19.5v.01', strokeWidth: '1.3', key: 'windows' }],
])

export default function PlacesPanel({ open, onOpenChange, choice, onChoose }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  choice: PlacesChoice
  onChoose: (c: PlacesChoice) => void
}) {
  const still = useReducedMotion()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const on = choice !== 'none'

  const close = () => { onOpenChange(false); buttonRef.current?.focus({ preventScroll: true }) }
  useEffect(() => {
    if (!open) return
    const kinds = panelRef.current
    const first = kinds?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? kinds?.querySelector<HTMLElement>('[aria-pressed]')
    first?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      onOpenChange(false)
      buttonRef.current?.focus({ preventScroll: true })
    }
    // Any click outside closes it, like the My Maps panel.
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (!panelRef.current?.contains(t) && !buttonRef.current?.contains(t)) onOpenChange(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown, true)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown, true)
    }
  }, [open, onOpenChange])

  const item = (key: PlacesChoice, label: string, color: string, icon: ReactNode, title?: string) => (
    <button key={key} type="button" aria-pressed={choice === key} title={title}
            onClick={() => { onChoose(key); close() }}
            className="flex flex-col items-center gap-1.5 rounded-xl py-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
      <span aria-hidden className="flex h-12 w-12 items-center justify-center rounded-full"
            style={{ background: color, boxShadow: choice === key ? `0 0 0 2px #111, 0 0 0 5px ${PINK}` : 'inset 0 0 0 2px rgba(255,255,255,0.9)' }}>
        {icon}
      </span>
      <span className="text-[12px] leading-tight text-white" style={{ fontWeight: choice === key ? 700 : 400 }}>{label}</span>
    </button>
  )

  return (
    <>
      <button ref={buttonRef} type="button" data-testid="places-button" aria-label={on ? `${PLACE_LABELS.tool}, on` : PLACE_LABELS.tool} title={PLACE_LABELS.tool}
              aria-haspopup="dialog" aria-expanded={open}
              onClick={() => onOpenChange(!open)}
              // White with dark icons, like the zoom and compass buttons above it.
              className="absolute right-[10px] flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#333] hover:bg-[#f2f2f2] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2563eb]"
              style={{ bottom: 148, zIndex: 10, boxShadow: '0 0 0 2px rgba(0,0,0,0.1)' }}>
        {/* 3 px lines, as the zoom buttons' + and − are drawn. */}
        <PlacesIcon size={26} strokeWidth={3} absoluteStrokeWidth aria-hidden />
        {on && <span aria-hidden data-testid="places-on-dot" className="absolute right-0 top-0 h-3 w-3 rounded-full border-2 border-white" style={{ background: PINK }} />}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div ref={panelRef} role="dialog" aria-label={PLACE_LABELS.tool} data-testid="places-panel"
                      initial={still ? { opacity: 0 } : { opacity: 0, y: 80 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={still ? { opacity: 0 } : { opacity: 0, y: 80 }}
                      transition={{ duration: 0.22, ease: 'easeOut' }}
                      className="fixed inset-x-0 bottom-0 max-h-[80vh] overflow-y-auto rounded-t-2xl bg-[#111] p-4 sm:absolute sm:inset-x-auto sm:bottom-[202px] sm:right-[10px] sm:max-h-[calc(100%-290px)] sm:min-h-[260px] sm:w-[360px] sm:rounded-2xl"
                      style={{ zIndex: 560, border: '1px solid rgba(255,255,255,0.15)', boxShadow: '0 4px 24px rgba(0,0,0,0.5)' }}>
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[16px] font-bold text-white">{PLACE_LABELS.tool}</span>
              <button type="button" aria-label="Close" onClick={close}
                      className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white">
                <X size={16} aria-hidden />
              </button>
            </div>
            <div role="group" aria-label={PLACE_LABELS.tool} className="grid grid-cols-4 gap-x-2 gap-y-3">
              {item('all', PLACE_LABELS.all, PINK, <Grip size={26} strokeWidth={3} color="#000" />)}
              {PLACE_GROUPS.map((g) => {
                const c = PLACE_CATS.find((k) => k.group === g.key)!
                // eslint-disable-next-line @next/next/no-img-element
                return item(g.key, g.label, c.color, <img src={`/map-icons/gg-poi-${c.cat}.png`} alt="" width={26} height={26} />,
                  'title' in g ? g.title : undefined)
              })}
              {on && item('none', PLACE_LABELS.none, '#3f3f46', <EyeOff size={22} color="#fff" />)}
            </div>
            <details className="mt-3 text-[10px] leading-snug text-white/60">
              <summary className="cursor-pointer">{PLACES_ATTRIBUTION.overture}, {PLACES_ATTRIBUTION.osm}</summary>
              <div className="mt-1">{PLACES_NOTICE}</div>
            </details>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}
