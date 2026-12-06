import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import type { CandidateAcceptanceSession } from '../../persistence/generatedMapV2Acceptance'
import {
  createGalleryProductionGenerationDependencies,
  createWorkerProductionGenerationDependencies,
} from '../productionGenerationDependencies'

describe('production generation dependency factories', () => {
  const accept = (() => ({ success: false as const, diagnostics: ['unused'] }))
  const session = { accept, resolve: () => { throw new Error('unused') } } as CandidateAcceptanceSession
  const generatedAt = () => '2026-08-11T00:00:00.000Z'

  it.each([
    ['worker', createWorkerProductionGenerationDependencies],
    ['gallery', createGalleryProductionGenerationDependencies],
  ] as const)('preserves exact acceptance and time identities for %s provenance', (_name, create) => {
    const dependencies = create(session, generatedAt)

    expect(dependencies).toEqual({ candidateAcceptance: accept, generatedAt })
    expect(dependencies.candidateAcceptance).toBe(session.accept)
    expect(dependencies.generatedAt).toBe(generatedAt)
  })

  it('keeps distinct named worker and gallery provenance', () => {
    expect(createWorkerProductionGenerationDependencies.name)
      .toBe('createWorkerProductionGenerationDependencies')
    expect(createGalleryProductionGenerationDependencies.name)
      .toBe('createGalleryProductionGenerationDependencies')
  })

  it('depends only on the dedicated acceptance and generation dependency contracts', () => {
    const source = readFileSync(new URL('../productionGenerationDependencies.ts', import.meta.url), 'utf8')

    expect(source).toMatch(/CandidateAcceptanceSession.*\.\.\/persistence\/generatedMapV2Acceptance/)
    expect(source).toMatch(/ProductionGenerationDependencies.*\.\.\/generators\/productionGenerationDependencies/)
    expect(source).not.toMatch(/from ['"]\.\.\/persistence['"]|generatedMapImporter|generatedMapV3Importer/)
  })
})
