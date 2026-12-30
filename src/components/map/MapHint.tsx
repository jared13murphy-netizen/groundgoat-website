'use client'

import type { ReactNode } from 'react'
import { useRightPanelInset } from '@/lib/useRightPanelInset'

/** The line at the top of the map that says what a click does now (Set Pin,
 *  Quick Draw). Centred on the part of the map the docked panel leaves, and
 *  below the panels (400): it never lies over a panel's header. A panel that
 *  fills a phone covers it; the Quick Draw panel says the same itself. */
export default function MapHint({ children }: { children: ReactNode }) {
  const inset = useRightPanelInset()
  return (
    <div
      role="status"
      style={{
        position: 'absolute',
        top: 72,
        left: `calc((100% - ${inset}px) / 2)`,
        transform: 'translateX(-50%)',
        width: 'max-content',
        maxWidth: `calc(100% - ${inset}px - 24px)`,
        boxSizing: 'border-box',
        textAlign: 'center',
        zIndex: 390,
        background: 'rgba(0,0,0,0.75)',
        backdropFilter: 'blur(4px)',
        color: '#fff',
        fontSize: 12,
        fontWeight: 500,
        padding: '8px 14px',
        borderRadius: 18,
        boxShadow: '0 2px 6px rgba(0,0,0,0.3)',
        pointerEvents: 'none',
      }}
    >
      {children}
    </div>
  )
}
