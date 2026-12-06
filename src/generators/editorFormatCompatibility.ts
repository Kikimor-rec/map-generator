import type {
  DeckLayout,
  LayoutConnectorEndpointAnchor,
  MapJSON,
} from './types'
import { normalizeConnectorRepresentation } from './connectorRepresentation'
import type {
  Corridor,
  CorridorAttachment,
  CorridorEndpointAnchor,
  CorridorJunction,
  CorridorSegment,
  DeckGeometry,
  DeckPressureTopology,
  Door,
  DoorType,
  Room,
  RoomType,
} from '@core/types'
import {
  CorridorStyle as CorridorStyleEnum,
  DoorType as DoorTypeEnum,
  RoomType as RoomTypeEnum,
} from '@core/types'
import { coalesceCorridors } from '@core/corridorCoalesce'
import {
  DEFAULT_COALESCE_SETTINGS,
  DEFAULT_ROUTING_COSTS,
} from '@core/corridorTypes'

export interface RoutingOptions {
  /** Enable corridor coalescing (merge overlapping segments) */
  coalesceEnabled?: boolean
  /** Penalty for each bend in the path */
  bendPenalty?: number
  /** Bonus (negative) for reusing existing corridor segments */
  reuseBonus?: number
  /** Penalty for crossing other corridors */
  crossingPenalty?: number
}

export interface EditorMapData {
  rooms: Room[]
  corridors: Corridor[]
  doors: Door[]
  junctions?: CorridorJunction[]
  geometry?: DeckGeometry
  pressure?: DeckPressureTopology
}

function pathToOrthogonalSegments(path: Array<{ x: number; y: number }>): CorridorSegment[] {
  const segments: CorridorSegment[] = []

  for (let i = 0; i < path.length - 1; i++) {
    const start = { x: path[i].x, y: path[i].y }
    const end = { x: path[i + 1].x, y: path[i + 1].y }

    if (start.x === end.x && start.y === end.y) continue
    if (start.x === end.x || start.y === end.y) {
      segments.push({ start, end })
      continue
    }

    const bend = { x: end.x, y: start.y }
    segments.push({ start, end: bend })
    segments.push({ start: bend, end })
  }

  return segments
}

function segmentsToOrthogonalSegments(
  segments: Array<{ start: { x: number; y: number }; end: { x: number; y: number } }>,
): CorridorSegment[] {
  return segments.flatMap(segment =>
    pathToOrthogonalSegments([segment.start, segment.end]),
  )
}

/** Convert generated MapJSON to editor-compatible format. */
export function convertToEditorFormat(
  mapJson: MapJSON,
  deckIndex = 0,
  routingOptions?: RoutingOptions,
): EditorMapData {
  const deck = mapJson.decks[deckIndex]
  if (!deck) {
    return {
      rooms: [],
      corridors: [],
      doors: [],
      junctions: [],
      geometry: undefined,
      pressure: undefined,
    }
  }

  const routing = {
    coalesceEnabled: routingOptions?.coalesceEnabled ?? true,
    bendPenalty: routingOptions?.bendPenalty ?? DEFAULT_ROUTING_COSTS.bendPenalty,
    reuseBonus: routingOptions?.reuseBonus ?? DEFAULT_ROUTING_COSTS.reuseBonus,
    crossingPenalty: routingOptions?.crossingPenalty ?? DEFAULT_ROUTING_COSTS.crossingPenalty,
  }
  const connectorsWithRepresentation = deck.connectors.map(connector => ({
    connector,
    representation: normalizeConnectorRepresentation(connector),
  }))
  const physicalConnectors = connectorsWithRepresentation.filter(
    entry => entry.representation === 'physical-topology-edge-v1',
  )
  const physicalRoomPortKeys = new Set<string>()

  for (const { connector } of physicalConnectors) {
    for (const anchor of [connector.startAnchor, connector.endAnchor]) {
      if (anchor?.kind === 'roomPort') {
        physicalRoomPortKeys.add(`${anchor.roomId}:${anchor.portId}`)
      }
    }
  }

  const rooms: Room[] = deck.rooms.map(layoutRoom => {
    const roomType = mapRoomTypeId(layoutRoom.roomType)
    const roomDoors: Door[] = layoutRoom.ports
      .filter(port => {
        const hasSemanticDoorData =
          port.doorType !== undefined ||
          port.pressureRole !== undefined ||
          port.pressureBoundary !== undefined ||
          port.interlockGroupId !== undefined ||
          port.exterior !== undefined
        return physicalRoomPortKeys.has(`${layoutRoom.id}:${port.id}`) ||
          hasSemanticDoorData
      })
      .map(port => {
        const doorType = getDoorType(port.doorType ?? 'standard')
        return {
          id: `door-${port.id}`,
          type: doorType,
          position: { x: port.x, y: port.y },
          rotation: getPortWallRotation(port.wall),
          width: 30,
          isOpen: false,
          isLocked: doorType === DoorTypeEnum.Secure,
          securityLevel: doorType === DoorTypeEnum.Secure ? 3 : 0,
          pressureRole: port.pressureRole,
          pressureBoundary: port.pressureBoundary,
          interlockGroupId: port.interlockGroupId,
          fromCompartmentId: port.fromCompartmentId,
          toCompartmentId: port.toCompartmentId,
          exterior: port.exterior,
          boundarySide: port.wall,
        }
      })
    return {
      id: layoutRoom.id,
      type: roomType,
      name: layoutRoom.label,
      bounds: {
        x: layoutRoom.x,
        y: layoutRoom.y,
        width: layoutRoom.width,
        height: layoutRoom.height,
      },
      color: getZoneColor(layoutRoom.zone, mapJson.zones),
      borderColor: undefined,
      doors: roomDoors,
      objects: [],
      metadata: {
        zone: layoutRoom.zone,
        roomType: layoutRoom.roomType,
        circulationRole: layoutRoom.circulationRole ?? 'terminal',
        interruptsBackbone: layoutRoom.interruptsBackbone ?? false,
        pressureCompartmentId: layoutRoom.pressureCompartmentId,
      },
      deckLevel: deckIndex,
      isVisible: true,
      isLocked: false,
    }
  })

  const corridorEntries = connectorsWithRepresentation.map(({ connector, representation }) => {
    const isPhysicalTopologyEdge = representation === 'physical-topology-edge-v1'
    const path = (connector as any).path ?? (connector as any).waypoints ?? []
    const fromRoomId = (connector as any).fromRoomId ??
      (connector as any).fromPort?.roomId ?? connector.fromRoomId
    const toRoomId = (connector as any).toRoomId ??
      (connector as any).toPort?.roomId ?? connector.toRoomId
    const segments: CorridorSegment[] = (connector as any).segments
      ? segmentsToOrthogonalSegments((connector as any).segments)
      : pathToOrthogonalSegments(path)
    const startAttachment = !isPhysicalTopologyEdge && path.length > 0
      ? findRoomAttachment(fromRoomId, path[0], rooms)
      : undefined
    const endAttachment = !isPhysicalTopologyEdge && path.length > 0
      ? findRoomAttachment(toRoomId, path[path.length - 1], rooms)
      : undefined
    const startAnchor = isPhysicalTopologyEdge
      ? toCoreEndpointAnchor(connector.startAnchor)
      : toCoreEndpointAnchor(
          connector.startAnchor ??
          findExactLayoutPortAnchor(fromRoomId, path[0], deck.rooms, false),
        )
    const endAnchor = isPhysicalTopologyEdge
      ? toCoreEndpointAnchor(connector.endAnchor)
      : toCoreEndpointAnchor(
          connector.endAnchor ??
          findExactLayoutPortAnchor(toRoomId, path[path.length - 1], deck.rooms, false),
        )

    const corridor: Corridor = {
      id: connector.id,
      style: CorridorStyleEnum.Standard,
      segments,
      segmentIds: (connector as any).segmentIds,
      width: isPhysicalTopologyEdge
        ? Math.max(18, Math.min(28, connector.width ?? 24))
        : 40,
      color: undefined,
      doors: [],
      connectedRoomIds: [fromRoomId, toRoomId].filter(Boolean),
      deckLevel: deckIndex,
      startAttachment,
      endAttachment,
      startAnchor,
      endAnchor,
    }

    return { corridor, representation }
  })

  const physicalCorridors = corridorEntries
    .filter(entry => entry.representation === 'physical-topology-edge-v1')
    .map(entry => entry.corridor)
  const roomRouteCorridors = corridorEntries
    .filter(entry => entry.representation === 'room-route-v1')
    .map(entry => entry.corridor)
  const coalescedRoomRouteCorridors = coalesceCorridors(
    roomRouteCorridors,
    {
      ...DEFAULT_COALESCE_SETTINGS,
      enabled: routing.coalesceEnabled,
      tolerancePx: 20,
      minSharedLength: 15,
    },
  ).corridors
  const coalescedCorridors = [
    ...physicalCorridors,
    ...coalescedRoomRouteCorridors,
  ]
  const doors: Door[] = []

  for (const { connector, representation } of connectorsWithRepresentation) {
    if (representation !== 'room-route-v1') continue

    const path = (connector as any).path ?? (connector as any).waypoints ?? []
    if (path.length >= 2) {
      const startPoint = path[0]
      doors.push({
        id: `door-${connector.id}-start`,
        type: getDoorType(connector.kind),
        position: { x: startPoint.x, y: startPoint.y },
        rotation: 0,
        width: 30,
        isOpen: false,
        isLocked: false,
        securityLevel: 0,
      })

      const endPoint = path[path.length - 1]
      doors.push({
        id: `door-${connector.id}-end`,
        type: getDoorType(connector.kind),
        position: { x: endPoint.x, y: endPoint.y },
        rotation: 0,
        width: 30,
        isOpen: false,
        isLocked: false,
        securityLevel: 0,
      })
    }
  }

  const junctions: CorridorJunction[] = (deck.junctions ?? []).map(junction => ({
    id: junction.id,
    position: { x: junction.x, y: junction.y },
    kind: junction.type === 'cross' ? 'X' : junction.type === 'tee' ? 'T' : 'hub',
    corridorIds: junction.connectorIds,
  }))
  const geometry = (deck as typeof deck & { geometry?: DeckGeometry }).geometry
  const pressure = (
    deck as typeof deck & { pressure?: DeckPressureTopology }
  ).pressure

  return {
    rooms,
    corridors: coalescedCorridors,
    doors,
    junctions,
    geometry,
    pressure,
  }
}

function getZoneColor(zone: string, zones: Array<{ id: string; color: string }>): string {
  return zones.find(candidate => candidate.id === zone)?.color || '#4a5568'
}

function toCoreEndpointAnchor(
  anchor: LayoutConnectorEndpointAnchor | undefined,
): CorridorEndpointAnchor | undefined {
  if (!anchor) return undefined

  switch (anchor.kind) {
    case 'roomPort':
      return {
        kind: 'roomPort',
        roomId: anchor.roomId,
        portId: anchor.portId,
        doorId: anchor.doorId,
        position: { ...anchor.position },
      }
    case 'junction':
      return {
        kind: 'junction',
        junctionId: anchor.junctionId,
        position: { ...anchor.position },
      }
    case 'corridorPoint':
      return {
        kind: 'corridorPoint',
        pointId: anchor.pointId,
        position: { ...anchor.position },
      }
    case 'free':
      return {
        kind: 'free',
        position: { ...anchor.position },
      }
  }
}

function findExactLayoutPortAnchor(
  roomId: string,
  point: { x: number; y: number } | undefined,
  layoutRooms: DeckLayout['rooms'],
  includeDoorId: boolean,
): LayoutConnectorEndpointAnchor | undefined {
  if (!point) return undefined
  const room = layoutRooms.find(candidate => candidate.id === roomId)
  if (!room) return undefined
  const port = room.ports.find(candidate =>
    Math.abs(candidate.x - point.x) <= 0.5 &&
    Math.abs(candidate.y - point.y) <= 0.5,
  )
  if (!port) return undefined

  return {
    kind: 'roomPort',
    roomId,
    portId: port.id,
    doorId: includeDoorId ? `door-${port.id}` : undefined,
    position: { x: port.x, y: port.y },
  }
}

function findRoomAttachment(
  roomId: string,
  point: { x: number; y: number },
  rooms: Room[],
): CorridorAttachment | undefined {
  const room = rooms.find(candidate => candidate.id === roomId)
  if (!room) return undefined

  const bounds = room.bounds
  const distTop = Math.abs(point.y - bounds.y)
  const distBottom = Math.abs(point.y - (bounds.y + bounds.height))
  const distLeft = Math.abs(point.x - bounds.x)
  const distRight = Math.abs(point.x - (bounds.x + bounds.width))
  const minDist = Math.min(distTop, distBottom, distLeft, distRight)
  let wall: 'top' | 'right' | 'bottom' | 'left'
  let offset: number

  if (minDist === distTop) {
    wall = 'top'
    offset = (point.x - bounds.x) / bounds.width
  } else if (minDist === distBottom) {
    wall = 'bottom'
    offset = (point.x - bounds.x) / bounds.width
  } else if (minDist === distLeft) {
    wall = 'left'
    offset = (point.y - bounds.y) / bounds.height
  } else {
    wall = 'right'
    offset = (point.y - bounds.y) / bounds.height
  }

  return {
    roomId,
    wall,
    offset: Math.max(0, Math.min(1, offset)),
  }
}

function getPortWallRotation(wall: 'top' | 'bottom' | 'left' | 'right'): number {
  return wall === 'left' || wall === 'right' ? 90 : 0
}

function getDoorType(kind: string): DoorType {
  switch (kind) {
    case 'airlock': return DoorTypeEnum.Airlock
    case 'bulkhead': return DoorTypeEnum.Blast
    case 'emergency': return DoorTypeEnum.Emergency
    case 'secure': return DoorTypeEnum.Secure
    default: return DoorTypeEnum.Standard
  }
}

/** Map generator room type ID to core RoomType enum. */
export function mapRoomTypeId(roomType: string): RoomType {
  const typeMap: Record<string, RoomType> = {
    bridge: RoomTypeEnum.Bridge,
    cic: RoomTypeEnum.CIC,
    comms: RoomTypeEnum.Communications,
    communications: RoomTypeEnum.Communications,
    crewQuarters: RoomTypeEnum.CrewQuarters,
    crew_quarters: RoomTypeEnum.CrewQuarters,
    captainQuarters: RoomTypeEnum.CaptainQuarters,
    captain_quarters: RoomTypeEnum.CaptainQuarters,
    officerQuarters: RoomTypeEnum.OfficerQuarters,
    officer_quarters: RoomTypeEnum.OfficerQuarters,
    barracks: RoomTypeEnum.Barracks,
    medbay: RoomTypeEnum.Medbay,
    lifeSupport: RoomTypeEnum.LifeSupport,
    life_support: RoomTypeEnum.LifeSupport,
    cryogenics: RoomTypeEnum.Cryogenics,
    engineering: RoomTypeEnum.Engineering,
    reactor: RoomTypeEnum.Reactor,
    powerDistribution: RoomTypeEnum.PowerDistribution,
    power_distribution: RoomTypeEnum.PowerDistribution,
    maintenance: RoomTypeEnum.Maintenance,
    cargoBay: RoomTypeEnum.CargoBay,
    cargo_bay: RoomTypeEnum.CargoBay,
    storage: RoomTypeEnum.Storage,
    armory: RoomTypeEnum.Armory,
    hangar: RoomTypeEnum.Hangar,
    dockingBay: RoomTypeEnum.DockingBay,
    docking_bay: RoomTypeEnum.DockingBay,
    messHall: RoomTypeEnum.Mess,
    mess_hall: RoomTypeEnum.Mess,
    recreation: RoomTypeEnum.RecRoom,
    hydroponics: RoomTypeEnum.Storage,
    lab: RoomTypeEnum.Laboratory,
    scienceLab: RoomTypeEnum.Laboratory,
    science_lab: RoomTypeEnum.Laboratory,
    securityStation: RoomTypeEnum.SecurityPost,
    security_station: RoomTypeEnum.SecurityPost,
    brig: RoomTypeEnum.Brig,
    weaponsBay: RoomTypeEnum.Armory,
    weapons_bay: RoomTypeEnum.Armory,
    torpedoRoom: RoomTypeEnum.Armory,
    torpedo_room: RoomTypeEnum.Armory,
    corridor: RoomTypeEnum.Corridor,
    junction: RoomTypeEnum.Corridor,
    airlock: RoomTypeEnum.Airlock,
    escape_pod: RoomTypeEnum.Airlock,
    escapePod: RoomTypeEnum.Airlock,
  }

  return typeMap[roomType] || RoomTypeEnum.Generic
}
