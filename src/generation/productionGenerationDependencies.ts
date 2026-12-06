import type { ProductionGenerationDependencies } from '../generators/productionGenerationDependencies'
import type { CandidateAcceptanceSession } from '../persistence/generatedMapV2Acceptance'

export function createWorkerProductionGenerationDependencies(
  session: CandidateAcceptanceSession,
  generatedAt: () => string,
): ProductionGenerationDependencies {
  return { candidateAcceptance: session.accept, generatedAt }
}

export function createGalleryProductionGenerationDependencies(
  session: CandidateAcceptanceSession,
  generatedAt: () => string,
): ProductionGenerationDependencies {
  return { candidateAcceptance: session.accept, generatedAt }
}
