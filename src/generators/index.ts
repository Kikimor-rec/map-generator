/**
 * Map Generator Module
 * Main exports for procedural map generation
 */

// Main generator
export { generateMap, generateMapAsync } from './generator'
export type {
  CandidateGenerationHooks,
  GeneratorOptions,
  GenerationResult,
} from './generator'

export { PRODUCTION_PROFILES, getCandidateCount } from './productionProfiles'
export type {
  GenerationQualityProfile,
  MapSize,
  ProductionProfile,
} from './productionProfiles'

// Types
export type {
  GenerationRequest,
  RoomProgram,
  ProgrammedRoom,
  TopologyGraph,
  GraphConnector,
  DeckLayout,
  LayoutRoom,
  LayoutConnector,
  Junction,
  MapJSON,
  MapMeta,
  Archetype,
  Subtype,
  SizeTier,
  StyleProfile,
  CandidateSelectionObjectives,
  CandidateSelectionSummary
} from './types'

export { MAP_JSON_V2_UNITS, MAP_JSON_V2_VERSION } from './mapJsonV2'
export type {
  MapJSONV2,
  MapJSONV2CandidateSelection,
  MapJSONV2CandidateSelectionObjectives,
  MapJSONV2CorridorPointAnchor,
  MapJSONV2Deck,
  MapJSONV2Door,
  MapJSONV2DoorAnchor,
  MapJSONV2EnvelopeAuthorship,
  MapJSONV2FacilityAuthorship,
  MapJSONV2FacilityConnection,
  MapJSONV2FacilityEnvelope,
  MapJSONV2FacilityPortal,
  MapJSONV2FacilitySection,
  MapJSONV2FreeAnchor,
  MapJSONV2Junction,
  MapJSONV2JunctionAnchor,
  MapJSONV2Layer,
  MapJSONV2LayerElement,
  MapJSONV2Meta,
  MapJSONV2MultiPolygon,
  MapJSONV2Point,
  MapJSONV2Polygon,
  MapJSONV2PolygonRoomGeometry,
  MapJSONV2PressureCompartment,
  MapJSONV2PressureInterlockGroup,
  MapJSONV2PressureTopology,
  MapJSONV2RectRoomGeometry,
  MapJSONV2Room,
  MapJSONV2RoomGeometry,
  MapJSONV2RoomPort,
  MapJSONV2RoomPortAnchor,
  MapJSONV2Route,
  MapJSONV2RouteAnchor,
  MapJSONV2RoutePath,
  MapJSONV2RoutePathPoint,
  MapJSONV2RouteProfile,
  MapJSONV2SectionGraphAuthorship,
  MapJSONV2StructuralVoid,
  MapJSONV2TTRPGMetrics,
  MapJSONV2ZoneAdjacency,
  MapJSONV2ZonePolygon,
} from './mapJsonV2'
export type {
  CandidateV2Acceptance,
  ProductionGenerationDependencies,
} from './productionGenerationDependencies'

// Configuration
export { ROOM_CONFIGS, ARCHETYPE_CONFIGS, getRoomConfigsForContext } from './roomConfigs'
export type { ArchetypeConfig } from './roomConfigs'
export type { RoomTypeConfig, CountRule } from './types'

// Utilities
export { createRNG, generateStableId } from './rng'

// Grid candidate quality selection
export {
  deriveGridCandidateSeed,
  evaluateGridCandidate,
  generateBestGridMap,
  generateBestGridMapAsync,
  getDefaultGridCandidateCount,
  rankGridCandidates,
} from './gridGenerator'
export type {
  GridCandidateEvaluation,
  GridCandidateHardIssue,
  GridCandidateInput,
} from './gridGenerator'

// Sub-generators (for advanced usage)
export { generateRoomProgram, validateRoomProgram } from './roomProgram'
