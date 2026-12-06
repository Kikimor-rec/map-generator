import { describe, expect, it } from 'vitest'

import type { MapDocumentV3 } from '../../domain/mapDocumentV3'
import type { MapJSONV2 } from '../mapJsonV2'
import {
  createCandidateAcceptanceSession,
  type CandidateAcceptanceSession,
} from '../../persistence/generatedMapV2Acceptance'
import {
  generateMap,
  type GenerationResult,
  type GeneratorOptions,
} from '../generator'
import { deriveGridCandidateSeed } from '../gridGenerator/candidateSelector'
import { generateGridMaterialization } from '../gridGenerator/occupancyMaterialization'
import type { GridMaterializationSnapshot } from '../gridGenerator/occupancyMaterialization'
import { writeGridMapJsonV2 } from '../gridGenerator/mapJsonV2Writer'
import {
  CorpusCandidateMaterializationRegistry,
  GENERATION_CORPUS,
  GENERATION_HISTORICAL_INPUTS,
  formatCorpusApprovalEvidence,
  normalizeGeneratedMapV2ForCorpus,
  normalizeImportedV3ForCorpus,
  projectGeneratedSemanticsForCorpus,
  runGenerationCorpusCase,
  runProductionCorpusV2Parity,
  runV2AndV1ParityForSelectedMaterialization,
} from '../../testing/generationCorpus'
import { createStrictTestProductionGenerationDependencies } from '../../testing/productionGenerationDependencies'

const ALL_GENERATION_FIXTURES = [
  ...GENERATION_CORPUS,
  ...GENERATION_HISTORICAL_INPUTS,
] as const

describe('generation corpus fixture provenance', () => {
  it.each(ALL_GENERATION_FIXTURES)('$id records the complete effective request', fixture => {
    expect(fixture.request).toEqual(expect.objectContaining({
      seed: expect.any(String),
      archetype: expect.any(String),
      subtype: expect.any(String),
      sizeTier: expect.any(String),
      loopiness: expect.any(Number),
      danger: expect.any(Number),
      qualityProfile: expect.stringMatching(/^(draft|standard|polish)$/),
    }))
  })
})

describe('production corpus profiles', () => {
  it.each(GENERATION_CORPUS)('$id uses the standard profile', fixture => {
    expect(fixture.request.qualityProfile).toBe('standard')
  })
})

describe('production corpus V2/V1 same-materialization parity', () => {
  it.each(GENERATION_CORPUS)('$id preserves exact generated semantics', fixture => {
    const evidence = runProductionCorpusV2Parity(fixture)

    expect(evidence.parity).toBe(true)
    expect(evidence.v2).toEqual(evidence.v1)
    expect(evidence.pins).toEqual(fixture.v2Expected)
  })
})
describe.each(GENERATION_CORPUS)('$id', fixture => {
  it('matches the frozen summary and remains deterministic', () => {
    const first = runGenerationCorpusCase(fixture)
    const second = runGenerationCorpusCase(fixture)

    expect(first).toEqual(fixture.expected)
    expect(second).toEqual(fixture.expected)
    expect(first.roomCount).toBeGreaterThan(0)
    expect(first.connectorCount).toBeGreaterThan(0)
    expect(first.doorCount).toBeGreaterThan(0)
    expect(first.candidateCount).toBe(4)
    expect(first.selectedCandidateIndex).toBeGreaterThanOrEqual(0)
    expect(first.playabilityStatus).toMatch(/^(pass|warning)$/)
    expect(first.facilityStructureStatus).toMatch(/^(pass|warning)$/)
    expect(first.pressureStatus).toMatch(/^(pass|warning)$/)
  })

})

describe.each(GENERATION_HISTORICAL_INPUTS)('$id historical input smoke', fixture => {
  it(fixture.coverage, () => {
    const summary = runGenerationCorpusCase(fixture)

    expect(summary).toEqual(fixture.expected)
    expect(summary.roomCount).toBeGreaterThan(0)
    expect(summary.connectorCount).toBeGreaterThan(0)
    expect(summary.playabilityStatus).toMatch(/^(pass|warning)$/)
    expect(summary.facilityStructureStatus).toMatch(/^(pass|warning)$/)
    expect(summary.pressureStatus).toMatch(/^(pass|warning)$/)
  })
})

describe('generation corpus failures', () => {
  const fixture = GENERATION_CORPUS[0]

  it('carries structured case and generator issue data', () => {
    const issue = {
      severity: 'error' as const,
      stage: 'layout',
      message: 'fixture exploded',
      roomId: 'room-7',
    }
    const failGeneration = (): GenerationResult => ({
      success: false,
      issues: [issue],
      timing: {
        total: 1,
        roomProgram: 0,
        topology: 0,
        layout: 1,
        validation: 0,
      },
    })

    let caught: unknown
    try {
      runGenerationCorpusCase(fixture, failGeneration)
    } catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(Error)
    expect(caught).toMatchObject({
      caseId: fixture.id,
      issues: [issue],
    })
    expect(JSON.parse(JSON.stringify(caught))).toEqual({
      caseId: fixture.id,
      issues: [issue],
    })
  })

  it.each([
    'playabilityStatus',
    'facilityStructureStatus',
    'pressureStatus',
  ] as const)('rejects a missing %s', statusKey => {
    const omitStatus = (options: GeneratorOptions): GenerationResult => {
      const result = generateMap(
        options,
        createStrictTestProductionGenerationDependencies('2026-08-03T00:00:00.000Z'),
      )
      if (!result.map) return result
      const mutable = JSON.parse(JSON.stringify(result)) as GenerationResult
      delete (mutable.map!.meta.ttrpgMetrics as Record<string, unknown>)[statusKey]
      return mutable
    }

    let caught: unknown
    try {
      runGenerationCorpusCase(fixture, omitStatus)
    } catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(Error)
    expect(caught).toMatchObject({
      caseId: fixture.id,
      issues: [{
        severity: 'error',
        stage: 'corpus',
        message: `Missing semantic validator status: ${statusKey}`,
      }],
    })
  })
})

describe('MapJSON V2 corpus projections and approval evidence', () => {
  it('normalizes only generated and imported provenance time', () => {
    const { payload, document } = acceptedCorpusCandidate('task8-1', 1)

    expect(normalizeGeneratedMapV2ForCorpus(payload)).toEqual({
      ...jsonCopy(payload),
      meta: {
        ...jsonCopy(payload.meta),
        generatedAt: '<generated-at>',
      },
    })
    expect(normalizeImportedV3ForCorpus(document)).toEqual({
      ...jsonCopy(document),
      provenance: {
        ...jsonCopy(document.provenance),
        generatedAt: '<generated-at>',
      },
    })
    expect(payload.meta.generatedAt).toBe(CORPUS_GENERATED_AT)
    expect(document.provenance.generatedAt).toBe(CORPUS_GENERATED_AT)
  })

  it('projects exact generated semantics with canonical ordinal references', () => {
    const { payload, document } = acceptedCorpusCandidate('task8-1', 1)

    const projected = projectGeneratedSemanticsForCorpus({ payload, document }) as {
      archetype: string
      decks: Array<Record<string, unknown> & {
        rooms: Array<Record<string, unknown>>
        ports: Array<Record<string, unknown>>
        routes: Array<Record<string, unknown>>
        junctions: Array<Record<string, unknown>>
        doors: Array<Record<string, unknown>>
        pressure: Record<string, unknown>
      }>
      metrics: unknown
      candidateSelection: unknown
    }

    expect(Object.keys(projected)).toEqual([
      'archetype', 'decks', 'metrics', 'candidateSelection',
    ])
    expect(Object.keys(projected.decks[0])).toEqual([
      'envelope', 'structuralVoids', 'rooms', 'ports', 'routes',
      'junctions', 'doors', 'pressure',
    ])
    expect(Object.keys(projected.decks[0].rooms[0])).toEqual([
      'type', 'name', 'geometry', 'exterior', 'tags', 'circulationRole',
      'pressureCompartment',
    ])
    expect(Object.keys(projected.decks[0].ports[0])).toEqual([
      'room', 'side', 'offset', 'mode', 'routes', 'door',
    ])
    expect(Object.keys(projected.decks[0].routes[0])).toEqual([
      'kind', 'width', 'clearance', 'startAnchor', 'endAnchor', 'path',
      'linkedRoutes',
    ])
    expect(Object.keys(projected.decks[0].routes[0].path as object)).toEqual([
      'points', 'segments',
    ])
    const routeAnchors = projected.decks[0].routes.flatMap(route => [
      route.startAnchor as Record<string, unknown> & { kind: string },
      route.endAnchor as Record<string, unknown> & { kind: string },
    ])
    expect(new Set(routeAnchors.map(anchor => anchor.kind))).toEqual(new Set([
      'roomPort', 'junction', 'corridorPoint',
    ]))
    for (const anchor of routeAnchors) {
      expect(Object.keys(anchor)).toEqual(
        anchor.kind === 'roomPort'
          ? ['kind', 'room', 'port']
          : anchor.kind === 'junction'
            ? ['kind', 'junction']
            : ['kind', 'route', 'segment', 'offset'],
      )
    }
    const firstPath = projected.decks[0].routes[0].path as {
      points: Array<Record<string, unknown>>
      segments: string[]
    }
    expect(Object.keys(firstPath.points[0])).toEqual(['position'])
    expect(firstPath.segments.every(token => /^segment:\d+:\d+$/.test(token))).toBe(true)
    expect(Object.keys(projected.decks[0].junctions[0])).toEqual([
      'kind', 'position', 'routes',
    ])
    expect(Object.keys(projected.decks[0].doors[0])).toEqual([
      'room', 'port', 'semantic', 'routes', 'pressureBoundary',
      'pressureRole', 'interlock', 'fromCompartment', 'toCompartment',
      'exterior', 'exteriorHatch',
    ])
    expect(Object.keys(projected.decks[0].pressure)).toEqual([
      'outsideCompartment', 'externalEnvironment', 'compartments', 'interlocks',
    ])
    const pressure = projected.decks[0].pressure as {
      compartments: Array<Record<string, unknown>>
      interlocks: Array<Record<string, unknown>>
    }
    expect(Object.keys(pressure.compartments[0])).toEqual([
      'label', 'kind', 'nominalState', 'rooms',
    ])
    expect(Object.keys(pressure.interlocks[0])).toEqual([
      'chamberRoom', 'innerDoors', 'outerDoor',
    ])
    expect(projected.metrics).toEqual(payload.meta.ttrpgMetrics)
    expect(projected.candidateSelection).toEqual({
      selectedSeed: payload.meta.candidateSelection?.selectedSeed,
      selectedIndex: payload.meta.candidateSelection?.selectedIndex,
      objectives: payload.meta.candidateSelection?.objectives,
      reasonCodes: payload.meta.candidateSelection?.reasonCodes,
    })

    const serialized = JSON.stringify(projected)
    expect(serialized).toMatch(/room:\d+/)
    expect(serialized).toMatch(/port:\d+/)
    expect(serialized).toMatch(/route:\d+/)
    expect(serialized).toMatch(/segment:\d+:\d+/)
    expect(serialized).toMatch(/door:\d+/)
    expect(serialized).toMatch(/compartment:\d+/)
    expect(serialized).toMatch(/interlock:\d+/)
    expect(serialized).toMatch(/junction:\d+/)
    expect(projected.decks[0].routes.some(route =>
      JSON.stringify(route.startAnchor).match(/room:\d+|route:\d+|junction:\d+/)
    )).toBe(true)
    expect(serialized).not.toContain(payload.documentId)
    expect(serialized).not.toContain(payload.decks[0].rooms[0].id)
    expect(serialized).not.toContain(payload.decks[0].routes[0].id)
    expect(serialized).not.toContain(payload.decks[0].layers[0].id)
    expect(serialized).not.toContain(payload.generatorVersion)
    expect(serialized).not.toContain(CORPUS_GENERATED_AT)
  })

  it('matches an independently derived exact semantic projection for every reference kind', () => {
    const fixture = exactProjectionFixture()

    expect(projectGeneratedSemanticsForCorpus(fixture)).toEqual({
      archetype: 'ship',
      decks: [{
        envelope: {
          polygons: [{
            outer: [
              { x: 0, y: 0 },
              { x: 40, y: 0 },
              { x: 40, y: 20 },
              { x: 0, y: 20 },
            ],
            holes: [],
          }],
        },
        structuralVoids: [],
        rooms: [{
          type: 'airlock',
          name: 'Alpha',
          geometry: { kind: 'rect', x: 0, y: 0, width: 10, height: 10 },
          exterior: false,
          tags: ['critical'],
          circulationRole: 'entry',
          pressureCompartment: 'compartment:1',
        }],
        ports: [{
          room: 'room:0',
          side: 'east',
          offset: 0.5,
          mode: 'fixed',
          routes: ['route:0'],
          door: 'door:0',
        }],
        routes: [
          {
            kind: 'corridor',
            width: 4,
            clearance: 1,
            startAnchor: { kind: 'roomPort', room: 'room:0', port: 'port:0' },
            endAnchor: { kind: 'door', room: 'room:0', door: 'door:0' },
            path: {
              points: [
                { position: { x: 0, y: 5 } },
                { position: { x: 5, y: 5 } },
                { position: { x: 10, y: 5 } },
              ],
              segments: ['segment:0:0', 'segment:0:1'],
            },
            linkedRoutes: ['route:1'],
          },
          {
            kind: 'corridor',
            width: 4,
            clearance: 1,
            startAnchor: {
              kind: 'corridorPoint',
              route: 'route:0',
              segment: 'segment:0:1',
              offset: 1,
            },
            endAnchor: { kind: 'junction', junction: 'junction:0' },
            path: {
              points: [
                { position: { x: 10, y: 5 } },
                { position: { x: 20, y: 5 } },
              ],
              segments: ['segment:1:0'],
            },
            linkedRoutes: ['route:0'],
          },
          {
            kind: 'corridor',
            width: 4,
            clearance: 1,
            startAnchor: { kind: 'junction', junction: 'junction:0' },
            endAnchor: { kind: 'free', position: { x: 30, y: 5 } },
            path: {
              points: [
                { position: { x: 20, y: 5 } },
                { position: { x: 30, y: 5 } },
              ],
              segments: ['segment:2:0'],
            },
            linkedRoutes: [],
          },
        ],
        junctions: [{
          kind: 'T',
          position: { x: 20, y: 5 },
          routes: ['route:1', 'route:2'],
        }],
        doors: [{
          room: 'room:0',
          port: 'port:0',
          semantic: 'airlock',
          routes: ['route:0'],
          pressureBoundary: true,
          pressureRole: 'inner-hatch',
          interlock: 'interlock:0',
          fromCompartment: 'compartment:1',
          toCompartment: 'compartment:0',
          exterior: false,
          exteriorHatch: true,
        }],
        pressure: {
          outsideCompartment: 'compartment:0',
          externalEnvironment: 'vacuum',
          compartments: [
            {
              label: 'Outside',
              kind: 'exterior',
              nominalState: 'vacuum',
              rooms: [],
            },
            {
              label: 'Inside',
              kind: 'pressurized',
              nominalState: 'pressurized',
              rooms: ['room:0'],
            },
          ],
          interlocks: [{
            chamberRoom: 'room:0',
            innerDoors: ['door:0'],
            outerDoor: 'door:0',
          }],
        },
      }],
      metrics: {
        totalRooms: 1,
        totalConnectors: 3,
        estimatedCombatEncounters: 0,
        estimatedExplorationMinutes: 1,
        keyLocations: 1,
        hiddenAreas: 0,
      },
      candidateSelection: {
        selectedSeed: 'exact-seed',
        selectedIndex: 2,
        objectives: { routeClarity: 0.1, hullUseFit: 0.2, ttrpgChoice: 0.3 },
        reasonCodes: ['EXACT_FIXTURE'],
      },
    })
  })

  it('sorts canonical ordinal references by kind and numeric ordinal', () => {
    const { payload, document } = acceptedCorpusCandidate('task8-1', 1)
    const projected = projectGeneratedSemanticsForCorpus({ payload, document }) as {
      decks: Array<{
        ports: Array<{ routes: string[] }>
        junctions: Array<{ routes: string[] }>
      }>
    }
    const referenced = [
      ...projected.decks[0].ports.flatMap(port => port.routes),
      ...projected.decks[0].junctions.flatMap(junction => junction.routes),
    ]
    const withDoubleDigits = referenced.filter(token => Number(token.split(':')[1]) >= 10)
    expect(withDoubleDigits.length).toBeGreaterThan(0)
    for (const tokens of [
      ...projected.decks[0].ports.map(port => port.routes),
      ...projected.decks[0].junctions.map(junction => junction.routes),
    ]) {
      expect(tokens).toEqual([...tokens].sort(compareCanonicalTokens))
    }
  })

  it('keeps corridor-point segment identity stable when the target route is reversed', () => {
    const { payload, document } = acceptedCorpusCandidate('fix-parity-0', 1)
    const baseline = projectGeneratedSemanticsForCorpus({ payload, document })
    const reversed = jsonCopy(document) as unknown as MutableDocument
    const target = reversed.decks[0].routes.find(route =>
      route.startAnchor.kind === 'corridorPoint' || route.endAnchor.kind === 'corridorPoint'
    )!
    target.path.points.reverse()
    target.path.segmentIds.reverse()
    const startAnchor = target.startAnchor
    target.startAnchor = target.endAnchor
    target.endAnchor = startAnchor
    for (const route of reversed.decks[0].routes) {
      for (const anchor of [route.startAnchor, route.endAnchor]) {
        if (anchor.kind === 'corridorPoint' && anchor.corridorId === target.id) {
          anchor.offset = 1 - Number(anchor.offset)
        }
      }
    }

    expect(projectGeneratedSemanticsForCorpus({
      payload,
      document: reversed as unknown as MapDocumentV3,
    })).toEqual(baseline)
  })

  it('uses a full semantic tie-break and rejects unresolved ordering ambiguity', () => {
    const { payload, document } = acceptedCorpusCandidate('task8-1', 0)
    const baseRoom = document.decks[0].rooms[0]
    const withoutTopology = jsonCopy(document) as unknown as MutableDocument
    withoutTopology.decks[0].rooms = [
      {
        ...jsonCopy(baseRoom), id: 'room-z', ports: [], tags: ['zeta'],
        pressureCompartmentId: undefined,
      },
      {
        ...jsonCopy(baseRoom), id: 'room-a', ports: [], tags: ['alpha'],
        pressureCompartmentId: undefined,
      },
    ]
    withoutTopology.decks[0].routes = []
    withoutTopology.decks[0].doors = []
    withoutTopology.decks[0].junctions = []
    withoutTopology.decks[0].pressure = undefined

    const ordered = projectGeneratedSemanticsForCorpus({
      payload,
      document: withoutTopology as unknown as MapDocumentV3,
    }) as { decks: Array<{ rooms: Array<{ tags: string[] }> }> }
    expect(ordered.decks[0].rooms.map(room => room.tags)).toEqual([
      ['alpha'], ['zeta'],
    ])

    withoutTopology.decks[0].rooms[1] = {
      ...withoutTopology.decks[0].rooms[0],
      id: 'room-other-id',
    }
    expect(() => projectGeneratedSemanticsForCorpus({
      payload,
      document: withoutTopology as unknown as MapDocumentV3,
    })).toThrow('Corpus semantic ordering is ambiguous for room on deck 0')
  })

  it('formats explicit reviewed pin evidence with classified mismatch reasons', () => {
    expect(formatCorpusApprovalEvidence({
      caseId: 'ship-courier-xs',
      expected: {
        selectedIndex: 1,
        transportHash: '11111111',
        importedHash: '22222222',
        semanticHash: '33333333',
      },
      actual: {
        selectedIndex: 2,
        transportHash: 'aaaaaaaa',
        importedHash: '22222222',
        semanticHash: 'bbbbbbbb',
      },
    })).toBe([
      'Corpus pin approval evidence: ship-courier-xs',
      'selectedIndex: 1 -> 2',
      'transportHash: aaaaaaaa',
      'importedHash: 22222222',
      'semanticHash: bbbbbbbb',
      'reasons: selected-materialization-change, transport-change, semantic-change',
      'approval: inspect normalized diff, then enter these exact literals in fixture source',
    ].join('\n'))

    expect(() => formatCorpusApprovalEvidence({
      caseId: 'bad-hash',
      expected: {
        selectedIndex: 0,
        transportHash: '11111111',
        importedHash: '22222222',
        semanticHash: '33333333',
      },
      actual: {
        selectedIndex: 0,
        transportHash: '*',
        importedHash: '22222222',
        semanticHash: '33333333',
      },
    })).toThrow('Corpus approval hashes must be exact lowercase eight-hex literals')

    expect(() => formatCorpusApprovalEvidence({
      caseId: 'wildcard-pin',
      expected: {
        selectedIndex: 0,
        transportHash: '*',
        importedHash: '22222222',
        semanticHash: '33333333',
      },
      actual: {
        selectedIndex: 0,
        transportHash: '11111111',
        importedHash: '22222222',
        semanticHash: '33333333',
      },
    })).toThrow('Corpus approval hashes must be exact lowercase eight-hex literals')
  })
})

describe('same-selected-materialization V2/V1 corpus parity', () => {
  it('requires true parity for the exact selected accepted pair and materialization', () => {
    const registry = new CorpusCandidateMaterializationRegistry()
    const selected = acceptedCorpusCandidate('strict-parity-2', 0)
    registry.record(selected.payload, selected.snapshot)

    const evidence = runV2AndV1ParityForSelectedMaterialization({
      payload: selected.payload,
      selectedSeed: selected.payload.meta.candidateSelection!.selectedSeed,
      registry,
      session: selected.session,
    })

    expect(evidence.parity).toBe(true)
    expect(evidence.v2).toEqual(evidence.v1)
    expect(evidence.selectedSeed).toBe(selected.snapshot.geometry.request.seed)
    expect(() => registry.resolve(
      jsonCopy(selected.payload) as MapJSONV2,
      selected.payload.meta.candidateSelection!.selectedSeed,
    )).toThrow('Corpus candidate payload identity was not recorded')
    expect(() => registry.resolve(
      selected.payload,
      'wrong-selected-seed',
    )).toThrow('Corpus candidate selected seed does not match its materialization snapshot')
    expect(() => registry.record(
      selected.payload,
      jsonCopy(selected.snapshot) as GridMaterializationSnapshot,
    )).toThrow('Corpus candidate payload identity is already recorded')
  })

  it('rejects a payload that is not owned by the supplied acceptance session', () => {
    const selected = acceptedCorpusCandidate('fix-parity-0', 1)
    const other = acceptedCorpusCandidate('task8-1', 0)
    const registry = new CorpusCandidateMaterializationRegistry()
    registry.record(selected.payload, selected.snapshot)

    expect(() => runV2AndV1ParityForSelectedMaterialization({
      payload: selected.payload,
      selectedSeed: selected.payload.meta.candidateSelection!.selectedSeed,
      registry,
      session: other.session,
    })).toThrow('Candidate payload was not accepted by this session')
  })
})

const CORPUS_GENERATED_AT = '2026-08-03T12:00:00.000Z'

interface AcceptedCorpusCandidate {
  payload: Readonly<MapJSONV2>
  document: MapDocumentV3
  snapshot: GridMaterializationSnapshot
  session: CandidateAcceptanceSession
}

interface MutableDocument {
  decks: Array<{
    rooms: Array<Record<string, unknown>>
    routes: Array<{
      id: unknown
      startAnchor: Record<string, unknown> & { kind: string }
      endAnchor: Record<string, unknown> & { kind: string }
      path: { points: unknown[]; segmentIds: unknown[] }
    }>
    doors: unknown[]
    junctions: unknown[]
    pressure?: unknown
  }>
}

function acceptedCorpusCandidate(masterSeed: string, index: number): AcceptedCorpusCandidate {
  const selectedSeed = deriveGridCandidateSeed(masterSeed, index)
  const generated = generateGridMaterialization({
    seed: selectedSeed,
    archetype: 'ship',
    subtype: 'courier',
    sizeTier: 'xs',
    loopiness: 0.45,
    danger: 0.3,
  }, CORPUS_GENERATED_AT, [])
  if (!generated.success || !generated.snapshot) {
    throw new Error(generated.error ?? 'Corpus materialization failed')
  }
  const written = writeGridMapJsonV2(generated.snapshot)
  const candidate: MapJSONV2 = {
    ...written,
    meta: {
      ...written.meta,
      candidateSelection: {
        schemaVersion: 2,
        evaluatorVersion: 'grid-candidate-v2',
        masterSeed,
        requestedCandidates: 2,
        evaluatedCandidates: 2,
        passedCandidates: 2,
        rejectedCandidates: 0,
        selectedSeed,
        selectedIndex: index,
        paretoRank: 0,
        balancedScore: 0.75,
        objectives: {
          routeClarity: 0.7,
          hullUseFit: 0.8,
          ttrpgChoice: 0.75,
        },
        reasonCodes: ['PARETO_FRONT_0', 'BALANCED_TIE_BREAK'],
      },
    },
  }
  const session = createCandidateAcceptanceSession()
  const accepted = session.accept(candidate)
  if (!accepted.success) throw new Error(JSON.stringify(accepted.diagnostics))
  const pair = session.resolve(accepted.payload)
  return {
    ...pair,
    snapshot: generated.snapshot,
    session,
  }
}

function jsonCopy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function compareCanonicalTokens(left: string, right: string): number {
  const [leftKind, ...leftOrdinals] = left.split(':')
  const [rightKind, ...rightOrdinals] = right.split(':')
  if (leftKind !== rightKind) return leftKind < rightKind ? -1 : 1
  for (let index = 0; index < Math.max(leftOrdinals.length, rightOrdinals.length); index++) {
    const difference = Number(leftOrdinals[index] ?? -1) - Number(rightOrdinals[index] ?? -1)
    if (difference !== 0) return difference
  }
  return 0
}

function exactProjectionFixture(): {
  payload: Readonly<MapJSONV2>
  document: MapDocumentV3
} {
  const metrics = {
    totalRooms: 1,
    totalConnectors: 3,
    estimatedCombatEncounters: 0,
    estimatedExplorationMinutes: 1,
    keyLocations: 1,
    hiddenAreas: 0,
  }
  const payload = {
    meta: {
      archetype: 'ship',
      ttrpgMetrics: metrics,
      candidateSelection: {
        selectedSeed: 'exact-seed',
        selectedIndex: 2,
        objectives: { routeClarity: 0.1, hullUseFit: 0.2, ttrpgChoice: 0.3 },
        reasonCodes: ['EXACT_FIXTURE'],
      },
    },
  } as unknown as Readonly<MapJSONV2>
  const routes = [
    {
      id: 'raw-route-a', kind: 'corridor', layerId: 'raw-layer', width: 4, clearance: 1,
      startAnchor: { kind: 'roomPort', roomId: 'raw-room', portId: 'raw-port' },
      endAnchor: { kind: 'door', roomId: 'raw-room', doorId: 'raw-door' },
      path: {
        kind: 'orthogonal',
        points: [
          { id: 'raw-point-a0', position: { x: 0, y: 5 }, locked: false },
          { id: 'raw-point-a1', position: { x: 5, y: 5 }, locked: false },
          { id: 'raw-point-a2', position: { x: 10, y: 5 }, locked: false },
        ],
        segmentIds: ['raw-segment-a0', 'raw-segment-a1'],
      },
      linkedRouteIds: ['raw-route-b'],
      profile: {
        version: 1, purpose: 'corridor', traversalMode: 'walk', exposure: 'interior',
        hazardRoles: [], scenarioRoles: [],
      },
    },
    {
      id: 'raw-route-b', kind: 'corridor', layerId: 'raw-layer', width: 4, clearance: 1,
      startAnchor: {
        kind: 'corridorPoint', corridorId: 'raw-route-a',
        segmentId: 'raw-segment-a1', offset: 1,
      },
      endAnchor: { kind: 'junction', junctionId: 'raw-junction' },
      path: {
        kind: 'orthogonal',
        points: [
          { id: 'raw-point-b0', position: { x: 10, y: 5 }, locked: false },
          { id: 'raw-point-b1', position: { x: 20, y: 5 }, locked: false },
        ],
        segmentIds: ['raw-segment-b0'],
      },
      linkedRouteIds: ['raw-route-a'],
      profile: {
        version: 1, purpose: 'corridor', traversalMode: 'walk', exposure: 'interior',
        hazardRoles: [], scenarioRoles: [],
      },
    },
    {
      id: 'raw-route-c', kind: 'corridor', layerId: 'raw-layer', width: 4, clearance: 1,
      startAnchor: { kind: 'junction', junctionId: 'raw-junction' },
      endAnchor: { kind: 'free', position: { x: 30, y: 5 } },
      path: {
        kind: 'orthogonal',
        points: [
          { id: 'raw-point-c0', position: { x: 20, y: 5 }, locked: false },
          { id: 'raw-point-c1', position: { x: 30, y: 5 }, locked: false },
        ],
        segmentIds: ['raw-segment-c0'],
      },
      linkedRouteIds: [],
      profile: {
        version: 1, purpose: 'corridor', traversalMode: 'walk', exposure: 'interior',
        hazardRoles: [], scenarioRoles: [],
      },
    },
  ]
  const document = {
    archetype: 'ship',
    decks: [{
      name: 'Exact Deck', level: 0,
      facilityEnvelope: {
        geometry: {
          polygons: [{
            outer: [
              { x: 0, y: 0 }, { x: 40, y: 0 },
              { x: 40, y: 20 }, { x: 0, y: 20 },
            ],
            holes: [],
          }],
        },
      },
      structuralVoids: [],
      rooms: [{
        id: 'raw-room', type: 'airlock', name: 'Alpha',
        geometry: { kind: 'rect', x: 0, y: 0, width: 10, height: 10 },
        ports: [{
          id: 'raw-port', side: 'east', offset: 0.5, mode: 'fixed',
          routeIds: ['raw-route-a'], doorId: 'raw-door',
        }],
        exterior: false, tags: ['critical'], circulationRole: 'entry',
        pressureCompartmentId: 'raw-inside',
      }],
      routes,
      junctions: [{
        id: 'raw-junction', kind: 'T', position: { x: 20, y: 5 },
        routeIds: ['raw-route-c', 'raw-route-b'],
      }],
      doors: [{
        id: 'raw-door', roomId: 'raw-room', portId: 'raw-port', semantic: 'airlock',
        routeIds: ['raw-route-a'], pressureBoundary: true, pressureRole: 'inner-hatch',
        interlockGroupId: 'raw-interlock', fromCompartmentId: 'raw-inside',
        toCompartmentId: 'raw-outside', exterior: false,
      }],
      pressure: {
        version: 2,
        outsideCompartmentId: 'raw-outside',
        externalEnvironment: 'vacuum',
        compartments: [
          {
            id: 'raw-inside', label: 'Inside', kind: 'pressurized',
            nominalState: 'pressurized', roomIds: ['raw-room'],
            facilitySectionIds: [], facilityConnectionIds: [],
          },
          {
            id: 'raw-outside', label: 'Outside', kind: 'exterior',
            nominalState: 'vacuum', roomIds: [],
            facilitySectionIds: [], facilityConnectionIds: [],
          },
        ],
        exteriorHatchDoorIds: ['raw-door'],
        interlockGroups: [{
          id: 'raw-interlock', chamberRoomId: 'raw-room',
          innerDoorIds: ['raw-door'], outerDoorId: 'raw-door',
        }],
      },
    }],
  } as unknown as MapDocumentV3
  return { payload, document }
}
