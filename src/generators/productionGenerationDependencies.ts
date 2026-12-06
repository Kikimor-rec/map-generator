import type { MapJSONV2 } from './mapJsonV2'

export type CandidateV2Acceptance = (map: MapJSONV2) =>
  | { readonly success: true; readonly payload: Readonly<MapJSONV2> }
  | { readonly success: false; readonly diagnostics: readonly string[] }

export interface ProductionGenerationDependencies {
  readonly candidateAcceptance: CandidateV2Acceptance
  readonly generatedAt: () => string
}
