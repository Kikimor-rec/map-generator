import { generateRoomProgram } from '../roomProgram'
import { createRNG, generateStableId } from '../rng'
import type { GenerationRequest, ProgrammedRoom, RoomProgram } from '../types'

export interface MultiDeckLanding {
  roomId: string
  shaftId: string
  kind: 'lift' | 'service'
  name: string
  access: 'public' | 'restricted'
}

export interface PlannedDeckProgram {
  level: number
  name: string
  program: RoomProgram
  landings: readonly MultiDeckLanding[]
}

export interface MultiDeckProgramPlan {
  decks: readonly PlannedDeckProgram[]
}

const MAX_FACILITY_ROOMS = 100
const MAX_DECKS = 16
const HIGH_ROOMS = new Set(['bridge', 'cic', 'comms', 'communications', 'navigation', 'sensorArray', 'operations'])
const LOW_ROOMS = new Set(['engineering', 'reactor', 'engineRoom', 'powerDistribution', 'cargoBay', 'storage', 'hangar', 'dockingBay'])
const MIDDLE_ROOMS = new Set(['medbay', 'medicalBay', 'crewQuarters', 'quarters', 'officerQuarters', 'captainQuarters', 'messHall', 'recreation'])

const AUTO_DECK_RANGES: Record<GenerationRequest['archetype'], Record<GenerationRequest['sizeTier'], readonly [number, number]>> = {
  ship: { xs: [1, 1], sm: [1, 2], md: [2, 3], lg: [3, 5], xl: [5, 8] },
  station: { xs: [1, 1], sm: [1, 2], md: [2, 4], lg: [3, 6], xl: [5, 10] },
  outpost: { xs: [1, 1], sm: [1, 2], md: [2, 3], lg: [3, 5], xl: [5, 8] },
}

/** Plans deck-local programs only; hulls, coordinates, and vertical geometry are added later. */
export function planMultiDeckProgram(
  request: GenerationRequest,
  requested: number | 'auto',
): MultiDeckProgramPlan {
  const deckCount = resolveDeckCount(request, requested)
  const globalProgram = generateRoomProgram({ request })
  if (deckCount === 1) {
    return { decks: [{ level: 0, name: singleDeckName(request.archetype), program: globalProgram, landings: [] }] }
  }

  const hasServiceShaft = request.sizeTier === 'md' || request.sizeTier === 'lg' || request.sizeTier === 'xl'
    || (request.danger ?? 0) >= 0.5
  const landingsPerDeck = hasServiceShaft ? 2 : 1
  const functionalCapacity = MAX_FACILITY_ROOMS - deckCount * landingsPerDeck
  if (functionalCapacity < 0) throw new RangeError('Requested decks exceed the facility room budget')

  const functionalRooms = retainWithinCapacity(globalProgram.rooms, functionalCapacity)
  const floors = Array.from({ length: deckCount }, () => [] as ProgrammedRoom[])
  distributeFunctionalRooms(functionalRooms, floors)
  reserveFillerCapacity(floors, functionalCapacity)
  addStorageFillers(floors, request)

  const shaftIds = {
    lift: generateStableId('multi-deck-main-lift', request.seed, 0),
    service: generateStableId('multi-deck-service-shaft', request.seed, 0),
  }

  const decks = floors.map((rooms, index) => {
    const level = deckLevel(request.archetype, index, deckCount)
    const landings = createLandings(request, index, level, shaftIds, hasServiceShaft)
    const allRooms = [...rooms, ...landings.rooms]
    return {
      level,
      name: deckName(request.archetype, level, index, rooms),
      program: deckProgram(allRooms, globalProgram),
      landings: landings.descriptors,
    }
  })

  return { decks }
}

function resolveDeckCount(request: GenerationRequest, requested: number | 'auto'): number {
  if (requested !== 'auto') {
    if (!Number.isInteger(requested) || requested < 1 || requested > MAX_DECKS) {
      throw new RangeError(`Deck count must be an integer from 1 to ${MAX_DECKS}`)
    }
    return requested
  }
  const [minimum, maximum] = AUTO_DECK_RANGES[request.archetype][request.sizeTier]
  return createRNG(`${request.seed}:multi-deck-count-v1`).randomInt(minimum, maximum)
}

function retainWithinCapacity(rooms: readonly ProgrammedRoom[], capacity: number): ProgrammedRoom[] {
  const primary = rooms.filter(room => room.importance === 'primary')
  if (primary.length > capacity) {
    throw new RangeError(`Primary rooms (${primary.length}) exceed facility capacity (${capacity})`)
  }
  const retained = [...primary]
  for (const importance of ['secondary', 'tertiary'] as const) {
    for (const room of rooms) {
      if (room.importance === importance && retained.length < capacity) retained.push(room)
    }
  }
  return retained
}

function distributeFunctionalRooms(rooms: readonly ProgrammedRoom[], floors: ProgrammedRoom[][]): void {
  const remaining = rooms.map((room, index) => ({ room, index }))
  for (const desired of ['low', 'middle', 'high'] as const) {
    for (const entry of remaining.filter(entry => roomBand(entry.room) === desired)) {
      const floorIndex = desired === 'low' ? 0 : desired === 'high' ? floors.length - 1 : Math.floor((floors.length - 1) / 2)
      floors[floorIndex].push(copyForDeck(entry.room, floorIndex))
    }
  }
  for (const entry of remaining.filter(entry => roomBand(entry.room) === 'other')) {
    const floorIndex = leastLoadedFloor(floors, Math.floor((floors.length - 1) / 2), 'other')
    floors[floorIndex].push(copyForDeck(entry.room, floorIndex))
  }
}

function leastLoadedFloor(floors: readonly ProgrammedRoom[][], preferred: number, band: 'low' | 'middle' | 'high' | 'other'): number {
  const score = (index: number): readonly [number, number] => {
    const distance = band === 'low' ? index : band === 'high' ? floors.length - 1 - index : Math.abs(index - preferred)
    return [floors[index].length, distance]
  }
  return floors.reduce((best, _, index) => {
    const current = score(index)
    const previous = score(best)
    return current[0] < previous[0] || (current[0] === previous[0] && current[1] < previous[1]) ? index : best
  }, 0)
}

function copyForDeck(room: ProgrammedRoom, deck: number): ProgrammedRoom {
  return { ...room, tags: [...room.tags], adjacencyPreferences: [...room.adjacencyPreferences], forbiddenAdjacencies: [...room.forbiddenAdjacencies], deck }
}

function addStorageFillers(floors: ProgrammedRoom[][], request: GenerationRequest): void {
  for (let index = 0; index < floors.length; index += 1) {
    if (floors[index].length !== 0) continue
    floors[index].push({
      id: generateStableId('multi-deck-storage', request.seed, index),
      roomType: 'storage',
      label: 'Deck Storage',
      importance: 'tertiary',
      zone: 'cargo',
      accessLevel: 1,
      estimatedTiles: 16,
      estimatedWidth: 4,
      estimatedHeight: 4,
      tags: ['storage', 'multi-deck-filler'],
      adjacencyPreferences: ['cargoBay', 'maintenance'],
      forbiddenAdjacencies: [],
      isExterior: false,
      deck: index,
    })
  }
}

function reserveFillerCapacity(floors: ProgrammedRoom[][], capacity: number): void {
  const requiredFillers = floors.filter(floor => floor.length === 0).length
  while (floors.flat().length + requiredFillers > capacity) {
    const removable = (['tertiary', 'secondary'] as const).flatMap(importance => floors.flatMap((floor, floorIndex) =>
      floor.map((room, roomIndex) => ({ room, floorIndex, roomIndex }))
        .filter(candidate => floor.length > 1 && candidate.room.importance === importance)
    ))[0]
    if (!removable) throw new RangeError('Primary rooms leave no capacity for required deck storage')
    floors[removable.floorIndex].splice(removable.roomIndex, 1)
  }
}

function createLandings(
  request: GenerationRequest,
  index: number,
  level: number,
  shaftIds: { lift: string; service: string },
  hasServiceShaft: boolean,
): { rooms: ProgrammedRoom[]; descriptors: MultiDeckLanding[] } {
  const entries: Array<{ kind: 'lift' | 'service'; name: string; access: 'public' | 'restricted'; shaftId: string }> = [
    { kind: 'lift', name: 'Main Lift', access: 'public', shaftId: shaftIds.lift },
  ]
  if (hasServiceShaft) entries.push({ kind: 'service', name: 'Service Shaft', access: 'restricted', shaftId: shaftIds.service })
  const rooms = entries.map(entry => ({
    id: generateStableId(`multi-deck-${entry.kind}-landing`, request.seed, index),
    roomType: `${entry.kind}Landing`,
    label: `${entry.name} Landing`,
    importance: 'secondary' as const,
    zone: 'special',
    accessLevel: entry.access === 'public' ? 0 : 2,
    estimatedTiles: 16,
    estimatedWidth: 4,
    estimatedHeight: 4,
    tags: ['vertical-landing', entry.kind, entry.access, `level-${level}`],
    adjacencyPreferences: [],
    forbiddenAdjacencies: [],
    isExterior: false,
    deck: index,
  }))
  return {
    rooms,
    descriptors: entries.map((entry, landingIndex) => ({ roomId: rooms[landingIndex].id, shaftId: entry.shaftId, kind: entry.kind, name: entry.name, access: entry.access })),
  }
}

function deckProgram(rooms: ProgrammedRoom[], globalProgram: RoomProgram): RoomProgram {
  const roomIds = new Set(rooms.map(room => room.id))
  return {
    rooms,
    totalRooms: rooms.length,
    totalEstimatedTiles: rooms.reduce((sum, room) => sum + room.estimatedTiles, 0),
    zoneDistribution: rooms.reduce<Record<string, number>>((distribution, room) => {
      distribution[room.zone] = (distribution[room.zone] ?? 0) + 1
      return distribution
    }, {}),
    connectorHints: globalProgram.connectorHints.filter(hint => roomIds.has(hint.fromRoomId) && roomIds.has(hint.toRoomId)),
  }
}

function roomBand(room: ProgrammedRoom): 'low' | 'middle' | 'high' | 'other' {
  if (HIGH_ROOMS.has(room.roomType) || room.tags.includes('command') || room.tags.includes('communications')) return 'high'
  if (LOW_ROOMS.has(room.roomType) || room.tags.includes('power') || room.tags.includes('industrial') || room.tags.includes('cargo')) return 'low'
  if (MIDDLE_ROOMS.has(room.roomType) || room.zone === 'crew' || room.tags.includes('medical') || room.tags.includes('habitation')) return 'middle'
  return 'other'
}

function deckLevel(archetype: GenerationRequest['archetype'], index: number, count: number): number {
  return archetype === 'outpost' ? index - count + 1 : index
}

function singleDeckName(archetype: GenerationRequest['archetype']): string {
  return archetype === 'outpost' ? 'Surface Facility' : 'Main Deck'
}

function deckName(archetype: GenerationRequest['archetype'], level: number, index: number, rooms: readonly ProgrammedRoom[]): string {
  if (archetype === 'outpost') return level === 0 ? 'Surface Facility' : `Bunker Level ${Math.abs(level)}`
  const bands = rooms.map(roomBand)
  if (bands.includes('high')) return `Command Deck ${index + 1}`
  if (bands.includes('low')) return `Engineering Deck ${index + 1}`
  if (bands.includes('middle')) return `Habitation Deck ${index + 1}`
  return `Operations Deck ${index + 1}`
}
