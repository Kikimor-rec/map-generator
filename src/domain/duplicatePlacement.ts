import type { MapDeck } from './mapDocumentV2'
import type { ObjectCopyPlan } from './editorObjectCopy'
import type { IntPoint } from '../geometry/types'

export const MAX_DUPLICATE_PLACEMENTS = 2048
const U = 1024

/** A bounded deterministic search uses nearby obstacles and hull edges as candidates. */
export function duplicatePlacementOffsets(deck: MapDeck, plan: ObjectCopyPlan): readonly IntPoint[] {
  if (!plan.rooms.length && !plan.routes.length && !plan.junctions.length && !plan.props.length) return [{ x: U, y: U }]
  const points = [
    ...plan.rooms.flatMap(room => room.geometry.kind === 'rect' ? [room.geometry, { x: room.geometry.x + room.geometry.width, y: room.geometry.y + room.geometry.height }]
      : room.geometry.geometry.polygons.flatMap(polygon => polygon.outer)),
    ...plan.routes.flatMap(route => route.path.points.map(point => point.position)),
    ...plan.junctions.map(value => value.position),
    ...plan.props.filter(prop => !prop.roomId).flatMap(prop => [
      { x: prop.position.x - prop.width, y: prop.position.y - prop.height },
      { x: prop.position.x + prop.width, y: prop.position.y + prop.height },
    ]),
  ]
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const point of points) { minX = Math.min(minX, point.x); minY = Math.min(minY, point.y); maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y) }
  const xs = new Set<number>([0, U, -U, Math.ceil((maxX - minX) / U) * U + U, -Math.ceil((maxX - minX) / U) * U - U])
  const ys = new Set<number>([0, U, -U, Math.ceil((maxY - minY) / U) * U + U, -Math.ceil((maxY - minY) / U) * U - U])
  for (let distance = 2; distance <= 8; distance++) { xs.add(distance * U); xs.add(-distance * U); ys.add(distance * U); ys.add(-distance * U) }
  const add = (set: Set<number>, value: number) => { if (Number.isSafeInteger(value)) set.add(value) }
  const square = (value: number) => BigInt(value) ** 2n
  const nearby = deck.rooms.filter(room => room.geometry.kind === 'rect').sort((a, b) => {
    if (a.geometry.kind !== 'rect' || b.geometry.kind !== 'rect') return 0
    const left = square(a.geometry.x - minX) + square(a.geometry.y - minY)
    const right = square(b.geometry.x - minX) + square(b.geometry.y - minY)
    return left < right ? -1 : left > right ? 1 : a.id.localeCompare(b.id)
  }).slice(0, 32)
  for (const room of nearby) if (room.geometry.kind === 'rect') {
    add(xs, Math.floor((room.geometry.x - maxX - U) / U) * U)
    add(xs, Math.ceil((room.geometry.x + room.geometry.width - minX + U) / U) * U)
    add(ys, Math.floor((room.geometry.y - maxY - U) / U) * U)
    add(ys, Math.ceil((room.geometry.y + room.geometry.height - minY + U) / U) * U)
  }
  // Sample every outer boundary, including non-rectangular envelopes, without a span-sized grid.
  for (const point of deck.facilityEnvelope.geometry.polygons.flatMap(polygon => polygon.outer).slice(0, 64)) {
    add(xs, Math.ceil((point.x - minX) / U) * U); add(xs, Math.floor((point.x - maxX) / U) * U)
    add(ys, Math.ceil((point.y - minY) / U) * U); add(ys, Math.floor((point.y - maxY) / U) * U)
  }
  const limit = (values: Set<number>) => [...values].filter(Number.isSafeInteger).sort((a, b) => Math.abs(a) - Math.abs(b) || b - a).slice(0, 128)
  const result = limit(xs).flatMap(x => limit(ys).map(y => ({ x, y }))).filter(point => point.x || point.y)
  result.sort((a, b) => {
    const left = square(a.x) + square(a.y), right = square(b.x) + square(b.y)
    return left < right ? -1 : left > right ? 1 : b.x - a.x || b.y - a.y
  })
  return [{ x: U, y: U }, ...result.filter(point => point.x !== U || point.y !== U)].slice(0, MAX_DUPLICATE_PLACEMENTS)
}
