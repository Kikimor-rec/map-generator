import type { IntPoint } from '../../geometry/types'
import type { Room, WallSide } from '../../domain/mapDocumentV2'
import { roomWalls, wallOffset, type PolygonWallBoundary } from '../../domain/roomPortGeometry'

/** Pick actual cardinal boundary segments, including courtyard walls. */
export function nearestCanonicalDoorWall(room: Room, point: IntPoint, tolerance: number): {
  side: WallSide; offset: number; boundary?: PolygonWallBoundary; distance: number
} | null {
  const halfOpening = 384
  const choices = roomWalls(room.geometry).flatMap(wall => {
    const vertical = wall.a.x === wall.b.x
    const lo = vertical ? Math.min(wall.a.y,wall.b.y) : Math.min(wall.a.x,wall.b.x)
    const hi = vertical ? Math.max(wall.a.y,wall.b.y) : Math.max(wall.a.x,wall.b.x)
    if (hi-lo < halfOpening*2+1) return []
    const t = Math.round(Math.max(lo+halfOpening,Math.min(hi-halfOpening,vertical ? point.y : point.x)))
    const position = vertical ? {x:wall.a.x,y:t} : {x:t,y:wall.a.y}
    const distance = Math.hypot(position.x-point.x,position.y-point.y)
    return distance > tolerance ? [] : [{side:wall.side,offset:wallOffset(wall,position),...(wall.boundary ? {boundary:wall.boundary} : {}),distance}]
  }).sort((a,b)=>a.distance-b.distance)
  return choices[0] ?? null
}
