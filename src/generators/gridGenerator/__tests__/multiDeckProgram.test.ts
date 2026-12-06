import { describe, expect, it } from 'vitest'
import { generateRoomProgram } from '../../roomProgram'
import type { GenerationRequest } from '../../types'
import { planMultiDeckProgram } from '../multiDeckProgram'

const request = (overrides: Partial<GenerationRequest> = {}): GenerationRequest => ({
  seed: 'multi-deck-program-test',
  archetype: 'ship',
  subtype: 'explorer',
  styleProfile: 'utilitarian',
  sizeTier: 'md',
  danger: 0.3,
  ...overrides,
})

describe('planMultiDeckProgram', () => {
  it.each([
    ['ship', 'xs', 1, 1], ['station', 'md', 2, 4], ['outpost', 'md', 2, 3],
  ] as const)('uses documented auto deck ranges for %s %s', (archetype, sizeTier, minimum, maximum) => {
    const plan = planMultiDeckProgram(request({ archetype, sizeTier, subtype: 'research' }), 'auto')
    expect(plan.decks.length).toBeGreaterThanOrEqual(minimum)
    expect(plan.decks.length).toBeLessThanOrEqual(maximum)
  })

  it('honours fixed deck counts and preserves the one-floor program without landings', () => {
    expect(planMultiDeckProgram(request(), 3).decks).toHaveLength(3)
    const options = request()
    const one = planMultiDeckProgram(options, 1)
    expect(one.decks[0].program).toEqual(generateRoomProgram({ request: options }))
    expect(one.decks[0].landings).toEqual([])
    expect(one.decks[0].program.rooms.some(room => room.tags.includes('vertical-landing'))).toBe(false)
  })

  it('does not mutate the caller request', () => {
    const options = request({ danger: 0.5 })
    const before = structuredClone(options)
    planMultiDeckProgram(options, 2)
    expect(options).toEqual(before)
  })

  it('keeps command high, engineering low, and habitation/medical central', () => {
    const plan = planMultiDeckProgram(request({ sizeTier: 'xl', subtype: 'explorer' }), 5)
    const functional = plan.decks.map(deck => deck.program.rooms.filter(room => !room.tags.includes('vertical-landing')))
    const locations = (types: string[]) => functional.flatMap((rooms, deck) => rooms.filter(room => types.includes(room.roomType)).map(() => deck))
    const command = locations(['bridge', 'comms', 'communications', 'navigation'])
    const engineering = locations(['engineering', 'reactor', 'powerDistribution', 'cargoBay'])
    const habitation = locations(['crewQuarters', 'quarters', 'medbay'])
    expect(Math.max(...command)).toBeGreaterThanOrEqual(3)
    expect(Math.min(...engineering)).toBeLessThanOrEqual(1)
    if (habitation.length > 0) expect(habitation.some(deck => deck >= 1 && deck <= 3)).toBe(true)
  })

  it('uses unique room ids, common shafts, 4x4 landings, and functional floors', () => {
    const plan = planMultiDeckProgram(request({ sizeTier: 'md' }), 3)
    const rooms = plan.decks.flatMap(deck => deck.program.rooms)
    expect(new Set(rooms.map(room => room.id)).size).toBe(rooms.length)
    expect(plan.decks.every(deck => deck.program.rooms.some(room => !room.tags.includes('vertical-landing')))).toBe(true)
    for (const deck of plan.decks) {
      expect(deck.landings).toHaveLength(2)
      for (const landing of deck.landings) {
        const room = deck.program.rooms.find(candidate => candidate.id === landing.roomId)!
        expect([room.estimatedWidth, room.estimatedHeight]).toEqual([4, 4])
      }
    }
    expect(new Set(plan.decks.map(deck => deck.landings[0].shaftId)).size).toBe(1)
    expect(new Set(plan.decks.map(deck => deck.landings[1].shaftId)).size).toBe(1)
  })

  it.each(['ship', 'station', 'outpost'] as const)('caps each XL %s facility and preserves deterministic seeded output', archetype => {
    const options = request({ archetype, sizeTier: 'xl', subtype: 'research' })
    const first = planMultiDeckProgram(options, 16)
    expect(first.decks.flatMap(deck => deck.program.rooms).length).toBeLessThanOrEqual(100)
    expect(planMultiDeckProgram(options, 16)).toEqual(first)
  })

  it('puts outpost surface at zero and bunkers below it', () => {
    const plan = planMultiDeckProgram(request({ archetype: 'outpost', subtype: 'research', sizeTier: 'md' }), 3)
    expect(plan.decks.map(deck => deck.level)).toEqual([-2, -1, 0])
    expect(plan.decks[2].name).toBe('Surface Facility')
  })

  it.each([0, 17, 1.5, Number.NaN])('rejects invalid explicit deck count %s', count => {
    expect(() => planMultiDeckProgram(request(), count)).toThrow(RangeError)
  })
})
