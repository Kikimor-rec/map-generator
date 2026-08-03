import type { IntPoint, MultiPolygon, Polygon } from '../geometry/types'

export const MAP_JSON_V2_VERSION = '2.0.0' as const
export const MAP_JSON_V2_UNITS = Object.freeze({
  kind: 'fixed-point-grid' as const,
  unitsPerCell: 1024 as const,
})

export type MapJSONV2Point = IntPoint
export type MapJSONV2Polygon = Polygon
export type MapJSONV2MultiPolygon = MultiPolygon

export interface MapJSONV2 {
  readonly version: typeof MAP_JSON_V2_VERSION
  readonly documentId: string
  readonly generatorVersion: string
  readonly units: typeof MAP_JSON_V2_UNITS
  readonly meta: MapJSONV2Meta
  readonly decks: readonly MapJSONV2Deck[]
}

export interface MapJSONV2Meta {
  readonly name: string
  readonly archetype: 'ship' | 'station' | 'outpost'
  readonly subtype: string
  readonly sizeTier: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  readonly seed: string
  readonly generatedAt: string
  readonly tags: readonly string[]
  readonly ttrpgMetrics: MapJSONV2TTRPGMetrics
  readonly candidateSelection?: MapJSONV2CandidateSelection
}

export interface MapJSONV2TTRPGMetrics {
  readonly totalRooms: number
  readonly totalConnectors: number
  readonly estimatedCombatEncounters: number
  readonly estimatedExplorationMinutes: number
  readonly keyLocations: number
  readonly hiddenAreas: number
  readonly playabilityStatus?: 'pass' | 'warning' | 'error'
  readonly connectedRoomPercent?: number
  readonly isolatedRooms?: number
  readonly loopCount?: number
  readonly deadEndRatio?: number
  readonly corridorDeadEndCount?: number
  readonly junctionCount?: number
  readonly maxJunctionDegree?: number
  readonly averageCorridorTurns?: number
  readonly criticalReachability?: number
  readonly reachableRoomPairPercent?: number
  readonly alternateRoutePairPercent?: number
  readonly alternateRoutePairCandidateCount?: number
  readonly entryBasis?: 'provided' | 'inferred' | 'fallback-first-room' | 'none'
  readonly circulationCycleRank?: number
  readonly averageRoomRouteDistance?: number | null
  readonly longestRoomRouteDistance?: number | null
  readonly criticalRoomPairPathDistance?: number | null
  readonly averageEntryToCriticalDistance?: number | null
  readonly zoneTransitionCount?: number
  readonly playabilityViolationCodes?: readonly string[]
  readonly throughRoomCount?: number
  readonly circulationHubRoomCount?: number
  readonly aestheticStatus?: 'pass' | 'warning' | 'error'
  readonly aestheticViolationCodes?: readonly string[]
  readonly hullUtilizationPercent?: number
  readonly corridorTurnRatio?: number
  readonly clusteredJunctionPairs?: number
  readonly ambiguousDoorCount?: number
  readonly doorMetadataMismatchCount?: number
  readonly facilityStructureStatus?: 'pass' | 'warning' | 'error'
  readonly facilityStructureViolationCodes?: readonly string[]
  readonly hullComponentCount?: number
  readonly structuralVoidCount?: number
  readonly structuralVoidCollisionCount?: number
  readonly hullAspectRatio?: number
  readonly hullSymmetryPercent?: number
  readonly silhouetteFitScore?: number
  readonly pressureStatus?: 'pass' | 'warning' | 'error'
  readonly pressureViolationCodes?: readonly string[]
  readonly airlockRoomCount?: number
  readonly validAirlockRoomCount?: number
  readonly exteriorAirlockRoomCount?: number
  readonly internalAirlockRoomCount?: number
  readonly pressureBoundaryDoorCount?: number
  readonly invalidPressureDoorCount?: number
  readonly exteriorHatchCount?: number
  readonly unresolvedExteriorHatchCount?: number
  readonly pressureCompartmentCount?: number
  readonly interlockGroupCount?: number
  readonly invalidInterlockGroupCount?: number
}

export interface MapJSONV2CandidateSelection {
  readonly schemaVersion: 2
  readonly evaluatorVersion: 'grid-candidate-v2'
  readonly masterSeed: string
  readonly requestedCandidates: number
  readonly evaluatedCandidates: number
  readonly passedCandidates: number
  readonly rejectedCandidates: number
  readonly selectedSeed: string
  readonly selectedIndex: number
  readonly paretoRank: number
  readonly balancedScore: number
  readonly objectives: MapJSONV2CandidateSelectionObjectives
  readonly reasonCodes: readonly string[]
}

export interface MapJSONV2CandidateSelectionObjectives {
  readonly routeClarity: number
  readonly hullUseFit: number
  readonly ttrpgChoice: number
}

export interface MapJSONV2FacilityEnvelope {
  readonly id: string
  readonly archetype: 'ship' | 'station' | 'outpost'
  readonly geometry: MapJSONV2MultiPolygon
}

export interface MapJSONV2StructuralVoid {
  readonly id: string
  readonly kind: string
  readonly geometry: MapJSONV2MultiPolygon
  readonly traversable: boolean
  readonly visibleToPlayer: boolean
}

export interface MapJSONV2ZoneAdjacency {
  readonly kind: 'require' | 'prefer' | 'avoid'
  readonly targetRole: string
  readonly weight?: number
}

export interface MapJSONV2ZonePolygon {
  readonly id: string
  readonly role: string
  readonly geometry: MapJSONV2MultiPolygon
  readonly adjacencyConstraints: readonly MapJSONV2ZoneAdjacency[]
}

export interface MapJSONV2FacilitySection {
  readonly id: string
  readonly role: string
  readonly geometry: MapJSONV2MultiPolygon
  readonly pressureCompartmentId?: string
}

export interface MapJSONV2FacilityPortal {
  readonly id: string
  readonly sectionId: string
  readonly position: MapJSONV2Point
  readonly width: number
  readonly pressureBoundary: boolean
  readonly pressureRole?: 'bulkhead'
  readonly fromCompartmentId?: string
  readonly toCompartmentId?: string
  readonly accessRole?: string
}

export interface MapJSONV2FacilityConnection {
  readonly id: string
  readonly kind: 'sealed-neck' | 'covered-link' | 'exposed-link' | 'buried-link'
  readonly geometry: MapJSONV2MultiPolygon
  readonly pressureCompartmentId?: string
  readonly from: MapJSONV2FacilityPortal
  readonly to: MapJSONV2FacilityPortal
}

export type MapJSONV2FacilityAuthorship =
  | MapJSONV2EnvelopeAuthorship
  | MapJSONV2SectionGraphAuthorship

export interface MapJSONV2EnvelopeAuthorship {
  readonly kind: 'envelope-authored'
}

export interface MapJSONV2SectionGraphAuthorship {
  readonly kind: 'section-graph'
  readonly compilerVersion: 1
  readonly sections: readonly MapJSONV2FacilitySection[]
  readonly connections: readonly MapJSONV2FacilityConnection[]
}

export type MapJSONV2RoomGeometry =
  | MapJSONV2RectRoomGeometry
  | MapJSONV2PolygonRoomGeometry

export interface MapJSONV2RectRoomGeometry {
  readonly kind: 'rect'
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface MapJSONV2PolygonRoomGeometry {
  readonly kind: 'polygon'
  readonly geometry: MapJSONV2MultiPolygon
}

export interface MapJSONV2RoomPort {
  readonly id: string
  readonly side: 'north' | 'east' | 'south' | 'west'
  readonly offset: number
  readonly mode: 'fixed' | 'sliding'
  readonly routeIds: readonly string[]
  readonly doorId?: string
}

export interface MapJSONV2Room {
  readonly id: string
  readonly type: string
  readonly name: string
  readonly geometry: MapJSONV2RoomGeometry
  readonly ports: readonly MapJSONV2RoomPort[]
  readonly zoneId?: string
  readonly exterior: boolean
  readonly tags: readonly string[]
  readonly circulationRole?: string
  readonly pressureCompartmentId?: string
  readonly facilitySectionId?: string
}

export interface MapJSONV2Door {
  readonly id: string
  readonly roomId: string
  readonly portId: string
  readonly semantic: string
  readonly routeIds: readonly string[]
  readonly pressureBoundary: boolean
  readonly pressureRole?: 'inner-hatch' | 'outer-hatch' | 'bulkhead'
  readonly interlockGroupId?: string
  readonly fromCompartmentId?: string
  readonly toCompartmentId?: string
  readonly exterior: boolean
}

export type MapJSONV2RouteAnchor =
  | MapJSONV2RoomPortAnchor
  | MapJSONV2DoorAnchor
  | MapJSONV2JunctionAnchor
  | MapJSONV2CorridorPointAnchor
  | MapJSONV2FreeAnchor

export interface MapJSONV2RoomPortAnchor {
  readonly kind: 'roomPort'
  readonly roomId: string
  readonly portId: string
}

export interface MapJSONV2DoorAnchor {
  readonly kind: 'door'
  readonly roomId: string
  readonly doorId: string
}

export interface MapJSONV2JunctionAnchor {
  readonly kind: 'junction'
  readonly junctionId: string
}

export interface MapJSONV2CorridorPointAnchor {
  readonly kind: 'corridorPoint'
  readonly corridorId: string
  readonly segmentId: string
  readonly offset: number
  readonly sourcePointId?: string
}

export interface MapJSONV2FreeAnchor {
  readonly kind: 'free'
  readonly position: MapJSONV2Point
}

export interface MapJSONV2RoutePathPoint {
  readonly id: string
  readonly position: MapJSONV2Point
  readonly locked: boolean
}

export interface MapJSONV2RoutePath {
  readonly kind: 'orthogonal'
  readonly points: readonly MapJSONV2RoutePathPoint[]
  readonly segmentIds: readonly string[]
}

export interface MapJSONV2RouteProfile {
  readonly version: 1
  readonly purpose: string
  readonly traversalMode: string
  readonly exposure: 'interior' | 'covered' | 'exposed' | 'buried'
  readonly accessRole?: string
  readonly hazardRoles: readonly string[]
  readonly scenarioRoles: readonly string[]
}

export interface MapJSONV2Route {
  readonly id: string
  readonly kind: string
  readonly layerId: string
  readonly width: number
  readonly clearance: number
  readonly startAnchor: MapJSONV2RouteAnchor
  readonly endAnchor: MapJSONV2RouteAnchor
  readonly path: MapJSONV2RoutePath
  readonly linkedRouteIds: readonly string[]
  readonly profile: MapJSONV2RouteProfile
}

export interface MapJSONV2Junction {
  readonly id: string
  readonly kind: 'T' | 'X' | 'hub' | 'airlock-chamber'
  readonly position: MapJSONV2Point
  readonly routeIds: readonly string[]
}

export interface MapJSONV2PressureCompartment {
  readonly id: string
  readonly label: string
  readonly kind: 'exterior' | 'pressurized' | 'airlock'
  readonly nominalState: 'vacuum' | 'pressurized' | 'cycling' | 'unknown'
  readonly roomIds: readonly string[]
  readonly facilitySectionIds: readonly string[]
  readonly facilityConnectionIds: readonly string[]
}

export interface MapJSONV2PressureInterlockGroup {
  readonly id: string
  readonly chamberRoomId: string
  readonly innerDoorIds: readonly string[]
  readonly outerDoorId?: string
}

export interface MapJSONV2PressureTopology {
  readonly version: 2
  readonly outsideCompartmentId: string
  readonly externalEnvironment: 'vacuum' | 'unknown'
  readonly compartments: readonly MapJSONV2PressureCompartment[]
  readonly exteriorHatchDoorIds: readonly string[]
  readonly interlockGroups: readonly MapJSONV2PressureInterlockGroup[]
}

export interface MapJSONV2LayerElement {
  readonly kind:
    | 'envelope'
    | 'structuralVoid'
    | 'zone'
    | 'room'
    | 'port'
    | 'door'
    | 'route'
    | 'junction'
    | 'facilitySection'
    | 'facilityConnection'
  readonly id: string
}

export interface MapJSONV2Layer {
  readonly id: string
  readonly role: string
  readonly name: string
  readonly visible: boolean
  readonly locked: boolean
  readonly opacity: number
  readonly order: number
  readonly elements: readonly MapJSONV2LayerElement[]
}

export interface MapJSONV2Deck {
  readonly id: string
  readonly name: string
  readonly level: number
  readonly facilityEnvelope: MapJSONV2FacilityEnvelope
  readonly facilityAuthorship: MapJSONV2FacilityAuthorship
  readonly structuralVoids: readonly MapJSONV2StructuralVoid[]
  readonly zonePolygons: readonly MapJSONV2ZonePolygon[]
  readonly rooms: readonly MapJSONV2Room[]
  readonly doors: readonly MapJSONV2Door[]
  readonly routes: readonly MapJSONV2Route[]
  readonly junctions: readonly MapJSONV2Junction[]
  readonly pressure: MapJSONV2PressureTopology
  readonly layers: readonly MapJSONV2Layer[]
}
