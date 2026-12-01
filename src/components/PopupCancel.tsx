'use client'

/**
 * PopupCancel — THE way a popup is dismissed (owner 12/1): no "×" in the
 * corner of any popup; a plain-text "Cancel" sits at the very bottom
 * instead. No button background, no outline — gray text only:
 *   tone 'light' (white popups)  #52525B  (7.6:1 on white)
 *   tone 'dark'  (dark popups)   #A1A1AA  (7.9:1 on #18181B)
 * Escape / backdrop behaviour stays with each popup.
 */
import type { CSSProperties } from 'react'

export const POPUP_CANCEL_COLOR = { light: '#52525B', dark: '#A1A1AA' } as const

export function popupCancelStyle(tone: 'light' | 'dark' = 'dark'): CSSProperties {
  return {
    background: 'none', border: 'none', boxShadow: 'none', outline: 'none', padding: '8px 14px',
    color: POPUP_CANCEL_COLOR[tone], fontSize: 14, fontWeight: 500, fontFamily: 'inherit',
    cursor: 'pointer', textDecoration: 'none', lineHeight: 1.2,
  }
}

export default function PopupCancel({
  onClick, tone = 'dark', label = 'Cancel', disabled, testId = 'popup-cancel', style,
}: {
  onClick: () => void
  tone?: 'light' | 'dark'
  label?: string
  disabled?: boolean
  testId?: string
  /** extra style for the row (e.g. margin) */
  style?: CSSProperties
}) {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12, ...style }}>
      <button type="button" data-testid={testId} onClick={onClick} disabled={disabled}
              style={{ ...popupCancelStyle(tone), opacity: disabled ? 0.5 : 1, cursor: disabled ? 'default' : 'pointer' }}>
        {label}
      </button>
    </div>
  )
}
