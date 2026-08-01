import { pointInPolygonGeometry } from '../geometry/rasterize'
import type { IntPoint, MultiPolygon, Polygon, Ring } from '../geometry/types'
import type {
  MapDeck,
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
import { stableId } from './mapDocumentV2'

export const CANONICAL_ROUTE_LATTICE_UNITS = 512 as const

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

  const entries = new Map<string, CanonicalRoutingStaticGeometry>()
  return {
    get size() {
      return entries.size
    },
    get(documentHash, deck) {
      const key = `${documentHash}\u0000${deck.id}`
      const existing = entries.get(key)
      if (existing !== undefined) return existing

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
      entries.set(key, geometry)
      if (entries.size > maxEntries) entries.delete(entries.keys().next().value!)
      return geometry
    },
  }
}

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

function pathLength(points: readonly IntPoint[]): bigint {
  let length = 0n
  for (let index = 1; index < points.length; index += 1) {
    const dx = BigInt(points[index].x) - BigInt(points[index - 1].x)
    const dy = BigInt(points[index].y) - BigInt(points[index - 1].y)
    length += (dx < 0n ? -dx : dx) + (dy < 0n ? -dy : dy)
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

interface PathCost {
  readonly length: bigint
  readonly bends: number
  readonly newEdges: number
  readonly directionOrders: readonly number[]
  readonly coordinateKey: string
}

interface SearchNode extends PathCost {
  readonly point: IntPoint
  readonly incoming?: Direction
  readonly points: readonly IntPoint[]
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

function compareNumbers(left: number, right: number): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function compareBigInts(left: bigint, right: bigint): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function compareNumberSequences(left: readonly number[], right: readonly number[]): number {
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    const comparison = compareNumbers(left[index], right[index])
    if (comparison !== 0) return comparison
  }
  return compareNumbers(left.length, right.length)
}

function comparePathCost(left: PathCost, right: PathCost): number {
  return compareBigInts(left.length, right.length)
    || compareNumbers(left.bends, right.bends)
    || compareNumbers(left.newEdges, right.newEdges)
    || compareNumberSequences(left.directionOrders, right.directionOrders)
    || compareStrings(left.coordinateKey, right.coordinateKey)
}

function compareSearchNodes(left: SearchNode, right: SearchNode): number {
  return compareBigInts(left.estimatedLength, right.estimatedLength)
    || compareNumbers(left.bends, right.bends)
    || compareNumbers(left.newEdges, right.newEdges)
    || compareNumberSequences(left.directionOrders, right.directionOrders)
    || compareStrings(left.coordinateKey, right.coordinateKey)
    || compareStrings(
      `${left.point.x},${left.point.y},${left.incoming ?? ''}`,
      `${right.point.x},${right.point.y},${right.incoming ?? ''}`,
    )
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

function oldPathContainsEdge(route: Route, start: IntPoint, end: IntPoint): boolean {
  return route.path.points.slice(1).some((point, index) => {
    const oldStart = route.path.points[index].position
    const oldEnd = point.position
    return orientation(oldStart, oldEnd, start) === 0n
      && orientation(oldStart, oldEnd, end) === 0n
      && pointOnSegment(oldStart, start, oldEnd)
      && pointOnSegment(oldStart, end, oldEnd)
  })
}

function costForPoints(points: readonly IntPoint[], route: Route): PathCost {
  const orders: number[] = []
  let bends = 0
  let newEdges = 0
  let previousDirection: Direction | undefined
  for (let index = 1; index < points.length; index += 1) {
    const direction = directionBetween(points[index - 1], points[index])
    orders.push(directionOrder.get(direction)!)
    if (previousDirection !== undefined && direction !== previousDirection) bends += 1
    if (!oldPathContainsEdge(route, points[index - 1], points[index])) newEdges += 1
    previousDirection = direction
  }
  return {
    length: pathLength(points),
    bends,
    newEdges,
    directionOrders: orders,
    coordinateKey: points.map(point => `${point.x},${point.y}`).join(';'),
  }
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

function appendPath(left: readonly IntPoint[], right: readonly IntPoint[]): readonly IntPoint[] {
  if (left.length === 0) return right
  if (right.length === 0) return left
  return samePoint(left[left.length - 1], right[0])
    ? [...left, ...right.slice(1)]
    : [...left, ...right]
}

function searchLattice(
  startConnector: readonly IntPoint[],
  endConnector: readonly IntPoint[],
  route: Route,
  bounds: ReturnType<typeof envelopeLatticeBounds>,
  edgeIsTraversable: (start: IntPoint, end: IntPoint) => boolean,
): readonly IntPoint[] | undefined {
  const start = startConnector[startConnector.length - 1]
  const goal = endConnector[endConnector.length - 1]
  const initialCost = costForPoints(startConnector, route)
  const heuristic = (point: IntPoint) => {
    const dx = BigInt(point.x) - BigInt(goal.x)
    const dy = BigInt(point.y) - BigInt(goal.y)
    return (dx < 0n ? -dx : dx) + (dy < 0n ? -dy : dy)
  }
  const initial: SearchNode = {
    ...initialCost,
    point: start,
    incoming: startConnector.length > 1
      ? directionBetween(startConnector[startConnector.length - 2], start)
      : undefined,
    points: startConnector,
    estimatedLength: initialCost.length + heuristic(start),
  }
  const queue = new MinHeap<SearchNode>(compareSearchNodes)
  const bestByState = new Map<string, SearchNode>()
  const stateKey = (node: Pick<SearchNode, 'point' | 'incoming'>) =>
    `${node.point.x},${node.point.y},${node.incoming ?? 'none'}`
  queue.push(initial)
  bestByState.set(stateKey(initial), initial)
  let bestPath: readonly IntPoint[] | undefined
  let bestCost: PathCost | undefined

  while (queue.size > 0) {
    const current = queue.pop()!
    if (bestByState.get(stateKey(current)) !== current) continue
    if (bestCost !== undefined && current.estimatedLength > bestCost.length) break
    if (samePoint(current.point, goal)) {
      const complete = appendPath(current.points, [...endConnector].reverse())
      const completeCost = costForPoints(complete, route)
      if (bestCost === undefined || comparePathCost(completeCost, bestCost) < 0) {
        bestPath = complete
        bestCost = completeCost
      }
      continue
    }

    for (const candidate of [...directions].sort((left, right) => left.order - right.order)) {
      const nextX = BigInt(current.point.x) + BigInt(candidate.dx * CANONICAL_ROUTE_LATTICE_UNITS)
      const nextY = BigInt(current.point.y) + BigInt(candidate.dy * CANONICAL_ROUTE_LATTICE_UNITS)
      if (nextX < bounds.minX || nextX > bounds.maxX
        || nextY < bounds.minY || nextY > bounds.maxY) continue
      const next = { x: Number(nextX), y: Number(nextY) }
      if (!edgeIsTraversable(current.point, next)) continue
      const points = [...current.points, next]
      const cost = costForPoints(points, route)
      const node: SearchNode = {
        ...cost,
        point: next,
        incoming: candidate.direction,
        points,
        estimatedLength: cost.length + heuristic(next),
      }
      const key = stateKey(node)
      const previous = bestByState.get(key)
      if (previous !== undefined && comparePathCost(node, previous) >= 0) continue
      bestByState.set(key, node)
      queue.push(node)
    }
  }
  return bestPath
}

interface TerminalRoutingInput extends TerminalConnectorInput {
  readonly portal?: RoutePortal
}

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
): DirectRouteResult {
  return {
    ok: false,
    code: 'route-no-path',
    message: `No canonical path for route ${request.route.id}: ${reason}`,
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

export function coordinateSequenceDigest(points: readonly IntPoint[]): string {
  const serialized = points.map(point => `${point.x},${point.y}`).join(';')
  let hash = 0x811c9dc5
  for (let index = 0; index < serialized.length; index += 1) {
    hash ^= serialized.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function buildPath(route: Route, points: readonly IntPoint[]): OrthogonalPath {
  const oldPositions = route.path.points.map(point => point.position)
  if (oldPositions.length === points.length
    && oldPositions.every((point, index) => samePoint(point, points[index]))) return route.path
  const digest = coordinateSequenceDigest(points)
  const first = route.path.points[0]
  const last = route.path.points[route.path.points.length - 1]
  const pathPoints = points.map((position, index) => ({
    id: index === 0
      ? first.id
      : index === points.length - 1
        ? last.id
        : stableId(`path-point-${route.id}-reroute-${digest}-${index}`),
    position,
    locked: index === 0 ? first.locked : index === points.length - 1 ? last.locked : false,
  }))
  const segmentIds = points.slice(1).map((point, index) => {
    directionBetween(points[index], point)
    return stableId(`path-segment-${route.id}-reroute-${digest}-${index}`)
  })
  return { kind: 'orthogonal', points: pathPoints, segmentIds }
}

export function routeDirectCanonicalPath(request: DirectRouteRequest): DirectRouteResult {
  assertSafePoint(request.start, 'Direct route start')
  assertSafePoint(request.end, 'Direct route end')
  const padding = routeSafetyPadding(request.route)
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
  const baseInput: RouteSegmentTraversabilityInput = {
    geometry,
    route: request.route,
    deckRoutes: [...request.deck.routes].sort((left, right) => compareStrings(left.id, right.id)),
    deckLayers: [...request.deck.layers].sort((left, right) => compareStrings(left.id, right.id)),
  }
  const startInput = terminalRoutingInput(
    request.deck, request.route.startAnchor, request.start, padding,
  )
  const endInput = terminalRoutingInput(
    request.deck, request.route.endAnchor, request.end, padding,
  )
  const startPointFailure = terminalPointFailure(startInput, geometry)
  if (startPointFailure !== undefined) {
    return noPath(request, startPointFailure.reason, startPointFailure.blockerEntityIds)
  }
  const endPointFailure = terminalPointFailure(endInput, geometry)
  if (endPointFailure !== undefined) {
    return noPath(request, endPointFailure.reason, endPointFailure.blockerEntityIds)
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
  const startConnectors = terminalConnectorCandidates(
    startInput, startIsTraversable,
  )
  if (startConnectors.length === 0) {
    const failure = connectorFailure(startInput, startClassifier, geometry)
    return noPath(request, failure.reason, failure.blockerEntityIds)
  }
  const endConnectors = terminalConnectorCandidates(
    endInput, endIsTraversable,
  )
  if (endConnectors.length === 0) {
    const failure = connectorFailure(endInput, endClassifier, geometry)
    return noPath(request, failure.reason, failure.blockerEntityIds)
  }

  const baseIsTraversable = createRouteSegmentTraversabilityPredicate(baseInput)
  const edgeIsTraversable = (start: IntPoint, end: IntPoint) =>
    baseIsTraversable(start, end)
      || (startInput.portal !== undefined && startIsTraversable(start, end))
      || (endInput.portal !== undefined && endIsTraversable(end, start))
  const bounds = envelopeLatticeBounds(geometry.envelope)
  let bestPoints: readonly IntPoint[] | undefined
  let bestCost: PathCost | undefined
  for (const startConnector of [...startConnectors].sort(comparePaths)) {
    for (const endConnector of [...endConnectors].sort(comparePaths)) {
      const points = searchLattice(
        startConnector, endConnector, request.route, bounds, edgeIsTraversable,
      )
      if (points === undefined) continue
      const cost = costForPoints(points, request.route)
      if (bestCost === undefined || comparePathCost(cost, bestCost) < 0) {
        bestPoints = points
        bestCost = cost
      }
    }
  }
  if (bestPoints === undefined) return noPath(request, 'obstacle', [])
  return { ok: true, path: buildPath(request.route, compactPath(bestPoints)) }
}
