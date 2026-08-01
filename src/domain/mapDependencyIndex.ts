import type { MapDocumentV2, StableId } from './mapDocumentV2'

export interface PressureImpact {
  readonly compartmentIds: readonly StableId[]
  readonly interlockGroupIds: readonly StableId[]
}

export interface MapDependencyIndex {
  routesAffectedByRoom(deckId: StableId, roomId: StableId): readonly StableId[]
  routesAffectedByPort(deckId: StableId, portId: StableId): readonly StableId[]
  routesAffectedByDoor(deckId: StableId, doorId: StableId): readonly StableId[]
  routesAffectedByJunction(deckId: StableId, junctionId: StableId): readonly StableId[]
  routesAffectedByRoute(deckId: StableId, routeId: StableId): readonly StableId[]
  pressureAffectedByRoom(deckId: StableId, roomId: StableId): PressureImpact
  pressureAffectedByDoor(deckId: StableId, doorId: StableId): PressureImpact
}

interface DeckDependencyIndex {
  readonly roomRoutes: ReadonlyMap<StableId, readonly StableId[]>
  readonly portRoutes: ReadonlyMap<StableId, readonly StableId[]>
  readonly doorRoutes: ReadonlyMap<StableId, readonly StableId[]>
  readonly junctionRoutes: ReadonlyMap<StableId, readonly StableId[]>
  readonly routeRoutes: ReadonlyMap<StableId, readonly StableId[]>
  readonly roomPressure: ReadonlyMap<StableId, PressureImpact>
  readonly doorPressure: ReadonlyMap<StableId, PressureImpact>
}

const EMPTY_IDS = Object.freeze([]) as readonly StableId[]
const EMPTY_PRESSURE = Object.freeze({
  compartmentIds: EMPTY_IDS,
  interlockGroupIds: EMPTY_IDS,
}) satisfies PressureImpact

function addDependency(
  index: Map<StableId, Set<StableId>>,
  ownerId: StableId,
  dependentId: StableId
): void {
  const dependents = index.get(ownerId)
  if (dependents) dependents.add(dependentId)
  else index.set(ownerId, new Set([dependentId]))
}

function sortedIds(values: Iterable<StableId>): readonly StableId[] {
  return Object.freeze([...values].sort())
}

function affectedRoutes(
  directRouteIds: Iterable<StableId>,
  downstream: ReadonlyMap<StableId, ReadonlySet<StableId>>
): readonly StableId[] {
  const affected = new Set<StableId>()
  const pending = [...directRouteIds]

  while (pending.length > 0) {
    const routeId = pending.pop()!
    if (affected.has(routeId)) continue
    affected.add(routeId)
    for (const dependentId of downstream.get(routeId) ?? EMPTY_IDS) pending.push(dependentId)
  }

  return sortedIds(affected)
}

function expandRouteIndex(
  direct: ReadonlyMap<StableId, ReadonlySet<StableId>>,
  downstream: ReadonlyMap<StableId, ReadonlySet<StableId>>
): ReadonlyMap<StableId, readonly StableId[]> {
  return new Map([...direct].map(([id, routeIds]) => [id, affectedRoutes(routeIds, downstream)]))
}

function pressureImpact(
  compartmentIds: Iterable<StableId>,
  interlockGroupIds: Iterable<StableId>
): PressureImpact {
  return Object.freeze({
    compartmentIds: sortedIds(new Set(compartmentIds)),
    interlockGroupIds: sortedIds(new Set(interlockGroupIds)),
  })
}

function buildDeckIndex(document: MapDocumentV2, deckIndex: number): DeckDependencyIndex {
  const deck = document.decks[deckIndex]
  const roomRoutes = new Map<StableId, Set<StableId>>()
  const portRoutes = new Map<StableId, Set<StableId>>()
  const doorRoutes = new Map<StableId, Set<StableId>>()
  const junctionRoutes = new Map<StableId, Set<StableId>>()
  const downstream = new Map<StableId, Set<StableId>>()
  const doors = new Map(deck.doors.map(door => [door.id, door]))

  for (const route of deck.routes) {
    for (const anchor of [route.startAnchor, route.endAnchor]) {
      switch (anchor.kind) {
        case 'roomPort':
          addDependency(roomRoutes, anchor.roomId, route.id)
          addDependency(portRoutes, anchor.portId, route.id)
          break
        case 'door': {
          addDependency(roomRoutes, anchor.roomId, route.id)
          addDependency(doorRoutes, anchor.doorId, route.id)
          const door = doors.get(anchor.doorId)
          if (door) addDependency(portRoutes, door.portId, route.id)
          break
        }
        case 'junction':
          addDependency(junctionRoutes, anchor.junctionId, route.id)
          break
        case 'corridorPoint':
          addDependency(downstream, anchor.corridorId, route.id)
          break
        case 'free':
          break
      }
    }
  }

  const routeRoutes = new Map<StableId, readonly StableId[]>()
  for (const route of deck.routes) {
    routeRoutes.set(route.id, affectedRoutes([route.id], downstream))
  }

  const roomPressure = new Map<StableId, PressureImpact>()
  const doorPressure = new Map<StableId, PressureImpact>()
  if (deck.pressure) {
    for (const room of deck.rooms) {
      const ownedDoors = deck.doors.filter(door => door.roomId === room.id)
      const compartmentIds = [
        room.pressureCompartmentId,
        ...ownedDoors.flatMap(door => [door.fromCompartmentId, door.toCompartmentId]),
      ].filter((id): id is StableId => id !== undefined)
      const groupIds = [
        ...deck.pressure.interlockGroups
          .filter(group => group.chamberRoomId === room.id)
          .map(group => group.id),
        ...ownedDoors.flatMap(door =>
          door.interlockGroupId === undefined ? EMPTY_IDS : [door.interlockGroupId]
        ),
      ]
      if (compartmentIds.length > 0 || groupIds.length > 0) {
        roomPressure.set(room.id, pressureImpact(compartmentIds, groupIds))
      }
    }
    for (const door of deck.doors) {
      const compartmentIds = [door.fromCompartmentId, door.toCompartmentId].filter(
        (id): id is StableId => id !== undefined
      )
      const groupIds = door.interlockGroupId === undefined ? EMPTY_IDS : [door.interlockGroupId]
      if (compartmentIds.length > 0 || groupIds.length > 0) {
        doorPressure.set(door.id, pressureImpact(compartmentIds, groupIds))
      }
    }
  }

  return {
    roomRoutes: expandRouteIndex(roomRoutes, downstream),
    portRoutes: expandRouteIndex(portRoutes, downstream),
    doorRoutes: expandRouteIndex(doorRoutes, downstream),
    junctionRoutes: expandRouteIndex(junctionRoutes, downstream),
    routeRoutes,
    roomPressure,
    doorPressure,
  }
}

/** Builds an immutable-query, deck-scoped cache from an already validated document. */
export function createMapDependencyIndex(document: MapDocumentV2): MapDependencyIndex {
  const decks = new Map(
    document.decks.map((deck, index) => [deck.id, buildDeckIndex(document, index)])
  )
  const routes = (
    deckId: StableId,
    relation: keyof Pick<
      DeckDependencyIndex,
      'roomRoutes' | 'portRoutes' | 'doorRoutes' | 'junctionRoutes' | 'routeRoutes'
    >,
    entityId: StableId
  ): readonly StableId[] => decks.get(deckId)?.[relation].get(entityId) ?? EMPTY_IDS

  const index: MapDependencyIndex = {
    routesAffectedByRoom: (deckId, roomId) => routes(deckId, 'roomRoutes', roomId),
    routesAffectedByPort: (deckId, portId) => routes(deckId, 'portRoutes', portId),
    routesAffectedByDoor: (deckId, doorId) => routes(deckId, 'doorRoutes', doorId),
    routesAffectedByJunction: (deckId, junctionId) =>
      routes(deckId, 'junctionRoutes', junctionId),
    routesAffectedByRoute: (deckId, routeId) => routes(deckId, 'routeRoutes', routeId),
    pressureAffectedByRoom: (deckId, roomId) =>
      decks.get(deckId)?.roomPressure.get(roomId) ?? EMPTY_PRESSURE,
    pressureAffectedByDoor: (deckId, doorId) =>
      decks.get(deckId)?.doorPressure.get(doorId) ?? EMPTY_PRESSURE,
  }
  return Object.freeze(index)
}
