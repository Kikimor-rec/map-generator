import { getRoomPortPosition } from '../../domain/mapDocumentV2'
import { verticalConnectionForRoom } from '../../domain/editorVerticalConnections'
import { supportsRoomPorts } from '../../domain/roomPortGeometry'
import {
  CorridorStyle,
  DEFAULT_LAYERS,
  DoorType,
  MAP_THEMES,
  MapThemeId,
  ROOM_TYPE_CONFIGS,
  RoomType,
  type CorridorEndpointAnchor,
  type Door,
  type MapProject,
  type Point,
} from '../../core/types'
import type {
  MapDeck as CanonicalDeck,
  MapDocumentV2,
  RouteAnchor,
} from '../../domain/mapDocumentV2'
import { createGeometryWorkBudget } from '../../domain/editorHullGeometry'
import { roomLabelBox } from '../../domain/editorRoomGeometry'

export const CANONICAL_UNITS_PER_CELL = 1024
export const CANONICAL_CANVAS_GRID_SIZE = 40

const roomTypes = new Set<string>(Object.values(RoomType))

function scalePoint(point: Point, scale: number): Point {
  return { x: point.x * scale, y: point.y * scale }
}

function projectRoomType(value: string): RoomType {
  return roomTypes.has(value) ? value as RoomType : RoomType.Generic
}

function projectSide(side: 'north' | 'east' | 'south' | 'west') {
  switch (side) {
    case 'north': return 'top' as const
    case 'east': return 'right' as const
    case 'south': return 'bottom' as const
    case 'west': return 'left' as const
  }
}


function projectDoorType(semantic: string, exterior: boolean): DoorType {
  if (exterior || semantic.includes('airlock')) return DoorType.Airlock
  if (semantic.includes('secure')) return DoorType.Secure
  if (semantic.includes('blast') || semantic.includes('bulkhead')) return DoorType.Blast
  if (semantic.includes('emergency')) return DoorType.Emergency
  if (semantic.includes('hidden')) return DoorType.Hidden
  return DoorType.Standard
}

function projectDoor(deck: CanonicalDeck, doorId: string, scale: number): Door {
  const door = deck.doors.find(candidate => candidate.id === doorId)
  if (!door) throw new Error(`Door ${doorId} does not exist`)
  const room = deck.rooms.find(candidate => candidate.id === door.roomId)
  const port = room?.ports.find(candidate => candidate.id === door.portId)
  if (!room || !port) throw new Error(`Door ${doorId} has no projectable room port`)
  const side = projectSide(port.side)
  return {
    id: door.id,
    type: projectDoorType(door.semantic, door.exterior),
    position: scalePoint(getRoomPortPosition(room.geometry, port), scale),
    rotation: side === 'left' || side === 'right' ? 90 : 0,
    width: CANONICAL_UNITS_PER_CELL * 0.75 * scale,
    isOpen: false,
    isLocked: projectDoorType(door.semantic, door.exterior) === DoorType.Secure,
    securityLevel: projectDoorType(door.semantic, door.exterior) === DoorType.Secure ? 3 : 0,
    ...(door.pressureRole ? { pressureRole: door.pressureRole } : {}),
    pressureBoundary: door.pressureBoundary,
    ...(door.interlockGroupId ? { interlockGroupId: door.interlockGroupId } : {}),
    ...(door.fromCompartmentId ? { fromCompartmentId: door.fromCompartmentId } : {}),
    ...(door.toCompartmentId ? { toCompartmentId: door.toCompartmentId } : {}),
    exterior: door.exterior,
    boundarySide: side,
  }
}

function anchorPosition(deck: CanonicalDeck, anchor: RouteAnchor): Point {
  if (anchor.kind === 'free') return anchor.position
  if (anchor.kind === 'junction') {
    const junction = deck.junctions.find(candidate => candidate.id === anchor.junctionId)
    if (!junction) throw new Error(`Junction ${anchor.junctionId} does not exist`)
    return junction.position
  }
  if (anchor.kind === 'corridorPoint') {
    const route = deck.routes.find(candidate => candidate.id === anchor.corridorId)
    const segmentIndex = route?.path.segmentIds.indexOf(anchor.segmentId) ?? -1
    if (!route || segmentIndex < 0) throw new Error(`Route segment ${anchor.segmentId} does not exist`)
    const start = route.path.points[segmentIndex].position
    const end = route.path.points[segmentIndex + 1].position
    return {
      x: start.x + (end.x - start.x) * anchor.offset,
      y: start.y + (end.y - start.y) * anchor.offset,
    }
  }
  const room = deck.rooms.find(candidate => candidate.id === anchor.roomId)
  if (!room) throw new Error(`Room ${anchor.roomId} does not exist`)
  const portId = anchor.kind === 'door'
    ? deck.doors.find(candidate => candidate.id === anchor.doorId)?.portId
    : anchor.portId
  const port = room.ports.find(candidate => candidate.id === portId)
  if (!port) throw new Error(`Room anchor on ${room.id} has no projectable port`)
  return getRoomPortPosition(room.geometry, port)
}

function projectAnchor(deck: CanonicalDeck, anchor: RouteAnchor, scale: number): CorridorEndpointAnchor {
  const position = scalePoint(anchorPosition(deck, anchor), scale)
  switch (anchor.kind) {
    case 'roomPort':
      return { kind: 'roomPort', roomId: anchor.roomId, portId: anchor.portId, position }
    case 'door': {
      const door = deck.doors.find(candidate => candidate.id === anchor.doorId)!
      return {
        kind: 'roomPort', roomId: anchor.roomId, portId: door.portId, doorId: anchor.doorId, position,
      }
    }
    case 'junction':
      return { kind: 'junction', junctionId: anchor.junctionId, position }
    case 'corridorPoint':
      return {
        kind: 'corridorPoint',
        pointId: anchor.sourcePointId ??
          `${anchor.corridorId}:${anchor.segmentId}:${anchor.offset}`,
        position,
      }
    case 'free':
      return { kind: 'free', position }
  }
}

export function projectCanonicalDocumentForCanvas(
  document: MapDocumentV2,
  gridSize = CANONICAL_CANVAS_GRID_SIZE
): MapProject {
  if (!Number.isFinite(gridSize) || gridSize <= 0) {
    throw new TypeError('Canvas grid size must be finite and positive')
  }
  const scale = gridSize / CANONICAL_UNITS_PER_CELL
  const labelBudget = createGeometryWorkBudget()
  const generatedAt = document.provenance.generatedAt ?? ''
  return {
    id: document.id,
    name: document.provenance.subtype ?? `${document.archetype} map`,
    description: `Canonical ${document.archetype} document`,
    version: String(document.schemaVersion),
    createdAt: generatedAt,
    updatedAt: generatedAt,
    gridSize,
    decks: document.decks.map(deck => ({
      id: deck.id,
      name: deck.name,
      level: deck.level,
      rooms: deck.rooms.map(room => {
        if (!supportsRoomPorts(room)) throw new Error(`Polygon room ${room.id} ports require explicit wall placement support`)
        const footprint=room.geometry.kind==='polygon'?{polygons:room.geometry.geometry.polygons.map(polygon=>({outer:polygon.outer.map(point=>scalePoint(point,scale)),holes:(polygon.holes??[]).map(hole=>hole.map(point=>scalePoint(point,scale)))}))}:undefined
        let bounds: {x:number;y:number;width:number;height:number}
        if(room.geometry.kind==='rect') bounds={x:room.geometry.x*scale,y:room.geometry.y*scale,width:room.geometry.width*scale,height:room.geometry.height*scale}
        else {
          let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
          for(const polygon of footprint!.polygons) for(const point of polygon.outer) {minX=Math.min(minX,point.x);minY=Math.min(minY,point.y);maxX=Math.max(maxX,point.x);maxY=Math.max(maxY,point.y)}
          bounds={x:minX,y:minY,width:maxX-minX,height:maxY-minY}
        }
        const type = projectRoomType(room.type)
        const config = ROOM_TYPE_CONFIGS[type]
        return {
          id: room.id,
          type,
          name: room.name,
          bounds,
          ...(footprint?{footprint,labelBounds:(()=>{const box=roomLabelBox(room.geometry,labelBudget);return{x:box.x*scale,y:box.y*scale,width:box.width*scale,height:box.height*scale}})()}:{}),
          color: config.defaultColor,
          borderColor: config.borderColor,
          doors: room.ports.flatMap(port => port.doorId ? [projectDoor(deck, port.doorId, scale)] : []),
          objects: [],
          metadata: {
            canonicalType: room.type,
            verticalConnection: Boolean(verticalConnectionForRoom(document,deck.id,room.id)),
            tags: [...room.tags],
            ...(room.pressureCompartmentId
              ? { pressureCompartmentId: room.pressureCompartmentId }
              : {}),
          },
          deckLevel: deck.level,
          isVisible: true,
          isLocked: true,
        }
      }),
      corridors: deck.routes.map(route => ({
        id: route.id,
        style: CorridorStyle.Standard,
        segments: route.path.points.slice(1).map((point, index) => ({
          start: scalePoint(route.path.points[index].position, scale),
          end: scalePoint(point.position, scale),
        })),
        segmentIds: [...route.path.segmentIds],
        width: route.width * scale,
        doors: [],
        connectedRoomIds: [route.startAnchor, route.endAnchor].flatMap(anchor =>
          anchor.kind === 'roomPort' || anchor.kind === 'door' ? [anchor.roomId] : []
        ),
        deckLevel: deck.level,
        startAnchor: projectAnchor(deck, route.startAnchor, scale),
        endAnchor: projectAnchor(deck, route.endAnchor, scale),
      })),
      junctions: deck.junctions.map(junction => ({
        id: junction.id,
        position: scalePoint(junction.position, scale),
        kind: junction.kind === 'airlock-chamber' ? 'airlockChamber' as const : junction.kind,
        corridorIds: [...junction.routeIds],
      })),
      geometry: {
        unitsPerCell: CANONICAL_UNITS_PER_CELL,
        facilityEnvelope: structuredClone(deck.facilityEnvelope.geometry),
        structuralVoids: deck.structuralVoids.map(value => structuredClone(value.geometry)),
      },
      ...(deck.pressure ? {
        pressure: {
          version: 1 as const,
          outsideCompartmentId: deck.pressure.outsideCompartmentId,
          externalEnvironment: deck.pressure.externalEnvironment,
          compartments: deck.pressure.compartments.map(compartment => ({
            ...compartment,
            roomIds: [...compartment.roomIds],
          })),
          exteriorHatches: deck.pressure.exteriorHatchDoorIds.map(doorId => {
            const door = deck.doors.find(candidate => candidate.id === doorId)!
            const room = deck.rooms.find(candidate => candidate.id === door.roomId)!
            const port = room.ports.find(candidate => candidate.id === door.portId)!
            return {
              id: door.id,
              roomId: door.roomId,
              portId: door.portId,
              wall: projectSide(port.side),
              position: scalePoint(getRoomPortPosition(room.geometry, port), scale),
              doorType: 'airlock' as const,
              pressureRole: 'outer-hatch' as const,
              pressureBoundary: true as const,
              interlockGroupId: door.interlockGroupId!,
              fromCompartmentId: door.fromCompartmentId!,
              toCompartmentId: door.toCompartmentId!,
            }
          }),
          interlockGroups: deck.pressure.interlockGroups.map(group => ({
            id: group.id,
            chamberRoomId: group.chamberRoomId,
            innerPortIds: group.innerDoorIds.map(doorId =>
              deck.doors.find(candidate => candidate.id === doorId)!.portId
            ),
            ...(group.outerDoorId ? { outerHatchId: group.outerDoorId } : {}),
          })),
        },
      } : {}),
    })),
    layers: DEFAULT_LAYERS.map(layer => ({ ...layer, isLocked: true })),
    theme: structuredClone(MAP_THEMES[MapThemeId.Blueprint]),
    metadata: {
      canonical: true,
      archetype: document.archetype,
      provenance: structuredClone(document.provenance),
    },
  }
}
