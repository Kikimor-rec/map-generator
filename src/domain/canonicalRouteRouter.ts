import { pointInPolygonGeometry } from '../geometry/rasterize'
import type { IntPoint, MultiPolygon, Polygon, Ring } from '../geometry/types'
import type {
  MapDeck,
  MapDocumentV2,
  MapLayer,
  MapLock,
  OrthogonalPath,
  RectRoomGeometry,
  Room,
  Route,
  RouteAnchor,
  StableId,
  StructuralVoid,
  WallSide,
} from './mapDocumentV2'
import { getRoomPortPosition, mapDeckStableIds, stableId } from './mapDocumentV2'
import { normalizedDocumentHash } from './documentFingerprint'
import { createMapDependencyIndex } from './mapDependencyIndex'
import {
  compareCanonicalRouteQueuePriorities,
  compareCanonicalRouteSearchPriorities,
  type CanonicalRouteDirectionTrace,
  type CanonicalRouteQueuePriority,
} from './canonicalRouteSearchPriority'

export const CANONICAL_ROUTE_LATTICE_UNITS = 512 as const

// Keep synchronous previews bounded; corpus and benchmark evidence is recorded in the roadmap.
const CANONICAL_ROUTE_MAX_EXPANSIONS = 4096

export type RouteNoPathReason =
  | 'blocked-stub'
  | 'outside-envelope'
  | 'structural-void'
  | 'obstacle'

export type RouteRepairHint = 'cancel' | 'move-room'

export interface RouteNoPathContext {
  readonly deckId: StableId
  readonly routeId: StableId
  readonly span: { readonly start: IntPoint; readonly end: IntPoint }
  readonly reason: RouteNoPathReason
  readonly blockerEntityIds: readonly StableId[]
  readonly repairHints: readonly RouteRepairHint[]
}

export interface CanonicalRoutingGeometryCache {
  readonly size: number
  get(documentHash: string, deck: MapDeck): CanonicalRoutingStaticGeometry
}

export interface CanonicalRoutingStaticGeometry {
  readonly deckId: StableId
  readonly envelope: MultiPolygon
  readonly blockingVoids: readonly StructuralVoid[]
  readonly rooms: readonly Room[]
  readonly lockedRouteIds: readonly StableId[]
}

export function createCanonicalRoutingGeometryCache(
  maxEntries = 8,
): CanonicalRoutingGeometryCache {
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) {
    throw new RangeError('Canonical routing cache capacity must be a positive safe integer')
  }

  const entries = new Map<string, {
    readonly sourceDeckSignature: string
    readonly geometry: CanonicalRoutingStaticGeometry
  }>()
  const sourceDeckSignatures = new WeakMap<MapDeck, string>()
  return {
    get size() {
      return entries.size
    },
    get(documentHash, deck) {
      const key = `${documentHash}\u0000${deck.id}`
      let sourceDeckSignature = sourceDeckSignatures.get(deck)
      if (sourceDeckSignature === undefined) {
        sourceDeckSignature = JSON.stringify(deck)
        sourceDeckSignatures.set(deck, sourceDeckSignature)
      }
      const existing = entries.get(key)
      if (existing?.sourceDeckSignature === sourceDeckSignature) return existing.geometry

      const lockedRouteIds = deck.routes
        .filter(route => deck.layers.some(layer => layer.id === route.layerId && layer.locked))
        .map(route => route.id)
        .sort()
      const geometry: CanonicalRoutingStaticGeometry = Object.freeze({
        deckId: deck.id,
        envelope: deck.facilityEnvelope.geometry,
        blockingVoids: Object.freeze(deck.structuralVoids.filter(item => !item.traversable)),
        rooms: deck.rooms,
        lockedRouteIds: Object.freeze(lockedRouteIds),
      })
      entries.set(key, { sourceDeckSignature, geometry })
      if (entries.size > maxEntries) entries.delete(entries.keys().next().value!)
      return geometry
    },
  }
}

const defaultCanonicalRoutingGeometryCache = createCanonicalRoutingGeometryCache(8)

export function projectToHalfCell(value: number): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError('Canonical routing coordinates must be safe integers')
  }
  const lattice = BigInt(CANONICAL_ROUTE_LATTICE_UNITS)
  let lowerMultiple = BigInt(value) / lattice
  let remainder = BigInt(value) % lattice
  if (remainder < 0n) {
    lowerMultiple -= 1n
    remainder += lattice
  }
  const projected = (remainder <= lattice / 2n ? lowerMultiple : lowerMultiple + 1n) * lattice
  if (projected > BigInt(Number.MAX_SAFE_INTEGER) || projected < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError('Projected canonical routing coordinate exceeds safe integer range')
  }
  return Number(projected)
}

export interface TerminalConnectorInput {
  readonly terminal: IntPoint
  readonly wallSide?: WallSide
  readonly safetyPadding: number
  readonly roomGeometry?: RectRoomGeometry
}

const wallNormals: Readonly<Record<WallSide, IntPoint>> = {
  north: { x: 0, y: -1 },
  east: { x: 1, y: 0 },
  south: { x: 0, y: 1 },
  west: { x: -1, y: 0 },
}

function samePoint(left: IntPoint, right: IntPoint): boolean {
  return left.x === right.x && left.y === right.y
}

function pointDistance(left: IntPoint, right: IntPoint): bigint {
  const dx = BigInt(right.x) - BigInt(left.x)
  const dy = BigInt(right.y) - BigInt(left.y)
  return (dx < 0n ? -dx : dx) + (dy < 0n ? -dy : dy)
}

function pathLength(points: readonly IntPoint[]): bigint {
  let length = 0n
  for (let index = 1; index < points.length; index += 1) {
    length += pointDistance(points[index - 1], points[index])
  }
  return length
}

function comparePaths(left: readonly IntPoint[], right: readonly IntPoint[]): number {
  const leftLength = pathLength(left)
  const rightLength = pathLength(right)
  if (leftLength !== rightLength) return leftLength < rightLength ? -1 : 1
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    if (left[index].x !== right[index].x) return left[index].x < right[index].x ? -1 : 1
    if (left[index].y !== right[index].y) return left[index].y < right[index].y ? -1 : 1
  }
  return left.length - right.length
}

function safeAdd(left: number, right: number, label: string): number {
  if (!Number.isSafeInteger(left) || !Number.isSafeInteger(right)) {
    throw new RangeError(`${label} operands must be safe integers`)
  }
  const result = BigInt(left) + BigInt(right)
  if (result > BigInt(Number.MAX_SAFE_INTEGER) || result < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError(`${label} exceeds safe integer range`)
  }
  return Number(result)
}

function appendDistinct(points: IntPoint[], point: IntPoint): void {
  if (!samePoint(points[points.length - 1], point)) points.push(point)
}

function wallTerminalIsCornerSafe(input: TerminalConnectorInput): boolean {
  if (input.wallSide === undefined || input.roomGeometry === undefined) return true
  const room = input.roomGeometry
  const tangential = input.wallSide === 'north' || input.wallSide === 'south'
    ? input.terminal.x
    : input.terminal.y
  const minimum = input.wallSide === 'north' || input.wallSide === 'south' ? room.x : room.y
  const maximum = safeAdd(minimum, (
    input.wallSide === 'north' || input.wallSide === 'south' ? room.width : room.height
  ), 'Room wall extent')
  const padding = BigInt(input.safetyPadding)
  return BigInt(tangential) - BigInt(minimum) >= padding
    && BigInt(maximum) - BigInt(tangential) >= padding
}

export function terminalConnectorCandidates(
  input: TerminalConnectorInput,
  segmentIsTraversable: (start: IntPoint, end: IntPoint) => boolean,
): readonly (readonly IntPoint[])[] {
  if (!Number.isSafeInteger(input.safetyPadding) || input.safetyPadding < 0) {
    throw new RangeError('Terminal connector safety padding must be a non-negative integer')
  }
  assertSafePoint(input.terminal, 'Terminal connector terminal')
  if (!wallTerminalIsCornerSafe(input)) return []

  const prefix: IntPoint[] = [input.terminal]
  let projectionStart = input.terminal
  if (input.wallSide !== undefined) {
    const normal = wallNormals[input.wallSide]
    projectionStart = {
      x: safeAdd(
        input.terminal.x,
        normal.x * CANONICAL_ROUTE_LATTICE_UNITS,
        'Terminal connector x coordinate',
      ),
      y: safeAdd(
        input.terminal.y,
        normal.y * CANONICAL_ROUTE_LATTICE_UNITS,
        'Terminal connector y coordinate',
      ),
    }
    if (!segmentIsTraversable(input.terminal, projectionStart)) return []
    prefix.push(projectionStart)
  }

  const target = {
    x: projectToHalfCell(projectionStart.x),
    y: projectToHalfCell(projectionStart.y),
  }
  const bends = [
    { x: target.x, y: projectionStart.y },
    { x: projectionStart.x, y: target.y },
  ]
  const candidates: IntPoint[][] = []

  for (const bend of bends) {
    const path = [...prefix]
    appendDistinct(path, bend)
    appendDistinct(path, target)
    let valid = true
    for (let index = 1; index < path.length; index += 1) {
      if (!segmentIsTraversable(path[index - 1], path[index])) {
        valid = false
        break
      }
    }
    if (valid && !candidates.some(candidate =>
      candidate.length === path.length && candidate.every((point, index) => samePoint(point, path[index]))
    )) candidates.push(path)
  }

  return candidates.sort(comparePaths)
}

export function routeSafetyPadding(route: Pick<Route, 'width' | 'clearance'>): number {
  if (!Number.isSafeInteger(route.width) || route.width <= 0
    || !Number.isFinite(route.clearance) || route.clearance < 0) {
    throw new RangeError('Route width and clearance must be safe non-negative geometry values')
  }
  const halfWidth = route.width / 2
  if (halfWidth > Number.MAX_SAFE_INTEGER - route.clearance) {
    throw new RangeError('Route safety padding exceeds safe integer range')
  }
  const padding = Math.ceil(halfWidth + route.clearance)
  if (!Number.isSafeInteger(padding)) {
    throw new RangeError('Route safety padding exceeds safe integer range')
  }
  return padding
}

export interface RoutePortal {
  readonly roomId: StableId
  readonly terminal: IntPoint
  readonly wallSide: WallSide
}

export interface RouteSegmentTraversabilityInput {
  readonly geometry: CanonicalRoutingStaticGeometry
  readonly route: Route
  readonly portal?: RoutePortal
  readonly deckRoutes: readonly Route[]
  readonly deckLayers: readonly MapLayer[]
  readonly documentLocks?: readonly MapLock[]
}

interface RouteSegmentBlockage {
  readonly reason: 'outside-envelope' | 'structural-void' | 'obstacle'
  readonly blockerEntityIds: readonly StableId[]
}

function roomPolygon(room: Room): MultiPolygon {
  if (room.geometry.kind === 'polygon') return room.geometry.geometry
  const { x, y, width, height } = room.geometry
  const maxX = safeAdd(x, width, `Room ${room.id} x extent`)
  const maxY = safeAdd(y, height, `Room ${room.id} y extent`)
  return {
    polygons: [{
      outer: [
        { x, y },
        { x: maxX, y },
        { x: maxX, y: maxY },
        { x, y: maxY },
        { x, y },
      ],
      holes: [],
    }],
  }
}

function assertSafePoint(point: IntPoint, label: string): void {
  if (!Number.isSafeInteger(point.x) || !Number.isSafeInteger(point.y)) {
    throw new RangeError(`${label} must use safe integer coordinates`)
  }
}

function orientation(a: IntPoint, b: IntPoint, c: IntPoint): bigint {
  return (BigInt(b.x) - BigInt(a.x)) * (BigInt(c.y) - BigInt(a.y))
    - (BigInt(b.y) - BigInt(a.y)) * (BigInt(c.x) - BigInt(a.x))
}

function pointOnSegment(start: IntPoint, point: IntPoint, end: IntPoint): boolean {
  return orientation(start, point, end) === 0n
    && point.x >= Math.min(start.x, end.x)
    && point.x <= Math.max(start.x, end.x)
    && point.y >= Math.min(start.y, end.y)
    && point.y <= Math.max(start.y, end.y)
}

function segmentsIntersect(a: IntPoint, b: IntPoint, c: IntPoint, d: IntPoint): boolean {
  const first = orientation(a, b, c)
  const second = orientation(a, b, d)
  const third = orientation(c, d, a)
  const fourth = orientation(c, d, b)
  if ((first > 0n) !== (second > 0n) && (third > 0n) !== (fourth > 0n)
    && first !== 0n && second !== 0n && third !== 0n && fourth !== 0n) return true
  if (first === 0n && pointOnSegment(a, c, b)) return true
  if (second === 0n && pointOnSegment(a, d, b)) return true
  if (third === 0n && pointOnSegment(c, a, d)) return true
  return fourth === 0n && pointOnSegment(c, b, d)
}

function compareSquared(left: bigint, right: bigint, inclusive: boolean): boolean {
  return inclusive ? left <= right : left < right
}

function pointWithinSegmentDistance(
  point: IntPoint,
  start: IntPoint,
  end: IntPoint,
  padding: number,
  inclusive: boolean,
): boolean {
  const dx = BigInt(end.x) - BigInt(start.x)
  const dy = BigInt(end.y) - BigInt(start.y)
  const px = BigInt(point.x) - BigInt(start.x)
  const py = BigInt(point.y) - BigInt(start.y)
  const lengthSquared = dx * dx + dy * dy
  const paddingSquared = BigInt(padding) * BigInt(padding)
  if (lengthSquared === 0n) {
    return compareSquared(px * px + py * py, paddingSquared, inclusive)
  }
  const projection = px * dx + py * dy
  if (projection <= 0n) {
    return compareSquared(px * px + py * py, paddingSquared, inclusive)
  }
  if (projection >= lengthSquared) {
    const ex = BigInt(point.x) - BigInt(end.x)
    const ey = BigInt(point.y) - BigInt(end.y)
    return compareSquared(ex * ex + ey * ey, paddingSquared, inclusive)
  }
  const cross = px * dy - py * dx
  return compareSquared(cross * cross, paddingSquared * lengthSquared, inclusive)
}

function segmentsWithinDistance(
  a: IntPoint,
  b: IntPoint,
  c: IntPoint,
  d: IntPoint,
  padding: number,
  inclusive: boolean,
): boolean {
  if (segmentsIntersect(a, b, c, d)) return inclusive || padding > 0
  return pointWithinSegmentDistance(a, c, d, padding, inclusive)
    || pointWithinSegmentDistance(b, c, d, padding, inclusive)
    || pointWithinSegmentDistance(c, a, b, padding, inclusive)
    || pointWithinSegmentDistance(d, a, b, padding, inclusive)
}

function rings(geometry: MultiPolygon): readonly Ring[] {
  return geometry.polygons.flatMap(polygon => [polygon.outer, ...(polygon.holes ?? [])])
}

function boundaryWithinDistance(
  start: IntPoint,
  end: IntPoint,
  padding: number,
  geometry: MultiPolygon,
  inclusive: boolean,
): boolean {
  for (const ring of rings(geometry)) {
    for (let index = 0; index < ring.length; index += 1) {
      if (segmentsWithinDistance(
        start,
        end,
        ring[index],
        ring[(index + 1) % ring.length],
        padding,
        inclusive,
      )) return true
    }
  }
  return false
}

type ExactPointLocation = 'inside' | 'outside' | 'boundary'

function classifyPointInRingExact(point: IntPoint, ring: Ring): ExactPointLocation {
  let inside = false
  for (let index = 0; index < ring.length; index += 1) {
    const start = ring[index]
    const end = ring[(index + 1) % ring.length]
    if (pointOnSegment(start, point, end)) return 'boundary'
    if ((start.y > point.y) === (end.y > point.y)) continue
    const dy = BigInt(end.y) - BigInt(start.y)
    const left = (BigInt(point.x) - BigInt(start.x)) * dy
    const right = (BigInt(point.y) - BigInt(start.y))
      * (BigInt(end.x) - BigInt(start.x))
    if (dy > 0n ? left < right : left > right) inside = !inside
  }
  return inside ? 'inside' : 'outside'
}

function pointInPolygonExact(point: IntPoint, polygon: Polygon): boolean {
  if (classifyPointInRingExact(point, polygon.outer) === 'outside') return false
  return !(polygon.holes ?? []).some(
    hole => classifyPointInRingExact(point, hole) !== 'outside',
  )
}

function pointInGeometryExact(point: IntPoint, geometry: MultiPolygon): boolean {
  return geometry.polygons.some(polygon => pointInPolygonExact(point, polygon))
}

const NUMBER_GEOMETRY_HEADROOM = 33_554_431

function pointInGeometry(point: IntPoint, geometry: MultiPolygon): boolean {
  const numberArithmeticIsSafe = Math.abs(point.x) <= NUMBER_GEOMETRY_HEADROOM
    && Math.abs(point.y) <= NUMBER_GEOMETRY_HEADROOM
    && rings(geometry).every(ring => ring.every(candidate =>
      Math.abs(candidate.x) <= NUMBER_GEOMETRY_HEADROOM
        && Math.abs(candidate.y) <= NUMBER_GEOMETRY_HEADROOM
    ))
  return numberArithmeticIsSafe
    ? pointInPolygonGeometry(point, geometry)
    : pointInGeometryExact(point, geometry)
}

function capsuleIntersectsGeometry(
  start: IntPoint,
  end: IntPoint,
  padding: number,
  geometry: MultiPolygon,
): boolean {
  return pointInGeometry(start, geometry)
    || pointInGeometry(end, geometry)
    || boundaryWithinDistance(start, end, padding, geometry, true)
}

function capsuleInsideGeometry(
  start: IntPoint,
  end: IntPoint,
  padding: number,
  geometry: MultiPolygon,
): boolean {
  return pointInGeometry(start, geometry)
    && pointInGeometry(end, geometry)
    && !boundaryWithinDistance(start, end, padding, geometry, false)
    && !(padding === 0 && boundaryWithinDistance(start, end, 0, geometry, true))
}

function isPortalEgress(
  start: IntPoint,
  end: IntPoint,
  portal: RoutePortal,
  room: Room,
  padding: number,
): boolean {
  if (room.geometry.kind !== 'rect') return false
  const normal = wallNormals[portal.wallSide]
  const deltaX = BigInt(end.x) - BigInt(start.x)
  const deltaY = BigInt(end.y) - BigInt(start.y)
  const normalX = BigInt(normal.x)
  const normalY = BigInt(normal.y)
  const startOffset = (BigInt(start.x) - BigInt(portal.terminal.x)) * normalX
    + (BigInt(start.y) - BigInt(portal.terminal.y)) * normalY
  const endOffset = (BigInt(end.x) - BigInt(portal.terminal.x)) * normalX
    + (BigInt(end.y) - BigInt(portal.terminal.y)) * normalY
  const tangentialStart = normal.x === 0 ? start.x : start.y
  const tangentialEnd = normal.x === 0 ? end.x : end.y
  const tangentialTerminal = normal.x === 0 ? portal.terminal.x : portal.terminal.y
  const lattice = BigInt(CANONICAL_ROUTE_LATTICE_UNITS)
  const outwardLimit = ((BigInt(padding) + lattice - 1n) / lattice + 1n) * lattice
  return tangentialStart === tangentialTerminal
    && tangentialEnd === tangentialTerminal
    && deltaX * normalY === deltaY * normalX
    && startOffset >= 0n
    && endOffset > startOffset
    && startOffset <= outwardLimit
}

function createRouteSegmentBlockageClassifier(
  input: RouteSegmentTraversabilityInput,
): (start: IntPoint, end: IntPoint) => RouteSegmentBlockage | undefined {
  const padding = routeSafetyPadding(input.route)
  const documentGeometryLocks = (input.documentLocks ?? []).filter(lock =>
    (lock.scope === 'geometry' || lock.scope === 'routes')
      && lock.target.kind === 'entity'
      && lock.target.deckId === input.geometry.deckId
  )
  const deckRoutes = input.deckRoutes
  const deckLayers = input.deckLayers
  const lockedRouteIds = new Set(input.geometry.lockedRouteIds)
  const lockedLayerIds = new Set(documentGeometryLocks.flatMap(lock =>
    lock.target.kind === 'entity' && lock.target.entityKind === 'layer'
      ? [lock.target.entityId]
      : [],
  ))
  for (const lock of documentGeometryLocks) {
    if (lock.target.kind === 'entity' && lock.target.entityKind === 'route') {
      lockedRouteIds.add(lock.target.entityId)
    }
  }
  for (const layer of deckLayers) {
    if (layer.locked || lockedLayerIds.has(layer.id)) {
      for (const route of deckRoutes) {
        if (route.layerId === layer.id) lockedRouteIds.add(route.id)
      }
    }
  }
  const lockedRoutes = deckRoutes.filter(route => lockedRouteIds.has(route.id))

  return (start, end) => {
    assertSafePoint(start, 'Route edge start')
    assertSafePoint(end, 'Route edge end')
    if ((start.x !== end.x && start.y !== end.y) || samePoint(start, end)) {
      return { reason: 'obstacle', blockerEntityIds: [] }
    }
    if (!capsuleInsideGeometry(start, end, padding, input.geometry.envelope)) {
      return { reason: 'outside-envelope', blockerEntityIds: [] }
    }

    const voidBlockers = input.geometry.blockingVoids
      .filter(item => capsuleIntersectsGeometry(start, end, padding, item.geometry))
      .map(item => item.id)
      .sort()
    if (voidBlockers.length > 0) {
      return { reason: 'structural-void', blockerEntityIds: voidBlockers }
    }
    for (const room of input.geometry.rooms) {
      if (!capsuleIntersectsGeometry(start, end, padding, roomPolygon(room))) continue
      if (input.portal?.roomId === room.id
        && isPortalEgress(start, end, input.portal, room, padding)) continue
      return { reason: 'obstacle', blockerEntityIds: [room.id] }
    }
    for (const lockedRoute of lockedRoutes) {
      if (lockedRoute.id === input.route.id) continue
      const combinedPadding = safeAdd(
        padding,
        routeSafetyPadding(lockedRoute),
        'Combined route safety padding',
      )
      for (let index = 1; index < lockedRoute.path.points.length; index += 1) {
        if (segmentsWithinDistance(
          start,
          end,
          lockedRoute.path.points[index - 1].position,
          lockedRoute.path.points[index].position,
          combinedPadding,
          true,
        )) {
          return { reason: 'obstacle', blockerEntityIds: [lockedRoute.id] }
        }
      }
    }
    return undefined
  }
}

export function createRouteSegmentTraversabilityPredicate(
  input: RouteSegmentTraversabilityInput,
): (start: IntPoint, end: IntPoint) => boolean {
  const classify = createRouteSegmentBlockageClassifier(input)
  return (start, end) => classify(start, end) === undefined
}

export interface DirectRouteRequest {
  readonly deck: MapDeck
  readonly route: Route
  readonly start: IntPoint
  readonly end: IntPoint
}

export type DirectRouteResult =
  | { readonly ok: true; readonly path: OrthogonalPath }
  | {
      readonly ok: false
      readonly code: 'route-no-path'
      readonly message: string
      readonly context: RouteNoPathContext
    }

type Direction = 'east' | 'south' | 'west' | 'north'

const directions: readonly {
  readonly direction: Direction
  readonly dx: number
  readonly dy: number
  readonly order: number
}[] = [
  { direction: 'east', dx: 1, dy: 0, order: 0 },
  { direction: 'south', dx: 0, dy: 1, order: 1 },
  { direction: 'west', dx: -1, dy: 0, order: 2 },
  { direction: 'north', dx: 0, dy: -1, order: 3 },
]

const directionOrder = new Map(directions.map(item => [item.direction, item.order]))

interface DirectionTraceFactory {
  readonly root: CanonicalRouteDirectionTrace
  extend(parent: CanonicalRouteDirectionTrace, order: number): CanonicalRouteDirectionTrace
}

function createDirectionTraceFactory(): DirectionTraceFactory {
  const root: CanonicalRouteDirectionTrace = { id: 0, depth: 0, order: -1, ancestors: [] }
  const traces = new Map<string, CanonicalRouteDirectionTrace>()
  let nextId = 1
  return {
    root,
    extend(parent, order) {
      const key = `${parent.id},${order}`
      const existing = traces.get(key)
      if (existing !== undefined) return existing
      const ancestors = [parent]
      for (let index = 1; ; index += 1) {
        const previous = ancestors[index - 1]
        const ancestor = previous.ancestors[index - 1]
        if (ancestor === undefined) break
        ancestors.push(ancestor)
      }
      const trace: CanonicalRouteDirectionTrace = {
        id: nextId,
        depth: parent.depth + 1,
        order,
        ancestors,
      }
      nextId += 1
      traces.set(key, trace)
      return trace
    },
  }
}

interface SearchNode extends CanonicalRouteQueuePriority {
  readonly point: IntPoint
  readonly incoming?: Direction
  readonly predecessor?: SearchNode
  readonly estimatedLength: bigint
}

class MinHeap<T> {
  private readonly values: T[] = []

  constructor(private readonly compare: (left: T, right: T) => number) {}

  get size(): number {
    return this.values.length
  }

  push(value: T): void {
    this.values.push(value)
    let index = this.values.length - 1
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2)
      if (this.compare(this.values[parent], value) <= 0) break
      this.values[index] = this.values[parent]
      index = parent
    }
    this.values[index] = value
  }

  pop(): T | undefined {
    const first = this.values[0]
    const last = this.values.pop()
    if (this.values.length === 0 || last === undefined) return first
    let index = 0
    while (true) {
      const left = index * 2 + 1
      const right = left + 1
      if (left >= this.values.length) break
      const child = right < this.values.length
        && this.compare(this.values[right], this.values[left]) < 0
        ? right
        : left
      if (this.compare(last, this.values[child]) <= 0) break
      this.values[index] = this.values[child]
      index = child
    }
    this.values[index] = last
    return first
  }
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function searchStateKey(point: IntPoint, incoming: Direction | undefined): string {
  return `${point.x},${point.y},${incoming ?? 'none'}`
}

function directionBetween(start: IntPoint, end: IntPoint): Direction {
  if (samePoint(start, end) || (start.x !== end.x && start.y !== end.y)) {
    throw new TypeError('Canonical route points must form non-zero orthogonal edges')
  }
  if (end.x > start.x) return 'east'
  if (end.y > start.y) return 'south'
  if (end.x < start.x) return 'west'
  return 'north'
}

interface SegmentIntervalIndex {
  readonly starts: readonly number[]
  readonly prefixMaximums: readonly number[]
}

function buildSegmentIntervalIndexes(
  intervalsByAxis: ReadonlyMap<number, readonly (readonly [number, number])[]>,
): ReadonlyMap<number, SegmentIntervalIndex> {
  return new Map([...intervalsByAxis].map(([axis, intervals]) => {
    const sorted = [...intervals].sort((left, right) => left[0] - right[0] || left[1] - right[1])
    const prefixMaximums: number[] = []
    for (let index = 0; index < sorted.length; index += 1) {
      prefixMaximums.push(Math.max(prefixMaximums[index - 1] ?? -Infinity, sorted[index][1]))
    }
    return [axis, { starts: sorted.map(interval => interval[0]), prefixMaximums }]
  }))
}

function intervalIndexContains(
  index: SegmentIntervalIndex | undefined,
  minimum: number,
  maximum: number,
): boolean {
  if (index === undefined) return false
  let low = 0
  let high = index.starts.length - 1
  let candidate = -1
  while (low <= high) {
    const middle = Math.floor((low + high) / 2)
    if (index.starts[middle] <= minimum) {
      candidate = middle
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  return candidate >= 0 && index.prefixMaximums[candidate] >= maximum
}

function createPreviousEdgeLookup(route: Route): (start: IntPoint, end: IntPoint) => boolean {
  const horizontal = new Map<number, (readonly [number, number])[]>()
  const vertical = new Map<number, (readonly [number, number])[]>()
  for (let index = 1; index < route.path.points.length; index += 1) {
    const start = route.path.points[index - 1].position
    const end = route.path.points[index].position
    const intervals = start.y === end.y ? horizontal : start.x === end.x ? vertical : undefined
    if (intervals === undefined) continue
    const axis = start.y === end.y ? start.y : start.x
    const minimum = start.y === end.y ? Math.min(start.x, end.x) : Math.min(start.y, end.y)
    const maximum = start.y === end.y ? Math.max(start.x, end.x) : Math.max(start.y, end.y)
    const existing = intervals.get(axis)
    if (existing === undefined) intervals.set(axis, [[minimum, maximum]])
    else existing.push([minimum, maximum])
  }
  const horizontalIndexes = buildSegmentIntervalIndexes(horizontal)
  const verticalIndexes = buildSegmentIntervalIndexes(vertical)

  return (start, end) => {
    if (start.y === end.y) {
      return intervalIndexContains(
        horizontalIndexes.get(start.y), Math.min(start.x, end.x), Math.max(start.x, end.x),
      )
    }
    if (start.x === end.x) {
      return intervalIndexContains(
        verticalIndexes.get(start.x), Math.min(start.y, end.y), Math.max(start.y, end.y),
      )
    }
    return false
  }
}

function extendSearchNode(
  current: SearchNode,
  point: IntPoint,
  edgeWasPresent: (start: IntPoint, end: IntPoint) => boolean,
  remainingLength: bigint,
  directionTraces: DirectionTraceFactory,
): SearchNode {
  const previous = current.predecessor
  const base = previous !== undefined && (
    (previous.point.x === current.point.x && current.point.x === point.x)
      || (previous.point.y === current.point.y && current.point.y === point.y)
  ) ? previous : current
  if (samePoint(base.point, point)) {
    return {
      ...base,
      estimatedLength: base.length + remainingLength,
    }
  }
  const direction = directionBetween(base.point, point)
  const length = base.length + pointDistance(base.point, point)
  return {
    point,
    incoming: direction,
    predecessor: base,
    length,
    bends: base.bends + (base.incoming !== undefined && base.incoming !== direction ? 1 : 0),
    newEdges: base.newEdges + (edgeWasPresent(base.point, point) ? 0 : 1),
    directionTrace: directionTraces.extend(base.directionTrace, directionOrder.get(direction)!),
    lexicalKey: searchStateKey(point, direction),
    estimatedLength: length + remainingLength,
  }
}

function connectorStartNode(
  connector: readonly IntPoint[],
  edgeWasPresent: (start: IntPoint, end: IntPoint) => boolean,
  remainingLength: (point: IntPoint) => bigint,
  directionTraces: DirectionTraceFactory,
): SearchNode {
  let node: SearchNode = {
    point: connector[0],
    length: 0n,
    bends: 0,
    newEdges: 0,
    directionTrace: directionTraces.root,
    lexicalKey: searchStateKey(connector[0], undefined),
    estimatedLength: remainingLength(connector[0]),
  }
  for (const point of connector.slice(1)) {
    node = extendSearchNode(node, point, edgeWasPresent, remainingLength(point), directionTraces)
  }
  return node
}

function reconstructPoints(node: SearchNode): readonly IntPoint[] {
  const points: IntPoint[] = []
  for (let current: SearchNode | undefined = node; current !== undefined; current = current.predecessor) {
    points.push(current.point)
  }
  return points.reverse()
}

function appendTerminalConnector(
  node: SearchNode,
  connector: readonly IntPoint[],
  edgeWasPresent: (start: IntPoint, end: IntPoint) => boolean,
  directionTraces: DirectionTraceFactory,
): SearchNode {
  let terminal = node
  for (const point of [...connector].reverse().slice(1)) {
    terminal = extendSearchNode(terminal, point, edgeWasPresent, 0n, directionTraces)
  }
  return terminal
}

function compactPath(points: readonly IntPoint[]): readonly IntPoint[] {
  const compacted: IntPoint[] = []
  for (const point of points) {
    if (compacted.length > 0 && samePoint(compacted[compacted.length - 1], point)) continue
    while (compacted.length >= 2) {
      const before = compacted[compacted.length - 2]
      const previous = compacted[compacted.length - 1]
      if (!((before.x === previous.x && previous.x === point.x)
        || (before.y === previous.y && previous.y === point.y))) break
      compacted.pop()
    }
    compacted.push(point)
  }
  return compacted
}

function envelopeLatticeBounds(envelope: MultiPolygon): {
  readonly minX: bigint
  readonly minY: bigint
  readonly maxX: bigint
  readonly maxY: bigint
} {
  const points = rings(envelope).flat()
  if (points.length === 0) throw new TypeError('Canonical routing envelope must not be empty')
  for (const point of points) assertSafePoint(point, 'Facility envelope point')
  return {
    minX: points.reduce((value, point) => BigInt(point.x) < value ? BigInt(point.x) : value, BigInt(points[0].x)),
    minY: points.reduce((value, point) => BigInt(point.y) < value ? BigInt(point.y) : value, BigInt(points[0].y)),
    maxX: points.reduce((value, point) => BigInt(point.x) > value ? BigInt(point.x) : value, BigInt(points[0].x)),
    maxY: points.reduce((value, point) => BigInt(point.y) > value ? BigInt(point.y) : value, BigInt(points[0].y)),
  }
}

type SearchLatticeResult =
  | { readonly status: 'found'; readonly terminal: SearchNode }
  | { readonly status: 'no-path' }
  | { readonly status: 'budget-exhausted' }

interface RouteSearchBudget {
  remainingExpansions: number
}

function searchLattice(
  startConnector: readonly IntPoint[],
  endConnector: readonly IntPoint[],
  route: Route,
  bounds: ReturnType<typeof envelopeLatticeBounds>,
  edgeIsTraversable: (start: IntPoint, end: IntPoint) => boolean,
  budget: RouteSearchBudget,
  directionTraces: DirectionTraceFactory,
): SearchLatticeResult {
  const goal = endConnector[endConnector.length - 1]
  const heuristic = (point: IntPoint) => {
    const dx = BigInt(point.x) - BigInt(goal.x)
    const dy = BigInt(point.y) - BigInt(goal.y)
    return (dx < 0n ? -dx : dx) + (dy < 0n ? -dy : dy)
  }
  const edgeWasPresent = createPreviousEdgeLookup(route)
  const initial = connectorStartNode(startConnector, edgeWasPresent, heuristic, directionTraces)
  const queue = new MinHeap<SearchNode>(compareCanonicalRouteQueuePriorities)
  const bestByState = new Map<string, SearchNode>()
  const traversableByEdge = new Map<string, boolean>()
  const edgeCanTraverse = (edgeStart: IntPoint, edgeEnd: IntPoint) => {
    const key = `${edgeStart.x},${edgeStart.y};${edgeEnd.x},${edgeEnd.y}`
    const cached = traversableByEdge.get(key)
    if (cached !== undefined) return cached
    const traversable = edgeIsTraversable(edgeStart, edgeEnd)
    traversableByEdge.set(key, traversable)
    return traversable
  }
  queue.push(initial)
  bestByState.set(initial.lexicalKey, initial)
  let bestTerminal: SearchNode | undefined

  while (queue.size > 0) {
    const current = queue.pop()!
    if (bestByState.get(current.lexicalKey) !== current) continue
    if (bestTerminal !== undefined && current.estimatedLength > bestTerminal.length) break
    if (samePoint(current.point, goal)) {
      const terminal = appendTerminalConnector(current, endConnector, edgeWasPresent, directionTraces)
      if (bestTerminal === undefined
        || compareCanonicalRouteSearchPriorities(terminal, bestTerminal) < 0) {
        bestTerminal = terminal
      }
      continue
    }
    if (budget.remainingExpansions === 0) return { status: 'budget-exhausted' }
    budget.remainingExpansions -= 1

    for (const candidate of [...directions].sort((left, right) => left.order - right.order)) {
      const nextX = BigInt(current.point.x) + BigInt(candidate.dx * CANONICAL_ROUTE_LATTICE_UNITS)
      const nextY = BigInt(current.point.y) + BigInt(candidate.dy * CANONICAL_ROUTE_LATTICE_UNITS)
      if (nextX < bounds.minX || nextX > bounds.maxX
        || nextY < bounds.minY || nextY > bounds.maxY) continue
      const next = { x: Number(nextX), y: Number(nextY) }
      if (!edgeCanTraverse(current.point, next)) continue
      const node = extendSearchNode(current, next, edgeWasPresent, heuristic(next), directionTraces)
      const key = node.lexicalKey
      const previous = bestByState.get(key)
      if (previous !== undefined
        && compareCanonicalRouteSearchPriorities(node, previous) >= 0) continue
      bestByState.set(key, node)
      queue.push(node)
    }
  }
  return bestTerminal === undefined
    ? { status: 'no-path' }
    : { status: 'found', terminal: bestTerminal }
}

interface TerminalRoutingInput extends TerminalConnectorInput {
  readonly portal?: RoutePortal
}

interface RequiredRouteTerminal {
  readonly position: IntPoint
  readonly sourcePoint: Route['path']['points'][number]
  readonly input: TerminalRoutingInput
}

type RoutedSpanResult =
  | { readonly ok: true; readonly points: readonly IntPoint[] }
  | Extract<DirectRouteResult, { readonly ok: false }>

function terminalRoutingInput(
  deck: MapDeck,
  anchor: RouteAnchor,
  terminal: IntPoint,
  safetyPadding: number,
): TerminalRoutingInput {
  if (anchor.kind !== 'roomPort' && anchor.kind !== 'door') {
    return { terminal, safetyPadding }
  }
  const room = deck.rooms.find(candidate => candidate.id === anchor.roomId)
  if (room === undefined || room.geometry.kind !== 'rect') {
    throw new TypeError(`Canonical route terminal room ${anchor.roomId} must be rectangular`)
  }
  const portId = anchor.kind === 'roomPort'
    ? anchor.portId
    : deck.doors.find(candidate => candidate.id === anchor.doorId)?.portId
  const port = room.ports.find(candidate => candidate.id === portId)
  if (port === undefined) throw new TypeError(`Canonical route terminal port is missing`)
  return {
    terminal,
    wallSide: port.side,
    safetyPadding,
    roomGeometry: room.geometry,
    portal: { roomId: room.id, terminal, wallSide: port.side },
  }
}

function connectorFailure(
  input: TerminalRoutingInput,
  classify: (start: IntPoint, end: IntPoint) => RouteSegmentBlockage | undefined,
  geometry: CanonicalRoutingStaticGeometry,
): { readonly reason: RouteNoPathReason; readonly blockerEntityIds: readonly StableId[] } {
  if (!capsuleInsideGeometry(
    input.terminal,
    input.terminal,
    input.safetyPadding,
    geometry.envelope,
  )) return { reason: 'outside-envelope', blockerEntityIds: [] }
  const pointVoidBlockers = geometry.blockingVoids
    .filter(item => capsuleIntersectsGeometry(
      input.terminal,
      input.terminal,
      input.safetyPadding,
      item.geometry,
    ))
    .map(item => item.id)
    .sort()
  if (pointVoidBlockers.length > 0) {
    return { reason: 'structural-void', blockerEntityIds: pointVoidBlockers }
  }

  const rawCandidates = terminalConnectorCandidates(input, () => true)
  if (rawCandidates.length === 0) return { reason: 'blocked-stub', blockerEntityIds: [] }
  const candidateBlockages = rawCandidates.map(candidate => candidate.slice(1)
    .map((point, index) => classify(candidate[index], point))
    .filter((blockage): blockage is RouteSegmentBlockage => blockage !== undefined))
  if (candidateBlockages.every(items => items.some(item => item.reason === 'outside-envelope'))) {
    return { reason: 'outside-envelope', blockerEntityIds: [] }
  }
  const commonVoidBlockers = candidateBlockages
    .map(items => new Set(items
      .filter(item => item.reason === 'structural-void')
      .flatMap(item => item.blockerEntityIds)))
    .reduce<Set<StableId> | undefined>((common, blockers) => common === undefined
      ? blockers
      : new Set([...common].filter(id => blockers.has(id))), undefined)
  if (commonVoidBlockers !== undefined && commonVoidBlockers.size > 0) {
    return {
      reason: 'structural-void',
      blockerEntityIds: [...commonVoidBlockers].sort(),
    }
  }
  return {
    reason: 'blocked-stub',
    blockerEntityIds: [...new Set(candidateBlockages.flatMap(items =>
      items.flatMap(item => item.blockerEntityIds),
    ))].sort(),
  }
}

function terminalPointFailure(
  input: TerminalRoutingInput,
  geometry: CanonicalRoutingStaticGeometry,
): { readonly reason: RouteNoPathReason; readonly blockerEntityIds: readonly StableId[] } | undefined {
  if (!capsuleInsideGeometry(
    input.terminal,
    input.terminal,
    input.safetyPadding,
    geometry.envelope,
  )) return { reason: 'outside-envelope', blockerEntityIds: [] }
  const blockers = geometry.blockingVoids
    .filter(item => capsuleIntersectsGeometry(
      input.terminal,
      input.terminal,
      input.safetyPadding,
      item.geometry,
    ))
    .map(item => item.id)
    .sort()
  return blockers.length === 0
    ? undefined
    : { reason: 'structural-void', blockerEntityIds: blockers }
}

function noPath(
  request: DirectRouteRequest,
  reason: RouteNoPathReason,
  blockerEntityIds: readonly StableId[],
  message = `No canonical path for route ${request.route.id}: ${reason}`,
): Extract<DirectRouteResult, { readonly ok: false }> {
  return {
    ok: false,
    code: 'route-no-path',
    message,
    context: {
      deckId: request.deck.id,
      routeId: request.route.id,
      span: { start: request.start, end: request.end },
      reason,
      blockerEntityIds: [...blockerEntityIds].sort(),
      repairHints: ['cancel', 'move-room'],
    },
  }
}

function budgetExhausted(
  request: DirectRouteRequest,
): Extract<DirectRouteResult, { readonly ok: false }> {
  return noPath(
    request,
    'obstacle',
    [],
    `Canonical routing search budget exhausted for route ${request.route.id}`,
  )
}

export function coordinateSequenceDigest(points: readonly IntPoint[]): string {
  const serialized = points.map(point => `${point.x},${point.y}`).join(';')
  let hash = 0x811c9dc5
  for (let index = 0; index < serialized.length; index += 1) {
    hash ^= serialized.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

interface StitchedRoutePoint {
  readonly position: IntPoint
  readonly sourcePoint?: Route['path']['points'][number]
}

function reserveStableId(base: string, reserved: Set<string>): StableId {
  let candidate = base
  let suffix = 0
  while (reserved.has(candidate)) {
    suffix += 1
    if (!Number.isSafeInteger(suffix)) {
      throw new RangeError(`Stable ID namespace exhausted for ${base}`)
    }
    candidate = `${base}-${suffix}`
  }
  reserved.add(candidate)
  return stableId(candidate)
}

function buildPath(
  deck: MapDeck,
  route: Route,
  stitchedPoints: readonly StitchedRoutePoint[],
): OrthogonalPath {
  const points = stitchedPoints.map(point => point.position)
  if (route.path.points.length === stitchedPoints.length
    && route.path.points.every((point, index) => samePoint(point.position, points[index])
      && point.locked === (stitchedPoints[index].sourcePoint?.locked ?? false))) return route.path
  const digest = coordinateSequenceDigest(points)
  const first = route.path.points[0]
  const last = route.path.points[route.path.points.length - 1]
  const reserved = new Set<string>(mapDeckStableIds(deck))
  for (const point of route.path.points.slice(1, -1)) {
    if (!point.locked) reserved.delete(point.id)
  }
  for (const segmentId of route.path.segmentIds) reserved.delete(segmentId)
  const pathPoints = stitchedPoints.map(({ position, sourcePoint }, index) => {
    const locked = sourcePoint?.locked ?? false
    if (sourcePoint !== undefined
      && samePoint(sourcePoint.position, position)
      && sourcePoint.locked === locked) return sourcePoint
    return {
      id: index === 0
        ? first.id
        : index === points.length - 1
          ? last.id
          : reserveStableId(`path-point-${route.id}-reroute-${digest}-${index}`, reserved),
      position,
      locked,
    }
  })
  const segmentIds = points.slice(1).map((point, index) => {
    directionBetween(points[index], point)
    return reserveStableId(`path-segment-${route.id}-reroute-${digest}-${index}`, reserved)
  })
  return { kind: 'orthogonal', points: pathPoints, segmentIds }
}

function routeCanonicalSpan(
  request: DirectRouteRequest,
  geometry: CanonicalRoutingStaticGeometry,
  baseInput: RouteSegmentTraversabilityInput,
  bounds: ReturnType<typeof envelopeLatticeBounds>,
  startInput: TerminalRoutingInput,
  endInput: TerminalRoutingInput,
  budget: RouteSearchBudget,
  startIsInternalLocked: boolean,
  endIsInternalLocked: boolean,
): RoutedSpanResult {
  const spanRequest: DirectRouteRequest = {
    ...request,
    start: startInput.terminal,
    end: endInput.terminal,
  }
  const startClassifier = createRouteSegmentBlockageClassifier({
    ...baseInput, ...(startInput.portal === undefined ? {} : { portal: startInput.portal }),
  })
  const endClassifier = createRouteSegmentBlockageClassifier({
    ...baseInput, ...(endInput.portal === undefined ? {} : { portal: endInput.portal }),
  })
  const startIsTraversable = createRouteSegmentTraversabilityPredicate({
    ...baseInput, ...(startInput.portal === undefined ? {} : { portal: startInput.portal }),
  })
  const endIsTraversable = createRouteSegmentTraversabilityPredicate({
    ...baseInput, ...(endInput.portal === undefined ? {} : { portal: endInput.portal }),
  })
  const startConnectors = terminalConnectorCandidates(startInput, startIsTraversable)
  if (startConnectors.length === 0) {
    const failure = connectorFailure(startInput, startClassifier, geometry)
    return noPath(
      spanRequest,
      startIsInternalLocked && failure.reason === 'blocked-stub'
        ? 'obstacle'
        : failure.reason,
      failure.blockerEntityIds,
    )
  }
  const endConnectors = terminalConnectorCandidates(endInput, endIsTraversable)
  if (endConnectors.length === 0) {
    const failure = connectorFailure(endInput, endClassifier, geometry)
    return noPath(
      spanRequest,
      endIsInternalLocked && failure.reason === 'blocked-stub'
        ? 'obstacle'
        : failure.reason,
      failure.blockerEntityIds,
    )
  }

  const baseIsTraversable = createRouteSegmentTraversabilityPredicate(baseInput)
  const edgeIsTraversable = (start: IntPoint, end: IntPoint) =>
    baseIsTraversable(start, end)
      || (startInput.portal !== undefined && startIsTraversable(start, end))
      || (endInput.portal !== undefined && endIsTraversable(end, start))
  const connectorPairs = startConnectors.flatMap(startConnector =>
    endConnectors.map(endConnector => ({ startConnector, endConnector })))
  const directionTraces = createDirectionTraceFactory()
  let bestTerminal: SearchNode | undefined
  for (const pair of connectorPairs) {
    const search = searchLattice(
      pair.startConnector,
      pair.endConnector,
      request.route,
      bounds,
      edgeIsTraversable,
      budget,
      directionTraces,
    )
    if (search.status === 'budget-exhausted') return budgetExhausted(spanRequest)
    if (search.status === 'found' && (bestTerminal === undefined
      || compareCanonicalRouteSearchPriorities(search.terminal, bestTerminal) < 0)) {
      bestTerminal = search.terminal
    }
  }
  if (bestTerminal === undefined) return noPath(spanRequest, 'obstacle', [])
  return { ok: true, points: compactPath(reconstructPoints(bestTerminal)) }
}

function routeDirectCanonicalPathWithGeometry(
  request: DirectRouteRequest,
  geometry: CanonicalRoutingStaticGeometry,
  documentLocks: readonly MapLock[] = [],
): DirectRouteResult {
  assertSafePoint(request.start, 'Direct route start')
  assertSafePoint(request.end, 'Direct route end')
  const padding = routeSafetyPadding(request.route)
  const baseInput: RouteSegmentTraversabilityInput = {
    geometry,
    route: request.route,
    deckRoutes: [...request.deck.routes].sort((left, right) => compareStrings(left.id, right.id)),
    deckLayers: [...request.deck.layers].sort((left, right) => compareStrings(left.id, right.id)),
    documentLocks,
  }
  const sourcePoints = request.route.path.points
  const terminals: RequiredRouteTerminal[] = [
    {
      position: request.start,
      sourcePoint: sourcePoints[0],
      input: terminalRoutingInput(
        request.deck,
        request.route.startAnchor,
        request.start,
        padding,
      ),
    },
    ...sourcePoints.slice(1, -1)
      .filter(point => point.locked)
      .map(point => ({
        position: point.position,
        sourcePoint: point,
        input: { terminal: point.position, safetyPadding: padding },
      })),
    {
      position: request.end,
      sourcePoint: sourcePoints[sourcePoints.length - 1],
      input: terminalRoutingInput(
        request.deck,
        request.route.endAnchor,
        request.end,
        padding,
      ),
    },
  ]
  for (let index = 0; index < terminals.length; index += 1) {
    const failure = terminalPointFailure(terminals[index].input, geometry)
    if (failure === undefined) continue
    const spanStartIndex = index === 0 ? 0 : index - 1
    const spanEndIndex = index === 0 ? 1 : index
    return noPath({
      ...request,
      start: terminals[spanStartIndex].position,
      end: terminals[spanEndIndex].position,
    }, failure.reason, failure.blockerEntityIds)
  }
  for (let index = 1; index < terminals.length; index += 1) {
    if (!samePoint(terminals[index - 1].position, terminals[index].position)) continue
    return noPath({
      ...request,
      start: terminals[index - 1].position,
      end: terminals[index].position,
    }, 'obstacle', [])
  }
  const bounds = envelopeLatticeBounds(geometry.envelope)
  const budget: RouteSearchBudget = { remainingExpansions: CANONICAL_ROUTE_MAX_EXPANSIONS }
  const stitchedPoints: StitchedRoutePoint[] = []
  for (let index = 1; index < terminals.length; index += 1) {
    const start = terminals[index - 1]
    const end = terminals[index]
    const result = routeCanonicalSpan(
      request,
      geometry,
      baseInput,
      bounds,
      start.input,
      end.input,
      budget,
      index > 1,
      index < terminals.length - 1,
    )
    if (!result.ok) return result
    if (stitchedPoints.length === 0) {
      stitchedPoints.push(...result.points.map(position => ({ position })))
      stitchedPoints[0] = { position: start.position, sourcePoint: start.sourcePoint }
    } else {
      stitchedPoints.push(...result.points.slice(1).map(position => ({ position })))
    }
    stitchedPoints[stitchedPoints.length - 1] = {
      position: end.position,
      sourcePoint: end.sourcePoint,
    }
  }
  return { ok: true, path: buildPath(request.deck, request.route, stitchedPoints) }
}

export function routeDirectCanonicalPath(request: DirectRouteRequest): DirectRouteResult {
  const geometry: CanonicalRoutingStaticGeometry = {
    deckId: request.deck.id,
    envelope: request.deck.facilityEnvelope.geometry,
    blockingVoids: [...request.deck.structuralVoids]
      .filter(item => !item.traversable)
      .sort((left, right) => compareStrings(left.id, right.id)),
    rooms: [...request.deck.rooms].sort((left, right) => compareStrings(left.id, right.id)),
    lockedRouteIds: request.deck.routes
      .filter(route => request.deck.layers.some(layer => layer.id === route.layerId && layer.locked))
      .map(route => route.id)
      .sort(),
  }
  return routeDirectCanonicalPathWithGeometry(request, geometry)
}

export type CanonicalRouteRouterResult =
  | {
      readonly ok: true
      readonly deck: MapDeck
      readonly dirtyRouteIds: readonly StableId[]
    }
  | {
      readonly ok: false
      readonly code: 'route-no-path'
      readonly message: string
      readonly context: RouteNoPathContext
    }
  | {
      readonly ok: false
      readonly code:
        | 'path-point-locked'
        | 'route-reconciliation-required'
        | 'document-locked'
        | 'layer-locked'
      readonly message: string
    }

type EligibilityFailure = Extract<CanonicalRouteRouterResult, { readonly ok: false }> & {
  readonly code: 'path-point-locked' | 'route-reconciliation-required' | 'document-locked' | 'layer-locked'
}

function routeIntersectsRoom(route: Route, room: Room): boolean {
  const geometry = roomPolygon(room)
  const padding = routeSafetyPadding(route)
  for (let index = 1; index < route.path.points.length; index += 1) {
    if (capsuleIntersectsGeometry(
      route.path.points[index - 1].position,
      route.path.points[index].position,
      padding,
      geometry,
    )) return true
  }
  return false
}

function resolveRouteAnchorPosition(deck: MapDeck, route: Route, anchor: RouteAnchor): IntPoint {
  if (anchor.kind === 'free') return anchor.position
  if (anchor.kind === 'junction') {
    const junction = deck.junctions.find(candidate => candidate.id === anchor.junctionId)
    if (junction === undefined) throw new TypeError(`Junction ${anchor.junctionId} does not exist`)
    return junction.position
  }
  if (anchor.kind === 'corridorPoint') {
    throw new TypeError(`Route ${route.id} requires corridor-point reconciliation`)
  }
  const room = deck.rooms.find(candidate => candidate.id === anchor.roomId)
  if (room === undefined) throw new TypeError(`Room ${anchor.roomId} does not exist`)
  if (room.geometry.kind !== 'rect') {
    throw new TypeError(`Canonical route terminal room ${room.id} must be rectangular`)
  }
  const portId = anchor.kind === 'roomPort'
    ? anchor.portId
    : deck.doors.find(candidate => candidate.id === anchor.doorId)?.portId
  const port = room.ports.find(candidate => candidate.id === portId)
  if (port === undefined) throw new TypeError(`Canonical route terminal port is missing`)
  return getRoomPortPosition(room.geometry, port)
}

function routeLockFailure(
  document: MapDocumentV2,
  deck: MapDeck,
  routes: readonly Route[],
): EligibilityFailure | undefined {
  const scopes = new Set(['geometry', 'routes'])
  const routeIds = new Set(routes.map(route => route.id))
  for (const lock of document.locks) {
    if (!scopes.has(lock.scope)) continue
    if (lock.target.kind === 'document') {
      return { ok: false, code: 'document-locked', message: lock.reason ?? 'Document is locked' }
    }
    if (lock.target.deckId !== deck.id) continue
    if (lock.target.kind === 'deck') {
      return {
        ok: false,
        code: 'document-locked',
        message: lock.reason ?? `Deck ${deck.id} is locked`,
      }
    }
    if (lock.target.entityKind === 'route' && routeIds.has(lock.target.entityId)) {
      return { ok: false, code: 'document-locked', message: lock.reason ?? 'Entity is locked' }
    }
  }

  const routeLayerIds = new Set(deck.layers
    .filter(layer => layer.elements.some(element =>
      element.kind === 'route' && routeIds.has(element.id),
    ))
    .map(layer => layer.id))
  for (const layer of deck.layers) {
    if (!routeLayerIds.has(layer.id)) continue
    const lockedByDocument = document.locks.some(lock =>
      scopes.has(lock.scope)
        && lock.target.kind === 'entity'
        && lock.target.deckId === deck.id
        && lock.target.entityKind === 'layer'
        && lock.target.entityId === layer.id,
    )
    if (layer.locked || lockedByDocument) {
      return { ok: false, code: 'layer-locked', message: `Layer ${layer.id} is locked` }
    }
  }
  return undefined
}

export function rerouteCanonicalRoomRoutes(
  originalDocument: MapDocumentV2,
  candidateDeck: MapDeck,
  changedRoomId: StableId,
  cache: CanonicalRoutingGeometryCache = defaultCanonicalRoutingGeometryCache,
): CanonicalRouteRouterResult {
  const originalDeck = originalDocument.decks.find(deck => deck.id === candidateDeck.id)
  if (originalDeck === undefined) {
    throw new TypeError(`Candidate deck ${candidateDeck.id} does not exist in the original document`)
  }
  const originalRoom = originalDeck.rooms.find(room => room.id === changedRoomId)
  const candidateRoom = candidateDeck.rooms.find(room => room.id === changedRoomId)
  if (originalRoom === undefined || candidateRoom === undefined) {
    throw new TypeError(`Changed room ${changedRoomId} does not exist on deck ${candidateDeck.id}`)
  }
  if (originalRoom.geometry.kind !== 'rect' || candidateRoom.geometry.kind !== 'rect') {
    throw new TypeError(`Changed room ${changedRoomId} must be rectangular`)
  }

  const dependencyIndex = createMapDependencyIndex(originalDocument)
  const dirtyIds = new Set(dependencyIndex.routesAffectedByRoom(candidateDeck.id, changedRoomId))
  for (const route of candidateDeck.routes) {
    if (routeIntersectsRoom(route, originalRoom) || routeIntersectsRoom(route, candidateRoom)) {
      dirtyIds.add(route.id)
    }
  }
  const dirtyRouteIds = [...dirtyIds].sort(compareStrings)
  const dirtyRoutes = dirtyRouteIds.map(routeId => {
    const route = candidateDeck.routes.find(candidate => candidate.id === routeId)
    if (route === undefined) throw new TypeError(`Dirty route ${routeId} does not exist`)
    return route
  })

  for (const route of dirtyRoutes) {
    const closure = dependencyIndex.routesAffectedByRoute(candidateDeck.id, route.id)
    const relatedRoutes = candidateDeck.routes.filter(candidate =>
      closure.includes(candidate.id)
        || candidate.linkedRouteIds.includes(route.id)
        || [candidate.startAnchor, candidate.endAnchor].some(anchor =>
          anchor.kind === 'corridorPoint' && anchor.corridorId === route.id,
        ),
    )
    if (route.linkedRouteIds.length > 0 || relatedRoutes.some(candidate =>
      candidate.id !== route.id
        || candidate.startAnchor.kind === 'corridorPoint'
        || candidate.endAnchor.kind === 'corridorPoint'
        || candidate.linkedRouteIds.length > 0,
    )) {
      return {
        ok: false,
        code: 'route-reconciliation-required',
        message: `Route ${route.id} requires corridor-point reconciliation`,
      }
    }
  }

  const lockFailure = routeLockFailure(originalDocument, candidateDeck, dirtyRoutes)
  if (lockFailure !== undefined) return lockFailure

  const terminals = new Map<StableId, { readonly start: IntPoint; readonly end: IntPoint }>()
  for (const route of dirtyRoutes) {
    const start = resolveRouteAnchorPosition(candidateDeck, route, route.startAnchor)
    const end = resolveRouteAnchorPosition(candidateDeck, route, route.endAnchor)
    const points = route.path.points
    if (points.slice(1, -1).some(point => point.locked)
      || (points[0].locked && !samePoint(points[0].position, start))
      || (points[points.length - 1].locked && !samePoint(points[points.length - 1].position, end))) {
      return {
        ok: false,
        code: 'path-point-locked',
        message: `Route ${route.id} contains a locked path point`,
      }
    }
    if (!Number.isSafeInteger(start.x) || !Number.isSafeInteger(start.y)
      || !Number.isSafeInteger(end.x) || !Number.isSafeInteger(end.y)) {
      return {
        ok: false,
        code: 'route-reconciliation-required',
        message: `Route ${route.id} has an unsupported non-integer canonical anchor`,
      }
    }
    terminals.set(route.id, { start, end })
  }

  const staticGeometry = cache.get(normalizedDocumentHash(originalDocument), originalDeck)
  const candidateLayerStateIsOriginal = candidateDeck.layers === originalDeck.layers
    && candidateDeck.routes === originalDeck.routes
  const geometry: CanonicalRoutingStaticGeometry = {
    deckId: candidateDeck.id,
    envelope: candidateDeck.facilityEnvelope === originalDeck.facilityEnvelope
      ? staticGeometry.envelope
      : candidateDeck.facilityEnvelope.geometry,
    blockingVoids: [...(candidateDeck.structuralVoids === originalDeck.structuralVoids
      ? staticGeometry.blockingVoids
      : candidateDeck.structuralVoids.filter(item => !item.traversable))]
      .sort((left, right) => compareStrings(left.id, right.id)),
    rooms: [...(candidateDeck.rooms === originalDeck.rooms
      ? staticGeometry.rooms
      : candidateDeck.rooms)].sort((left, right) => compareStrings(left.id, right.id)),
    lockedRouteIds: candidateLayerStateIsOriginal
      ? staticGeometry.lockedRouteIds
      : candidateDeck.routes
        .filter(route => candidateDeck.layers.some(layer =>
          layer.id === route.layerId && layer.locked,
        ))
        .map(route => route.id)
        .sort(compareStrings),
  }
  let workingRoutes = candidateDeck.routes
  for (const routeId of dirtyRouteIds) {
    const routeIndex = workingRoutes.findIndex(route => route.id === routeId)
    const route = workingRoutes[routeIndex]
    const terminal = terminals.get(routeId)!
    const routingDeck = workingRoutes === candidateDeck.routes
      ? candidateDeck
      : { ...candidateDeck, routes: workingRoutes }
    const result = routeDirectCanonicalPathWithGeometry({
      deck: routingDeck, route, start: terminal.start, end: terminal.end,
    }, geometry, originalDocument.locks)
    if (!result.ok) return result
    if (result.path !== route.path) {
      const nextRoutes = [...workingRoutes]
      nextRoutes[routeIndex] = { ...route, path: result.path }
      workingRoutes = nextRoutes
    }
  }
  return {
    ok: true,
    deck: {
      ...candidateDeck,
      routes: workingRoutes === candidateDeck.routes ? [...workingRoutes] : workingRoutes,
    },
    dirtyRouteIds,
  }
}
