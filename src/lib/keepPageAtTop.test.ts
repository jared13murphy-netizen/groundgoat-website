import { describe, it, expect } from 'vitest'
import { pageIsShifted, typingInto } from './keepPageAtTop'

describe('keepPageAtTop', () => {
  it('sees a page left shifted by the keyboard or a pinch', () => {
    expect(pageIsShifted(0, 0)).toBe(false)
    expect(pageIsShifted(24, 0)).toBe(true)
    expect(pageIsShifted(0, 31.5)).toBe(true)
  })
  it('never moves the page while someone is typing', () => {
    expect(typingInto(null)).toBe(false)
    expect(typingInto({ tagName: 'INPUT' } as unknown as Element)).toBe(true)
    expect(typingInto({ tagName: 'DIV', isContentEditable: true } as unknown as Element)).toBe(true)
    expect(typingInto({ tagName: 'BUTTON' } as unknown as Element)).toBe(false)
  })
})
