import { getEntityLayerState } from './editorLayers'
import type { EditorPreset } from './editorPresets'
import { getRoomPortPosition, type MapDeck, type Room, type RoomPort, type StableId, type WallSide } from './mapDocumentV2'
import type { IntPoint } from '../geometry/types'

export type PresetDockTarget =
  | { readonly kind: 'roomPort'; readonly roomId: StableId; readonly portId: StableId }
  | { readonly kind: 'routeEndpoint'; readonly routeId: StableId; readonly endpoint: 'start' | 'end' }
export interface PresetDocking {
  readonly sourceRoomId: StableId
  readonly sourcePortId: StableId
  readonly target: PresetDockTarget
}
export interface PresetDockCandidate {
  readonly position: IntPoint
  readonly sourcePosition: IntPoint
  readonly targetPosition: IntPoint
  readonly docking: PresetDocking
  readonly label: string
  readonly distance: number
}
export const PRESET_DOCK_GAP = 2048
const normals: Record<WallSide, IntPoint> = { north: { x: 0, y: -1 }, south: { x: 0, y: 1 }, east: { x: 1, y: 0 }, west: { x: -1, y: 0 } }
const anchorDeck = (preset: EditorPreset) => preset.document.decks.find(deck => deck.id === (preset.schemaVersion === 2 ? preset.anchorDeckId : preset.document.decks[0].id))!
interface DockPort {
  readonly room: Room
  readonly port: RoomPort
  readonly position: IntPoint
  readonly normal: IntPoint
}
function ports(deck: MapDeck, visibleOnly: boolean): readonly DockPort[] {
  return deck.rooms.flatMap(room => {
    if (visibleOnly && !getEntityLayerState(deck, 'room', room.id).visible) return []
    return room.ports.filter(port => !port.routeIds.length && (!visibleOnly || getEntityLayerState(deck, 'port', port.id).visible)
      && (!visibleOnly || !port.doorId || getEntityLayerState(deck, 'door', port.doorId).visible))
      .map(port => ({ room, port, position: getRoomPortPosition(room.geometry, port), normal: normals[port.side] }))
  })
}
function freeEndpoints(deck: MapDeck, visibleOnly: boolean) {
  return deck.routes.flatMap(route => {
    if (visibleOnly && !getEntityLayerState(deck, 'route', route.id, route.layerId).visible) return []
    return (['start', 'end'] as const).flatMap(endpoint => {
      const anchor = endpoint === 'start' ? route.startAnchor : route.endAnchor
      if (anchor.kind !== 'free') return []
      const index = endpoint === 'start' ? 0 : route.path.points.length - 1
      const position = route.path.points[index].position
      const neighbour = route.path.points[index + (endpoint === 'start' ? 1 : -1)].position
      const normal = { x: Math.sign(position.x - neighbour.x), y: Math.sign(position.y - neighbour.y) }
      if (Math.abs(normal.x) + Math.abs(normal.y) !== 1) return []
      return [{ target: { kind: 'routeEndpoint' as const, routeId: route.id, endpoint }, position, normal, label: 'Free corridor end' }]
    })
  })
}
function translation(source: DockPort, target: {position: IntPoint; normal: IntPoint; target: PresetDockTarget}) {
  if (source.normal.x !== -target.normal.x || source.normal.y !== -target.normal.y) return null
  const gap = target.target.kind === 'roomPort' ? PRESET_DOCK_GAP : 0
  return { x: target.position.x + target.normal.x * gap - source.position.x, y: target.position.y + target.normal.y * gap - source.position.y }
}
/** Geometry-only ranking; the editor transaction supplies exact locks/routing validation. */
export function findPresetDockingCandidate(preset: EditorPreset, deck: MapDeck, pointer: IntPoint, radius: number): PresetDockCandidate | null {
  if (!Number.isFinite(radius) || radius < 0) return null
  const targets = [
    ...ports(deck, true).map(value => ({ target: { kind: 'roomPort' as const, roomId: value.room.id, portId: value.port.id }, position: value.position, normal: value.normal, label: value.room.name })),
    ...freeEndpoints(deck, true),
  ]
  let best: PresetDockCandidate | null = null, bestKey = ''
  for (const source of ports(anchorDeck(preset), true)) for (const target of targets) {
    const position = translation(source, target)
    if (!position || !Number.isSafeInteger(position.x) || !Number.isSafeInteger(position.y)) continue
    const distance = Math.hypot(position.x - pointer.x, position.y - pointer.y)
    if (distance > radius) continue
    const docking = { sourceRoomId: source.room.id, sourcePortId: source.port.id, target: target.target }
    const key = JSON.stringify(docking)
    if (!best || distance < best.distance || distance === best.distance && key < bestKey) {
      best = { position, docking, distance, label: target.label, targetPosition: target.position,
        sourcePosition: { x: source.position.x + position.x, y: source.position.y + position.y } }
      bestKey = key
    }
  }
  return best
}
/** Re-resolve references against the committed source; callers cannot spoof alignment. */
export function resolvePresetDockingGeometry(preset: EditorPreset, deck: MapDeck, docking: PresetDocking) {
  const sourceDeck = anchorDeck(preset), source = ports(sourceDeck, false).find(value => value.room.id === docking.sourceRoomId && value.port.id === docking.sourcePortId)
  if (!source) throw new TypeError('Choose an unused port on the preset anchor floor')
  const checkHatch = (floor: MapDeck, port: RoomPort) => {
    const door = port.doorId && floor.doors.find(value => value.id === port.doorId)
    if (door && (door.exterior || door.pressureBoundary || door.interlockGroupId)) throw new TypeError('This hatch requires an explicit pressure connection. Use free placement.')
  }
  checkHatch(sourceDeck, source.port)
  const target = docking.target.kind === 'roomPort'
    ? ports(deck, false).filter(value => docking.target.kind === 'roomPort' && value.room.id === docking.target.roomId && value.port.id === docking.target.portId)
      .map(value => { checkHatch(deck, value.port); return { target: docking.target, position: value.position, normal: value.normal } })[0]
    : freeEndpoints(deck, false).find(value => docking.target.kind === 'routeEndpoint' && value.target.routeId === docking.target.routeId && value.target.endpoint === docking.target.endpoint)
  if (!target) throw new TypeError('The docking target is no longer an unused port or free corridor end')
  const position = translation(source, target)
  if (!position) throw new TypeError('Docking ports must face each other')
  return { position, sourcePosition: { x: source.position.x + position.x, y: source.position.y + position.y }, targetPosition: target.position }
}
