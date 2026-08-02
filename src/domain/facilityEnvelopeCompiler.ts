import { rasterizePolygonGeometry } from '../geometry/rasterize'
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

// Source bytes cover one copied reference plus one sort-workspace reference.
// Vertex bytes conservatively reserve the removed segment-record footprint so
// validation cannot add retained per-vertex state without crossing this gate.
const FIXED_LIVE_BYTES = 1024
const VERTEX_BOOKKEEPING_BYTES = 64
const SORTED_SOURCE_BYTES = 16
const MASK_LIVE_BYTES_PER_CELL = 6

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

function segmentIntersection(
  leftStart: IntPoint,
  leftEnd: IntPoint,
  rightStart: IntPoint,
  rightEnd: IntPoint,
): 'none' | 'point' | 'overlap' {
  const leftHorizontal = leftStart.y === leftEnd.y
  const rightHorizontal = rightStart.y === rightEnd.y
  if (leftHorizontal === rightHorizontal) {
    const sameLine = leftHorizontal
      ? leftStart.y === rightStart.y
      : leftStart.x === rightStart.x
    if (!sameLine) return 'none'

    const leftAxisStart = leftHorizontal ? leftStart.x : leftStart.y
    const leftAxisEnd = leftHorizontal ? leftEnd.x : leftEnd.y
    const rightAxisStart = rightHorizontal ? rightStart.x : rightStart.y
    const rightAxisEnd = rightHorizontal ? rightEnd.x : rightEnd.y
    const overlapStart = Math.max(
      Math.min(leftAxisStart, leftAxisEnd),
      Math.min(rightAxisStart, rightAxisEnd),
    )
    const overlapEnd = Math.min(
      Math.max(leftAxisStart, leftAxisEnd),
      Math.max(rightAxisStart, rightAxisEnd),
    )

    if (overlapStart > overlapEnd) return 'none'
    return overlapStart === overlapEnd ? 'point' : 'overlap'
  }

  const horizontalStart = leftHorizontal ? leftStart : rightStart
  const horizontalEnd = leftHorizontal ? leftEnd : rightEnd
  const verticalStart = leftHorizontal ? rightStart : leftStart
  const verticalEnd = leftHorizontal ? rightEnd : leftEnd
  const intersects =
    verticalStart.x >= Math.min(horizontalStart.x, horizontalEnd.x) &&
    verticalStart.x <= Math.max(horizontalStart.x, horizontalEnd.x) &&
    horizontalStart.y >= Math.min(verticalStart.y, verticalEnd.y) &&
    horizontalStart.y <= Math.max(verticalStart.y, verticalEnd.y)

  return intersects ? 'point' : 'none'
}

function assertSimpleRing(ring: Ring, label: string): void {
  for (let index = 0; index < ring.length; index += 1) {
    const start = ring[index]
    const end = ring[(index + 1) % ring.length]
    if (start.x === end.x && start.y === end.y) {
      fail('facility-compiler-zero-edge', `${label} edge ${index} has zero length`)
    }
    if (start.x !== end.x && start.y !== end.y) {
      fail('facility-compiler-diagonal-edge', `${label} edge ${index} is not orthogonal`)
    }
  }

  for (let left = 0; left < ring.length; left += 1) {
    for (let right = left + 1; right < ring.length; right += 1) {
      const adjacent = right === left + 1 || (left === 0 && right === ring.length - 1)
      const intersection = segmentIntersection(
        ring[left],
        ring[(left + 1) % ring.length],
        ring[right],
        ring[(right + 1) % ring.length],
      )
      if ((!adjacent && intersection !== 'none') || intersection === 'overlap') {
        fail('facility-compiler-self-intersection', `${label} intersects itself`)
      }
    }
  }

  if (ringAreaTwice(ring) === 0n) {
    fail('facility-compiler-zero-area', `${label} has zero area`)
  }
}

function assertPolygon(polygon: Polygon, label: string): void {
  assertSimpleRing(polygon.outer, `${label}.outer`)
  polygon.holes?.forEach((hole, index) => {
    assertSimpleRing(hole, `${label}.holes[${index}]`)
  })
}

function assertSource(source: FacilityCompilerGeometrySource, label: string): void {
  source.geometry.polygons.forEach((polygon, index) => {
    assertPolygon(polygon, `${label}.geometry.polygons[${index}]`)
  })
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

export function validateFacilityCompilerInputV1(
  input: FacilityCompilerInput,
): FacilityCompilerBounds {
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

  const liveBytes =
    FIXED_LIVE_BYTES +
    preflight.vertexCount * VERTEX_BOOKKEEPING_BYTES +
    preflight.sourceCount * SORTED_SOURCE_BYTES +
    area * MASK_LIVE_BYTES_PER_CELL
  if (!Number.isSafeInteger(liveBytes) || liveBytes > FACILITY_COMPILER_V1.maxLiveBytes) {
    fail('facility-compiler-live-storage-budget', 'aggregate live storage exceeds the compiler limit')
  }

  const bounds = {
    origin: { x: preflight.minX, y: preflight.minY },
    width,
    height,
  }
  buildFacilityUnionMaskV1(input, bounds)
  return bounds
}
