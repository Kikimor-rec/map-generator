import type { ProductionGenerationDependencies } from '../generators/productionGenerationDependencies'
import { acceptGeneratedMapV2 } from '../persistence/generatedMapV2Acceptance'

export function createStrictTestProductionGenerationDependencies(
  generatedAt: string,
): ProductionGenerationDependencies {
  return {
    generatedAt: () => generatedAt,
    candidateAcceptance: map => {
      const result = acceptGeneratedMapV2(map)
      return result.success
        ? { success: true, payload: result.accepted.payload }
        : {
            success: false,
            diagnostics: result.diagnostics.map(diagnostic =>
              `${diagnostic.path}: ${diagnostic.message}`),
          }
    },
  }
}
