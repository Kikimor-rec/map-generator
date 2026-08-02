import { classifyPointInRing, rasterizePolygonGeometry } from '../geometry/rasterize'
import type {
  IntPoint,
  MultiPolygon,
  Polygon,
  Ring,
} from '../geometry/types'

export const FACILITY_COMPILER_V1 = Object.freeze({
  version: 1 as const,
  latticeUnits: 256,
  maxAxisCells: 4096,
  maxAreaCells: 4_194_304,
  maxLiveBytes: 32 * 1024 * 1024,
})

export interface FacilityCompilerGeometrySource {
  readonly id: string
  readonly geometry: MultiPolygon
}

export interface FacilityCompilerInput {
  readonly sections: readonly FacilityCompilerGeometrySource[]
  readonly connections: readonly FacilityCompilerGeometrySource[]
}

export interface FacilityCompilerBounds {
  readonly origin: IntPoint
  readonly width: number
  readonly height: number
}

export class FacilityCompilerError extends TypeError {
  constructor(readonly code: string, message: string) {
    super(`${code}: ${message}`)
    this.name = 'FacilityCompilerError'
  }
}

interface FacilityCompilerPreflight {
  readonly sourceCount: number
  readonly vertexCount: number
  readonly minX: number
  readonly minY: number
  readonly maxX: number
  readonly maxY: number
}

interface PreparedFacilityCompiler {
  readonly bounds: FacilityCompilerBounds
  readonly mask: Uint8Array
  readonly bookkeepingBytes: number
}

// Source bytes cover one copied reference plus one sort-workspace reference.
// Vertex bytes conservatively reserve the removed segment-record footprint so
// validation cannot add retained per-vertex state without crossing this gate.
const FIXED_LIVE_BYTES = 1024
const VERTEX_BOOKKEEPING_BYTES = 64
const SORTED_SOURCE_BYTES = 16
const MASK_LIVE_BYTES_PER_CELL = 6
const CONTOUR_POINT_LIVE_BYTES = 96
const CONTOUR_RING_LIVE_BYTES = 64
const CONTOUR_POLYGON_LIVE_BYTES = 64

const TOP = 1
const RIGHT = 2
const BOTTOM = 4
const LEFT = 8
const DIRECTIONS = [TOP, RIGHT, BOTTOM, LEFT] as const
type BoundaryDirection = typeof DIRECTIONS[number]

function fail(code: string, message: string): never {
  throw new FacilityCompilerError(code, message)
}

function assertBookkeepingBudget(sourceCount: number, vertexCount: number): void {
  const bookkeepingBytes =
    FIXED_LIVE_BYTES +
    vertexCount * VERTEX_BOOKKEEPING_BYTES +
    sourceCount * SORTED_SOURCE_BYTES
  if (
    !Number.isSafeInteger(bookkeepingBytes) ||
    bookkeepingBytes > FACILITY_COMPILER_V1.maxLiveBytes
  ) {
    fail('facility-compiler-live-storage-budget', 'input bookkeeping exceeds the compiler limit')
  }
}

function ringAreaTwice(ring: Ring): bigint {
  let area = 0n

  for (let index = 0; index < ring.length; index += 1) {
    const current = ring[index]
    const next = ring[(index + 1) % ring.length]
    area += BigInt(current.x) * BigInt(next.y) - BigInt(next.x) * BigInt(current.y)
  }

  return area
}

interface OrthogonalEdge {
  readonly index: number
  readonly horizontal: boolean
  readonly fixed: number
  readonly minimum: number
  readonly maximum: number
}

function adjacentEdges(left: number, right: number, edgeCount: number): boolean {
  return Math.abs(left - right) === 1 || Math.abs(left - right) === edgeCount - 1
}

function assertNoCollinearIntersections(
  groups: ReadonlyMap<number, readonly OrthogonalEdge[]>,
  edgeCount: number,
  label: string,
): void {
  for (const edges of groups.values()) {
    const sorted = [...edges].sort((left, right) =>
      left.minimum - right.minimum || left.maximum - right.maximum || left.index - right.index)
    for (let index = 1; index < sorted.length; index += 1) {
      const previous = sorted[index - 1]
      const current = sorted[index]
      if (current.minimum > previous.maximum) continue
      const adjacentEndpoint = current.minimum === previous.maximum
        && adjacentEdges(previous.index, current.index, edgeCount)
      if (!adjacentEndpoint) {
        fail('facility-compiler-self-intersection', `${label} intersects itself`)
      }
    }
  }
}

function lowerBound(values: readonly number[], target: number): number {
  let low = 0
  let high = values.length
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2)
    if (values[middle] < target) low = middle + 1
    else high = middle
  }
  return low
}

function upperBound(values: readonly number[], target: number): number {
  let low = 0
  let high = values.length
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2)
    if (values[middle] <= target) low = middle + 1
    else high = middle
  }
  return low
}

function assertNoCrossAxisIntersections(
  edges: readonly OrthogonalEdge[],
  label: string,
): void {
  const horizontal = edges.filter(edge => edge.horizontal)
  const vertical = edges.filter(edge => !edge.horizontal)
  const yValues = [...new Set(horizontal.map(edge => edge.fixed))].sort((left, right) => left - right)
  const yIndexes = new Map(yValues.map((value, index) => [value, index + 1]))
  const tree = new Int32Array(yValues.length + 1)
  const update = (index: number, delta: number): void => {
    for (let cursor = index; cursor < tree.length; cursor += cursor & -cursor) tree[cursor] += delta
  }
  const prefix = (index: number): number => {
    let total = 0
    for (let cursor = index; cursor > 0; cursor -= cursor & -cursor) total += tree[cursor]
    return total
  }
  const additions = [...horizontal].sort((left, right) =>
    left.minimum - right.minimum || left.index - right.index)
  const removals = [...horizontal].sort((left, right) =>
    left.maximum - right.maximum || left.index - right.index)
  const queries = [...vertical].sort((left, right) =>
    left.fixed - right.fixed || left.index - right.index)
  let added = 0
  let removed = 0

  for (const query of queries) {
    while (added < additions.length && additions[added].minimum <= query.fixed) {
      update(yIndexes.get(additions[added].fixed)!, 1)
      added += 1
    }
    while (removed < removals.length && removals[removed].maximum < query.fixed) {
      update(yIndexes.get(removals[removed].fixed)!, -1)
      removed += 1
    }
    const first = lowerBound(yValues, query.minimum)
    const last = upperBound(yValues, query.maximum)
    const intersections = prefix(last) - prefix(first)
    if (intersections === 0) continue

    const adjacentHorizontal = new Set<number>()
    for (const candidateIndex of [
      (query.index + edges.length - 1) % edges.length,
      (query.index + 1) % edges.length,
    ]) {
      const candidate = edges[candidateIndex]
      if (candidate.horizontal
        && query.fixed >= candidate.minimum && query.fixed <= candidate.maximum
        && candidate.fixed >= query.minimum && candidate.fixed <= query.maximum) {
        adjacentHorizontal.add(candidate.index)
      }
    }
    if (intersections > adjacentHorizontal.size) {
      fail('facility-compiler-self-intersection', `${label} intersects itself`)
    }
  }
}

function assertSimpleRing(ring: Ring, label: string): void {
  const edges: OrthogonalEdge[] = []
  const horizontalGroups = new Map<number, OrthogonalEdge[]>()
  const verticalGroups = new Map<number, OrthogonalEdge[]>()
  for (let index = 0; index < ring.length; index += 1) {
    const start = ring[index]
    const end = ring[(index + 1) % ring.length]
    if (start.x === end.x && start.y === end.y) {
      fail('facility-compiler-zero-edge', `${label} edge ${index} has zero length`)
    }
    if (start.x !== end.x && start.y !== end.y) {
      fail('facility-compiler-diagonal-edge', `${label} edge ${index} is not orthogonal`)
    }
    const horizontal = start.y === end.y
    const edge = {
      index,
      horizontal,
      fixed: horizontal ? start.y : start.x,
      minimum: Math.min(horizontal ? start.x : start.y, horizontal ? end.x : end.y),
      maximum: Math.max(horizontal ? start.x : start.y, horizontal ? end.x : end.y),
    }
    edges.push(edge)
    const groups = horizontal ? horizontalGroups : verticalGroups
    const group = groups.get(edge.fixed)
    if (group) group.push(edge)
    else groups.set(edge.fixed, [edge])
  }

  assertNoCollinearIntersections(horizontalGroups, ring.length, label)
  assertNoCollinearIntersections(verticalGroups, ring.length, label)
  assertNoCrossAxisIntersections(edges, label)

  if (ringAreaTwice(ring) === 0n) {
    fail('facility-compiler-zero-area', `${label} has zero area`)
  }
}

function ringEdges(ring: Ring): OrthogonalEdge[] {
  return ring.map((start, index) => {
    const end = ring[(index + 1) % ring.length]
    const horizontal = start.y === end.y
    return {
      index,
      horizontal,
      fixed: horizontal ? start.y : start.x,
      minimum: Math.min(horizontal ? start.x : start.y, horizontal ? end.x : end.y),
      maximum: Math.max(horizontal ? start.x : start.y, horizontal ? end.x : end.y),
    }
  })
}

function collinearSetsContact(
  left: readonly OrthogonalEdge[],
  right: readonly OrthogonalEdge[],
): boolean {
  const rightGroups = new Map<number, OrthogonalEdge[]>()
  for (const edge of right) {
    const group = rightGroups.get(edge.fixed)
    if (group) group.push(edge)
    else rightGroups.set(edge.fixed, [edge])
  }
  const leftGroups = new Map<number, OrthogonalEdge[]>()
  for (const edge of left) {
    const group = leftGroups.get(edge.fixed)
    if (group) group.push(edge)
    else leftGroups.set(edge.fixed, [edge])
  }
  for (const [fixed, leftGroup] of leftGroups) {
    const rightGroup = rightGroups.get(fixed)
    if (!rightGroup) continue
    const leftSorted = [...leftGroup].sort((a, b) => a.minimum - b.minimum)
    const rightSorted = [...rightGroup].sort((a, b) => a.minimum - b.minimum)
    let leftIndex = 0
    let rightIndex = 0
    while (leftIndex < leftSorted.length && rightIndex < rightSorted.length) {
      const a = leftSorted[leftIndex]
      const b = rightSorted[rightIndex]
      if (Math.max(a.minimum, b.minimum) <= Math.min(a.maximum, b.maximum)) return true
      if (a.maximum < b.maximum) leftIndex += 1
      else rightIndex += 1
    }
  }
  return false
}

function crossAxisSetsContact(
  horizontal: readonly OrthogonalEdge[],
  vertical: readonly OrthogonalEdge[],
): boolean {
  if (horizontal.length === 0 || vertical.length === 0) return false
  const yValues = [...new Set(horizontal.map(edge => edge.fixed))].sort((a, b) => a - b)
  const yIndexes = new Map(yValues.map((value, index) => [value, index + 1]))
  const tree = new Int32Array(yValues.length + 1)
  const update = (index: number, delta: number): void => {
    for (let cursor = index; cursor < tree.length; cursor += cursor & -cursor) tree[cursor] += delta
  }
  const prefix = (index: number): number => {
    let total = 0
    for (let cursor = index; cursor > 0; cursor -= cursor & -cursor) total += tree[cursor]
    return total
  }
  const additions = [...horizontal].sort((a, b) => a.minimum - b.minimum)
  const removals = [...horizontal].sort((a, b) => a.maximum - b.maximum)
  const queries = [...vertical].sort((a, b) => a.fixed - b.fixed)
  let added = 0
  let removed = 0
  for (const query of queries) {
    while (added < additions.length && additions[added].minimum <= query.fixed) {
      update(yIndexes.get(additions[added].fixed)!, 1)
      added += 1
    }
    while (removed < removals.length && removals[removed].maximum < query.fixed) {
      update(yIndexes.get(removals[removed].fixed)!, -1)
      removed += 1
    }
    const first = lowerBound(yValues, query.minimum)
    const last = upperBound(yValues, query.maximum)
    if (prefix(last) - prefix(first) > 0) return true
  }
  return false
}

function ringBoundariesContact(left: Ring, right: Ring): boolean {
  const leftEdges = ringEdges(left)
  const rightEdges = ringEdges(right)
  const leftHorizontal = leftEdges.filter(edge => edge.horizontal)
  const leftVertical = leftEdges.filter(edge => !edge.horizontal)
  const rightHorizontal = rightEdges.filter(edge => edge.horizontal)
  const rightVertical = rightEdges.filter(edge => !edge.horizontal)
  return collinearSetsContact(leftHorizontal, rightHorizontal)
    || collinearSetsContact(leftVertical, rightVertical)
    || crossAxisSetsContact(leftHorizontal, rightVertical)
    || crossAxisSetsContact(rightHorizontal, leftVertical)
}

function pointInPolygonInterior(point: IntPoint, polygon: Polygon): boolean {
  return classifyPointInRing(point, polygon.outer) === 'inside'
    && !(polygon.holes ?? []).some(hole => classifyPointInRing(point, hole) !== 'outside')
}

function polygonInteriorsOverlap(left: Polygon, right: Polygon): boolean {
  if (left.outer.some(point => pointInPolygonInterior(point, right))
    || right.outer.some(point => pointInPolygonInterior(point, left))) return true

  for (const polygon of [left, right]) {
    for (const ring of [polygon.outer, ...(polygon.holes ?? [])]) {
      for (let index = 0; index < ring.length; index += 1) {
        const start = ring[index]
        const end = ring[(index + 1) % ring.length]
        const midpoint = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
        const samples = start.y === end.y
          ? [{ x: midpoint.x, y: midpoint.y - 0.5 }, { x: midpoint.x, y: midpoint.y + 0.5 }]
          : [{ x: midpoint.x - 0.5, y: midpoint.y }, { x: midpoint.x + 0.5, y: midpoint.y }]
        if (samples.some(sample =>
          pointInPolygonInterior(sample, left) && pointInPolygonInterior(sample, right))) return true
      }
    }
  }
  return false
}

function assertPolygon(polygon: Polygon, label: string): void {
  assertSimpleRing(polygon.outer, `${label}.outer`)
  polygon.holes?.forEach((hole, index) => {
    assertSimpleRing(hole, `${label}.holes[${index}]`)
    if (classifyPointInRing(hole[0], polygon.outer) !== 'inside'
      || ringBoundariesContact(hole, polygon.outer)) {
      fail('facility-compiler-hole-ownership', `${label}.holes[${index}] is not strictly inside its outer ring`)
    }
  })
  const holes = polygon.holes ?? []
  for (let left = 0; left < holes.length; left += 1) {
    for (let right = left + 1; right < holes.length; right += 1) {
      if (ringBoundariesContact(holes[left], holes[right])
        || classifyPointInRing(holes[left][0], holes[right]) !== 'outside'
        || classifyPointInRing(holes[right][0], holes[left]) !== 'outside') {
        fail('facility-compiler-hole-overlap', `${label} has overlapping or touching holes`)
      }
    }
  }
}

function assertSource(source: FacilityCompilerGeometrySource, label: string): void {
  source.geometry.polygons.forEach((polygon, index) => {
    assertPolygon(polygon, `${label}.geometry.polygons[${index}]`)
  })
  for (let left = 0; left < source.geometry.polygons.length; left += 1) {
    for (let right = left + 1; right < source.geometry.polygons.length; right += 1) {
      if (polygonInteriorsOverlap(
        source.geometry.polygons[left],
        source.geometry.polygons[right],
      )) {
        fail('facility-compiler-polygon-overlap', `${label} has overlapping polygon interiors`)
      }
    }
  }
}

function preflightFacilityCompilerInputV1(
  input: FacilityCompilerInput,
): FacilityCompilerPreflight {
  const sourceCount = input.sections.length + input.connections.length
  if (sourceCount === 0) {
    fail('facility-compiler-empty-input', 'at least one geometry source is required')
  }
  assertBookkeepingBudget(sourceCount, 0)

  let vertexCount = 0
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  let sourceIndex = 0

  const visitRing = (ring: Ring, label: string): void => {
    if (ring.length < 3) {
      fail('facility-compiler-invalid-ring', `${label} must contain at least three points`)
    }
    vertexCount += ring.length
    if (!Number.isSafeInteger(vertexCount)) {
      fail('facility-compiler-live-storage-budget', 'vertex bookkeeping exceeds the compiler limit')
    }
    assertBookkeepingBudget(sourceCount, vertexCount)

    for (let index = 0; index < ring.length; index += 1) {
      const point = ring[index]
      if (!Number.isSafeInteger(point.x) || !Number.isSafeInteger(point.y)) {
        fail('facility-compiler-unsafe-integer', `${label}[${index}] must use safe integers`)
      }
      if (
        point.x % FACILITY_COMPILER_V1.latticeUnits !== 0 ||
        point.y % FACILITY_COMPILER_V1.latticeUnits !== 0
      ) {
        fail('facility-compiler-off-lattice', `${label}[${index}] is not lattice aligned`)
      }
      minX = Math.min(minX, point.x)
      minY = Math.min(minY, point.y)
      maxX = Math.max(maxX, point.x)
      maxY = Math.max(maxY, point.y)
    }
  }

  const visitSource = (source: FacilityCompilerGeometrySource): void => {
    const label = `sources[${sourceIndex}]`
    sourceIndex += 1
    if (source.geometry.polygons.length === 0) {
      fail('facility-compiler-empty-source', `${label} has no polygons`)
    }
    source.geometry.polygons.forEach((polygon, polygonIndex) => {
      const polygonLabel = `${label}.geometry.polygons[${polygonIndex}]`
      visitRing(polygon.outer, `${polygonLabel}.outer`)
      polygon.holes?.forEach((hole, holeIndex) => {
        visitRing(hole, `${polygonLabel}.holes[${holeIndex}]`)
      })
    })
  }

  input.sections.forEach(visitSource)
  input.connections.forEach(visitSource)

  return { sourceCount, vertexCount, minX, minY, maxX, maxY }
}

function assertConnectedSourceMask(
  mask: Uint8Array,
  bounds: FacilityCompilerBounds,
  source: FacilityCompilerGeometrySource,
): void {
  let occupied = 0
  let first = -1
  for (let index = 0; index < mask.length; index += 1) {
    if (mask[index] === 1) {
      occupied += 1
      if (first === -1) first = index
    }
  }

  if (first === -1) {
    fail('facility-compiler-empty-source', `source ${source.id} occupies no cells`)
  }

  const queue = new Int32Array(occupied)
  queue[0] = first
  mask[first] = 0
  let visited = 0
  let queued = 1

  while (visited < queued) {
    const index = queue[visited]
    visited += 1
    const column = index % bounds.width
    const row = Math.floor(index / bounds.width)

    const left = column > 0 ? index - 1 : -1
    if (left >= 0 && mask[left] === 1) {
      mask[left] = 0
      queue[queued] = left
      queued += 1
    }
    const right = column + 1 < bounds.width ? index + 1 : -1
    if (right >= 0 && mask[right] === 1) {
      mask[right] = 0
      queue[queued] = right
      queued += 1
    }
    const above = row > 0 ? index - bounds.width : -1
    if (above >= 0 && mask[above] === 1) {
      mask[above] = 0
      queue[queued] = above
      queued += 1
    }
    const below = row + 1 < bounds.height ? index + bounds.width : -1
    if (below >= 0 && mask[below] === 1) {
      mask[below] = 0
      queue[queued] = below
      queued += 1
    }
  }

  if (visited !== occupied) {
    fail(
      'facility-compiler-disconnected-source',
      `source ${source.id} is not edge-connected`,
    )
  }
}

function buildFacilityUnionMaskV1(
  input: FacilityCompilerInput,
  bounds: FacilityCompilerBounds,
): Uint8Array {
  const area = bounds.width * bounds.height
  const union = new Uint8Array(area)
  const sources = [...input.sections, ...input.connections].sort((left, right) => (
    left.id < right.id ? -1 : left.id > right.id ? 1 : 0
  ))

  for (const source of sources) {
    const sourceMask = rasterizePolygonGeometry(source.geometry, {
      width: bounds.width,
      height: bounds.height,
      cellSize: FACILITY_COMPILER_V1.latticeUnits,
      origin: bounds.origin,
    })
    for (let index = 0; index < area; index += 1) {
      union[index] ||= sourceMask[index]
    }
    assertConnectedSourceMask(sourceMask, bounds, source)
  }

  return union
}

function prepareFacilityCompilerV1(
  input: FacilityCompilerInput,
): PreparedFacilityCompiler {
  const preflight = preflightFacilityCompilerInputV1(input)
  let sourceIndex = 0
  for (const source of input.sections) {
    assertSource(source, `sources[${sourceIndex}]`)
    sourceIndex += 1
  }
  for (const source of input.connections) {
    assertSource(source, `sources[${sourceIndex}]`)
    sourceIndex += 1
  }

  const width = (preflight.maxX - preflight.minX) / FACILITY_COMPILER_V1.latticeUnits
  const height = (preflight.maxY - preflight.minY) / FACILITY_COMPILER_V1.latticeUnits
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width > FACILITY_COMPILER_V1.maxAxisCells ||
    height > FACILITY_COMPILER_V1.maxAxisCells
  ) {
    fail('facility-compiler-axis-budget', 'mask axis exceeds the compiler limit')
  }

  const area = width * height
  if (!Number.isSafeInteger(area) || area > FACILITY_COMPILER_V1.maxAreaCells) {
    fail('facility-compiler-area-budget', 'mask area exceeds the compiler limit')
  }

  const bookkeepingBytes =
    FIXED_LIVE_BYTES +
    preflight.vertexCount * VERTEX_BOOKKEEPING_BYTES +
    preflight.sourceCount * SORTED_SOURCE_BYTES
  const liveBytes = bookkeepingBytes + area * MASK_LIVE_BYTES_PER_CELL
  if (!Number.isSafeInteger(liveBytes) || liveBytes > FACILITY_COMPILER_V1.maxLiveBytes) {
    fail('facility-compiler-live-storage-budget', 'aggregate live storage exceeds the compiler limit')
  }

  const bounds = {
    origin: { x: preflight.minX, y: preflight.minY },
    width,
    height,
  }
  return {
    bounds,
    mask: buildFacilityUnionMaskV1(input, bounds),
    bookkeepingBytes,
  }
}

function comparePoints(left: IntPoint, right: IntPoint): number {
  return left.x - right.x || left.y - right.y
}

function canonicalizeRing(ring: Ring, clockwise: boolean): Ring {
  const compact = ring.filter((point, index) => {
    const previous = ring[(index + ring.length - 1) % ring.length]
    const next = ring[(index + 1) % ring.length]
    return !(
      (previous.x === point.x && point.x === next.x) ||
      (previous.y === point.y && point.y === next.y)
    )
  })
  if (compact.length < 3) {
    fail('facility-compiler-contour-degenerate', 'traced contour has fewer than three corners')
  }

  const area = ringAreaTwice(compact)
  const correctlyWound = clockwise ? area > 0n : area < 0n
  const wound = correctlyWound ? compact : [...compact].reverse()
  let first = 0
  for (let index = 1; index < wound.length; index += 1) {
    if (comparePoints(wound[index], wound[first]) < 0) first = index
  }

  return [...wound.slice(first), ...wound.slice(0, first)]
}

function compareRings(left: Ring, right: Ring): number {
  const pointOrder = comparePoints(left[0], right[0])
  if (pointOrder !== 0) return pointOrder

  const leftArea = ringAreaTwice(left)
  const rightArea = ringAreaTwice(right)
  const leftAbsoluteArea = leftArea < 0n ? -leftArea : leftArea
  const rightAbsoluteArea = rightArea < 0n ? -rightArea : rightArea
  if (leftAbsoluteArea !== rightAbsoluteArea) {
    return leftAbsoluteArea < rightAbsoluteArea ? -1 : 1
  }
  if (left.length !== right.length) return left.length - right.length
  for (let index = 1; index < left.length; index += 1) {
    const order = comparePoints(left[index], right[index])
    if (order !== 0) return order
  }
  return 0
}

function edgeEnd(
  cell: number,
  direction: BoundaryDirection,
  bounds: FacilityCompilerBounds,
): IntPoint {
  const column = cell % bounds.width
  const row = Math.floor(cell / bounds.width)
  if (direction === TOP) return { x: column + 1, y: row }
  if (direction === RIGHT) return { x: column + 1, y: row + 1 }
  if (direction === BOTTOM) return { x: column, y: row + 1 }
  return { x: column, y: row }
}

function outgoingEdges(
  vertex: IntPoint,
  boundary: Uint8Array,
  bounds: FacilityCompilerBounds,
): readonly [number, BoundaryDirection][] {
  const result: [number, BoundaryDirection][] = []
  const add = (column: number, row: number, direction: BoundaryDirection): void => {
    if (column < 0 || column >= bounds.width || row < 0 || row >= bounds.height) return
    const cell = row * bounds.width + column
    if ((boundary[cell] & direction) !== 0) result.push([cell, direction])
  }

  add(vertex.x, vertex.y, TOP)
  add(vertex.x - 1, vertex.y, RIGHT)
  add(vertex.x - 1, vertex.y - 1, BOTTOM)
  add(vertex.x, vertex.y - 1, LEFT)
  return result
}

function traceMask(
  mask: Uint8Array,
  bounds: FacilityCompilerBounds,
  bookkeepingBytes = FIXED_LIVE_BYTES,
): MultiPolygon {
  const boundary = new Uint8Array(mask.length)
  for (let row = 0; row < bounds.height; row += 1) {
    for (let column = 0; column < bounds.width; column += 1) {
      const cell = row * bounds.width + column
      if (mask[cell] === 0) continue
      if (row === 0 || mask[cell - bounds.width] === 0) boundary[cell] |= TOP
      if (column + 1 === bounds.width || mask[cell + 1] === 0) boundary[cell] |= RIGHT
      if (row + 1 === bounds.height || mask[cell + bounds.width] === 0) boundary[cell] |= BOTTOM
      if (column === 0 || mask[cell - 1] === 0) boundary[cell] |= LEFT
    }
  }

  let pointCount = 0
  let ringCount = 0
  const assertContourBudget = (additionalPoints = 0, additionalRings = 0): void => {
    const liveBytes =
      bookkeepingBytes +
      mask.length * 2 +
      (pointCount + additionalPoints) * CONTOUR_POINT_LIVE_BYTES +
      (ringCount + additionalRings) * CONTOUR_RING_LIVE_BYTES
    if (!Number.isSafeInteger(liveBytes) || liveBytes > FACILITY_COMPILER_V1.maxLiveBytes) {
      fail('facility-compiler-live-storage-budget', 'contour storage exceeds the compiler limit')
    }
  }

  const traced: Ring[] = []
  for (let cell = 0; cell < boundary.length; cell += 1) {
    for (const direction of DIRECTIONS) {
      if ((boundary[cell] & direction) === 0) continue

      const column = cell % bounds.width
      const row = Math.floor(cell / bounds.width)
      const start = direction === TOP
        ? { x: column, y: row }
        : direction === RIGHT
          ? { x: column + 1, y: row }
          : direction === BOTTOM
            ? { x: column + 1, y: row + 1 }
            : { x: column, y: row + 1 }
      assertContourBudget(1, 1)
      const points: IntPoint[] = [{
        x: bounds.origin.x + start.x * FACILITY_COMPILER_V1.latticeUnits,
        y: bounds.origin.y + start.y * FACILITY_COMPILER_V1.latticeUnits,
      }]
      pointCount += 1
      ringCount += 1

      let currentCell = cell
      let currentDirection = direction
      while (true) {
        boundary[currentCell] &= ~currentDirection
        const end = edgeEnd(currentCell, currentDirection, bounds)
        if (end.x === start.x && end.y === start.y) break

        const outgoing = outgoingEdges(end, boundary, bounds)
        const rightTurn = currentDirection === TOP
          ? RIGHT
          : currentDirection === RIGHT
            ? BOTTOM
            : currentDirection === BOTTOM
              ? LEFT
              : TOP
        // A lattice saddle is two corner-touching components, not one branch.
        // Pair each incoming edge with its exact clockwise turn to keep them split.
        const next = outgoing.length === 2
          ? outgoing.find(([, candidateDirection]) => candidateDirection === rightTurn)
          : outgoing[0]
        if (next === undefined || outgoing.length > 2) {
          fail(
            'facility-compiler-contour-branch',
            `boundary vertex (${end.x}, ${end.y}) has ${outgoing.length} outgoing edges`,
          )
        }
        const [nextCell, nextDirection] = next
        if (nextDirection !== currentDirection) {
          assertContourBudget(1)
          points.push({
            x: bounds.origin.x + end.x * FACILITY_COMPILER_V1.latticeUnits,
            y: bounds.origin.y + end.y * FACILITY_COMPILER_V1.latticeUnits,
          })
          pointCount += 1
        }
        currentCell = nextCell
        currentDirection = nextDirection
      }

      const clockwise = ringAreaTwice(points) > 0n
      traced.push(canonicalizeRing(points, clockwise))
    }
  }

  const outers = traced.filter((ring) => ringAreaTwice(ring) > 0n).sort(compareRings)
  const holes = traced.filter((ring) => ringAreaTwice(ring) < 0n).sort(compareRings)
  const polygonBytes = outers.length * CONTOUR_POLYGON_LIVE_BYTES
  if (
    bookkeepingBytes + mask.length * 2 + pointCount * CONTOUR_POINT_LIVE_BYTES +
      ringCount * CONTOUR_RING_LIVE_BYTES + polygonBytes > FACILITY_COMPILER_V1.maxLiveBytes
  ) {
    fail('facility-compiler-live-storage-budget', 'polygon storage exceeds the compiler limit')
  }
  const polygonHoles = outers.map(() => [] as Ring[])
  for (const hole of holes) {
    let owner = -1
    for (let index = 0; index < outers.length; index += 1) {
      if (classifyPointInRing(hole[0], outers[index]) === 'outside') continue
      if (
        owner === -1 ||
        (ringAreaTwice(outers[index]) < ringAreaTwice(outers[owner]))
      ) {
        owner = index
      }
    }
    if (owner === -1) {
      fail('facility-compiler-contour-orphan-hole', 'traced hole has no containing outer ring')
    }
    polygonHoles[owner].push(canonicalizeRing(hole, false))
  }

  return {
    polygons: outers.map((outer, index) => ({
      outer: canonicalizeRing(outer, true),
      holes: polygonHoles[index].sort(compareRings),
    })),
  }
}

export function validateFacilityCompilerInputV1(
  input: FacilityCompilerInput,
): FacilityCompilerBounds {
  return prepareFacilityCompilerV1(input).bounds
}

export function compileFacilityEnvelopeV1(input: FacilityCompilerInput): MultiPolygon {
  const prepared = prepareFacilityCompilerV1(input)
  return traceMask(prepared.mask, prepared.bounds, prepared.bookkeepingBytes)
}
