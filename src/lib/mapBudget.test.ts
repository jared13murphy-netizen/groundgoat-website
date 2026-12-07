import { describe, it, expect } from 'vitest'
import { pickToPark, MAP_BUDGET, type MapEntry } from './mapBudget'

const e = (id: number, visible: boolean, seen: number, clean = true): MapEntry =>
  ({ id, visible, lastVisibleAt: seen, canPark: () => clean, park: () => {} })

describe('staging map budget', () => {
  it('leaves everything alone under the limit', () => {
    const all = Array.from({ length: MAP_BUDGET }, (_, i) => e(i, false, i))
    expect(pickToPark(all)).toEqual([])
  })
  it('puts away the longest-unseen off-screen maps first', () => {
    const all = Array.from({ length: 18 }, (_, i) => e(i, i >= 16, i))   // 9 tracts open, last one on screen
    expect(pickToPark(all).map((x) => x.id)).toEqual([0, 1, 2, 3, 4, 5])
  })
  it('never touches a map on screen or one with unsaved work', () => {
    const all = [e(1, true, 1), e(2, false, 2, false), e(3, false, 3), e(4, false, 4)]
    expect(pickToPark(all, 2).map((x) => x.id)).toEqual([3, 4])
    expect(pickToPark([e(1, true, 1), e(2, false, 2, false), e(3, true, 3)], 1)).toEqual([])
  })
})
