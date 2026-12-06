import type { MapDeck, StableId } from './mapDocumentV2'

export function isAirlockChamber(deck: MapDeck, roomId: StableId): boolean {
  return deck.pressure?.interlockGroups.some(group => group.chamberRoomId === roomId) ?? false
}

/** Hatch ownership may be on a neighbouring room; it does not make that room part of deletion. */
export function airlockDeletionPlan(deck: MapDeck, roomId: StableId) {
  const groups = deck.pressure?.interlockGroups.filter(group => group.chamberRoomId === roomId) ?? []
  if (!groups.length) throw new TypeError('Choose an airlock chamber to delete its complete interlock assembly')
  const groupIds = new Set(groups.map(group => group.id))
  const doorIds = new Set(deck.doors.filter(door => door.roomId === roomId ||
    door.interlockGroupId !== undefined && groupIds.has(door.interlockGroupId)).map(door => door.id))
  const doors = deck.doors.filter(door => doorIds.has(door.id))
  const compartments = new Set([
    ...deck.rooms.filter(room => room.id === roomId).flatMap(room => room.pressureCompartmentId ? [room.pressureCompartmentId] : []),
    ...doors.flatMap(door => [door.fromCompartmentId, door.toCompartmentId].filter((id): id is StableId => id !== undefined)),
  ])
  const endpoints = deck.routes.flatMap(route => (['start', 'end'] as const).flatMap(endpoint => {
    const anchor = endpoint === 'start' ? route.startAnchor : route.endAnchor
    const removed = (anchor.kind === 'door' || anchor.kind === 'roomPort') && anchor.roomId === roomId ||
      anchor.kind === 'door' && doorIds.has(anchor.doorId) ||
      anchor.kind === 'roomPort' && doors.some(door => door.roomId === anchor.roomId && door.portId === anchor.portId)
    return removed ? [{ routeId: route.id, endpoint }] : []
  }))
  return { groupIds, doorIds, compartments, endpoints }
}
