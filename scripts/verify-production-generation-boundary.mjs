import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

import { scanProductionGenerationBoundary } from './lib/production-generation-boundary.mjs'

const rootDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
)
const entryPoints = [
  'src/ui/panels/GenerationPanel.tsx',
  'src/workers/generation.worker.ts',
]
const forbiddenResolvedModules = [
  'src/generators/quality/pipeline.ts',
  'src/generators/mapGenerator.ts',
  'src/generators/compatibility/legacyPipeline.ts',
  'src/generators/layout.ts',
  'src/generators/topology.ts',
  'src/generators/skeletonGenerator.ts',
  'src/generators/skeletonGeneratorV2.ts',
  'src/generators/gridGenerator/convert.ts',
  'src/generators/gridGenerator/mapJsonV1CompatibilityWriter.ts',
  'src/generators/editorFormatCompatibility.ts',
  'src/persistence/generatedMapImporter.ts',
  'src/domain/index.ts',
  'src/persistence/index.ts',
  'src/domain/mapDocumentMigration.ts',
  'src/persistence/mapDocumentParser.ts',
]

const violations = await scanProductionGenerationBoundary({
  rootDir,
  productionRoots: entryPoints,
  forbiddenResolvedModules,
  forbiddenSymbols: [
    'convertToMapJSON',
    'convertToDeckLayout',
    'convertToEditorFormat',
    'importGeneratedMap',
    'migrateMapDocumentV2ToV3',
  ],
  forbiddenLiterals: ['map-json-v1'],
  generatorRuntime: {
    roots: ['src/generators'],
    forbiddenRoots: ['src/persistence'],
  },
  requiredFactories: [
    {
      root: 'src/workers/generation.worker.ts',
      name: 'createWorkerProductionGenerationDependencies',
      module: 'src/generation/productionGenerationDependencies.ts',
    },
    {
      root: 'src/ui/panels/GenerationPanel.tsx',
      name: 'createGalleryProductionGenerationDependencies',
      module: 'src/generation/productionGenerationDependencies.ts',
    },
  ],
})

if (violations.length > 0) {
  for (const violation of violations) {
    process.stderr.write(`${violation.importChain.join(' -> ')}\n`)
  }
  process.exitCode = 1
} else {
  process.stdout.write(`checked ${entryPoints.length} production entry points\n`)
  process.stdout.write('production generator boundary: ok\n')
}
