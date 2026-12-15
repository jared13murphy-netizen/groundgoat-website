'use client'

/**
 * MapItPrompt — the Map It project workflow card (owner 12/1). The
 * Add-a-tract prompt docks on the right side (owner 12/7); the compact bar
 * sits top centre. Never a modal: no backdrop, the map
 * stays free to pan and zoom ("scan") while it is up.
 *
 *   prompt   "Add a tract to <project>" — search box, Draw a tract /
 *            Choose a parcel / Cancel. Shown after + New → Create, after
 *            Add a New Tract and after Add another tract.
 *   compact  once Draw or Choose is picked: just the search box and its
 *            answer line, so the user can still jump somewhere else.
 *   saved    "<tract> saved to <project>" — Add another tract / I'm finished.
 *            Only after a successful save (the host decides).
 *
 * Look (owner: "I never like a flat black background. I like gradients …
 * shine"): a dark gradient surface with a soft top sheen and a light sweep,
 * the same family as the My Maps tiles (180° light-to-dark) and the pink
 * accent. Buttons solid (pink primary / gray secondary, black text); the
 * input white with a light gray border.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Loader2, MapPin, PenTool, Search, FileText } from 'lucide-react'
import Link from 'next/link'
import { grayBtn, pinkBtn, whiteInput } from './MyMapsShell'
import PopupCancel from '@/components/PopupCancel'
import {
  addStateOffer, promptText, savedText, SEARCH_EXAMPLES, SEARCH_PLACEHOLDER, STATE_NAMES, type MapItSearchAnswer,
} from '@/lib/mapItFlow'

const PINK = '#F58CDE'

export type PromptStage = 'prompt' | 'compact' | 'saved'

interface Props {
  stage: PromptStage
  projectName: string
  /** px from the top of the map (below the portal's own top bar). */
  top: number
  answer: MapItSearchAnswer | null
  /** "Zoom in until parcel lines show…" when the map is too far out. */
  hint: string | null
  searching: boolean
  onSearch: (q: string) => void
  /** Open the Reports panel for the tract just saved (saved popup). */
  onReports?: () => void
  /** Clear the answer + highlights (the "New search" button). */
  onNewSearch: () => void
  onDraw: () => void
  onChoose: () => void
  onCancel: () => void
  /** Draw / Choose state, so the compact bar can say what to do next. */
  drawing?: boolean
  choosing?: boolean
  saved?: { tractName: string; projectName: string } | null
  onAddAnother: () => void
  onFinished: () => void
  /** The saved popup's bottom Cancel: stay on this tract (owner 12/1: no ×). */
  onKeepEditing: () => void
  /** The plan is limited to its states (switch OFF): an "outside" answer may
   *  offer Add a State. False for every-state plans (nationwide, firm, staff). */
  stateLimited?: boolean
}

// A question the user must answer sits in the middle of the map (owner 12/2:
// "I didn't even notice this popup"); once search results are on the map the
// card goes back to the top so it never covers them.
const surface = (top: number, compact: boolean, center = false): CSSProperties => ({
  position: 'absolute', top: center ? '50%' : top, left: '50%',
  transform: center ? 'translate(-50%, -50%)' : 'translateX(-50%)', zIndex: 565,
  width: compact ? 'min(520px, calc(100% - 24px))' : 'min(580px, calc(100% - 24px))',
  boxSizing: 'border-box', borderRadius: 16, overflow: 'hidden', color: '#fff',
  padding: compact ? '10px 12px' : '16px 18px 14px',
  background: 'linear-gradient(160deg, #3a3a44 0%, #23232a 38%, #141418 72%, #0c0c0f 100%)',
  border: '1px solid rgba(255,255,255,0.16)',
  boxShadow: '0 18px 44px rgba(0,0,0,0.55), 0 2px 8px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.24), inset 0 -1px 0 rgba(0,0,0,0.6)',
  fontSize: 13, fontFamily: 'inherit',
})

// Owner 12/7: "Many users want to search the map themselves to find the
// parcel" — the Add-a-tract card is a tall card docked on the RIGHT side, so
// the middle of the map stays clear. It stays there with or without a search
// answer. (The saved question and the compact bar are unchanged.)
const sideSurface = (top: number): CSSProperties => ({
  ...surface(top, false),
  top, left: 'auto', right: 56, transform: 'none',   // 56: clear of the map's zoom buttons
  width: 'min(340px, calc(100% - 68px))',
  maxHeight: `calc(100% - ${top + 12}px)`, overflowY: 'auto',
  padding: '18px 16px 14px',
})
const sideBtn: CSSProperties = { width: '100%', justifyContent: 'center', height: 42 }

/** The shine: a soft glossy band across the top + a faint diagonal sweep,
 *  and a thin pink glint on the top edge. Never catches a click. */
function Sheen() {
  return (
    <>
      <div aria-hidden style={{ position: 'absolute', inset: 0, pointerEvents: 'none',
        background: 'linear-gradient(180deg, rgba(255,255,255,0.13) 0%, rgba(255,255,255,0.05) 30%, rgba(255,255,255,0) 50%)' }} />
      <div aria-hidden style={{ position: 'absolute', inset: 0, pointerEvents: 'none',
        background: 'linear-gradient(112deg, rgba(255,255,255,0) 28%, rgba(255,255,255,0.07) 42%, rgba(255,255,255,0) 56%)' }} />
      <div aria-hidden style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 1, pointerEvents: 'none',
        background: 'linear-gradient(90deg, rgba(245,140,222,0) 0%, rgba(245,140,222,0.75) 50%, rgba(245,140,222,0) 100%)' }} />
    </>
  )
}

const btnRow: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }
const muted: CSSProperties = { color: 'rgba(255,255,255,0.62)', fontSize: 12 }

function Btn({ kind, onClick, children, testId, disabled, title, style }: {
  kind: 'pink' | 'gray'; onClick: () => void; children: ReactNode; testId: string; disabled?: boolean; title?: string
  style?: CSSProperties
}) {
  const base = kind === 'pink' ? pinkBtn : grayBtn
  return (
    <button type="button" data-testid={testId} onClick={onClick} disabled={disabled} title={title}
            style={{ ...base, ...style, opacity: disabled ? 0.55 : 1, cursor: disabled ? 'default' : 'pointer' }}>
      {children}
    </button>
  )
}

export default function MapItPrompt(p: Props) {
  const [q, setQ] = useState('')
  const inputRef = useRef<HTMLInputElement | null>(null)
  // The prompt opens ready to type (not the compact bar: it must not steal
  // the keyboard from drawing, where Enter / Esc finish or cancel).
  useEffect(() => { if (p.stage === 'prompt') inputRef.current?.focus() }, [p.stage])

  const go = (text?: string) => {
    const t = (text ?? q).trim()
    if (!t || p.searching) return
    if (text != null) setQ(text)
    p.onSearch(t)
  }

  if (p.stage === 'saved') {
    const s = savedText(p.saved?.tractName, p.saved?.projectName)
    return (
      <div data-testid="mapit-saved-popup" role="dialog" aria-label={s.title}
           style={surface(p.top, false, true)} onMouseDown={(e) => e.stopPropagation()}>
        <Sheen />
        <div style={{ position: 'relative' }}>
          <div data-testid="mapit-saved-title" style={{ fontSize: 16, fontWeight: 700 }}>{s.title}</div>
          <div style={{ ...muted, fontSize: 13, marginTop: 4 }}>{s.line}</div>
          <div style={btnRow}>
            {/* Owner 12/2: the bar is hidden while this popup asks, so the
                saved tract's reports open from here. */}
            {p.onReports && <Btn kind="pink" testId="mapit-saved-reports" onClick={p.onReports}><FileText size={14} /> Reports</Btn>}
            <Btn kind="pink" testId="mapit-add-another" onClick={p.onAddAnother}>Add another tract</Btn>
            <Btn kind="gray" testId="mapit-finished" onClick={p.onFinished}>I&apos;m finished</Btn>
          </div>
          <PopupCancel tone="dark" onClick={p.onKeepEditing} testId="mapit-saved-cancel" style={{ marginTop: 8, marginBottom: -6 }} />
        </div>
      </div>
    )
  }

  const compact = p.stage === 'compact'
  const a = p.answer
  const words = promptText(p.projectName, a)
  const found = !!a && a.kind !== 'message' && a.kind !== 'outside' && a.kind !== 'pick'
  const addState = addStateOffer(a, !!p.stateLimited)

  const searchRow = (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
      <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
        <Search size={14} color="#71717A" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
        <input
          ref={inputRef} data-testid="mapit-search-input" value={q} placeholder={SEARCH_PLACEHOLDER}
          aria-label="Search for the spot"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') go() }}
          style={{ ...whiteInput, paddingLeft: 30, height: 38, fontSize: 13 }} />
      </div>
      <button type="button" data-testid="mapit-search-go" onClick={() => go()} disabled={!q.trim() || p.searching}
              style={{ ...grayBtn, height: 38, minWidth: 52, opacity: !q.trim() ? 0.7 : 1 }}>
        {p.searching ? <Loader2 size={14} className="animate-spin" /> : 'Go'}
      </button>
    </div>
  )

  const answerBits = (
    <>
      {a?.kind === 'pick' && a.choices?.length ? (
        <div data-testid="mapit-choices" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8, maxHeight: 128, overflowY: 'auto' }}>
          {a.choices.map((c) => (
            <button key={c.q} type="button" data-testid="mapit-choice" onClick={() => go(c.q)}
                    style={{ ...grayBtn, height: 30, padding: '0 10px', fontSize: 12 }}>{c.label}</button>
          ))}
        </div>
      ) : null}
      {addState && (
        <div style={{ marginTop: 8 }}>
          <Link href="/account/subscription?addState=1" data-testid="mapit-add-state"
                style={{ ...grayBtn, height: 30, padding: '0 12px', fontSize: 12, textDecoration: 'none' }}>
            Add {STATE_NAMES[addState] || addState} to your plan
          </Link>
        </div>
      )}
      {p.hint && found && <div data-testid="mapit-zoom-hint" style={{ ...muted, marginTop: 6, color: PINK }}>{p.hint}</div>}
    </>
  )

  if (compact) {
    const next = p.drawing ? 'Click to add corners, then Done.' : p.choosing ? 'Click the parcel you want.' : null
    return (
      <div data-testid="mapit-prompt" data-stage="compact" style={surface(p.top, true)} onMouseDown={(e) => e.stopPropagation()}>
        <Sheen />
        <div style={{ position: 'relative' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 6, minWidth: 0 }}>
            <span style={{ fontWeight: 700, color: PINK, whiteSpace: 'nowrap' }}>Adding to</span>
            <span style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.projectName}</span>
            {next && <span style={{ ...muted, marginLeft: 'auto', whiteSpace: 'nowrap' }}>{next}</span>}
          </div>
          {searchRow}
          {a && (
            <div style={{ marginTop: 6 }}>
              {found && a.title && <div data-testid="mapit-result-title" style={{ fontWeight: 600 }}>{a.title}</div>}
              <div data-testid="mapit-result-line" style={muted}>{a.message}</div>
            </div>
          )}
          {answerBits}
        </div>
      </div>
    )
  }

  return (
    <div data-testid="mapit-prompt" data-stage="prompt" role="region" aria-label={words.title}
         data-dock="right" style={sideSurface(p.top)} onMouseDown={(e) => e.stopPropagation()}>
      <Sheen />
      <div style={{ position: 'relative' }}>
        <div data-testid="mapit-result-title" style={{ fontSize: 16, fontWeight: 700, overflowWrap: 'anywhere' }}>{words.title}</div>
        <div data-testid="mapit-result-line" style={{ ...muted, fontSize: 13, marginTop: 4, marginBottom: 12 }}>{words.line}</div>
        {searchRow}
        {!a && <div style={{ ...muted, fontSize: 11, marginTop: 8, lineHeight: 1.5, color: 'rgba(255,255,255,0.5)' }}>{SEARCH_EXAMPLES}</div>}
        {answerBits}
        <div style={{ ...muted, fontSize: 12, marginTop: 16 }}>Or move the map yourself to find it, then:</div>
        <div style={{ ...btnRow, flexDirection: 'column', marginTop: 8 }}>
          <Btn kind="pink" testId="mapit-draw" onClick={p.onDraw} style={sideBtn}><PenTool size={14} /> Draw a tract</Btn>
          <Btn kind="pink" testId="mapit-choose" onClick={p.onChoose} style={sideBtn}><MapPin size={14} /> Choose a parcel</Btn>
          {a && a.kind !== 'message' && (
            <Btn kind="gray" testId="mapit-new-search" style={sideBtn} onClick={() => { setQ(''); p.onNewSearch(); inputRef.current?.focus() }}>New search</Btn>
          )}
        </div>
        <PopupCancel tone="dark" onClick={p.onCancel} testId="mapit-cancel" style={{ marginTop: 8, marginBottom: -6 }} />
      </div>
    </div>
  )
}
