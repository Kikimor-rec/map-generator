/**
 * Grid-First Map Generator
 * Main entry point for tile-based procedural map generation
 *
 * Generation pipeline (v2 — graph-first approach):
 * 1. Create canvas → 2. Carve hull → 3. Partition zones
 * 4. Place rooms (graph-first, adjacency-aware) → 5. Route corridors (MST + loops)
 * 6. Place doors → 7. Convert to MapJSON
 */

import type { MapJSONV2 } from '../mapJsonV2'
import type { ProductionGenerationDependencies } from '../productionGenerationDependencies'
import type { FreighterHullPlan } from '../../domain/freighterHull'
import type { FacilityHullPlan } from '../../domain/facilityHullPlan'
import { generateGridMapV2 } from './occupancyGenerator'

import type { GridCanvas, RoomPlacement } from './types'

// ============================================================================
// MAIN GENERATOR
// ============================================================================

export interface GridGeneratorOptions {
  seed?: string | number
  archetype?: 'ship' | 'station' | 'outpost'
  subtype?: string
  sizeTier?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  decks?: number | 'auto'
  styleProfile?: string
  loopiness?: number
  danger?: number
  freighterHull?: FreighterHullPlan
  facilityHull?: FacilityHullPlan
  debug?: boolean
}

export interface GridGeneratorResult {
  success: boolean
  map?: Readonly<MapJSONV2>
  canvas?: GridCanvas
  placements?: RoomPlacement[]
  plannedRoomIds?: readonly string[]
  debugOutput?: string
  error?: string
  timing: {
    total: number
    hull: number
    zones: number
    spine: number
    rooms: number
    doors: number
    convert: number
  }
}

/**
 * Generate a map using the grid-first approach
 */
export function generateGridMap(
  options: GridGeneratorOptions,
  dependencies: ProductionGenerationDependencies,
): GridGeneratorResult {
  return generateGridMapV2(options, dependencies)
}

// ============================================================================
// EXPORTS
// ============================================================================

// Re-export types
export type {
  GridCanvas,
  RoomPlacement,
  ZoneDefinition,
  HullConfig,
} from './types'

export { TileType } from './types'

// Re-export utilities
export { createCanvas } from './canvas'
export { carveHull, getDefaultHullConfig } from './hull'
export { partitionZones, getDefaultZones } from './zones'
export { placeRoomsGraphFirst } from './roomPlacer'
export { routeCorridors, placeDoors } from './corridorRouter'
export { generateGridDebugOutput } from './gridDebugOutput'
export {
  captureGridGeometrySnapshot,
  generateGridMaterialization,
} from './occupancyMaterialization'
export type {
  AuthoredFreeTerminalSource,
  FrozenCorridorGraph,
  FrozenGeneratedPressureTopologyV1,
  FrozenOccupancySnapshot,
  FrozenRoomPlacement,
  FrozenTileSnapshot,
  GridGeometrySnapshot,
  GridMaterializationResult,
  GridMaterializationSnapshot,
} from './occupancyMaterialization'
export { getAdjacencyWeight, mustBeExterior } from './adjacency'
export { buildCorridorGraph } from './corridorGraph'
export { analyzeConnectivity, calculateGridMetrics } from './metrics'
export {
  getPlayabilityThresholds,
  validateTTRPGPlayability,
  type PlayabilityReport,
  type PlayabilityValidationOptions,
  type PlayabilityViolation,
} from './playabilityValidator'
export {
  getAestheticThresholds,
  validateMapAesthetics,
  type AestheticReport,
  type AestheticValidationOptions,
  type AestheticViolation,
} from './aestheticValidator'
export {
  captureOriginalHullMask,
  getEnclosedStructuralVoidMasks,
  validateFacilityStructure,
  type FacilityMetrics,
  type FacilityReport,
  type FacilityViolation,
  type FacilityViolationCode,
} from './facilityValidator'
export {
  validatePressureTopology,
  type PressureMetrics,
  type PressureReport,
  type PressureViolation,
  type PressureViolationCode,
} from './pressureValidator'
export {
  buildDeckPressureTopology,
  findExteriorHatchFace,
  getAirlockCompartmentId,
  getExteriorHatchId,
  getExteriorHatchPortId,
  getInnerPortId,
  getInterlockGroupId,
  getPressureCompartmentId,
} from './pressureTopology'

export {
  deriveGridCandidateSeed,
  evaluateGridCandidate,
  generateBestGridMap,
  generateBestGridMapAsync,
  getDefaultGridCandidateCount,
  rankGridCandidates,
  type AsyncGridCandidateHooks,
  type BestGridMapResult,
  type CandidateGenerationHooks,
  type GridCandidateEvaluation,
  type GridCandidateEvaluationContext,
  type GridCandidateHardIssue,
  type GridCandidateInput,
} from './candidateSelector'
