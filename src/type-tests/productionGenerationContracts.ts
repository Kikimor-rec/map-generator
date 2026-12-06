import {
  generateMap,
  generateMapAsync,
  type GeneratorOptions,
  type GenerationResult,
} from '../generators/generator'
import {
  generateBestGridMap,
  generateBestGridMapAsync,
  type BestGridMapResult,
  type CandidateGenerationHooks,
} from '../generators/gridGenerator/candidateSelector'
import type { GridGeneratorOptions } from '../generators/gridGenerator'
import type { ProductionGenerationDependencies } from '../generators/productionGenerationDependencies'

const dependencies = null as unknown as ProductionGenerationDependencies
const hooks = {} satisfies CandidateGenerationHooks

const syncFacade: (
  options: GeneratorOptions,
  dependencies: ProductionGenerationDependencies,
) => GenerationResult = generateMap
const asyncFacade: (
  options: GeneratorOptions,
  hooks: CandidateGenerationHooks,
  dependencies: ProductionGenerationDependencies,
) => Promise<GenerationResult> = generateMapAsync
const syncSelector: (
  options: GridGeneratorOptions,
  candidateCount: number,
  dependencies: ProductionGenerationDependencies,
) => BestGridMapResult = generateBestGridMap
const asyncSelector: (
  options: GridGeneratorOptions,
  candidateCount: number,
  hooks: CandidateGenerationHooks,
  dependencies: ProductionGenerationDependencies,
) => Promise<BestGridMapResult> = generateBestGridMapAsync

void [syncFacade, asyncFacade, syncSelector, asyncSelector]
generateMap({}, dependencies)
void generateMapAsync({}, hooks, dependencies)
generateBestGridMap({}, 1, dependencies)
void generateBestGridMapAsync({}, 1, hooks, dependencies)

// @ts-expect-error production dependencies are required
generateMap({})
// @ts-expect-error hooks and production dependencies are required
void generateMapAsync({})
// @ts-expect-error candidate count and production dependencies are required
generateBestGridMap({})
// @ts-expect-error candidate count, hooks, and production dependencies are required
void generateBestGridMapAsync({})
