import type { IntPoint, MultiPolygon, Ring } from '../geometry/types'
import { rasterizePolygonGeometry } from '../geometry/rasterize'
import { routeSafetyPadding, CANONICAL_ROUTE_LATTICE_UNITS } from './canonicalRouteRouter'
import {
  compileFacilityEnvelopeV1,
  consumeFacilityCompilerWorkV1,
  createFacilityCompilerWorkBudgetV1,
  FACILITY_COMPILER_V1,
  FacilityCompilerError,
  validateFacilityCompilerInputV1,
  validateFacilityCompilerInputLengthsV1,
  type FacilityCompilerWorkBudgetV1,
} from './facilityEnvelopeCompiler'
import {
  CURRENT_GENERATOR_VERSION,
  MAP_DOCUMENT_V2_FORMAT,
  createMapDocumentV2,
  getRoomPortPosition,
  normalizeMultiPolygon,
  stableId,
  type DeckPressureTopology,
  type Door,
  type Junction,
  type LayerElementKind,
  type LockScope,
  type MapArchetype,
  type MapDeck,
  type MapDocumentV2,
  type MapDocumentV2Content,
  type MapLayer,
  type MapLock,
  type MapProvenance,
  type PressureCompartment,
  type Room,
  type Route,
  type StableId,
  type StructuralVoid,
  type ZonePolygon,
} from './mapDocumentV2'
import {
  geometryUnits,
  MAP_DOCUMENT_V2_UNITS,
  type GeometryUnitSystem,
} from './geometryUnits'

export const MAP_DOCUMENT_V3_SCHEMA_VERSION = 3 as const

export type LayerElementKindV3 =
  | LayerElementKind
  | 'facilitySection'
  | 'facilityConnection'
export type LockEntityKindV3 = LayerElementKindV3 | 'layer'
export type FacilityConnectionKind =
  | 'sealed-neck'
  | 'covered-link'
  | 'exposed-link'
  | 'buried-link'

export interface FacilitySection {
  readonly id: StableId
  readonly role: string
  readonly geometry: MultiPolygon
  readonly pressureCompartmentId?: StableId
}

export interface FacilityBoundaryPortal {
  readonly id: StableId
  readonly sectionId: StableId
  readonly position: IntPoint
  readonly width: number
  readonly pressureBoundary: boolean
  readonly pressureRole?: 'bulkhead'
  readonly fromCompartmentId?: StableId
  readonly toCompartmentId?: StableId
  readonly accessRole?: string
}

export interface FacilityConnection {
  readonly id: StableId
  readonly kind: FacilityConnectionKind
  readonly geometry: MultiPolygon
  readonly pressureCompartmentId?: StableId
  readonly from: FacilityBoundaryPortal
  readonly to: FacilityBoundaryPortal
}

export type FacilityAuthorship =
  | { readonly kind: 'envelope-authored' }
  | {
      readonly kind: 'section-graph'
      readonly compilerVersion: 1
      readonly sections: readonly FacilitySection[]
      readonly connections: readonly FacilityConnection[]
    }

export interface RoomV3 extends Room {
  readonly facilitySectionId?: StableId
}

export interface RouteProfileV1 {
  readonly version: 1
  readonly purpose: string
  readonly traversalMode: string
  readonly exposure: 'interior' | 'covered' | 'exposed' | 'buried'
  readonly accessRole?: string
  readonly hazardRoles: readonly string[]
  readonly scenarioRoles: readonly string[]
}

export interface RouteV3 extends Route {
  readonly profile: RouteProfileV1
}

export interface PressureCompartmentV3 extends PressureCompartment {
  readonly facilitySectionIds: readonly StableId[]
  readonly facilityConnectionIds: readonly StableId[]
}

export interface DeckPressureTopologyV3 extends Omit<DeckPressureTopology, 'version' | 'compartments'> {
  readonly version: 2
  readonly compartments: readonly PressureCompartmentV3[]
}

export interface LayerElementRefV3 {
  readonly kind: LayerElementKindV3
  readonly id: StableId
}

export interface MapLayerV3 extends Omit<MapLayer, 'elements'> {
  readonly elements: readonly LayerElementRefV3[]
}

export type LockTargetV3 =
  | { readonly kind: 'document' }
  | { readonly kind: 'deck'; readonly deckId: StableId }
  | {
      readonly kind: 'entity'
      readonly deckId: StableId
      readonly entityKind: LockEntityKindV3
      readonly entityId: StableId
    }

export interface MapLockV3 extends Omit<MapLock, 'target'> {
  readonly target: LockTargetV3
}

export interface MapDeckV3 extends Omit<MapDeck, 'rooms' | 'routes' | 'pressure' | 'layers'> {
  readonly facilityAuthorship: FacilityAuthorship
  readonly rooms: readonly RoomV3[]
  readonly routes: readonly RouteV3[]
  readonly pressure?: DeckPressureTopologyV3
  readonly layers: readonly MapLayerV3[]
}

export interface MapDocumentV3 extends Omit<MapDocumentV2, 'schemaVersion' | 'decks' | 'locks'> {
  readonly schemaVersion: typeof MAP_DOCUMENT_V3_SCHEMA_VERSION
  readonly decks: readonly MapDeckV3[]
  readonly locks: readonly MapLockV3[]
}

export type MapDocument = MapDocumentV3

export const FACILITY_VALIDATOR_V1 = Object.freeze({
  maxDecks: 16,
  maxRooms: 512,
  maxRoutes: 512,
  maxRoutePoints: 8_192,
  maxGeometryVertices: 32_768,
})

type InputValue<T> = T extends StableId
  ? string
  : T extends readonly (infer Item)[]
    ? InputValue<Item>[]
    : T extends object
      ? { -readonly [Key in keyof T]: InputValue<T[Key]> }
      : T

type RoomV3Content = Omit<InputValue<RoomV3>, 'exterior' | 'tags'> & {
  exterior?: boolean
  tags?: string[]
}

export type MapDeckV3Content = Omit<
  InputValue<MapDeckV3>,
  'structuralVoids' | 'zonePolygons' | 'rooms' | 'doors' | 'routes' | 'junctions' | 'layers'
> & {
  structuralVoids?: InputValue<readonly StructuralVoid[]>
  zonePolygons?: InputValue<readonly ZonePolygon[]>
  rooms?: RoomV3Content[]
  doors?: InputValue<readonly Door[]>
  routes?: InputValue<readonly RouteV3[]>
  junctions?: InputValue<readonly Junction[]>
  layers?: InputValue<readonly MapLayerV3[]>
}

export interface MapDocumentV3Content {
  id: string
  archetype: MapArchetype
  decks: MapDeckV3Content[]
  locks?: InputValue<readonly MapLockV3[]>
  provenance: InputValue<MapProvenance>
  generatorVersion?: string
}

const connectionKinds = new Set<FacilityConnectionKind>([
  'sealed-neck',
  'covered-link',
  'exposed-link',
  'buried-link',
])
const layerKinds = new Set<LayerElementKindV3>([
  'envelope',
  'structuralVoid',
  'zone',
  'facilitySection',
  'facilityConnection',
  'room',
  'port',
  'door',
  'route',
  'junction',
])
const lockEntityKinds = new Set<LockEntityKindV3>([...layerKinds, 'layer'])
const lockScopes = new Set<LockScope>([
  'geometry',
  'content',
  'connections',
  'routes',
  'hull',
  'style',
])

function semantic(value: string, label: string): string {
  if (value.trim().length === 0) throw new TypeError(`${label} must not be empty`)
  return value
}

function positiveUnits(value: number, label: string): number {
  const units = geometryUnits(value)
  if (units <= 0) throw new RangeError(`${label} must be positive`)
  return units
}

function point(value: IntPoint): IntPoint {
  return { x: geometryUnits(value.x), y: geometryUnits(value.y) }
}

function ids(values: readonly string[], label: string): StableId[] {
  const normalized = values.map(stableId)
  assertUnique(normalized, label)
  return normalized
}

function normalizeProfile(profile: InputValue<RouteProfileV1>, routeId: string): RouteProfileV1 {
  if (profile.version !== 1) throw new TypeError(`Route ${routeId} has an unsupported profile version`)
  if (!['interior', 'covered', 'exposed', 'buried'].includes(profile.exposure)) {
    throw new TypeError(`Route ${routeId} has an unsupported exposure`)
  }
  return {
    version: 1,
    purpose: semantic(profile.purpose, 'Route profile purpose'),
    traversalMode: semantic(profile.traversalMode, 'Route traversal mode'),
    exposure: profile.exposure,
    ...(profile.accessRole === undefined
      ? {}
      : { accessRole: semantic(profile.accessRole, 'Route access role') }),
    hazardRoles: profile.hazardRoles.map(value => semantic(value, 'Route hazard role')),
    scenarioRoles: profile.scenarioRoles.map(value => semantic(value, 'Route scenario role')),
  }
}

function normalizePortal(portal: InputValue<FacilityBoundaryPortal>): FacilityBoundaryPortal {
  return {
    id: stableId(portal.id),
    sectionId: stableId(portal.sectionId),
    position: point(portal.position),
    width: positiveUnits(portal.width, 'Facility portal width'),
    pressureBoundary: portal.pressureBoundary,
    ...(portal.pressureRole === undefined ? {} : { pressureRole: portal.pressureRole }),
    ...(portal.fromCompartmentId === undefined
      ? {}
      : { fromCompartmentId: stableId(portal.fromCompartmentId) }),
    ...(portal.toCompartmentId === undefined
      ? {}
      : { toCompartmentId: stableId(portal.toCompartmentId) }),
    ...(portal.accessRole === undefined
      ? {}
      : { accessRole: semantic(portal.accessRole, 'Facility portal access role') }),
  }
}

function normalizeAuthorship(value: InputValue<FacilityAuthorship>): FacilityAuthorship {
  if (value.kind === 'envelope-authored') return { kind: value.kind }
  if (value.kind !== 'section-graph' || value.compilerVersion !== 1) {
    throw new TypeError('Unsupported facility authorship or compiler version')
  }
  return {
    kind: value.kind,
    compilerVersion: 1,
    sections: value.sections.map(section => ({
      id: stableId(section.id),
      role: semantic(section.role, 'Facility section role'),
      geometry: normalizeMultiPolygon(section.geometry),
      ...(section.pressureCompartmentId === undefined
        ? {}
        : { pressureCompartmentId: stableId(section.pressureCompartmentId) }),
    })),
    connections: value.connections.map(connection => {
      if (!connectionKinds.has(connection.kind)) {
        throw new TypeError(`Unsupported facility connection kind: ${connection.kind}`)
      }
      return {
        id: stableId(connection.id),
        kind: connection.kind,
        geometry: normalizeMultiPolygon(connection.geometry),
        ...(connection.pressureCompartmentId === undefined
          ? {}
          : { pressureCompartmentId: stableId(connection.pressureCompartmentId) }),
        from: normalizePortal(connection.from),
        to: normalizePortal(connection.to),
      }
    }),
  }
}

function v2DeckContent(content: MapDeckV3Content): MapDocumentV2Content['decks'][number] {
  const { facilityAuthorship: _authorship, ...deck } = content
  return {
    ...deck,
    rooms: (content.rooms ?? []).map(room => {
      const { facilitySectionId: _section, ...base } = room
      return base
    }),
    routes: (content.routes ?? []).map(route => {
      const { profile: _profile, ...base } = route
      return base
    }),
    layers: (content.layers ?? []).map(layer => ({
      ...layer,
      elements: layer.elements.filter(element =>
        element.kind !== 'facilitySection' && element.kind !== 'facilityConnection'
      ) as InputValue<MapLayer['elements']>,
    })),
    ...(content.pressure === undefined
      ? {}
      : {
          pressure: {
            ...content.pressure,
            version: 1,
            compartments: content.pressure.compartments.map(compartment => {
              const {
                facilitySectionIds: _sections,
                facilityConnectionIds: _connections,
                ...base
              } = compartment
              return base
            }),
          },
        }),
  } as MapDocumentV2Content['decks'][number]
}

function normalizePressure(
  content: MapDeckV3Content['pressure'],
  base: DeckPressureTopology | undefined,
): DeckPressureTopologyV3 | undefined {
  if (content === undefined || base === undefined) return undefined
  if (content.version !== 2) throw new TypeError('Unsupported pressure topology version')
  return {
    ...base,
    version: 2,
    compartments: base.compartments.map((compartment, index) => ({
      ...compartment,
      facilitySectionIds: ids(
        content.compartments[index].facilitySectionIds,
        'Pressure compartment facility section ids',
      ),
      facilityConnectionIds: ids(
        content.compartments[index].facilityConnectionIds,
        'Pressure compartment facility connection ids',
      ),
    })),
  }
}

function normalizeLock(lock: InputValue<MapLockV3>): MapLockV3 {
  if (!lockScopes.has(lock.scope)) {
    throw new TypeError(`Unsupported lock scope: ${lock.scope}`)
  }
  if (lock.target.kind === 'entity' && !lockEntityKinds.has(lock.target.entityKind)) {
    throw new TypeError(`Unsupported lock entity kind: ${lock.target.entityKind}`)
  }
  return {
    id: stableId(lock.id),
    scope: lock.scope as LockScope,
    target: lock.target.kind === 'document'
      ? { kind: 'document' }
      : lock.target.kind === 'deck'
        ? { kind: 'deck', deckId: stableId(lock.target.deckId) }
        : {
            kind: 'entity',
            deckId: stableId(lock.target.deckId),
            entityKind: lock.target.entityKind,
            entityId: stableId(lock.target.entityId),
          },
    ...(lock.reason === undefined ? {} : { reason: semantic(lock.reason, 'Lock reason') }),
  }
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) deepFreeze(child)
  }
  return value
}

type RawRecord = Record<PropertyKey, unknown>

function rawRecord(value: unknown): RawRecord | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as RawRecord
    : undefined
}

function rawArray(value: unknown): readonly unknown[] | undefined {
  return Array.isArray(value) ? value : undefined
}

function failFacilityValidatorCardinality(message: string): never {
  throw new TypeError(`facility-validator-cardinality-budget: ${message}`)
}

function checkedValidatorCount(total: number, additional: number, label: string): number {
  const result = total + additional
  if (!Number.isSafeInteger(result) || result > FACILITY_VALIDATOR_V1.maxGeometryVertices) {
    failFacilityValidatorCardinality(`${label} exceeds ${FACILITY_VALIDATOR_V1.maxGeometryVertices}`)
  }
  return result
}

function rawMultiPolygonVertexCount(
  value: unknown,
  label: string,
  addTraversal: (length: number, label: string) => void,
): number {
  const geometry = rawRecord(value)
  if (geometry === undefined) return 0
  const polygons = rawArray(geometry.polygons)
  if (polygons === undefined) return 0
  addTraversal(polygons.length, label)
  let total = 0
  for (let polygonIndex = 0; polygonIndex < polygons.length; polygonIndex += 1) {
    const polygon = rawRecord(polygons[polygonIndex])
    if (polygon === undefined) continue
    const outer = rawArray(polygon.outer)
    if (outer !== undefined) {
      addTraversal(outer.length, label)
      total = checkedValidatorCount(total, outer.length, label)
    }
    const holes = polygon.holes === undefined
      ? []
      : rawArray(polygon.holes)
    if (holes === undefined) continue
    addTraversal(holes.length, label)
    for (let holeIndex = 0; holeIndex < holes.length; holeIndex += 1) {
      const hole = rawArray(holes[holeIndex])
      if (hole === undefined) continue
      addTraversal(hole.length, label)
      total = checkedValidatorCount(total, hole.length, label)
    }
  }
  return total
}

function rawCompilerLengthSource(
  value: unknown,
  label: string,
  addTraversal: (length: number, label: string) => void,
): FacilitySection | undefined {
  const source = rawRecord(value)
  if (source === undefined) return undefined
  const geometry = rawRecord(source.geometry)
  if (geometry === undefined) return undefined
  const polygons = rawArray(geometry.polygons)
  if (polygons === undefined) return undefined
  rawMultiPolygonVertexCount(geometry, label, addTraversal)
  if (polygons.length !== 1) return value as FacilitySection
  const polygon = rawRecord(polygons[0])
  if (polygon === undefined || rawArray(polygon.outer) === undefined) return undefined
  const holes = polygon.holes === undefined ? [] : rawArray(polygon.holes)
  if (holes === undefined) return undefined
  if (holes.length > FACILITY_COMPILER_V1.maxHolesPerPolygon) return value as FacilitySection
  for (let holeIndex = 0; holeIndex < holes.length; holeIndex += 1) {
    if (rawArray(holes[holeIndex]) === undefined) return undefined
  }
  return value as FacilitySection
}

/** Length-only preflight used before normalization or schema traversal. */
export function preflightMapDocumentV3SectionGraphsV1(input: unknown): void {
  if (input === null || typeof input !== 'object') return
  const document = input as RawRecord
  if (!Array.isArray(document.decks)) return
  const decks = document.decks
  const deckCount = decks.length
  let nestedEntries = 0
  let documentCollectionsCounted = false
  const addNested = (length: number, label: string): void => {
    nestedEntries = checkedValidatorCount(nestedEntries, length, label)
  }
  if (deckCount > FACILITY_VALIDATOR_V1.maxDecks) {
    failFacilityValidatorCardinality(`document has more than ${FACILITY_VALIDATOR_V1.maxDecks} decks`)
  }
  addNested(deckCount, 'document deck entries')
  for (let deckIndex = 0; deckIndex < deckCount; deckIndex += 1) {
    const deckValue = decks[deckIndex]
    const deck = rawRecord(deckValue)
    if (deck === undefined) continue
    const authorship = rawRecord(deck.facilityAuthorship)
    if (authorship === undefined) continue
    if (authorship.kind !== 'section-graph') continue

    const sections = rawArray(authorship.sections) ?? []
    const connections = rawArray(authorship.connections) ?? []
    const sourceCount = sections.length + connections.length
    if (!Number.isSafeInteger(sourceCount) || sourceCount > FACILITY_COMPILER_V1.maxSources) {
      throw new FacilityCompilerError(
        'facility-compiler-source-budget',
        `deck ${deckIndex} facility graph exceeds compiler v1 cardinality`,
      )
    }
    addNested(sourceCount, 'document nested entries')

    const rooms = rawArray(deck.rooms) ?? []
    const routes = rawArray(deck.routes) ?? []
    if (rooms.length > FACILITY_VALIDATOR_V1.maxRooms) {
      failFacilityValidatorCardinality(`deck ${deckIndex} has too many rooms`)
    }
    if (routes.length > FACILITY_VALIDATOR_V1.maxRoutes) {
      failFacilityValidatorCardinality(`deck ${deckIndex} has too many routes`)
    }
    addNested(rooms.length + routes.length, 'document nested entries')

    const compilerSections: FacilitySection[] = []
    for (let sourceIndex = 0; sourceIndex < sections.length; sourceIndex += 1) {
      const source = rawCompilerLengthSource(
        sections[sourceIndex],
        `deck ${deckIndex} section ${sourceIndex} geometry`,
        addNested,
      )
      if (source !== undefined) compilerSections.push(source)
    }
    const compilerConnections: FacilitySection[] = []
    for (let sourceIndex = 0; sourceIndex < connections.length; sourceIndex += 1) {
      const source = rawCompilerLengthSource(
        connections[sourceIndex],
        `deck ${deckIndex} connection ${sourceIndex} geometry`,
        addNested,
      )
      if (source !== undefined) compilerConnections.push(source)
    }
    if (compilerSections.length + compilerConnections.length > 0) {
      validateFacilityCompilerInputLengthsV1({
        sections: compilerSections,
        connections: compilerConnections,
      })
    }

    let routePoints = 0
    let geometryVertices = 0
    if (!documentCollectionsCounted) {
      const locks = rawArray(document.locks)
      if (locks !== undefined) addNested(locks.length, 'document nested entries')
      const provenance = rawRecord(document.provenance)
      const stages = provenance === undefined ? undefined : rawArray(provenance.stages)
      if (stages !== undefined) addNested(stages.length, 'document nested entries')
      documentCollectionsCounted = true
    }
    const doors = rawArray(deck.doors) ?? []
    const junctions = rawArray(deck.junctions) ?? []
    const layers = rawArray(deck.layers) ?? []
    const zones = rawArray(deck.zonePolygons) ?? []
    addNested(doors.length, 'document nested entries')
    addNested(junctions.length, 'document nested entries')
    addNested(layers.length, 'deck nested entries')
    addNested(zones.length, 'document nested entries')
    for (let zoneIndex = 0; zoneIndex < zones.length; zoneIndex += 1) {
      const zone = rawRecord(zones[zoneIndex])
      if (zone === undefined) continue
      rawMultiPolygonVertexCount(
        zone.geometry,
        `deck ${deckIndex} zone ${zoneIndex}`,
        addNested,
      )
      const adjacencyConstraints = rawArray(zone.adjacencyConstraints)
      if (adjacencyConstraints !== undefined) {
        addNested(adjacencyConstraints.length, 'document nested entries')
      }
    }
    for (let routeIndex = 0; routeIndex < routes.length; routeIndex += 1) {
      const route = rawRecord(routes[routeIndex])
      if (route === undefined) continue
      const path = rawRecord(route.path)
      if (path !== undefined) {
        const points = rawArray(path.points)
        if (points !== undefined) {
          addNested(points.length, 'document nested entries')
          routePoints += points.length
          if (!Number.isSafeInteger(routePoints) || routePoints > FACILITY_VALIDATOR_V1.maxRoutePoints) {
            failFacilityValidatorCardinality(`deck ${deckIndex} route points exceed the validator limit`)
          }
          geometryVertices = checkedValidatorCount(
            geometryVertices,
            points.length,
            `deck ${deckIndex} geometry vertices`,
          )
        }
        const segmentIds = rawArray(path.segmentIds)
        if (segmentIds !== undefined) addNested(segmentIds.length, 'document nested entries')
      }
      const linkedRouteIds = rawArray(route.linkedRouteIds)
      if (linkedRouteIds !== undefined) addNested(linkedRouteIds.length, 'document nested entries')
      const profile = rawRecord(route.profile)
      if (profile !== undefined) {
        const hazardRoles = rawArray(profile.hazardRoles)
        const scenarioRoles = rawArray(profile.scenarioRoles)
        if (hazardRoles !== undefined) addNested(hazardRoles.length, 'document nested entries')
        if (scenarioRoles !== undefined) addNested(scenarioRoles.length, 'document nested entries')
      }
    }

    for (let roomIndex = 0; roomIndex < rooms.length; roomIndex += 1) {
      const room = rawRecord(rooms[roomIndex])
      if (room === undefined) continue
      const ports = rawArray(room.ports)
      const tags = rawArray(room.tags)
      if (ports !== undefined) {
        addNested(ports.length, 'document nested entries')
        for (let portIndex = 0; portIndex < ports.length; portIndex += 1) {
          const port = rawRecord(ports[portIndex])
          if (port === undefined) continue
          const routeIds = rawArray(port.routeIds)
          if (routeIds !== undefined) addNested(routeIds.length, 'document nested entries')
        }
      }
      if (tags !== undefined) addNested(tags.length, 'document nested entries')
      const geometry = rawRecord(room.geometry)
      if (geometry === undefined) continue
      const count = geometry.kind === 'rect'
        ? 4
        : rawMultiPolygonVertexCount(
            geometry.geometry,
            `deck ${deckIndex} room ${roomIndex} geometry`,
            addNested,
          )
      geometryVertices = checkedValidatorCount(
        geometryVertices,
        count,
        `deck ${deckIndex} geometry vertices`,
      )
    }

    for (let doorIndex = 0; doorIndex < doors.length; doorIndex += 1) {
      const door = rawRecord(doors[doorIndex])
      if (door === undefined) continue
      const routeIds = rawArray(door.routeIds)
      if (routeIds !== undefined) addNested(routeIds.length, 'document nested entries')
    }
    for (let junctionIndex = 0; junctionIndex < junctions.length; junctionIndex += 1) {
      const junction = rawRecord(junctions[junctionIndex])
      if (junction === undefined) continue
      const routeIds = rawArray(junction.routeIds)
      if (routeIds !== undefined) addNested(routeIds.length, 'document nested entries')
    }
    const voids = rawArray(deck.structuralVoids) ?? []
    if (voids.length > Math.floor(FACILITY_VALIDATOR_V1.maxGeometryVertices / 3)) {
      failFacilityValidatorCardinality(`deck ${deckIndex} has too many structural voids`)
    }
    addNested(voids.length, 'document nested entries')
    for (let voidIndex = 0; voidIndex < voids.length; voidIndex += 1) {
      const value = rawRecord(voids[voidIndex])
      if (value === undefined) continue
      geometryVertices = checkedValidatorCount(
        geometryVertices,
        rawMultiPolygonVertexCount(
          value.geometry,
          `deck ${deckIndex} structural void ${voidIndex}`,
          addNested,
        ),
        `deck ${deckIndex} geometry vertices`,
      )
    }

    for (let layerIndex = 0; layerIndex < layers.length; layerIndex += 1) {
      const layer = rawRecord(layers[layerIndex])
      if (layer === undefined) continue
      const elements = rawArray(layer.elements)
      if (elements !== undefined) addNested(elements.length, 'document nested entries')
    }
    const pressure = rawRecord(deck.pressure)
    if (pressure !== undefined) {
      const compartments = rawArray(pressure.compartments) ?? []
      const groups = rawArray(pressure.interlockGroups) ?? []
      addNested(compartments.length + groups.length, 'document nested entries')
      const exteriorHatchDoorIds = rawArray(pressure.exteriorHatchDoorIds)
      if (exteriorHatchDoorIds !== undefined) {
        addNested(exteriorHatchDoorIds.length, 'document nested entries')
      }
      for (let compartmentIndex = 0; compartmentIndex < compartments.length; compartmentIndex += 1) {
        const compartmentValue = compartments[compartmentIndex]
        const compartment = rawRecord(compartmentValue)
        if (compartment === undefined) continue
        const roomIds = rawArray(compartment.roomIds)
        const sectionIds = rawArray(compartment.facilitySectionIds)
        const connectionIds = rawArray(compartment.facilityConnectionIds)
        if (roomIds !== undefined) addNested(roomIds.length, 'document nested entries')
        if (sectionIds !== undefined) addNested(sectionIds.length, 'document nested entries')
        if (connectionIds !== undefined) addNested(connectionIds.length, 'document nested entries')
      }
      for (let groupIndex = 0; groupIndex < groups.length; groupIndex += 1) {
        const groupValue = groups[groupIndex]
        const group = rawRecord(groupValue)
        if (group === undefined) continue
        const innerDoorIds = rawArray(group.innerDoorIds)
        if (innerDoorIds !== undefined) addNested(innerDoorIds.length, 'document nested entries')
      }
    }

    const envelope = rawRecord(deck.facilityEnvelope)
    if (envelope !== undefined) {
      rawMultiPolygonVertexCount(
        envelope.geometry,
        `deck ${deckIndex} facility envelope`,
        addNested,
      )
    }
  }
}

const SNAPSHOT_MAX_ENTRIES = FACILITY_VALIDATOR_V1.maxGeometryVertices * 16
const SNAPSHOT_MAX_DEPTH = 256

/** Internal marker separating hostile access from deliberate validation failure. */
export class MapDocumentV3BoundaryAccessError extends TypeError {
  constructor(error: unknown) {
    let message = 'Document boundary access failed'
    try {
      if (error instanceof Error && typeof error.message === 'string') message = error.message
    } catch {
      // The thrown value itself may be hostile.
    }
    super(message)
    this.name = 'MapDocumentV3BoundaryAccessError'
  }
}

/** Internal read-once boundary. The memoized hostile-source view never escapes. */
export function snapshotMapDocumentV3(
  input: unknown,
  rootValues?: ReadonlyMap<string, unknown>,
): unknown {
  if (input === null || typeof input !== 'object') return input

  const cache = new WeakMap<object, Map<PropertyKey, unknown>>()
  const views = new WeakMap<object, object>()
  const clones = new WeakMap<object, object>()
  let entries = 0

  const boundary = <T>(readValue: () => T): T => {
    try {
      return readValue()
    } catch (error) {
      if (error instanceof MapDocumentV3BoundaryAccessError) throw error
      throw new MapDocumentV3BoundaryAccessError(error)
    }
  }
  const isArray = (value: object): boolean => boundary(() => Array.isArray(value))
  const readOnce = (source: object, property: PropertyKey): unknown => {
    let values = cache.get(source)
    if (values === undefined) {
      values = new Map()
      cache.set(source, values)
    }
    if (values.has(property)) return values.get(property)
    if (source === input && typeof property === 'string' && rootValues?.has(property)) {
      const value = rootValues.get(property)
      values.set(property, value)
      return value
    }
    const value = boundary(() => {
      if (isArray(source) && property === 'length') return (source as unknown[]).length
      const descriptor = Object.getOwnPropertyDescriptor(source, property)
      if (descriptor === undefined || !descriptor.enumerable) return undefined
      return Reflect.get(source, property)
    })
    values.set(property, value)
    return value
  }
  const readView = (source: unknown): unknown => {
    if (source === null || typeof source !== 'object') return source
    const existing = views.get(source)
    if (existing !== undefined) return existing
    const sourceIsArray = isArray(source)
    const facade = sourceIsArray ? [] : Object.create(null) as object
    const proxy = new Proxy(facade, {
      get(_target, property) {
        if (sourceIsArray && property === Symbol.iterator) {
          return function* cachedValues() {
            const length = readOnce(source, 'length') as number
            for (let index = 0; index < length; index += 1) {
              yield readView(readOnce(source, String(index)))
            }
          }
        }
        return readView(readOnce(source, property))
      },
    })
    views.set(source, proxy)
    return proxy
  }
  const charge = (count: number): void => {
    entries += count
    if (!Number.isSafeInteger(entries) || entries > SNAPSHOT_MAX_ENTRIES) {
      failFacilityValidatorCardinality('document snapshot exceeds the traversal limit')
    }
  }
  const clone = (source: unknown, depth: number): unknown => {
    if (source === null || typeof source !== 'object') return source
    if (depth > SNAPSHOT_MAX_DEPTH) {
      failFacilityValidatorCardinality('document snapshot exceeds the nesting limit')
    }
    const existing = clones.get(source)
    if (existing !== undefined) return existing
    if (isArray(source)) {
      const length = readOnce(source, 'length') as number
      charge(length)
      const result = new Array(length)
      clones.set(source, result)
      for (let index = 0; index < length; index += 1) {
        const key = String(index)
        const enumerable = boundary(() => Object.prototype.propertyIsEnumerable.call(source, key))
        if (enumerable) result[index] = clone(readOnce(source, key), depth + 1)
      }
      return result
    }
    const keys = boundary(() => Object.keys(source))
    charge(keys.length)
    const result = Object.create(null) as Record<string, unknown>
    clones.set(source, result)
    for (const key of keys) result[key] = clone(readOnce(source, key), depth + 1)
    return result
  }

  preflightMapDocumentV3SectionGraphsV1(readView(input))
  return clone(input, 0)
}

/** Internal constructor for already detached, bounded plain data. */
export function createMapDocumentV3FromSnapshot(content: MapDocumentV3Content): MapDocumentV3 {
  if (content.decks.length === 0) throw new TypeError('A map document must contain a deck')
  const base = createMapDocumentV2({
    id: content.id,
    archetype: content.archetype,
    generatorVersion: content.generatorVersion ?? CURRENT_GENERATOR_VERSION,
    provenance: content.provenance,
    decks: content.decks.map(v2DeckContent),
    locks: (content.locks ?? []).filter(lock =>
      lock.target.kind !== 'entity'
      || (lock.target.entityKind !== 'facilitySection'
        && lock.target.entityKind !== 'facilityConnection')
    ) as MapDocumentV2Content['locks'],
  })
  const document: MapDocumentV3 = {
    ...base,
    schemaVersion: MAP_DOCUMENT_V3_SCHEMA_VERSION,
    decks: base.decks.map((baseDeck, deckIndex) => {
      const source = content.decks[deckIndex]
      const authorship = normalizeAuthorship(source.facilityAuthorship)
      const { pressure: basePressure, ...baseDeckWithoutPressure } = baseDeck
      return {
        ...baseDeckWithoutPressure,
        facilityAuthorship: authorship,
        rooms: baseDeck.rooms.map((room, index) => ({
          ...room,
          ...(source.rooms?.[index].facilitySectionId === undefined
            ? {}
            : { facilitySectionId: stableId(source.rooms[index].facilitySectionId) }),
        })),
        routes: baseDeck.routes.map((route, index) => ({
          ...route,
          profile: normalizeProfile(source.routes![index].profile, route.id),
        })),
        ...(source.pressure === undefined
          ? {}
          : { pressure: normalizePressure(source.pressure, basePressure)! }),
        layers: baseDeck.layers.map((layer, index) => ({
          ...layer,
          elements: source.layers![index].elements.map(element => {
            if (!layerKinds.has(element.kind)) {
              throw new TypeError(`Unsupported layer element kind: ${element.kind}`)
            }
            return { kind: element.kind, id: stableId(element.id) }
          }),
        })),
      }
    }),
    locks: (content.locks ?? []).map(normalizeLock),
  }
  validateMapDocumentV3Snapshot(document)
  return deepFreeze(document)
}

/** Accepts already materialized plain JSON-compatible content. */
export function createMapDocumentV3(content: MapDocumentV3Content): MapDocumentV3 {
  return createMapDocumentV3FromSnapshot(
    snapshotMapDocumentV3(content) as MapDocumentV3Content,
  )
}

function assertUnique(values: readonly (string | StableId)[], label: string): void {
  const seen = new Set<string>()
  for (const value of values) {
    if (seen.has(value)) throw new TypeError(`Duplicate ${label}: ${value}`)
    seen.add(value)
  }
}

export function mapDeckV3StableIds(deck: MapDeckV3): readonly StableId[] {
  const composition = deck.facilityAuthorship.kind === 'section-graph'
    ? [
        ...deck.facilityAuthorship.sections.map(value => value.id),
        ...deck.facilityAuthorship.connections.flatMap(value => [value.id, value.from.id, value.to.id]),
      ]
    : []
  return [
    deck.facilityEnvelope.id,
    ...deck.structuralVoids.map(value => value.id),
    ...deck.zonePolygons.map(value => value.id),
    ...composition,
    ...deck.rooms.flatMap(room => [room.id, ...room.ports.map(port => port.id)]),
    ...deck.doors.map(value => value.id),
    ...deck.routes.flatMap(route => [
      route.id,
      ...route.path.points.map(value => value.id),
      ...route.path.segmentIds,
    ]),
    ...deck.junctions.map(value => value.id),
    ...deck.layers.map(value => value.id),
    ...(deck.pressure?.compartments.map(value => value.id) ?? []),
    ...(deck.pressure?.interlockGroups.map(value => value.id) ?? []),
  ]
}

function ringAreaTwice(ring: Ring): bigint {
  return ring.reduce((sum, current, index) => {
    const next = ring[(index + 1) % ring.length]
    return sum + BigInt(current.x) * BigInt(next.y) - BigInt(next.x) * BigInt(current.y)
  }, 0n)
}

function absolute(value: bigint): bigint {
  return value < 0n ? -value : value
}

function geometryAreaTwice(geometry: MultiPolygon): bigint {
  return geometry.polygons.reduce((sum, polygon) =>
    sum + absolute(ringAreaTwice(polygon.outer))
      - (polygon.holes ?? []).reduce((holes, ring) => holes + absolute(ringAreaTwice(ring)), 0n), 0n)
}

function geometriesOverlap(
  left: { readonly id: string; readonly geometry: MultiPolygon },
  right: { readonly id: string; readonly geometry: MultiPolygon },
  budget: FacilityCompilerWorkBudgetV1,
): boolean {
  const union = compileFacilityEnvelopeV1({ sections: [left, right], connections: [] }, budget)
  return geometryAreaTwice(union)
    < geometryAreaTwice(left.geometry) + geometryAreaTwice(right.geometry)
}

type PortalInterval = {
  readonly portal: FacilityBoundaryPortal
  readonly connection: FacilityConnection
  readonly orientation: 'horizontal' | 'vertical'
  readonly fixed: number
  readonly minimum: number
  readonly maximum: number
}

function portalInterval(
  portal: FacilityBoundaryPortal,
  connection: FacilityConnection,
  section: FacilitySection,
): PortalInterval {
  const matches: PortalInterval[] = []
  for (const polygon of section.geometry.polygons) {
    for (const ring of [polygon.outer, ...(polygon.holes ?? [])]) {
      for (let index = 0; index < ring.length; index += 1) {
        const start = ring[index]
        const end = ring[(index + 1) % ring.length]
        const horizontal = start.y === end.y
        const fixed = horizontal ? start.y : start.x
        const axis = horizontal ? portal.position.x : portal.position.y
        const boundaryAxis = horizontal ? portal.position.y : portal.position.x
        const edgeMinimum = Math.min(horizontal ? start.x : start.y, horizontal ? end.x : end.y)
        const edgeMaximum = Math.max(horizontal ? start.x : start.y, horizontal ? end.x : end.y)
        const doubledMinimum = axis * 2 - portal.width
        const doubledMaximum = axis * 2 + portal.width
        if (
          boundaryAxis === fixed
          && axis > edgeMinimum
          && axis < edgeMaximum
          && doubledMinimum >= edgeMinimum * 2
          && doubledMaximum <= edgeMaximum * 2
          && doubledMinimum % (FACILITY_COMPILER_V1.latticeUnits * 2) === 0
          && doubledMaximum % (FACILITY_COMPILER_V1.latticeUnits * 2) === 0
        ) {
          matches.push({
            portal,
            connection,
            orientation: horizontal ? 'horizontal' : 'vertical',
            fixed,
            minimum: doubledMinimum / 2,
            maximum: doubledMaximum / 2,
          })
        }
      }
    }
  }
  if (matches.length !== 1) {
    throw new TypeError(`Facility portal ${portal.id} is not on exactly one valid section boundary interval`)
  }
  return matches[0]
}

function intervalsOverlap(left: PortalInterval, right: PortalInterval): boolean {
  return left.orientation === right.orientation
    && left.fixed === right.fixed
    && Math.max(left.minimum, right.minimum) < Math.min(left.maximum, right.maximum)
}

function pointInGeometryExact(value: IntPoint, geometry: MultiPolygon): boolean {
  return pointInGeometryRational({
    xNumerator: BigInt(value.x),
    yNumerator: BigInt(value.y),
    denominator: 1n,
  }, geometry)
}

interface RationalPoint {
  readonly xNumerator: bigint
  readonly yNumerator: bigint
  readonly denominator: bigint
}

function pointInGeometryRational(value: RationalPoint, geometry: MultiPolygon): boolean {
  const classify = (ring: Ring): 'inside' | 'outside' | 'boundary' => {
    let inside = false
    for (let index = 0; index < ring.length; index += 1) {
      const start = ring[index]
      const end = ring[(index + 1) % ring.length]
      const startX = BigInt(start.x) * value.denominator
      const startY = BigInt(start.y) * value.denominator
      const endX = BigInt(end.x) * value.denominator
      const endY = BigInt(end.y) * value.denominator
      const cross = (endX - startX) * (value.yNumerator - startY)
        - (endY - startY) * (value.xNumerator - startX)
      if (cross === 0n
        && value.xNumerator >= (startX < endX ? startX : endX)
        && value.xNumerator <= (startX > endX ? startX : endX)
        && value.yNumerator >= (startY < endY ? startY : endY)
        && value.yNumerator <= (startY > endY ? startY : endY)) return 'boundary'
      if ((startY > value.yNumerator) === (endY > value.yNumerator)) continue
      const dy = BigInt(end.y) - BigInt(start.y)
      const rayCross = (BigInt(end.x) - BigInt(start.x))
        * (value.yNumerator - startY)
        - (value.xNumerator - startX) * dy
      if (dy > 0n ? rayCross > 0n : rayCross < 0n) inside = !inside
    }
    return inside ? 'inside' : 'outside'
  }
  return geometry.polygons.some(polygon =>
    classify(polygon.outer) !== 'outside'
    && !(polygon.holes ?? []).some(hole => classify(hole) !== 'outside')
  )
}

function portalCoveredByConnection(interval: PortalInterval): boolean {
  for (
    let axis = interval.minimum;
    axis < interval.maximum;
    axis += FACILITY_COMPILER_V1.latticeUnits
  ) {
    const midpoint = axis + FACILITY_COMPILER_V1.latticeUnits / 2
    const value = interval.orientation === 'horizontal'
      ? { x: midpoint, y: interval.fixed }
      : { x: interval.fixed, y: midpoint }
    if (!pointInGeometryExact(value, interval.connection.geometry)) return false
  }
  return true
}

function endpointOverlapStaysInPortalThroat(
  connection: FacilityConnection,
  section: FacilitySection,
  interval: PortalInterval,
  budget: FacilityCompilerWorkBudgetV1,
): boolean {
  const bounds = validateFacilityCompilerInputV1(
    { sections: [section], connections: [connection] },
    budget,
  )
  const edgeCount = rings(section.geometry).reduce((sum, ring) => sum + ring.length, 0)
    + rings(connection.geometry).reduce((sum, ring) => sum + ring.length, 0)
  consumeFacilityCompilerWorkV1(
    budget,
    bounds.width * bounds.height * (edgeCount + 1),
  )
  const grid = {
    width: bounds.width,
    height: bounds.height,
    cellSize: FACILITY_COMPILER_V1.latticeUnits,
    origin: bounds.origin,
  }
  const sectionMask = rasterizePolygonGeometry(section.geometry, grid)
  const connectionMask = rasterizePolygonGeometry(connection.geometry, grid)
  for (let index = 0; index < sectionMask.length; index += 1) {
    if (sectionMask[index] === 0 || connectionMask[index] === 0) continue
    const column = index % bounds.width
    const row = Math.floor(index / bounds.width)
    const tangent = interval.orientation === 'horizontal'
      ? bounds.origin.x + column * FACILITY_COMPILER_V1.latticeUnits
        + FACILITY_COMPILER_V1.latticeUnits / 2
      : bounds.origin.y + row * FACILITY_COMPILER_V1.latticeUnits
        + FACILITY_COMPILER_V1.latticeUnits / 2
    if (tangent < interval.minimum || tangent > interval.maximum) return false
  }
  return true
}

function roomGeometry(room: RoomV3): MultiPolygon {
  if (room.geometry.kind === 'polygon') return room.geometry.geometry
  const { x, y, width, height } = room.geometry
  if (!Number.isSafeInteger(x + width) || !Number.isSafeInteger(y + height)) {
    throw new RangeError(`Room ${room.id} extent exceeds safe integer range`)
  }
  return {
    polygons: [{
      outer: [
        { x, y },
        { x: x + width, y },
        { x: x + width, y: y + height },
        { x, y: y + height },
      ],
      holes: [],
    }],
  }
}

function orientation(a: IntPoint, b: IntPoint, c: IntPoint): bigint {
  return (BigInt(b.x) - BigInt(a.x)) * (BigInt(c.y) - BigInt(a.y))
    - (BigInt(b.y) - BigInt(a.y)) * (BigInt(c.x) - BigInt(a.x))
}

function pointOnSegment(start: IntPoint, value: IntPoint, end: IntPoint): boolean {
  return orientation(start, value, end) === 0n
    && value.x >= Math.min(start.x, end.x) && value.x <= Math.max(start.x, end.x)
    && value.y >= Math.min(start.y, end.y) && value.y <= Math.max(start.y, end.y)
}

function properSegmentsIntersect(a: IntPoint, b: IntPoint, c: IntPoint, d: IntPoint): boolean {
  const first = orientation(a, b, c)
  const second = orientation(a, b, d)
  const third = orientation(c, d, a)
  const fourth = orientation(c, d, b)
  return first !== 0n && second !== 0n && third !== 0n && fourth !== 0n
    && (first > 0n) !== (second > 0n) && (third > 0n) !== (fourth > 0n)
}

function rings(geometry: MultiPolygon): readonly Ring[] {
  return geometry.polygons.flatMap(polygon => [polygon.outer, ...(polygon.holes ?? [])])
}

interface Fraction {
  readonly numerator: bigint
  readonly denominator: bigint
}

function greatestCommonDivisor(left: bigint, right: bigint): bigint {
  let a = left < 0n ? -left : left
  let b = right < 0n ? -right : right
  while (b !== 0n) [a, b] = [b, a % b]
  return a
}

function fraction(numerator: bigint, denominator: bigint): Fraction {
  const sign = denominator < 0n ? -1n : 1n
  const divisor = greatestCommonDivisor(numerator, denominator)
  return {
    numerator: numerator / divisor * sign,
    denominator: denominator / divisor * sign,
  }
}

function compareFractions(left: Fraction, right: Fraction): number {
  const difference = left.numerator * right.denominator - right.numerator * left.denominator
  return difference < 0n ? -1 : difference > 0n ? 1 : 0
}

function segmentParameterAtCoordinate(start: number, end: number, coordinate: number): Fraction | undefined {
  if (start === end) return undefined
  const result = fraction(BigInt(coordinate) - BigInt(start), BigInt(end) - BigInt(start))
  return result.numerator >= 0n && result.numerator <= result.denominator ? result : undefined
}

function pointAtParameter(start: IntPoint, end: IntPoint, parameter: Fraction): RationalPoint {
  return {
    xNumerator: BigInt(start.x) * parameter.denominator
      + (BigInt(end.x) - BigInt(start.x)) * parameter.numerator,
    yNumerator: BigInt(start.y) * parameter.denominator
      + (BigInt(end.y) - BigInt(start.y)) * parameter.numerator,
    denominator: parameter.denominator,
  }
}

function segmentBoundaryParameters(
  start: IntPoint,
  end: IntPoint,
  geometry: MultiPolygon,
): Fraction[] {
  const parameters = new Map<string, Fraction>([
    ['0/1', { numerator: 0n, denominator: 1n }],
    ['1/1', { numerator: 1n, denominator: 1n }],
  ])
  const add = (value: Fraction | undefined): void => {
    if (value) parameters.set(`${value.numerator}/${value.denominator}`, value)
  }
  for (const boundary of rings(geometry)) {
    for (let index = 0; index < boundary.length; index += 1) {
      const edgeStart = boundary[index]
      const edgeEnd = boundary[(index + 1) % boundary.length]
      if (edgeStart.x === edgeEnd.x) {
        const crossing = segmentParameterAtCoordinate(start.x, end.x, edgeStart.x)
        if (crossing) {
          const value = pointAtParameter(start, end, crossing)
          const minimum = BigInt(Math.min(edgeStart.y, edgeEnd.y)) * value.denominator
          const maximum = BigInt(Math.max(edgeStart.y, edgeEnd.y)) * value.denominator
          if (value.yNumerator >= minimum && value.yNumerator <= maximum) add(crossing)
        } else if (start.x === edgeStart.x && end.x === edgeStart.x) {
          add(segmentParameterAtCoordinate(start.y, end.y, edgeStart.y))
          add(segmentParameterAtCoordinate(start.y, end.y, edgeEnd.y))
        }
      } else {
        const crossing = segmentParameterAtCoordinate(start.y, end.y, edgeStart.y)
        if (crossing) {
          const value = pointAtParameter(start, end, crossing)
          const minimum = BigInt(Math.min(edgeStart.x, edgeEnd.x)) * value.denominator
          const maximum = BigInt(Math.max(edgeStart.x, edgeEnd.x)) * value.denominator
          if (value.xNumerator >= minimum && value.xNumerator <= maximum) add(crossing)
        } else if (start.y === edgeStart.y && end.y === edgeStart.y) {
          add(segmentParameterAtCoordinate(start.x, end.x, edgeStart.x))
          add(segmentParameterAtCoordinate(start.x, end.x, edgeEnd.x))
        }
      }
    }
  }
  return [...parameters.values()].sort(compareFractions)
}

function segmentContainedInGeometry(
  start: IntPoint,
  end: IntPoint,
  geometry: MultiPolygon,
): boolean {
  const parameters = segmentBoundaryParameters(start, end, geometry)
  for (let index = 0; index < parameters.length - 1; index += 1) {
    const left = parameters[index]
    const right = parameters[index + 1]
    if (compareFractions(left, right) === 0) continue
    const midpoint = fraction(
      left.numerator * right.denominator + right.numerator * left.denominator,
      2n * left.denominator * right.denominator,
    )
    if (!pointInGeometryRational(pointAtParameter(start, end, midpoint), geometry)) return false
  }
  return true
}

function geometryContained(inner: MultiPolygon, outer: MultiPolygon): boolean {
  for (const ring of rings(inner)) {
    if (!ring.every(value => pointInGeometryExact(value, outer))) return false
    for (let index = 0; index < ring.length; index += 1) {
      if (!segmentContainedInGeometry(ring[index], ring[(index + 1) % ring.length], outer)) return false
    }
  }
  for (const polygon of outer.polygons) {
    for (const hole of polygon.holes ?? []) {
      if (inner.polygons.some(candidate => pointInGeometryExact(hole[0], { polygons: [candidate] }))) {
        return false
      }
    }
  }
  return true
}

function checkedContainmentWork(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new FacilityCompilerError(
      'facility-compiler-work-budget',
      'room containment work exceeds safe integer range',
    )
  }
  return value
}

function roomContainmentWorkV1(inner: MultiPolygon, outer: MultiPolygon): number {
  const edgeCount = (geometry: MultiPolygon): number => checkedContainmentWork(
    rings(geometry).reduce((sum, ring) => checkedContainmentWork(sum + ring.length), 0),
  )
  const innerEdges = edgeCount(inner)
  const outerEdges = edgeCount(outer)
  const outerHoles = checkedContainmentWork(
    outer.polygons.reduce(
      (sum, polygon) => checkedContainmentWork(sum + (polygon.holes ?? []).length),
      0,
    ),
  )
  // Per inner edge: vertex classification, boundary edge-pair scan, at most
  // 2O+1 midpoint classifications, and outer-hole ownership classification.
  return checkedContainmentWork(innerEdges * checkedContainmentWork(
    checkedContainmentWork(2 * outerEdges)
      + checkedContainmentWork(checkedContainmentWork(2 * outerEdges + 1) * outerEdges)
      + outerHoles,
  ))
}

function segmentsIntersect(a: IntPoint, b: IntPoint, c: IntPoint, d: IntPoint): boolean {
  const first = orientation(a, b, c)
  const second = orientation(a, b, d)
  const third = orientation(c, d, a)
  const fourth = orientation(c, d, b)
  if (properSegmentsIntersect(a, b, c, d)) return true
  if (first === 0n && pointOnSegment(a, c, b)) return true
  if (second === 0n && pointOnSegment(a, d, b)) return true
  if (third === 0n && pointOnSegment(c, a, d)) return true
  return fourth === 0n && pointOnSegment(c, b, d)
}

function compareSquared(left: bigint, right: bigint, inclusive: boolean): boolean {
  return inclusive ? left <= right : left < right
}

function pointWithinSegmentDistance(
  value: IntPoint,
  start: IntPoint,
  end: IntPoint,
  padding: number,
  inclusive: boolean,
): boolean {
  const dx = BigInt(end.x) - BigInt(start.x)
  const dy = BigInt(end.y) - BigInt(start.y)
  const px = BigInt(value.x) - BigInt(start.x)
  const py = BigInt(value.y) - BigInt(start.y)
  const lengthSquared = dx * dx + dy * dy
  const paddingSquared = BigInt(padding) * BigInt(padding)
  const projection = px * dx + py * dy
  if (projection <= 0n) return compareSquared(px * px + py * py, paddingSquared, inclusive)
  if (projection >= lengthSquared) {
    const ex = BigInt(value.x) - BigInt(end.x)
    const ey = BigInt(value.y) - BigInt(end.y)
    return compareSquared(ex * ex + ey * ey, paddingSquared, inclusive)
  }
  const cross = px * dy - py * dx
  return compareSquared(cross * cross, paddingSquared * lengthSquared, inclusive)
}

function segmentsWithinDistance(
  a: IntPoint,
  b: IntPoint,
  c: IntPoint,
  d: IntPoint,
  padding: number,
  inclusive: boolean,
): boolean {
  if (segmentsIntersect(a, b, c, d)) return inclusive || padding > 0
  return pointWithinSegmentDistance(a, c, d, padding, inclusive)
    || pointWithinSegmentDistance(b, c, d, padding, inclusive)
    || pointWithinSegmentDistance(c, a, b, padding, inclusive)
    || pointWithinSegmentDistance(d, a, b, padding, inclusive)
}

function boundaryWithinDistance(
  start: IntPoint,
  end: IntPoint,
  padding: number,
  geometry: MultiPolygon,
  inclusive: boolean,
): boolean {
  return rings(geometry).some(ring => ring.some((value, index) =>
    segmentsWithinDistance(start, end, value, ring[(index + 1) % ring.length], padding, inclusive)
  ))
}

function capsuleInsideGeometry(
  start: IntPoint,
  end: IntPoint,
  padding: number,
  geometry: MultiPolygon,
): boolean {
  return pointInGeometryExact(start, geometry)
    && pointInGeometryExact(end, geometry)
    && !boundaryWithinDistance(start, end, padding, geometry, false)
    && !(padding === 0 && boundaryWithinDistance(start, end, 0, geometry, true))
}

function capsuleIntersectsGeometry(
  start: IntPoint,
  end: IntPoint,
  padding: number,
  geometry: MultiPolygon,
): boolean {
  return pointInGeometryExact(start, geometry)
    || pointInGeometryExact(end, geometry)
    || boundaryWithinDistance(start, end, padding, geometry, true)
}

interface RouteDistancePoint {
  readonly distance: bigint
  readonly position: IntPoint
}

interface RouteBoundaryEvent extends RouteDistancePoint {
  readonly before: IntPoint
  readonly after: IntPoint
  readonly leaving: readonly FacilitySection[]
  readonly entering: readonly FacilitySection[]
  readonly matches: readonly PortalInterval[]
}

export interface FacilityRouteClassification {
  readonly whollyInternalSectionIds: readonly StableId[]
  readonly crossingSectionIds: readonly StableId[]
  readonly connectionIds: readonly StableId[]
}

function routeVertices(route: RouteV3): RouteDistancePoint[] {
  const result: RouteDistancePoint[] = [{ distance: 0n, position: route.path.points[0].position }]
  let distance = 0n
  for (let index = 0; index < route.path.points.length - 1; index += 1) {
    const start = route.path.points[index].position
    const end = route.path.points[index + 1].position
    distance += BigInt(start.x === end.x ? Math.abs(end.y - start.y) : Math.abs(end.x - start.x))
    result.push({ distance, position: end })
  }
  return result
}

function routePointAtDistance(
  vertices: readonly RouteDistancePoint[],
  distance: bigint,
): IntPoint {
  for (let index = 0; index < vertices.length - 1; index += 1) {
    const start = vertices[index]
    const end = vertices[index + 1]
    if (distance < start.distance || distance > end.distance) continue
    const offset = distance - start.distance
    if (start.position.x === end.position.x) {
      const direction = end.position.y > start.position.y ? 1n : -1n
      return { x: start.position.x, y: Number(BigInt(start.position.y) + direction * offset) }
    }
    const direction = end.position.x > start.position.x ? 1n : -1n
    return { x: Number(BigInt(start.position.x) + direction * offset), y: start.position.y }
  }
  return vertices[vertices.length - 1].position
}

function routeBoundaryCandidates(
  route: RouteV3,
  sections: readonly FacilitySection[],
): RouteDistancePoint[] {
  const result = new Map<string, RouteDistancePoint>()
  let traversed = 0n
  for (let segmentIndex = 0; segmentIndex < route.path.points.length - 1; segmentIndex += 1) {
    const start = route.path.points[segmentIndex].position
    const end = route.path.points[segmentIndex + 1].position
    const horizontalRoute = start.y === end.y
    for (const section of sections) {
      for (const boundary of rings(section.geometry)) {
        for (let edgeIndex = 0; edgeIndex < boundary.length; edgeIndex += 1) {
          const edgeStart = boundary[edgeIndex]
          const edgeEnd = boundary[(edgeIndex + 1) % boundary.length]
          const horizontalEdge = edgeStart.y === edgeEnd.y
          if (horizontalRoute === horizontalEdge) continue
          const fixed = horizontalEdge ? edgeStart.y : edgeStart.x
          const normalStart = horizontalRoute ? start.x : start.y
          const normalEnd = horizontalRoute ? end.x : end.y
          if (fixed < Math.min(normalStart, normalEnd) || fixed > Math.max(normalStart, normalEnd)) continue
          const tangent = horizontalRoute ? start.y : start.x
          const edgeMinimum = Math.min(
            horizontalEdge ? edgeStart.x : edgeStart.y,
            horizontalEdge ? edgeEnd.x : edgeEnd.y,
          )
          const edgeMaximum = Math.max(
            horizontalEdge ? edgeStart.x : edgeStart.y,
            horizontalEdge ? edgeEnd.x : edgeEnd.y,
          )
          if (tangent < edgeMinimum || tangent > edgeMaximum) continue
          const position = horizontalRoute ? { x: fixed, y: tangent } : { x: tangent, y: fixed }
          const distance = traversed + BigInt(Math.abs(fixed - normalStart))
          result.set(distance.toString(), { distance, position })
        }
      }
    }
    traversed += BigInt(horizontalRoute ? Math.abs(end.x - start.x) : Math.abs(end.y - start.y))
  }
  return [...result.values()].sort((left, right) => left.distance < right.distance ? -1 : 1)
}

function portalMatchesEvent(
  interval: PortalInterval,
  event: RouteDistancePoint,
  before: IntPoint,
  after: IntPoint,
  padding: number,
): boolean {
  if (interval.orientation === 'vertical') {
    return event.position.x === interval.fixed
      && before.y === event.position.y && after.y === event.position.y
      && before.x !== event.position.x && after.x !== event.position.x
      && event.position.y - padding >= interval.minimum
      && event.position.y + padding <= interval.maximum
  }
  return event.position.y === interval.fixed
    && before.x === event.position.x && after.x === event.position.x
    && before.y !== event.position.y && after.y !== event.position.y
    && event.position.x - padding >= interval.minimum
    && event.position.x + padding <= interval.maximum
}

function routeBoundaryEvents(
  route: RouteV3,
  sections: readonly FacilitySection[],
  intervals: readonly PortalInterval[],
  padding: number,
): RouteBoundaryEvent[] {
  const vertices = routeVertices(route)
  const total = vertices[vertices.length - 1].distance
  const events: RouteBoundaryEvent[] = []
  for (const candidate of routeBoundaryCandidates(route, sections)) {
    if (candidate.distance === 0n || candidate.distance === total) continue
    const before = routePointAtDistance(vertices, candidate.distance - 1n)
    const after = routePointAtDistance(vertices, candidate.distance + 1n)
    const leaving = sections.filter(section =>
      pointInGeometryExact(before, section.geometry) && !pointInGeometryExact(after, section.geometry)
    )
    const entering = sections.filter(section =>
      !pointInGeometryExact(before, section.geometry) && pointInGeometryExact(after, section.geometry)
    )
    if (leaving.length === 0 && entering.length === 0) continue
    const changedIds = new Set([...leaving, ...entering].map(section => section.id))
    const matches = intervals.filter(interval =>
      changedIds.has(interval.portal.sectionId)
      && portalMatchesEvent(interval, candidate, before, after, 0)
    )
    for (const section of [...leaving, ...entering]) {
      const sectionMatches = matches.filter(interval => interval.portal.sectionId === section.id)
      if (sectionMatches.length === 0) {
        throw new TypeError(`Route ${route.id} crosses a facility section without a connection portal`)
      }
      if (sectionMatches.length !== 1) {
        throw new TypeError(`Route ${route.id} has an ambiguous facility portal crossing`)
      }
    }
    if (matches.some(interval =>
      interval.portal.width < padding * 2
      || !portalMatchesEvent(interval, candidate, before, after, padding)
    )) {
      throw new TypeError(`Route ${route.id} route capsule exceeds portal width interval`)
    }
    events.push({ ...candidate, before, after, leaving, entering, matches })
  }
  return events
}

function assertRoutePortalLattice(route: RouteV3, event: RouteBoundaryEvent): void {
  if (event.position.x % CANONICAL_ROUTE_LATTICE_UNITS !== 0
    || event.position.y % CANONICAL_ROUTE_LATTICE_UNITS !== 0
    || route.path.points.some(point =>
      point.position.x % CANONICAL_ROUTE_LATTICE_UNITS !== 0
      || point.position.y % CANONICAL_ROUTE_LATTICE_UNITS !== 0
    )
    || event.matches.some(match =>
      match.portal.position.x % CANONICAL_ROUTE_LATTICE_UNITS !== 0
      || match.portal.position.y % CANONICAL_ROUTE_LATTICE_UNITS !== 0
      || match.portal.width % CANONICAL_ROUTE_LATTICE_UNITS !== 0
    )) {
    throw new TypeError(`Route ${route.id} portal crossing is not route-lattice compatible`)
  }
}

function assertTransitionCapsule(
  route: RouteV3,
  from: RouteBoundaryEvent,
  to: RouteBoundaryEvent,
  padding: number,
  geometry: MultiPolygon,
): void {
  const vertices = routeVertices(route)
  const points = [
    from.position,
    ...vertices.filter(vertex => vertex.distance > from.distance && vertex.distance < to.distance)
      .map(vertex => vertex.position),
    to.position,
  ]
  if (from.distance === to.distance) points.splice(0, points.length, from.before, from.after)
  for (let index = 0; index < points.length - 1; index += 1) {
    if (!capsuleInsideGeometry(points[index], points[index + 1], padding, geometry)) {
      throw new TypeError(`Route ${route.id} leaves its ordered facility connection span`)
    }
  }
}

function checkedRouteWork(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new FacilityCompilerError(
      'facility-compiler-work-budget',
      'route classification work exceeds safe integer range',
    )
  }
  return value
}

function routeClassificationWorkV1(deck: MapDeckV3, route: RouteV3): number {
  if (deck.facilityAuthorship.kind !== 'section-graph') return 0
  const segments = checkedRouteWork(route.path.points.length - 1)
  const edgeCount = (geometry: MultiPolygon): number => checkedRouteWork(
    rings(geometry).reduce((sum, ring) => checkedRouteWork(sum + ring.length), 0),
  )
  const envelopeEdges = edgeCount(deck.facilityEnvelope.geometry)
  const sectionEdges = deck.facilityAuthorship.sections.reduce(
    (sum, section) => checkedRouteWork(sum + edgeCount(section.geometry)),
    0,
  )
  const connectionEdges = deck.facilityAuthorship.connections.reduce(
    (sum, connection) => checkedRouteWork(sum + edgeCount(connection.geometry)),
    0,
  )
  const voidEdges = deck.structuralVoids.reduce(
    (sum, value) => checkedRouteWork(sum + edgeCount(value.geometry)),
    0,
  )
  const portalCount = checkedRouteWork(deck.facilityAuthorship.connections.length * 2)
  const boundaryCandidates = checkedRouteWork(segments * sectionEdges)
  const perSegment = checkedRouteWork(
    envelopeEdges * 3
      + voidEdges * 3
      + sectionEdges * 4
      + connectionEdges * 3
      + portalCount,
  )
  return checkedRouteWork(
    route.path.points.length
      + checkedRouteWork(segments * perSegment)
      + checkedRouteWork(boundaryCandidates * checkedRouteWork(
        sectionEdges * 4
          + portalCount
          + route.path.points.length * 2
          + boundaryCandidates,
      )),
  )
}

function consumeRouteClassificationWorkV1(
  deck: MapDeckV3,
  route: RouteV3,
  budget: FacilityCompilerWorkBudgetV1,
): void {
  consumeFacilityCompilerWorkV1(budget, routeClassificationWorkV1(deck, route))
}

function classifyFacilityRouteWithIntervals(
  deck: MapDeckV3,
  route: RouteV3,
  sections: readonly FacilitySection[],
  intervals: readonly PortalInterval[],
  budget: FacilityCompilerWorkBudgetV1,
  consumeWork = true,
): FacilityRouteClassification {
  if (consumeWork) consumeRouteClassificationWorkV1(deck, route, budget)
  const padding = routeSafetyPadding(route)
  for (let index = 0; index < route.path.points.length - 1; index += 1) {
    const start = route.path.points[index].position
    const end = route.path.points[index + 1].position
    if (!capsuleInsideGeometry(start, end, padding, deck.facilityEnvelope.geometry)) {
      throw new TypeError(`Route ${route.id} route capsule is outside facility geometry`)
    }
    const blockingVoid = deck.structuralVoids.find(value =>
      !value.traversable && capsuleIntersectsGeometry(start, end, padding, value.geometry)
    )
    if (blockingVoid) {
      throw new TypeError(`Route ${route.id} route capsule intersects structural void ${blockingVoid.id}`)
    }
  }
  const events = routeBoundaryEvents(route, sections, intervals, padding)
  let open: { readonly event: RouteBoundaryEvent; readonly interval: PortalInterval } | undefined
  for (const event of events) {
    assertRoutePortalLattice(route, event)
    const connectionIds = new Set(event.matches.map(match => match.connection.id))
    if (connectionIds.size !== 1) {
      throw new TypeError(`Route ${route.id} has an ambiguous facility portal crossing`)
    }
    if (event.leaving.length > 0 && event.entering.length > 0) {
      if (open || event.matches.length !== 2) {
        throw new TypeError(`Route ${route.id} has an invalid ordered facility connection event`)
      }
      const connection = event.matches[0].connection
      const geometry = compileFacilityEnvelopeV1({
        sections: [event.leaving[0], event.entering[0]],
        connections: [connection],
      }, budget)
      assertTransitionCapsule(route, event, event, padding, geometry)
      continue
    }
    if (event.leaving.length > 0) {
      if (open || event.matches.length !== 1) {
        throw new TypeError(`Route ${route.id} has an invalid ordered facility connection event`)
      }
      open = { event, interval: event.matches[0] }
      continue
    }
    if (!open) {
      throw new TypeError(
        `Route ${route.id} must begin and end within a facility section; unmatched entering event`,
      )
    }
    if (event.matches.length !== 1
      || event.matches[0].connection.id !== open.interval.connection.id) {
      throw new TypeError(`Route ${route.id} switches its ordered facility connection`)
    }
    const geometry = compileFacilityEnvelopeV1({
      sections: [open.event.leaving[0], event.entering[0]],
      connections: [open.interval.connection],
    }, budget)
    assertTransitionCapsule(route, open.event, event, padding, geometry)
    open = undefined
  }
  if (open) {
    throw new TypeError(
      `Route ${route.id} must begin and end within a facility section; unmatched leaving event`,
    )
  }
  if (events.length > 0) {
    const start = route.path.points[0].position
    const end = route.path.points[route.path.points.length - 1].position
    const startOwners = sections.filter(section => pointInGeometryExact(start, section.geometry))
    const endOwners = sections.filter(section => pointInGeometryExact(end, section.geometry))
    if (startOwners.length !== 1 || endOwners.length !== 1) {
      throw new TypeError(`Route ${route.id} must begin and end within a facility section`)
    }
  }

  const crossingSectionIds = new Set(events.flatMap(event =>
    [...event.leaving, ...event.entering].map(section => section.id)
  ))
  const whollyInternalSectionIds = events.length === 0
    ? sections.filter(section => route.path.points.slice(0, -1).every((point, index) =>
        capsuleInsideGeometry(
          point.position,
          route.path.points[index + 1].position,
          padding,
          section.geometry,
        )
      )).map(section => section.id)
    : []
  let connectionIds = [
    ...new Set(events.flatMap(event => event.matches.map(match => match.connection.id))),
  ]
  if (events.length === 0 && whollyInternalSectionIds.length === 0) {
    const connections = [...new Map(intervals.map(interval => [
      interval.connection.id,
      interval.connection,
    ])).values()]
    connectionIds = connections.filter(connection =>
      route.path.points.slice(0, -1).every((point, index) => capsuleInsideGeometry(
        point.position,
        route.path.points[index + 1].position,
        padding,
        connection.geometry,
      ))).map(connection => connection.id)
    if (connectionIds.length !== 1) {
      throw new TypeError(
        `Route ${route.id} has ${connectionIds.length === 0 ? 'no' : 'ambiguous'} connection-only owner`,
      )
    }
  }
  return Object.freeze({
    whollyInternalSectionIds: Object.freeze(whollyInternalSectionIds.sort()),
    crossingSectionIds: Object.freeze([...crossingSectionIds].sort()),
    connectionIds: Object.freeze(connectionIds.sort()),
  })
}

export function classifyFacilityRoute(
  deck: MapDeckV3,
  route: RouteV3,
  budget = createFacilityCompilerWorkBudgetV1(),
): FacilityRouteClassification {
  if (deck.facilityAuthorship.kind !== 'section-graph') {
    return Object.freeze({
      whollyInternalSectionIds: Object.freeze([]),
      crossingSectionIds: Object.freeze([]),
      connectionIds: Object.freeze([]),
    })
  }
  consumeRouteClassificationWorkV1(deck, route, budget)
  const sections = new Map(deck.facilityAuthorship.sections.map(section => [section.id, section]))
  const intervals = deck.facilityAuthorship.connections.flatMap(connection => [
    portalInterval(connection.from, connection, sections.get(connection.from.sectionId)!),
    portalInterval(connection.to, connection, sections.get(connection.to.sectionId)!),
  ])
  return classifyFacilityRouteWithIntervals(
    deck,
    route,
    deck.facilityAuthorship.sections,
    intervals,
    budget,
    false,
  )
}

function validateRoutes(
  deck: MapDeckV3,
  sections: readonly FacilitySection[],
  intervals: readonly PortalInterval[],
  budget: FacilityCompilerWorkBudgetV1,
): void {
  for (const route of deck.routes) {
    classifyFacilityRouteWithIntervals(deck, route, sections, intervals, budget)
  }
}

function validatePressureV3(deck: MapDeckV3): void {
  const graph = deck.facilityAuthorship.kind === 'section-graph' ? deck.facilityAuthorship : undefined
  const hasCompositionPressure = graph?.sections.some(value => value.pressureCompartmentId !== undefined)
    || graph?.connections.some(value =>
      value.pressureCompartmentId !== undefined
      || value.from.pressureBoundary || value.to.pressureBoundary
      || value.from.pressureRole !== undefined || value.to.pressureRole !== undefined
      || value.from.fromCompartmentId !== undefined || value.to.fromCompartmentId !== undefined
      || value.from.toCompartmentId !== undefined || value.to.toCompartmentId !== undefined
    )
  if (!deck.pressure) {
    if (hasCompositionPressure) {
      throw new TypeError(`Deck ${deck.id} has facility pressure references without pressure topology`)
    }
    return
  }
  const compartments = new Map(deck.pressure.compartments.map(value => [value.id, value]))
  const outside = compartments.get(deck.pressure.outsideCompartmentId)
  if (!outside || outside.kind !== 'exterior') {
    throw new TypeError('Pressure outside compartment must exist and be exterior')
  }
  if (!graph) {
    for (const compartment of deck.pressure.compartments) {
      if (compartment.facilitySectionIds.length || compartment.facilityConnectionIds.length) {
        throw new TypeError(`Envelope-authored deck ${deck.id} has facility pressure membership`)
      }
    }
    return
  }
  const sections = new Map(graph.sections.map(value => [value.id, value]))
  const connections = new Map(graph.connections.map(value => [value.id, value]))
  const assignedSections = new Set<StableId>()
  const assignedConnections = new Set<StableId>()
  for (const compartment of deck.pressure.compartments) {
    for (const sectionId of compartment.facilitySectionIds) {
      const section = sections.get(sectionId)
      if (!section || section.pressureCompartmentId !== compartment.id || assignedSections.has(sectionId)) {
        throw new TypeError(`Pressure compartment ${compartment.id} has a non-reciprocal facility section link`)
      }
      assignedSections.add(sectionId)
    }
    for (const connectionId of compartment.facilityConnectionIds) {
      const connection = connections.get(connectionId)
      if (!connection
        || connection.pressureCompartmentId !== compartment.id
        || assignedConnections.has(connectionId)) {
        throw new TypeError(`Pressure compartment ${compartment.id} has a non-reciprocal facility connection link`)
      }
      assignedConnections.add(connectionId)
    }
  }
  for (const section of graph.sections) {
    if (section.pressureCompartmentId !== undefined
      && !compartments.get(section.pressureCompartmentId)?.facilitySectionIds.includes(section.id)) {
      throw new TypeError(`Facility section ${section.id} has a non-reciprocal pressure link`)
    }
  }
  for (const connection of graph.connections) {
    if (connection.pressureCompartmentId !== undefined
      && !compartments.get(connection.pressureCompartmentId)?.facilityConnectionIds.includes(connection.id)) {
      throw new TypeError(`Facility connection ${connection.id} has a non-reciprocal pressure link`)
    }
    for (const portal of [connection.from, connection.to]) {
      if (!portal.pressureBoundary) {
        if (portal.pressureRole !== undefined
          || portal.fromCompartmentId !== undefined
          || portal.toCompartmentId !== undefined) {
          throw new TypeError(`Facility portal ${portal.id} has pressure metadata without a boundary`)
        }
        continue
      }
      if (portal.pressureRole !== 'bulkhead') {
        throw new TypeError(`Facility portal ${portal.id} compiler v1 pressure role must be bulkhead`)
      }
      const section = sections.get(portal.sectionId)!
      const from = portal.fromCompartmentId
      const to = portal.toCompartmentId
      if (section.pressureCompartmentId === undefined
        || connection.pressureCompartmentId === undefined
        || section.pressureCompartmentId === connection.pressureCompartmentId
        || from === undefined || to === undefined || from === to
        || !compartments.has(from) || !compartments.has(to)
        || !([from, to].includes(section.pressureCompartmentId)
          && [from, to].includes(connection.pressureCompartmentId))) {
        throw new TypeError(`Facility portal ${portal.id} has invalid portal pressure ownership`)
      }
    }
  }
}

function validateLayersV3(deck: MapDeckV3): void {
  const idsOnDeck = new Set(mapDeckV3StableIds(deck))
  const expected = new Map<LayerElementKindV3, Set<StableId>>([
    ['envelope', new Set([deck.facilityEnvelope.id])],
    ['structuralVoid', new Set(deck.structuralVoids.map(value => value.id))],
    ['zone', new Set(deck.zonePolygons.map(value => value.id))],
    ['facilitySection', new Set(
      deck.facilityAuthorship.kind === 'section-graph'
        ? deck.facilityAuthorship.sections.map(value => value.id)
        : [],
    )],
    ['facilityConnection', new Set(
      deck.facilityAuthorship.kind === 'section-graph'
        ? deck.facilityAuthorship.connections.map(value => value.id)
        : [],
    )],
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
  if (deck.facilityAuthorship.kind === 'section-graph') {
    for (const [kind, values] of [
      ['facilitySection', deck.facilityAuthorship.sections],
      ['facilityConnection', deck.facilityAuthorship.connections],
    ] as const) {
      for (const value of values) {
        const count = deck.layers.reduce((total, layer) => total + layer.elements.filter(element =>
          element.kind === kind && element.id === value.id
        ).length, 0)
        if (count !== 1) throw new TypeError(`${kind} ${value.id} must appear exactly once in a layer`)
      }
    }
  }
}

function validateLocksV3(document: MapDocumentV3): void {
  assertUnique(document.locks.map(value => value.id), 'lock id')
  const decks = new Map(document.decks.map(value => [value.id, value]))
  for (const lock of document.locks) {
    if (!lockScopes.has(lock.scope)) {
      throw new TypeError(`Unsupported lock scope: ${lock.scope}`)
    }
    if (lock.target.kind === 'document') continue
    const deck = decks.get(lock.target.deckId)
    if (!deck) throw new TypeError(`Lock ${lock.id} has a dangling deck target`)
    if (lock.target.kind === 'deck') continue
    const targetIds: Record<LockEntityKindV3, readonly StableId[]> = {
      envelope: [deck.facilityEnvelope.id],
      structuralVoid: deck.structuralVoids.map(value => value.id),
      zone: deck.zonePolygons.map(value => value.id),
      facilitySection: deck.facilityAuthorship.kind === 'section-graph'
        ? deck.facilityAuthorship.sections.map(value => value.id) : [],
      facilityConnection: deck.facilityAuthorship.kind === 'section-graph'
        ? deck.facilityAuthorship.connections.map(value => value.id) : [],
      room: deck.rooms.map(value => value.id),
      port: deck.rooms.flatMap(room => room.ports.map(value => value.id)),
      door: deck.doors.map(value => value.id),
      route: deck.routes.map(value => value.id),
      junction: deck.junctions.map(value => value.id),
      layer: deck.layers.map(value => value.id),
    }
    if (!targetIds[lock.target.entityKind].includes(lock.target.entityId)) {
      throw new TypeError(`Lock ${lock.id} has a dangling entity target`)
    }
    if ((lock.target.entityKind === 'facilitySection'
      || lock.target.entityKind === 'facilityConnection')
      && !['geometry', 'connections', 'hull', 'style'].includes(lock.scope)) {
      throw new TypeError(`Lock ${lock.id} has an invalid facility lock scope`)
    }
  }
}

function validateSectionGraph(
  deck: MapDeckV3,
  budget: FacilityCompilerWorkBudgetV1,
): void {
  if (deck.facilityAuthorship.kind !== 'section-graph') {
    const assignedRoom = deck.rooms.find(room => room.facilitySectionId !== undefined)
    if (assignedRoom) {
      throw new TypeError(
        `facility-section-membership-forbidden: room ${assignedRoom.id} on envelope-authored deck ${deck.id}`,
      )
    }
    return
  }
  const graph = deck.facilityAuthorship
  const sourceCount = graph.sections.length + graph.connections.length
  const portalCount = graph.connections.length * 2
  if (!Number.isSafeInteger(sourceCount)
    || sourceCount > FACILITY_COMPILER_V1.maxSources
    || !Number.isSafeInteger(portalCount)
    || portalCount > 64) {
    throw new FacilityCompilerError(
      'facility-compiler-source-budget',
      `deck ${deck.id} facility graph exceeds compiler v1 cardinality`,
    )
  }
  if (deck.zonePolygons.length > 0 || deck.rooms.some(room => room.zoneId !== undefined)) {
    throw new TypeError(`Section-graph deck ${deck.id} must not contain zones or room zone references`)
  }
  const compiled = compileFacilityEnvelopeV1({
    sections: graph.sections,
    connections: graph.connections,
  }, budget)
  if (JSON.stringify(compiled) !== JSON.stringify(deck.facilityEnvelope.geometry)) {
    throw new TypeError(`facility-envelope-stale: deck ${deck.id} materialized envelope differs from compiler v1`)
  }
  const sectionUnion = compileFacilityEnvelopeV1(
    { sections: graph.sections, connections: [] },
    budget,
  )
  const sectionArea = graph.sections.reduce((sum, value) => sum + geometryAreaTwice(value.geometry), 0n)
  if (geometryAreaTwice(sectionUnion) < sectionArea) {
    throw new TypeError(`facility-section-overlap: deck ${deck.id} has overlapping section interiors`)
  }
  const sections = new Map(graph.sections.map(value => [value.id, value]))
  const intervals: PortalInterval[] = []
  for (const connection of graph.connections) {
    if (connection.from.sectionId === connection.to.sectionId) {
      throw new TypeError(`Facility connection ${connection.id} must reference two distinct sections`)
    }
    const fromSection = sections.get(connection.from.sectionId)
    const toSection = sections.get(connection.to.sectionId)
    if (!fromSection || !toSection) {
      throw new TypeError(`Facility connection ${connection.id} has a dangling section reference`)
    }
    const from = portalInterval(connection.from, connection, fromSection)
    const to = portalInterval(connection.to, connection, toSection)
    if (!portalCoveredByConnection(from) || !portalCoveredByConnection(to)) {
      throw new TypeError(`Facility connection ${connection.id} does not join both portal intervals`)
    }
    if (!endpointOverlapStaysInPortalThroat(connection, fromSection, from, budget)
      || !endpointOverlapStaysInPortalThroat(connection, toSection, to, budget)) {
      throw new TypeError(`Facility connection ${connection.id} escapes its endpoint portal throat`)
    }
    for (const section of graph.sections) {
      if (section.id !== fromSection.id && section.id !== toSection.id
        && geometriesOverlap(connection, section, budget)) {
        throw new TypeError(`Facility connection ${connection.id} crosses unrelated section ${section.id}`)
      }
    }
    intervals.push(from, to)
  }
  for (let left = 0; left < graph.connections.length; left += 1) {
    for (let right = left + 1; right < graph.connections.length; right += 1) {
      if (geometriesOverlap(graph.connections[left], graph.connections[right], budget)) {
        throw new TypeError(`Facility connection overlap: ${graph.connections[left].id} and ${graph.connections[right].id}`)
      }
    }
  }
  for (let left = 0; left < intervals.length; left += 1) {
    for (let right = left + 1; right < intervals.length; right += 1) {
      if (!intervalsOverlap(intervals[left], intervals[right])) continue
      const sameConnection = intervals[left].connection.id === intervals[right].connection.id
      const coincidentPair = sameConnection
        && intervals[left].minimum === intervals[right].minimum
        && intervals[left].maximum === intervals[right].maximum
      if (!coincidentPair) {
        throw new TypeError(`Facility ambiguous portal overlap: ${intervals[left].portal.id} and ${intervals[right].portal.id}`)
      }
    }
  }
  for (const room of deck.rooms) {
    const section = room.facilitySectionId === undefined
      ? undefined
      : sections.get(room.facilitySectionId)
    if (!section) throw new TypeError(`Room ${room.id} has a dangling facility section reference`)
    if (room.geometry.kind === 'polygon' && room.ports.length > 0) {
      throw new TypeError(
        `facility-compiler-unsupported-geometry: polygon room ${room.id} has an unsupported boundary threshold`,
      )
    }
    const geometry = roomGeometry(room)
    consumeFacilityCompilerWorkV1(budget, roomContainmentWorkV1(geometry, section.geometry))
    if (!geometryContained(geometry, section.geometry)) {
      throw new TypeError(`room-outside-facility-section: room ${room.id}, section ${section.id}`)
    }
  }
  const rooms = new Map(deck.rooms.map(room => [room.id, room]))
  for (const door of deck.doors) {
    const room = rooms.get(door.roomId)
    const port = room?.ports.find(value => value.id === door.portId)
    if (!room || !port || room.geometry.kind !== 'rect') continue
    const position = getRoomPortPosition(room.geometry, port)
    if (intervals.some(interval => interval.orientation === 'horizontal'
      ? position.y === interval.fixed
        && position.x >= interval.minimum && position.x <= interval.maximum
      : position.x === interval.fixed
        && position.y >= interval.minimum && position.y <= interval.maximum)) {
      throw new TypeError(`Door ${door.id} and a facility portal claim the same geometric threshold`)
    }
  }
  validateRoutes(deck, graph.sections, intervals, budget)
}

function validateMapDocumentV3Snapshot(document: MapDocumentV3): void {
  assertUnique([document.id, ...document.decks.map(value => value.id)], 'document or deck id')
  const budget = createFacilityCompilerWorkBudgetV1()
  for (const deck of document.decks) {
    assertUnique(mapDeckV3StableIds(deck), `stable id on deck ${deck.id}`)
    validateSectionGraph(deck, budget)
    validatePressureV3(deck)
    validateLayersV3(deck)
  }
  validateLocksV3(document)
}

export function validateMapDocumentV3(document: MapDocumentV3): void {
  preflightMapDocumentV3SectionGraphsV1(document)
  validateMapDocumentV3Snapshot(document)
}

export function compileFacilityPressureSkinV1(deck: MapDeckV3): MultiPolygon {
  if (deck.facilityAuthorship.kind !== 'section-graph' || !deck.pressure) return { polygons: [] }
  const pressureKinds = new Map(deck.pressure.compartments.map(value => [value.id, value.kind]))
  const sections = deck.facilityAuthorship.sections.filter(value =>
    value.pressureCompartmentId !== undefined
    && ['pressurized', 'airlock'].includes(pressureKinds.get(value.pressureCompartmentId) ?? '')
  )
  const connections = deck.facilityAuthorship.connections.filter(value =>
    value.pressureCompartmentId !== undefined
    && ['pressurized', 'airlock'].includes(pressureKinds.get(value.pressureCompartmentId) ?? '')
  )
  if (sections.length === 0 && connections.length === 0) return { polygons: [] }
  return compileFacilityEnvelopeV1({ sections, connections })
}

/** Rebuilds and validates an already-shaped V3 document without migration. */
export function normalizeMapDocumentV3(document: MapDocumentV3): MapDocumentV3 {
  if (document.format !== MAP_DOCUMENT_V2_FORMAT) {
    throw new TypeError(`Unsupported map document format: ${document.format}`)
  }
  if (document.schemaVersion !== MAP_DOCUMENT_V3_SCHEMA_VERSION) {
    throw new TypeError(`Unsupported map document schema version: ${document.schemaVersion}`)
  }
  const units = document.units as GeometryUnitSystem
  if (units.kind !== MAP_DOCUMENT_V2_UNITS.kind
    || units.unitsPerCell !== MAP_DOCUMENT_V2_UNITS.unitsPerCell) {
    throw new TypeError('Unsupported map document geometry units')
  }
  return createMapDocumentV3(document as unknown as MapDocumentV3Content)
}
