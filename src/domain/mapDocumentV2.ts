import { polygonPortPosition, type PolygonWallBoundary } from './roomPortGeometry'
import type { IntPoint, MultiPolygon, Polygon, Ring } from '../geometry/types'
import {
  geometryUnits,
  MAP_DOCUMENT_V2_UNITS,
  type GeometryUnitSystem,
} from './geometryUnits'

export const MAP_DOCUMENT_V2_FORMAT = 'sci-fi-map-document' as const
export const MAP_DOCUMENT_V2_SCHEMA_VERSION = 2 as const
export const CURRENT_GENERATOR_VERSION = '0.1.0' as const

const stableIdBrand: unique symbol = Symbol('StableId')
export type StableId = string & { readonly [stableIdBrand]: 'StableId' }

export type MapArchetype = 'ship' | 'station' | 'outpost'
export type WallSide = 'north' | 'east' | 'south' | 'west'
export type PortMode = 'fixed' | 'sliding'
export type JunctionKind = 'T' | 'X' | 'hub' | 'airlock-chamber'
export type PressureRole = 'inner-hatch' | 'outer-hatch' | 'bulkhead'
export type PressureCompartmentKind = 'exterior' | 'pressurized' | 'airlock'
export type PressureNominalState =
  | 'vacuum'
  | 'pressurized'
  | 'cycling'
  | 'unknown'
export type ExternalEnvironment = 'vacuum' | 'unknown'
export type LayerElementKind =
  | 'envelope'
  | 'structuralVoid'
  | 'zone'
  | 'room'
  | 'port'
  | 'door'
  | 'route'
  | 'junction'
export type LockScope =
  | 'geometry'
  | 'content'
  | 'connections'
  | 'routes'
  | 'hull'
  | 'style'
export type LockEntityKind = LayerElementKind | 'layer'

export interface FacilityEnvelope {
  readonly id: StableId
  readonly archetype: MapArchetype
  readonly geometry: MultiPolygon
}

/** Structural void kinds are extensible semantic values, not schema tags. */
export type StructuralVoidKind = string

export interface StructuralVoid {
  readonly id: StableId
  readonly kind: StructuralVoidKind
  readonly geometry: MultiPolygon
  readonly traversable: boolean
  readonly visibleToPlayer: boolean
}

export type ZoneAdjacencyKind = 'require' | 'prefer' | 'avoid'

export interface ZoneAdjacencyConstraint {
  readonly kind: ZoneAdjacencyKind
  readonly targetRole: string
  readonly weight?: number
}

export interface ZonePolygon {
  readonly id: StableId
  readonly role: string
  readonly geometry: MultiPolygon
  readonly adjacencyConstraints: readonly ZoneAdjacencyConstraint[]
}

export interface RectRoomGeometry {
  readonly kind: 'rect'
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface PolygonRoomGeometry {
  readonly kind: 'polygon'
  readonly geometry: MultiPolygon
}

export type RoomGeometry = RectRoomGeometry | PolygonRoomGeometry

export interface RoomPort {
  readonly id: StableId
  readonly side: WallSide
  readonly offset: number
  readonly mode: PortMode
  readonly routeIds: readonly StableId[]
  readonly doorId?: StableId
  /** Editor envelope v5: the actual polygon wall; offset follows its vertex order. */
  readonly boundary?: PolygonWallBoundary
}

export interface Room {
  readonly id: StableId
  readonly type: string
  readonly name: string
  readonly geometry: RoomGeometry
  readonly ports: readonly RoomPort[]
  readonly zoneId?: StableId
  readonly exterior: boolean
  readonly tags: readonly string[]
  readonly circulationRole?: string
  readonly pressureCompartmentId?: StableId
}

export interface Door {
  readonly id: StableId
  readonly roomId: StableId
  readonly portId: StableId
  readonly semantic: string
  readonly routeIds: readonly StableId[]
  readonly pressureBoundary: boolean
  readonly pressureRole?: PressureRole
  readonly interlockGroupId?: StableId
  readonly fromCompartmentId?: StableId
  readonly toCompartmentId?: StableId
  readonly exterior: boolean
}

export interface RoomPortAnchor {
  readonly kind: 'roomPort'
  readonly roomId: StableId
  readonly portId: StableId
}

export interface DoorAnchor {
  readonly kind: 'door'
  readonly roomId: StableId
  readonly doorId: StableId
}

export interface JunctionAnchor {
  readonly kind: 'junction'
  readonly junctionId: StableId
}

export interface CorridorPointAnchor {
  readonly kind: 'corridorPoint'
  readonly corridorId: StableId
  readonly segmentId: StableId
  readonly offset: number
  readonly sourcePointId?: StableId
}

export interface FreeAnchor {
  readonly kind: 'free'
  readonly position: IntPoint
}

export type RouteAnchor =
  | RoomPortAnchor
  | DoorAnchor
  | JunctionAnchor
  | CorridorPointAnchor
  | FreeAnchor

export interface RoutePathPoint {
  readonly id: StableId
  readonly position: IntPoint
  readonly locked: boolean
}

export interface OrthogonalPath {
  readonly kind: 'orthogonal'
  readonly points: readonly RoutePathPoint[]
  readonly segmentIds: readonly StableId[]
}

export interface Route {
  readonly id: StableId
  readonly kind: string
  readonly layerId: StableId
  readonly width: number
  readonly clearance: number
  readonly startAnchor: RouteAnchor
  readonly endAnchor: RouteAnchor
  readonly path: OrthogonalPath
  /** Reciprocal index for corridorPoint anchors in either linked route. */
  readonly linkedRouteIds: readonly StableId[]
}

export interface Junction {
  readonly id: StableId
  readonly kind: JunctionKind
  readonly position: IntPoint
  readonly routeIds: readonly StableId[]
}

export interface PressureCompartment {
  readonly id: StableId
  readonly label: string
  readonly kind: PressureCompartmentKind
  readonly nominalState: PressureNominalState
  readonly roomIds: readonly StableId[]
}

export interface PressureInterlockGroup {
  readonly id: StableId
  readonly chamberRoomId: StableId
  readonly innerDoorIds: readonly StableId[]
  readonly outerDoorId?: StableId
}

export interface DeckPressureTopology {
  readonly version: 1
  readonly outsideCompartmentId: StableId
  readonly externalEnvironment: ExternalEnvironment
  readonly compartments: readonly PressureCompartment[]
  readonly exteriorHatchDoorIds: readonly StableId[]
  readonly interlockGroups: readonly PressureInterlockGroup[]
}

export interface LayerElementRef {
  readonly kind: LayerElementKind
  readonly id: StableId
}

export interface MapLayer {
  readonly id: StableId
  readonly role: string
  readonly name: string
  readonly visible: boolean
  readonly locked: boolean
  readonly opacity: number
  readonly order: number
  readonly elements: readonly LayerElementRef[]
}

export interface MapDeck {
  readonly id: StableId
  readonly name: string
  readonly level: number
  readonly facilityEnvelope: FacilityEnvelope
  readonly structuralVoids: readonly StructuralVoid[]
  readonly zonePolygons: readonly ZonePolygon[]
  readonly rooms: readonly Room[]
  readonly doors: readonly Door[]
  readonly routes: readonly Route[]
  readonly junctions: readonly Junction[]
  readonly pressure?: DeckPressureTopology
  readonly layers: readonly MapLayer[]
}

export type LockTarget =
  | { readonly kind: 'document' }
  | { readonly kind: 'deck'; readonly deckId: StableId }
  | {
      readonly kind: 'entity'
      readonly deckId: StableId
      readonly entityKind: LockEntityKind
      readonly entityId: StableId
    }

export interface MapLock {
  readonly id: StableId
  readonly scope: LockScope
  readonly target: LockTarget
  readonly reason?: string
}

export interface ProvenanceStage {
  readonly name: string
  readonly version: string
}

export interface MapProvenance {
  readonly source: string
  readonly sourceVersion: string
  readonly seed?: string
  readonly subtype?: string
  readonly sizeTier?: string
  readonly generatedAt?: string
  readonly parentDocumentId?: StableId
  readonly stages: readonly ProvenanceStage[]
}

export interface MapDocumentV2 {
  readonly format: typeof MAP_DOCUMENT_V2_FORMAT
  readonly schemaVersion: typeof MAP_DOCUMENT_V2_SCHEMA_VERSION
  readonly generatorVersion: string
  readonly units: GeometryUnitSystem
  readonly id: StableId
  readonly archetype: MapArchetype
  readonly decks: readonly MapDeck[]
  readonly locks: readonly MapLock[]
  readonly provenance: MapProvenance
}

type InputValue<T> = T extends StableId
  ? string
  : T extends readonly (infer Item)[]
    ? readonly InputValue<Item>[]
    : T extends object
      ? { readonly [Key in keyof T]: InputValue<T[Key]> }
      : T

type RoomContent = Omit<InputValue<Room>, 'exterior' | 'tags'> & {
  readonly exterior?: boolean
  readonly tags?: readonly string[]
}

export type MapDeckContent = Omit<
  InputValue<MapDeck>,
  | 'structuralVoids'
  | 'zonePolygons'
  | 'rooms'
  | 'doors'
  | 'routes'
  | 'junctions'
  | 'layers'
> & {
  readonly structuralVoids?: InputValue<MapDeck['structuralVoids']>
  readonly zonePolygons?: InputValue<MapDeck['zonePolygons']>
  readonly rooms?: readonly RoomContent[]
  readonly doors?: InputValue<MapDeck['doors']>
  readonly routes?: InputValue<MapDeck['routes']>
  readonly junctions?: InputValue<MapDeck['junctions']>
  readonly layers?: InputValue<MapDeck['layers']>
}

export interface MapDocumentV2Content {
  readonly id: string
  readonly archetype: MapArchetype
  readonly decks: readonly MapDeckContent[]
  readonly locks?: InputValue<readonly MapLock[]>
  readonly provenance: InputValue<MapProvenance>
  readonly generatorVersion?: string
}

export function stableId(value: string): StableId {
  if (value.trim().length === 0) {
    throw new TypeError('Stable id must not be empty')
  }
  if (value !== value.trim()) {
    throw new TypeError('Stable id must not have surrounding whitespace')
  }
  return value as StableId
}

function semantic(value: string, label: string): string {
  if (value.trim().length === 0) {
    throw new TypeError(`${label} must not be empty`)
  }
  return value
}

function normalizedOffset(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError(`${label} must be finite and between 0 and 1`)
  }
  return value
}

function nonNegativeUnits(value: number, label: string): number {
  const units = geometryUnits(value)
  if (units < 0) throw new RangeError(`${label} must be non-negative`)
  return units
}

function positiveUnits(value: number, label: string): number {
  const units = geometryUnits(value)
  if (units <= 0) throw new RangeError(`${label} must be positive`)
  return units
}

function normalizePoint(point: IntPoint): IntPoint {
  return { x: geometryUnits(point.x), y: geometryUnits(point.y) }
}

function pointsEqual(left: IntPoint, right: IntPoint): boolean {
  return left.x === right.x && left.y === right.y
}

/** Produces an open ring and validates fixed-point integer coordinates. */
export function normalizeRing(ring: Ring): Ring {
  const result: IntPoint[] = []
  for (const sourcePoint of ring) {
    const point = normalizePoint(sourcePoint)
    if (result.length === 0 || !pointsEqual(result[result.length - 1], point)) {
      result.push(point)
    }
  }
  if (result.length > 1 && pointsEqual(result[0], result[result.length - 1])) {
    result.pop()
  }
  if (result.length < 3) {
    throw new TypeError('A ring must contain at least three distinct vertices')
  }

  const twiceArea = result.reduce((sum, point, index) => {
    const next = result[(index + 1) % result.length]
    return sum + BigInt(point.x) * BigInt(next.y) - BigInt(next.x) * BigInt(point.y)
  }, 0n)
  if (twiceArea === 0n) throw new TypeError('A ring must enclose a non-zero area')
  return result
}

export function normalizePolygon(polygon: Polygon): Polygon {
  return {
    outer: normalizeRing(polygon.outer),
    holes: (polygon.holes ?? []).map(normalizeRing),
  }
}

export function normalizeMultiPolygon(geometry: MultiPolygon): MultiPolygon {
  if (geometry.polygons.length === 0) {
    throw new TypeError('A multipolygon must contain at least one polygon')
  }
  return { polygons: geometry.polygons.map(normalizePolygon) }
}

function ids(values: readonly string[], label: string): StableId[] {
  const result = values.map(stableId)
  assertUnique(result, label)
  return result
}

function normalizeAnchor(anchor: InputValue<RouteAnchor>): RouteAnchor {
  switch (anchor.kind) {
    case 'roomPort':
      return { kind: anchor.kind, roomId: stableId(anchor.roomId), portId: stableId(anchor.portId) }
    case 'door':
      return { kind: anchor.kind, roomId: stableId(anchor.roomId), doorId: stableId(anchor.doorId) }
    case 'junction':
      return { kind: anchor.kind, junctionId: stableId(anchor.junctionId) }
    case 'corridorPoint':
      return {
        kind: anchor.kind,
        corridorId: stableId(anchor.corridorId),
        segmentId: stableId(anchor.segmentId),
        offset: normalizedOffset(anchor.offset, 'Corridor point offset'),
        ...(anchor.sourcePointId === undefined
          ? {}
          : { sourcePointId: stableId(anchor.sourcePointId) }),
      }
    case 'free':
      return { kind: anchor.kind, position: normalizePoint(anchor.position) }
  }
}

function normalizeRoomGeometry(value: RoomGeometry): RoomGeometry {
  if (value.kind === 'polygon') {
    return { kind: value.kind, geometry: normalizeMultiPolygon(value.geometry) }
  }
  return {
    kind: value.kind,
    x: geometryUnits(value.x),
    y: geometryUnits(value.y),
    width: positiveUnits(value.width, 'Room width'),
    height: positiveUnits(value.height, 'Room height'),
  }
}

function normalizeRoomGeometryWithPorts(room: RoomContent): RoomGeometry {
  const geometry = normalizeRoomGeometry(room.geometry)
  if (room.geometry.kind === 'polygon' && geometry.kind === 'polygon' && room.ports.some(port => port.boundary !== undefined)) {
    const edges = room.geometry.geometry.polygons.reduce((sum,p)=>sum+p.outer.length+(p.holes ?? []).reduce((n,ring)=>n+ring.length,0),0)
    if (edges > 2048 || edges * room.ports.length > 262144) throw new RangeError('Polygon wall anchors exceed the interactive geometry budget')
    if (room.ports.some(port=>port.boundary === undefined)) throw new TypeError('Polygon walls cannot mix explicit and legacy ports')
    for (let i=0;i<room.geometry.geometry.polygons.length;i++) {
      const source=room.geometry.geometry.polygons[i], target=geometry.geometry.polygons[i]
      if (source.outer.length !== target.outer.length || (source.holes ?? []).some((ring,index)=>ring.length !== target.holes![index].length)) throw new TypeError('Explicit wall anchors require canonical open rings without duplicate vertices')
    }
  }
  return geometry
}

function normalizeDeck(content: MapDeckContent, archetype: MapArchetype): MapDeck {
  if (content.facilityEnvelope.archetype !== archetype) {
    throw new TypeError('Envelope archetype does not match document archetype')
  }

  const rooms: Room[] = (content.rooms ?? []).map(room => ({
    id: stableId(room.id),
    type: semantic(room.type, 'Room type'),
    name: semantic(room.name, 'Room name'),
    geometry: normalizeRoomGeometryWithPorts(room),
    ports: room.ports.map(port => ({
      id: stableId(port.id),
      side: port.side,
      offset: normalizedOffset(port.offset, 'Port offset'),
      mode: port.mode,
      ...(port.boundary === undefined ? {} : { boundary: { polygonIndex: port.boundary.polygonIndex, edgeIndex: port.boundary.edgeIndex, ...(port.boundary.holeIndex === undefined ? {} : { holeIndex: port.boundary.holeIndex }) } }),
      routeIds: ids(port.routeIds, 'Port route ids'),
      ...(port.doorId === undefined ? {} : { doorId: stableId(port.doorId) }),
    })),
    ...(room.zoneId === undefined ? {} : { zoneId: stableId(room.zoneId) }),
    exterior: room.exterior ?? false,
    tags: (room.tags ?? []).map(tag => semantic(tag, 'Room tag')),
    ...(room.circulationRole === undefined
      ? {}
      : { circulationRole: semantic(room.circulationRole, 'Room circulation role') }),
    ...(room.pressureCompartmentId === undefined
      ? {}
      : { pressureCompartmentId: stableId(room.pressureCompartmentId) }),
  }))

  const doors: Door[] = (content.doors ?? []).map(door => ({
    id: stableId(door.id),
    roomId: stableId(door.roomId),
    portId: stableId(door.portId),
    semantic: semantic(door.semantic, 'Door semantic'),
    routeIds: ids(door.routeIds, 'Door route ids'),
    pressureBoundary: door.pressureBoundary,
    ...(door.pressureRole === undefined ? {} : { pressureRole: door.pressureRole }),
    ...(door.interlockGroupId === undefined
      ? {}
      : { interlockGroupId: stableId(door.interlockGroupId) }),
    ...(door.fromCompartmentId === undefined
      ? {}
      : { fromCompartmentId: stableId(door.fromCompartmentId) }),
    ...(door.toCompartmentId === undefined
      ? {}
      : { toCompartmentId: stableId(door.toCompartmentId) }),
    exterior: door.exterior,
  }))

  const routes: Route[] = (content.routes ?? []).map(route => {
    if (route.path.points.length < 2) {
      throw new TypeError(`Route ${route.id} path must contain at least two points`)
    }
    if (route.path.segmentIds.length !== route.path.points.length - 1) {
      throw new TypeError(`Route ${route.id} must have one segment id per segment`)
    }
    const points = route.path.points.map(point => ({
      id: stableId(point.id),
      position: normalizePoint(point.position),
      locked: point.locked,
    }))
    points.slice(1).forEach((point, index) => {
      const previous = points[index].position
      if (
        pointsEqual(previous, point.position) ||
        (previous.x !== point.position.x && previous.y !== point.position.y)
      ) {
        throw new TypeError(`Route ${route.id} path must be orthogonal and non-zero`)
      }
    })
    return {
      id: stableId(route.id),
      kind: semantic(route.kind, 'Route kind'),
      layerId: stableId(route.layerId),
      width: positiveUnits(route.width, 'Route width'),
      clearance: nonNegativeUnits(route.clearance, 'Route clearance'),
      startAnchor: normalizeAnchor(route.startAnchor),
      endAnchor: normalizeAnchor(route.endAnchor),
      path: {
        kind: 'orthogonal',
        points,
        segmentIds: ids(route.path.segmentIds, 'Route segment ids'),
      },
      linkedRouteIds: ids(route.linkedRouteIds, 'Linked route ids'),
    }
  })

  const pressure = content.pressure
    ? {
        version: 1 as const,
        outsideCompartmentId: stableId(content.pressure.outsideCompartmentId),
        externalEnvironment: content.pressure.externalEnvironment,
        compartments: content.pressure.compartments.map(compartment => ({
          id: stableId(compartment.id),
          label: semantic(compartment.label, 'Pressure compartment label'),
          kind: compartment.kind,
          nominalState: compartment.nominalState,
          roomIds: ids(compartment.roomIds, 'Pressure compartment room ids'),
        })),
        exteriorHatchDoorIds: ids(
          content.pressure.exteriorHatchDoorIds,
          'Exterior hatch door ids'
        ),
        interlockGroups: content.pressure.interlockGroups.map(group => ({
          id: stableId(group.id),
          chamberRoomId: stableId(group.chamberRoomId),
          innerDoorIds: ids(group.innerDoorIds, 'Inner door ids'),
          ...(group.outerDoorId === undefined
            ? {}
            : { outerDoorId: stableId(group.outerDoorId) }),
        })),
      }
    : undefined

  return {
    id: stableId(content.id),
    name: semantic(content.name, 'Deck name'),
    level: geometryUnits(content.level),
    facilityEnvelope: {
      id: stableId(content.facilityEnvelope.id),
      archetype,
      geometry: normalizeMultiPolygon(content.facilityEnvelope.geometry),
    },
    structuralVoids: (content.structuralVoids ?? []).map(item => ({
      id: stableId(item.id),
      kind: semantic(item.kind, 'Structural void kind'),
      geometry: normalizeMultiPolygon(item.geometry),
      traversable: item.traversable,
      visibleToPlayer: item.visibleToPlayer,
    })),
    zonePolygons: (content.zonePolygons ?? []).map(zone => ({
      id: stableId(zone.id),
      role: semantic(zone.role, 'Zone role'),
      geometry: normalizeMultiPolygon(zone.geometry),
      adjacencyConstraints: zone.adjacencyConstraints.map(constraint => {
        if (
          constraint.weight !== undefined &&
          (!Number.isFinite(constraint.weight) || constraint.weight < 0)
        ) {
          throw new RangeError('Zone adjacency weight must be finite and non-negative')
        }
        return {
          kind: constraint.kind,
          targetRole: semantic(constraint.targetRole, 'Zone adjacency target role'),
          ...(constraint.weight === undefined ? {} : { weight: constraint.weight }),
        }
      }),
    })),
    rooms,
    doors,
    routes,
    junctions: (content.junctions ?? []).map(junction => ({
      id: stableId(junction.id),
      kind: junction.kind,
      position: normalizePoint(junction.position),
      routeIds: ids(junction.routeIds, 'Junction route ids'),
    })),
    ...(pressure === undefined ? {} : { pressure }),
    layers: (content.layers ?? []).map(layer => {
      if (!Number.isFinite(layer.opacity) || layer.opacity < 0 || layer.opacity > 1) {
        throw new RangeError('Layer opacity must be finite and between 0 and 1')
      }
      return {
        id: stableId(layer.id),
        role: semantic(layer.role, 'Layer role'),
        name: semantic(layer.name, 'Layer name'),
        visible: layer.visible,
        locked: layer.locked,
        opacity: layer.opacity,
        order: geometryUnits(layer.order),
        elements: layer.elements.map(element => ({
          kind: element.kind,
          id: stableId(element.id),
        })),
      }
    }),
  }
}

function assertUnique(values: readonly (string | StableId)[], label: string): void {
  const seen = new Set<string>()
  for (const value of values) {
    if (seen.has(value)) throw new TypeError(`Duplicate ${label}: ${value}`)
    seen.add(value)
  }
}

function includesId(values: readonly StableId[], id: StableId): boolean {
  return values.includes(id)
}

export function mapDeckStableIds(deck: MapDeck): readonly StableId[] {
  return [
    deck.facilityEnvelope.id,
    ...deck.structuralVoids.map(value => value.id),
    ...deck.zonePolygons.map(value => value.id),
    ...deck.rooms.flatMap(room => [room.id, ...room.ports.map(port => port.id)]),
    ...deck.doors.map(value => value.id),
    ...deck.routes.flatMap(route => [
      route.id,
      ...route.path.points.map(point => point.id),
      ...route.path.segmentIds,
    ]),
    ...deck.junctions.map(value => value.id),
    ...deck.layers.map(value => value.id),
    ...(deck.pressure?.compartments.map(value => value.id) ?? []),
    ...(deck.pressure?.interlockGroups.map(value => value.id) ?? []),
  ]
}

function validateDeck(deck: MapDeck): void {
  const entityIds = mapDeckStableIds(deck)
  assertUnique(entityIds, `stable id on deck ${deck.id}`)

  const rooms = new Map(deck.rooms.map(room => [room.id, room]))
  const doors = new Map(deck.doors.map(door => [door.id, door]))
  const routes = new Map(deck.routes.map(route => [route.id, route]))
  const junctions = new Map(deck.junctions.map(junction => [junction.id, junction]))
  const layers = new Map(deck.layers.map(layer => [layer.id, layer]))
  const zoneIds = new Set(deck.zonePolygons.map(zone => zone.id))

  for (const room of deck.rooms) {
    if (room.zoneId !== undefined && !zoneIds.has(room.zoneId)) {
      throw new TypeError(`Room ${room.id} has a dangling zone reference`)
    }
    for (const port of room.ports) {
      if (port.boundary !== undefined) getRoomPortPosition(room.geometry, port)
      if (port.doorId !== undefined) {
        const door = doors.get(port.doorId)
        if (!door || door.roomId !== room.id || door.portId !== port.id) {
          throw new TypeError(`Port ${port.id} has a non-reciprocal door link`)
        }
      }
      for (const routeId of port.routeIds) {
        const route = routes.get(routeId)
        if (!route || !routeUsesPort(route, room.id, port.id, port.doorId)) {
          throw new TypeError(`Port ${port.id} has a non-reciprocal route link`)
        }
      }
    }
  }

  for (const door of deck.doors) {
    const room = rooms.get(door.roomId)
    const port = room?.ports.find(candidate => candidate.id === door.portId)
    if (!port || port.doorId !== door.id) {
      throw new TypeError(`Door ${door.id} has a non-reciprocal port link`)
    }
    for (const routeId of door.routeIds) {
      const route = routes.get(routeId)
      if (!route || !routeUsesPort(route, door.roomId, door.portId, door.id)) {
        throw new TypeError(`Door ${door.id} has a non-reciprocal route link`)
      }
    }
    if (
      !door.pressureBoundary &&
      (door.pressureRole !== undefined ||
        door.interlockGroupId !== undefined ||
        door.fromCompartmentId !== undefined ||
        door.toCompartmentId !== undefined ||
        door.exterior)
    ) {
      throw new TypeError(`Door ${door.id} has pressure metadata without a boundary`)
    }
    if (
      door.pressureRole === 'bulkhead' &&
      (door.interlockGroupId !== undefined || door.exterior)
    ) {
      throw new TypeError(`Bulkhead ${door.id} cannot be an interlocked exterior hatch`)
    }
  }

  for (const route of deck.routes) {
    if (!layers.has(route.layerId)) throw new TypeError(`Route ${route.id} has a dangling layer`)
    validateAnchor(
      route,
      route.startAnchor,
      route.path.points[0].position,
      rooms,
      doors,
      routes,
      junctions
    )
    validateAnchor(
      route,
      route.endAnchor,
      route.path.points[route.path.points.length - 1].position,
      rooms,
      doors,
      routes,
      junctions
    )
    for (const linkedId of route.linkedRouteIds) {
      const linked = routes.get(linkedId)
      if (!linked || !includesId(linked.linkedRouteIds, route.id)) {
        throw new TypeError(`Route ${route.id} has a non-reciprocal route link`)
      }
      if (!routePairHasCorridorAnchor(route, linked)) {
        throw new TypeError(`Route ${route.id} link is not backed by a corridorPoint anchor`)
      }
    }
  }

  for (const junction of deck.junctions) {
    for (const routeId of junction.routeIds) {
      const route = routes.get(routeId)
      if (!route || !routeUsesJunction(route, junction.id)) {
        throw new TypeError(`Junction ${junction.id} has a non-reciprocal route link`)
      }
    }
  }

  validateLayers(deck, entityIds)
  if (deck.pressure) {
    validatePressure(deck, rooms, doors)
  } else if (
    deck.rooms.some(room => room.pressureCompartmentId !== undefined) ||
    deck.doors.some(
      door =>
        door.pressureBoundary ||
        door.pressureRole !== undefined ||
        door.interlockGroupId !== undefined ||
        door.fromCompartmentId !== undefined ||
        door.toCompartmentId !== undefined
    )
  ) {
    throw new TypeError(`Deck ${deck.id} has pressure references without pressure topology`)
  }
}

function routeUsesPort(
  route: Route,
  roomId: StableId,
  portId: StableId,
  doorId?: StableId
): boolean {
  return [route.startAnchor, route.endAnchor].some(anchor =>
    anchor.kind === 'roomPort'
      ? anchor.roomId === roomId && anchor.portId === portId
      : anchor.kind === 'door' && anchor.roomId === roomId && anchor.doorId === doorId
  )
}

function routeUsesJunction(route: Route, junctionId: StableId): boolean {
  return [route.startAnchor, route.endAnchor].some(
    anchor => anchor.kind === 'junction' && anchor.junctionId === junctionId
  )
}

function routePairHasCorridorAnchor(left: Route, right: Route): boolean {
  return [...([left.startAnchor, left.endAnchor, right.startAnchor, right.endAnchor])].some(
    anchor =>
      anchor.kind === 'corridorPoint' &&
      (anchor.corridorId === left.id || anchor.corridorId === right.id)
  )
}

function validateAnchor(
  owner: Route,
  anchor: RouteAnchor,
  endpoint: IntPoint,
  rooms: ReadonlyMap<StableId, Room>,
  doors: ReadonlyMap<StableId, Door>,
  routes: ReadonlyMap<StableId, Route>,
  junctions: ReadonlyMap<StableId, Junction>
): void {
  if (anchor.kind === 'free') {
    assertAnchorPosition(owner, endpoint, anchor.position)
    return
  }
  if (anchor.kind === 'roomPort') {
    const room = rooms.get(anchor.roomId)
    const port = room?.ports.find(value => value.id === anchor.portId)
    if (!room || !port || !includesId(port.routeIds, owner.id)) {
      throw new TypeError(`Route ${owner.id} has a dangling or non-reciprocal roomPort anchor`)
    }
    if (room.geometry.kind === 'rect' || port.boundary !== undefined) {
      assertAnchorPosition(owner, endpoint, getRoomPortPosition(room.geometry, port))
    }
    return
  }
  if (anchor.kind === 'door') {
    const door = doors.get(anchor.doorId)
    const port = door && rooms.get(anchor.roomId)?.ports.find(value => value.id === door.portId)
    if (
      !door ||
      door.roomId !== anchor.roomId ||
      !port ||
      !includesId(door.routeIds, owner.id) ||
      !includesId(port.routeIds, owner.id)
    ) {
      throw new TypeError(`Route ${owner.id} has a dangling or non-reciprocal door anchor`)
    }
    const room = rooms.get(anchor.roomId)!
    if (room.geometry.kind === 'rect' || port.boundary !== undefined) {
      assertAnchorPosition(owner, endpoint, getRoomPortPosition(room.geometry, port))
    }
    return
  }
  if (anchor.kind === 'junction') {
    const junction = junctions.get(anchor.junctionId)
    if (!junction || !includesId(junction.routeIds, owner.id)) {
      throw new TypeError(`Route ${owner.id} has a dangling or non-reciprocal junction anchor`)
    }
    assertAnchorPosition(owner, endpoint, junction.position)
    return
  }
  const route = routes.get(anchor.corridorId)
  if (
    !route ||
    route.id === owner.id ||
    !route.path.segmentIds.includes(anchor.segmentId) ||
    !includesId(route.linkedRouteIds, owner.id) ||
    !includesId(owner.linkedRouteIds, route.id)
  ) {
    throw new TypeError(`Route ${owner.id} has a dangling or non-reciprocal corridorPoint anchor`)
  }
  const segmentIndex = route.path.segmentIds.indexOf(anchor.segmentId)
  const start = route.path.points[segmentIndex].position
  const end = route.path.points[segmentIndex + 1].position
  assertAnchorPosition(owner, endpoint, {
    x: start.x + (end.x - start.x) * anchor.offset,
    y: start.y + (end.y - start.y) * anchor.offset,
  })
}

export function getRoomPortPosition(
  geometry: RoomGeometry,
  port: RoomPort
): IntPoint {
  if (geometry.kind === 'polygon') return polygonPortPosition(geometry, port)
  if (port.boundary !== undefined) throw new TypeError('Rectangular ports cannot contain a polygon boundary')
  switch (port.side) {
    case 'north':
      return { x: geometry.x + geometry.width * port.offset, y: geometry.y }
    case 'east':
      return { x: geometry.x + geometry.width, y: geometry.y + geometry.height * port.offset }
    case 'south':
      return {
        x: geometry.x + geometry.width * port.offset,
        y: geometry.y + geometry.height,
      }
    case 'west':
      return { x: geometry.x, y: geometry.y + geometry.height * port.offset }
  }
}

function assertAnchorPosition(owner: Route, endpoint: IntPoint, expected: IntPoint): void {
  if (!pointsEqual(endpoint, expected)) {
    throw new TypeError(`Route ${owner.id} endpoint does not match its anchor position`)
  }
}

function validateLayers(deck: MapDeck, entityIds: readonly StableId[]): void {
  const idsOnDeck = new Set(entityIds)
  const expected = new Map<LayerElementKind, Set<StableId>>([
    ['envelope', new Set([deck.facilityEnvelope.id])],
    ['structuralVoid', new Set(deck.structuralVoids.map(value => value.id))],
    ['zone', new Set(deck.zonePolygons.map(value => value.id))],
    ['room', new Set(deck.rooms.map(value => value.id))],
    ['port', new Set(deck.rooms.flatMap(room => room.ports.map(value => value.id)))],
    ['door', new Set(deck.doors.map(value => value.id))],
    ['route', new Set(deck.routes.map(value => value.id))],
    ['junction', new Set(deck.junctions.map(value => value.id))],
  ])
  for (const layer of deck.layers) {
    assertUnique(layer.elements.map(value => value.id), `layer element id in ${layer.id}`)
    for (const element of layer.elements) {
      if (!idsOnDeck.has(element.id) || !expected.get(element.kind)?.has(element.id)) {
        throw new TypeError(`Layer ${layer.id} has a dangling ${element.kind} reference`)
      }
    }
  }
  for (const route of deck.routes) {
    const memberships = deck.layers.filter(layer =>
      layer.elements.some(element => element.kind === 'route' && element.id === route.id)
    )
    if (memberships.length !== 1 || memberships[0].id !== route.layerId) {
      throw new TypeError(`Route ${route.id} must appear exactly once in its declared layer`)
    }
  }
}

function validatePressure(
  deck: MapDeck,
  rooms: ReadonlyMap<StableId, Room>,
  doors: ReadonlyMap<StableId, Door>
): void {
  const pressure = deck.pressure!
  const compartments = new Map(pressure.compartments.map(value => [value.id, value]))
  const groups = new Map(pressure.interlockGroups.map(value => [value.id, value]))
  const outside = compartments.get(pressure.outsideCompartmentId)
  if (!outside || outside.kind !== 'exterior') {
    throw new TypeError('Pressure outside compartment must exist and be exterior')
  }

  const assignedRooms = new Set<StableId>()
  for (const compartment of pressure.compartments) {
    for (const roomId of compartment.roomIds) {
      const room = rooms.get(roomId)
      if (!room || room.pressureCompartmentId !== compartment.id) {
        throw new TypeError(`Pressure compartment ${compartment.id} has a dangling room link`)
      }
      if (assignedRooms.has(roomId)) throw new TypeError(`Room ${roomId} is in multiple compartments`)
      assignedRooms.add(roomId)
    }
  }
  for (const room of rooms.values()) {
    if (
      room.pressureCompartmentId !== undefined &&
      !compartments.get(room.pressureCompartmentId)?.roomIds.includes(room.id)
    ) {
      throw new TypeError(`Room ${room.id} has a non-reciprocal pressure compartment link`)
    }
  }

  for (const door of doors.values()) {
    if (door.pressureBoundary) {
      const hasFrom = door.fromCompartmentId !== undefined
      const hasTo = door.toCompartmentId !== undefined
      const requiresEndpoints =
        door.pressureRole === 'inner-hatch' || door.pressureRole === 'outer-hatch'
      if (door.pressureRole === undefined || hasFrom !== hasTo || (requiresEndpoints && !hasFrom)) {
        throw new TypeError(`Pressure door ${door.id} has an incomplete compartment chain`)
      }
      if (
        hasFrom &&
        hasTo &&
        (!compartments.has(door.fromCompartmentId!) ||
          !compartments.has(door.toCompartmentId!) ||
          door.fromCompartmentId === door.toCompartmentId)
      ) {
        throw new TypeError(`Pressure door ${door.id} has an incomplete compartment chain`)
      }
    }
    if (door.pressureRole === 'outer-hatch') {
      if (
        !door.exterior ||
        door.interlockGroupId === undefined ||
        !pressure.exteriorHatchDoorIds.includes(door.id) ||
        groups.get(door.interlockGroupId)?.outerDoorId !== door.id
      ) {
        throw new TypeError(`Exterior hatch ${door.id} has an invalid interlock chain`)
      }
    }
    if (door.pressureRole === 'inner-hatch') {
      if (
        door.exterior ||
        door.interlockGroupId === undefined ||
        !groups.get(door.interlockGroupId)?.innerDoorIds.includes(door.id)
      ) {
        throw new TypeError(`Inner hatch ${door.id} has an invalid interlock chain`)
      }
    }
  }

  for (const group of pressure.interlockGroups) {
    const chamber = rooms.get(group.chamberRoomId)
    const chamberCompartment = chamber?.pressureCompartmentId
      ? compartments.get(chamber.pressureCompartmentId)
      : undefined
    if (!chamber || chamberCompartment?.kind !== 'airlock') {
      throw new TypeError(`Interlock ${group.id} chamber must belong to an airlock compartment`)
    }
    if (group.innerDoorIds.length === 0) {
      throw new TypeError(`Interlock ${group.id} must contain an inner door`)
    }
    for (const doorId of group.innerDoorIds) {
      const door = doors.get(doorId)
      if (
        !door ||
        door.pressureRole !== 'inner-hatch' ||
        door.interlockGroupId !== group.id ||
        door.exterior ||
        !doorTouchesCompartment(door, chamberCompartment.id) ||
        !doorOtherCompartmentIsInternal(door, chamberCompartment.id, compartments)
      ) {
        throw new TypeError(`Interlock ${group.id} has an invalid inner hatch chain`)
      }
    }
    if (group.outerDoorId === undefined) {
      if (group.innerDoorIds.length < 2) {
        throw new TypeError(`Internal interlock ${group.id} must contain two inner doors`)
      }
      continue
    }
    const outer = doors.get(group.outerDoorId)
    if (
      !outer ||
      outer.pressureRole !== 'outer-hatch' ||
      !outer.exterior ||
      outer.interlockGroupId !== group.id ||
      !doorTouchesCompartment(outer, chamberCompartment.id) ||
      !doorTouchesCompartment(outer, pressure.outsideCompartmentId) ||
      !pressure.exteriorHatchDoorIds.includes(outer.id)
    ) {
      throw new TypeError(`Interlock ${group.id} has an invalid exterior hatch chain`)
    }
  }

  for (const hatchId of pressure.exteriorHatchDoorIds) {
    const hatch = doors.get(hatchId)
    if (
      !hatch ||
      hatch.pressureRole !== 'outer-hatch' ||
      !hatch.exterior ||
      hatch.interlockGroupId === undefined ||
      groups.get(hatch.interlockGroupId)?.outerDoorId !== hatch.id
    ) {
      throw new TypeError(`Exterior hatch ${hatchId} has an invalid interlock chain`)
    }
  }
}

function doorTouchesCompartment(door: Door, compartmentId: StableId): boolean {
  return door.fromCompartmentId === compartmentId || door.toCompartmentId === compartmentId
}

function doorOtherCompartmentIsInternal(
  door: Door,
  chamberId: StableId,
  compartments: ReadonlyMap<StableId, PressureCompartment>
): boolean {
  const otherId = door.fromCompartmentId === chamberId ? door.toCompartmentId : door.fromCompartmentId
  return otherId !== undefined && otherId !== chamberId && compartments.get(otherId)?.kind !== 'exterior'
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) deepFreeze(child)
  }
  return value
}

export function createMapDocumentV2(content: MapDocumentV2Content): MapDocumentV2 {
  if (content.decks.length === 0) throw new TypeError('A map document must contain a deck')
  const document: MapDocumentV2 = {
    format: MAP_DOCUMENT_V2_FORMAT,
    schemaVersion: MAP_DOCUMENT_V2_SCHEMA_VERSION,
    generatorVersion: semantic(
      content.generatorVersion ?? CURRENT_GENERATOR_VERSION,
      'Generator version'
    ),
    units: MAP_DOCUMENT_V2_UNITS,
    id: stableId(content.id),
    archetype: content.archetype,
    decks: content.decks.map(deck => normalizeDeck(deck, content.archetype)),
    locks: (content.locks ?? []).map(lock => ({
      id: stableId(lock.id),
      scope: lock.scope,
      target:
        lock.target.kind === 'document'
          ? { kind: 'document' }
          : lock.target.kind === 'deck'
            ? { kind: 'deck', deckId: stableId(lock.target.deckId) }
            : {
                kind: 'entity',
                deckId: stableId(lock.target.deckId),
                entityKind: lock.target.entityKind,
                entityId: stableId(lock.target.entityId),
              },
      ...(lock.reason === undefined
        ? {}
        : { reason: semantic(lock.reason, 'Lock reason') }),
    })),
    provenance: {
      source: semantic(content.provenance.source, 'Provenance source'),
      sourceVersion: semantic(content.provenance.sourceVersion, 'Provenance source version'),
      ...(content.provenance.seed === undefined
        ? {}
        : { seed: semantic(content.provenance.seed, 'Provenance seed') }),
      ...(content.provenance.subtype === undefined
        ? {}
        : { subtype: semantic(content.provenance.subtype, 'Provenance subtype') }),
      ...(content.provenance.sizeTier === undefined
        ? {}
        : { sizeTier: semantic(content.provenance.sizeTier, 'Provenance size tier') }),
      ...(content.provenance.generatedAt === undefined
        ? {}
        : { generatedAt: semantic(content.provenance.generatedAt, 'Provenance generated at') }),
      ...(content.provenance.parentDocumentId === undefined
        ? {}
        : { parentDocumentId: stableId(content.provenance.parentDocumentId) }),
      stages: content.provenance.stages.map(stage => ({
        name: semantic(stage.name, 'Provenance stage name'),
        version: semantic(stage.version, 'Provenance stage version'),
      })),
    },
  }

  assertUnique([document.id, ...document.decks.map(deck => deck.id)], 'document or deck id')
  assertUnique(document.locks.map(lock => lock.id), 'lock id')
  for (const deck of document.decks) validateDeck(deck)
  validateLocks(document)
  return deepFreeze(document)
}

function validateLocks(document: MapDocumentV2): void {
  const decks = new Map(document.decks.map(deck => [deck.id, deck]))
  for (const lock of document.locks) {
    if (lock.target.kind === 'document') continue
    const deck = decks.get(lock.target.deckId)
    if (!deck) throw new TypeError(`Lock ${lock.id} has a dangling deck target`)
    if (lock.target.kind === 'deck') continue
    const idsByKind: Record<LockEntityKind, readonly StableId[]> = {
      envelope: [deck.facilityEnvelope.id],
      structuralVoid: deck.structuralVoids.map(value => value.id),
      zone: deck.zonePolygons.map(value => value.id),
      room: deck.rooms.map(value => value.id),
      port: deck.rooms.flatMap(room => room.ports.map(value => value.id)),
      door: deck.doors.map(value => value.id),
      route: deck.routes.map(value => value.id),
      junction: deck.junctions.map(value => value.id),
      layer: deck.layers.map(value => value.id),
    }
    if (!idsByKind[lock.target.entityKind].includes(lock.target.entityId)) {
      throw new TypeError(`Lock ${lock.id} has a dangling entity target`)
    }
  }
}

/** Rebuilds and validates an already-shaped V2 document without migration. */
export function normalizeMapDocumentV2(document: MapDocumentV2): MapDocumentV2 {
  if (document.format !== MAP_DOCUMENT_V2_FORMAT) {
    throw new TypeError(`Unsupported map document format: ${document.format}`)
  }
  if (document.schemaVersion !== MAP_DOCUMENT_V2_SCHEMA_VERSION) {
    throw new TypeError(`Unsupported map document schema version: ${document.schemaVersion}`)
  }
  if (
    document.units.kind !== MAP_DOCUMENT_V2_UNITS.kind ||
    document.units.unitsPerCell !== MAP_DOCUMENT_V2_UNITS.unitsPerCell
  ) {
    throw new TypeError('Unsupported map document geometry units')
  }
  return createMapDocumentV2(document)
}
