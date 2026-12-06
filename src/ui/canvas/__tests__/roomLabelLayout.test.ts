import { describe, expect, it } from 'vitest'
import { layoutRoomLabel, wrapLabelWords } from '../roomLabelLayout'

describe('room label layout', () => {
  it('wraps complete words inside a room and keeps its key number', () => {
    expect(layoutRoomLabel('Storage Room', '07', 100, 80, 14).lines).toEqual(['07', 'Storage', 'Room'])
  })

  it('uses a key number instead of breaking a word or overflowing the room height', () => {
    expect(layoutRoomLabel('Engineering Bay', '12', 64, 160, 14).lines).toEqual(['12'])
    expect(layoutRoomLabel('Crew Quarters', '03', 120, 20, 14).lines).toEqual(['03'])
    expect(layoutRoomLabel('Жилой отсек', '09', 40, 60, 14).lines).toEqual(['09'])
  })

  it('keeps complete names available in a wrapped key even for a long unbroken name', () => {
    const name = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    const lines = wrapLabelWords(name, 60, 14, true)!
    expect(lines.length).toBeGreaterThan(1)
    expect(lines.join('')).toBe(name)
    expect(layoutRoomLabel('Small Lab', '04', 200, 200, 14, true).lines).toEqual(['04'])
  })
})
