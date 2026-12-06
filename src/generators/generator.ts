/**
 * Main Map Generator
 * Orchestrates the full generation pipeline
 * Based on specification from 01_generation_pipeline.md
 */

import type {
  ValidationIssue,
  Archetype,
  Subtype,
  SizeTier,
  StyleProfile,
} from './types'
import type { GridGeneratorOptions } from './gridGenerator'
import type { MapJSONV2 } from './mapJsonV2'
import type { ProductionGenerationDependencies } from './productionGenerationDependencies'
import type { FreighterHullPlan } from '../domain/freighterHull'
import type { FacilityHullPlan } from '../domain/facilityHullPlan'
import {
  generateBestGridMap,
  generateBestGridMapAsync,
  type BestGridMapResult,
  type CandidateGenerationHooks,
} from './gridGenerator/candidateSelector'
import {
  getCandidateCount,
  type GenerationQualityProfile,
} from './productionProfiles'

export type { CandidateGenerationHooks } from './gridGenerator/candidateSelector'

// ============================================================================
// GENERATOR OPTIONS
// ============================================================================

export interface GeneratorOptions {
  /** Random seed for reproducibility */
  seed?: string
  /** Main archetype: ship, station, or outpost */
  archetype?: Archetype
  /** Specific subtype within archetype */
  subtype?: Subtype
  /** Visual/style profile */
  styleProfile?: StyleProfile
  /** Size category */
  sizeTier?: SizeTier
  /** Facility floor count; omitted preserves single-floor generation. */
  decks?: number | 'auto'
  /** Graph connectivity (0-1, more loops = more paths) */
  loopiness?: number
  /** Danger level affecting hazards and security */
  danger?: number
  /** Skip validation for faster generation */
  skipValidation?: boolean
  /** Advanced routing options */
  /** Candidate-selection effort. All profiles use the occupancy generator. */
  qualityProfile?: GenerationQualityProfile
  freighterHull?: FreighterHullPlan
  facilityHull?: FacilityHullPlan
}

const DEFAULT_QUALITY_PROFILE: GenerationQualityProfile = 'standard'
const DEFAULT_SIZE_TIER: SizeTier = 'md'

export interface GenerationResult {
  /** Success flag */
  success: boolean
  /** Generated map data */
  map?: Readonly<MapJSONV2>
  /** Validation issues */
  issues: ValidationIssue[]
  /** Generation timing in milliseconds */
  timing: {
    total: number
    roomProgram: number
    topology: number
    layout: number
    validation: number
  }
}

/**
 * Generate a complete map based on the provided options
 */
export function generateMap(
  options: GeneratorOptions,
  dependencies: ProductionGenerationDependencies,
): GenerationResult {
  const candidateCount = getCandidateCount(
    options.qualityProfile ?? DEFAULT_QUALITY_PROFILE,
    options.sizeTier ?? DEFAULT_SIZE_TIER,
  )

  return toGenerationResult(
    generateBestGridMap(toGridGeneratorOptions(options), candidateCount, dependencies),
  )
}

export async function generateMapAsync(
  options: GeneratorOptions,
  hooks: CandidateGenerationHooks,
  dependencies: ProductionGenerationDependencies,
): Promise<GenerationResult> {
  const candidateCount = getCandidateCount(
    options.qualityProfile ?? DEFAULT_QUALITY_PROFILE,
    options.sizeTier ?? DEFAULT_SIZE_TIER,
  )
  const result = await generateBestGridMapAsync(
    toGridGeneratorOptions(options),
    candidateCount,
    hooks,
    dependencies,
  )

  return toGenerationResult(result)
}

function toGridGeneratorOptions(options: GeneratorOptions): GridGeneratorOptions {
  return {
    seed: options.seed,
    archetype: options.archetype,
    subtype: options.subtype,
    sizeTier: options.sizeTier,
    decks: options.decks,
    styleProfile: options.styleProfile,
    loopiness: options.loopiness,
    danger: options.danger,
    freighterHull: options.freighterHull,
    facilityHull: options.facilityHull,
    debug: false,
  }
}

function toGenerationResult(result: BestGridMapResult): GenerationResult {
  if (!result.success || !result.map) {
    return {
      success: false,
      issues: [{
        severity: 'error',
        stage: 'generator',
        message: result.error || 'Grid generation failed',
      }],
      timing: {
        total: result.timing.total,
        roomProgram: 0,
        topology: 0,
        layout: result.timing.hull + result.timing.zones +
          result.timing.spine + result.timing.rooms,
        validation: 0,
      },
    }
  }

  return {
    success: true,
    map: result.map,
    issues: [],
    timing: {
      total: result.timing.total,
      roomProgram: 0,
      topology: result.timing.hull + result.timing.zones,
      layout: result.timing.spine + result.timing.rooms + result.timing.doors,
      validation: result.timing.convert,
    },
  }
}
