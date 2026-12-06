import { roomFootprint } from '../../domain/editorRoomGeometry'
import type { Room } from '../../domain/mapDocumentV2'
import type { HullTarget } from './hullEditing'

export interface RoomOutlineTarget extends HullTarget { readonly roomId: string; readonly holeIndex?: number }
export function resolveRoomOutlineTarget(deckId: string, room: Room, target: RoomOutlineTarget | null): RoomOutlineTarget {
  const geometry = roomFootprint(room.geometry), same = target?.deckId === deckId && target.roomId === room.id
  const polygonIndex = same && geometry.polygons[target.polygonIndex] ? target.polygonIndex : 0
  const polygon = geometry.polygons[polygonIndex]
  const holeIndex = same && target.holeIndex !== undefined && polygon.holes?.[target.holeIndex] ? target.holeIndex : undefined
  const ring = holeIndex === undefined ? polygon.outer : polygon.holes![holeIndex]
  return { deckId, roomId: room.id, polygonIndex, holeIndex, edgeIndex: same && ring[target.edgeIndex] ? target.edgeIndex : 0 }
}
