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

type AxisSegment = {
  readonly start: IntPoint
  readonly end: IntPoint
  readonly horizontal: boolean
}

function fail(code: string, message: string): never {
  throw new FacilityCompilerError(code, message)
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
  left: AxisSegment,
  right: AxisSegment,
): 'none' | 'point' | 'overlap' {
  if (left.horizontal === right.horizontal) {
    const sameLine = left.horizontal
      ? left.start.y === right.start.y
      : left.start.x === right.start.x
    if (!sameLine) return 'none'

    const leftStart = left.horizontal ? left.start.x : left.start.y
    const leftEnd = left.horizontal ? left.end.x : left.end.y
    const rightStart = right.horizontal ? right.start.x : right.start.y
    const rightEnd = right.horizontal ? right.end.x : right.end.y
    const overlapStart = Math.max(
      Math.min(leftStart, leftEnd),
      Math.min(rightStart, rightEnd),
    )
    const overlapEnd = Math.min(
      Math.max(leftStart, leftEnd),
      Math.max(rightStart, rightEnd),
    )

    if (overlapStart > overlapEnd) return 'none'
    return overlapStart === overlapEnd ? 'point' : 'overlap'
  }

  const horizontal = left.horizontal ? left : right
  const vertical = left.horizontal ? right : left
  const intersects =
    vertical.start.x >= Math.min(horizontal.start.x, horizontal.end.x) &&
    vertical.start.x <= Math.max(horizontal.start.x, horizontal.end.x) &&
    horizontal.start.y >= Math.min(vertical.start.y, vertical.end.y) &&
    horizontal.start.y <= Math.max(vertical.start.y, vertical.end.y)

  return intersects ? 'point' : 'none'
}

function assertSimpleRing(ring: Ring, label: string): void {
  if (ring.length < 3) {
    fail('facility-compiler-invalid-ring', `${label} must contain at least three points`)
  }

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
  }

  const segments: AxisSegment[] = []
  for (let index = 0; index < ring.length; index += 1) {
    const start = ring[index]
    const end = ring[(index + 1) % ring.length]
    if (start.x === end.x && start.y === end.y) {
      fail('facility-compiler-zero-edge', `${label} edge ${index} has zero length`)
    }
    if (start.x !== end.x && start.y !== end.y) {
      fail('facility-compiler-diagonal-edge', `${label} edge ${index} is not orthogonal`)
    }
    segments.push({ start, end, horizontal: start.y === end.y })
  }

  for (let left = 0; left < segments.length; left += 1) {
    for (let right = left + 1; right < segments.length; right += 1) {
      const adjacent = right === left + 1 || (left === 0 && right === segments.length - 1)
      const intersection = segmentIntersection(segments[left], segments[right])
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
  if (source.geometry.polygons.length === 0) {
    fail('facility-compiler-empty-source', `${label} has no polygons`)
  }
  source.geometry.polygons.forEach((polygon, index) => {
    assertPolygon(polygon, `${label}.geometry.polygons[${index}]`)
  })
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
  const sources = [...input.sections, ...input.connections]
  if (sources.length === 0) {
    fail('facility-compiler-empty-input', 'at least one geometry source is required')
  }

  sources.forEach((source, index) => assertSource(source, `sources[${index}]`))

  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const source of sources) {
    for (const polygon of source.geometry.polygons) {
      for (const ring of [polygon.outer, ...(polygon.holes ?? [])]) {
        for (const point of ring) {
          minX = Math.min(minX, point.x)
          minY = Math.min(minY, point.y)
          maxX = Math.max(maxX, point.x)
          maxY = Math.max(maxY, point.y)
        }
      }
    }
  }

  const width = (maxX - minX) / FACILITY_COMPILER_V1.latticeUnits
  const height = (maxY - minY) / FACILITY_COMPILER_V1.latticeUnits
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

  // Union + current source mask + connectivity queue remain live together.
  if (area * 6 > FACILITY_COMPILER_V1.maxLiveBytes) {
    fail('facility-compiler-live-storage-budget', 'live mask storage exceeds the compiler limit')
  }

  const bounds = { origin: { x: minX, y: minY }, width, height }
  buildFacilityUnionMaskV1(input, bounds)
  return bounds
}
