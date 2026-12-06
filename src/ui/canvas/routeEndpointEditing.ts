import { polygonWallKey, roomWalls, wallOffset, type PolygonWallBoundary } from '../../domain/roomPortGeometry'
import type { MapDeck, Route, RouteEndpoint, StableId, WallSide, EditorTransaction, EditorCommand, AttachableRouteAnchor } from '../../domain'

/** Reuse a midpoint portal, or create a doorway in the same atomic edit as the connection. */
export function reconnectRouteEndpointToRoom(deck: MapDeck, route: Route, endpoint: RouteEndpoint,
  roomId: StableId, side: WallSide, newDoorId: StableId, boundary?: PolygonWallBoundary): EditorTransaction {
  const room = deck.rooms.find(room => room.id === roomId)
  if (!room) throw new Error('Choose a room for this connection.')
  const wall = roomWalls(room.geometry).find(value => boundary ? value.boundary && polygonWallKey(value.boundary) === polygonWallKey(boundary) : value.side === side)
  if (!wall) throw new Error('Choose an existing horizontal or vertical room wall.')
  const position = {x:Math.round((wall.a.x+wall.b.x)/2),y:Math.round((wall.a.y+wall.b.y)/2)}
  const offset = room.geometry.kind === 'rect' ? .5 : wallOffset(wall,position)
  const matches = (port: typeof room.ports[number]) => port.side === wall.side && port.offset === offset && (port.boundary ? polygonWallKey(port.boundary) : undefined) === (wall.boundary ? polygonWallKey(wall.boundary) : undefined)
  const current = endpoint === 'start' ? route.startAnchor : route.endAnchor
  const currentPort = current.kind === 'roomPort' && current.roomId === room.id
    ? room.ports.find(port => port.id === current.portId)
    : current.kind === 'door' && current.roomId === room.id
      ? room.ports.find(port => port.doorId === current.doorId) : undefined
  const port = currentPort && matches(currentPort)
    ? currentPort : room.ports.find(matches)
  const commands: EditorCommand[] = []
  let anchor: AttachableRouteAnchor
  if (port) {
    // Preserve the current anchor kind when the user chooses its existing portal.
    if ((current.kind === 'roomPort' && current.roomId === room.id && current.portId === port.id)
      || (current.kind === 'door' && current.roomId === room.id && current.doorId === port.doorId)) {
      anchor = current
    } else {
      anchor = port.doorId
        ? { kind: 'door', roomId: room.id, doorId: port.doorId }
        : { kind: 'roomPort', roomId: room.id, portId: port.id }
    }
  } else {
    commands.push({ type: 'CreateDoor', deckId: deck.id, doorId: newDoorId, roomId: room.id,
      side:wall.side, offset, boundary:wall.boundary, semantic: 'standard' })
    anchor = { kind: 'door', roomId: room.id, doorId: newDoorId }
  }
  commands.push({ type: 'AttachRouteEndpoint', deckId: deck.id, routeId: route.id, endpoint, anchor })
  return { commands }
}
