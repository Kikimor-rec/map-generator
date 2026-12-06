import type { IntPoint } from '../../domain'

function validPath(points: readonly IntPoint[]) {
  return points.every((point, index) => Number.isSafeInteger(point.x) && Number.isSafeInteger(point.y)
    && (index === 0 || (point.x === points[index - 1].x) !== (point.y === points[index - 1].y)))
}

/** Keep fixed endpoints in place while stretching the two neighboring segments. */
export function offsetInteriorRouteSegment(points: readonly IntPoint[], index: number, delta: number): IntPoint[] | null {
  if (index < 1 || index >= points.length - 2 || !Number.isInteger(index)) return null
  const result = points.map(point => ({ ...point }))
  const axis = points[index].y === points[index + 1].y ? 'y' : 'x'
  result[index][axis] += delta
  result[index + 1][axis] += delta
  return validPath(result) ? result : null
}

/** Insert a rectangular dogleg without moving the route's anchored endpoints. */
export function insertRouteDetour(points: readonly IntPoint[], offset: number): IntPoint[] | null {
  if (!validPath(points) || !Number.isSafeInteger(offset) || offset === 0) return null
  const segments = points.slice(1).map((end, index) => ({
    index, length: Math.abs(end.x - points[index].x) + Math.abs(end.y - points[index].y),
  })).sort((a, b) => b.length - a.length)
  for (const { index, length } of segments) {
    const a = Math.round(length / 3 / 512) * 512
    const b = Math.round(length * 2 / 3 / 512) * 512
    if (a <= 0 || b >= length || a >= b) continue
    const start = points[index], end = points[index + 1]
    const horizontal = start.y === end.y
    const direction = Math.sign(horizontal ? end.x - start.x : end.y - start.y)
    const first = horizontal ? { x: start.x + a * direction, y: start.y } : { x: start.x, y: start.y + a * direction }
    const last = horizontal ? { x: start.x + b * direction, y: start.y } : { x: start.x, y: start.y + b * direction }
    const displaced = (point: IntPoint) => horizontal ? { ...point, y: point.y + offset } : { ...point, x: point.x + offset }
    return [...points.slice(0, index + 1), first, displaced(first), displaced(last), last, ...points.slice(index + 1)].map(point => ({ ...point }))
  }
  return null
}
