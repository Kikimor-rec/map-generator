import type { IntPoint, Ring } from '../../geometry/types'
import type { MapDeck } from '../../domain/mapDocumentV2'

export interface HullTarget { readonly deckId: string; readonly polygonIndex: number; readonly edgeIndex: number }
export function resolveHullTarget(deck: MapDeck, target: HullTarget | null): HullTarget {
  const polygonIndex = target?.deckId === deck.id && deck.facilityEnvelope.geometry.polygons[target.polygonIndex] ? target.polygonIndex : 0
  const ring = deck.facilityEnvelope.geometry.polygons[polygonIndex].outer
  return { deckId: deck.id, polygonIndex, edgeIndex: target?.deckId === deck.id && ring[target.edgeIndex] ? target.edgeIndex : 0 }
}
function shifted(point: IntPoint, delta: IntPoint): IntPoint {
  const result = { x: point.x + delta.x, y: point.y + delta.y }
  if (!Number.isSafeInteger(result.x) || !Number.isSafeInteger(result.y)) throw new RangeError('Hull coordinates exceed safe map units')
  return result
}
export function offsetHullPoints(ring: Ring, indices: readonly number[], delta: IntPoint): Ring {
  if (!Number.isSafeInteger(delta.x) || !Number.isSafeInteger(delta.y) || indices.some(index => !Number.isSafeInteger(index) || !ring[index])) throw new TypeError('Choose an existing hull corner and a valid offset')
  return ring.map((point, index) => indices.includes(index) ? shifted(point, delta) : { ...point })
}
export function splitHullEdge(ring: Ring, index: number): Ring {
  const a = ring[index], b = ring[(index + 1) % ring.length]
  let dx = BigInt(b.x) - BigInt(a.x), dy = BigInt(b.y) - BigInt(a.y)
  let left = dx < 0n ? -dx : dx, right = dy < 0n ? -dy : dy
  while (right) { const rest = left % right; left = right; right = rest }
  if (left < 2n) throw new TypeError('This edge is too short to split on whole map units')
  dx = dx / left * (left / 2n); dy = dy / left * (left / 2n)
  return [...ring.slice(0, index + 1), { x: Number(BigInt(a.x) + dx), y: Number(BigInt(a.y) + dy) }, ...ring.slice(index + 1)]
}
export function removeHullCorner(ring: Ring, index: number): Ring {
  if (ring.length <= 3) throw new TypeError('A hull outline needs at least three corners')
  return ring.filter((_, i) => i !== index)
}
export function addHullBay(ring: Ring, index: number, depth: number): Ring {
  const a = ring[index], b = ring[(index + 1) % ring.length]
  if (!Number.isSafeInteger(depth) || depth <= 0) throw new TypeError('Enter a positive bay depth in whole map units')
  if (a.x !== b.x && a.y !== b.y) throw new TypeError('Add a bay on a horizontal or vertical edge')
  const area = ring.reduce((sum, p, i) => sum + BigInt(p.x) * BigInt(ring[(i + 1) % ring.length].y) - BigInt(ring[(i + 1) % ring.length].x) * BigInt(p.y), 0n)
  const sign = area > 0n ? 1 : -1
  const delta = a.x === b.x ? { x: Math.sign(b.y - a.y) * sign * depth, y: 0 } : { x: 0, y: -Math.sign(b.x - a.x) * sign * depth }
  return [...ring.slice(0, index + 1), shifted(a, delta), shifted(b, delta), ...ring.slice(index + 1)]
}
