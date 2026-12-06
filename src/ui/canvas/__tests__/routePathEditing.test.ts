import { describe, expect, it } from 'vitest'
import { insertRouteDetour, offsetInteriorRouteSegment } from '../routePathEditing'

const straight = [{ x: 0, y: 0 }, { x: 6144, y: 0 }]
const detour = [
  { x: 0, y: 0 }, { x: 2048, y: 0 }, { x: 2048, y: 1024 },
  { x: 4096, y: 1024 }, { x: 4096, y: 0 }, { x: 6144, y: 0 },
]

describe('manual route path editing', () => {
  it('adds an orthogonal detour while preserving both anchored endpoints and input', () => {
    expect(insertRouteDetour(straight, 1024)).toEqual(detour)
    expect(straight).toEqual([{ x: 0, y: 0 }, { x: 6144, y: 0 }])
  })
  it('moves an interior segment and stretches only its neighbors', () => {
    expect(offsetInteriorRouteSegment(detour, 2, 1024)).toEqual([
      { x: 0, y: 0 }, { x: 2048, y: 0 }, { x: 2048, y: 2048 },
      { x: 4096, y: 2048 }, { x: 4096, y: 0 }, { x: 6144, y: 0 },
    ])
  })
  it('does not move anchored endpoints or create collapsed segments', () => {
    expect(offsetInteriorRouteSegment(detour, 0, 1024)).toBeNull()
    expect(offsetInteriorRouteSegment(detour, 4, 1024)).toBeNull()
    expect(offsetInteriorRouteSegment(detour, 2, -1024)).toBeNull()
    expect(insertRouteDetour([{ x: 0, y: 0 }, { x: 512, y: 0 }], 1024)).toBeNull()
  })
})
