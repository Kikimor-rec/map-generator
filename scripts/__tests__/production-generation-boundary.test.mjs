import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import {
  findForbiddenProductionImports,
  scanProductionGenerationBoundary,
} from '../lib/production-generation-boundary.mjs'

async function withFixture(files, run) {
  const rootDir = await mkdtemp(
    path.join(tmpdir(), 'production-generation-boundary-'),
  )

  try {
    await Promise.all(
      Object.entries(files).map(async ([relativePath, source]) => {
        const filePath = path.join(rootDir, relativePath)
        await mkdir(path.dirname(filePath), { recursive: true })
        await writeFile(filePath, source, 'utf8')
      }),
    )
    await run(rootDir)
  } finally {
    await rm(rootDir, { recursive: true, force: true })
  }
}

test('reports a transitive forbidden re-export with the full chain', async () => {
  await withFixture(
    {
      'src/entry.ts': "import { generate } from './facade'\nvoid generate\n",
      'src/facade.ts':
        "export { generate } from '@/generators/compatibility/legacyPipeline'\n",
      'src/generators/compatibility/legacyPipeline.ts':
        'export const generate = () => null\n',
    },
    async (rootDir) => {
      const violations = await findForbiddenProductionImports({
        rootDir,
        entryPoints: ['src/entry.ts'],
        forbiddenFragments: [
          'src/generators/compatibility/legacyPipeline',
        ],
      })

      assert.deepEqual(violations, [
        {
          entryPoint: 'src/entry.ts',
          forbiddenModule:
            'src/generators/compatibility/legacyPipeline.ts',
          importChain: [
            'src/entry.ts',
            'src/facade.ts',
            'src/generators/compatibility/legacyPipeline.ts',
          ],
        },
      ])
    },
  )
})

test('allows TSX production modules to reach occupancy and shared roomProgram', async () => {
  await withFixture(
    {
      'src/entry.tsx':
        "import { generate } from './facade.ts'\nvoid generate\n",
      'src/facade.ts':
        "export * from '@/generators/gridGenerator'\nexport { roomProgram } from '@/generators/roomProgram'\n",
      'src/generators/gridGenerator/index.ts':
        "export { generate } from './occupancyGenerator'\n",
      'src/generators/gridGenerator/occupancyGenerator.tsx':
        'export const generate = () => null\n',
      'src/generators/roomProgram.ts':
        'export const roomProgram = { rooms: [] }\n',
      'src/generators/compatibility/legacyPipeline.ts':
        'export const legacy = () => null\n',
    },
    async (rootDir) => {
      const violations = await findForbiddenProductionImports({
        rootDir,
        entryPoints: ['src/entry.tsx'],
        forbiddenFragments: [
          'src/generators/compatibility/legacyPipeline',
          'src/generators/layout',
        ],
      })

      assert.deepEqual(violations, [])
    },
  )
})

test('returns stable violations with the shortest discovered import chain', async () => {
  await withFixture(
    {
      'src/entry.ts':
        "import './longRoute'\nimport './shortRoute'\nimport './otherRoute'\n",
      'src/longRoute.ts': "export * from './middle'\n",
      'src/middle.ts':
        "export * from '@/generators/compatibility/legacyPipeline'\n",
      'src/shortRoute.ts':
        "export * from '@/generators/compatibility/legacyPipeline'\n",
      'src/otherRoute.ts': "export * from '@/generators/mapGenerator'\n",
      'src/generators/compatibility/legacyPipeline.ts':
        'export const legacy = () => null\n',
      'src/generators/mapGenerator.ts':
        'export const mapGenerator = () => null\n',
    },
    async (rootDir) => {
      const violations = await findForbiddenProductionImports({
        rootDir,
        entryPoints: ['src/entry.ts'],
        forbiddenFragments: [
          'src/generators/mapGenerator',
          'src/generators/compatibility/legacyPipeline',
        ],
      })

      assert.deepEqual(violations, [
        {
          entryPoint: 'src/entry.ts',
          forbiddenModule:
            'src/generators/compatibility/legacyPipeline.ts',
          importChain: [
            'src/entry.ts',
            'src/shortRoute.ts',
            'src/generators/compatibility/legacyPipeline.ts',
          ],
        },
        {
          entryPoint: 'src/entry.ts',
          forbiddenModule: 'src/generators/mapGenerator.ts',
          importChain: [
            'src/entry.ts',
            'src/otherRoute.ts',
            'src/generators/mapGenerator.ts',
          ],
        },
      ])
    },
  )
})

test('reports exact forbidden modules through direct, transitive, and barrel chains', async () => {
  await withFixture(
    {
      'src/direct.ts':
        "export { convertToMapJSON } from '@/generators/gridGenerator/mapJsonV1CompatibilityWriter'\n",
      'src/transitive.ts': "export * from './middle'\n",
      'src/middle.ts':
        "export { convertToMapJSON } from '@/generators/gridGenerator/mapJsonV1CompatibilityWriter'\n",
      'src/barrel.ts': "export { stableId } from '@/domain'\n",
      'src/domain/index.ts':
        "export { convertToMapJSON } from '@/generators/gridGenerator/mapJsonV1CompatibilityWriter'\nexport const stableId = 'stable'\n",
      'src/generators/gridGenerator/mapJsonV1CompatibilityWriter.ts':
        'export const convertToMapJSON = () => null\n',
      'src/generators/gridGenerator/mapJsonV1CompatibilityWriterExtra.ts':
        'export const allowed = true\n',
    },
    async (rootDir) => {
      const violations = await scanProductionGenerationBoundary({
        rootDir,
        productionRoots: ['src/direct.ts', 'src/transitive.ts', 'src/barrel.ts'],
        forbiddenResolvedModules: [
          'src/generators/gridGenerator/mapJsonV1CompatibilityWriter.ts',
        ],
      })

      assert.deepEqual(
        violations.filter(({ kind }) => kind === 'forbidden-module'),
        [
          {
            kind: 'forbidden-module',
            root: 'src/barrel.ts',
            file: 'src/generators/gridGenerator/mapJsonV1CompatibilityWriter.ts',
            importChain: [
              'src/barrel.ts',
              'src/domain/index.ts',
              'src/generators/gridGenerator/mapJsonV1CompatibilityWriter.ts',
            ],
          },
          {
            kind: 'forbidden-module',
            root: 'src/direct.ts',
            file: 'src/generators/gridGenerator/mapJsonV1CompatibilityWriter.ts',
            importChain: [
              'src/direct.ts',
              'src/generators/gridGenerator/mapJsonV1CompatibilityWriter.ts',
            ],
          },
          {
            kind: 'forbidden-module',
            root: 'src/transitive.ts',
            file: 'src/generators/gridGenerator/mapJsonV1CompatibilityWriter.ts',
            importChain: [
              'src/transitive.ts',
              'src/middle.ts',
              'src/generators/gridGenerator/mapJsonV1CompatibilityWriter.ts',
            ],
          },
        ],
      )
    },
  )
})

test('reports the shortest forbidden module chain through the configurable scanner', async () => {
  await withFixture(
    {
      'src/entry.ts': "import './longRoute'\nimport './shortRoute'\n",
      'src/longRoute.ts': "export * from './middle'\n",
      'src/middle.ts':
        "export * from '@/generators/gridGenerator/mapJsonV1CompatibilityWriter'\n",
      'src/shortRoute.ts':
        "export * from '@/generators/gridGenerator/mapJsonV1CompatibilityWriter'\n",
      'src/generators/gridGenerator/mapJsonV1CompatibilityWriter.ts':
        'export const convertToMapJSON = () => null\n',
    },
    async (rootDir) => {
      const violations = await scanProductionGenerationBoundary({
        rootDir,
        productionRoots: ['src/entry.ts'],
        forbiddenResolvedModules: [
          'src/generators/gridGenerator/mapJsonV1CompatibilityWriter.ts',
        ],
      })

      assert.deepEqual(violations, [
        {
          kind: 'forbidden-module',
          root: 'src/entry.ts',
          file: 'src/generators/gridGenerator/mapJsonV1CompatibilityWriter.ts',
          importChain: [
            'src/entry.ts',
            'src/shortRoute.ts',
            'src/generators/gridGenerator/mapJsonV1CompatibilityWriter.ts',
          ],
        },
      ])
    },
  )
})

test('reports AST symbols and literals but ignores comments and unrelated text', async () => {
  await withFixture(
    {
      'src/entry.ts': "import './actual'\nimport './comments'\n",
      'src/actual.ts':
        "import { migrateMapDocumentV2ToV3 } from '@/domain/mapDocumentMigration'; void migrateMapDocumentV2ToV3\npostMessage({ type: 'COMPLETE', requestId: 'x', format: 'map-json-v1', map: {} })\n",
      'src/comments.ts':
        "// migrateMapDocumentV2ToV3 'map-json-v1'\nconst prose = 'migrateMapDocumentV2ToV3'\n",
      'src/domain/mapDocumentMigration.ts':
        'export const migrateMapDocumentV2ToV3 = () => null\n',
    },
    async (rootDir) => {
      const violations = await scanProductionGenerationBoundary({
        rootDir,
        productionRoots: ['src/entry.ts'],
        forbiddenSymbols: ['migrateMapDocumentV2ToV3'],
        forbiddenLiterals: ['map-json-v1'],
      })

      assert.deepEqual(violations, [
        {
          kind: 'forbidden-literal',
          root: 'src/entry.ts',
          file: 'src/actual.ts',
          value: 'map-json-v1',
          importChain: ['src/entry.ts', 'src/actual.ts'],
        },
        {
          kind: 'forbidden-symbol',
          root: 'src/entry.ts',
          file: 'src/actual.ts',
          symbol: 'migrateMapDocumentV2ToV3',
          importChain: ['src/entry.ts', 'src/actual.ts'],
        },
      ])
    },
  )
})

test('rejects direct, transitive, and barrel generator runtime persistence edges', async () => {
  await withFixture(
    {
      'src/generators/direct.tsx':
        "export { acceptGeneratedMapV2 } from '@/persistence/generatedMapV2Acceptance'\n",
      'src/generators/transitive.ts': "export * from './middle'\n",
      'src/generators/middle.ts':
        "export { acceptGeneratedMapV2 } from '@/persistence/generatedMapV2Acceptance'\n",
      'src/generators/barrel.ts': "export { stableId } from '@/domain'\n",
      'src/domain/index.ts':
        "export { acceptGeneratedMapV2 } from '@/persistence/generatedMapV2Acceptance'\nexport const stableId = 'stable'\n",
      'src/persistence/generatedMapV2Acceptance.ts':
        'export const acceptGeneratedMapV2 = () => null\n',
    },
    async (rootDir) => {
      const violations = await scanProductionGenerationBoundary({
        rootDir,
        generatorRuntime: {
          roots: ['src/generators'],
          forbiddenRoots: ['src/persistence'],
        },
      })

      assert.deepEqual(violations, [
        {
          kind: 'generator-runtime-import',
          root: 'src/generators/barrel.ts',
          file: 'src/persistence/generatedMapV2Acceptance.ts',
          importChain: [
            'src/generators/barrel.ts',
            'src/domain/index.ts',
            'src/persistence/generatedMapV2Acceptance.ts',
          ],
        },
        {
          kind: 'generator-runtime-import',
          root: 'src/generators/direct.tsx',
          file: 'src/persistence/generatedMapV2Acceptance.ts',
          importChain: [
            'src/generators/direct.tsx',
            'src/persistence/generatedMapV2Acceptance.ts',
          ],
        },
        {
          kind: 'generator-runtime-import',
          root: 'src/generators/middle.ts',
          file: 'src/persistence/generatedMapV2Acceptance.ts',
          importChain: [
            'src/generators/middle.ts',
            'src/persistence/generatedMapV2Acceptance.ts',
          ],
        },
        {
          kind: 'generator-runtime-import',
          root: 'src/generators/transitive.ts',
          file: 'src/persistence/generatedMapV2Acceptance.ts',
          importChain: [
            'src/generators/transitive.ts',
            'src/generators/middle.ts',
            'src/persistence/generatedMapV2Acceptance.ts',
          ],
        },
      ])
    },
  )
})

test('honors generator test and connected testing-helper exclusions', async () => {
  await withFixture(
    {
      'src/generators/runtime.ts': "export * from '@/testing/generatorHelper'\n",
      'src/generators/__tests__/allowed.ts':
        "export { acceptGeneratedMapV2 } from '@/persistence/generatedMapV2Acceptance'\n",
      'src/generators/allowed.test.ts':
        "export { acceptGeneratedMapV2 } from '@/persistence/generatedMapV2Acceptance'\n",
      'src/generators/allowed.spec.tsx':
        "export { acceptGeneratedMapV2 } from '@/persistence/generatedMapV2Acceptance'\n",
      'src/testing/generatorHelper.ts':
        "export { acceptGeneratedMapV2 } from '@/persistence/generatedMapV2Acceptance'\n",
      'src/persistence/generatedMapV2Acceptance.ts':
        'export const acceptGeneratedMapV2 = () => null\n',
    },
    async (rootDir) => {
      const violations = await scanProductionGenerationBoundary({
        rootDir,
        generatorRuntime: {
          roots: ['src/generators'],
          forbiddenRoots: ['src/persistence'],
        },
      })

      assert.deepEqual(violations, [])
    },
  )
})

test('fails closed when a configured generator runtime root cannot be read', async () => {
  await withFixture(
    {
      'src/not-a-directory.ts': 'export const value = true\n',
    },
    async (rootDir) => {
      await assert.rejects(
        scanProductionGenerationBoundary({
          rootDir,
          generatorRuntime: {
            roots: ['src/missing-generators'],
            forbiddenRoots: ['src/persistence'],
          },
        }),
        /Generator runtime root cannot be read: src\/missing-generators/,
      )
      await assert.rejects(
        scanProductionGenerationBoundary({
          rootDir,
          generatorRuntime: {
            roots: ['src/not-a-directory.ts'],
            forbiddenRoots: ['src/persistence'],
          },
        }),
        /Generator runtime root cannot be read: src\/not-a-directory\.ts/,
      )
    },
  )
})

test('does not accept calls to parameter or local shadows of imported factories', async () => {
  await withFixture(
    {
      'src/parameterShadow.ts':
        "import { createWorkerProductionGenerationDependencies } from '@/generation/productionGenerationDependencies'\nfunction run(createWorkerProductionGenerationDependencies) { return createWorkerProductionGenerationDependencies(session, clock) }\nvoid run\n",
      'src/localShadow.ts':
        "import { createGalleryProductionGenerationDependencies } from '@/generation/productionGenerationDependencies'\n{ const createGalleryProductionGenerationDependencies = makeDependencies; createGalleryProductionGenerationDependencies(session, clock) }\n",
      'src/generation/productionGenerationDependencies.ts':
        'export const createWorkerProductionGenerationDependencies = () => null\nexport const createGalleryProductionGenerationDependencies = () => null\n',
    },
    async (rootDir) => {
      const violations = await scanProductionGenerationBoundary({
        rootDir,
        requiredFactories: [
          {
            root: 'src/parameterShadow.ts',
            name: 'createWorkerProductionGenerationDependencies',
            module: 'src/generation/productionGenerationDependencies.ts',
          },
          {
            root: 'src/localShadow.ts',
            name: 'createGalleryProductionGenerationDependencies',
            module: 'src/generation/productionGenerationDependencies.ts',
          },
        ],
      })

      assert.deepEqual(violations, [
        {
          kind: 'missing-factory-call',
          root: 'src/localShadow.ts',
          factory: 'createGalleryProductionGenerationDependencies',
          module: 'src/generation/productionGenerationDependencies.ts',
        },
        {
          kind: 'missing-factory-call',
          root: 'src/parameterShadow.ts',
          factory: 'createWorkerProductionGenerationDependencies',
          module: 'src/generation/productionGenerationDependencies.ts',
        },
      ])
    },
  )
})

test('requires named worker and gallery factory imports and calls', async () => {
  await withFixture(
    {
      'src/worker.ts':
        "import { createWorkerProductionGenerationDependencies } from '@/generation/productionGenerationDependencies'\nconst dependencies = createWorkerProductionGenerationDependencies(session, clock)\nvoid dependencies\n",
      'src/gallery.ts':
        "import { createGalleryProductionGenerationDependencies } from '@/generation/productionGenerationDependencies'\nconst dependencies = createGalleryProductionGenerationDependencies(session, clock)\nvoid dependencies\n",
      'src/missingImport.ts':
        'const dependencies = createWorkerProductionGenerationDependencies(session, clock)\nvoid dependencies\n',
      'src/missingCall.ts':
        "import { createGalleryProductionGenerationDependencies } from '@/generation/productionGenerationDependencies'\nvoid createGalleryProductionGenerationDependencies\n",
      'src/wrongFactory.ts':
        "import { createWorkerProductionGenerationDependencies } from '@/generation/productionGenerationDependencies'\nconst dependencies = makeDependencies(session, clock)\nvoid dependencies\n",
      'src/generation/productionGenerationDependencies.ts':
        'export const createWorkerProductionGenerationDependencies = () => null\nexport const createGalleryProductionGenerationDependencies = () => null\n',
    },
    async (rootDir) => {
      const valid = await scanProductionGenerationBoundary({
        rootDir,
        requiredFactories: [
          {
            root: 'src/worker.ts',
            name: 'createWorkerProductionGenerationDependencies',
            module: 'src/generation/productionGenerationDependencies.ts',
          },
          {
            root: 'src/gallery.ts',
            name: 'createGalleryProductionGenerationDependencies',
            module: 'src/generation/productionGenerationDependencies.ts',
          },
        ],
      })
      assert.deepEqual(valid, [])

      const invalid = await scanProductionGenerationBoundary({
        rootDir,
        requiredFactories: [
          {
            root: 'src/missingImport.ts',
            name: 'createWorkerProductionGenerationDependencies',
            module: 'src/generation/productionGenerationDependencies.ts',
          },
          {
            root: 'src/missingCall.ts',
            name: 'createGalleryProductionGenerationDependencies',
            module: 'src/generation/productionGenerationDependencies.ts',
          },
          {
            root: 'src/wrongFactory.ts',
            name: 'createWorkerProductionGenerationDependencies',
            module: 'src/generation/productionGenerationDependencies.ts',
          },
        ],
      })

      assert.deepEqual(invalid, [
        {
          kind: 'missing-factory-call',
          root: 'src/missingCall.ts',
          factory: 'createGalleryProductionGenerationDependencies',
          module: 'src/generation/productionGenerationDependencies.ts',
        },
        {
          kind: 'missing-factory-import',
          root: 'src/missingImport.ts',
          factory: 'createWorkerProductionGenerationDependencies',
          module: 'src/generation/productionGenerationDependencies.ts',
        },
        {
          kind: 'missing-factory-call',
          root: 'src/wrongFactory.ts',
          factory: 'createWorkerProductionGenerationDependencies',
          module: 'src/generation/productionGenerationDependencies.ts',
        },
      ])
    },
  )
})

test('the actual panel graph excludes generic and compatibility boundaries', async () => {
  const rootDir = path.resolve(import.meta.dirname, '../..')
  const violations = await scanProductionGenerationBoundary({
    rootDir,
    productionRoots: ['src/ui/panels/GenerationPanel.tsx'],
    forbiddenResolvedModules: [
      'src/domain/index.ts',
      'src/persistence/index.ts',
      'src/domain/mapDocumentMigration.ts',
      'src/persistence/generatedMapImporter.ts',
      'src/persistence/mapDocumentParser.ts',
    ],
  })

  assert.deepEqual(violations, [])
})
