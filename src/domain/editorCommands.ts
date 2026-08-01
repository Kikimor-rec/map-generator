import { normalizedDocumentHash, normalizedDocumentJson } from './documentFingerprint'
import {
  CANONICAL_ROUTE_LATTICE_UNITS,
  rerouteCanonicalRoomRoutes,
  type RouteNoPathContext,
} from './canonicalRouteRouter'
import { createMapDependencyIndex } from './mapDependencyIndex'
import {
  getRoomPortPosition,
  normalizeMapDocumentV2,
  type MapDeck,
  type MapDocumentV2,
  type RectRoomGeometry,
  type Room,
  type Route,
  type RouteAnchor,
  type StableId,
} from './mapDocumentV2'
import type { IntPoint } from '../geometry/types'

export type RouteEndpoint = 'start' | 'end'
export type AttachableRouteAnchor = Exclude<RouteAnchor, { readonly kind: 'free' }>

export type EditorCommand =
  | { readonly type: 'ApplyGeneratedMap'; readonly document: MapDocumentV2 }
  | {
      readonly type: 'MoveRoom'
      readonly deckId: StableId
      readonly roomId: StableId
      readonly delta: IntPoint
    }
  | {
      readonly type: 'ResizeRoom'
      readonly deckId: StableId
      readonly roomId: StableId
      readonly geometry: RectRoomGeometry
    }
  | {
      readonly type: 'AttachRouteEndpoint'
      readonly deckId: StableId
      readonly routeId: StableId
      readonly endpoint: RouteEndpoint
      readonly anchor: AttachableRouteAnchor
    }
  | {
      readonly type: 'DetachRouteEndpoint'
      readonly deckId: StableId
      readonly routeId: StableId
      readonly endpoint: RouteEndpoint
    }

export interface EditorTransaction {
  readonly commands: readonly EditorCommand[]
}

export type EditorRejectionCode =
  | 'empty-transaction'
  | 'document-locked'
  | 'deck-not-found'
  | 'entity-not-found'
  | 'layer-locked'
  | 'unsupported-geometry'
  | 'invalid-target'
  | 'invalid-geometry'
  | 'path-point-locked'
  | 'route-no-path'
  | 'route-reconciliation-required'
  | 'validation-failed'

export type EditorRejectionContext = RouteNoPathContext

interface EditorTransactionBaseResult {
  readonly baseHash: string
  readonly nextHash: string
  readonly candidate: MapDocumentV2
}

export interface ReadyEditorTransaction extends EditorTransactionBaseResult {
  readonly status: 'ready'
}

export interface NoopEditorTransaction extends EditorTransactionBaseResult {
  readonly status: 'noop'
}

interface RejectedEditorTransactionBase extends EditorTransactionBaseResult {
  readonly status: 'rejected'
  readonly message: string
  readonly commandIndex: number
}

export type RejectedEditorTransaction = RejectedEditorTransactionBase & (
  | { readonly code: 'route-no-path'; readonly context: EditorRejectionContext }
  | {
      readonly code: Exclude<EditorRejectionCode, 'route-no-path'>
      readonly context?: never
    }
)

export type PreparedEditorTransaction =
  | ReadyEditorTransaction
  | NoopEditorTransaction
  | RejectedEditorTransaction

class CommandRejection extends Error {
  readonly code: EditorRejectionCode
  readonly context?: EditorRejectionContext

  constructor(code: 'route-no-path', message: string, context: EditorRejectionContext)
  constructor(code: Exclude<EditorRejectionCode, 'route-no-path'>, message: string)
  constructor(
    code: EditorRejectionCode,
    message: string,
    context?: EditorRejectionContext,
  ) {
    super(message)
    this.code = code
    this.context = context
  }
}

type MutableDocument = MapDocumentV2

const pointEquals = (left: IntPoint, right: IntPoint): boolean =>
  left.x === right.x && left.y === right.y

function assertSafeInteger(value: number, label: string): void {
  if (!Number.isFinite(value) || !Number.isSafeInteger(value)) {
    throw new CommandRejection('invalid-geometry', `${label} must be a finite safe integer`)
  }
}

function assertSafePoint(point: IntPoint, label: string): void {
  assertSafeInteger(point.x, `${label} x`)
  assertSafeInteger(point.y, `${label} y`)
}

function assertRectGeometry(geometry: RectRoomGeometry): void {
  assertSafeInteger(geometry.x, 'Room x')
  assertSafeInteger(geometry.y, 'Room y')
  assertSafeInteger(geometry.width, 'Room width')
  assertSafeInteger(geometry.height, 'Room height')
  if (geometry.width <= 0 || geometry.height <= 0) {
    throw new CommandRejection('invalid-geometry', 'Room dimensions must be positive')
  }
}

function anchorsEqual(left: RouteAnchor, right: RouteAnchor): boolean {
  if (left.kind !== right.kind) return false
  switch (left.kind) {
    case 'free':
      return right.kind === 'free' && pointEquals(left.position, right.position)
    case 'roomPort':
      return right.kind === 'roomPort' && left.roomId === right.roomId && left.portId === right.portId
    case 'door':
      return right.kind === 'door' && left.roomId === right.roomId && left.doorId === right.doorId
    case 'junction':
      return right.kind === 'junction' && left.junctionId === right.junctionId
    case 'corridorPoint':
      return (
        right.kind === 'corridorPoint' &&
        left.corridorId === right.corridorId &&
        left.segmentId === right.segmentId &&
        left.offset === right.offset &&
        left.sourcePointId === right.sourcePointId
      )
  }
}

function endpointPoint(route: Route, endpoint: RouteEndpoint): IntPoint {
  return endpoint === 'start'
    ? route.path.points[0].position
    : route.path.points[route.path.points.length - 1].position
}

function getDeck(document: MapDocumentV2, deckId: StableId): MapDeck {
  const deck = document.decks.find(value => value.id === deckId)
  if (!deck) throw new CommandRejection('deck-not-found', `Deck ${deckId} does not exist`)
  return deck
}

function getRoute(deck: MapDeck, routeId: StableId): Route {
  const route = deck.routes.find(value => value.id === routeId)
  if (!route) throw new CommandRejection('entity-not-found', `Route ${routeId} does not exist`)
  return route
}

function getRoom(deck: MapDeck, roomId: StableId): Room {
  const room = deck.rooms.find(value => value.id === roomId)
  if (!room) throw new CommandRejection('entity-not-found', `Room ${roomId} does not exist`)
  return room
}

function layersForEntity(deck: MapDeck, kind: string, id: StableId) {
  return deck.layers.filter(layer =>
    layer.elements.some(element => element.kind === kind && element.id === id)
  )
}

function assertUnlocked(
  document: MapDocumentV2,
  deck: MapDeck,
  entities: readonly { kind: 'room' | 'port' | 'door' | 'route' | 'junction'; id: StableId }[],
  scopes: readonly ('geometry' | 'connections' | 'routes')[]
): void {
  for (const lock of document.locks) {
    if (!scopes.includes(lock.scope as (typeof scopes)[number])) continue
    if (lock.target.kind === 'document') {
      throw new CommandRejection('document-locked', lock.reason ?? 'Document is locked')
    }
    if (lock.target.deckId !== deck.id) continue
    if (lock.target.kind === 'deck') {
      throw new CommandRejection('document-locked', lock.reason ?? `Deck ${deck.id} is locked`)
    }
    if (
      entities.some(entity =>
        lock.target.kind === 'entity' &&
        lock.target.entityKind === entity.kind &&
        lock.target.entityId === entity.id
      )
    ) {
      throw new CommandRejection('document-locked', lock.reason ?? 'Entity is locked')
    }
  }

  const layers = new Set(
    entities.flatMap(entity => layersForEntity(deck, entity.kind, entity.id))
  )
  for (const layer of layers) {
    if (
      layer.locked ||
      document.locks.some(
        lock =>
          scopes.includes(lock.scope as (typeof scopes)[number]) &&
          lock.target.kind === 'entity' &&
          lock.target.deckId === deck.id &&
          lock.target.entityKind === 'layer' &&
          lock.target.entityId === layer.id
      )
    ) {
      throw new CommandRejection('layer-locked', `Layer ${layer.id} is locked`)
    }
  }
}

function anchorPosition(deck: MapDeck, ownerId: StableId, anchor: RouteAnchor): IntPoint {
  if (anchor.kind === 'free') return anchor.position
  if (anchor.kind === 'junction') {
    const junction = deck.junctions.find(value => value.id === anchor.junctionId)
    if (!junction) throw new CommandRejection('invalid-target', 'Junction target does not exist')
    return junction.position
  }
  if (anchor.kind === 'corridorPoint') {
    if (!Number.isFinite(anchor.offset) || anchor.offset < 0 || anchor.offset > 1) {
      throw new CommandRejection(
        'invalid-geometry',
        'Corridor point offset must be finite and between 0 and 1'
      )
    }
    const source = deck.routes.find(value => value.id === anchor.corridorId)
    if (!source || source.id === ownerId) {
      throw new CommandRejection('invalid-target', 'Corridor target does not exist')
    }
    const index = source.path.segmentIds.indexOf(anchor.segmentId)
    if (index < 0) throw new CommandRejection('invalid-target', 'Corridor segment does not exist')
    const start = source.path.points[index].position
    const end = source.path.points[index + 1].position
    const position = {
      x: start.x + (end.x - start.x) * anchor.offset,
      y: start.y + (end.y - start.y) * anchor.offset,
    }
    assertSafePoint(position, 'Anchor position')
    return position
  }

  const room = deck.rooms.find(value => value.id === anchor.roomId)
  if (!room) throw new CommandRejection('invalid-target', 'Anchor room does not exist')
  if (room.geometry.kind !== 'rect') {
    throw new CommandRejection(
      'unsupported-geometry',
      'Polygon room port placement is not implemented'
    )
  }
  if (anchor.kind === 'roomPort') {
    const port = room.ports.find(value => value.id === anchor.portId)
    if (!port) throw new CommandRejection('invalid-target', 'Room port target does not exist')
    const position = getRoomPortPosition(room.geometry, port)
    assertSafePoint(position, 'Anchor position')
    return position
  }
  const door = deck.doors.find(value => value.id === anchor.doorId)
  const port = door && room.ports.find(value => value.id === door.portId)
  if (!door || door.roomId !== room.id || !port) {
    throw new CommandRejection('invalid-target', 'Door target does not exist')
  }
  const position = getRoomPortPosition(room.geometry, port)
  assertSafePoint(position, 'Anchor position')
  return position
}

function validateRouteGeometry(route: Route): void {
  for (let index = 1; index < route.path.points.length; index++) {
    const previous = route.path.points[index - 1].position
    const point = route.path.points[index].position
    if (
      pointEquals(previous, point) ||
      (previous.x !== point.x && previous.y !== point.y)
    ) {
      throw new CommandRejection(
        'route-reconciliation-required',
        `Route ${route.id} requires orthogonal rerouting`
      )
    }
  }
}

function setEndpointPosition(route: Route, endpoint: RouteEndpoint, position: IntPoint): void {
  const index = endpoint === 'start' ? 0 : route.path.points.length - 1
  const point = route.path.points[index]
  assertSafePoint(position, `Route ${route.id} endpoint`)
  if (!pointEquals(point.position, position) && point.locked) {
    throw new CommandRejection(
      'path-point-locked',
      `Route ${route.id} ${endpoint} endpoint is locked`
    )
  }
  ;(route.path.points[index] as { position: IntPoint }).position = position
}

function setEndpointAnchor(route: Route, endpoint: RouteEndpoint, anchor: RouteAnchor): void {
  ;(route as { startAnchor: RouteAnchor; endAnchor: RouteAnchor })[
    endpoint === 'start' ? 'startAnchor' : 'endAnchor'
  ] = anchor
}

function endpointAnchor(route: Route, endpoint: RouteEndpoint): RouteAnchor {
  return endpoint === 'start' ? route.startAnchor : route.endAnchor
}

function reconcileRouteDependents(
  document: MapDocumentV2,
  deck: MapDeck,
  rootRouteIds: readonly StableId[]
): { readonly affected: readonly StableId[]; readonly changed: readonly StableId[] } {
  const index = createMapDependencyIndex(document)
  const affected = [
    ...new Set(rootRouteIds.flatMap(routeId => index.routesAffectedByRoute(deck.id, routeId))),
  ].sort()
  const affectedSet = new Set(affected)
  const initialEndpoints = new Map(
    affected.map(routeId => {
      const route = getRoute(deck, routeId)
      return [
        routeId,
        {
          start: { ...endpointPoint(route, 'start') },
          end: { ...endpointPoint(route, 'end') },
        },
      ] as const
    })
  )
  let settled = false

  for (let pass = 0; pass <= affected.length; pass++) {
    let passChanged = false
    for (const routeId of affected) {
      const route = getRoute(deck, routeId)
      for (const endpoint of ['start', 'end'] as const) {
        const anchor = endpointAnchor(route, endpoint)
        if (anchor.kind !== 'corridorPoint' || !affectedSet.has(anchor.corridorId)) continue
        const next = anchorPosition(deck, route.id, anchor)
        if (!pointEquals(next, endpointPoint(route, endpoint))) {
          setEndpointPosition(route, endpoint, next)
          passChanged = true
        }
      }
    }
    if (!passChanged) {
      settled = true
      break
    }
  }
  if (!settled) {
    throw new CommandRejection(
      'route-reconciliation-required',
      'Corridor dependencies did not reach a fixed point'
    )
  }
  for (const routeId of affected) validateRouteGeometry(getRoute(deck, routeId))
  const changed = affected.filter(routeId => {
    const route = getRoute(deck, routeId)
    const initial = initialEndpoints.get(routeId)!
    return (
      !pointEquals(initial.start, endpointPoint(route, 'start')) ||
      !pointEquals(initial.end, endpointPoint(route, 'end'))
    )
  })
  return { affected, changed }
}

function reconcileRoomRoutes(
  document: MapDocumentV2,
  deck: MapDeck,
  roomId: StableId
): readonly StableId[] {
  const affected = createMapDependencyIndex(document).routesAffectedByRoom(deck.id, roomId)
  const directRouteIds = new Set<StableId>()
  const changed = new Set<StableId>()
  for (const routeId of affected) {
    const route = getRoute(deck, routeId)
    for (const endpoint of ['start', 'end'] as const) {
      const anchor = endpointAnchor(route, endpoint)
      if (
        (anchor.kind !== 'roomPort' && anchor.kind !== 'door') ||
        anchor.roomId !== roomId
      ) {
        continue
      }
      directRouteIds.add(route.id)
      const next = anchorPosition(deck, route.id, anchor)
      if (!pointEquals(next, endpointPoint(route, endpoint))) {
        setEndpointPosition(route, endpoint, next)
        changed.add(route.id)
      }
    }
  }
  const downstream = reconcileRouteDependents(document, deck, [...directRouteIds].sort())
  for (const routeId of downstream.changed) changed.add(routeId)
  return [...changed].sort()
}

function usesLegacySubLatticeRoomReconciliation(deck: MapDeck, roomId: StableId): boolean {
  const directlyAttached = deck.routes.some(route =>
    [route.startAnchor, route.endAnchor].some(anchor =>
      (anchor.kind === 'roomPort' || anchor.kind === 'door') && anchor.roomId === roomId
    )
  )
  if (!directlyAttached) return false

  const points = deck.facilityEnvelope.geometry.polygons.flatMap(polygon => [
    polygon.outer,
    ...(polygon.holes ?? []),
  ]).flat()
  if (points.length === 0 || points.some(point =>
    !Number.isSafeInteger(point.x) || !Number.isSafeInteger(point.y)
  )) return false

  let minX = BigInt(points[0].x)
  let minY = BigInt(points[0].y)
  let maxX = minX
  let maxY = minY
  for (const point of points.slice(1)) {
    const x = BigInt(point.x)
    const y = BigInt(point.y)
    if (x < minX) minX = x
    if (y < minY) minY = y
    if (x > maxX) maxX = x
    if (y > maxY) maxY = y
  }
  const lattice = BigInt(CANONICAL_ROUTE_LATTICE_UNITS)
  // Sub-lattice legacy decks retain intentionally limited Phase 3 endpoint reconciliation.
  return maxX - minX < lattice && maxY - minY < lattice
}

function addId(values: readonly StableId[], id: StableId): readonly StableId[] {
  return values.includes(id) ? values : [...values, id]
}

function removeId(values: readonly StableId[], id: StableId): readonly StableId[] {
  return values.filter(value => value !== id)
}

function routeStillUsesPort(deck: MapDeck, route: Route, roomId: StableId, portId: StableId) {
  return [route.startAnchor, route.endAnchor].some(anchor => {
    if (anchor.kind === 'roomPort') return anchor.roomId === roomId && anchor.portId === portId
    if (anchor.kind !== 'door' || anchor.roomId !== roomId) return false
    return deck.doors.find(door => door.id === anchor.doorId)?.portId === portId
  })
}

function routesHaveCorridorRelation(left: Route, right: Route): boolean {
  return [left.startAnchor, left.endAnchor].some(
    anchor => anchor.kind === 'corridorPoint' && anchor.corridorId === right.id
  ) || [right.startAnchor, right.endAnchor].some(
    anchor => anchor.kind === 'corridorPoint' && anchor.corridorId === left.id
  )
}

function updateReciprocal(deck: MapDeck, routeId: StableId, anchor: RouteAnchor, add: boolean): void {
  const update = add ? addId : removeId
  const owner = getRoute(deck, routeId)
  if (anchor.kind === 'free') return
  if (anchor.kind === 'junction') {
    const junction = deck.junctions.find(value => value.id === anchor.junctionId)
    if (!junction) throw new CommandRejection('invalid-target', 'Junction target does not exist')
    if (
      !add &&
      [owner.startAnchor, owner.endAnchor].some(
        value => value.kind === 'junction' && value.junctionId === anchor.junctionId
      )
    ) {
      return
    }
    ;(junction as { routeIds: readonly StableId[] }).routeIds = update(junction.routeIds, routeId)
    return
  }
  if (anchor.kind === 'corridorPoint') {
    const source = deck.routes.find(value => value.id === anchor.corridorId)
    if (!source || source.id === routeId || !source.path.segmentIds.includes(anchor.segmentId)) {
      throw new CommandRejection('invalid-target', 'Corridor target does not exist')
    }
    if (!add && routesHaveCorridorRelation(owner, source)) {
      return
    }
    ;(source as { linkedRouteIds: readonly StableId[] }).linkedRouteIds = update(
      source.linkedRouteIds,
      routeId
    )
    ;(owner as { linkedRouteIds: readonly StableId[] }).linkedRouteIds = update(
      owner.linkedRouteIds,
      source.id
    )
    return
  }
  const room = deck.rooms.find(value => value.id === anchor.roomId)
  if (!room) throw new CommandRejection('invalid-target', 'Anchor room does not exist')
  if (anchor.kind === 'roomPort') {
    const port = room.ports.find(value => value.id === anchor.portId)
    if (!port) throw new CommandRejection('invalid-target', 'Room port target does not exist')
    if (!add && routeStillUsesPort(deck, owner, room.id, port.id)) return
    ;(port as { routeIds: readonly StableId[] }).routeIds = update(port.routeIds, routeId)
    return
  }
  const door = deck.doors.find(value => value.id === anchor.doorId)
  const port = door && room.ports.find(value => value.id === door.portId)
  if (!door || door.roomId !== room.id || !port) {
    throw new CommandRejection('invalid-target', 'Door target does not exist')
  }
  const stillUsesDoor = [owner.startAnchor, owner.endAnchor].some(
    value => value.kind === 'door' && value.roomId === room.id && value.doorId === door.id
  )
  if (add || !stillUsesDoor) {
    ;(door as { routeIds: readonly StableId[] }).routeIds = update(door.routeIds, routeId)
  }
  if (add || !routeStillUsesPort(deck, owner, room.id, port.id)) {
    ;(port as { routeIds: readonly StableId[] }).routeIds = update(port.routeIds, routeId)
  }
}

function anchorEntity(deck: MapDeck, anchor: RouteAnchor) {
  if (anchor.kind === 'free') return []
  if (anchor.kind === 'junction') return [{ kind: 'junction' as const, id: anchor.junctionId }]
  if (anchor.kind === 'corridorPoint') return [{ kind: 'route' as const, id: anchor.corridorId }]
  if (anchor.kind === 'roomPort') {
    return [
      { kind: 'room' as const, id: anchor.roomId },
      { kind: 'port' as const, id: anchor.portId },
    ]
  }
  const door = deck.doors.find(value => value.id === anchor.doorId)
  return [
    { kind: 'room' as const, id: anchor.roomId },
    { kind: 'door' as const, id: anchor.doorId },
    ...(door ? [{ kind: 'port' as const, id: door.portId }] : []),
  ]
}

function applyCommand(document: MapDocumentV2, command: EditorCommand): MapDocumentV2 {
  if (command.type === 'ApplyGeneratedMap') {
    const normalized = normalizeMapDocumentV2(command.document)
    if (normalizedDocumentJson(normalized) === normalizedDocumentJson(document)) return document
    if (document.locks.length > 0) {
      throw new CommandRejection('document-locked', 'Document is locked')
    }
    const lockedLayer = document.decks.flatMap(deck => deck.layers).find(layer => layer.locked)
    if (lockedLayer) {
      throw new CommandRejection('layer-locked', `Layer ${lockedLayer.id} is locked`)
    }
    return normalized
  }

  const deck = getDeck(document, command.deckId)
  if (command.type === 'MoveRoom' || command.type === 'ResizeRoom') {
    const room = getRoom(deck, command.roomId)
    if (command.type === 'MoveRoom') {
      assertSafePoint(command.delta, 'Room move delta')
      if (command.delta.x === 0 && command.delta.y === 0) return document
      if (room.geometry.kind === 'rect') {
        assertSafeInteger(room.geometry.x + command.delta.x, 'Moved room x')
        assertSafeInteger(room.geometry.y + command.delta.y, 'Moved room y')
      } else {
        for (const polygon of room.geometry.geometry.polygons) {
          for (const ring of [polygon.outer, ...(polygon.holes ?? [])]) {
            for (const point of ring) {
              assertSafeInteger(point.x + command.delta.x, 'Moved polygon x')
              assertSafeInteger(point.y + command.delta.y, 'Moved polygon y')
            }
          }
        }
      }
    } else {
      assertRectGeometry(command.geometry)
      if (room.geometry.kind !== 'rect') {
        throw new CommandRejection('unsupported-geometry', 'Only rectangular rooms can be resized')
      }
      if (
        room.geometry.x === command.geometry.x &&
        room.geometry.y === command.geometry.y &&
        room.geometry.width === command.geometry.width &&
        room.geometry.height === command.geometry.height
      ) {
        return document
      }
    }
    const directAttached = deck.routes.some(route =>
      [route.startAnchor, route.endAnchor].some(
        anchor =>
          (anchor.kind === 'roomPort' || anchor.kind === 'door') && anchor.roomId === room.id
      )
    )
    if (room.geometry.kind === 'polygon' && directAttached) {
      throw new CommandRejection(
        'unsupported-geometry',
        'Attached polygon rooms require port placement support'
      )
    }
    assertUnlocked(
      document,
      deck,
      [
        { kind: 'room', id: room.id },
        ...room.ports.map(port => ({ kind: 'port' as const, id: port.id })),
        ...deck.doors
          .filter(door => door.roomId === room.id)
          .map(door => ({ kind: 'door' as const, id: door.id })),
      ],
      ['geometry', 'routes']
    )
    const originalDocument = room.geometry.kind === 'rect'
      ? structuredClone(document) as MapDocumentV2
      : undefined
    const useLegacyRoomReconciliation = room.geometry.kind === 'rect'
      && usesLegacySubLatticeRoomReconciliation(deck, room.id)
    if (command.type === 'ResizeRoom') {
      ;(room as { geometry: RectRoomGeometry }).geometry = command.geometry
    } else if (room.geometry.kind === 'rect') {
      ;(room as { geometry: RectRoomGeometry }).geometry = {
        ...room.geometry,
        x: room.geometry.x + command.delta.x,
        y: room.geometry.y + command.delta.y,
      }
    } else {
      for (const polygon of room.geometry.geometry.polygons) {
        for (const ring of [polygon.outer, ...(polygon.holes ?? [])]) {
          for (const point of ring) {
            ;(point as { x: number; y: number }).x += command.delta.x
            ;(point as { x: number; y: number }).y += command.delta.y
          }
        }
      }
    }
    if (originalDocument !== undefined) {
      if (useLegacyRoomReconciliation) {
        const changedRouteIds = reconcileRoomRoutes(originalDocument, deck, room.id)
        assertUnlocked(
          originalDocument,
          deck,
          changedRouteIds.map(id => ({ kind: 'route' as const, id })),
          ['geometry', 'routes']
        )
        return document
      }
      const rerouted = rerouteCanonicalRoomRoutes(originalDocument, deck, room.id)
      if (!rerouted.ok) {
        if (rerouted.code === 'route-no-path') {
          throw new CommandRejection(rerouted.code, rerouted.message, rerouted.context)
        }
        throw new CommandRejection(rerouted.code, rerouted.message)
      }
      return {
        ...document,
        decks: document.decks.map(candidate => candidate.id === deck.id ? rerouted.deck : candidate),
      }
    }
    return document
  }

  const route = getRoute(deck, command.routeId)
  const oldAnchor = endpointAnchor(route, command.endpoint)
  if (command.type === 'DetachRouteEndpoint' && oldAnchor.kind === 'free') return document

  const newAnchor = command.type === 'AttachRouteEndpoint' ? command.anchor : oldAnchor
  const position =
    command.type === 'AttachRouteEndpoint'
      ? anchorPosition(deck, route.id, newAnchor)
      : endpointPoint(route, command.endpoint)
  if (command.type === 'AttachRouteEndpoint' && anchorsEqual(oldAnchor, newAnchor)) return document

  assertUnlocked(
    document,
    deck,
    [
      { kind: 'route', id: route.id },
      ...anchorEntity(deck, oldAnchor),
      ...(command.type === 'AttachRouteEndpoint' ? anchorEntity(deck, newAnchor) : []),
    ],
    ['geometry', 'connections', 'routes']
  )

  if (command.type === 'DetachRouteEndpoint') {
    setEndpointAnchor(route, command.endpoint, { kind: 'free', position: { ...position } })
    updateReciprocal(deck, route.id, oldAnchor, false)
    return document
  }

  setEndpointAnchor(route, command.endpoint, newAnchor)
  updateReciprocal(deck, route.id, oldAnchor, false)
  updateReciprocal(deck, route.id, newAnchor, true)
  setEndpointPosition(route, command.endpoint, position)
  const reconciliation = reconcileRouteDependents(document, deck, [route.id])
  assertUnlocked(
    document,
    deck,
    reconciliation.changed
      .filter(id => id !== route.id)
      .map(id => ({ kind: 'route' as const, id })),
    ['geometry', 'routes']
  )
  return document
}

/** Prepares an all-or-nothing detached candidate without mutating the base document. */
export function prepareEditorTransaction(
  base: MapDocumentV2,
  transaction: EditorTransaction
): PreparedEditorTransaction {
  const baseHash = normalizedDocumentHash(base)
  if (transaction.commands.length === 0) {
    return {
      status: 'rejected',
      code: 'empty-transaction',
      message: 'An editor transaction must contain a command',
      commandIndex: 0,
      baseHash,
      nextHash: baseHash,
      candidate: base,
    }
  }

  let candidate = structuredClone(base) as MutableDocument
  for (let index = 0; index < transaction.commands.length; index++) {
    try {
      candidate = applyCommand(
        structuredClone(candidate) as MutableDocument,
        transaction.commands[index]
      ) as MutableDocument
      candidate = normalizeMapDocumentV2(candidate) as MutableDocument
    } catch (error) {
      const rejection =
        error instanceof CommandRejection
          ? error
          : new CommandRejection(
              'validation-failed',
              error instanceof Error ? error.message : 'Candidate validation failed'
            )
      if (rejection.code === 'route-no-path') {
        return {
          status: 'rejected',
          code: rejection.code,
          context: rejection.context!,
          message: rejection.message,
          commandIndex: index,
          baseHash,
          nextHash: baseHash,
          candidate: base,
        }
      }
      return {
        status: 'rejected',
        code: rejection.code,
        message: rejection.message,
        commandIndex: index,
        baseHash,
        nextHash: baseHash,
        candidate: base,
      }
    }
  }

  const nextHash = normalizedDocumentHash(candidate)
  if (normalizedDocumentJson(candidate) === normalizedDocumentJson(base)) {
    return { status: 'noop', baseHash, nextHash: baseHash, candidate: base }
  }
  return { status: 'ready', baseHash, nextHash, candidate }
}
