import { pointInPolygonGeometry } from '../geometry/rasterize'
import type { IntPoint, MultiPolygon, Ring } from '../geometry/types'
import type {
  MapDeck,
  MapLock,
  RectRoomGeometry,
  Room,
  Route,
  StableId,
  StructuralVoid,
  WallSide,
} from './mapDocumentV2'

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

const lockedRoutesByGeometry = new WeakMap<CanonicalRoutingStaticGeometry, readonly Route[]>()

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
      lockedRoutesByGeometry.set(
        geometry,
        deck.routes.filter(route => lockedRouteIds.includes(route.id)),
      )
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
  const lowerMultiple = Math.floor(value / CANONICAL_ROUTE_LATTICE_UNITS)
  const remainder = value - lowerMultiple * CANONICAL_ROUTE_LATTICE_UNITS
  return (remainder <= CANONICAL_ROUTE_LATTICE_UNITS / 2
    ? lowerMultiple
    : lowerMultiple + 1) * CANONICAL_ROUTE_LATTICE_UNITS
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

function pathLength(points: readonly IntPoint[]): number {
  let length = 0
  for (let index = 1; index < points.length; index += 1) {
    length += Math.abs(points[index].x - points[index - 1].x)
    length += Math.abs(points[index].y - points[index - 1].y)
  }
  return length
}

function comparePaths(left: readonly IntPoint[], right: readonly IntPoint[]): number {
  const lengthDifference = pathLength(left) - pathLength(right)
  if (lengthDifference !== 0) return lengthDifference
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    const xDifference = left[index].x - right[index].x
    if (xDifference !== 0) return xDifference
    const yDifference = left[index].y - right[index].y
    if (yDifference !== 0) return yDifference
  }
  return left.length - right.length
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
  const maximum = minimum + (
    input.wallSide === 'north' || input.wallSide === 'south' ? room.width : room.height
  )
  return tangential - minimum >= input.safetyPadding
    && maximum - tangential >= input.safetyPadding
}

export function terminalConnectorCandidates(
  input: TerminalConnectorInput,
  segmentIsTraversable: (start: IntPoint, end: IntPoint) => boolean,
): readonly (readonly IntPoint[])[] {
  if (!Number.isSafeInteger(input.safetyPadding) || input.safetyPadding < 0) {
    throw new RangeError('Terminal connector safety padding must be a non-negative integer')
  }
  if (!wallTerminalIsCornerSafe(input)) return []

  const prefix: IntPoint[] = [input.terminal]
  let projectionStart = input.terminal
  if (input.wallSide !== undefined) {
    const normal = wallNormals[input.wallSide]
    projectionStart = {
      x: input.terminal.x + normal.x * CANONICAL_ROUTE_LATTICE_UNITS,
      y: input.terminal.y + normal.y * CANONICAL_ROUTE_LATTICE_UNITS,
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
  return Math.ceil(route.width / 2 + route.clearance)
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
  readonly deckRoutes?: readonly Route[]
  readonly documentLocks?: readonly MapLock[]
}

function roomPolygon(room: Room): MultiPolygon {
  if (room.geometry.kind === 'polygon') return room.geometry.geometry
  const { x, y, width, height } = room.geometry
  return {
    polygons: [{
      outer: [
        { x, y },
        { x: x + width, y },
        { x: x + width, y: y + height },
        { x, y: y + height },
        { x, y },
      ],
      holes: [],
    }],
  }
}

function pointToSegmentSquared(point: IntPoint, start: IntPoint, end: IntPoint): number {
  const dx = end.x - start.x
  const dy = end.y - start.y
  if (dx === 0 && dy === 0) {
    return (point.x - start.x) ** 2 + (point.y - start.y) ** 2
  }
  const projection = Math.max(0, Math.min(1,
    ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy),
  ))
  const x = start.x + projection * dx
  const y = start.y + projection * dy
  return (point.x - x) ** 2 + (point.y - y) ** 2
}

function orientation(a: IntPoint, b: IntPoint, c: IntPoint): number {
  const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
  return Math.sign(cross)
}

function rangesOverlap(a: number, b: number, c: number, d: number): boolean {
  return Math.max(Math.min(a, b), Math.min(c, d)) <= Math.min(Math.max(a, b), Math.max(c, d))
}

function segmentsIntersect(a: IntPoint, b: IntPoint, c: IntPoint, d: IntPoint): boolean {
  const first = orientation(a, b, c)
  const second = orientation(a, b, d)
  const third = orientation(c, d, a)
  const fourth = orientation(c, d, b)
  if (first !== second && third !== fourth) return true
  return (first === 0 || second === 0 || third === 0 || fourth === 0)
    && rangesOverlap(a.x, b.x, c.x, d.x)
    && rangesOverlap(a.y, b.y, c.y, d.y)
}

function segmentDistanceSquared(a: IntPoint, b: IntPoint, c: IntPoint, d: IntPoint): number {
  if (segmentsIntersect(a, b, c, d)) return 0
  return Math.min(
    pointToSegmentSquared(a, c, d),
    pointToSegmentSquared(b, c, d),
    pointToSegmentSquared(c, a, b),
    pointToSegmentSquared(d, a, b),
  )
}

function rings(geometry: MultiPolygon): readonly Ring[] {
  return geometry.polygons.flatMap(polygon => [polygon.outer, ...(polygon.holes ?? [])])
}

function minimumBoundaryDistanceSquared(
  start: IntPoint,
  end: IntPoint,
  geometry: MultiPolygon,
): number {
  let minimum = Number.POSITIVE_INFINITY
  for (const ring of rings(geometry)) {
    for (let index = 0; index < ring.length; index += 1) {
      minimum = Math.min(minimum, segmentDistanceSquared(
        start,
        end,
        ring[index],
        ring[(index + 1) % ring.length],
      ))
    }
  }
  return minimum
}

function capsuleIntersectsGeometry(
  start: IntPoint,
  end: IntPoint,
  padding: number,
  geometry: MultiPolygon,
): boolean {
  const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
  return pointInPolygonGeometry(start, geometry)
    || pointInPolygonGeometry(end, geometry)
    || pointInPolygonGeometry(midpoint, geometry)
    || minimumBoundaryDistanceSquared(start, end, geometry) <= padding * padding
}

function capsuleInsideGeometry(
  start: IntPoint,
  end: IntPoint,
  padding: number,
  geometry: MultiPolygon,
): boolean {
  const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
  return pointInPolygonGeometry(start, geometry)
    && pointInPolygonGeometry(end, geometry)
    && pointInPolygonGeometry(midpoint, geometry)
    && minimumBoundaryDistanceSquared(start, end, geometry) >= padding * padding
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
  const delta = { x: end.x - start.x, y: end.y - start.y }
  const startOffset = (start.x - portal.terminal.x) * normal.x
    + (start.y - portal.terminal.y) * normal.y
  const endOffset = (end.x - portal.terminal.x) * normal.x
    + (end.y - portal.terminal.y) * normal.y
  const tangentialStart = normal.x === 0 ? start.x : start.y
  const tangentialEnd = normal.x === 0 ? end.x : end.y
  const tangentialTerminal = normal.x === 0 ? portal.terminal.x : portal.terminal.y
  const outwardLimit = Math.ceil(padding / CANONICAL_ROUTE_LATTICE_UNITS)
    * CANONICAL_ROUTE_LATTICE_UNITS + CANONICAL_ROUTE_LATTICE_UNITS
  return tangentialStart === tangentialTerminal
    && tangentialEnd === tangentialTerminal
    && delta.x * normal.y === delta.y * normal.x
    && startOffset >= 0
    && endOffset > startOffset
    && startOffset <= outwardLimit
}

export function createRouteSegmentTraversabilityPredicate(
  input: RouteSegmentTraversabilityInput,
): (start: IntPoint, end: IntPoint) => boolean {
  const padding = routeSafetyPadding(input.route)
  const documentLockedRouteIds = new Set((input.documentLocks ?? []).flatMap(lock =>
    (lock.scope === 'geometry' || lock.scope === 'routes')
      && lock.target.kind === 'entity'
      && lock.target.deckId === input.geometry.deckId
      && lock.target.entityKind === 'route'
      ? [lock.target.entityId]
      : [],
  ))
  const lockedRoutes = [
    ...(lockedRoutesByGeometry.get(input.geometry) ?? []),
    ...(input.deckRoutes ?? []).filter(route => documentLockedRouteIds.has(route.id)),
  ].filter((route, index, routes) => routes.findIndex(candidate => candidate.id === route.id) === index)

  return (start, end) => {
    if ((start.x !== end.x && start.y !== end.y) || samePoint(start, end)) return false
    if (!capsuleInsideGeometry(start, end, padding, input.geometry.envelope)) return false

    for (const structuralVoid of input.geometry.blockingVoids) {
      if (capsuleIntersectsGeometry(start, end, padding, structuralVoid.geometry)) return false
    }
    for (const room of input.geometry.rooms) {
      if (!capsuleIntersectsGeometry(start, end, padding, roomPolygon(room))) continue
      if (input.portal?.roomId === room.id
        && isPortalEgress(start, end, input.portal, room, padding)) continue
      return false
    }
    for (const lockedRoute of lockedRoutes) {
      if (lockedRoute.id === input.route.id) continue
      const combinedPadding = padding + routeSafetyPadding(lockedRoute)
      for (let index = 1; index < lockedRoute.path.points.length; index += 1) {
        if (segmentDistanceSquared(
          start,
          end,
          lockedRoute.path.points[index - 1].position,
          lockedRoute.path.points[index].position,
        ) <= combinedPadding * combinedPadding) return false
      }
    }
    return true
  }
}
