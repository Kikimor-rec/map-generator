import type { IntPoint, MultiPolygon } from '../geometry/types'
import type {
  MapDocumentV2,
  MapLock,
  Room,
  RoomGeometry,
  Route,
  RouteAnchor,
} from './mapDocumentV2'
import {
  FACILITY_VALIDATOR_V1,
  type MapDeckV3Content,
  type MapDocumentV3,
  type MapDocumentV3Content,
} from './mapDocumentV3'
import { createMapDocumentV3FromSnapshot } from './mapDocumentV3Internal'

type GeometryContent = MapDeckV3Content['facilityEnvelope']['geometry']
type RoomContent = NonNullable<MapDeckV3Content['rooms']>[number]
type RoomGeometryContent = RoomContent['geometry']
type RouteContent = NonNullable<MapDeckV3Content['routes']>[number]
type RouteBaseContent = Omit<RouteContent, 'profile'>
type RouteAnchorContent = RouteBaseContent['startAnchor']
type LockContent = NonNullable<MapDocumentV3Content['locks']>[number]

function clonePoint(point: IntPoint): IntPoint {
  return { x: point.x, y: point.y }
}

function cloneGeometry(geometry: MultiPolygon): GeometryContent {
  return {
    polygons: geometry.polygons.map(polygon => ({
      outer: polygon.outer.map(clonePoint),
      holes: (polygon.holes ?? []).map(hole => hole.map(clonePoint)),
    })),
  }
}

function cloneRoomGeometry(geometry: RoomGeometry): RoomGeometryContent {
  return geometry.kind === 'rect'
    ? {
        kind: geometry.kind,
        x: geometry.x,
        y: geometry.y,
        width: geometry.width,
        height: geometry.height,
      }
    : { kind: geometry.kind, geometry: cloneGeometry(geometry.geometry) }
}

function cloneAnchor(anchor: RouteAnchor): RouteAnchorContent {
  switch (anchor.kind) {
    case 'roomPort':
      return { kind: anchor.kind, roomId: anchor.roomId, portId: anchor.portId }
    case 'door':
      return { kind: anchor.kind, roomId: anchor.roomId, doorId: anchor.doorId }
    case 'junction':
      return { kind: anchor.kind, junctionId: anchor.junctionId }
    case 'corridorPoint':
      return {
        kind: anchor.kind,
        corridorId: anchor.corridorId,
        segmentId: anchor.segmentId,
        offset: anchor.offset,
        ...(anchor.sourcePointId === undefined ? {} : { sourcePointId: anchor.sourcePointId }),
      }
    case 'free':
      return { kind: anchor.kind, position: clonePoint(anchor.position) }
  }
}

function cloneRoom(room: Room): RoomContent {
  return {
    id: room.id,
    type: room.type,
    name: room.name,
    geometry: cloneRoomGeometry(room.geometry),
    ports: room.ports.map(port => ({
      id: port.id,
      side: port.side,
      offset: port.offset,
      mode: port.mode,
      routeIds: [...port.routeIds],
      ...(port.doorId === undefined ? {} : { doorId: port.doorId }),
    })),
    ...(room.zoneId === undefined ? {} : { zoneId: room.zoneId }),
    exterior: room.exterior,
    tags: [...room.tags],
    ...(room.circulationRole === undefined ? {} : { circulationRole: room.circulationRole }),
    ...(room.pressureCompartmentId === undefined
      ? {}
      : { pressureCompartmentId: room.pressureCompartmentId }),
  }
}

function cloneRoute(route: Route): RouteBaseContent {
  return {
    id: route.id,
    kind: route.kind,
    layerId: route.layerId,
    width: route.width,
    clearance: route.clearance,
    startAnchor: cloneAnchor(route.startAnchor),
    endAnchor: cloneAnchor(route.endAnchor),
    path: {
      kind: route.path.kind,
      points: route.path.points.map(point => ({
        id: point.id,
        position: clonePoint(point.position),
        locked: point.locked,
      })),
      segmentIds: [...route.path.segmentIds],
    },
    linkedRouteIds: [...route.linkedRouteIds],
  }
}

function cloneLock(lock: MapLock): LockContent {
  return {
    id: lock.id,
    scope: lock.scope,
    target: lock.target.kind === 'document'
      ? { kind: 'document' }
      : lock.target.kind === 'deck'
        ? { kind: 'deck', deckId: lock.target.deckId }
        : {
            kind: 'entity',
            deckId: lock.target.deckId,
            entityKind: lock.target.entityKind,
            entityId: lock.target.entityId,
          },
    ...(lock.reason === undefined ? {} : { reason: lock.reason }),
  }
}

export function migrateMapDocumentV2ToV3(document: MapDocumentV2): MapDocumentV3 {
  const vertical = (document as MapDocumentV2 & {verticalConnections?:unknown}).verticalConnections
  if (vertical !== undefined && (!Array.isArray(vertical) || vertical.length)) throw new TypeError('Editor vertical connections cannot migrate to the legacy V3 contract')
  const decks = document.decks
  if (decks.some(deck => deck.rooms.some(room => room.ports.some(port => port.boundary !== undefined)))) {
    throw new TypeError('Editor polygon wall ports cannot migrate to the legacy V3 wall contract')
  }
  if (decks.length > FACILITY_VALIDATOR_V1.maxDecks) {
    throw new TypeError(
      `facility-validator-cardinality-budget: document has more than ${FACILITY_VALIDATOR_V1.maxDecks} decks`,
    )
  }
  return createMapDocumentV3FromSnapshot({
    id: document.id,
    archetype: document.archetype,
    generatorVersion: document.generatorVersion,
    provenance: {
      source: document.provenance.source,
      sourceVersion: document.provenance.sourceVersion,
      ...(document.provenance.seed === undefined ? {} : { seed: document.provenance.seed }),
      ...(document.provenance.subtype === undefined ? {} : { subtype: document.provenance.subtype }),
      ...(document.provenance.sizeTier === undefined ? {} : { sizeTier: document.provenance.sizeTier }),
      ...(document.provenance.generatedAt === undefined
        ? {}
        : { generatedAt: document.provenance.generatedAt }),
      ...(document.provenance.parentDocumentId === undefined
        ? {}
        : { parentDocumentId: document.provenance.parentDocumentId }),
      stages: document.provenance.stages.map(stage => ({
        name: stage.name,
        version: stage.version,
      })),
    },
    locks: document.locks.map(cloneLock),
    decks: decks.map(deck => ({
      id: deck.id,
      name: deck.name,
      level: deck.level,
      facilityEnvelope: {
        id: deck.facilityEnvelope.id,
        archetype: deck.facilityEnvelope.archetype,
        geometry: cloneGeometry(deck.facilityEnvelope.geometry),
      },
      facilityAuthorship: { kind: 'envelope-authored' },
      structuralVoids: deck.structuralVoids.map(item => ({
        id: item.id,
        kind: item.kind,
        geometry: cloneGeometry(item.geometry),
        traversable: item.traversable,
        visibleToPlayer: item.visibleToPlayer,
      })),
      zonePolygons: deck.zonePolygons.map(zone => ({
        id: zone.id,
        role: zone.role,
        geometry: cloneGeometry(zone.geometry),
        adjacencyConstraints: zone.adjacencyConstraints.map(constraint => ({
          kind: constraint.kind,
          targetRole: constraint.targetRole,
          ...(constraint.weight === undefined ? {} : { weight: constraint.weight }),
        })),
      })),
      rooms: deck.rooms.map(cloneRoom),
      doors: deck.doors.map(door => ({
        id: door.id,
        roomId: door.roomId,
        portId: door.portId,
        semantic: door.semantic,
        routeIds: [...door.routeIds],
        pressureBoundary: door.pressureBoundary,
        ...(door.pressureRole === undefined ? {} : { pressureRole: door.pressureRole }),
        ...(door.interlockGroupId === undefined
          ? {}
          : { interlockGroupId: door.interlockGroupId }),
        ...(door.fromCompartmentId === undefined
          ? {}
          : { fromCompartmentId: door.fromCompartmentId }),
        ...(door.toCompartmentId === undefined
          ? {}
          : { toCompartmentId: door.toCompartmentId }),
        exterior: door.exterior,
      })),
      routes: deck.routes.map(route => ({
        ...cloneRoute(route),
        profile: {
          version: 1,
          purpose: route.kind,
          traversalMode: 'walk',
          exposure: 'interior',
          hazardRoles: [],
          scenarioRoles: [],
        },
      })),
      ...(deck.pressure === undefined
        ? {}
        : {
            pressure: {
              outsideCompartmentId: deck.pressure.outsideCompartmentId,
              externalEnvironment: deck.pressure.externalEnvironment,
              version: 2,
              compartments: deck.pressure.compartments.map(compartment => ({
                id: compartment.id,
                label: compartment.label,
                kind: compartment.kind,
                nominalState: compartment.nominalState,
                roomIds: [...compartment.roomIds],
                facilitySectionIds: [],
                facilityConnectionIds: [],
              })),
              exteriorHatchDoorIds: [...deck.pressure.exteriorHatchDoorIds],
              interlockGroups: deck.pressure.interlockGroups.map(group => ({
                id: group.id,
                chamberRoomId: group.chamberRoomId,
                innerDoorIds: [...group.innerDoorIds],
                ...(group.outerDoorId === undefined ? {} : { outerDoorId: group.outerDoorId }),
              })),
            },
          }),
      junctions: deck.junctions.map(junction => ({
        id: junction.id,
        kind: junction.kind,
        position: clonePoint(junction.position),
        routeIds: [...junction.routeIds],
      })),
      layers: deck.layers.map(layer => ({
        id: layer.id,
        role: layer.role,
        name: layer.name,
        visible: layer.visible,
        locked: layer.locked,
        opacity: layer.opacity,
        order: layer.order,
        elements: layer.elements.map(element => ({ kind: element.kind, id: element.id })),
      })),
    })),
  })
}
