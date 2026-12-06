import type { GridGeneratorOptions, GridGeneratorResult } from './index'
import { generateGridDebugOutput } from './gridDebugOutput'
import { writeGridMapJsonV2 } from './mapJsonV2Writer'
import { generateGridMaterialization } from './occupancyMaterialization'
import { generateMultiDeckGridMap } from './multiDeckGenerator'
import type { ProductionGenerationDependencies } from '../productionGenerationDependencies'

export function generateGridMapV2(
  options: GridGeneratorOptions,
  dependencies: ProductionGenerationDependencies,
): GridGeneratorResult {
  if (options.freighterHull === undefined && options.facilityHull === undefined && options.decks !== undefined && options.decks !== 1) {
    return generateMultiDeckGridMap(options, dependencies, generateGridMapV2)
  }
  const result = generateGridMaterialization(
    options,
    dependencies.generatedAt(),
    [],
  )
  if (!result.success || !result.snapshot) return result

  const writerStart = performance.now()
  try {
    const map = writeGridMapJsonV2(result.snapshot)
    const writerDuration = performance.now() - writerStart
    return {
      success: true,
      map,
      canvas: result.canvas,
      placements: result.placements,
      plannedRoomIds: result.plannedRoomIds,
      debugOutput: options.debug
        ? generateGridDebugOutput(result.snapshot.geometry.canvas)
        : undefined,
      timing: {
        ...result.timing,
        total: result.timing.total + writerDuration,
        convert: result.timing.convert + writerDuration,
      },
    }
  } catch (error) {
    const writerDuration = performance.now() - writerStart
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
      timing: {
        ...result.timing,
        total: result.timing.total + writerDuration,
        convert: result.timing.convert + writerDuration,
      },
    }
  }
}
