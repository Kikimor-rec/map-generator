import type { GridGeneratorOptions, GridGeneratorResult } from './index'
import type { GenerationRequest } from '../types'
import type { MapJSONV2, MapJSONV2TTRPGMetrics } from '../mapJsonV2'
import type { ProductionGenerationDependencies } from '../productionGenerationDependencies'
import { generateStableId } from '../rng'
import { GENERATED_VERTICAL_FEATURE, formatGeneratedVerticalTag } from '../generatedVerticalTags'
import { planMultiDeckProgram } from './multiDeckProgram'
import { generateGridMaterialization, planSharedGridLayout } from './occupancyMaterialization'
import { writeGridMapJsonV2 } from './mapJsonV2Writer'
import { analyzeConnectivity } from './metrics'

/** A facility-wide program with shared shaft bays; each floor still uses occupancy carving. */
export function generateMultiDeckGridMap(
  options: GridGeneratorOptions,
  dependencies: ProductionGenerationDependencies,
  singleFloor: (options: GridGeneratorOptions, dependencies: ProductionGenerationDependencies) => GridGeneratorResult,
): GridGeneratorResult {
  const started = performance.now()
  const timing = { total: 0, hull: 0, zones: 0, spine: 0, rooms: 0, doors: 0, convert: 0 }
  try {
    const seed = String(options.seed ?? Date.now())
    const request: GenerationRequest = {
      seed, archetype: options.archetype ?? 'ship', subtype: options.subtype ?? 'explorer',
      sizeTier: options.sizeTier ?? 'md', styleProfile: (options.styleProfile ?? 'utilitarian') as GenerationRequest['styleProfile'],
      loopiness: options.loopiness ?? .5, danger: options.danger ?? .3,
    }
    const plan = planMultiDeckProgram(request, options.decks ?? 1)
    if (plan.decks.length === 1) return singleFloor({ ...options, seed, decks: 1 }, dependencies)
    const shared = planSharedGridLayout({ ...options, seed }, plan.decks.map(deck => deck.program), plan.decks[0].landings.map(landing => landing.roomId))
    const generatedAt = dependencies.generatedAt()
    const maps: Readonly<MapJSONV2>[] = []
    for (const [index, deck] of plan.decks.entries()) {
      const program = { ...deck.program, rooms: deck.program.rooms.map(room => {
        const landing = deck.landings.find(value => value.roomId === room.id)
        return landing ? { ...room, tags: [...room.tags, formatGeneratedVerticalTag({
          shaftId: landing.shaftId, kind: landing.kind, access: landing.access,
          visibility: landing.kind === 'service' ? 'gm' : 'player',
        })] } : room
      }) }
      const result = generateGridMaterialization({ ...options, seed: `${seed}:floor:${index}`, decks: 1 }, generatedAt, [], {
        ...shared, program,
        landings: deck.landings.map((landing, shaftIndex) => ({ roomId: landing.roomId, rect: shared.landings[shaftIndex] })),
      })
      for (const key of ['hull', 'zones', 'spine', 'rooms', 'doors', 'convert'] as const) timing[key] += result.timing[key]
      if (!result.success || !result.snapshot || !result.canvas || !result.placements) throw new Error(`Floor ${deck.level}: ${result.error ?? 'materialization failed'}`)
      const placed = new Set(result.placements.map(room => room.roomId))
      if (program.rooms.some(room => (room.importance === 'primary' || deck.landings.some(landing => landing.roomId === room.id)) && !placed.has(room.id))) {
        throw new Error(`Floor ${deck.level}: a required room or vertical landing could not be placed`)
      }
      // Multiple provided entry anchors must not conceal disconnected shaft approaches.
      if (analyzeConnectivity(result.canvas, result.placements).connectedRoomPercent !== 100) throw new Error(`Floor ${deck.level}: disconnected physical rooms`)
      const writerStarted = performance.now()
      const map = writeGridMapJsonV2(result.snapshot)
      timing.convert += performance.now() - writerStarted
      maps.push({ ...map, decks: [{ ...map.decks[0], level: deck.level, name: deck.name }] })
    }
    // Connected floor occupancy plus complete common shafts proves global reachability,
    // but only if the facility also has a real exterior hatch.
    if (!maps.some(map => (map.meta.ttrpgMetrics.exteriorHatchCount ?? 0) > 0)) throw new Error('The multi-deck facility has no exterior entry')
    const map: MapJSONV2 = {
      ...maps[0], documentId: generateStableId('generated-multi-deck-document', seed, plan.decks.length),
      meta: { ...maps[0].meta, seed, tags: [...maps[0].meta.tags, GENERATED_VERTICAL_FEATURE],
        ttrpgMetrics: combineFloorMetrics(maps.map(map => map.meta.ttrpgMetrics)) },
      decks: maps.flatMap(map => map.decks),
    }
    const accepted = dependencies.candidateAcceptance(map)
    if (!accepted.success) throw new Error(`V2_ACCEPTANCE_FAILED: ${accepted.diagnostics.join('; ')}`)
    return { success: true, map: accepted.payload,
      plannedRoomIds: plan.decks.flatMap(deck => deck.program.rooms.map(room => room.id)),
      timing: { ...timing, total: performance.now() - started } }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error), timing: { ...timing, total: performance.now() - started } }
  }
}

/** Counts are facility totals; safety percentages/statuses report the worst floor. */
function combineFloorMetrics(floors: readonly MapJSONV2TTRPGMetrics[]): MapJSONV2TTRPGMetrics {
  const result = { ...floors[0], entryBasis: 'provided' as const }
  const counts: readonly (keyof MapJSONV2TTRPGMetrics)[] = [
    'totalRooms', 'totalConnectors', 'estimatedCombatEncounters', 'estimatedExplorationMinutes', 'keyLocations', 'hiddenAreas',
    'isolatedRooms', 'loopCount', 'corridorDeadEndCount', 'junctionCount', 'alternateRoutePairCandidateCount', 'circulationCycleRank',
    'zoneTransitionCount', 'throughRoomCount', 'circulationHubRoomCount', 'clusteredJunctionPairs', 'ambiguousDoorCount',
    'doorMetadataMismatchCount', 'structuralVoidCount', 'structuralVoidCollisionCount', 'airlockRoomCount', 'validAirlockRoomCount',
    'exteriorAirlockRoomCount', 'internalAirlockRoomCount', 'pressureBoundaryDoorCount', 'invalidPressureDoorCount', 'exteriorHatchCount',
    'unresolvedExteriorHatchCount', 'pressureCompartmentCount', 'interlockGroupCount', 'invalidInterlockGroupCount',
  ]
  const minimum = new Set<keyof MapJSONV2TTRPGMetrics>(['connectedRoomPercent', 'criticalReachability', 'reachableRoomPairPercent', 'alternateRoutePairPercent', 'hullSymmetryPercent', 'silhouetteFitScore'])
  const maximum = new Set<keyof MapJSONV2TTRPGMetrics>(['deadEndRatio', 'maxJunctionDegree', 'hullComponentCount', 'longestRoomRouteDistance', 'criticalRoomPairPathDistance'])
  for (const key of Object.keys(result) as (keyof MapJSONV2TTRPGMetrics)[]) {
    const values = floors.map(floor => floor[key])
    if (values.every(value => typeof value === 'number')) {
      const numbers = values as number[]
      const value = counts.includes(key) ? numbers.reduce((sum, value) => sum + value, 0)
        : minimum.has(key) ? Math.min(...numbers) : maximum.has(key) ? Math.max(...numbers)
        : numbers.reduce((sum, value) => sum + value, 0) / numbers.length
      Object.assign(result, { [key]: value })
    } else if (key.endsWith('Status')) {
      Object.assign(result, { [key]: values.includes('error') ? 'error' : values.includes('warning') ? 'warning' : 'pass' })
    } else if (key.endsWith('ViolationCodes')) {
      Object.assign(result, { [key]: [...new Set(values.flatMap(value => Array.isArray(value) ? value : []))].sort() })
    }
  }
  return result
}
