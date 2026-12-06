import { polygonWallKey, remapRoomPorts, roomPortWall, roomWalls, supportsRoomPorts, wallOffset, type PolygonWallBoundary } from './roomPortGeometry'
import { airlockDeletionPlan } from './editorAirlockDeletion'
import { verticalConnectionForRoom, verticalConnectionIds, MAX_VERTICAL_STOPS, type EditorVerticalConnection, type VerticalConnectionKind, type VerticalConnectionStop } from './editorVerticalConnections'
import { assertRoomGeometryPlacement, translateRoomGeometry, roomFootprint, roomGeometryOrigin } from './editorRoomGeometry'
import { createGeometryWorkBudget, type GeometryWorkBudget } from './editorHullGeometry'
import { pruneEditorGroups, type EditorGroupMember } from './editorGroups'
import { resolvePresetDockingGeometry, type PresetDocking } from './editorPresetDocking'
import { captureEditorPresetFragment, preparePresetInsertion, type EditorPreset } from './editorPresets'
import { MAX_EDITOR_PROP_PLACEMENT_WORK, asManualProp, validateEditorPropPlacements as validatePlacedProps, type EditorProp, type PropContent } from './editorProps'
import { planRoomFurnishing } from './interiorFurnishing'
import { createRNG } from '../generators/rng'
import { createObjectCopyPlan, appendObjectCopy, type CopyObjectRef, type ObjectCopyPlan } from './editorObjectCopy'
import { assertHullEditingBudget, validateHullTopology, hullContainsGeometry, closedHullPoint, rectangleHullGeometry, outerMass } from './editorHullGeometry'
import { duplicatePlacementOffsets } from './duplicatePlacement'
import { normalizeEditorDocument, type EditorDocument, type AnnotationContent, type EditorAnnotation } from './editorDocument'
import type { RoomNotesContent, EditorNotebook, EditorRoomNotes } from './editorNotes'
import { normalizedDocumentHash, normalizedDocumentJson } from './documentFingerprint'
import {
  CANONICAL_ROUTE_LATTICE_UNITS,
  createRouteSegmentTraversabilityPredicate,
  routeDirectCanonicalPath,
  rerouteCanonicalRoomRoutes,
  rerouteCanonicalObjectRoutes,
  routeIntersectsRoom,
  routeInsideEnvelope,
  type CanonicalRoutingStaticGeometry,
  type RouteNoPathContext,
  type RoutePortal,
} from './canonicalRouteRouter'
import { entityOwnerLayers, isVectorLayer, organizeDeckLayers, MAX_EDITOR_LAYERS, STANDARD_EDITOR_LAYERS, CUSTOM_LAYER_ROLES } from './editorLayers'
import { createMapDependencyIndex } from './mapDependencyIndex'
import {
  getRoomPortPosition,
  mapDeckStableIds,
  normalizeMultiPolygon,
  stableId,
  type Door,
  type LockScope,
  type MapDeck,
  type MapLayer,
  type RoomPort,
  type RectRoomGeometry,
  type RoomGeometry,
  type Room,
  type Route,
  type RouteAnchor,
  type StableId,
  type WallSide,
} from './mapDocumentV2'
import type { IntPoint, Ring } from '../geometry/types'
import { classifyPointInRing, pointInPolygonGeometry } from '../geometry/rasterize'

export type RouteEndpoint = 'start' | 'end'
export type AttachableRouteAnchor = Exclude<RouteAnchor, { readonly kind: 'free' }>

export type LayerAssignmentEntity = { readonly kind: 'room' | 'route' | 'door' | 'annotation' | 'prop'; readonly id: StableId }
export type EditorCommand =
  | { readonly type: 'CreateVerticalConnection'; readonly deckId: StableId; readonly toDeckId: StableId; readonly connectionId: StableId; readonly name: string; readonly kind: VerticalConnectionKind; readonly access: 'public'|'restricted'; readonly visibility: 'player'|'gm'; readonly geometry: RectRoomGeometry; readonly sourceRoomId?: StableId; readonly side: WallSide }
  | { readonly type: 'ExtendVerticalConnection'; readonly deckId: StableId; readonly toDeckId: StableId; readonly connectionId: StableId; readonly side: WallSide }
  | { readonly type: 'UpdateVerticalConnection'; readonly deckId: StableId; readonly connectionId: StableId; readonly name: string; readonly kind: VerticalConnectionKind; readonly access: 'public'|'restricted'; readonly visibility: 'player'|'gm' }
  | { readonly type: 'DeleteVerticalConnection'; readonly deckId: StableId; readonly connectionId: StableId }
  | { readonly type: 'CreateDeck'; readonly deckId: StableId; readonly newDeckId: StableId; readonly name: string; readonly level: number }
  | { readonly type: 'UpdateDeckDetails'; readonly deckId: StableId; readonly name: string; readonly level: number }
  | { readonly type: 'ReorderDeck'; readonly deckId: StableId; readonly direction: 'earlier' | 'later' }
  | { readonly type: 'DeleteDeck'; readonly deckId: StableId }
  | { readonly type: 'InsertPreset'; readonly deckId: StableId; readonly preset: EditorPreset; readonly idPrefix: StableId; readonly position: IntPoint; readonly docking?: PresetDocking }
  | { readonly type: 'CreateGroup'; readonly deckId: StableId; readonly groupId: StableId; readonly name: string; readonly members: readonly EditorGroupMember[] }
  | { readonly type: 'RenameGroup'; readonly deckId: StableId; readonly groupId: StableId; readonly name: string }
  | { readonly type: 'Ungroup'; readonly deckId: StableId; readonly groupIds: readonly StableId[] }
  | { readonly type: 'FurnishRooms'; readonly deckId: StableId; readonly roomIds: readonly StableId[]; readonly seed: number; readonly variant?: 0 | 1 | 2; readonly mode: 'fill' | 'regenerate'; readonly idPrefix: StableId }
  | { readonly type: 'CreateProp'; readonly deckId: StableId; readonly prop: PropContent & { readonly id: StableId } }
  | { readonly type: 'UpdateProp'; readonly deckId: StableId; readonly propId: StableId; readonly content: PropContent }
  | { readonly type: 'MoveProp'; readonly deckId: StableId; readonly propId: StableId; readonly delta: IntPoint }
  | { readonly type: 'DeleteProp'; readonly deckId: StableId; readonly propId: StableId }
  | { readonly type: 'SetPropLocked'; readonly deckId: StableId; readonly propId: StableId; readonly locked: boolean }
  | { readonly type: 'UpdateHullOutline'; readonly deckId: StableId; readonly polygonIndex: number; readonly points: Ring }
  | { readonly type: 'DetachFacilityComposition'; readonly deckId: StableId }
  | { readonly type: 'UpdateRoomOutline'; readonly deckId: StableId; readonly roomId: StableId; readonly polygonIndex: number; readonly holeIndex?: number; readonly points: Ring | null }
  | { readonly type: 'CreateLayer'; readonly deckId: StableId; readonly layerId: StableId; readonly name: string; readonly role: string }
  | { readonly type: 'UpdateLayer'; readonly deckId: StableId; readonly layerId: StableId; readonly patch: { readonly name?: string; readonly visible?: boolean; readonly locked?: boolean; readonly opacity?: number } }
  | { readonly type: 'DeleteLayer'; readonly deckId: StableId; readonly layerId: StableId }
  | { readonly type: 'ReorderLayers'; readonly deckId: StableId; readonly layerIds: readonly StableId[] }
  | { readonly type: 'AssignToLayer'; readonly deckId: StableId; readonly layerId: StableId; readonly entities: readonly LayerAssignmentEntity[] }
  | { readonly type: 'OrganizeLayers'; readonly deckId: StableId }
  | { readonly type: 'ApplyGeneratedMap'; readonly document: EditorDocument }
  | { readonly type: 'UpdateRoomNotes'; readonly deckId: StableId; readonly roomId: StableId; readonly content: RoomNotesContent }
  | { readonly type: 'ClearRoomNotes'; readonly deckId: StableId; readonly roomId: StableId }
  | { readonly type: 'UpdateNotebook'; readonly deckId: StableId; readonly notebook: EditorNotebook }
  | { readonly type: 'CreateAnnotation'; readonly deckId: StableId; readonly annotation: AnnotationContent & { readonly id: StableId } }
  | { readonly type: 'UpdateAnnotation'; readonly deckId: StableId; readonly annotationId: StableId; readonly content: AnnotationContent }
  | { readonly type: 'MoveAnnotation'; readonly deckId: StableId; readonly annotationId: StableId; readonly delta: IntPoint }
  | { readonly type: 'DeleteAnnotation'; readonly deckId: StableId; readonly annotationId: StableId }
  | {
      readonly type: 'CreateRoom'
      readonly deckId: StableId
      readonly roomId: StableId
      readonly geometry: RectRoomGeometry
      readonly name: string
      readonly roomType: string
    }
  | { readonly type: 'DeleteRoom'; readonly deckId: StableId; readonly roomId: StableId }
  | { readonly type: 'DeleteAirlock'; readonly deckId: StableId; readonly roomId: StableId }
  | {
      readonly type: 'CreateRoute'
      readonly deckId: StableId
      readonly routeId: StableId
      readonly startRoomId: StableId
      readonly endRoomId: StableId
      readonly width: number
    }
  | { readonly type: 'DeleteRoute'; readonly deckId: StableId; readonly routeId: StableId }
  | { readonly type: 'DeleteJunction'; readonly deckId: StableId; readonly junctionId: StableId }
  | {
      readonly type: 'UpdateRouteWidth'
      readonly deckId: StableId
      readonly routeId: StableId
      readonly width: number
    }
  | {
      readonly type: 'UpdateRoutePath'
      readonly deckId: StableId
      readonly routeId: StableId
      readonly points: readonly IntPoint[]
    }
  | {
      readonly type: 'CreateDoor'
      readonly deckId: StableId
      readonly doorId: StableId
      readonly roomId: StableId
      readonly side: WallSide
      readonly offset: number
      readonly boundary?: PolygonWallBoundary
      readonly semantic: string
    }
  | {
      readonly type: 'UpdateDoor'
      readonly deckId: StableId
      readonly doorId: StableId
      readonly semantic: string
      readonly side?: WallSide
      readonly boundary?: PolygonWallBoundary
      readonly offset?: number
    }
  | { readonly type: 'DeleteDoor'; readonly deckId: StableId; readonly doorId: StableId }
  | {
      readonly type: 'UpdateRoomDetails'
      readonly deckId: StableId
      readonly roomId: StableId
      readonly name: string
      readonly roomType: string
    }
  | { readonly type: 'DuplicateObjects'; readonly deckId: StableId; readonly entities: readonly CopyObjectRef[]; readonly idPrefix: StableId; readonly delta?: IntPoint }
  | { readonly type: 'MoveObjects'; readonly deckId: StableId; readonly roomIds: readonly StableId[]; readonly annotationIds: readonly StableId[]; readonly propIds?: readonly StableId[]; readonly connections?: readonly { kind: 'route' | 'door' | 'junction'; id: StableId }[]; readonly delta: IntPoint }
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
      readonly preservePath?: boolean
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
  readonly candidate: EditorDocument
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

type MutableDocument = EditorDocument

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

function getDeck(document: EditorDocument, deckId: StableId): MapDeck {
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
  return entityOwnerLayers(deck, kind, id)
}

function assertUnlocked(
  document: EditorDocument,
  deck: MapDeck,
  entities: readonly { kind: 'room' | 'port' | 'door' | 'route' | 'junction' | 'envelope'; id: StableId }[],
  scopes: readonly LockScope[]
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
  document: EditorDocument,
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
  document: EditorDocument,
  deck: MapDeck,
  roomId: StableId | readonly StableId[]
): readonly StableId[] {
  const roomIds = typeof roomId === 'string' ? [roomId] : roomId
  const index = createMapDependencyIndex(document)
  const affected = [...new Set(roomIds.flatMap(id => index.routesAffectedByRoom(deck.id, id)))]
  const directRouteIds = new Set<StableId>()
  const changed = new Set<StableId>()
  for (const routeId of affected) {
    const route = getRoute(deck, routeId)
    for (const endpoint of ['start', 'end'] as const) {
      const anchor = endpointAnchor(route, endpoint)
      if (
        (anchor.kind !== 'roomPort' && anchor.kind !== 'door') ||
        !roomIds.includes(anchor.roomId)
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

function usesLegacySubLatticeGeometry(deck: MapDeck): boolean {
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
  return maxX - minX < lattice && maxY - minY < lattice
}

function usesLegacySubLatticeRoomReconciliation(deck: MapDeck, roomId: StableId): boolean {
  const directlyAttached = deck.routes.some(route =>
    [route.startAnchor, route.endAnchor].some(anchor =>
      (anchor.kind === 'roomPort' || anchor.kind === 'door') && anchor.roomId === roomId
    )
  )
  // Sub-lattice legacy decks retain intentionally limited Phase 3 endpoint reconciliation.
  return directlyAttached && usesLegacySubLatticeGeometry(deck)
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


function getDoor(deck: MapDeck, doorId: StableId): Door {
  const door = deck.doors.find(value => value.id === doorId)
  if (!door) throw new CommandRejection('entity-not-found', `Door ${doorId} does not exist`)
  return door
}

function assertNonBlank(value: string, label: string): void {
  if (!value.trim()) throw new CommandRejection('invalid-target', `${label} must not be empty`)
}

function assertPositiveSafeInteger(value: number, label: string): void {
  assertSafeInteger(value, label)
  if (value <= 0) throw new CommandRejection('invalid-geometry', `${label} must be positive`)
}

function assertPortOffset(value: number): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new CommandRejection('invalid-geometry', 'Door offset must be finite and between 0 and 1')
  }
}

function resizedRoomPortOffset(
  port: RoomPort,
  previousGeometry: RectRoomGeometry,
  nextGeometry: RectRoomGeometry,
): number {
  const usesHorizontalWall = port.side === 'north' || port.side === 'south'
  const previousExtent = usesHorizontalWall ? previousGeometry.width : previousGeometry.height
  const nextExtent = usesHorizontalWall ? nextGeometry.width : nextGeometry.height
  const previousOrigin = usesHorizontalWall ? previousGeometry.x : previousGeometry.y
  const nextOrigin = usesHorizontalWall ? nextGeometry.x : nextGeometry.y
  const idealWorldPosition = nextOrigin + nextExtent * port.offset
  if (Number.isSafeInteger(idealWorldPosition)) return port.offset

  const previousWorldPosition = previousOrigin + previousExtent * port.offset
  const preservedPosition = previousWorldPosition - nextOrigin
  // Repair only a newly fractional proportional position, keeping its old wall coordinate if possible.
  if (
    Number.isSafeInteger(previousWorldPosition) &&
    Number.isSafeInteger(preservedPosition) &&
    preservedPosition >= 0 &&
    preservedPosition <= nextExtent
  ) {
    const offset = preservedPosition / nextExtent
    if (
      Number.isSafeInteger(nextExtent * offset) &&
      nextOrigin + nextExtent * offset === previousWorldPosition
    ) {
      return offset
    }
  }

  // Otherwise an attached anchor snaps to the 512U router lattice before strict rerouting.
  const snapQuantum = port.routeIds.length > 0 ? CANONICAL_ROUTE_LATTICE_UNITS : 1
  const lower = Math.floor(idealWorldPosition / snapQuantum) * snapQuantum
  const upper = Math.ceil(idealWorldPosition / snapQuantum) * snapQuantum
  const candidates = [lower, upper].filter(position =>
    position >= nextOrigin && position <= nextOrigin + nextExtent
  )
  if (candidates.length === 0) {
    throw new CommandRejection(
      'invalid-geometry',
      'Port ' + port.id + ' resized wall contains no canonical route lattice position',
    )
  }
  const snappedWorldPosition = candidates.reduce((best, candidate) =>
    Math.abs(idealWorldPosition - candidate) < Math.abs(idealWorldPosition - best)
      ? candidate
      : best
  )
  const offset = (snappedWorldPosition - nextOrigin) / nextExtent
  if (
    !Number.isSafeInteger(nextExtent * offset) ||
    nextOrigin + nextExtent * offset !== snappedWorldPosition
  ) {
    throw new CommandRejection(
      'invalid-geometry',
      'Port ' + port.id + ' cannot be represented at an integer canonical position',
    )
  }
  return offset
}

function assertWallSide(value: WallSide): void {
  if (!['north', 'east', 'south', 'west'].includes(value)) {
    throw new CommandRejection('invalid-target', `Unsupported wall side ${String(value)}`)
  }
}

function assertIdsAvailable(deck: MapDeck, values: readonly StableId[]): void {
  const existing = new Set(mapDeckStableIds(deck))
  const pending = new Set<StableId>()
  for (const value of values) {
    if (existing.has(value) || pending.has(value)) {
      throw new CommandRejection('invalid-target', `Stable id ${value} already exists on deck ${deck.id}`)
    }
    pending.add(value)
  }
}

function layerLockApplies(
  document: EditorDocument,
  deck: MapDeck,
  layer: MapLayer,
  scopes: readonly LockScope[],
): boolean {
  return layer.locked || document.locks.some(lock =>
    scopes.includes(lock.scope)
    && lock.target.kind === 'entity'
    && lock.target.deckId === deck.id
    && lock.target.entityKind === 'layer'
    && lock.target.entityId === layer.id
  )
}

function authoringLayer(
  document: EditorDocument,
  deck: MapDeck,
  preferredRoles: readonly string[],
  scopes: readonly LockScope[],
): MapLayer {
  assertUnlocked(document, deck, [], scopes)
  const sorted = [...deck.layers].sort((left, right) =>
    left.order - right.order || left.id.localeCompare(right.id)
  )
  const preferred = preferredRoles.map(role => sorted.find(layer => layer.role === role)).find(layer => layer !== undefined)
  if (preferred !== undefined) {
    if (layerLockApplies(document, deck, preferred, scopes)) {
      throw new CommandRejection('layer-locked', `Layer ${preferred.id} is locked`)
    }
    if (!preferred.visible || preferred.opacity === 0) throw new CommandRejection('invalid-target', `Show layer ${preferred.name} before creating objects`)
    return preferred
  }
  const needsVector = preferredRoles.includes('rooms') || preferredRoles.includes('routes')
  const fallback = sorted.find(layer => (!needsVector || isVectorLayer(layer)) && layer.visible && layer.opacity > 0 && !layerLockApplies(document, deck, layer, scopes))
  if (fallback === undefined) {
    throw new CommandRejection(
      deck.layers.length === 0 ? 'invalid-target' : 'layer-locked',
      deck.layers.length === 0 ? 'Deck has no authoring layer' : 'All deck layers are locked',
    )
  }
  return fallback
}

function addLayerElement(layer: MapLayer, kind: 'room' | 'port' | 'door' | 'route', id: StableId): void {
  if (layer.elements.some(element => element.kind === kind && element.id === id)) return
  ;(layer as { elements: MapLayer['elements'] }).elements = [...layer.elements, { kind, id }]
}

function removeLayerElements(deck: MapDeck, ids: ReadonlySet<StableId>, preserveRoomCaptions = false): void {
  for (const layer of deck.layers) {
    ;(layer as { elements: MapLayer['elements'] }).elements =
      layer.elements.filter(element => !ids.has(element.id) || preserveRoomCaptions && layer.role === 'label' && element.kind === 'room')
  }
}

function assertRoomPlacement(deck: MapDeck, geometry: RoomGeometry, roomId?: StableId, budget = createGeometryWorkBudget()): void {
  try { assertRoomGeometryPlacement(deck, geometry, roomId, budget) }
  catch (error) { throw new CommandRejection('invalid-geometry', error instanceof Error ? error.message : 'Invalid room placement') }
}

function portOffsetAtMidpoint(room: Room, side: WallSide): number {
  if (room.geometry.kind !== 'rect') {
    throw new CommandRejection(
      'unsupported-geometry',
      'Route and door authoring currently requires rectangular rooms',
    )
  }
  const length = side === 'north' || side === 'south'
    ? room.geometry.width
    : room.geometry.height
  const lower = Math.floor(length / 2)
  for (const offset of [lower / length, Math.ceil(length / 2) / length]) {
    const probe: RoomPort = {
      id: stableId('__midpoint-probe__'),
      side,
      offset,
      mode: 'fixed',
      routeIds: [],
    }
    const point = getRoomPortPosition(room.geometry, probe)
    if (Number.isSafeInteger(point.x) && Number.isSafeInteger(point.y)) return offset
  }
  throw new CommandRejection('invalid-geometry', `Room ${room.id} has no integer midpoint port`)
}

function facingSides(start: Room, end: Room): readonly [WallSide, WallSide] {
  if (start.geometry.kind !== 'rect' || end.geometry.kind !== 'rect') {
    throw new CommandRejection(
      'unsupported-geometry',
      'Route authoring currently requires rectangular rooms',
    )
  }
  const startX = BigInt(start.geometry.x) * 2n + BigInt(start.geometry.width)
  const startY = BigInt(start.geometry.y) * 2n + BigInt(start.geometry.height)
  const endX = BigInt(end.geometry.x) * 2n + BigInt(end.geometry.width)
  const endY = BigInt(end.geometry.y) * 2n + BigInt(end.geometry.height)
  const dx = endX - startX
  const dy = endY - startY
  const absX = dx < 0n ? -dx : dx
  const absY = dy < 0n ? -dy : dy
  if (absX >= absY) return dx >= 0n ? ['east', 'west'] : ['west', 'east']
  return dy >= 0n ? ['south', 'north'] : ['north', 'south']
}

function routePathWithDerivedIds(
  routeId: StableId,
  positions: readonly IntPoint[],
  existing?: Route,
): Route['path'] {
  const oldPathIds = new Set<StableId>([
    ...(existing?.path.points.map(point => point.id) ?? []),
    ...(existing?.path.segmentIds ?? []),
  ])
  const reserved = new Set<StableId>(oldPathIds)
  const reserve = (base: string): StableId => {
    let suffix = 0
    let candidate = stableId(base)
    while (reserved.has(candidate)) {
      suffix += 1
      candidate = stableId(`${base}:${suffix}`)
    }
    reserved.add(candidate)
    return candidate
  }
  const unmatched = new Set(existing?.path.points.map((_point, index) => index) ?? [])
  const points = positions.map((position, index) => {
    let sourceIndex = existing?.path.points.findIndex((point, candidate) =>
      unmatched.has(candidate) && point.locked && pointEquals(point.position, position)
    )
    if (sourceIndex !== undefined && sourceIndex < 0) sourceIndex = undefined
    if (sourceIndex === undefined
      && existing?.path.points[index]
      && unmatched.has(index)
      && pointEquals(existing.path.points[index].position, position)) {
      sourceIndex = index
    }
    if (sourceIndex === undefined && existing !== undefined) {
      sourceIndex = existing.path.points.findIndex((point, candidate) =>
        unmatched.has(candidate) && pointEquals(point.position, position)
      )
      if (sourceIndex < 0) sourceIndex = undefined
    }
    if (sourceIndex !== undefined) unmatched.delete(sourceIndex)
    const source = sourceIndex === undefined ? undefined : existing?.path.points[sourceIndex]
    return {
      id: source?.id ?? reserve(`${routeId}:point:${index}`),
      position: { ...position },
      locked: source?.locked ?? false,
    }
  })
  const segmentIds = positions.slice(1).map((point, index) => {
    const oldStart = existing?.path.points[index]?.position
    const oldEnd = existing?.path.points[index + 1]?.position
    if (oldStart && oldEnd
      && pointEquals(oldStart, positions[index])
      && pointEquals(oldEnd, point)) return existing!.path.segmentIds[index]
    return reserve(`${routeId}:segment:${index}`)
  })
  return { kind: 'orthogonal', points, segmentIds }
}

function routeHasDependents(deck: MapDeck, routeId: StableId): boolean {
  return deck.routes.some(route => route.id !== routeId
    && [route.startAnchor, route.endAnchor].some(anchor =>
      anchor.kind === 'corridorPoint' && anchor.corridorId === routeId
    ))
}

type CorridorPointAnchor = Extract<RouteAnchor, { readonly kind: 'corridorPoint' }>

interface CapturedCorridorAttachment {
  readonly ownerRouteId: StableId
  readonly endpoint: RouteEndpoint
  readonly anchor: CorridorPointAnchor
  readonly position: IntPoint
  readonly sourceEndpoint?: RouteEndpoint
}

function pointOnOrthogonalSegment(point: IntPoint, start: IntPoint, end: IntPoint): boolean {
  if (start.x === end.x) {
    return point.x === start.x
      && point.y >= Math.min(start.y, end.y)
      && point.y <= Math.max(start.y, end.y)
  }
  return point.y === start.y
    && point.x >= Math.min(start.x, end.x)
    && point.x <= Math.max(start.x, end.x)
}

function captureCorridorDependents(
  deck: MapDeck,
  source: Route,
): readonly CapturedCorridorAttachment[] {
  const captured: CapturedCorridorAttachment[] = []
  for (const owner of deck.routes) {
    if (owner.id === source.id) continue
    for (const endpoint of ['start', 'end'] as const) {
      const anchor = endpointAnchor(owner, endpoint)
      if (anchor.kind !== 'corridorPoint' || anchor.corridorId !== source.id) continue
      const segmentIndex = source.path.segmentIds.indexOf(anchor.segmentId)
      const sourceEndpoint = segmentIndex === 0 && anchor.offset === 0
        ? 'start'
        : segmentIndex === source.path.segmentIds.length - 1 && anchor.offset === 1
          ? 'end'
          : undefined
      captured.push({
        ownerRouteId: owner.id,
        endpoint,
        anchor,
        position: anchorPosition(deck, owner.id, anchor),
        sourceEndpoint,
      })
    }
  }
  return captured
}

function remapCapturedCorridorAttachment(
  source: Route,
  captured: CapturedCorridorAttachment,
): CorridorPointAnchor {
  if (captured.sourceEndpoint !== undefined) {
    const index = captured.sourceEndpoint === 'start' ? 0 : source.path.segmentIds.length - 1
    const position = source.path.points[captured.sourceEndpoint === 'start' ? 0 : index + 1].position
    if (!pointEquals(position, captured.position)) {
      throw new CommandRejection(
        'route-reconciliation-required',
        `Route ${captured.ownerRouteId} endpoint attachment would move with ${source.id}`,
      )
    }
    return {
      ...captured.anchor,
      segmentId: source.path.segmentIds[index],
      offset: captured.sourceEndpoint === 'start' ? 0 : 1,
    }
  }

  const candidates = source.path.segmentIds
    .map((segmentId, index) => ({ segmentId, index }))
    .filter(({ index }) => pointOnOrthogonalSegment(
      captured.position,
      source.path.points[index].position,
      source.path.points[index + 1].position,
    ))
  const retained = candidates.find(candidate => candidate.segmentId === captured.anchor.segmentId)
  if (retained === undefined && candidates.length === 0) {
    throw new CommandRejection(
      'route-reconciliation-required',
      `Route ${captured.ownerRouteId} corridor-point attachment no longer lies on ${source.id}`,
    )
  }
  if (retained === undefined && candidates.length > 1) {
    throw new CommandRejection(
      'route-reconciliation-required',
      `Route ${captured.ownerRouteId} corridor-point attachment is ambiguous on ${source.id}`,
    )
  }
  const selected = retained ?? candidates[0]
  const start = source.path.points[selected.index].position
  const end = source.path.points[selected.index + 1].position
  const offset = start.x === end.x
    ? (captured.position.y - start.y) / (end.y - start.y)
    : (captured.position.x - start.x) / (end.x - start.x)
  const reconstructed = {
    x: start.x + (end.x - start.x) * offset,
    y: start.y + (end.y - start.y) * offset,
  }
  if (!Number.isFinite(offset) || offset < 0 || offset > 1
    || !pointEquals(reconstructed, captured.position)) {
    throw new CommandRejection(
      'route-reconciliation-required',
      `Route ${captured.ownerRouteId} corridor-point attachment cannot be represented safely`,
    )
  }
  return { ...captured.anchor, segmentId: selected.segmentId, offset }
}

function remapCapturedCorridorDependents(
  document: EditorDocument,
  deck: MapDeck,
  source: Route,
  captured: readonly CapturedCorridorAttachment[],
): void {
  const remapped = captured.map(value => ({
    captured: value,
    anchor: remapCapturedCorridorAttachment(source, value),
  }))
  const changed = remapped.filter(value => !anchorsEqual(value.captured.anchor, value.anchor))
  assertUnlocked(
    document,
    deck,
    changed.map(value => ({ kind: 'route' as const, id: value.captured.ownerRouteId })),
    ['connections'],
  )
  for (const value of changed) {
    setEndpointAnchor(getRoute(deck, value.captured.ownerRouteId), value.captured.endpoint, value.anchor)
  }
}

function routeRemovalClosure(deck: MapDeck, rootIds: readonly StableId[]): Set<StableId> {
  const removed = new Set(rootIds)
  let changed = true
  while (changed) {
    changed = false
    for (const route of deck.routes) {
      if (removed.has(route.id)) continue
      if ([route.startAnchor, route.endAnchor].some(anchor =>
        anchor.kind === 'corridorPoint' && removed.has(anchor.corridorId)
      )) {
        removed.add(route.id)
        changed = true
      }
    }
  }
  return removed
}

function portsRemovedWithRoutes(
  deck: MapDeck,
  routeIds: ReadonlySet<StableId>,
): readonly RoomPort[] {
  return deck.rooms.flatMap(room => room.ports.filter(port => {
    const remainingRouteIds = port.routeIds.filter(id => !routeIds.has(id))
    return [...routeIds].some(routeId =>
      port.id === stableId(`${routeId}:start-port`)
      || port.id === stableId(`${routeId}:end-port`)
    ) && remainingRouteIds.length === 0 && port.doorId === undefined
  }))
}

function deleteRoutes(deck: MapDeck, routeIds: ReadonlySet<StableId>): Set<StableId> {
  const removedPorts = new Set(portsRemovedWithRoutes(deck, routeIds).map(port => port.id))
  const removedIds = new Set<StableId>([...routeIds, ...removedPorts])
  ;(deck as { routes: MapDeck['routes'] }).routes =
    deck.routes.filter(route => !routeIds.has(route.id))
  for (const room of deck.rooms) {
    ;(room as { ports: Room['ports'] }).ports = room.ports
      .filter(port => !removedPorts.has(port.id))
      .map(port => ({
        ...port,
        routeIds: port.routeIds.filter(id => !routeIds.has(id)),
      }))
  }
  ;(deck as { doors: MapDeck['doors'] }).doors = deck.doors.map(door => ({
    ...door,
    routeIds: door.routeIds.filter(id => !routeIds.has(id)),
  }))
  ;(deck as { junctions: MapDeck['junctions'] }).junctions = deck.junctions.map(junction => ({
    ...junction,
    routeIds: junction.routeIds.filter(id => !routeIds.has(id)),
  }))
  ;(deck as { routes: MapDeck['routes'] }).routes = deck.routes.map(route => ({
    ...route,
    linkedRouteIds: route.linkedRouteIds.filter(id => !routeIds.has(id)),
  }))
  removeLayerElements(deck, removedIds)
  return removedIds
}

function assertPressureEntityCanBeDeleted(
  deck: MapDeck,
  roomIds: ReadonlySet<StableId>,
  doors: readonly Door[],
): void {
  if (doors.some(door =>
    door.pressureBoundary || door.interlockGroupId !== undefined || door.exterior
  )) {
    throw new CommandRejection(
      'invalid-target',
      'Pressure boundary doors require an explicit pressure-topology edit',
    )
  }
  if (deck.pressure?.interlockGroups.some(group => roomIds.has(group.chamberRoomId))) {
    throw new CommandRejection(
      'invalid-target',
      'Airlock chamber deletion requires an explicit pressure-topology edit',
    )
  }
}

function removePressureReferences(
  deck: MapDeck,
  roomIds: ReadonlySet<StableId>,
  doorIds: ReadonlySet<StableId>,
): void {
  if (deck.pressure === undefined) return
  ;(deck as { pressure: NonNullable<MapDeck['pressure']> }).pressure = {
    ...deck.pressure,
    compartments: deck.pressure.compartments.map(compartment => ({
      ...compartment,
      roomIds: compartment.roomIds.filter(id => !roomIds.has(id)),
    })),
    exteriorHatchDoorIds: deck.pressure.exteriorHatchDoorIds.filter(id => !doorIds.has(id)),
    interlockGroups: deck.pressure.interlockGroups.map(group => ({
      ...group,
      innerDoorIds: group.innerDoorIds.filter(id => !doorIds.has(id)),
      ...(group.outerDoorId !== undefined && doorIds.has(group.outerDoorId)
        ? { outerDoorId: undefined }
        : {}),
    })),
  }
}

function anchorPortal(deck: MapDeck, anchor: RouteAnchor): RoutePortal | undefined {
  if (anchor.kind !== 'roomPort' && anchor.kind !== 'door') return undefined
  const room = getRoom(deck, anchor.roomId)
  const portId = anchor.kind === 'roomPort'
    ? anchor.portId
    : getDoor(deck, anchor.doorId).portId
  const port = room.ports.find(value => value.id === portId)
  if (!port) throw new CommandRejection('invalid-target', 'Route anchor port does not exist')
  return {
    roomId: room.id,
    terminal: getRoomPortPosition(room.geometry, port),
    wallSide: port.side,
    ...(room.geometry.kind === 'polygon' ? { wall: roomPortWall(room.geometry,port) } : {}),
  }
}

const wallNormal: Readonly<Record<WallSide, IntPoint>> = {
  north: { x: 0, y: -1 },
  east: { x: 1, y: 0 },
  south: { x: 0, y: 1 },
  west: { x: -1, y: 0 },
}

function assertPortalDirection(
  portal: RoutePortal,
  neighbor: IntPoint,
  label: string,
): void {
  const normal = wallNormal[portal.wallSide]
  const delta = {
    x: neighbor.x - portal.terminal.x,
    y: neighbor.y - portal.terminal.y,
  }
  if (delta.x * normal.x + delta.y * normal.y <= 0) {
    throw new CommandRejection(
      'invalid-geometry',
      `${label} segment must leave its room through the anchored wall`,
    )
  }
}

function routingGeometry(deck: MapDeck, excludedRoomIds: ReadonlySet<StableId>): CanonicalRoutingStaticGeometry {
  return {
    deckId: deck.id,
    envelope: deck.facilityEnvelope.geometry,
    blockingVoids: deck.structuralVoids.filter(item => !item.traversable),
    rooms: deck.rooms.filter(room => !excludedRoomIds.has(room.id)),
    lockedRouteIds: deck.routes
      .filter(route => deck.layers.some(layer => layer.id === route.layerId && layer.locked))
      .map(route => route.id),
  }
}

function validateManualRoutePath(
  document: EditorDocument,
  deck: MapDeck,
  route: Route,
  points: readonly IntPoint[],
  precisePortals = false,
): void {
  if (points.length < 2) {
    throw new CommandRejection('invalid-geometry', 'Route path must contain at least two points')
  }
  for (const [index, point] of points.entries()) {
    assertSafePoint(point, `Route path point ${index}`)
    if (index > 0 && (
      pointEquals(points[index - 1], point)
      || (points[index - 1].x !== point.x && points[index - 1].y !== point.y)
    )) {
      throw new CommandRejection(
        'invalid-geometry',
        'Route path must contain only non-zero orthogonal segments',
      )
    }
  }
  const start = anchorPosition(deck, route.id, route.startAnchor)
  const end = anchorPosition(deck, route.id, route.endAnchor)
  if (!pointEquals(points[0], start) || !pointEquals(points[points.length - 1], end)) {
    throw new CommandRejection(
      'invalid-geometry',
      'Route path endpoints must match their existing anchors',
    )
  }
  let previousLockedIndex = -1
  for (const point of route.path.points.filter(value => value.locked)) {
    const nextIndex = points.findIndex((candidate, index) =>
      index > previousLockedIndex && pointEquals(candidate, point.position)
    )
    if (nextIndex < 0) {
      throw new CommandRejection(
        'path-point-locked',
        `Locked route point ${point.id} cannot be moved, removed, or reordered`,
      )
    }
    previousLockedIndex = nextIndex
  }
  const startPortal = anchorPortal(deck, route.startAnchor)
  const endPortal = anchorPortal(deck, route.endAnchor)
  if (startPortal) assertPortalDirection(startPortal, points[1], 'Start')
  if (endPortal) assertPortalDirection(endPortal, points[points.length - 2], 'End')

  for (let index = 1; index < points.length; index += 1) {
    const excluded = new Set<StableId>()
    if (index === 1 && startPortal) excluded.add(startPortal.roomId)
    if (index === points.length - 1 && endPortal) excluded.add(endPortal.roomId)
    const traversable = createRouteSegmentTraversabilityPredicate({
      geometry: routingGeometry(deck, excluded),
      route,
      deckRoutes: deck.routes,
      deckLayers: deck.layers,
      documentLocks: document.locks,
    })
    if (!traversable(points[index - 1], points[index])) {
      throw new CommandRejection(
        'invalid-geometry',
        `Route segment ${index - 1} crosses the hull, a structural void, or another room`,
      )
    }
    if (precisePortals) {
      for (const [portal, reverse] of [[index === 1 ? startPortal : undefined, false], [index === points.length - 1 ? endPortal : undefined, true]] as const) {
        if (!portal) continue
        const portalTraversable = createRouteSegmentTraversabilityPredicate({
          geometry: { ...routingGeometry(deck, new Set()), rooms: [getRoom(deck, portal.roomId)] },
          route, portal, deckRoutes: deck.routes, deckLayers: deck.layers, documentLocks: document.locks,
        })
        if (!portalTraversable(points[reverse ? index : index - 1], points[reverse ? index - 1 : index])) {
          throw new CommandRejection('invalid-geometry', 'The corridor crosses its connected room outside the doorway')
        }
      }
    }
  }
}

function rerouteOrReject(document: EditorDocument, deck: MapDeck, route: Route): void {
  const result = routeDirectCanonicalPath({
    deck,
    route,
    start: endpointPoint(route, 'start'),
    end: endpointPoint(route, 'end'),
  })
  if (!result.ok) {
    throw new CommandRejection(result.code, result.message, result.context)
  }
  validateManualRoutePath(
    document,
    deck,
    route,
    result.path.points.map(point => point.position),
  )
  ;(route as { path: Route['path'] }).path = result.path
}

function assertAnnotationUnlocked(document: EditorDocument, deck: MapDeck, note: EditorAnnotation, scopes: readonly LockScope[]) {
  assertUnlocked(document, deck, note.roomId ? [{ kind: 'room', id: note.roomId }] : [], scopes)
  const layer = deck.layers.find(layer => layer.id === note.layerId)
  if (!layer || layerLockApplies(document, deck, layer, scopes)) {
    throw new CommandRejection('layer-locked', 'The annotation layer is locked')
  }
}

function assertPropUnlocked(document: EditorDocument, deck: MapDeck, prop: EditorProp, scopes: readonly LockScope[], ignoreOwnLock = false) {
  if (prop.locked && !ignoreOwnLock) throw new CommandRejection('document-locked', 'The object is locked')
  assertUnlocked(document, deck, prop.roomId ? [{kind:'room',id:prop.roomId}] : [], scopes)
  const layer = deck.layers.find(value => value.id === prop.layerId)
  if (!layer || layerLockApplies(document, deck, layer, scopes)) throw new CommandRejection('layer-locked', 'The object layer is locked')
}
function replaceProps(document: EditorDocument, props: readonly EditorProp[]) {
  if (props.length) (document as {props?: readonly EditorProp[]}).props = props
  else delete (document as {props?: readonly EditorProp[]}).props
}

function replaceAnnotations(document: EditorDocument, annotations: readonly EditorAnnotation[]) {
  if (annotations.length) (document as { annotations?: readonly EditorAnnotation[] }).annotations = annotations
  else delete (document as { annotations?: readonly EditorAnnotation[] }).annotations
}

function validateCopiedPlacement(deck:MapDeck, candidate:EditorDocument, plan:ObjectCopyPlan, budget:GeometryWorkBudget=createGeometryWorkBudget()):void {
  // A new room/route can also invalidate an existing unpinned object.
  validatePlacedProps(candidate,deck.id)
  const copiedDeck=getDeck(candidate,deck.id)
  for(const room of copiedDeck.rooms.slice(deck.rooms.length)) {
    assertRoomPlacement(copiedDeck,room.geometry,room.id,budget)
    for (const original of deck.routes.filter(route => routeIntersectsRoom(route, room))) {
      const route = copiedDeck.routes.find(value => value.id === original.id)!
      const attached = [route.startAnchor, route.endAnchor].some(anchor =>
        (anchor.kind === 'roomPort' || anchor.kind === 'door') && anchor.roomId === room.id)
      if (!attached) throw new CommandRejection('invalid-geometry','Copy placement would block an existing corridor')
      // Docking may attach a formerly free end. Validate the final path with its
      // portal allowance; the old free-end capsule necessarily touches the room.
      validateManualRoutePath(candidate, copiedDeck, route, route.path.points.map(point => point.position))
    }
  }
  for(const route of copiedDeck.routes.slice(deck.routes.length)) validateManualRoutePath(candidate,copiedDeck,route,route.path.points.map(point=>point.position))
  for(const junction of copiedDeck.junctions.slice(deck.junctions.length)) {
    if(!pointInPolygonGeometry(junction.position,deck.facilityEnvelope.geometry) || deck.structuralVoids.some(value=>!value.traversable && pointInPolygonGeometry(junction.position,value.geometry))) throw new CommandRejection('invalid-geometry','Copied junction must remain in traversable map space')
  }
  for(const door of plan.doors.filter(value=>value.exterior)) {
    const room=getRoom(copiedDeck,door.roomId)
    const point=getRoomPortPosition(room.geometry,room.ports.find(value=>value.id===door.portId)!)
    if(!deck.facilityEnvelope.geometry.polygons.some(polygon=>classifyPointInRing(point,polygon.outer)==='boundary')) throw new CommandRejection('invalid-geometry','An exterior hatch must stay on the outer hull boundary')
  }
}

function validatePresetPlacement(document:EditorDocument,preset:EditorPreset,insertion:ReturnType<typeof preparePresetInsertion>,budget=createGeometryWorkBudget()):void {
  const scopes:readonly LockScope[]=['geometry','content','connections','routes','style']
  if(insertion.createdDeckIds.length && document.locks.some(lock=>lock.target.kind==='document' && lock.scope==='hull')) throw new CommandRejection('document-locked','Document hull authoring is locked')
  for(const row of insertion.deckInsertions) {
    const target=row.before
    assertUnlocked(document,target,[],scopes)
    const source=preset.document.decks.find(value=>value.id===row.sourceDeckId)!
    for(const layer of target.layers.filter(layer=>row.targetLayerIds.includes(layer.id) || source.layers.some(sourceLayer=>sourceLayer.role===layer.role && sourceLayer.name===layer.name))) {
      if(layerLockApplies(document,target,layer,scopes)) throw new CommandRejection('layer-locked',`Target layer ${layer.name} is locked`)
    }
    validateCopiedPlacement(target,insertion.candidate,row.plan,budget)
  }
}

function applyCommand(document: EditorDocument, command: EditorCommand): EditorDocument {
  if (command.type === 'ApplyGeneratedMap') {
    const normalized = normalizeEditorDocument(command.document)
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

  if (command.type === 'CreateVerticalConnection' || command.type === 'ExtendVerticalConnection') {
    const target=getDeck(document,command.toDeckId)
    if(target.id===deck.id || target.level===deck.level) throw new CommandRejection('invalid-target','Choose another deck with a different physical level')
    const previous=command.type==='ExtendVerticalConnection'?document.verticalConnections?.find(value=>value.id===command.connectionId):undefined
    if(command.type==='ExtendVerticalConnection' && (!previous || !previous.stops.some(stop=>stop.deckId===deck.id))) throw new CommandRejection('entity-not-found','Vertical connection does not exist on this deck')
    if(previous && (previous.stops.length>=MAX_VERTICAL_STOPS || previous.stops.some(stop=>stop.deckId===target.id))) throw new CommandRejection('invalid-target','This shaft already serves the deck or has 16 stops')
    for(const stop of previous?.stops??[]) assertUnlocked(document,getDeck(document,stop.deckId),[{kind:'room',id:stop.roomId}],['content','connections'])
    const used=new Set<string>([document.id,...document.decks.flatMap(value=>[value.id,...mapDeckStableIds(value)]),...document.locks.map(value=>value.id),
      ...(document.annotations??[]).map(value=>value.id),...(document.props??[]).map(value=>value.id),...(document.groups??[]).map(value=>value.id),...verticalConnectionIds(document)])
    const connectionId=stableId(command.connectionId)
    if(command.type==='CreateVerticalConnection' && used.has(connectionId)) throw new CommandRejection('invalid-target','Connection ID already exists')
    used.add(connectionId)
    const fresh=(label:string,door=false)=>{
      const prefix=`${connectionId.slice(0,80)}:${label}`
      let value=prefix,index=0
      while(used.has(value) || door && used.has(`${value}:port`)) value=`${prefix}:${++index}`
      used.add(value);if(door)used.add(`${value}:port`)
      return stableId(value)
    }
    const sourceRoom=command.type==='CreateVerticalConnection' && command.sourceRoomId?getRoom(deck,command.sourceRoomId):undefined
    if(sourceRoom && sourceRoom.geometry.kind!=='rect') throw new CommandRejection('unsupported-geometry','Vertical landings must be rectangular')
    if(sourceRoom) assertUnlocked(document,deck,[{kind:'room',id:sourceRoom.id}],['content','connections'])
    const geometry=sourceRoom?sourceRoom.geometry as RectRoomGeometry:command.type==='CreateVerticalConnection'?command.geometry:getRoom(deck,previous!.stops.find(stop=>stop.deckId===deck.id)!.roomId).geometry as RectRoomGeometry
    const name=command.type==='CreateVerticalConnection'?command.name.trim():previous!.name
    let working:EditorDocument=structuredClone(document)
    const newStops:VerticalConnectionStop[]=[]
    for(const landingDeck of command.type==='CreateVerticalConnection'?[deck,target]:[target]) {
      const existing=landingDeck.id===deck.id?sourceRoom:undefined
      const roomId=existing?.id??fresh('landing'),stopId=fresh('stop')
      if(!existing) working=applyCommand(structuredClone(working),{type:'CreateRoom',deckId:landingDeck.id,roomId,name,roomType:'generic',geometry})
      if(!existing || !landingDeck.doors.some(door=>door.roomId===roomId)) {
        const doorId=fresh('entrance',true)
        working=applyCommand(structuredClone(working),{type:'CreateDoor',deckId:landingDeck.id,roomId,doorId,side:command.side,offset:0.5,semantic:'door'})
      }
      newStops.push({id:stopId,deckId:landingDeck.id,roomId})
    }
    const connection:EditorVerticalConnection=command.type==='CreateVerticalConnection'?{id:connectionId,name,kind:command.kind,access:command.access,visibility:command.visibility,stops:newStops}:
      {...previous!,stops:[...previous!.stops,...newStops]}
    return {...working,verticalConnections:[...(document.verticalConnections??[]).filter(value=>value.id!==connectionId),connection]}
  }

  if (command.type === 'UpdateVerticalConnection' || command.type === 'DeleteVerticalConnection') {
    const connection=document.verticalConnections?.find(value=>value.id===command.connectionId && value.stops.some(stop=>stop.deckId===deck.id))
    if(!connection) throw new CommandRejection('entity-not-found','Vertical connection does not exist on this deck')
    const next=command.type==='DeleteVerticalConnection'?null:{...connection,name:command.name.trim(),kind:command.kind,access:command.access,visibility:command.visibility}
    if(next && JSON.stringify(next)===JSON.stringify(connection)) return document
    for(const stop of connection.stops) assertUnlocked(document,getDeck(document,stop.deckId),[{kind:'room',id:stop.roomId}],['content','connections','style'])
    const remaining=document.verticalConnections!.flatMap(value=>value.id!==connection.id?[value]:next?[next]:[])
    const {verticalConnections:_vertical,...map}=document
    return {...map,...remaining.length?{verticalConnections:remaining}:{}}
  }

  const movingRoomIds=command.type==='MoveObjects'?command.roomIds:command.type==='MoveRoom' || command.type==='ResizeRoom'?[command.roomId]:[]
  const movingConnections=document.verticalConnections?.filter(value=>value.stops.some(stop=>stop.deckId===deck.id && movingRoomIds.includes(stop.roomId)))??[]
  if(movingConnections.length && (command.type==='MoveRoom' || command.type==='ResizeRoom' || command.type==='MoveObjects')) {
    for(const connection of movingConnections) for(const stop of connection.stops) {
      const floor=getDeck(document,stop.deckId),room=getRoom(floor,stop.roomId)
      assertUnlocked(document,floor,[{kind:'room',id:room.id},...room.ports.map(port=>({kind:'port' as const,id:port.id})),
        ...floor.doors.filter(door=>door.roomId===room.id).map(door=>({kind:'door' as const,id:door.id})),
        ...[...new Set(room.ports.flatMap(port=>port.routeIds))].map(id=>({kind:'route' as const,id}))],['geometry','connections','routes'])
    }
    // Existing per-deck commands may normalize during routing. Restore the relation only
    // after every floor has its final geometry; no intermediate state reaches the store.
    const {verticalConnections,...withoutVertical}=document
    let working=applyCommand(structuredClone(withoutVertical),command)
    const byDeck=new Map<StableId,StableId[]>()
    for(const connection of movingConnections) for(const stop of connection.stops) if(stop.deckId!==deck.id) byDeck.set(stop.deckId,[...(byDeck.get(stop.deckId)??[]),stop.roomId])
    for(const [deckId,roomIds] of byDeck) {
      if(command.type==='ResizeRoom') for(const roomId of roomIds) working=applyCommand(structuredClone(working),{...command,deckId,roomId})
      else working=applyCommand(structuredClone(working),{type:'MoveObjects',deckId,roomIds,annotationIds:[],delta:command.delta})
    }
    return {...working,verticalConnections}
  }

  if(command.type==='UpdateRoomOutline' && verticalConnectionForRoom(document,deck.id,command.roomId)) throw new CommandRejection('unsupported-geometry','Use landing size controls to resize the aligned shaft on every deck')
  if(command.type==='DeleteRoom' || command.type==='DeleteDeck') {
    const changed=document.verticalConnections?.filter(connection=>connection.stops.some(stop=>stop.deckId===deck.id && (command.type==='DeleteDeck' || stop.roomId===command.roomId)))??[]
    if(changed.length) {
      for(const connection of changed) for(const stop of connection.stops) assertUnlocked(document,getDeck(document,stop.deckId),[{kind:'room',id:stop.roomId}],['connections','content'])
      const remaining=document.verticalConnections!.flatMap(connection=>{
        if(!changed.includes(connection))return [connection]
        const stops=connection.stops.filter(stop=>stop.deckId!==deck.id || command.type==='DeleteRoom' && stop.roomId!==command.roomId)
        return stops.length>=2?[{...connection,stops}]:[]
      })
      const {verticalConnections:_vertical,...withoutVertical}=document
      const working=applyCommand(structuredClone(withoutVertical),command)
      return {...working,...remaining.length?{verticalConnections:remaining}:{}}
    }
  }

  if (command.type === 'CreateDeck' || command.type === 'UpdateDeckDetails') {
    const name = command.name.trim()
    if (!name || name.length > 120) throw new CommandRejection('invalid-target', 'Deck name must contain 1–120 characters')
    if (!Number.isSafeInteger(command.level)) throw new CommandRejection('invalid-target', 'Deck level must be a safe integer')
    if ((command.type === 'CreateDeck' || command.level !== deck.level) && document.decks.some(other => other.id !== (command.type === 'CreateDeck' ? command.newDeckId : deck.id) && other.level === command.level)) {
      throw new CommandRejection('invalid-target', 'Another deck already uses this level')
    }
    if (command.type === 'UpdateDeckDetails') {
      if (name === deck.name && command.level === deck.level) return document
      assertUnlocked(document, deck, [], command.level === deck.level ? ['content'] : ['content', 'geometry', 'hull', 'connections'])
      ;(deck as { name: string; level: number }).name = name
      ;(deck as { level: number }).level = command.level
      return document
    }
    // Copying a protected source is a read; only document-wide authoring locks apply.
    if (document.locks.some(lock => lock.target.kind === 'document' && ['geometry', 'content', 'hull'].includes(lock.scope))) {
      throw new CommandRejection('document-locked', 'Document is locked')
    }
    if (document.decks.length >= 16) throw new CommandRejection('invalid-target', 'New projects support at most 16 decks')
    const used = new Set<string>([document.id, ...document.decks.flatMap(value => [value.id, ...mapDeckStableIds(value)]),
      ...document.locks.map(lock => lock.id), ...(document.annotations ?? []).map(value => value.id),
      ...(document.props ?? []).map(value => value.id), ...(document.groups ?? []).map(value => value.id), ...verticalConnectionIds(document)])
    const newDeckId = stableId(command.newDeckId)
    if (used.has(newDeckId)) throw new CommandRejection('invalid-target', 'Deck ID already exists')
    used.add(newDeckId)
    const freshId = (label: string) => {
      let value = `${newDeckId}:${label}`, suffix = 0
      while (used.has(value)) value = `${newDeckId}:${label}:${++suffix}`
      used.add(value)
      return stableId(value)
    }
    const envelope = { ...deck.facilityEnvelope, id: freshId('envelope') }
    const voids = deck.structuralVoids.map((value, index) => ({ ...value, id: freshId(`void:${index}`) }))
    const layers = STANDARD_EDITOR_LAYERS.map((layer, order) => ({
      id: freshId(`layer:${layer.role}`), name: layer.name, role: layer.role,
      visible: true, locked: false, opacity: 1, order,
      elements: layer.role === 'background' ? [{ kind: 'envelope' as const, id: envelope.id },
        ...voids.map(value => ({ kind: 'structuralVoid' as const, id: value.id }))] : [],
    }))
    ;(document as { decks: EditorDocument['decks'] }).decks = [...document.decks, {
      id: newDeckId, name, level: command.level, facilityEnvelope: envelope, structuralVoids: voids,
      zonePolygons: [], rooms: [], doors: [], routes: [], junctions: [], layers,
    }]
    return document
  }

  if (command.type === 'ReorderDeck') {
    const index = document.decks.indexOf(deck)
    const next = index + (command.direction === 'earlier' ? -1 : 1)
    if (next < 0 || next >= document.decks.length) return document
    assertUnlocked(document, deck, [], ['content'])
    assertUnlocked(document, document.decks[next], [], ['content'])
    const decks = [...document.decks]
    ;[decks[index], decks[next]] = [decks[next], decks[index]]
    ;(document as { decks: EditorDocument['decks'] }).decks = decks
    return document
  }

  if (command.type === 'DeleteDeck') {
    if (document.decks.length < 2) throw new CommandRejection('invalid-target', 'The last deck cannot be deleted')
    // Cascaded deletion includes every scope, even empty locked layers and shaft metadata.
    if (document.locks.some(lock => lock.target.kind === 'document' || lock.target.deckId === deck.id)) {
      throw new CommandRejection('document-locked', 'Unlock the deck and its contents before deleting it')
    }
    if (deck.layers.some(layer => layer.locked)) throw new CommandRejection('layer-locked', 'Unlock all deck layers before deleting it')
    if (document.props?.some(prop => prop.deckId === deck.id && prop.locked)) throw new CommandRejection('document-locked', 'Unlock all deck objects before deleting it')
    ;(document as { decks: EditorDocument['decks'] }).decks = document.decks.filter(value => value.id !== deck.id)
    replaceAnnotations(document, (document.annotations ?? []).filter(value => value.deckId !== deck.id))
    replaceProps(document, (document.props ?? []).filter(value => value.deckId !== deck.id))
    const roomNotes = (document.roomNotes ?? []).filter(value => value.deckId !== deck.id)
    if (roomNotes.length) (document as { roomNotes: readonly EditorRoomNotes[] }).roomNotes = roomNotes
    else delete (document as { roomNotes?: readonly EditorRoomNotes[] }).roomNotes
    const groups = (document.groups ?? []).filter(value => value.deckId !== deck.id)
    if (groups.length) (document as { groups: EditorDocument['groups'] }).groups = groups
    else delete (document as { groups?: EditorDocument['groups'] }).groups
    return { ...document, facilityCompositions: document.facilityCompositions?.filter(value => value.deckId !== deck.id) }
  }

  if (command.type === 'InsertPreset') {
    assertSafePoint(command.position,'Preset position')
    const quantum = command.docking ? CANONICAL_ROUTE_LATTICE_UNITS : 1024
    if(command.position.x % quantum || command.position.y % quantum) throw new CommandRejection('invalid-geometry',command.docking?'Docked ports must align with the corridor grid':'Preset position must snap to whole grid cells')
    if (command.docking) {
      const geometry = resolvePresetDockingGeometry(command.preset, deck, command.docking)
      if (command.position.x !== geometry.position.x || command.position.y !== geometry.position.y) throw new CommandRejection('invalid-target','Preset position does not match its docking ports')
    }
    assertUnlocked(document,deck,[],['geometry','content','connections','routes','style'])
    let insertion: ReturnType<typeof preparePresetInsertion>
    try { insertion=preparePresetInsertion(document,deck,command.preset,command.idPrefix,command.position) }
    catch(error) { throw new CommandRejection('invalid-target',error instanceof Error?error.message:'Invalid preset') }
    if (command.docking) {
      const targetDeck = getDeck(insertion.candidate, deck.id)
      const roomId = insertion.plan.idMap.get(command.docking.sourceRoomId), portId = insertion.plan.idMap.get(command.docking.sourcePortId)
      if (!roomId || !portId) throw new CommandRejection('invalid-target','Preset docking port was not captured')
      const room = getRoom(targetDeck, roomId), port = room.ports.find(value => value.id === portId)!
      const sourceAnchor: AttachableRouteAnchor = port.doorId ? { kind:'door',roomId,doorId:port.doorId } : { kind:'roomPort',roomId,portId }
      if (command.docking.target.kind === 'routeEndpoint') {
        insertion = { ...insertion, candidate: applyCommand(insertion.candidate, {type:'AttachRouteEndpoint',deckId:deck.id,routeId:command.docking.target.routeId,endpoint:command.docking.target.endpoint,anchor:sourceAnchor,preservePath:true}) }
      } else {
        const target = command.docking.target
        const targetRoom = getRoom(targetDeck, target.roomId), targetPort = targetRoom.ports.find(value => value.id === target.portId)!
        const targetAnchor: AttachableRouteAnchor = targetPort.doorId ? {kind:'door',roomId:targetRoom.id,doorId:targetPort.doorId} : {kind:'roomPort',roomId:targetRoom.id,portId:targetPort.id}
        const routeId = stableId(`${command.idPrefix}:dock`)
        const layer = authoringLayer(insertion.candidate,targetDeck,['routes','architecture'],['geometry','connections','routes'])
        assertUnlocked(insertion.candidate,targetDeck,[...anchorEntity(targetDeck,targetAnchor),...anchorEntity(targetDeck,sourceAnchor)],['geometry','content','connections','routes','style'])
        const route: Route = {id:routeId,kind:'corridor',layerId:layer.id,width:1024,clearance:0,
          startAnchor:targetAnchor,endAnchor:sourceAnchor,path:routePathWithDerivedIds(routeId,[getRoomPortPosition(targetRoom.geometry,targetPort),getRoomPortPosition(room.geometry,port)]),linkedRouteIds:[]}
        assertIdsAvailable(targetDeck,[route.id,...route.path.points.map(point=>point.id),...route.path.segmentIds])
        ;(targetDeck as {routes:MapDeck['routes']}).routes = [...targetDeck.routes,route]
        updateReciprocal(targetDeck,route.id,targetAnchor,true)
        updateReciprocal(targetDeck,route.id,sourceAnchor,true)
        rerouteOrReject(insertion.candidate,targetDeck,route)
        addLayerElement(layer,'route',route.id)
      }
    }
    validatePresetPlacement(document,command.preset,insertion)
    return normalizeEditorDocument(insertion.candidate)
  }

  if (command.type === 'CreateGroup' || command.type === 'RenameGroup' || command.type === 'Ungroup') {
    assertUnlocked(document, deck, [], ['content'])
    const groups = document.groups ?? []
    if (command.type === 'CreateGroup') {
      stableId(command.groupId)
      if (groups.some(group => group.id === command.groupId)) throw new CommandRejection('invalid-target', 'Group ID already exists')
      if (!Array.isArray(command.members) || new Set(command.members.map(member => member.id)).size < 2) throw new CommandRejection('invalid-target', 'Select at least two different objects to group')
      const selected = new Set(command.members.map(member => member.id))
      const replaced = groups.filter(group => group.deckId === deck.id && group.members.some(member => selected.has(member.id)))
      if (replaced.some(group => group.members.some(member => !selected.has(member.id)))) throw new CommandRejection('invalid-target', 'Ungroup before regrouping individual members')
      const generated = (document.props ?? []).filter(prop => prop.deckId === deck.id && selected.has(prop.id) && prop.origin === 'interior')
      for (const prop of generated) assertPropUnlocked(document, deck, prop, ['content'])
      if (generated.length) replaceProps(document, (document.props ?? []).map(prop => generated.includes(prop) ? asManualProp(prop) : prop))
      return { ...document, groups: [...groups.filter(group => !replaced.includes(group)), { id: command.groupId, deckId: deck.id, name: command.name, members: command.members }] }
    }
    if (command.type === 'RenameGroup') {
      if (!groups.some(group => group.deckId === deck.id && group.id === command.groupId)) throw new CommandRejection('entity-not-found', 'Group does not exist on this deck')
      return { ...document, groups: groups.map(group => group.deckId === deck.id && group.id === command.groupId ? { ...group, name: command.name } : group) }
    }
    const ids = new Set(command.groupIds)
    if ([...ids].some(id => !groups.some(group => group.deckId === deck.id && group.id === id))) throw new CommandRejection('entity-not-found', 'Group does not exist on this deck')
    const remaining = groups.filter(group => group.deckId !== deck.id || !ids.has(group.id))
    const { groups: _groups, ...rest } = document
    return { ...rest, ...(remaining.length ? { groups: remaining } : {}) }
  }
  if (command.type === 'CreateLayer' || command.type === 'UpdateLayer' || command.type === 'DeleteLayer' || command.type === 'ReorderLayers' || command.type === 'AssignToLayer' || command.type === 'OrganizeLayers') {
    assertUnlocked(document, deck, [], ['content', 'style'])
    const layerCommand = command as Extract<EditorCommand, { type: 'CreateLayer' | 'UpdateLayer' | 'DeleteLayer' | 'ReorderLayers' | 'AssignToLayer' | 'OrganizeLayers' }>
    const getLayer = (id: StableId) => {
      const layer = deck.layers.find(value => value.id === id)
      if (!layer) throw new CommandRejection('entity-not-found', 'Layer does not exist')
      return layer
    }
    const explicitLock = (layer: MapLayer) => document.locks.some(lock => lock.target.kind === 'entity' && lock.target.deckId === deck.id && lock.target.entityKind === 'layer' && lock.target.entityId === layer.id)
    if (layerCommand.type === 'CreateLayer') {
      assertIdsAvailable(deck, [layerCommand.layerId])
      if (deck.layers.length >= MAX_EDITOR_LAYERS) throw new CommandRejection('invalid-target', `A deck can contain at most ${MAX_EDITOR_LAYERS} layers`)
      if (layerCommand.name.trim().length === 0 || layerCommand.name.length > 120) throw new CommandRejection('invalid-target', 'Layer name must contain 1–120 characters')
      if (![...CUSTOM_LAYER_ROLES, ...STANDARD_EDITOR_LAYERS.map(layer => layer.role)].some(role => role === layerCommand.role)) throw new CommandRejection('invalid-target', 'Unknown layer type')
      if (STANDARD_EDITOR_LAYERS.some(layer => layer.role === layerCommand.role) && deck.layers.some(layer => layer.role === layerCommand.role)) throw new CommandRejection('invalid-target', 'This standard layer already exists')
      ;(deck as { layers: MapDeck['layers'] }).layers = [...deck.layers, { id: layerCommand.layerId, role: layerCommand.role, name: layerCommand.name, visible: true, locked: false, opacity: 1, order: Math.max(-1, ...deck.layers.map(layer => layer.order)) + 1, elements: [] }]
    } else if (layerCommand.type === 'UpdateLayer') {
      const layer = getLayer(layerCommand.layerId)
      if (explicitLock(layer)) throw new CommandRejection('layer-locked', 'This layer has an explicit document lock')
      const patch = layerCommand.patch
      if (Object.keys(patch).some(key => !['name', 'visible', 'locked', 'opacity'].includes(key))) throw new CommandRejection('invalid-target', 'Unsupported layer property')
      if (patch.name !== undefined && (!patch.name.trim() || patch.name.length > 120)) throw new CommandRejection('invalid-target', 'Layer name must contain 1–120 characters')
      if (patch.opacity !== undefined && (!Number.isFinite(patch.opacity) || patch.opacity < 0 || patch.opacity > 1)) throw new CommandRejection('invalid-target', 'Opacity must be between 0 and 1')
      if (patch.visible !== undefined && typeof patch.visible !== 'boolean' || patch.locked !== undefined && typeof patch.locked !== 'boolean') throw new CommandRejection('invalid-target', 'Layer flags must be booleans')
      Object.assign(layer, patch)
    } else if (layerCommand.type === 'DeleteLayer') {
      const layer = getLayer(layerCommand.layerId)
      if (layer.locked || explicitLock(layer)) throw new CommandRejection('layer-locked', 'Unlock the layer before deleting it')
      if (deck.layers.length === 1) throw new CommandRejection('invalid-target', 'The last layer cannot be deleted')
      const inheritedObjects = [
        { kind: 'envelope', id: deck.facilityEnvelope.id }, ...deck.rooms.map(value => ({ kind: 'room', id: value.id })),
        ...deck.structuralVoids.map(value => ({ kind: 'structuralVoid', id: value.id })),
        ...deck.zonePolygons.map(value => ({ kind: 'zone', id: value.id })),
        ...deck.doors.map(value => ({ kind: 'door', id: value.id })), ...deck.junctions.map(value => ({ kind: 'junction', id: value.id })),
      ].some(entity => entityOwnerLayers(deck, entity.kind, entity.id).some(owner => owner.id === layer.id))
      if (layer.elements.length || inheritedObjects || layer.role === 'labels' && deck.rooms.length || document.annotations?.some(note => note.deckId === deck.id && note.layerId === layer.id) || document.props?.some(prop => prop.deckId === deck.id && prop.layerId === layer.id)) throw new CommandRejection('invalid-target', 'Move the objects out of this layer before deleting it')
      ;(deck as { layers: MapDeck['layers'] }).layers = deck.layers.filter(value => value.id !== layer.id)
    } else if (layerCommand.type === 'ReorderLayers') {
      if (layerCommand.layerIds.length !== deck.layers.length || new Set(layerCommand.layerIds).size !== deck.layers.length || layerCommand.layerIds.some(id => !deck.layers.some(layer => layer.id === id))) throw new CommandRejection('invalid-target', 'Reorder must contain every layer exactly once')
      if (deck.layers.some(explicitLock)) throw new CommandRejection('layer-locked', 'An explicit layer lock prevents reordering')
      layerCommand.layerIds.forEach((id, order) => Object.assign(getLayer(id), { order }))
    } else if (layerCommand.type === 'OrganizeLayers') {
      if (document.locks.length || deck.layers.some(layer => layer.locked)) throw new CommandRejection('layer-locked', 'Unlock the map before organizing layers')
      const oldProps = new Map((document.props ?? []).filter(prop=>prop.deckId===deck.id).map(prop=>[prop.id,prop]))
      const architecture = new Set(deck.layers.filter(layer=>layer.role==='architecture').map(layer=>layer.id))
      for (const prop of oldProps.values()) if (architecture.has(prop.layerId)) assertPropUnlocked(document,deck,prop,['geometry','content','style'])
      organizeDeckLayers(document, deck)
      replaceProps(document,(document.props ?? []).map(prop=>oldProps.has(prop.id) && oldProps.get(prop.id)!.layerId!==prop.layerId ? asManualProp(prop) : prop))
    } else {
      const target = getLayer(layerCommand.layerId)
      if (target.locked || explicitLock(target)) throw new CommandRejection('layer-locked', 'The target layer is locked')
      if (!layerCommand.entities.length || layerCommand.entities.length > 1000) throw new CommandRejection('invalid-target', 'Choose 1–1000 objects to move')
      const moving = new Set<string>()
      for (const entity of layerCommand.entities) {
        if (moving.has(entity.id)) throw new CommandRejection('invalid-target', 'Duplicate selected object')
        moving.add(entity.id)
        if (entity.kind === 'prop') {
          if (!isVectorLayer(target)) throw new CommandRejection('invalid-target','Objects require a vector layer')
          const prop = document.props?.find(value => value.deckId === deck.id && value.id === entity.id)
          if (!prop) throw new CommandRejection('entity-not-found','Object does not exist')
          assertPropUnlocked(document,deck,prop,['geometry','content','style'])
          replaceProps(document,document.props!.map(value => value.id === prop.id && value.layerId !== target.id ? asManualProp({...value,layerId:target.id}) : value))
          continue
        }
        if (entity.kind === 'annotation') {
          const note = document.annotations?.find(note => note.deckId === deck.id && note.id === entity.id)
          if (!note) throw new CommandRejection('entity-not-found', 'Annotation does not exist')
          assertAnnotationUnlocked(document, deck, note, ['geometry', 'content', 'style'])
          replaceAnnotations(document, document.annotations!.map(note => note.id === entity.id ? { ...note, layerId: target.id } : note))
          continue
        }
        if (!isVectorLayer(target)) throw new CommandRejection('invalid-target', 'Geometry requires a vector layer')
        const value = entity.kind === 'room' ? deck.rooms.find(room => room.id === entity.id) : entity.kind === 'route' ? deck.routes.find(route => route.id === entity.id) : entity.kind === 'door' ? deck.doors.find(door => door.id === entity.id) : undefined
        if (!value) throw new CommandRejection('entity-not-found', 'Selected object does not exist')
        if (deck.layers.filter(layer => layer.elements.some(element => element.kind === entity.kind && element.id === entity.id)).every(layer => layer.id === target.id) && target.elements.some(element => element.kind === entity.kind && element.id === entity.id)) continue
        const kind = entity.kind
        const ids = kind === 'room' ? [entity.id, ...(value as Room).ports.map(port => port.id)] : [entity.id]
        const entities = ids.map(id => ({ kind: id === entity.id ? kind : 'port' as const, id }))
        assertUnlocked(document, deck, entities, ['geometry', 'content', 'connections', 'routes', 'style'])
        removeLayerElements(deck, new Set(ids), true)
        for (const id of ids) addLayerElement(target, id === entity.id ? entity.kind : 'port', id)
        if (entity.kind === 'route') Object.assign(value, { layerId: target.id })
      }
    }
    return document
  }

  if (command.type === 'UpdateNotebook') {
    assertUnlocked(document, deck, [], ['content'])
    ;(document as { notebook?: EditorNotebook }).notebook = command.notebook
    return document
  }
  if (command.type === 'UpdateRoomNotes' || command.type === 'ClearRoomNotes') {
    const room = getRoom(deck, command.roomId)
    assertUnlocked(document, deck, [{ kind: 'room', id: room.id }], ['content'])
    const existing = document.roomNotes ?? []
    const matches = (note: EditorRoomNotes) => note.deckId === deck.id && note.roomId === room.id
    let rest = existing.filter(note => !matches(note))
    if (command.type === 'UpdateRoomNotes') {
      const next = { ...command.content, deckId: deck.id, roomId: room.id }
      rest = existing.some(matches) ? existing.map(note => matches(note) ? next : note) : [...existing, next]
    }
    if (rest.length) (document as { roomNotes?: readonly EditorRoomNotes[] }).roomNotes = rest
    else delete (document as { roomNotes?: readonly EditorRoomNotes[] }).roomNotes
    return document
  }

  if (command.type === 'FurnishRooms') {
    if (!Number.isInteger(command.seed) || command.seed < 0 || command.seed > 0xFFFFFFFF ||
      command.variant !== undefined && ![0,1,2].includes(command.variant) || !['fill','regenerate'].includes(command.mode)) {
      throw new CommandRejection('invalid-target', 'Choose an interior seed from 0 through 4294967295 and a supported variant')
    }
    stableId(command.idPrefix)
    const requested = new Set(command.roomIds)
    const roomIndex = new Map(deck.rooms.map(room=>[room.id,room]))
    const rooms = [...requested].map(id=>{
      const room = roomIndex.get(id)
      if (!room) throw new CommandRejection('entity-not-found','Room does not exist')
      return room
    })
    if (!rooms.length) return document
    let remainingWork = MAX_EDITOR_PROP_PLACEMENT_WORK - deck.rooms.length - (document.props?.length ?? 0) * (rooms.length+1)
    if (remainingWork < 0) throw new CommandRejection('invalid-target','Interior batch exceeds the interactive work budget')
    const layer = authoringLayer(document,deck,['props','architecture'],['geometry','content','style'])
    for (const room of rooms) assertUnlocked(document,deck,[{kind:'room',id:room.id}],['geometry','content','style'])
    // Preflight every replacement before any room changes, including locked objects
    // on custom layers. A reroll never evades their locks through a new layer.
    for (const prop of document.props ?? []) {
      if (command.mode === 'regenerate' && prop.deckId === deck.id && prop.origin === 'interior' && prop.roomId !== undefined && requested.has(prop.roomId)) {
        assertPropUnlocked(document,deck,prop,['geometry','content','style'])
      }
    }
    for (const [index,room] of rooms.entries()) {
      const previous = document.props ?? []
      const generated = previous.filter(prop=>prop.deckId===deck.id && prop.roomId===room.id && prop.origin==='interior')
      if (command.mode === 'fill' && generated.length) continue
      const generatedIds = new Set(generated.map(prop=>prop.id))
      const retained = previous.filter(prop=>!generatedIds.has(prop.id))
      const planningDocument = {...document,props:retained}
      const variant = command.variant ?? createRNG(`${command.seed}:${room.id}`).randomInt(0,2) as 0 | 1 | 2
      const result = planRoomFurnishing(planningDocument,deck.id,room.id,{seed:command.seed,variant,
        idPrefix:stableId(`${command.idPrefix}-${index}`),layerId:layer.id,maxWork:remainingWork})
      remainingWork -= result.workUsed
      if (remainingWork < 0) throw new CommandRejection('invalid-target','Interior batch exceeds the interactive work budget')
      if (result.status === 'furnished') replaceProps(document,[...retained,...result.props.map(prop=>({...prop,origin:'interior' as const}))])
    }
    return document
  }

  if (command.type === 'CreateProp') {
    const layer = authoringLayer(document,deck,['props','architecture'],['geometry','content'])
    const prop: EditorProp = asManualProp({...command.prop,deckId:deck.id,layerId:layer.id})
    assertPropUnlocked(document,deck,prop,['geometry','content'],true)
    replaceProps(document,[...document.props ?? [],prop]); return document
  }
  if (command.type === 'UpdateProp' || command.type === 'MoveProp' || command.type === 'DeleteProp' || command.type === 'SetPropLocked') {
    const prop = document.props?.find(value => value.deckId === deck.id && value.id === command.propId)
    if (!prop) throw new CommandRejection('entity-not-found','Object does not exist')
    assertPropUnlocked(document,deck,prop,command.type === 'MoveProp' ? ['geometry'] : ['geometry','content','style'],command.type === 'SetPropLocked')
    if (command.type === 'DeleteProp') replaceProps(document,document.props!.filter(value => value.id !== prop.id))
    else {
      let next: EditorProp
      if (command.type === 'SetPropLocked') next = {...prop,locked:command.locked}
      else if (command.type === 'MoveProp') { assertSafePoint(command.delta,'Object delta'); next = command.delta.x || command.delta.y ? asManualProp({...prop,position:{x:prop.position.x+command.delta.x,y:prop.position.y+command.delta.y}}) : prop }
      else {
        next = {...command.content,id:prop.id,deckId:prop.deckId,layerId:prop.layerId}
        const changed = (['templateId','name','width','height','rotation','visibility','roomId'] as const).some(key=>next[key]!==prop[key]) ||
          next.position.x !== prop.position.x || next.position.y !== prop.position.y || (next.locked ?? false) !== (prop.locked ?? false)
        next = changed ? asManualProp(next) : prop
        assertPropUnlocked(document,deck,next,['geometry','content','style'],true)
      }
      replaceProps(document,document.props!.map(value => value.id === prop.id ? next : value))
    }
    return document
  }

  if (command.type === 'CreateAnnotation') {
    const layer = authoringLayer(document, deck, command.type === 'CreateAnnotation' ? [command.annotation.visibility === 'gm' ? 'notes' : 'labels', 'architecture'] : ['rooms', 'architecture'], ['geometry', 'content'])
    const note: EditorAnnotation = { ...command.annotation, deckId: deck.id, layerId: layer.id }
    assertAnnotationUnlocked(document, deck, note, ['geometry', 'content'])
    replaceAnnotations(document, [...document.annotations ?? [], note])
    return document
  }
  if (command.type === 'UpdateAnnotation' || command.type === 'MoveAnnotation' || command.type === 'DeleteAnnotation') {
    const note = document.annotations?.find(note => note.deckId === deck.id && note.id === command.annotationId)
    if (!note) throw new CommandRejection('entity-not-found', 'Annotation does not exist')
    assertAnnotationUnlocked(document, deck, note, command.type === 'MoveAnnotation' ? ['geometry'] : ['geometry', 'content'])
    if (command.type === 'DeleteAnnotation') replaceAnnotations(document, document.annotations!.filter(value => value.id !== note.id))
    else {
      let next: EditorAnnotation
      if (command.type === 'MoveAnnotation') {
        assertSafePoint(command.delta, 'Annotation delta')
        next = { ...note, position: { x: note.position.x + command.delta.x, y: note.position.y + command.delta.y } }
      } else {
        next = { ...command.content, id: note.id, deckId: note.deckId, layerId: note.layerId }
        assertAnnotationUnlocked(document, deck, next, ['geometry', 'content'])
      }
      replaceAnnotations(document, document.annotations!.map(value => value.id === note.id ? next : value))
    }
    return document
  }

  if (command.type === 'CreateRoom') {
    if (command.geometry.kind !== 'rect') {
      throw new CommandRejection('unsupported-geometry', 'Only rectangular rooms can be created')
    }
    assertRectGeometry(command.geometry)
    assertNonBlank(command.name, 'Room name')
    assertNonBlank(command.roomType, 'Room type')
    assertIdsAvailable(deck, [command.roomId])
    assertRoomPlacement(deck, command.geometry)
    const layer = authoringLayer(document, deck, ['rooms', 'architecture'], ['geometry', 'content'])
    assertUnlocked(document, deck, [], ['geometry', 'content'])
    const room: Room = {
      id: command.roomId,
      type: command.roomType,
      name: command.name,
      geometry: { ...command.geometry },
      ports: [],
      exterior: false,
      tags: [],
    }
    ;(deck as { rooms: MapDeck['rooms'] }).rooms = [...deck.rooms, room]
    addLayerElement(layer, 'room', room.id)
    return document
  }

  if (command.type === 'DeleteAirlock') {
    getRoom(deck, command.roomId)
    const plan = airlockDeletionPlan(deck, command.roomId)
    // Work inside this command's private candidate: intermediate pressure chains
    // are intentionally incomplete until every hatch and the chamber are removed.
    let working = document
    for (const endpoint of plan.endpoints) working = applyCommand(working, {
      type: 'DetachRouteEndpoint', deckId: deck.id, ...endpoint,
    })
    const floor = getDeck(working, deck.id)
    ;(floor as { pressure: NonNullable<MapDeck['pressure']> }).pressure = {
      ...floor.pressure!, interlockGroups: floor.pressure!.interlockGroups.filter(group => !plan.groupIds.has(group.id)),
    }
    ;(floor as { doors: MapDeck['doors'] }).doors = floor.doors.map(door => {
      if (!plan.doorIds.has(door.id)) return door
      const { pressureRole: _role, interlockGroupId: _group, fromCompartmentId: _from, toCompartmentId: _to, ...ordinary } = door
      return { ...ordinary, pressureBoundary: false, exterior: false }
    })
    for (const doorId of plan.doorIds) working = applyCommand(working, { type: 'DeleteDoor', deckId: deck.id, doorId })
    working = applyCommand(working, { type: 'DeleteRoom', deckId: deck.id, roomId: command.roomId })
    const result = getDeck(working, deck.id), pressure = result.pressure!
    ;(result as { pressure: NonNullable<MapDeck['pressure']> }).pressure = {
      ...pressure, compartments: pressure.compartments.filter(compartment =>
        compartment.id === pressure.outsideCompartmentId || !plan.compartments.has(compartment.id) ||
        compartment.roomIds.length > 0 || result.doors.some(door =>
          door.fromCompartmentId === compartment.id || door.toCompartmentId === compartment.id)),
    }
    return working
  }

  if (command.type === 'DeleteRoom') {
    const room = getRoom(deck, command.roomId)
    const pinnedProps = document.props?.filter(prop => prop.deckId === deck.id && prop.roomId === room.id) ?? []
    for (const prop of pinnedProps) assertPropUnlocked(document,deck,prop,['geometry','content'])
    const pinnedNotes = document.annotations?.filter(note => note.deckId === deck.id && note.roomId === room.id) ?? []
    for (const note of pinnedNotes) assertAnnotationUnlocked(document, deck, note, ['geometry', 'content'])
    const doors = deck.doors.filter(door => door.roomId === room.id)
    assertPressureEntityCanBeDeleted(deck, new Set([room.id]), doors)
    const directlyAttached = deck.routes
      .filter(route => [route.startAnchor, route.endAnchor].some(anchor =>
        (anchor.kind === 'roomPort' || anchor.kind === 'door') && anchor.roomId === room.id
      ))
      .map(route => route.id)
    const routes = routeRemovalClosure(deck, directlyAttached)
    const removedRoutePorts = portsRemovedWithRoutes(deck, routes)
    const routeEntities = deck.routes
      .filter(route => routes.has(route.id))
      .flatMap(route => [
        { kind: 'route' as const, id: route.id },
        ...anchorEntity(deck, route.startAnchor),
        ...anchorEntity(deck, route.endAnchor),
      ])
    assertUnlocked(
      document,
      deck,
      [
        { kind: 'room', id: room.id },
        ...room.ports.map(port => ({ kind: 'port' as const, id: port.id })),
        ...doors.map(door => ({ kind: 'door' as const, id: door.id })),
        ...removedRoutePorts.map(port => ({ kind: 'port' as const, id: port.id })),
        ...routeEntities,
      ],
      ['geometry', 'content', 'connections', 'routes'],
    )
    replaceProps(document,(document.props ?? []).filter(prop => prop.deckId !== deck.id || prop.roomId !== room.id))
    replaceAnnotations(document, (document.annotations ?? []).filter(note => note.deckId !== deck.id || note.roomId !== room.id))
    const remainingRoomNotes = (document.roomNotes ?? []).filter(note => note.deckId !== deck.id || note.roomId !== room.id)
    if (remainingRoomNotes.length) (document as { roomNotes?: readonly EditorRoomNotes[] }).roomNotes = remainingRoomNotes
    else delete (document as { roomNotes?: readonly EditorRoomNotes[] }).roomNotes
    const removedIds = deleteRoutes(deck, routes)
    const doorIds = new Set(doors.map(door => door.id))
    for (const id of [room.id, ...room.ports.map(port => port.id), ...doorIds]) removedIds.add(id)
    ;(deck as { rooms: MapDeck['rooms'] }).rooms =
      deck.rooms.filter(candidate => candidate.id !== room.id)
    ;(deck as { doors: MapDeck['doors'] }).doors =
      deck.doors.filter(door => !doorIds.has(door.id))
    removePressureReferences(deck, new Set([room.id]), doorIds)
    removeLayerElements(deck, removedIds)
    return document
  }

  if (command.type === 'CreateRoute') {
    if (command.startRoomId === command.endRoomId) {
      throw new CommandRejection('invalid-target', 'A route must connect two different rooms')
    }
    assertPositiveSafeInteger(command.width, 'Route width')
    const startRoom = getRoom(deck, command.startRoomId)
    const endRoom = getRoom(deck, command.endRoomId)
    const [startSide, endSide] = startRoom.geometry.kind === 'rect' && endRoom.geometry.kind === 'rect' ? facingSides(startRoom,endRoom) : ['east','west'] as const
    const polygonLocation = (room: Room, other: Room) => {
      if (room.geometry.kind === 'rect' && other.geometry.kind === 'rect') return undefined
      const origin = roomGeometryOrigin(other.geometry)
      const targetBounds = roomFootprint(other.geometry).polygons.flatMap(p => p.outer)
      const target = {x: (origin.x+Math.max(...targetBounds.map(p=>p.x)))/2, y: (origin.y+Math.max(...targetBounds.map(p=>p.y)))/2}
      const candidates = roomWalls(room.geometry).filter(w => Math.abs(w.b.x-w.a.x)+Math.abs(w.b.y-w.a.y) > command.width).map(w => {
        const point = {x: Math.round((w.a.x+w.b.x)/2), y: Math.round((w.a.y+w.b.y)/2)}
        const normal = wallNormal[w.side]
        return {wall:w,point,facing:(target.x-point.x)*normal.x+(target.y-point.y)*normal.y,distance:Math.abs(target.x-point.x)+Math.abs(target.y-point.y)}
      }).sort((a,b)=>Number(b.facing>0)-Number(a.facing>0)||a.distance-b.distance)
      const chosen = candidates[0]
      if (!chosen) throw new CommandRejection('invalid-geometry','This room has no wall long enough for a corridor')
      return {side:chosen.wall.side,offset:wallOffset(chosen.wall,chosen.point),boundary:chosen.wall.boundary!}
    }
    const startLocation=polygonLocation(startRoom,endRoom), endLocation=polygonLocation(endRoom,startRoom)
    const startPortId = stableId(`${command.routeId}:start-port`)
    const endPortId = stableId(`${command.routeId}:end-port`)
    assertIdsAvailable(deck, [command.routeId, startPortId, endPortId])
    const layer = authoringLayer(document, deck, ['routes', 'architecture'], ['geometry', 'connections', 'routes'])
    assertUnlocked(
      document,
      deck,
      [
        { kind: 'room', id: startRoom.id },
        { kind: 'room', id: endRoom.id },
      ],
      ['geometry', 'connections', 'routes'],
    )
    const startPort: RoomPort = {
      id: startPortId,
      side: startSide,
      offset: startLocation?.offset ?? portOffsetAtMidpoint(startRoom, startSide),
      ...startLocation,
      mode: 'fixed',
      routeIds: [command.routeId],
    }
    const endPort: RoomPort = {
      id: endPortId,
      side: endSide,
      offset: endLocation?.offset ?? portOffsetAtMidpoint(endRoom, endSide),
      ...endLocation,
      mode: 'fixed',
      routeIds: [command.routeId],
    }
    ;(startRoom as { ports: Room['ports'] }).ports = [...startRoom.ports, startPort]
    ;(endRoom as { ports: Room['ports'] }).ports = [...endRoom.ports, endPort]
    const start = getRoomPortPosition(startRoom.geometry as RectRoomGeometry, startPort)
    const end = getRoomPortPosition(endRoom.geometry as RectRoomGeometry, endPort)
    assertSafePoint(start, 'Route start')
    assertSafePoint(end, 'Route end')
    const positions = start.x === end.x || start.y === end.y
      ? [start, end]
      : [start, { x: end.x, y: start.y }, end]
    const route: Route = {
      id: command.routeId,
      kind: 'corridor',
      layerId: layer.id,
      width: command.width,
      clearance: 0,
      startAnchor: { kind: 'roomPort', roomId: startRoom.id, portId: startPort.id },
      endAnchor: { kind: 'roomPort', roomId: endRoom.id, portId: endPort.id },
      path: routePathWithDerivedIds(command.routeId, positions),
      linkedRouteIds: [],
    }
    ;(deck as { routes: MapDeck['routes'] }).routes = [...deck.routes, route]
    rerouteOrReject(document, deck, route)
    const routedPositions = route.path.points.map(point => point.position)
    ;(route as { path: Route['path'] }).path =
      routePathWithDerivedIds(route.id, routedPositions)
    const originalIds = new Set(mapDeckStableIds({
      ...deck,
      routes: deck.routes.filter(candidate => candidate.id !== route.id),
      rooms: deck.rooms.map(room => ({
        ...room,
        ports: room.ports.filter(port => port.id !== startPort.id && port.id !== endPort.id),
      })),
    }))
    for (const id of [
      ...route.path.points.map(point => point.id),
      ...route.path.segmentIds,
    ]) {
      if (originalIds.has(id)) {
        throw new CommandRejection('invalid-target', `Derived route id ${id} already exists`)
      }
    }
    addLayerElement(layer, 'port', startPort.id)
    addLayerElement(layer, 'port', endPort.id)
    addLayerElement(layer, 'route', route.id)
    return document
  }

  if (command.type === 'DeleteJunction') {
    const junction = deck.junctions.find(value => value.id === command.junctionId)
    if (!junction) throw new CommandRejection('entity-not-found', `Junction ${command.junctionId} does not exist`)
    assertUnlocked(document, deck, [{ kind: 'junction', id: junction.id }], ['geometry', 'content', 'connections', 'routes', 'style'])
    if (junction.routeIds.length || deck.routes.some(route => [route.startAnchor, route.endAnchor].some(anchor => anchor.kind === 'junction' && anchor.junctionId === junction.id))) {
      throw new CommandRejection('invalid-target', 'Detach or delete attached corridors before deleting their junction')
    }
    ;(deck as { junctions: MapDeck['junctions'] }).junctions = deck.junctions.filter(value => value.id !== junction.id)
    removeLayerElements(deck, new Set([junction.id]))
    return document
  }

  if (command.type === 'DeleteRoute') {
    getRoute(deck, command.routeId)
    const routes = routeRemovalClosure(deck, [command.routeId])
    const removedRoutePorts = portsRemovedWithRoutes(deck, routes)
    const entities = [
      ...removedRoutePorts.map(port => ({ kind: 'port' as const, id: port.id })),
      ...deck.routes
      .filter(route => routes.has(route.id))
      .flatMap(route => [
        { kind: 'route' as const, id: route.id },
        ...anchorEntity(deck, route.startAnchor),
        ...anchorEntity(deck, route.endAnchor),
      ]),
    ]
    assertUnlocked(document, deck, entities, ['geometry', 'connections', 'routes'])
    deleteRoutes(deck, routes)
    return document
  }

  if (command.type === 'UpdateRouteWidth') {
    assertPositiveSafeInteger(command.width, 'Route width')
    const route = getRoute(deck, command.routeId)
    if (route.width === command.width) return document
    if (routeHasDependents(deck, route.id)) {
      throw new CommandRejection(
        'route-reconciliation-required',
        'Route width cannot change while another route is anchored to its path',
      )
    }
    assertUnlocked(
      document,
      deck,
      [
        { kind: 'route', id: route.id },
        ...anchorEntity(deck, route.startAnchor),
        ...anchorEntity(deck, route.endAnchor),
      ],
      ['geometry', 'connections', 'routes'],
    )
    ;(route as { width: number }).width = command.width
    rerouteOrReject(document, deck, route)
    return document
  }

  if (command.type === 'UpdateRoutePath') {
    const route = getRoute(deck, command.routeId)
    if (route.path.points.length === command.points.length
      && route.path.points.every((point, index) => pointEquals(point.position, command.points[index]))) {
      return document
    }
    const dependents = captureCorridorDependents(deck, route)
    validateManualRoutePath(document, deck, route, command.points)
    assertUnlocked(
      document,
      deck,
      [
        { kind: 'route', id: route.id },
        ...anchorEntity(deck, route.startAnchor),
        ...anchorEntity(deck, route.endAnchor),
      ],
      ['geometry', 'connections', 'routes'],
    )
    const oldPathIds = new Set<StableId>([
      ...route.path.points.map(point => point.id),
      ...route.path.segmentIds,
    ])
    const occupied = new Set(mapDeckStableIds(deck).filter(id => !oldPathIds.has(id)))
    const path = routePathWithDerivedIds(route.id, command.points, route)
    for (const id of [...path.points.map(point => point.id), ...path.segmentIds]) {
      if (occupied.has(id)) {
        throw new CommandRejection('invalid-target', `Derived route id ${id} already exists`)
      }
    }
    ;(route as { path: Route['path'] }).path = path
    remapCapturedCorridorDependents(document, deck, route, dependents)
    return document
  }

  if (command.type === 'CreateDoor') {
    const room = getRoom(deck, command.roomId)
    assertNonBlank(command.semantic, 'Door semantic')
    assertWallSide(command.side)
    assertPortOffset(command.offset)
    const portId = stableId(`${command.doorId}:port`)
    assertIdsAvailable(deck, [command.doorId, portId])
    const layer = authoringLayer(
      document,
      deck,
      ['routes', 'architecture'],
      ['geometry', 'content', 'connections'],
    )
    assertUnlocked(
      document,
      deck,
      [{ kind: 'room', id: room.id }],
      ['geometry', 'content', 'connections'],
    )
    const port: RoomPort = {
      id: portId,
      side: command.side,
      ...(command.boundary === undefined ? {} : { boundary: command.boundary }),
      offset: command.offset,
      mode: 'fixed',
      routeIds: [],
      doorId: command.doorId,
    }
    getRoomPortPosition(room.geometry, port)
    const door: Door = {
      id: command.doorId,
      roomId: room.id,
      portId,
      semantic: command.semantic,
      routeIds: [],
      pressureBoundary: false,
      exterior: false,
    }
    ;(room as { ports: Room['ports'] }).ports = [...room.ports, port]
    ;(deck as { doors: MapDeck['doors'] }).doors = [...deck.doors, door]
    addLayerElement(layer, 'port', port.id)
    addLayerElement(layer, 'door', door.id)
    return document
  }

  if (command.type === 'UpdateDoor') {
    const door = getDoor(deck, command.doorId)
    const room = getRoom(deck, door.roomId)
    const port = room.ports.find(candidate => candidate.id === door.portId)
    if (!port) throw new CommandRejection('invalid-target', 'Door port does not exist')
    assertNonBlank(command.semantic, 'Door semantic')
    const side = command.side ?? port.side
    const offset = command.offset ?? port.offset
    assertWallSide(side)
    assertPortOffset(offset)
    const contentChanged = door.semantic !== command.semantic
    const boundary = command.boundary ?? port.boundary
    const nextPort = {...port,side,offset,...boundary === undefined ? {} : {boundary}}
    getRoomPortPosition(room.geometry,nextPort)
    const geometryChanged = side !== port.side || offset !== port.offset || (boundary && polygonWallKey(boundary)) !== (port.boundary && polygonWallKey(port.boundary))
    if (!contentChanged && !geometryChanged) return document
    const scopes: LockScope[] = [
      ...(contentChanged ? ['content' as const] : []),
      ...(geometryChanged ? ['geometry' as const, 'connections' as const, 'routes' as const] : []),
    ]
    assertUnlocked(
      document,
      deck,
      [
        { kind: 'room', id: room.id },
        { kind: 'port', id: port.id },
        { kind: 'door', id: door.id },
        ...door.routeIds.map(id => ({ kind: 'route' as const, id })),
      ],
      scopes,
    )
    const originalDocument = structuredClone(document) as EditorDocument
    ;(deck as { doors: MapDeck['doors'] }).doors = deck.doors.map(candidate =>
      candidate.id === door.id ? { ...candidate, semantic: command.semantic } : candidate
    )
    ;(room as { ports: Room['ports'] }).ports = room.ports.map(candidate =>
      candidate.id === port.id ? nextPort : candidate
    )
    if (geometryChanged && door.routeIds.length > 0) {
      const rerouted = rerouteCanonicalRoomRoutes(originalDocument, deck, room.id)
      if (!rerouted.ok) {
        if (rerouted.code === 'route-no-path') {
          throw new CommandRejection(rerouted.code, rerouted.message, rerouted.context)
        }
        throw new CommandRejection(rerouted.code, rerouted.message)
      }
      return {
        ...document,
        decks: document.decks.map(candidate =>
          candidate.id === deck.id ? rerouted.deck : candidate
        ),
      }
    }
    return document
  }

  if (command.type === 'DeleteDoor') {
    const door = getDoor(deck, command.doorId)
    const room = getRoom(deck, door.roomId)
    const port = room.ports.find(candidate => candidate.id === door.portId)
    if (!port) throw new CommandRejection('invalid-target', 'Door port does not exist')
    assertPressureEntityCanBeDeleted(deck, new Set(), [door])
    assertUnlocked(
      document,
      deck,
      [
        { kind: 'room', id: room.id },
        { kind: 'port', id: port.id },
        { kind: 'door', id: door.id },
        ...door.routeIds.map(id => ({ kind: 'route' as const, id })),
      ],
      ['geometry', 'content', 'connections', 'routes'],
    )
    ;(deck as { routes: MapDeck['routes'] }).routes = deck.routes.map(route => ({
      ...route,
      startAnchor: route.startAnchor.kind === 'door'
        && route.startAnchor.doorId === door.id
        ? { kind: 'roomPort' as const, roomId: room.id, portId: port.id }
        : route.startAnchor,
      endAnchor: route.endAnchor.kind === 'door'
        && route.endAnchor.doorId === door.id
        ? { kind: 'roomPort' as const, roomId: room.id, portId: port.id }
        : route.endAnchor,
    }))
    ;(room as { ports: Room['ports'] }).ports = room.ports.map(candidate => {
      if (candidate.id !== port.id) return candidate
      const { doorId: _doorId, ...withoutDoor } = candidate
      return withoutDoor
    })
    ;(deck as { doors: MapDeck['doors'] }).doors =
      deck.doors.filter(candidate => candidate.id !== door.id)
    removePressureReferences(deck, new Set(), new Set([door.id]))
    removeLayerElements(deck, new Set([door.id]))
    return document
  }

  if (command.type === 'UpdateRoomDetails') {
    const room = getRoom(deck, command.roomId)
    if (!command.name.trim() || !command.roomType.trim()) {
      throw new CommandRejection('invalid-target', 'Room name and type must not be empty')
    }
    if (room.name === command.name && room.type === command.roomType) return document
    assertUnlocked(document, deck, [{ kind: 'room', id: room.id }], ['content'])
    return {
      ...document,
      decks: document.decks.map(value => value.id === deck.id ? {
        ...deck,
        rooms: deck.rooms.map(value => value.id === room.id
          ? { ...room, name: command.name, type: command.roomType }
          : value),
      } : value),
    }
  }
  if (command.type === 'UpdateRoomOutline') {
    const room = getRoom(deck, command.roomId), source = roomFootprint(room.geometry)
    const polygon = source.polygons[command.polygonIndex]
    if (!Number.isSafeInteger(command.polygonIndex) || !polygon ||
      command.holeIndex !== undefined && (!Number.isSafeInteger(command.holeIndex) || command.holeIndex < 0 || command.holeIndex > (polygon.holes ?? []).length || command.points === null && command.holeIndex === (polygon.holes ?? []).length) ||
      command.points === null && command.holeIndex === undefined) {
      throw new CommandRejection('invalid-target', 'Choose an existing room outline or courtyard')
    }
    assertUnlocked(document, deck, [{ kind: 'room', id: room.id }], ['geometry', 'routes'])
    try {
      if (command.points && command.points.length > 2048) throw new RangeError('This room outline is too complex for interactive editing')
      const holes = [...polygon.holes ?? []]
      if (command.holeIndex !== undefined) {
        if (command.points === null) holes.splice(command.holeIndex, 1)
        else holes[command.holeIndex] = command.points
      }
      const geometry = normalizeMultiPolygon({ polygons: source.polygons.map((value, index) => index === command.polygonIndex
        ? { outer: command.holeIndex === undefined ? command.points! : value.outer, holes } : value) })
      if (JSON.stringify(geometry) === JSON.stringify(source)) return document
      const routePoints = deck.routes.reduce((sum, route) => sum + route.path.points.length, 0)
      assertHullEditingBudget(source, [], routePoints)
      assertHullEditingBudget(geometry, [source], routePoints)
      validateHullTopology(geometry)
      const nextGeometry: RoomGeometry = { kind: 'polygon', geometry }
      assertRoomPlacement(deck, nextGeometry, room.id)
      const original = structuredClone(document), oldOrigin = roomGeometryOrigin(room.geometry), nextOrigin = roomGeometryOrigin(nextGeometry)
      const delta = { x: oldOrigin.x - nextOrigin.x, y: oldOrigin.y - nextOrigin.y }
      assertSafePoint(delta, 'Pinned content origin offset')
      let annotations = document.annotations, props = document.props
      // A contour edit changes walls, not the world positions of its contents.
      if (delta.x || delta.y) {
        const shifted = (position: IntPoint) => { const point = { x: position.x + delta.x, y: position.y + delta.y }; assertSafePoint(point, 'Pinned content position'); return point }
        annotations = document.annotations?.map(note => {
          if (note.deckId !== deck.id || note.roomId !== room.id) return note
          assertAnnotationUnlocked(document, deck, note, ['geometry'])
          return { ...note, position: shifted(note.position) }
        })
        props = document.props?.map(prop => {
          if (prop.deckId !== deck.id || prop.roomId !== room.id) return prop
          assertPropUnlocked(document, deck, prop, ['geometry'])
          return { ...prop, position: shifted(prop.position) }
        })
      }
      const ports = remapRoomPorts(room, nextGeometry, port => getRoomPortPosition(room.geometry,port))
      for (const port of ports) {
        const previous = room.ports.find(p => p.id === port.id)!
        if (!pointEquals(getRoomPortPosition(room.geometry,previous),getRoomPortPosition(nextGeometry,port))) {
          assertUnlocked(document,deck,[{kind:'room',id:room.id},{kind:'port',id:port.id},...port.doorId ? [{kind:'door' as const,id:port.doorId}] : [],...port.routeIds.map(id=>({kind:'route' as const,id}))],['geometry','connections','routes'])
        }
        if (port.doorId && deck.doors.find(d => d.id === port.doorId)?.exterior) {
          const point = getRoomPortPosition(nextGeometry,port)
          if (!deck.facilityEnvelope.geometry.polygons.some(p => classifyPointInRing(point,p.outer) === 'boundary')) throw new TypeError('Exterior hatches must stay on the outer hull wall')
        }
      }
      ;(room as { ports: Room['ports'] }).ports = ports
      ;(room as { geometry: RoomGeometry }).geometry = nextGeometry
      const rerouted = rerouteCanonicalRoomRoutes(original, deck, room.id)
      if (!rerouted.ok) {
        if (rerouted.code === 'route-no-path') throw new CommandRejection(rerouted.code, rerouted.message, rerouted.context)
        throw new CommandRejection(rerouted.code, rerouted.message)
      }
      return { ...document, annotations, props, decks: document.decks.map(value => value.id === deck.id ? rerouted.deck : value) }
    } catch (error) {
      if (error instanceof CommandRejection) throw error
      throw new CommandRejection('invalid-geometry', error instanceof Error ? error.message.replace(/\bHull\b/g, 'Room').replace(/\bhull\b/g, 'room') : 'Invalid room outline')
    }
  }
  if (command.type === 'DetachFacilityComposition') {
    assertUnlocked(document, deck, [{ kind: 'envelope', id: deck.facilityEnvelope.id }], ['geometry', 'hull'])
    return { ...document, facilityCompositions: document.facilityCompositions?.filter(value => value.deckId !== deck.id) }
  }
  if (command.type === 'UpdateHullOutline') {
    assertUnlocked(document, deck, [{ kind: 'envelope', id: deck.facilityEnvelope.id }], ['geometry', 'hull'])
    if (!Number.isSafeInteger(command.polygonIndex) || !deck.facilityEnvelope.geometry.polygons[command.polygonIndex]) throw new CommandRejection('invalid-target', 'Choose an existing hull component')
    try {
      const sourceGeometry = deck.facilityEnvelope.geometry
      if (command.points.length > 2048) throw new RangeError('This outline is too complex for interactive editing')
      const geometry = normalizeMultiPolygon({ polygons: sourceGeometry.polygons.map((polygon, index) => index === command.polygonIndex ? { ...polygon, outer: command.points } : polygon) })
      if (JSON.stringify(geometry) === JSON.stringify(sourceGeometry)) return document
      if (document.facilityCompositions?.some(value => value.deckId === deck.id)) {
        throw new CommandRejection('invalid-geometry', 'Detach the composition before reshaping this hull directly')
      }
      const roomGeometry = deck.rooms.map(room => room.geometry.kind === 'rect' ? rectangleHullGeometry(room.geometry.x, room.geometry.y, room.geometry.width, room.geometry.height) : room.geometry.geometry)
      const exteriorDoors = deck.doors.filter(value => value.exterior)
      assertHullEditingBudget(geometry, [...roomGeometry, ...deck.structuralVoids.map(value => value.geometry)], deck.routes.reduce((sum, route) => sum + route.path.points.length, 0), deck.junctions.length + exteriorDoors.length)
      validateHullTopology(geometry)
      for (let i = 0; i < roomGeometry.length; i++) if (!hullContainsGeometry(roomGeometry[i], geometry)) throw new TypeError(`The hull would cut through ${deck.rooms[i].name || 'a room'}`)
      for (const route of deck.routes) if (!routeInsideEnvelope(route, geometry)) throw new TypeError('The hull would cut through a corridor or its clearance')
      for (const junction of deck.junctions) if (!closedHullPoint(junction.position, geometry)) throw new TypeError('The hull would leave a junction outside playable space')
      for (const value of deck.structuralVoids) if (!hullContainsGeometry(value.geometry, outerMass(geometry))) throw new TypeError('The hull would cut through a structural void')
      const roomsById = new Map(deck.rooms.map(room => [room.id, room]))
      const portsById = new Map(deck.rooms.flatMap(room => room.ports.map(port => [port.id, port] as const)))
      for (const door of exteriorDoors) {
        const room = roomsById.get(door.roomId)!, port = portsById.get(door.portId)!
        const point = getRoomPortPosition(room.geometry, port)
        const vertical = port.side === 'east' || port.side === 'west'
        if (!geometry.polygons.some(polygon => polygon.outer.some((a, index) => {
          const b = polygon.outer[(index + 1) % polygon.outer.length]
          return (vertical ? a.x === b.x && a.x === point.x : a.y === b.y && a.y === point.y)
            && (vertical ? point.y >= Math.min(a.y, b.y) && point.y <= Math.max(a.y, b.y) : point.x >= Math.min(a.x, b.x) && point.x <= Math.max(a.x, b.x))
        }))) throw new TypeError('Keep exterior hatches on their existing outer hull wall. Extend a different edge.')
      }
      return { ...document, decks: document.decks.map(value => value.id === deck.id ? { ...deck, facilityEnvelope: { ...deck.facilityEnvelope, geometry } } : value) }
    } catch (error) {
      if (error instanceof CommandRejection) throw error
      throw new CommandRejection('invalid-geometry', error instanceof Error ? error.message : 'Invalid hull outline')
    }
  }
  if (command.type === 'DuplicateObjects') {
    if (!command.entities.length) return document
    let plan: ObjectCopyPlan
    try { plan = createObjectCopyPlan(document, deck, command.entities, command.idPrefix,[],{verticalAssembly:true}) }
    catch (error) { throw new CommandRejection('invalid-target', error instanceof Error ? error.message : 'Invalid copy selection') }
    assertUnlocked(document, deck, plan.sourceEntities, ['geometry', 'content', 'connections', 'routes', 'style'])
    for (const prop of plan.sourceProps) assertPropUnlocked(document,deck,prop,['geometry','content','style'])
    for (const note of plan.sourceAnnotations) assertAnnotationUnlocked(document, deck, note, ['geometry', 'content', 'style'])
    if (plan.rooms.some(room => !supportsRoomPorts(room))) throw new CommandRejection('unsupported-geometry', 'Polygon room ports require explicit wall placement support')
    if (command.delta) assertSafePoint(command.delta, 'Duplicate offset')
    const offsets = command.delta ? [command.delta] : duplicatePlacementOffsets(deck, plan)
    let lastError: CommandRejection | undefined
    const placementBudget=createGeometryWorkBudget()
    const assembly=plan.sourceEntities.some(entity=>entity.kind==='room' && verticalConnectionForRoom(document,deck.id,entity.id))
      ? captureEditorPresetFragment(document,deck.id,command.entities,command.idPrefix,'Duplicate assembly'):null
    if(assembly) for(const row of assembly.sourcePlans) {
      assertUnlocked(document,row.source,row.plan.sourceEntities,['geometry','content','connections','routes','style'])
      for(const prop of row.plan.sourceProps) assertPropUnlocked(document,row.source,prop,['geometry','content','style'])
      for(const note of row.plan.sourceAnnotations) assertAnnotationUnlocked(document,row.source,note,['geometry','content','style'])
    }
    for (const delta of offsets) {
      if (!delta.x && !delta.y) throw new CommandRejection('invalid-geometry', 'Duplicate offset must move the copy away from its source')
      try {
        if(assembly) {
          const insertion=preparePresetInsertion(document,deck,assembly.preset,command.idPrefix,{x:assembly.origin.x+delta.x,y:assembly.origin.y+delta.y})
          validatePresetPlacement(document,assembly.preset,insertion,placementBudget)
          return normalizeEditorDocument(insertion.candidate)
        }
        const candidate = appendObjectCopy(document, deck, plan, delta)
        validateCopiedPlacement(deck,candidate,plan,placementBudget)
        return normalizeEditorDocument(candidate)
      } catch (error) {
        if (!placementBudget.remaining) throw error
        if (error instanceof CommandRejection && error.code === 'invalid-geometry') { lastError = error; continue }
        if (error instanceof RangeError || error instanceof TypeError) { lastError = new CommandRejection('invalid-geometry', error.message); continue }
        throw error
      }
    }
    throw new CommandRejection('invalid-geometry', command.delta ? lastError?.message ?? 'Invalid copy placement'
      : 'No nearby placement found. Set an explicit duplicate offset or free space on the map.')
  }
  if (command.type === 'MoveObjects') {
    assertSafePoint(command.delta, 'Object move delta')
    const roomIds = [...new Set(command.roomIds)]
    const annotationIds = [...new Set(command.annotationIds)]
    const propIds = [...new Set(command.propIds ?? [])]
    const rooms = roomIds.map(id => getRoom(deck, id))
    const notes = annotationIds.map(id => {
      const note = document.annotations?.find(value => value.deckId === deck.id && value.id === id)
      if (!note) throw new CommandRejection('entity-not-found', 'Selected annotation does not exist')
      return note
    })
    const movingProps = (document.props ?? []).filter(prop => prop.deckId === deck.id && (propIds.includes(prop.id) || prop.roomId && roomIds.includes(prop.roomId)))
    if (propIds.some(id => !movingProps.some(prop => prop.id === id))) throw new CommandRejection('entity-not-found','Selected object does not exist')
    for (const prop of movingProps) assertPropUnlocked(document,deck,prop,['geometry'])
    const routeIds = [...new Set((command.connections ?? []).filter(value => value.kind === 'route').map(value => value.id))]
    const junctionIds = [...new Set((command.connections ?? []).filter(value => value.kind === 'junction').map(value => value.id))]
    const movingRoutes = routeIds.map(id => getRoute(deck,id))
    const movingJunctions = junctionIds.map(id => {
      const junction = deck.junctions.find(value => value.id === id)
      if (!junction) throw new CommandRejection('entity-not-found','Selected junction does not exist')
      return junction
    })
    for (const connection of command.connections ?? []) if (connection.kind === 'door') {
      if (!deck.doors.some(door => door.id === connection.id && roomIds.includes(door.roomId))) throw new CommandRejection('invalid-target','Select the owning room to move a door, or edit its wall position in Door Properties')
    }
    if ((!command.delta.x && !command.delta.y) || (!rooms.length && !notes.length && !movingProps.length && !movingRoutes.length && !movingJunctions.length)) return document
    assertUnlocked(document,deck,[...movingRoutes.map(route=>({kind:'route' as const,id:route.id})),...movingJunctions.map(junction=>({kind:'junction' as const,id:junction.id}))],['geometry','routes'])
    for (const route of movingRoutes) if (route.path.points.slice(1,-1).some(point=>point.locked)) throw new CommandRejection('path-point-locked','A selected corridor contains a locked interior point')
    for (const room of rooms) {
      if (!supportsRoomPorts(room)) throw new CommandRejection('unsupported-geometry', 'Polygon room ports require explicit wall placement support')
      assertUnlocked(document, deck, [
        { kind: 'room', id: room.id },
        ...room.ports.map(port => ({ kind: 'port' as const, id: port.id })),
        ...deck.doors.filter(door => door.roomId === room.id).map(door => ({ kind: 'door' as const, id: door.id })),
      ], ['geometry', 'routes'])
    }
    for (const note of document.annotations ?? []) {
      if (note.deckId === deck.id && (annotationIds.includes(note.id) || (note.roomId && roomIds.includes(note.roomId)))) {
        assertAnnotationUnlocked(document, deck, note, ['geometry'])
      }
    }
    const originalDocument = structuredClone(document) as EditorDocument
    // All rooms take their final positions before overlap checks or routing.
    const placementBudget=createGeometryWorkBudget()
    for (const room of rooms) (room as {geometry:RoomGeometry}).geometry=translateRoomGeometry(room.geometry,command.delta)
    for (const room of rooms) assertRoomPlacement(deck,room.geometry,room.id,placementBudget)
    const shift = (point: IntPoint) => {const position={x:point.x+command.delta.x,y:point.y+command.delta.y};assertSafePoint(position,'Moved connection position');return position}
    for (const junction of movingJunctions) {
      const position=shift(junction.position)
      if (!closedHullPoint(position,deck.facilityEnvelope.geometry) || deck.structuralVoids.some(item=>!item.traversable && closedHullPoint(position,item.geometry))) throw new CommandRejection('invalid-geometry','Moved junction lies outside the hull or in a solid structural void')
      ;(junction as {position:IntPoint}).position=position
    }
    for (const route of movingRoutes) {
      for (const endpoint of ['start','end'] as const) {
        const anchor=endpointAnchor(route,endpoint)
        if(anchor.kind==='free')setEndpointAnchor(route,endpoint,{kind:'free',position:shift(anchor.position)})
      }
      ;(route as {path:Route['path']}).path={...route.path,points:route.path.points.map(point=>({...point,position:shift(point.position)}))}
    }
    // Validate rigid translations before search, which must not disguise a blocked move.
    for (const route of movingRoutes) if(pointEquals(endpointPoint(route,'start'),anchorPosition(deck,route.id,route.startAnchor)) && pointEquals(endpointPoint(route,'end'),anchorPosition(deck,route.id,route.endAnchor))) {
      validateManualRoutePath(originalDocument,deck,route,route.path.points.map(point=>point.position))
    }

    replaceProps(document,(document.props ?? []).map(prop => prop.deckId !== deck.id || !propIds.includes(prop.id) || prop.roomId && roomIds.includes(prop.roomId) || !command.delta.x && !command.delta.y ? prop : asManualProp({...prop,position:{x:prop.position.x+command.delta.x,y:prop.position.y+command.delta.y}})))
    replaceAnnotations(document, (document.annotations ?? []).map(note => {
      if (!annotationIds.includes(note.id) || (note.roomId && roomIds.includes(note.roomId))) return note
      const position = { x: note.position.x + command.delta.x, y: note.position.y + command.delta.y }
      assertSafePoint(position, 'Moved annotation position')
      return { ...note, position }
    }))
    if (!rooms.length && !movingRoutes.length && !movingJunctions.length) return document
    if (!movingRoutes.length && !movingJunctions.length && rooms.some(room => usesLegacySubLatticeRoomReconciliation(deck, room.id))) {
      const changed = reconcileRoomRoutes(originalDocument, deck, roomIds)
      for (const room of rooms) if (room.geometry.kind === 'polygon' && deck.routes.some(route => routeIntersectsRoom(route, room))) {
        throw new CommandRejection('route-reconciliation-required', 'Polygon room obstructs a legacy corridor; move it away from the corridor')
      }
      assertUnlocked(originalDocument, deck, [...changed].map(id => ({ kind: 'route' as const, id })), ['geometry', 'routes'])
      return document
    }
    const result = rerouteCanonicalObjectRoutes(originalDocument, deck, {roomIds,routeIds,junctionIds})
    if (!result.ok) {
      if (result.code === 'route-no-path') throw new CommandRejection(result.code, result.message, result.context)
      throw new CommandRejection(result.code, result.message)
    }
    return { ...document, decks: document.decks.map(value => value.id === deck.id ? result.deck : value) }
  }
  if (command.type === 'MoveRoom' || command.type === 'ResizeRoom') {
    const room = getRoom(deck, command.roomId)
    for (const prop of document.props ?? []) if (prop.deckId === deck.id && prop.roomId === room.id) assertPropUnlocked(document,deck,prop,['geometry'])
    for (const note of document.annotations ?? []) {
      if (note.deckId === deck.id && note.roomId === room.id) assertAnnotationUnlocked(document, deck, note, ['geometry'])
    }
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
    const candidateGeometry = command.type==='ResizeRoom'?command.geometry:translateRoomGeometry(room.geometry,command.delta)
    if(!supportsRoomPorts(room)) throw new CommandRejection('unsupported-geometry','Polygon room ports require explicit wall placement support')
    assertRoomPlacement(deck,candidateGeometry,room.id)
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
    const originalDocument = structuredClone(document) as EditorDocument
    const useLegacyRoomReconciliation = room.geometry.kind === 'rect'
      && usesLegacySubLatticeRoomReconciliation(deck, room.id)
    if (command.type === 'ResizeRoom') {
      const previousGeometry = room.geometry as RectRoomGeometry
      ;(room as { geometry: RectRoomGeometry }).geometry = command.geometry
      ;(room as { ports: Room['ports'] }).ports = room.ports.map(port => {
        const offset = resizedRoomPortOffset(port, previousGeometry, command.geometry)
        return offset === port.offset ? port : { ...port, offset }
      })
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

  if (command.preservePath && !pointEquals(position, endpointPoint(route, command.endpoint))) {
    throw new CommandRejection('invalid-geometry', 'A preserved corridor endpoint cannot move')
  }
  const dependents = captureCorridorDependents(deck, route)
  setEndpointAnchor(route, command.endpoint, newAnchor)
  updateReciprocal(deck, route.id, oldAnchor, false)
  updateReciprocal(deck, route.id, newAnchor, true)
  setEndpointPosition(route, command.endpoint, position)
  if (command.preservePath) {
    validateManualRoutePath(document, deck, route, route.path.points.map(point => point.position), true)
    return document
  }
  if (!usesLegacySubLatticeGeometry(deck)) {
    rerouteOrReject(document, deck, route)
    remapCapturedCorridorDependents(document, deck, route, dependents)
    return document
  }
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
  base: EditorDocument,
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
      const beforeCommand=candidate
      candidate = applyCommand(
        structuredClone(candidate) as MutableDocument,
        transaction.commands[index]
      ) as MutableDocument
      if (['DeleteRoom', 'DeleteAirlock', 'DeleteRoute', 'DeleteJunction', 'DeleteDoor', 'DeleteAnnotation', 'DeleteProp', 'FurnishRooms'].includes(transaction.commands[index].type)) candidate = pruneEditorGroups(candidate) as MutableDocument
      candidate = normalizeEditorDocument(candidate) as MutableDocument
      const command = transaction.commands[index]
      if (command.type === 'ApplyGeneratedMap' || command.type==='CreateVerticalConnection' || command.type==='ExtendVerticalConnection') {
        for (const deck of candidate.decks) validatePlacedProps(candidate, deck.id)
      } else if ('deckId' in command && (command.type === 'CreateProp' || command.type === 'UpdateProp' || command.type === 'MoveProp')) {
        validatePlacedProps(candidate,command.deckId,new Set([command.type === 'CreateProp' ? command.prop.id : command.propId]))
      } else if ('deckId' in command && !['CreateDeck','UpdateDeckDetails','ReorderDeck','DeleteDeck','CreateGroup','RenameGroup','Ungroup','CreateAnnotation','UpdateAnnotation','MoveAnnotation','DeleteAnnotation','UpdateRoomNotes','ClearRoomNotes','UpdateNotebook','UpdateRoomDetails','CreateLayer','UpdateLayer','DeleteLayer','ReorderLayers','AssignToLayer','OrganizeLayers','DeleteProp','SetPropLocked'].includes(command.type)) {
        validatePlacedProps(candidate,command.deckId)
      }
      if(command.type==='MoveRoom' || command.type==='ResizeRoom' || command.type==='MoveObjects') {
        const ids=command.type==='MoveObjects'?command.roomIds:[command.roomId]
        const otherDecks=new Set((beforeCommand.verticalConnections??[]).filter(connection=>connection.stops.some(stop=>stop.deckId===command.deckId && ids.includes(stop.roomId))).flatMap(connection=>connection.stops.map(stop=>stop.deckId)).filter(id=>id!==command.deckId))
        for(const deckId of otherDecks) validatePlacedProps(candidate,deckId)
      }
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
