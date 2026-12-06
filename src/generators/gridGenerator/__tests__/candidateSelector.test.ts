import { describe, expect, it } from 'vitest'
import type { TTRPGMetrics } from '../../types'
import type { MapJSONV2 } from '../../mapJsonV2'
import { createStrictTestProductionGenerationDependencies } from '../../../testing/productionGenerationDependencies'
import { acceptGeneratedMapV2 } from '../../../persistence/generatedMapV2Acceptance'
import type { ProductionGenerationDependencies } from '../../productionGenerationDependencies'
import {
  deriveGridCandidateSeed,
  generateBestGridMapAsync,
  generateBestGridMap,
  rankGridCandidates,
} from '../candidateSelector'
import type { BestGridMapResult } from '../candidateSelector'
import { generateGridMap } from '../index'

const dependencies = createStrictTestProductionGenerationDependencies('2026-08-03T00:00:00.000Z')

function makeMetrics(overrides: Partial<TTRPGMetrics> = {}): TTRPGMetrics {
  return {
    totalRooms: 0,
    totalConnectors: 0,
    estimatedCombatEncounters: 0,
    estimatedExplorationMinutes: 0,
    keyLocations: 0,
    hiddenAreas: 0,
    playabilityStatus: 'pass',
    connectedRoomPercent: 100,
    criticalReachability: 100,
    isolatedRooms: 0,
    entryBasis: 'none',
    alternateRoutePairCandidateCount: 1,
    alternateRoutePairPercent: 100,
    deadEndRatio: 0,
    junctionCount: 4,
    corridorTurnRatio: 0,
    clusteredJunctionPairs: 0,
    hullUtilizationPercent: 30,
    ambiguousDoorCount: 0,
    doorMetadataMismatchCount: 0,
    facilityStructureStatus: 'pass',
    hullComponentCount: 1,
    structuralVoidCollisionCount: 0,
    silhouetteFitScore: 100,
    pressureStatus: 'pass',
    unresolvedExteriorHatchCount: 0,
    invalidInterlockGroupCount: 0,
    invalidPressureDoorCount: 0,
    playabilityViolationCodes: [],
    aestheticViolationCodes: [],
    ...overrides,
  }
}

function makeMap(seed: string, metrics: Partial<TTRPGMetrics> = {}): MapJSONV2 {
  return {
    version: '2.0.0',
    generatorVersion: '0.1.0',
    documentId: `document-${seed}`,
    units: { kind: 'fixed-point-grid', unitsPerCell: 1024 },
    meta: {
      name: seed,
      archetype: 'ship',
      subtype: 'courier',
      sizeTier: 'md',
      seed,
      generatedAt: '2026-01-01T00:00:00.000Z',
      ttrpgMetrics: makeMetrics(metrics),
      tags: [],
    },
    decks: [{
      id: `deck-${seed}`,
      name: 'Deck 1',
      level: 0,
      facilityAuthorship: { kind: 'envelope-authored' },
      facilityEnvelope: {
        id: `envelope-${seed}`,
        archetype: 'ship',
        geometry: { polygons: [{ outer: [{ x: 0, y: 0 }, { x: 1024, y: 0 }, { x: 1024, y: 1024 }, { x: 0, y: 1024 }] }] },
      },
      structuralVoids: [],
      zonePolygons: [],
      rooms: [],
      doors: [],
      routes: [],
      junctions: [],
      layers: [],
    }],
  }
}

function expectSelectionEvidenceFrozen(result: BestGridMapResult): void {
  expect(Object.isFrozen(result)).toBe(true)
  expect(Object.isFrozen(result.selection)).toBe(true)
  expect(Object.isFrozen(result.selection.summary)).toBe(true)
  expect(Object.isFrozen(result.selection.summary.objectives)).toBe(true)
  expect(Object.isFrozen(result.selection.summary.reasonCodes)).toBe(true)
  expect(Object.isFrozen(result.selection.rankedCandidates)).toBe(true)
  for (const candidate of result.selection.rankedCandidates) {
    expect(Object.isFrozen(candidate)).toBe(true)
    expect(Object.isFrozen(candidate.hardIssues)).toBe(true)
    expect(Object.isFrozen(candidate.warnings)).toBe(true)
    expect(Object.isFrozen(candidate.objectives)).toBe(true)
  }

  const selectedSeed = result.selection.summary.selectedSeed
  const routeClarity = result.selection.summary.objectives.routeClarity
  const rankedLength = result.selection.rankedCandidates.length
  expect(Reflect.set(result.selection.summary, 'selectedSeed', 'mutated')).toBe(false)
  expect(Reflect.set(result.selection.summary.objectives, 'routeClarity', -1)).toBe(false)
  expect(Reflect.deleteProperty(result.selection, 'summary')).toBe(false)
  expect(result.selection.summary.selectedSeed).toBe(selectedSeed)
  expect(result.selection.summary.objectives.routeClarity).toBe(routeClarity)
  expect(result.selection.rankedCandidates).toHaveLength(rankedLength)
}

describe('grid candidate selection', () => {
  it('derives stable unique child seeds without depending on pool size', () => {
    const firstThree = Array.from({ length: 3 }, (_, index) =>
      deriveGridCandidateSeed('master-seed', index)
    )
    const firstEight = Array.from({ length: 8 }, (_, index) =>
      deriveGridCandidateSeed('master-seed', index)
    )

    expect(firstEight.slice(0, 3)).toEqual(firstThree)
    expect(new Set(firstEight).size).toBe(8)
    expect(deriveGridCandidateSeed('master-seed', 2)).toBe(firstThree[2])
  })

  it('always ranks a hard-pass candidate ahead of a rejected candidate', () => {
    const ranked = rankGridCandidates([
      {
        index: 0,
        seed: 'rejected',
        map: makeMap('rejected', {
          connectedRoomPercent: 80,
          isolatedRooms: 1,
        }),
      },
      {
        index: 1,
        seed: 'valid',
        map: makeMap('valid', {
          corridorTurnRatio: 0.3,
          clusteredJunctionPairs: 4,
        }),
      },
    ])

    expect(ranked[0].seed).toBe('valid')
    expect(ranked[0].hardPass).toBe(true)
    expect(ranked[1].hardIssues).toContain('ROOMS_DISCONNECTED')
  })

  it('assigns dominated candidates to a later Pareto front', () => {
    const ranked = rankGridCandidates([
      {
        index: 0,
        seed: 'dominant',
        map: makeMap('dominant'),
      },
      {
        index: 1,
        seed: 'dominated',
        map: makeMap('dominated', {
          corridorTurnRatio: 0.18,
          clusteredJunctionPairs: 3,
          hullUtilizationPercent: 15,
          alternateRoutePairPercent: 0,
          deadEndRatio: 0.8,
          junctionCount: 1,
        }),
      },
    ])

    expect(ranked[0].seed).toBe('dominant')
    expect(ranked[0].paretoRank).toBe(0)
    expect(ranked[1].paretoRank).toBe(1)
  })

  it('uses numeric child index as the final deterministic tie-break', () => {
    const map = makeMap('same')
    const ranked = rankGridCandidates([
      { index: 10, seed: 'candidate-10', map },
      { index: 2, seed: 'candidate-2', map },
    ])

    expect(ranked.map(candidate => candidate.index)).toEqual([2, 10])
  })

  it('rejects direct mutation of ranked records without freezing input candidates', () => {
    const inputs = [
      { index: 0, seed: 'candidate-0', map: makeMap('candidate-0') },
      { index: 1, seed: 'candidate-1', map: makeMap('candidate-1', { corridorTurnRatio: 0.18 }) },
    ]
    const inputSnapshot = structuredClone(inputs)
    const ranked = rankGridCandidates(inputs)
    const returned = ranked[0]
    const originalParetoRank = returned.paretoRank

    expect(Object.isFrozen(returned)).toBe(true)
    expect(Reflect.set(returned, 'paretoRank', originalParetoRank + 1)).toBe(false)
    expect(returned.paretoRank).toBe(originalParetoRank)
    expect(ranked.every(candidate =>
      candidate !== inputs.find(input => input.index === candidate.index)
    )).toBe(true)
    expect(inputs).toEqual(inputSnapshot)
    expect(inputs.every(input => !Object.isFrozen(input))).toBe(true)
    expect(inputs.every(input => !Object.isFrozen(input.map))).toBe(true)
  })

  it('uses a min-aware score to prefer a balanced non-dominated candidate', () => {
    const ranked = rankGridCandidates([
      {
        index: 0,
        seed: 'extreme',
        map: makeMap('extreme', {
          alternateRoutePairPercent: 0,
          deadEndRatio: 1,
          junctionCount: 0,
        }),
      },
      {
        index: 1,
        seed: 'balanced',
        map: makeMap('balanced', {
          corridorTurnRatio: 0.1,
          hullUtilizationPercent: 24,
          alternateRoutePairPercent: 50,
        }),
      },
    ])

    expect(ranked.every(candidate => candidate.paretoRank === 0)).toBe(true)
    expect(ranked[0].seed).toBe('balanced')
    expect(ranked[0].balancedScore).toBeGreaterThan(ranked[1].balancedScore)
  })

  it('preserves more of the room program before rewarding extra routes', () => {
    const complete = makeMap('complete', { corridorTurnRatio: 0.15, alternateRoutePairPercent: 20 })
    const incomplete = makeMap('incomplete')
    // IDs, not the reported room count, establish program retention.
    const room = { id: 'planned-room', ports: [] } as unknown as MapJSONV2['decks'][number]['rooms'][number]
    complete.decks[0].rooms.push(room)
    incomplete.decks[0].rooms.push({ ...room, id: 'unplanned-room' })
    const ranked = rankGridCandidates([
      { index: 0, seed: 'incomplete', map: incomplete, plannedRoomIds: ['planned-room'] },
      { index: 1, seed: 'complete', map: complete, plannedRoomIds: ['planned-room'] },
    ])
    expect(ranked[0].seed).toBe('complete')
    expect(ranked[0].roomProgramCoverage).toBe(1)
    expect(ranked[1].roomProgramCoverage).toBe(0)
    expect(ranked[1].warnings).toContain('INCOMPLETE_ROOM_PROGRAM')
    expect(ranked[0].balancedScore).toBeLessThan(ranked[1].balancedScore)

    complete.meta.ttrpgMetrics.connectedRoomPercent = 50
    expect(rankGridCandidates([
      { index: 0, seed: 'incomplete', map: incomplete, plannedRoomIds: ['planned-room'] },
      { index: 1, seed: 'unsafe', map: complete, plannedRoomIds: ['planned-room'] },
    ])[0].seed).toBe('incomplete')
  })

  it('selects the fullest valid generated outpost program', () => {
    const result = generateBestGridMap({
      seed: 'PROTOTYPE-OUTPOST-20260927', archetype: 'outpost', subtype: 'research',
      sizeTier: 'md', loopiness: 0.5, danger: 0.3,
    }, 3, dependencies)
    expect(result.success, result.error).toBe(true)
    const valid = result.selection.rankedCandidates.filter(candidate => candidate.hardPass)
    expect(valid).toHaveLength(3)
    expect(valid[0].roomProgramCoverage).toBe(Math.max(...valid.map(candidate => candidate.roomProgramCoverage)))
    expect(valid[0].roomProgramCoverage).toBeGreaterThan(0.8)
    expect(result.plannedRoomIds!.length).toBeGreaterThanOrEqual(result.map!.decks[0].rooms.length)
  })

  it('yields and honours cancellation between candidates', async () => {
    const controller = new AbortController()
    const result = await generateBestGridMapAsync({
      seed: 'selector-cancel',
      archetype: 'ship',
      sizeTier: 'xs',
    }, 4, {
      signal: controller.signal,
      onCandidate: completed => {
        if (completed === 1) controller.abort()
      },
    }, dependencies)

    expect(result.success).toBe(false)
    expect(result.error).toBe('CANCELLED')
    expect(result.selection.summary.evaluatedCandidates).toBe(1)
  })
  it('yields after the only candidate before finalizing', async () => {
    const controller = new AbortController()
    const abortTask = new Promise<void>(resolve => {
      setTimeout(() => {
        controller.abort()
        resolve()
      }, 0)
    })

    const resultTask = generateBestGridMapAsync({
      seed: 'selector-single-candidate-cancel',
      archetype: 'ship',
      sizeTier: 'xs',
    }, 1, {
      signal: controller.signal,
    }, dependencies)

    const [result] = await Promise.all([resultTask, abortTask])

    expect(result.success).toBe(false)
    expect(result.error).toBe('CANCELLED')
    expect(result.selection.summary.evaluatedCandidates).toBe(1)
  })


  it('rejects fallback entry and non-finite quality metrics', () => {
    const ranked = rankGridCandidates([
      {
        index: 0,
        seed: 'fallback',
        map: makeMap('fallback', {
          totalRooms: 2,
          entryBasis: 'fallback-first-room',
        }),
      },
      {
        index: 1,
        seed: 'nan',
        map: makeMap('nan', {
          corridorTurnRatio: Number.NaN,
        }),
      },
    ])

    expect(ranked.find(candidate => candidate.seed === 'fallback')?.hardIssues)
      .toContain('FALLBACK_ENTRY')
    expect(ranked.find(candidate => candidate.seed === 'nan')?.hardIssues)
      .toContain('NON_FINITE_OBJECTIVE')
  })

  it('hard-rejects facility collisions and invalid pressure topology', () => {
    const ranked = rankGridCandidates([{
      index: 0,
      seed: 'unsafe',
      map: makeMap('unsafe', {
        facilityStructureStatus: 'error',
        structuralVoidCollisionCount: 2,
        pressureStatus: 'error',
        invalidPressureDoorCount: 1,
      }),
    }])

    expect(ranked[0].hardIssues).toEqual(expect.arrayContaining([
      'FACILITY_STRUCTURE_ERROR',
      'STRUCTURAL_VOID_COLLISION',
      'PRESSURE_TOPOLOGY_ERROR',
    ]))
  })

  it('selects reproducibly and keeps the exact selected child seed', () => {
    const options = {
      seed: 'selector-integration',
      archetype: 'ship' as const,
      subtype: 'courier',
      sizeTier: 'xs' as const,
      loopiness: 0.5,
    }
    const first = generateBestGridMap(options, 3, dependencies)
    const second = generateBestGridMap(options, 3, dependencies)

    expect(
      first.success,
      `${first.error}\n${JSON.stringify(first.selection.summary, null, 2)}`
    ).toBe(true)
    expect(second.success).toBe(true)
    expect(first.selection.summary).toEqual(second.selection.summary)
    expect(first.map?.meta.seed).toBe(first.selection.summary.selectedSeed)
    expect(first.map?.meta.candidateSelection).toEqual(first.selection.summary)

    const exact = generateGridMap({
      ...options,
      seed: first.selection.summary.selectedSeed,
    }, dependencies)
    expect(exact.success).toBe(true)
    expect(exact.map?.decks).toEqual(first.map?.decks)
  })

  it('returns detached deeply frozen evidence for a successful selection', () => {
    const candidatePayloads: Readonly<MapJSONV2>[] = []
    let finalizedPayload: Readonly<MapJSONV2> | undefined
    const injected: ProductionGenerationDependencies = {
      generatedAt: dependencies.generatedAt,
      candidateAcceptance: map => {
        const accepted = acceptGeneratedMapV2(map)
        if (!accepted.success) {
          return { success: false, diagnostics: accepted.diagnostics.map(item => item.message) }
        }
        if (map.meta.candidateSelection) finalizedPayload = accepted.accepted.payload
        else candidatePayloads.push(accepted.accepted.payload)
        return { success: true, payload: accepted.accepted.payload }
      },
    }

    const result = generateBestGridMap({
      seed: 'selector-integration', archetype: 'ship', subtype: 'courier', sizeTier: 'xs', loopiness: 0.5,
    }, 2, injected)

    expect(result.success).toBe(true)
    expect(result.map).toBe(finalizedPayload)
    expect(result.selection.rankedCandidates.map(candidate => candidate.map))
      .toEqual(expect.arrayContaining(candidatePayloads))
    expect(result.selection.rankedCandidates.every(candidate =>
      candidatePayloads.some(payload => payload === candidate.map))).toBe(true)
    expect(result.map?.meta.candidateSelection).not.toBe(result.selection.summary)
    expect(result.map?.meta.candidateSelection).toEqual(result.selection.summary)
    expectSelectionEvidenceFrozen(result)
  })

  it('returns detached deeply frozen evidence when every candidate is rejected', () => {
    const rejectedDependencies: ProductionGenerationDependencies = {
      generatedAt: dependencies.generatedAt,
      candidateAcceptance: () => ({ success: false, diagnostics: ['injected rejection'] }),
    }

    const result = generateBestGridMap({
      seed: 'selector-immutable-rejected', archetype: 'ship', subtype: 'courier', sizeTier: 'xs', loopiness: 0.5,
    }, 2, rejectedDependencies)

    expect(result.success).toBe(false)
    expect(result.error).toContain('NO_VALID_CANDIDATE')
    expect(result.selection.rankedCandidates.every(candidate =>
      candidate.hardIssues.includes('V2_ACCEPTANCE_FAILED'))).toBe(true)
    expectSelectionEvidenceFrozen(result)
  })

  it('returns detached deeply frozen evidence when selection is cancelled', async () => {
    const controller = new AbortController()
    const result = await generateBestGridMapAsync({
      seed: 'selector-immutable-cancelled', archetype: 'ship', subtype: 'courier', sizeTier: 'xs', loopiness: 0.5,
    }, 2, {
      signal: controller.signal,
      onCandidate: () => controller.abort(),
    }, dependencies)

    expect(result.success).toBe(false)
    expect(result.error).toBe('CANCELLED')
    expectSelectionEvidenceFrozen(result)
  })

  it('accepts candidates in generation order and accepts one fresh finalized winner last', () => {
    const acceptedSeeds: string[] = []
    const injected: ProductionGenerationDependencies = {
      generatedAt: dependencies.generatedAt,
      candidateAcceptance: map => {
        acceptedSeeds.push(`${map.meta.seed}:${map.meta.candidateSelection ? 'final' : 'candidate'}`)
        const accepted = acceptGeneratedMapV2(map)
        return accepted.success
          ? { success: true, payload: accepted.accepted.payload }
          : { success: false, diagnostics: accepted.diagnostics.map(item => item.message) }
      },
    }

    const result = generateBestGridMap({
      seed: 'selector-integration', archetype: 'ship', subtype: 'courier', sizeTier: 'xs', loopiness: 0.5,
    }, 3, injected)

    expect(result.success).toBe(true)
    expect(acceptedSeeds).toEqual([
      `${deriveGridCandidateSeed('selector-integration', 0)}:candidate`,
      `${deriveGridCandidateSeed('selector-integration', 1)}:candidate`,
      `${deriveGridCandidateSeed('selector-integration', 2)}:candidate`,
      `${result.selection.summary.selectedSeed}:final`,
    ])
  })

  it('continues after an invalid earlier candidate and classifies its V2 rejection', () => {
    let candidateOrdinal = 0
    const injected: ProductionGenerationDependencies = {
      generatedAt: dependencies.generatedAt,
      candidateAcceptance: map => {
        if (!map.meta.candidateSelection && candidateOrdinal++ === 0) {
          return { success: false, diagnostics: ['injected invalid candidate'] }
        }
        const accepted = acceptGeneratedMapV2(map)
        return accepted.success
          ? { success: true, payload: accepted.accepted.payload }
          : { success: false, diagnostics: accepted.diagnostics.map(item => item.message) }
      },
    }

    const result = generateBestGridMap({
      seed: 'selector-integration', archetype: 'ship', subtype: 'courier', sizeTier: 'xs', loopiness: 0.5,
    }, 3, injected)

    expect(result.success).toBe(true)
    expect(result.selection.rankedCandidates.find(candidate => candidate.index === 0)?.hardIssues)
      .toContain('V2_ACCEPTANCE_FAILED')
    expect(result.selection.summary.evaluatedCandidates).toBe(3)
  })

  it('ranks and finalizes only the payload returned by candidate acceptance', () => {
    const acceptedNames: string[] = []
    let finalSourceMutation = false
    const injected: ProductionGenerationDependencies = {
      generatedAt: dependencies.generatedAt,
      candidateAcceptance: map => {
        const accepted = acceptGeneratedMapV2(map)
        if (!accepted.success) {
          return { success: false, diagnostics: accepted.diagnostics.map(item => item.message) }
        }
        acceptedNames.push(accepted.accepted.payload.meta.name)
        if (map.meta.candidateSelection) {
          finalSourceMutation = Reflect.set(map.meta, 'name', 'mutated-unaccepted-source')
        }
        return { success: true, payload: accepted.accepted.payload }
      },
    }

    const result = generateBestGridMap({
      seed: 'selector-integration', archetype: 'ship', subtype: 'courier', sizeTier: 'xs', loopiness: 0.5,
    }, 3, injected)

    expect(result.success).toBe(true)
    expect(finalSourceMutation).toBe(true)
    expect(result.map?.meta.name).not.toBe('mutated-unaccepted-source')
    expect(result.map?.meta.name).toBe(acceptedNames.at(-1))
    expect(Object.isFrozen(result.map)).toBe(true)
  })

  it('ranks and finalizes detached payloads after individual candidate sources mutate', () => {
    const detachedCandidateNames = new Map<string, string>()
    let mutatedCandidates = 0
    const injected: ProductionGenerationDependencies = {
      generatedAt: dependencies.generatedAt,
      candidateAcceptance: map => {
        const accepted = acceptGeneratedMapV2(map)
        if (!accepted.success) {
          return { success: false, diagnostics: accepted.diagnostics.map(item => item.message) }
        }
        if (!map.meta.candidateSelection) {
          detachedCandidateNames.set(map.meta.seed, accepted.accepted.payload.meta.name)
          Reflect.set(map.meta, 'name', `mutated-source-${mutatedCandidates}`)
          Reflect.set(map.meta.ttrpgMetrics, 'connectedRoomPercent', 0)
          mutatedCandidates += 1
        }
        return { success: true, payload: accepted.accepted.payload }
      },
    }

    const result = generateBestGridMap({
      seed: 'selector-integration', archetype: 'ship', subtype: 'courier', sizeTier: 'xs', loopiness: 0.5,
    }, 3, injected)

    expect(mutatedCandidates).toBe(3)
    expect(result.success).toBe(true)
    expect(result.selection.rankedCandidates.every(candidate =>
      candidate.map?.meta.name === detachedCandidateNames.get(candidate.seed))).toBe(true)
    expect(result.selection.rankedCandidates.every(candidate =>
      candidate.map?.meta.ttrpgMetrics?.connectedRoomPercent !== 0)).toBe(true)
    expect(result.map?.meta.name).toBe(detachedCandidateNames.get(result.selection.summary.selectedSeed))
    expect(result.map?.meta.name).not.toContain('mutated-source-')
  })

  it('rejects a fresh finalized winner rejected by acceptance', () => {
    const injected: ProductionGenerationDependencies = {
      generatedAt: dependencies.generatedAt,
      candidateAcceptance: map => {
        if (map.meta.candidateSelection) {
          return { success: false, diagnostics: ['injected final rejection'] }
        }
        const accepted = acceptGeneratedMapV2(map)
        return accepted.success
          ? { success: true, payload: accepted.accepted.payload }
          : { success: false, diagnostics: accepted.diagnostics.map(item => item.message) }
      },
    }

    const result = generateBestGridMap({
      seed: 'selector-integration', archetype: 'ship', subtype: 'courier', sizeTier: 'xs', loopiness: 0.5,
    }, 3, injected)

    expect(result.success).toBe(false)
    expect(result.error).toContain('V2_ACCEPTANCE_FAILED: injected final rejection')
    expect(result.map).toBeUndefined()
  })

  it('treats aggregate playability error as advisory while retaining explicit hard gates', () => {
    const advisory = rankGridCandidates([{
      index: 0,
      seed: 'advisory',
      map: makeMap('advisory', {
        playabilityStatus: 'error',
        playabilityViolationCodes: ['ADVISORY_ONLY'],
      }),
    }])[0]
    const hardFailure = rankGridCandidates([{
      index: 0,
      seed: 'hard-failure',
      map: makeMap('hard-failure', {
        playabilityStatus: 'error',
        connectedRoomPercent: 80,
        isolatedRooms: 1,
      }),
    }])[0]

    expect(advisory.hardPass).toBe(true)
    expect(advisory.warnings).toContain('ADVISORY_ONLY')
    expect(hardFailure.hardIssues).toEqual(expect.arrayContaining([
      'ROOMS_DISCONNECTED',
      'ISOLATED_ROOMS',
    ]))
  })
})
