import { z } from 'zod'

import type { MapDocumentV3 } from '../domain/mapDocumentV3'
import {
  MAP_JSON_V2_UNITS,
  MAP_JSON_V2_VERSION,
  type MapJSONV2,
} from '../generators/mapJsonV2'
import type { GeneratedMapImportDiagnostic } from './generatedMapImporter'

export type GeneratedMapV3Input =
  | { readonly format: 'map-json-v2'; readonly map: unknown }
  | { readonly format: 'map-json-v1'; readonly map: unknown }
  | { readonly format: 'legacy-map-json-v1'; readonly map: unknown }

export type GeneratedMapV3ImportResult =
  | { readonly success: true; readonly document: MapDocumentV3 }
  | { readonly success: false; readonly diagnostics: readonly GeneratedMapImportDiagnostic[] }

const semanticString = z.string().refine(value => value.trim().length > 0, 'Must not be empty')
const stableId = semanticString.refine(
  value => value === value.trim(),
  'Must not have surrounding whitespace',
)
const safeInteger = z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER)
const nonNegativeInteger = safeInteger.nonnegative()
const finiteNumber = z.number().finite()
const status = z.enum(['pass', 'warning', 'error'])

const candidateSelectionObjectivesSchema = z.strictObject({
  routeClarity: finiteNumber,
  hullUseFit: finiteNumber,
  ttrpgChoice: finiteNumber,
})

const candidateSelectionSchema = z.strictObject({
  schemaVersion: z.literal(2),
  evaluatorVersion: z.literal('grid-candidate-v2'),
  masterSeed: semanticString,
  requestedCandidates: nonNegativeInteger,
  evaluatedCandidates: nonNegativeInteger,
  passedCandidates: nonNegativeInteger,
  rejectedCandidates: nonNegativeInteger,
  selectedSeed: semanticString,
  selectedIndex: nonNegativeInteger,
  paretoRank: nonNegativeInteger,
  balancedScore: finiteNumber,
  objectives: candidateSelectionObjectivesSchema,
  reasonCodes: z.array(semanticString),
})

const ttrpgMetricsSchema = z.strictObject({
  totalRooms: nonNegativeInteger,
  totalConnectors: nonNegativeInteger,
  estimatedCombatEncounters: nonNegativeInteger,
  estimatedExplorationMinutes: finiteNumber,
  keyLocations: nonNegativeInteger,
  hiddenAreas: nonNegativeInteger,
  playabilityStatus: status.optional(),
  connectedRoomPercent: finiteNumber.optional(),
  isolatedRooms: nonNegativeInteger.optional(),
  loopCount: nonNegativeInteger.optional(),
  deadEndRatio: finiteNumber.optional(),
  corridorDeadEndCount: nonNegativeInteger.optional(),
  junctionCount: nonNegativeInteger.optional(),
  maxJunctionDegree: nonNegativeInteger.optional(),
  averageCorridorTurns: finiteNumber.optional(),
  criticalReachability: finiteNumber.optional(),
  reachableRoomPairPercent: finiteNumber.optional(),
  alternateRoutePairPercent: finiteNumber.optional(),
  alternateRoutePairCandidateCount: nonNegativeInteger.optional(),
  entryBasis: z.enum(['provided', 'inferred', 'fallback-first-room', 'none']).optional(),
  circulationCycleRank: nonNegativeInteger.optional(),
  averageRoomRouteDistance: finiteNumber.nullable().optional(),
  longestRoomRouteDistance: finiteNumber.nullable().optional(),
  criticalRoomPairPathDistance: finiteNumber.nullable().optional(),
  averageEntryToCriticalDistance: finiteNumber.nullable().optional(),
  zoneTransitionCount: nonNegativeInteger.optional(),
  playabilityViolationCodes: z.array(semanticString).optional(),
  throughRoomCount: nonNegativeInteger.optional(),
  circulationHubRoomCount: nonNegativeInteger.optional(),
  aestheticStatus: status.optional(),
  aestheticViolationCodes: z.array(semanticString).optional(),
  hullUtilizationPercent: finiteNumber.optional(),
  corridorTurnRatio: finiteNumber.optional(),
  clusteredJunctionPairs: nonNegativeInteger.optional(),
  ambiguousDoorCount: nonNegativeInteger.optional(),
  doorMetadataMismatchCount: nonNegativeInteger.optional(),
  facilityStructureStatus: status.optional(),
  facilityStructureViolationCodes: z.array(semanticString).optional(),
  hullComponentCount: nonNegativeInteger.optional(),
  structuralVoidCount: nonNegativeInteger.optional(),
  structuralVoidCollisionCount: nonNegativeInteger.optional(),
  hullAspectRatio: finiteNumber.optional(),
  hullSymmetryPercent: finiteNumber.optional(),
  silhouetteFitScore: finiteNumber.optional(),
  pressureStatus: status.optional(),
  pressureViolationCodes: z.array(semanticString).optional(),
  airlockRoomCount: nonNegativeInteger.optional(),
  validAirlockRoomCount: nonNegativeInteger.optional(),
  exteriorAirlockRoomCount: nonNegativeInteger.optional(),
  internalAirlockRoomCount: nonNegativeInteger.optional(),
  pressureBoundaryDoorCount: nonNegativeInteger.optional(),
  invalidPressureDoorCount: nonNegativeInteger.optional(),
  exteriorHatchCount: nonNegativeInteger.optional(),
  unresolvedExteriorHatchCount: nonNegativeInteger.optional(),
  pressureCompartmentCount: nonNegativeInteger.optional(),
  interlockGroupCount: nonNegativeInteger.optional(),
  invalidInterlockGroupCount: nonNegativeInteger.optional(),
})

const metadataSchema: z.ZodType<MapJSONV2['meta']> = z.strictObject({
  name: semanticString,
  archetype: z.enum(['ship', 'station', 'outpost']),
  subtype: semanticString,
  sizeTier: z.enum(['xs', 'sm', 'md', 'lg', 'xl']),
  seed: semanticString,
  generatedAt: semanticString,
  tags: z.array(semanticString),
  ttrpgMetrics: ttrpgMetricsSchema,
  candidateSelection: candidateSelectionSchema.optional(),
})

const unitsSchema = z.strictObject({
  kind: z.literal(MAP_JSON_V2_UNITS.kind),
  unitsPerCell: z.literal(MAP_JSON_V2_UNITS.unitsPerCell),
})

const mapJsonV2RootSchema = z.strictObject({
  version: z.literal(MAP_JSON_V2_VERSION),
  documentId: stableId,
  generatorVersion: semanticString,
  units: unitsSchema,
  meta: metadataSchema,
  decks: z.array(z.unknown()),
})

const dispatchSchema = z.strictObject({
  format: z.enum(['map-json-v2', 'map-json-v1', 'legacy-map-json-v1']),
  map: z.unknown(),
})

/** Validates the generated-map dispatch boundary before V3 conversion. */
export function importGeneratedMapToV3(input: unknown): GeneratedMapV3ImportResult {
  try {
    const tagged = dispatchSchema.safeParse(input)
    if (!tagged.success) return zodFailure(tagged.error)

    if (tagged.data.format === 'map-json-v2') {
      const parsed = mapJsonV2RootSchema.safeParse(tagged.data.map)
      if (!parsed.success) return zodFailure(parsed.error, ['map'])

      return {
        success: false,
        diagnostics: [{ path: '$', message: 'map-json-v2-conversion-not-implemented' }],
      }
    }

    return {
      success: false,
      diagnostics: [{ path: '$', message: 'map-json-v1-migration-not-implemented' }],
    }
  } catch (error) {
    return {
      success: false,
      diagnostics: [{ path: '$', message: `boundary_error: ${safeErrorMessage(error)}` }],
    }
  }
}

function safeErrorMessage(error: unknown): string {
  try {
    return error instanceof Error ? error.message : String(error)
  } catch {
    return 'Unknown generated map boundary error'
  }
}

function zodFailure(
  error: z.ZodError,
  prefix: readonly PropertyKey[] = [],
): GeneratedMapV3ImportResult {
  const diagnostics = error.issues.flatMap(issue => {
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map(key => ({
        path: formatPath([...prefix, ...issue.path, key]),
        message: issue.message,
      }))
    }
    return [{
      path: formatPath([...prefix, ...issue.path]),
      message: issue.message,
    }]
  })
  return { success: false, diagnostics }
}

function formatPath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((result, part) =>
    typeof part === 'number'
      ? `${result}[${part}]`
      : `${result}.${String(part)}`,
  '$')
}
