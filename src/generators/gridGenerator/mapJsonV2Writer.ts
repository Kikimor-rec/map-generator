import type { MultiPolygon, Polygon, Ring } from '../../geometry/types'
import type {
  MapJSONV2,
  MapJSONV2Door,
  MapJSONV2FacilityEnvelope,
  MapJSONV2Junction,
  MapJSONV2Layer,
  MapJSONV2LayerElement,
  MapJSONV2PressureTopology,
  MapJSONV2Room,
  MapJSONV2Route,
  MapJSONV2RouteAnchor,
  MapJSONV2StructuralVoid,
  MapJSONV2ZonePolygon,
} from '../mapJsonV2'
import type { DoorSemantic } from './doorClassifier'
import type {
  FrozenGeneratedPressureTopologyV1,
  FrozenCorridorGraph,
  FrozenRoomPlacement,
  GridMaterializationSnapshot,
} from './occupancyMaterialization'

const MAP_JSON_V2_VERSION = '2.0.0' as const
const GENERATED_GENERATOR_VERSION = '0.1.0' as const
const GENERATED_ROUTE_KIND = 'corridor' as const
const GENERATED_ROUTE_WIDTH_UNITS = 1024 as const
const GENERATED_ROUTE_CLEARANCE_UNITS = 0 as const
const GENERATED_ROUTE_POINT_LOCKED = false as const
const GENERATED_PORT_MODE = 'fixed' as const
const GENERATED_VOID_KIND = 'generated-structural-void' as const
const GENERATED_VOID_TRAVERSABLE = false as const
const GENERATED_VOID_VISIBLE_TO_PLAYER = true as const
const UNITS_PER_CELL = 1024

const DOOR_SEMANTICS = new Set<DoorSemantic>([
  'standard', 'bulkhead', 'secure', 'airlock',
])
const SIDE_ORDER = { north: 0, east: 1, south: 2, west: 3 } as const

export interface GridV2PortPosition {
  readonly portId: string
  readonly position: Readonly<{ x: number; y: number }>
}

export interface GridV2StaticMaterialization {
  readonly documentId: string
  readonly deckId: string
  readonly sourceOrdinal: 0
  readonly level: number
  readonly layerId: string
  readonly facilityEnvelope: MapJSONV2FacilityEnvelope
  readonly structuralVoids: readonly MapJSONV2StructuralVoid[]
  readonly zonePolygons: readonly MapJSONV2ZonePolygon[]
  readonly rooms: readonly MapJSONV2Room[]
  readonly doors: readonly MapJSONV2Door[]
  readonly portPositions: readonly GridV2PortPosition[]
  readonly pressureSource: FrozenGeneratedPressureTopologyV1
}

export interface GridV2RouteMaterialization {
  readonly rooms: readonly MapJSONV2Room[]
  readonly doors: readonly MapJSONV2Door[]
  readonly routes: readonly MapJSONV2Route[]
  readonly junctions: readonly MapJSONV2Junction[]
}

export function writeGridMapJsonV2(
  snapshot: GridMaterializationSnapshot,
): Readonly<MapJSONV2> {
  const staticEntities = materializeGridV2StaticEntities(snapshot)
  const routeEntities = materializeGridV2Routes(snapshot, staticEntities)
  const pressure = materializePressureV2(staticEntities.pressureSource, routeEntities.doors)
  const layer = materializeArchitectureLayer(staticEntities, routeEntities)
  const request = snapshot.geometry.request
  const archetypeName = request.archetype.charAt(0).toUpperCase() + request.archetype.slice(1)
  const map: MapJSONV2 = {
    version: MAP_JSON_V2_VERSION,
    documentId: staticEntities.documentId,
    generatorVersion: GENERATED_GENERATOR_VERSION,
    units: { kind: 'fixed-point-grid', unitsPerCell: UNITS_PER_CELL },
    meta: {
      name: `${archetypeName} ${request.subtype}`,
      archetype: request.archetype,
      subtype: request.subtype,
      sizeTier: request.sizeTier,
      seed: String(request.seed),
      generatedAt: snapshot.geometry.generatedAt,
      tags: [request.archetype, request.subtype, request.sizeTier, 'grid-generated'],
      ttrpgMetrics: structuredClone(snapshot.metrics),
    },
    decks: [{
      id: staticEntities.deckId,
      name: 'Main Deck',
      level: staticEntities.level,
      facilityEnvelope: staticEntities.facilityEnvelope,
      facilityAuthorship: { kind: 'envelope-authored' },
      structuralVoids: staticEntities.structuralVoids,
      zonePolygons: staticEntities.zonePolygons,
      rooms: routeEntities.rooms,
      doors: routeEntities.doors,
      routes: routeEntities.routes,
      junctions: routeEntities.junctions,
      pressure,
      layers: [layer],
    }],
  }
  return deepFreeze(map)
}

function materializePressureV2(
  source: FrozenGeneratedPressureTopologyV1,
  doors: readonly MapJSONV2Door[],
): MapJSONV2PressureTopology {
  const doorsById = indexUnique(doors, door => door.id, 'final door ID')
  const doorsByPort = indexUnique(doors, door => door.portId, 'final door port ID')
  const hatchesById = indexUnique(source.exteriorHatches, hatch => hatch.id, 'exterior hatch ID')
  const exteriorHatchDoorIds = source.exteriorHatches.map(hatch => {
    const door = doorsById.get(hatch.id)
    if (
      !door || door.portId !== hatch.portId || door.roomId !== hatch.roomId ||
      !door.exterior || door.pressureRole !== 'outer-hatch' ||
      door.interlockGroupId !== hatch.interlockGroupId ||
      door.fromCompartmentId !== hatch.fromCompartmentId ||
      door.toCompartmentId !== hatch.toCompartmentId
    ) {
      fail(`Exterior hatch ${hatch.id} does not map to exactly one final outer door`)
    }
    return door.id
  })
  const interlockGroups = source.interlockGroups.map(interlock => {
    const innerDoorIds = interlock.innerPortIds.map(portId => {
      const door = doorsByPort.get(portId)
      if (
        !door || door.roomId !== interlock.chamberRoomId || door.exterior ||
        door.pressureRole !== 'inner-hatch' || door.interlockGroupId !== interlock.id
      ) {
        fail(`Interlock ${interlock.id} inner port ${portId} does not map to exactly one final inner door`)
      }
      return door.id
    })
    const outerDoorId = interlock.outerHatchId === undefined
      ? undefined
      : (() => {
          const hatch = hatchesById.get(interlock.outerHatchId!)
          const door = doorsById.get(interlock.outerHatchId!)
          if (
            !hatch || !door || hatch.interlockGroupId !== interlock.id ||
            hatch.roomId !== interlock.chamberRoomId || door.interlockGroupId !== interlock.id
          ) {
            fail(`Interlock ${interlock.id} outer hatch does not map to its final outer door`)
          }
          return door.id
        })()
    return {
      id: interlock.id,
      chamberRoomId: interlock.chamberRoomId,
      innerDoorIds: requireSortedUnique(innerDoorIds, `Interlock ${interlock.id} inner door IDs`),
      ...(outerDoorId === undefined ? {} : { outerDoorId }),
    }
  }).sort((a, b) => compareStrings(a.id, b.id))

  return {
    version: 2,
    outsideCompartmentId: source.outsideCompartmentId,
    externalEnvironment: source.externalEnvironment,
    compartments: source.compartments
      .map(compartment => ({
        ...compartment,
        roomIds: [...compartment.roomIds],
        facilitySectionIds: [],
        facilityConnectionIds: [],
      }))
      .sort((a, b) => compareStrings(a.id, b.id)),
    exteriorHatchDoorIds: requireSortedUnique(
      exteriorHatchDoorIds,
      'Exterior hatch door IDs',
    ),
    interlockGroups,
  }
}

function materializeArchitectureLayer(
  staticEntities: GridV2StaticMaterialization,
  routeEntities: GridV2RouteMaterialization,
): MapJSONV2Layer {
  const groups: ReadonlyArray<readonly [MapJSONV2LayerElement['kind'], readonly string[]]> = [
    ['envelope', [staticEntities.facilityEnvelope.id]],
    ['structuralVoid', staticEntities.structuralVoids.map(entity => entity.id)],
    ['zone', staticEntities.zonePolygons.map(entity => entity.id)],
    ['room', routeEntities.rooms.map(entity => entity.id)],
    ['port', routeEntities.rooms.flatMap(room => room.ports.map(port => port.id))],
    ['door', routeEntities.doors.map(entity => entity.id)],
    ['route', routeEntities.routes.map(entity => entity.id)],
    ['junction', routeEntities.junctions.map(entity => entity.id)],
  ]
  const elements = groups.flatMap(([kind, ids]) => (
    [...ids].sort(compareStrings).map(id => ({ kind, id }))
  ))
  const layer: MapJSONV2Layer = {
    id: staticEntities.layerId,
    role: 'architecture',
    name: 'Architecture',
    visible: true,
    locked: false,
    opacity: 1,
    order: 0,
    elements,
  }
  validateArchitectureLayer(layer, staticEntities, routeEntities)
  return layer
}

function validateArchitectureLayer(
  layer: MapJSONV2Layer,
  staticEntities: GridV2StaticMaterialization,
  routeEntities: GridV2RouteMaterialization,
): void {
  const expectedGroups: ReadonlyArray<readonly [MapJSONV2LayerElement['kind'], readonly string[]]> = [
    ['envelope', [staticEntities.facilityEnvelope.id]],
    ['structuralVoid', staticEntities.structuralVoids.map(entity => entity.id)],
    ['zone', staticEntities.zonePolygons.map(entity => entity.id)],
    ['room', routeEntities.rooms.map(entity => entity.id)],
    ['port', routeEntities.rooms.flatMap(room => room.ports.map(port => port.id))],
    ['door', routeEntities.doors.map(entity => entity.id)],
    ['route', routeEntities.routes.map(entity => entity.id)],
    ['junction', routeEntities.junctions.map(entity => entity.id)],
  ]
  const expected = expectedGroups.flatMap(([kind, ids]) => ids.map(id => `${kind}:${id}`)).sort(compareStrings)
  const authored = layer.elements.map(element => `${element.kind}:${element.id}`).sort(compareStrings)
  if (expected.length !== authored.length || expected.some((value, index) => value !== authored[index])) {
    fail(`Architecture layer ${layer.id} is not an exact-once entity multiset`)
  }
  if (new Set(authored).size !== authored.length) {
    fail(`Architecture layer ${layer.id} contains duplicate elements`)
  }
  if (routeEntities.routes.some(route => route.layerId !== layer.id)) {
    fail(`Architecture layer ${layer.id} does not own every route`)
  }
}

function indexUnique<T>(
  values: readonly T[],
  keyOf: (value: T) => string,
  label: string,
): ReadonlyMap<string, T> {
  const result = new Map<string, T>()
  for (const value of values) {
    const key = keyOf(value)
    if (result.has(key)) fail(`Duplicate ${label}: ${key}`)
    result.set(key, value)
  }
  return result
}

function requireSortedUnique(values: readonly string[], label: string): string[] {
  const result = sortedUnique(values)
  if (result.length !== values.length) fail(`${label} must be unique`)
  return result
}

interface MaterializedPort {
  readonly port: MapJSONV2Room['ports'][number]
  readonly position: Readonly<{ x: number; y: number }>
  readonly door: MapJSONV2Door
}

interface CanonicalEntity<T> {
  readonly fullKey: string
  readonly hash: string
  readonly value: T
}

export function materializeGridV2StaticEntities(
  snapshot: GridMaterializationSnapshot,
): GridV2StaticMaterialization {
  const { geometry } = snapshot
  const sourceOrdinal = 0 as const
  const level = generatedDeckLevel(geometry.placements)
  const documentId = `generated-document-${hashTuple(
    MAP_JSON_V2_VERSION,
    GENERATED_GENERATOR_VERSION,
    geometry.generationIdentity,
  )}`
  const deckId = `generated-deck-${sourceOrdinal}-${hashTuple(
    documentId,
    level,
    sourceOrdinal,
  )}`
  const layerId = `layer-${deckId}-architecture`

  const facilityEnvelope: MapJSONV2FacilityEnvelope = {
    id: `envelope-${deckId}`,
    archetype: geometry.request.archetype,
    geometry: cloneCanonicalMultiPolygon(geometry.facilityEnvelope, 'facility envelope'),
  }
  const structuralVoids = materializeStructuralVoids(geometry.structuralVoids)
  const pressureSource = clonePressureSource(geometry.pressureSource)
  const pressureCompartmentByRoom = validatePressureSource(
    pressureSource,
    geometry.placements,
  )
  const zoneMaterialization = materializeZones(geometry.placements)
  const interlockByPort = indexInnerPortInterlocks(pressureSource)
  const hatchByRoom = indexExteriorHatches(pressureSource)
  const roomIds = new Set<string>()
  const generatedPortIds = new Set<string>()
  const rooms: MapJSONV2Room[] = []
  const doors: MapJSONV2Door[] = []
  const portPositions: GridV2PortPosition[] = []

  for (const placement of [...geometry.placements].sort((a, b) => compareStrings(a.roomId, b.roomId))) {
    requireSourceId(placement.roomId, 'room')
    if (roomIds.has(placement.roomId)) fail(`Duplicate room source ID: ${placement.roomId}`)
    roomIds.add(placement.roomId)
    if (placement.program.id !== placement.roomId) {
      fail(`Room placement/program ID mismatch: ${placement.roomId}`)
    }
    validateRectangularPlacement(placement)

    const canonicalPortKeys = new Set<string>()
    const materializedPorts = placement.doorPositions.map((door, index) => {
      const portId = `port-${placement.roomId}-${index}`
      if (generatedPortIds.has(portId)) fail(`Duplicate port source ID: ${portId}`)
      generatedPortIds.add(portId)
      const side = roomSide(placement, door)
      const position = roomWallPosition(placement, door, side)
      const offset = roomWallOffset(placement, door, side)
      const canonicalPortKey = `${side}:${offset}`
      if (canonicalPortKeys.has(canonicalPortKey)) {
        fail(`Room ${placement.roomId} has duplicate canonical port: ${canonicalPortKey}`)
      }
      canonicalPortKeys.add(canonicalPortKey)
      const semantic = doorSemanticAt(snapshot, placement, door)
      const interlock = interlockByPort.get(portId)
      const doorId = `door-${portId}`
      const pressureMetadata = doorPressureMetadataAt(snapshot, door)
      validateInteriorDoorPressureSemantics(
        placement.roomId,
        portId,
        semantic,
        pressureMetadata,
        interlock !== undefined,
      )
      const pressureRole = interlock
        ? 'inner-hatch' as const
        : semantic === 'bulkhead'
          ? 'bulkhead' as const
          : undefined
      const doorEntity: MapJSONV2Door = {
        id: doorId,
        roomId: placement.roomId,
        portId,
        semantic,
        routeIds: [],
        pressureBoundary: pressureMetadata.pressureBoundary,
        ...(pressureRole ? { pressureRole } : {}),
        ...(interlock ? {
          interlockGroupId: interlock.id,
          fromCompartmentId: pressureCompartmentByRoom.get(placement.roomId),
          toCompartmentId: resolveInnerDoorDestination(
            pressureSource,
            pressureCompartmentByRoom.get(placement.roomId),
          ),
        } : {}),
        exterior: false,
      }
      return {
        port: {
          id: portId,
          side,
          offset,
          mode: GENERATED_PORT_MODE,
          routeIds: [],
          doorId,
        },
        position,
        door: doorEntity,
      } satisfies MaterializedPort
    })

    const hatch = hatchByRoom.get(placement.roomId)
    if (hatch) {
      if (generatedPortIds.has(hatch.portId)) fail(`Duplicate port source ID: ${hatch.portId}`)
      generatedPortIds.add(hatch.portId)
      const side = hatchSide(hatch.wall)
      const position = exteriorHatchPosition(geometry.canvas.tileSize, placement, hatch)
      const offset = canonicalPortOffset(placement, position, side)
      const canonicalPortKey = `${side}:${offset}`
      if (canonicalPortKeys.has(canonicalPortKey)) {
        fail(`Room ${placement.roomId} has duplicate canonical port: ${canonicalPortKey}`)
      }
      canonicalPortKeys.add(canonicalPortKey)
      materializedPorts.push({
        port: {
          id: hatch.portId,
          side,
          offset,
          mode: GENERATED_PORT_MODE,
          routeIds: [],
          doorId: hatch.id,
        },
        position,
        door: {
          id: hatch.id,
          roomId: hatch.roomId,
          portId: hatch.portId,
          semantic: hatch.doorType,
          routeIds: [],
          pressureBoundary: hatch.pressureBoundary,
          pressureRole: hatch.pressureRole,
          interlockGroupId: hatch.interlockGroupId,
          fromCompartmentId: hatch.fromCompartmentId,
          toCompartmentId: hatch.toCompartmentId,
          exterior: true,
        },
      })
    }

    materializedPorts.sort((a, b) => comparePorts(a.port, b.port))
    doors.push(...materializedPorts.map(item => item.door))
    portPositions.push(...materializedPorts.map(item => ({
      portId: item.port.id,
      position: item.position,
    })))
    const zoneId = zoneMaterialization.zoneIdByRole.get(placement.zone)
    if (!zoneId) fail(`Room ${placement.roomId} has unresolved zone: ${placement.zone}`)
    const pressureCompartmentId = pressureCompartmentByRoom.get(placement.roomId)
    if (!pressureCompartmentId) {
      fail(`Room ${placement.roomId} has unresolved pressure compartment`)
    }
    rooms.push({
      id: placement.roomId,
      type: placement.roomType,
      name: placement.label,
      geometry: roomRectGeometry(placement),
      ports: materializedPorts.map(item => item.port),
      zoneId,
      exterior: placement.program.isExterior,
      tags: [...placement.program.tags],
      circulationRole: placement.circulationRole,
      pressureCompartmentId,
    })
  }

  for (const hatch of pressureSource.exteriorHatches) {
    if (!roomIds.has(hatch.roomId)) fail(`Exterior hatch ${hatch.id} has unknown room`)
  }
  doors.sort((a, b) => (
    compareStrings(a.roomId, b.roomId) ||
    compareStrings(a.portId, b.portId) ||
    compareStrings(a.id, b.id)
  ))

  validateGlobalIds([
    documentId,
    deckId,
    facilityEnvelope.id,
    layerId,
    ...structuralVoids.map(entity => entity.id),
    ...zoneMaterialization.zones.map(entity => entity.id),
    ...rooms.map(entity => entity.id),
    ...generatedPortIds,
    ...doors.map(entity => entity.id),
    ...pressureSource.compartments.map(entity => entity.id),
    ...pressureSource.interlockGroups.map(entity => entity.id),
  ])

  return {
    documentId,
    deckId,
    sourceOrdinal,
    level,
    layerId,
    facilityEnvelope,
    structuralVoids,
    zonePolygons: zoneMaterialization.zones,
    rooms,
    doors,
    portPositions,
    pressureSource,
  }
}

type CanonicalPoint = Readonly<{ x: number; y: number }>
type GraphEdge = FrozenCorridorGraph['edges'][number]

interface RouteSource {
  readonly edge: GraphEdge
  readonly sourceKey: string
  readonly rawPath: readonly CanonicalPoint[]
  readonly startPosition: CanonicalPoint
  readonly endPosition: CanonicalPoint
}

interface EndpointOccurrence {
  readonly source: RouteSource
  readonly side: 'start' | 'end'
  readonly nodeId: string
  readonly position: CanonicalPoint
}

interface RoomEndpointClassification {
  readonly kind: 'roomPort'
  readonly ownershipKey: string
  readonly position: CanonicalPoint
  readonly roomId: string
  readonly portId: string
  readonly side: MapJSONV2Room['ports'][number]['side']
  readonly exactGraphPosition: boolean
  readonly sourceGraphPosition: string
}

interface JunctionEndpointClassification {
  readonly kind: 'junction'
  readonly ownershipKey: string
  readonly position: CanonicalPoint
  readonly junctionKey: string
}

interface CorridorEndpointClassification {
  readonly kind: 'corridorPoint'
  readonly ownershipKey: string
  readonly position: CanonicalPoint
  readonly otherSourceKey: string
}

interface FreeEndpointClassification {
  readonly kind: 'free'
  readonly ownershipKey: string
  readonly position: CanonicalPoint
}

type EndpointClassification =
  | RoomEndpointClassification
  | JunctionEndpointClassification
  | CorridorEndpointClassification
  | FreeEndpointClassification

interface ClassifiedRoute {
  readonly source: RouteSource
  readonly start: EndpointClassification
  readonly end: EndpointClassification
}

interface JunctionDraft {
  readonly fullKey: string
  readonly position: CanonicalPoint
  readonly kind: MapJSONV2Junction['kind']
  readonly incidentSourceKeys: readonly string[]
}

interface OrientedRouteDraft {
  readonly sourceKey: string
  readonly path: readonly CanonicalPoint[]
  readonly pathKey: string
  readonly start: EndpointClassification
  readonly end: EndpointClassification
  readonly fullKey: string
  readonly hash: string
}

interface IdentifiedRouteDraft extends OrientedRouteDraft {
  readonly id: string
}

export function materializeGridV2Routes(
  snapshot: GridMaterializationSnapshot,
  staticEntities: GridV2StaticMaterialization,
): GridV2RouteMaterialization {
  const graph = snapshot.geometry.corridorGraph
  const nodesById = indexGraphNodes(graph)
  const sources = materializeRouteSources(graph, nodesById).filter(source =>
    !isDegenerateClosedBacktrack(source.rawPath))
  const roomPortsByGraphPosition = indexRoomPortsByGraphPosition(snapshot, staticEntities)
  const authoredFreeByPosition = new Map(snapshot.geometry.authoredFreeTerminals.map(source => [
    pointKey(source.position.x, source.position.y),
    source,
  ]))
  const occurrencesByPosition = new Map<string, EndpointOccurrence[]>()
  for (const source of sources) {
    appendOccurrence(occurrencesByPosition, {
      source,
      side: 'start',
      nodeId: source.edge.fromNodeId,
      position: source.startPosition,
    })
    appendOccurrence(occurrencesByPosition, {
      source,
      side: 'end',
      nodeId: source.edge.toNodeId,
      position: source.endPosition,
    })
  }

  const classifications = new Map<string, EndpointClassification>()
  const junctionDrafts = new Map<string, JunctionDraft>()
  for (const occurrences of occurrencesByPosition.values()) {
    classifyEndpointOccurrences(
      occurrences,
      graph,
      nodesById,
      roomPortsByGraphPosition,
      authoredFreeByPosition,
      classifications,
      junctionDrafts,
    )
  }

  const classifiedRoutes: ClassifiedRoute[] = sources.map(source => ({
    source,
    start: requireClassification(classifications, source.sourceKey, 'start'),
    end: requireClassification(classifications, source.sourceKey, 'end'),
  }))
  const routeDrafts = classifiedRoutes.flatMap(route => {
    const draft = materializeOrientedRouteDraft(route)
    return draft === null ? [] : [draft]
  })
  const identifiedRoutes = identifyRoutes(routeDrafts)
  const junctionsByKey = identifyJunctions(junctionDrafts)
  const routeBySourceKey = new Map(identifiedRoutes.map(route => [route.sourceKey, route]))
  const routeIdsByPort = new Map<string, string[]>()
  const routeIdsByJunction = new Map<string, string[]>()

  const routes = identifiedRoutes.map(route => {
    const startAnchor = materializeRouteAnchor(
      route.start,
      route,
      routeBySourceKey,
      junctionsByKey,
    )
    const endAnchor = materializeRouteAnchor(
      route.end,
      route,
      routeBySourceKey,
      junctionsByKey,
    )
    recordReciprocalRouteId(route.start, route.id, routeIdsByPort, routeIdsByJunction)
    recordReciprocalRouteId(route.end, route.id, routeIdsByPort, routeIdsByJunction)
    const linkedRouteIds = [startAnchor, endAnchor]
      .filter((anchor): anchor is Extract<MapJSONV2RouteAnchor, { kind: 'corridorPoint' }> => (
        anchor.kind === 'corridorPoint'
      ))
      .map(anchor => anchor.corridorId)
      .filter((id, index, ids) => ids.indexOf(id) === index)
      .sort(compareStrings)
    return {
      id: route.id,
      kind: GENERATED_ROUTE_KIND,
      layerId: staticEntities.layerId,
      width: GENERATED_ROUTE_WIDTH_UNITS,
      clearance: GENERATED_ROUTE_CLEARANCE_UNITS,
      startAnchor,
      endAnchor,
      path: {
        kind: 'orthogonal' as const,
        points: route.path.map((position, pointIndex) => ({
          id: `${route.id}-point-${pointIndex}`,
          position: { ...position },
          locked: GENERATED_ROUTE_POINT_LOCKED,
        })),
        segmentIds: Array.from(
          { length: route.path.length - 1 },
          (_unused, segmentIndex) => `${route.id}-segment-${segmentIndex}`,
        ),
      },
      linkedRouteIds,
      profile: {
        version: 1 as const,
        purpose: GENERATED_ROUTE_KIND,
        traversalMode: 'walk',
        exposure: 'interior' as const,
        hazardRoles: [],
        scenarioRoles: [],
      },
    }
  })

  const rooms = staticEntities.rooms.map(room => ({
    ...room,
    ports: room.ports.map(port => ({
      ...port,
      routeIds: sortedUnique(routeIdsByPort.get(port.id) ?? []),
    })),
  }))
  const doors = staticEntities.doors.map(door => ({
    ...door,
    routeIds: sortedUnique(routeIdsByPort.get(door.portId) ?? []),
  }))
  const junctions = [...junctionsByKey.entries()]
    .map(([junctionKey, junction]) => ({
      ...junction,
      routeIds: sortedUnique(routeIdsByJunction.get(junctionKey) ?? []),
    }))
    .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x || compareStrings(a.id, b.id))

  validateRouteMaterialization(staticEntities, rooms, doors, routes, junctions)
  return { rooms, doors, routes, junctions }
}

function isDegenerateClosedBacktrack(path: readonly CanonicalPoint[]): boolean {
  if (!isClosedPath(path)) return false
  let doubledArea = 0
  for (let index = 1; index < path.length; index++) {
    const previous = path[index - 1]
    const current = path[index]
    doubledArea += previous.x * current.y - current.x * previous.y
  }
  return doubledArea === 0
}

function indexGraphNodes(graph: FrozenCorridorGraph): ReadonlyMap<string, FrozenCorridorGraph['nodes'][number]> {
  const result = new Map<string, FrozenCorridorGraph['nodes'][number]>()
  for (const node of graph.nodes) {
    requireSourceId(node.id, 'graph node')
    requireSafeInteger(node.x, `Graph node ${node.id} x`)
    requireSafeInteger(node.y, `Graph node ${node.id} y`)
    if (result.has(node.id)) fail(`Duplicate graph node ID: ${node.id}`)
    result.set(node.id, node)
  }
  return result
}

function materializeRouteSources(
  graph: FrozenCorridorGraph,
  nodesById: ReadonlyMap<string, FrozenCorridorGraph['nodes'][number]>,
): readonly RouteSource[] {
  const sourceKeys = new Set<string>()
  return graph.edges.map((edge, edgeIndex) => {
    if (!Array.isArray(edge.path) || edge.path.length < 2) {
      fail(`Graph edge ${edgeIndex} requires at least two path points`)
    }
    const fromNode = nodesById.get(edge.fromNodeId)
    const toNode = nodesById.get(edge.toNodeId)
    if (!fromNode || !toNode) fail(`Graph edge ${edgeIndex} has an unresolved endpoint node`)
    const gridPath = removeConsecutiveDuplicatePoints(edge.path.map((point, pointIndex) => {
      requireSafeInteger(point.x, `Graph edge ${edgeIndex} point ${pointIndex} x`)
      requireSafeInteger(point.y, `Graph edge ${edgeIndex} point ${pointIndex} y`)
      return { x: point.x, y: point.y }
    }))
    if (gridPath.length < 2) fail(`Graph edge ${edgeIndex} has zero-length geometry`)
    if (
      gridPath[0].x !== fromNode.x || gridPath[0].y !== fromNode.y ||
      gridPath[gridPath.length - 1].x !== toNode.x ||
      gridPath[gridPath.length - 1].y !== toNode.y
    ) {
      fail(`Graph edge ${edgeIndex} endpoint does not match its node`)
    }
    validateOrthogonalPoints(gridPath, `Graph edge ${edgeIndex}`)
    const rawPath = gridPath.map((point, pointIndex) => ({
      x: canonicalCellCenter(point.x, `Graph edge ${edgeIndex} point ${pointIndex} x`),
      y: canonicalCellCenter(point.y, `Graph edge ${edgeIndex} point ${pointIndex} y`),
    }))
    const closed = isClosedPath(rawPath)
    const canonicalClosedSource = closed
      ? canonicalizeClosedPointSequence(
          rawPath,
          rawPath.slice(0, -1).map((point, index) => (
            index === 0 ? `graphNode:${pointKey(point.x, point.y)}` : ''
          )),
        )
      : undefined
    const canonicalSourcePath = canonicalClosedSource?.path ?? canonicalizeUnownedOpenPath(rawPath)
    const connectorKey = sortedUnique(edge.connectorIds).join(',')
    const sourceKey = tupleKey(
      pathKey(canonicalSourcePath),
      connectorKey,
      ...(canonicalClosedSource?.geometryTied ? [canonicalClosedSource.ownershipTuple] : []),
    )
    if (sourceKeys.has(sourceKey)) fail('Duplicate source route canonical key')
    sourceKeys.add(sourceKey)
    const finalRawPath = closed ? canonicalSourcePath : rawPath
    return {
      edge,
      sourceKey,
      rawPath: finalRawPath,
      startPosition: finalRawPath[0],
      endPosition: finalRawPath[finalRawPath.length - 1],
    }
  })
}

function indexRoomPortsByGraphPosition(
  snapshot: GridMaterializationSnapshot,
  staticEntities: GridV2StaticMaterialization,
): ReadonlyMap<string, RoomEndpointClassification[]> {
  const portPositionById = new Map(staticEntities.portPositions.map(port => [port.portId, port.position]))
  const roomById = new Map(staticEntities.rooms.map(room => [room.id, room]))
  const result = new Map<string, RoomEndpointClassification[]>()
  for (const placement of snapshot.geometry.placements) {
    const room = roomById.get(placement.roomId)
    if (!room) fail(`Route stage has unresolved room: ${placement.roomId}`)
    placement.doorPositions.forEach((door, index) => {
      const portId = `port-${placement.roomId}-${index}`
      const port = room.ports.find(candidate => candidate.id === portId)
      const position = portPositionById.get(portId)
      if (!port || !position) fail(`Route stage has unresolved room port: ${portId}`)
      const graphPositions = [
        door,
        { x: door.x, y: door.y - 1 },
        { x: door.x + 1, y: door.y },
        { x: door.x, y: door.y + 1 },
        { x: door.x - 1, y: door.y },
      ]
      for (const [graphPositionIndex, graphPosition] of graphPositions.entries()) {
        const key = pointKey(graphPosition.x, graphPosition.y)
        const entries = result.get(key) ?? []
        entries.push({
          kind: 'roomPort',
          ownershipKey: `roomPort:${placement.roomId}:${portId}`,
          position,
          roomId: placement.roomId,
          portId,
          side: port.side,
          exactGraphPosition: graphPositionIndex === 0,
          sourceGraphPosition: pointKey(door.x, door.y),
        })
        result.set(key, entries)
      }
    })
  }
  return result
}

function appendOccurrence(
  target: Map<string, EndpointOccurrence[]>,
  occurrence: EndpointOccurrence,
): void {
  const key = pointKey(occurrence.position.x, occurrence.position.y)
  const entries = target.get(key) ?? []
  entries.push(occurrence)
  target.set(key, entries)
}

function classifyEndpointOccurrences(
  occurrences: readonly EndpointOccurrence[],
  graph: FrozenCorridorGraph,
  nodesById: ReadonlyMap<string, FrozenCorridorGraph['nodes'][number]>,
  roomPortsByGraphPosition: ReadonlyMap<string, RoomEndpointClassification[]>,
  authoredFreeByPosition: ReadonlyMap<string, { readonly sourceKey: string; readonly position: CanonicalPoint }>,
  classifications: Map<string, EndpointClassification>,
  junctionDrafts: Map<string, JunctionDraft>,
): void {
  const position = occurrences[0].position
  const canonicalPositionKey = pointKey(position.x, position.y)
  if (occurrences.some(occurrence => pointKey(occurrence.position.x, occurrence.position.y) !== canonicalPositionKey)) {
    fail('Endpoint occurrence group has inconsistent positions')
  }
  const graphPositionKey = pointKey(
    nodesById.get(occurrences[0].nodeId)!.x,
    nodesById.get(occurrences[0].nodeId)!.y,
  )
  const nearbyRoomPorts = roomPortsByGraphPosition.get(graphPositionKey) ?? []
  const remainingOccurrences = occurrences.filter(occurrence => {
    const matched = nearbyRoomPorts.filter(port =>
      occurrence.source.edge.connectorIds.some(connectorId => connectorId.includes(port.roomId)))
    if (matched.length > 1) {
      fail(`Graph endpoint ${graphPositionKey} has ambiguous source-matched room ports`)
    }
    if (matched.length === 0) return true
    setClassification(classifications, occurrence, matched[0])
    return false
  })
  if (remainingOccurrences.length === 0) return
  const sourceConnectorIds = new Set(
    remainingOccurrences.flatMap(occurrence => occurrence.source.edge.connectorIds),
  )
  const exactRoomPorts = nearbyRoomPorts.filter(port => port.exactGraphPosition)
  const precedenceRoomPorts = exactRoomPorts.length > 0
    ? exactRoomPorts
    : nearbyRoomPorts.length === 1 ? nearbyRoomPorts : []
  const roomPorts = precedenceRoomPorts
  if (roomPorts.length > 1) fail(
    `Graph endpoint ${graphPositionKey} has ambiguous room ports: ${roomPorts
      .map(port => `${port.roomId}/${port.portId}@${pointKey(port.position.x, port.position.y)} source=${port.sourceGraphPosition} exact=${port.exactGraphPosition}`)
      .join(', ')} from ${[...sourceConnectorIds].join(', ')}`,
  )
  if (roomPorts.length === 1) {
    for (const occurrence of remainingOccurrences) setClassification(classifications, occurrence, roomPorts[0])
    return
  }

  const explicitNodes = remainingOccurrences
    .map(occurrence => nodesById.get(occurrence.nodeId)!)
    .filter(node => node.kind === 'junction')
  if (explicitNodes.length > 0) {
    const sourceJunction = graph.junctions.find(junction => (
      explicitNodes.some(node => junction.id === `junction-${node.x}-${node.y}`)
    ))
    const kind = sourceJunction?.type === 'tee'
      ? 'T' as const
      : sourceJunction?.type === 'cross'
        ? 'X' as const
        : sourceJunction?.type === 'hub'
          ? 'hub' as const
          : explicitNodes[0].degree === 3
            ? 'T' as const
            : explicitNodes[0].degree >= 4
              ? 'X' as const
              : 'hub' as const
    classifyAsJunction(remainingOccurrences, position, kind, classifications, junctionDrafts)
    return
  }

  const distinctSourceKeys = sortedUnique(remainingOccurrences.map(occurrence => occurrence.source.sourceKey))
  if (remainingOccurrences.length === 2 && distinctSourceKeys.length === 2) {
    for (const occurrence of remainingOccurrences) {
      const other = remainingOccurrences.find(candidate => candidate.source.sourceKey !== occurrence.source.sourceKey)!
      setClassification(classifications, occurrence, {
        kind: 'corridorPoint',
        ownershipKey: `graphNode:${canonicalPositionKey}`,
        position,
        otherSourceKey: other.source.sourceKey,
      })
    }
    return
  }

  const authoredFree = authoredFreeByPosition.get(canonicalPositionKey)
  if (remainingOccurrences.length === 1 && authoredFree) {
    setClassification(classifications, remainingOccurrences[0], {
      kind: 'free',
      ownershipKey: `free:${authoredFree.sourceKey}:${canonicalPositionKey}`,
      position,
    })
    return
  }

  const junctionKind = remainingOccurrences.length >= 4 && distinctSourceKeys.length >= 4
    ? 'X' as const
    : remainingOccurrences.length >= 3 && distinctSourceKeys.length >= 3
      ? 'T' as const
      : 'hub' as const
  classifyAsJunction(remainingOccurrences, position, junctionKind, classifications, junctionDrafts)
}

function classifyAsJunction(
  occurrences: readonly EndpointOccurrence[],
  position: CanonicalPoint,
  kind: MapJSONV2Junction['kind'],
  classifications: Map<string, EndpointClassification>,
  junctionDrafts: Map<string, JunctionDraft>,
): void {
  const positionValue = pointKey(position.x, position.y)
  const incidentSourceKeys = sortedUnique(occurrences.map(occurrence => occurrence.source.sourceKey))
  const fullKey = tupleKey(positionValue, incidentSourceKeys.join(','))
  const ownershipKey = `junction:${kind}:${positionValue}:${incidentSourceKeys.join(',')}`
  const existing = junctionDrafts.get(fullKey)
  if (existing && (existing.kind !== kind || pointKey(existing.position.x, existing.position.y) !== positionValue)) {
    fail(`Conflicting junction classification at ${positionValue}`)
  }
  junctionDrafts.set(fullKey, { fullKey, position, kind, incidentSourceKeys })
  for (const occurrence of occurrences) {
    setClassification(classifications, occurrence, {
      kind: 'junction',
      ownershipKey,
      position,
      junctionKey: fullKey,
    })
  }
}

function setClassification(
  classifications: Map<string, EndpointClassification>,
  occurrence: EndpointOccurrence,
  classification: EndpointClassification,
): void {
  const key = occurrenceKey(occurrence.source.sourceKey, occurrence.side)
  if (classifications.has(key)) fail(`Duplicate endpoint classification: ${key}`)
  classifications.set(key, classification)
}

function requireClassification(
  classifications: ReadonlyMap<string, EndpointClassification>,
  sourceKey: string,
  side: 'start' | 'end',
): EndpointClassification {
  const classification = classifications.get(occurrenceKey(sourceKey, side))
  if (!classification) fail(`Missing ${side} endpoint classification`)
  return classification
}

function occurrenceKey(sourceKey: string, side: 'start' | 'end'): string {
  return tupleKey(sourceKey, side)
}

function materializeOrientedRouteDraft(route: ClassifiedRoute): OrientedRouteDraft | null {
  const projected = route.source.rawPath.map(point => ({ ...point }))
  projected[0] = { ...route.start.position }
  projected[projected.length - 1] = { ...route.end.position }
  const orthogonal = orthogonalizeProjectedPath(projected, route.start, route.end)
  if (isDegenerateClosedBacktrack(orthogonal)) return null
  const simplified = simplifyAutomaticPath(orthogonal)
  if (simplified.length < 2) fail('Route requires at least one non-zero segment')
  try {
    validateOrthogonalPoints(simplified, 'Final route')
  } catch (error) {
    fail(`${error instanceof Error ? error.message : String(error)}: ${pathKey(simplified)}`)
  }

  const oriented = isClosedPath(simplified)
    ? canonicalizeClosedRoute(simplified, route.start, route.end)
    : canonicalizeOpenRoute(simplified, route.start, route.end)
  const finalPathKey = pathKey(oriented.path)
  const fullKey = tupleKey(
    GENERATED_ROUTE_KIND,
    finalPathKey,
    oriented.start.ownershipKey,
    oriented.end.ownershipKey,
  )
  return {
    sourceKey: route.source.sourceKey,
    path: oriented.path,
    pathKey: finalPathKey,
    start: oriented.start,
    end: oriented.end,
    fullKey,
    hash: hashTuple(
      GENERATED_ROUTE_KIND,
      finalPathKey,
      oriented.start.ownershipKey,
      oriented.end.ownershipKey,
    ),
  }
}

function orthogonalizeProjectedPath(
  source: readonly CanonicalPoint[],
  start: EndpointClassification,
  end: EndpointClassification,
): readonly CanonicalPoint[] {
  const result = source.map(point => ({ ...point }))
  if (!pointsAreOrthogonal(result[0], result[1]) && start.kind === 'roomPort') {
    result.splice(1, 0, start.side === 'east' || start.side === 'west'
      ? { x: result[1].x, y: result[0].y }
      : { x: result[0].x, y: result[1].y })
  }
  const endIndex = result.length - 1
  if (!pointsAreOrthogonal(result[endIndex - 1], result[endIndex]) && end.kind === 'roomPort') {
    result.splice(endIndex, 0, end.side === 'east' || end.side === 'west'
      ? { x: result[endIndex - 1].x, y: result[endIndex].y }
      : { x: result[endIndex].x, y: result[endIndex - 1].y })
  }
  const fullyOrthogonal: CanonicalPoint[] = [result[0]]
  for (let index = 1; index < result.length; index += 1) {
    const previous = fullyOrthogonal[fullyOrthogonal.length - 1]
    const current = result[index]
    if (!pointsAreOrthogonal(previous, current)) {
      fullyOrthogonal.push({ x: current.x, y: previous.y })
    }
    fullyOrthogonal.push(current)
  }
  return fullyOrthogonal
}

function simplifyAutomaticPath(source: readonly CanonicalPoint[]): readonly CanonicalPoint[] {
  const closed = isClosedPath(source)
  const unique = removeConsecutiveDuplicatePoints(source)
  if (closed && !isClosedPath(unique)) unique.push({ ...unique[0] })
  if (!closed) {
    let simplified = unique
    while (true) {
      const next = removeConsecutiveDuplicatePoints(removeCollinearPoints(simplified))
      if (next.length === simplified.length) return next
      simplified = next
    }
  }
  const open = unique.slice(0, -1)
  let changed = true
  while (changed && open.length >= 3) {
    changed = false
    for (let index = 0; index < open.length; index += 1) {
      const previous = open[(index - 1 + open.length) % open.length]
      const current = open[index]
      const next = open[(index + 1) % open.length]
      if (pointsAreCollinear(previous, current, next)) {
        open.splice(index, 1)
        changed = true
        break
      }
    }
  }
  if (open.length < 3) fail(`Closed route requires at least three non-collinear positions: ${pathKey(source)}`)
  return [...open, { ...open[0] }]
}

function canonicalizeOpenRoute(
  path: readonly CanonicalPoint[],
  start: EndpointClassification,
  end: EndpointClassification,
): { readonly path: readonly CanonicalPoint[]; readonly start: EndpointClassification; readonly end: EndpointClassification } {
  const reversedPath = [...path].reverse()
  const comparison = compareStrings(pathKey(path), pathKey(reversedPath)) ||
    compareStrings(start.ownershipKey, end.ownershipKey) ||
    compareStrings(end.ownershipKey, start.ownershipKey)
  return comparison <= 0
    ? { path, start, end }
    : { path: reversedPath, start: end, end: start }
}

function canonicalizeClosedRoute(
  path: readonly CanonicalPoint[],
  start: EndpointClassification,
  end: EndpointClassification,
): { readonly path: readonly CanonicalPoint[]; readonly start: EndpointClassification; readonly end: EndpointClassification } {
  const canonical = canonicalizeClosedPointSequence(
    path,
    path.slice(0, -1).map((_point, index) => index === 0 ? start.ownershipKey : ''),
  )
  return canonical.reversed
    ? { path: canonical.path, start: end, end: start }
    : { path: canonical.path, start, end }
}

function canonicalizeClosedPointSequence(
  source: readonly CanonicalPoint[],
  sourceOwnershipMarkers: readonly string[],
): {
  readonly path: readonly CanonicalPoint[]
  readonly reversed: boolean
  readonly ownershipTuple: string
  readonly geometryTied: boolean
} {
  const points = isClosedPath(source) ? source.slice(0, -1) : [...source]
  if (points.length < 3) fail('Closed path requires at least three positions')
  if (sourceOwnershipMarkers.length !== points.length) {
    fail('Closed path ownership markers must match its non-closing points')
  }
  const candidates: Array<{
    path: readonly CanonicalPoint[]
    geometryKey: string
    ownershipTuple: string
    reversed: boolean
  }> = []
  for (const [direction, ownershipMarkers, reversed] of [
    [points, sourceOwnershipMarkers, false],
    [[...points].reverse(), [...sourceOwnershipMarkers].reverse(), true],
  ] as const) {
    for (let index = 0; index < direction.length; index += 1) {
      const rotation = [...direction.slice(index), ...direction.slice(0, index)]
      const ownershipRotation = [
        ...ownershipMarkers.slice(index),
        ...ownershipMarkers.slice(0, index),
      ]
      const closed = [...rotation, { ...rotation[0] }]
      candidates.push({
        path: closed,
        geometryKey: pathKey(closed),
        ownershipTuple: tupleKey(...ownershipRotation),
        reversed,
      })
    }
  }
  candidates.sort((a, b) => (
    compareStrings(a.geometryKey, b.geometryKey) ||
    compareStrings(a.ownershipTuple, b.ownershipTuple)
  ))
  const geometryTied = candidates.length > 1 &&
    candidates[0].geometryKey === candidates[1].geometryKey
  return { ...candidates[0], geometryTied }
}

function canonicalizeUnownedOpenPath(path: readonly CanonicalPoint[]): readonly CanonicalPoint[] {
  const reversed = [...path].reverse()
  return compareStrings(pathKey(path), pathKey(reversed)) <= 0 ? path : reversed
}

function identifyRoutes(drafts: readonly OrientedRouteDraft[]): readonly IdentifiedRouteDraft[] {
  const assigned = assignCollisionOrdinals(
    drafts.map(draft => ({
      fullKey: tupleKey(draft.fullKey, draft.sourceKey),
      hash: draft.hash,
      value: draft,
    })),
    'route',
  ).map(entity => ({
    ...entity.value,
    id: `route-${entity.hash}-${entity.ordinal}`,
  }))
  return assigned.sort((a, b) => (
    compareStrings(a.pathKey, b.pathKey) ||
    compareStrings(a.start.ownershipKey, b.start.ownershipKey) ||
    compareStrings(a.end.ownershipKey, b.end.ownershipKey) ||
    compareStrings(a.id, b.id)
  ))
}

function identifyJunctions(
  drafts: ReadonlyMap<string, JunctionDraft>,
): ReadonlyMap<string, Omit<MapJSONV2Junction, 'routeIds'>> {
  const assigned = assignCollisionOrdinals(
    [...drafts.values()].map(draft => ({
      fullKey: draft.fullKey,
      hash: hashTuple(pointKey(draft.position.x, draft.position.y), draft.incidentSourceKeys.join(',')),
      value: draft,
    })),
    'junction',
  )
  return new Map(assigned.map(entity => [entity.value.fullKey, {
    id: `junction-${entity.hash}-${entity.ordinal}`,
    kind: entity.value.kind,
    position: { ...entity.value.position },
  }]))
}

function materializeRouteAnchor(
  classification: EndpointClassification,
  owner: IdentifiedRouteDraft,
  routeBySourceKey: ReadonlyMap<string, IdentifiedRouteDraft>,
  junctionsByKey: ReadonlyMap<string, Omit<MapJSONV2Junction, 'routeIds'>>,
): MapJSONV2RouteAnchor {
  switch (classification.kind) {
    case 'roomPort':
      return { kind: 'roomPort', roomId: classification.roomId, portId: classification.portId }
    case 'junction': {
      const junction = junctionsByKey.get(classification.junctionKey)
      if (!junction) fail(`Route ${owner.id} has an unresolved junction anchor`)
      return { kind: 'junction', junctionId: junction.id }
    }
    case 'free':
      return { kind: 'free', position: { ...classification.position } }
    case 'corridorPoint': {
      const linked = routeBySourceKey.get(classification.otherSourceKey)
      if (!linked || linked.id === owner.id) fail(`Route ${owner.id} has an unresolved corridor point`)
      const endpoint = routeEndpointAt(linked, classification.position)
      return {
        kind: 'corridorPoint',
        corridorId: linked.id,
        segmentId: `${linked.id}-segment-${endpoint.segmentIndex}`,
        offset: endpoint.offset,
      }
    }
  }
}

function routeEndpointAt(
  route: IdentifiedRouteDraft,
  position: CanonicalPoint,
): { readonly segmentIndex: number; readonly offset: 0 | 1 } {
  if (samePoint(route.path[0], position)) return { segmentIndex: 0, offset: 0 }
  if (samePoint(route.path[route.path.length - 1], position)) {
    return { segmentIndex: route.path.length - 2, offset: 1 }
  }
  fail(`Linked route ${route.id} does not end at the shared corridor point`)
}

function recordReciprocalRouteId(
  classification: EndpointClassification,
  routeId: string,
  routeIdsByPort: Map<string, string[]>,
  routeIdsByJunction: Map<string, string[]>,
): void {
  if (classification.kind === 'roomPort') {
    appendString(routeIdsByPort, classification.portId, routeId)
  } else if (classification.kind === 'junction') {
    appendString(routeIdsByJunction, classification.junctionKey, routeId)
  }
}

function appendString(target: Map<string, string[]>, key: string, value: string): void {
  const values = target.get(key) ?? []
  values.push(value)
  target.set(key, values)
}

function validateRouteMaterialization(
  staticEntities: GridV2StaticMaterialization,
  rooms: readonly MapJSONV2Room[],
  doors: readonly MapJSONV2Door[],
  routes: readonly MapJSONV2Route[],
  junctions: readonly MapJSONV2Junction[],
): void {
  const portRouteIds = new Map(rooms.flatMap(room => room.ports.map(port => [port.id, port.routeIds])))
  for (const door of doors) {
    const routeIds = portRouteIds.get(door.portId)
    if (!routeIds || routeIds.join(',') !== door.routeIds.join(',')) {
      fail(`Door ${door.id} route reciprocity does not match its port`)
    }
  }
  const junctionById = new Map(junctions.map(junction => [junction.id, junction]))
  const routeById = new Map(routes.map(route => [route.id, route]))
  const portPositionById = new Map(staticEntities.portPositions.map(port => [port.portId, port.position]))
  for (const route of routes) {
    if (route.path.points.length < 2 || route.path.segmentIds.length !== route.path.points.length - 1) {
      fail(`Route ${route.id} has invalid segment cardinality`)
    }
    for (const [anchor, endpoint] of [
      [route.startAnchor, route.path.points[0].position],
      [route.endAnchor, route.path.points[route.path.points.length - 1].position],
    ] as const) {
      if (anchor.kind === 'junction' && !junctionById.get(anchor.junctionId)?.routeIds.includes(route.id)) {
        fail(`Route ${route.id} has non-reciprocal junction anchor`)
      }
      if (anchor.kind === 'junction' && !samePoint(junctionById.get(anchor.junctionId)!.position, endpoint)) {
        fail(`Route ${route.id} has a displaced junction anchor`)
      }
      if (anchor.kind === 'roomPort') {
        const portPosition = portPositionById.get(anchor.portId)
        if (!portPosition || !samePoint(portPosition, endpoint)) {
          fail(`Route ${route.id} has a displaced room-port anchor`)
        }
      }
      if (anchor.kind === 'free' && !samePoint(anchor.position, endpoint)) {
        fail(`Route ${route.id} has a displaced free anchor`)
      }
      if (anchor.kind === 'corridorPoint') {
        const linked = routeById.get(anchor.corridorId)
        if (!linked || !linked.linkedRouteIds.includes(route.id)) {
          fail(`Route ${route.id} has non-reciprocal corridor anchor`)
        }
        const segmentIndex = linked.path.segmentIds.indexOf(anchor.segmentId)
        if (segmentIndex < 0) fail(`Route ${route.id} has an unresolved linked segment`)
        const linkedPosition = anchor.offset === 0
          ? linked.path.points[segmentIndex].position
          : anchor.offset === 1
            ? linked.path.points[segmentIndex + 1].position
            : fail(`Route ${route.id} has a non-endpoint corridor offset`)
        if (!samePoint(linkedPosition, endpoint)) {
          fail(`Route ${route.id} corridor anchor position does not match its linked segment`)
        }
      }
    }
  }
  validateGlobalIds([
    staticEntities.documentId,
    staticEntities.deckId,
    staticEntities.layerId,
    staticEntities.facilityEnvelope.id,
    ...staticEntities.structuralVoids.map(entity => entity.id),
    ...staticEntities.zonePolygons.map(entity => entity.id),
    ...rooms.flatMap(room => [room.id, ...room.ports.map(port => port.id)]),
    ...doors.map(door => door.id),
    ...routes.flatMap(route => [
      route.id,
      ...route.path.points.map(point => point.id),
      ...route.path.segmentIds,
    ]),
    ...junctions.map(junction => junction.id),
    ...staticEntities.pressureSource.compartments.map(compartment => compartment.id),
    ...staticEntities.pressureSource.interlockGroups.map(interlock => interlock.id),
  ])
}

function pathKey(path: readonly CanonicalPoint[]): string {
  return path.map(point => pointKey(point.x, point.y)).join(';')
}

function isClosedPath(path: readonly CanonicalPoint[]): boolean {
  return path.length > 2 && samePoint(path[0], path[path.length - 1])
}

function removeConsecutiveDuplicatePoints<T extends CanonicalPoint>(source: readonly T[]): T[] {
  return source.filter((point, index) => index === 0 || !samePoint(point, source[index - 1]))
}

function removeCollinearPoints(source: readonly CanonicalPoint[]): readonly CanonicalPoint[] {
  return source.filter((point, index) => (
    index === 0 || index === source.length - 1 ||
    !pointsAreCollinear(source[index - 1], point, source[index + 1])
  ))
}

function pointsAreCollinear(a: CanonicalPoint, b: CanonicalPoint, c: CanonicalPoint): boolean {
  return (a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y)
}

function pointsAreOrthogonal(a: CanonicalPoint, b: CanonicalPoint): boolean {
  return a.x === b.x || a.y === b.y
}

function validateOrthogonalPoints(path: readonly CanonicalPoint[], label: string): void {
  for (let index = 1; index < path.length; index += 1) {
    if (samePoint(path[index - 1], path[index]) || !pointsAreOrthogonal(path[index - 1], path[index])) {
      fail(`${label} contains a zero-length or non-orthogonal segment`)
    }
  }
}

function samePoint(a: CanonicalPoint, b: CanonicalPoint): boolean {
  return a.x === b.x && a.y === b.y
}

function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values)].sort(compareStrings)
}

function materializeStructuralVoids(
  sources: readonly MultiPolygon[],
): readonly MapJSONV2StructuralVoid[] {
  const entities = sources.map((source, index): CanonicalEntity<MultiPolygon> => {
    const geometry = cloneCanonicalMultiPolygon(source, `structural void ${index}`)
    const fullKey = multiPolygonKey(geometry)
    return { fullKey, hash: hashTuple(fullKey), value: geometry }
  })
  return assignCollisionOrdinals(entities, 'structural void').map(entity => ({
    id: `void-${entity.hash}-${entity.ordinal}`,
    kind: GENERATED_VOID_KIND,
    geometry: entity.value,
    traversable: GENERATED_VOID_TRAVERSABLE,
    visibleToPlayer: GENERATED_VOID_VISIBLE_TO_PLAYER,
  }))
}

function materializeZones(placements: readonly FrozenRoomPlacement[]): {
  readonly zones: readonly MapJSONV2ZonePolygon[]
  readonly zoneIdByRole: ReadonlyMap<string, string>
} {
  const placementsByRole = new Map<string, FrozenRoomPlacement[]>()
  for (const placement of placements) {
    requireSourceId(placement.zone, 'zone role')
    const group = placementsByRole.get(placement.zone) ?? []
    group.push(placement)
    placementsByRole.set(placement.zone, group)
  }
  const entities: CanonicalEntity<{ role: string; geometry: MultiPolygon }>[] = []
  for (const [role, group] of placementsByRole) {
    const sorted = [...group].sort((a, b) => (
      a.bounds.y - b.bounds.y ||
      a.bounds.x - b.bounds.x ||
      a.bounds.height - b.bounds.height ||
      a.bounds.width - b.bounds.width ||
      compareStrings(a.roomId, b.roomId)
    ))
    const polygons = sorted.map(placement => roomRectPolygon(placement))
    const polygonKeys = polygons.map(polygonKey)
    if (new Set(polygonKeys).size !== polygonKeys.length) {
      fail(`Duplicate zone key for role: ${role}`)
    }
    const geometry = {
      polygons: polygons
        .map((polygon, index) => ({ polygon, key: polygonKeys[index] }))
        .sort((a, b) => compareStrings(a.key, b.key))
        .map(entry => entry.polygon),
    }
    const geometryKey = multiPolygonKey(geometry)
    const fullKey = tupleKey(role, geometryKey)
    entities.push({
      fullKey,
      hash: hashTuple(role, geometryKey),
      value: { role, geometry },
    })
  }
  const assigned = assignCollisionOrdinals(entities, 'zone').map(entity => ({
    ...entity,
    id: `zone-${entity.hash}-${entity.ordinal}`,
  }))
  assigned.sort((a, b) => (
    compareStrings(multiPolygonKey(a.value.geometry), multiPolygonKey(b.value.geometry)) ||
    compareStrings(a.value.role, b.value.role) ||
    compareStrings(a.id, b.id)
  ))
  return {
    zones: assigned.map(entity => ({
      id: entity.id,
      role: entity.value.role,
      geometry: entity.value.geometry,
      adjacencyConstraints: [],
    })),
    zoneIdByRole: new Map(assigned.map(entity => [entity.value.role, entity.id])),
  }
}

function assignCollisionOrdinals<T>(
  entities: readonly CanonicalEntity<T>[],
  kind: string,
): Array<CanonicalEntity<T> & { readonly ordinal: number }> {
  const fullKeys = new Set<string>()
  for (const entity of entities) {
    if (fullKeys.has(entity.fullKey)) fail(`Duplicate ${kind} canonical key`)
    fullKeys.add(entity.fullKey)
  }
  const groups = new Map<string, CanonicalEntity<T>[]>()
  for (const entity of entities) {
    const group = groups.get(entity.hash) ?? []
    group.push(entity)
    groups.set(entity.hash, group)
  }
  const result: Array<CanonicalEntity<T> & { readonly ordinal: number }> = []
  for (const group of groups.values()) {
    group.sort((a, b) => compareStrings(a.fullKey, b.fullKey))
    group.forEach((entity, ordinal) => result.push({ ...entity, ordinal }))
  }
  result.sort((a, b) => compareStrings(a.fullKey, b.fullKey))
  return result
}

function validateRectangularPlacement(placement: FrozenRoomPlacement): void {
  const { x, y, width, height } = placement.bounds
  requireSafeInteger(x, `Room ${placement.roomId} x`)
  requireSafeInteger(y, `Room ${placement.roomId} y`)
  requirePositiveSafeInteger(width, `Room ${placement.roomId} width`)
  requirePositiveSafeInteger(height, `Room ${placement.roomId} height`)
  canonicalUnits(x, `Room ${placement.roomId} x`)
  canonicalUnits(y, `Room ${placement.roomId} y`)
  canonicalUnits(width, `Room ${placement.roomId} width`)
  canonicalUnits(height, `Room ${placement.roomId} height`)
  if (!Number.isSafeInteger(width * height) || placement.tiles.length !== width * height) {
    fail(`Room ${placement.roomId} must use rectangular geometry`)
  }
  const actual = new Set<string>()
  for (const tile of placement.tiles) {
    requireSafeInteger(tile.x, `Room ${placement.roomId} tile x`)
    requireSafeInteger(tile.y, `Room ${placement.roomId} tile y`)
    if (tile.x < x || tile.x >= x + width || tile.y < y || tile.y >= y + height) {
      fail(`Room ${placement.roomId} must use rectangular geometry`)
    }
    actual.add(pointKey(tile.x, tile.y))
  }
  if (actual.size !== width * height) fail(`Room ${placement.roomId} must use rectangular geometry`)
}

function roomRectGeometry(placement: FrozenRoomPlacement): MapJSONV2Room['geometry'] {
  return {
    kind: 'rect',
    x: canonicalUnits(placement.bounds.x, `${placement.roomId} x`),
    y: canonicalUnits(placement.bounds.y, `${placement.roomId} y`),
    width: canonicalUnits(placement.bounds.width, `${placement.roomId} width`),
    height: canonicalUnits(placement.bounds.height, `${placement.roomId} height`),
  }
}

function roomRectPolygon(placement: FrozenRoomPlacement): Polygon {
  validateRectangularPlacement(placement)
  const x = canonicalUnits(placement.bounds.x, `${placement.roomId} x`)
  const y = canonicalUnits(placement.bounds.y, `${placement.roomId} y`)
  const right = canonicalUnits(
    checkedAdd(placement.bounds.x, placement.bounds.width, `${placement.roomId} right`),
    `${placement.roomId} right`,
  )
  const bottom = canonicalUnits(
    checkedAdd(placement.bounds.y, placement.bounds.height, `${placement.roomId} bottom`),
    `${placement.roomId} bottom`,
  )
  return { outer: [{ x, y }, { x: right, y }, { x: right, y: bottom }, { x, y: bottom }] }
}

function roomSide(
  placement: FrozenRoomPlacement,
  point: Readonly<{ x: number; y: number }>,
): keyof typeof SIDE_ORDER {
  requireSafeInteger(point.x, `Door x for ${placement.roomId}`)
  requireSafeInteger(point.y, `Door y for ${placement.roomId}`)
  const right = checkedAdd(placement.bounds.x, placement.bounds.width - 1, `${placement.roomId} right tile`)
  const bottom = checkedAdd(placement.bounds.y, placement.bounds.height - 1, `${placement.roomId} bottom tile`)
  const candidates = [
    { side: 'north' as const, distance: point.y - placement.bounds.y },
    { side: 'east' as const, distance: right - point.x },
    { side: 'south' as const, distance: bottom - point.y },
    { side: 'west' as const, distance: point.x - placement.bounds.x },
  ]
  if (candidates.some(candidate => candidate.distance < 0)) {
    fail(`Door for ${placement.roomId} lies outside room geometry`)
  }
  candidates.sort((a, b) => a.distance - b.distance || SIDE_ORDER[a.side] - SIDE_ORDER[b.side])
  if (candidates[0].distance !== 0) fail(`Door for ${placement.roomId} is not on a room wall`)
  return candidates[0].side
}

function roomWallPosition(
  placement: FrozenRoomPlacement,
  point: Readonly<{ x: number; y: number }>,
  side: keyof typeof SIDE_ORDER,
): Readonly<{ x: number; y: number }> {
  const left = canonicalUnits(placement.bounds.x, `${placement.roomId} left`)
  const top = canonicalUnits(placement.bounds.y, `${placement.roomId} top`)
  const right = canonicalUnits(
    checkedAdd(placement.bounds.x, placement.bounds.width, `${placement.roomId} right`),
    `${placement.roomId} right`,
  )
  const bottom = canonicalUnits(
    checkedAdd(placement.bounds.y, placement.bounds.height, `${placement.roomId} bottom`),
    `${placement.roomId} bottom`,
  )
  const centerX = canonicalCellCenter(point.x, `${placement.roomId} door x`)
  const centerY = canonicalCellCenter(point.y, `${placement.roomId} door y`)
  switch (side) {
    case 'north': return { x: centerX, y: top }
    case 'east': return { x: right, y: centerY }
    case 'south': return { x: centerX, y: bottom }
    case 'west': return { x: left, y: centerY }
  }
}

function roomWallOffset(
  placement: FrozenRoomPlacement,
  point: Readonly<{ x: number; y: number }>,
  side: keyof typeof SIDE_ORDER,
): number {
  return side === 'north' || side === 'south'
    ? (point.x + 0.5 - placement.bounds.x) / placement.bounds.width
    : (point.y + 0.5 - placement.bounds.y) / placement.bounds.height
}

function canonicalPortOffset(
  placement: FrozenRoomPlacement,
  position: Readonly<{ x: number; y: number }>,
  side: keyof typeof SIDE_ORDER,
): number {
  const geometry = roomRectGeometry(placement)
  if (geometry.kind !== 'rect') fail(`Room ${placement.roomId} must use rectangular geometry`)
  return side === 'north' || side === 'south'
    ? (position.x - geometry.x) / geometry.width
    : (position.y - geometry.y) / geometry.height
}

function doorSemanticAt(
  snapshot: GridMaterializationSnapshot,
  placement: FrozenRoomPlacement,
  door: Readonly<{ x: number; y: number }>,
): DoorSemantic {
  const semantic = snapshot.geometry.canvas.tiles[door.y]?.[door.x]?.metadata?.doorSemantic
  if (typeof semantic !== 'string' || !DOOR_SEMANTICS.has(semantic as DoorSemantic)) {
    fail(`Door for ${placement.roomId} requires a known doorSemantic`)
  }
  return semantic as DoorSemantic
}

function doorPressureMetadataAt(
  snapshot: GridMaterializationSnapshot,
  door: Readonly<{ x: number; y: number }>,
): { readonly pressureBoundary: boolean; readonly interlocked: boolean } {
  const access = snapshot.geometry.canvas.tiles[door.y]?.[door.x]?.metadata?.doorAccess
  if (
    !access ||
    typeof access !== 'object' ||
    !('pressureBoundary' in access) ||
    !('interlocked' in access)
  ) {
    fail(`Door at ${door.x},${door.y} requires pressure metadata`)
  }
  const metadata = access as { pressureBoundary?: unknown; interlocked?: unknown }
  if (
    typeof metadata.pressureBoundary !== 'boolean' ||
    typeof metadata.interlocked !== 'boolean'
  ) {
    fail(`Door at ${door.x},${door.y} has invalid pressure metadata`)
  }
  return {
    pressureBoundary: metadata.pressureBoundary,
    interlocked: metadata.interlocked,
  }
}

function validateInteriorDoorPressureSemantics(
  roomId: string,
  portId: string,
  semantic: DoorSemantic,
  metadata: { readonly pressureBoundary: boolean; readonly interlocked: boolean },
  hasInterlock: boolean,
): void {
  const expectedBoundary = semantic === 'airlock' || semantic === 'bulkhead'
  if (metadata.pressureBoundary !== expectedBoundary) {
    fail(`Door ${portId} has contradictory pressureBoundary`)
  }
  if (
    metadata.interlocked !== hasInterlock ||
    (hasInterlock && semantic !== 'airlock')
  ) {
    fail(`Door ${portId} has contradictory interlock semantics for room ${roomId}`)
  }
}

function exteriorHatchPosition(
  tileSize: number,
  placement: FrozenRoomPlacement,
  hatch: FrozenGeneratedPressureTopologyV1['exteriorHatches'][number],
): Readonly<{ x: number; y: number }> {
  requirePositiveSafeInteger(tileSize, 'Canvas tileSize')
  requireSafeInteger(hatch.position.x, `Exterior hatch ${hatch.id} source x`)
  requireSafeInteger(hatch.position.y, `Exterior hatch ${hatch.id} source y`)
  const side = hatchSide(hatch.wall)
  const wallTiles = placement.tiles.filter(tile => {
    if (side === 'north') return tile.y === placement.bounds.y
    if (side === 'east') return tile.x === placement.bounds.x + placement.bounds.width - 1
    if (side === 'south') return tile.y === placement.bounds.y + placement.bounds.height - 1
    return tile.x === placement.bounds.x
  })
  const tangentTile = wallTiles.find(tile => {
    const sourceCenter = side === 'north' || side === 'south'
      ? tile.x * tileSize + tileSize / 2
      : tile.y * tileSize + tileSize / 2
    const sourceTangent = side === 'north' || side === 'south'
      ? hatch.position.x
      : hatch.position.y
    return sourceCenter === sourceTangent
  })
  if (!tangentTile) fail(`Exterior hatch ${hatch.id} has unresolved tangent position`)
  return roomWallPosition(placement, tangentTile, side)
}

function hatchSide(wall: string): keyof typeof SIDE_ORDER {
  switch (wall) {
    case 'top': return 'north'
    case 'right': return 'east'
    case 'bottom': return 'south'
    case 'left': return 'west'
    default: return fail(`Unknown exterior hatch wall: ${wall}`)
  }
}

function comparePorts(
  a: MapJSONV2Room['ports'][number],
  b: MapJSONV2Room['ports'][number],
): number {
  return SIDE_ORDER[a.side] - SIDE_ORDER[b.side] || a.offset - b.offset || compareStrings(a.id, b.id)
}

function generatedDeckLevel(placements: readonly FrozenRoomPlacement[]): number {
  const levels = new Set(placements.map(placement => placement.program.deck ?? 0))
  if (levels.size > 1) fail('One static snapshot cannot contain multiple generated deck levels')
  const level = levels.values().next().value ?? 0
  requireSafeInteger(level, 'Generated deck level')
  return level
}

function validatePressureSource(
  source: FrozenGeneratedPressureTopologyV1,
  placements: readonly FrozenRoomPlacement[],
): ReadonlyMap<string, string> {
  requireSourceId(source.outsideCompartmentId, 'outside pressure compartment')
  const placementsById = new Map(placements.map(placement => [placement.roomId, placement]))
  const compartmentIds = new Set<string>()
  const compartmentsById = new Map<string, FrozenGeneratedPressureTopologyV1['compartments'][number]>()
  const roomOwners = new Map<string, string>()
  for (const compartment of source.compartments) {
    requireSourceId(compartment.id, 'pressure compartment')
    if (compartmentIds.has(compartment.id)) fail(`Duplicate compartment source ID: ${compartment.id}`)
    compartmentIds.add(compartment.id)
    compartmentsById.set(compartment.id, compartment)
    for (const roomId of compartment.roomIds) {
      requireSourceId(roomId, 'pressure room')
      if (!placementsById.has(roomId)) {
        fail(`Pressure compartment ${compartment.id} has unknown room: ${roomId}`)
      }
      if (roomOwners.has(roomId)) fail(`Room ${roomId} has duplicate pressure ownership`)
      roomOwners.set(roomId, compartment.id)
    }
  }
  for (const roomId of placementsById.keys()) {
    if (!roomOwners.has(roomId)) {
      fail(`Pressure source has missing pressure compartment ownership: ${roomId}`)
    }
  }
  if (!compartmentIds.has(source.outsideCompartmentId)) fail('Outside pressure compartment is unresolved')
  if (compartmentsById.get(source.outsideCompartmentId)?.kind !== 'exterior') {
    fail('Outside pressure compartment must be exterior')
  }
  const interlockIds = new Set<string>()
  const interlocksById = new Map<string, FrozenGeneratedPressureTopologyV1['interlockGroups'][number]>()
  for (const interlock of source.interlockGroups) {
    requireSourceId(interlock.id, 'pressure interlock')
    if (interlockIds.has(interlock.id)) fail(`Duplicate interlock source ID: ${interlock.id}`)
    interlockIds.add(interlock.id)
    interlocksById.set(interlock.id, interlock)
  }
  const hatchIds = new Set<string>()
  const hatchPortIds = new Set<string>()
  const hatchesById = new Map<string, FrozenGeneratedPressureTopologyV1['exteriorHatches'][number]>()
  for (const hatch of source.exteriorHatches) {
    requireSourceId(hatch.id, 'exterior hatch')
    requireSourceId(hatch.portId, 'exterior hatch port')
    if (hatchIds.has(hatch.id)) fail(`Duplicate hatch source ID: ${hatch.id}`)
    if (hatchPortIds.has(hatch.portId)) fail(`Duplicate hatch port source ID: ${hatch.portId}`)
    hatchIds.add(hatch.id)
    hatchPortIds.add(hatch.portId)
    hatchesById.set(hatch.id, hatch)
  }
  for (const interlock of source.interlockGroups) {
    const chamber = placementsById.get(interlock.chamberRoomId)
    if (!chamber) fail(`Interlock ${interlock.id} has unresolved chamber room`)
    const chamberCompartmentId = roomOwners.get(interlock.chamberRoomId)
    if (compartmentsById.get(chamberCompartmentId ?? '')?.kind !== 'airlock') {
      fail(`Interlock ${interlock.id} chamber must belong to an airlock compartment`)
    }
    const resolvedInnerPorts = new Set<string>()
    for (const innerPortId of interlock.innerPortIds) {
      requireSourceId(innerPortId, 'interlock inner port')
      if (resolvedInnerPorts.has(innerPortId)) {
        fail(`Interlock ${interlock.id} has duplicate inner port: ${innerPortId}`)
      }
      resolvedInnerPorts.add(innerPortId)
      const resolved = chamber.doorPositions.some(
        (_door, index) => `port-${chamber.roomId}-${index}` === innerPortId,
      )
      if (!resolved) fail(`Interlock ${interlock.id} has unresolved inner port: ${innerPortId}`)
    }
    if (interlock.outerHatchId !== undefined) {
      const outerHatch = hatchesById.get(interlock.outerHatchId)
      if (
        !outerHatch ||
        outerHatch.roomId !== interlock.chamberRoomId ||
        outerHatch.interlockGroupId !== interlock.id
      ) {
        fail(`Interlock ${interlock.id} has unresolved outer hatch`)
      }
    }
  }
  for (const hatch of source.exteriorHatches) {
    const room = placementsById.get(hatch.roomId)
    const interlock = interlocksById.get(hatch.interlockGroupId)
    if (!room) fail(`Exterior hatch ${hatch.id} has unresolved room`)
    if (
      hatch.doorType !== 'airlock' ||
      hatch.pressureRole !== 'outer-hatch' ||
      hatch.pressureBoundary !== true
    ) {
      fail(`Exterior hatch ${hatch.id} has contradictory pressure semantics`)
    }
    if (
      !compartmentsById.has(hatch.fromCompartmentId) ||
      hatch.fromCompartmentId !== roomOwners.get(hatch.roomId) ||
      compartmentsById.get(hatch.fromCompartmentId)?.kind !== 'airlock' ||
      !compartmentsById.has(hatch.toCompartmentId) ||
      hatch.toCompartmentId !== source.outsideCompartmentId
    ) {
      fail(`Exterior hatch ${hatch.id} has contradictory compartment references`)
    }
    if (
      !interlock ||
      interlock.chamberRoomId !== hatch.roomId ||
      interlock.outerHatchId !== hatch.id
    ) {
      fail(`Exterior hatch ${hatch.id} has contradictory interlock reference`)
    }
  }
  return roomOwners
}

function indexInnerPortInterlocks(
  source: FrozenGeneratedPressureTopologyV1,
): ReadonlyMap<string, FrozenGeneratedPressureTopologyV1['interlockGroups'][number]> {
  const result = new Map<string, FrozenGeneratedPressureTopologyV1['interlockGroups'][number]>()
  for (const interlock of source.interlockGroups) {
    for (const portId of interlock.innerPortIds) {
      requireSourceId(portId, 'interlock inner port')
      if (result.has(portId)) fail(`Duplicate interlock inner port: ${portId}`)
      result.set(portId, interlock)
    }
  }
  return result
}

function indexExteriorHatches(
  source: FrozenGeneratedPressureTopologyV1,
): ReadonlyMap<string, FrozenGeneratedPressureTopologyV1['exteriorHatches'][number]> {
  const result = new Map<string, FrozenGeneratedPressureTopologyV1['exteriorHatches'][number]>()
  for (const hatch of source.exteriorHatches) {
    if (result.has(hatch.roomId)) fail(`Room ${hatch.roomId} has duplicate exterior hatches`)
    result.set(hatch.roomId, hatch)
  }
  return result
}

function resolveInnerDoorDestination(
  source: FrozenGeneratedPressureTopologyV1,
  fromCompartmentId: string | undefined,
): string {
  const candidates = source.compartments.filter(compartment => (
    compartment.kind === 'pressurized' && compartment.id !== fromCompartmentId
  ))
  if (candidates.length !== 1) fail('Inner hatch requires one pressurized destination compartment')
  return candidates[0].id
}

function clonePressureSource(
  source: FrozenGeneratedPressureTopologyV1,
): FrozenGeneratedPressureTopologyV1 {
  return {
    version: 1,
    outsideCompartmentId: source.outsideCompartmentId,
    externalEnvironment: source.externalEnvironment,
    compartments: source.compartments.map(compartment => ({
      ...compartment,
      roomIds: [...compartment.roomIds],
    })),
    exteriorHatches: source.exteriorHatches.map(hatch => ({
      ...hatch,
      position: { ...hatch.position },
    })),
    interlockGroups: source.interlockGroups.map(interlock => ({
      ...interlock,
      innerPortIds: [...interlock.innerPortIds],
    })),
  }
}

function cloneCanonicalMultiPolygon(source: MultiPolygon, label: string): MultiPolygon {
  if (!source || !Array.isArray(source.polygons) || source.polygons.length === 0) {
    fail(`${label} requires at least one polygon`)
  }
  return {
    polygons: source.polygons.map((polygon, polygonIndex) => ({
      outer: cloneCanonicalRing(polygon.outer, `${label} polygon ${polygonIndex} outer`),
      ...(polygon.holes === undefined ? {} : {
        holes: polygon.holes.map((hole: Ring, holeIndex: number) => (
          cloneCanonicalRing(hole, `${label} polygon ${polygonIndex} hole ${holeIndex}`)
        )),
      }),
    })),
  }
}

function cloneCanonicalRing(source: Ring, label: string): Ring {
  if (!Array.isArray(source) || source.length < 3) fail(`${label} requires at least three points`)
  return source.map((point, index) => {
    requireSafeInteger(point.x, `${label} point ${index} x`)
    requireSafeInteger(point.y, `${label} point ${index} y`)
    return { x: point.x, y: point.y }
  })
}

function multiPolygonKey(geometry: MultiPolygon): string {
  return tupleKey(...geometry.polygons.map(polygonKey).sort())
}

function polygonKey(polygon: Polygon): string {
  return tupleKey(
    canonicalRingKey(polygon.outer),
    ...(polygon.holes ?? []).map(canonicalRingKey).sort(),
  )
}

function canonicalRingKey(ring: Ring): string {
  const points = ring.length > 1 &&
    ring[0].x === ring[ring.length - 1].x &&
    ring[0].y === ring[ring.length - 1].y
    ? ring.slice(0, -1)
    : [...ring]
  if (points.length < 3) fail('Canonical ring requires at least three distinct positions')
  const candidates: string[] = []
  for (const direction of [points, [...points].reverse()]) {
    for (let index = 0; index < direction.length; index += 1) {
      candidates.push([
        ...direction.slice(index),
        ...direction.slice(0, index),
      ].map(point => pointKey(point.x, point.y)).join(';'))
    }
  }
  candidates.sort()
  return candidates[0]
}

function hashTuple(...fields: readonly unknown[]): string {
  return fnv1a(tupleKey(...fields))
}

function tupleKey(...fields: readonly unknown[]): string {
  const encoder = new TextEncoder()
  return fields.map(field => {
    const value = String(field)
    return `${encoder.encode(value).byteLength}:${value}`
  }).join('|')
}

function fnv1a(value: string): string {
  let hash = 0x811c9dc5
  for (const byte of new TextEncoder().encode(value)) {
    hash ^= byte
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

function canonicalUnits(value: number, label: string): number {
  requireSafeInteger(value, label)
  const result = value * UNITS_PER_CELL
  requireSafeInteger(result, label)
  return result
}

function canonicalCellCenter(value: number, label: string): number {
  const boundary = canonicalUnits(value, label)
  const result = boundary + UNITS_PER_CELL / 2
  requireSafeInteger(result, label)
  return result
}

function checkedAdd(left: number, right: number, label: string): number {
  const result = left + right
  requireSafeInteger(result, label)
  return result
}

function requireSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value)) fail(`${label} must be a safe integer`)
}

function requirePositiveSafeInteger(value: number, label: string): void {
  requireSafeInteger(value, label)
  if (value <= 0) fail(`${label} must be positive`)
}

function requireSourceId(value: string, label: string): void {
  if (typeof value !== 'string' || value.length === 0 || value.trim() !== value) {
    fail(`${label} ID must be non-empty and trimmed`)
  }
}

function validateGlobalIds(ids: readonly string[]): void {
  const seen = new Set<string>()
  for (const id of ids) {
    requireSourceId(id, 'entity')
    if (seen.has(id)) fail(`Entity ID collision: ${id}`)
    seen.add(id)
  }
}

function pointKey(x: number, y: number): string {
  return `${x},${y}`
}

function compareStrings(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

function deepFreeze<T>(value: T, seen = new Set<object>()): T {
  if (value === null || typeof value !== 'object' || seen.has(value)) return value
  seen.add(value)
  for (const child of Object.values(value)) deepFreeze(child, seen)
  return Object.freeze(value)
}

function fail(message: string): never {
  throw new TypeError(message)
}

// Route policy is declared with the static writer so later stages cannot drift.
void GENERATED_ROUTE_KIND
void GENERATED_ROUTE_WIDTH_UNITS
void GENERATED_ROUTE_CLEARANCE_UNITS
void GENERATED_ROUTE_POINT_LOCKED
