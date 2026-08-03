import { describe, expect, it } from 'vitest'

import {
  MAP_JSON_V2_UNITS,
  MAP_JSON_V2_VERSION,
  type MapJSONV2,
} from '../../generators/mapJsonV2'
import { importGeneratedMapToV3 } from '..'

type MutableRecord = Record<string, unknown>

const requiredIntegerMetrics = [
  'totalRooms',
  'totalConnectors',
  'estimatedCombatEncounters',
  'keyLocations',
  'hiddenAreas',
] as const

const requiredMetrics = [
  ...requiredIntegerMetrics,
  'estimatedExplorationMinutes',
] as const

const optionalIntegerMetrics = [
  'isolatedRooms',
  'loopCount',
  'corridorDeadEndCount',
  'junctionCount',
  'maxJunctionDegree',
  'alternateRoutePairCandidateCount',
  'circulationCycleRank',
  'zoneTransitionCount',
  'throughRoomCount',
  'circulationHubRoomCount',
  'clusteredJunctionPairs',
  'ambiguousDoorCount',
  'doorMetadataMismatchCount',
  'hullComponentCount',
  'structuralVoidCount',
  'structuralVoidCollisionCount',
  'airlockRoomCount',
  'validAirlockRoomCount',
  'exteriorAirlockRoomCount',
  'internalAirlockRoomCount',
  'pressureBoundaryDoorCount',
  'invalidPressureDoorCount',
  'exteriorHatchCount',
  'unresolvedExteriorHatchCount',
  'pressureCompartmentCount',
  'interlockGroupCount',
  'invalidInterlockGroupCount',
] as const

const finiteMetrics = [
  'estimatedExplorationMinutes',
  'connectedRoomPercent',
  'deadEndRatio',
  'averageCorridorTurns',
  'criticalReachability',
  'reachableRoomPairPercent',
  'alternateRoutePairPercent',
  'hullUtilizationPercent',
  'corridorTurnRatio',
  'hullAspectRatio',
  'hullSymmetryPercent',
  'silhouetteFitScore',
] as const

const nullableDistanceMetrics = [
  'averageRoomRouteDistance',
  'longestRoomRouteDistance',
  'criticalRoomPairPathDistance',
  'averageEntryToCriticalDistance',
] as const

const statusMetrics = [
  'playabilityStatus',
  'aestheticStatus',
  'facilityStructureStatus',
  'pressureStatus',
] as const

const violationCodeMetrics = [
  'playabilityViolationCodes',
  'aestheticViolationCodes',
  'facilityStructureViolationCodes',
  'pressureViolationCodes',
] as const

const candidateIntegerFields = [
  'requestedCandidates',
  'evaluatedCandidates',
  'passedCandidates',
  'rejectedCandidates',
  'selectedIndex',
  'paretoRank',
] as const

function minimalEnvelopeMap(): MapJSONV2 {
  return {
    version: MAP_JSON_V2_VERSION,
    documentId: 'document-1',
    generatorVersion: 'generator-1',
    units: MAP_JSON_V2_UNITS,
    meta: {
      name: 'Minimal map',
      archetype: 'ship',
      subtype: 'courier',
      sizeTier: 'xs',
      seed: 'seed-1',
      generatedAt: '2026-08-03T00:00:00.000Z',
      tags: [],
      ttrpgMetrics: {
        totalRooms: 0,
        totalConnectors: 0,
        estimatedCombatEncounters: 0,
        estimatedExplorationMinutes: 0,
        keyLocations: 0,
        hiddenAreas: 0,
      },
    },
    decks: [{
      id: 'deck-1',
      name: 'Deck 1',
      level: 0,
      facilityEnvelope: {
        id: 'envelope-1',
        archetype: 'ship',
        geometry: {
          polygons: [{
            outer: [
              { x: 0, y: 0 },
              { x: 1024, y: 0 },
              { x: 1024, y: 1024 },
              { x: 0, y: 1024 },
            ],
          }],
        },
      },
      facilityAuthorship: { kind: 'envelope-authored' },
      structuralVoids: [],
      zonePolygons: [],
      rooms: [],
      doors: [],
      routes: [],
      junctions: [],
      pressure: {
        version: 2,
        outsideCompartmentId: 'outside-1',
        externalEnvironment: 'vacuum',
        compartments: [{
          id: 'outside-1',
          label: 'Outside',
          kind: 'exterior',
          nominalState: 'vacuum',
          roomIds: [],
          facilitySectionIds: [],
          facilityConnectionIds: [],
        }],
        exteriorHatchDoorIds: [],
        interlockGroups: [],
      },
      layers: [],
    }],
  }
}

function cloneMap(): MutableRecord {
  return structuredClone(minimalEnvelopeMap()) as unknown as MutableRecord
}

function recordAt(record: MutableRecord, key: string): MutableRecord {
  return record[key] as MutableRecord
}

function metricsOf(map: MutableRecord): MutableRecord {
  return recordAt(recordAt(map, 'meta'), 'ttrpgMetrics')
}

function candidateSelectionOf(map: MutableRecord): MutableRecord {
  return recordAt(recordAt(map, 'meta'), 'candidateSelection')
}

function withCandidateSelection(): MutableRecord {
  const map = cloneMap()
  recordAt(map, 'meta').candidateSelection = {
    schemaVersion: 2,
    evaluatorVersion: 'grid-candidate-v2',
    masterSeed: 'master-seed',
    requestedCandidates: 4,
    evaluatedCandidates: 4,
    passedCandidates: 2,
    rejectedCandidates: 2,
    selectedSeed: 'selected-seed',
    selectedIndex: 1,
    paretoRank: 0,
    balancedScore: 1.25,
    objectives: {
      routeClarity: 1,
      hullUseFit: 2,
      ttrpgChoice: 3,
    },
    reasonCodes: ['pareto-optimal'],
  }
  return map
}

function diagnosticsFrom(result: ReturnType<typeof importGeneratedMapToV3>) {
  expect(result.success).toBe(false)
  if (result.success) throw new Error('Expected generated-map import diagnostics')
  return result.diagnostics
}

function expectTemporaryResult(map: MutableRecord): void {
  expect(importGeneratedMapToV3({ format: 'map-json-v2', map })).toEqual({
    success: false,
    diagnostics: [{ path: '$', message: 'map-json-v2-conversion-not-implemented' }],
  })
}

function expectDiagnostic(map: MutableRecord, path: string): void {
  const diagnostics = diagnosticsFrom(importGeneratedMapToV3({ format: 'map-json-v2', map }))
  diagnostics.forEach(diagnostic => {
    expect(diagnostic).toStrictEqual({
      path: expect.any(String),
      message: expect.any(String),
    })
  })
  expect(diagnostics).toContainEqual({ path, message: expect.any(String) })
  expect(diagnostics.map(diagnostic => diagnostic.message)).not.toContain(
    'map-json-v2-conversion-not-implemented',
  )
}

describe('MapJSON v2 transport contract', () => {
  it('publishes an independent exact version and unit system', () => {
    expect(MAP_JSON_V2_VERSION).toBe('2.0.0')
    expect(MAP_JSON_V2_UNITS).toEqual({
      kind: 'fixed-point-grid',
      unitsPerCell: 1024,
    })
  })

  it('is plain JSON-compatible data', () => {
    const value = minimalEnvelopeMap() satisfies MapJSONV2
    expect(JSON.parse(JSON.stringify(value))).toEqual(value)
  })
})

describe('generated Map V3 strict dispatch', () => {
  it.each([
    ['unsupported format', { format: 'future-map-json', map: minimalEnvelopeMap() }, '$.format'],
    ['missing map', { format: 'map-json-v2' }, '$.map'],
    ['unknown outer key', { format: 'map-json-v2', map: minimalEnvelopeMap(), extra: true }, '$.extra'],
  ])('rejects %s at %s', (_label, input, path) => {
    expect(diagnosticsFrom(importGeneratedMapToV3(input))).toContainEqual(
      expect.objectContaining({ path }),
    )
  })

  it.each([
    ['payload root', (map: MutableRecord) => { map.extra = true }, '$.map.extra'],
    ['units', (map: MutableRecord) => { recordAt(map, 'units').extra = true }, '$.map.units.extra'],
    ['metadata', (map: MutableRecord) => { recordAt(map, 'meta').extra = true }, '$.map.meta.extra'],
    ['metrics', (map: MutableRecord) => { metricsOf(map).extra = true }, '$.map.meta.ttrpgMetrics.extra'],
    ['candidate selection', (map: MutableRecord) => {
      recordAt(map, 'meta').candidateSelection = recordAt(withCandidateSelection(), 'meta').candidateSelection
      candidateSelectionOf(map).extra = true
    }, '$.map.meta.candidateSelection.extra'],
    ['candidate objectives', (map: MutableRecord) => {
      recordAt(map, 'meta').candidateSelection = recordAt(withCandidateSelection(), 'meta').candidateSelection
      recordAt(candidateSelectionOf(map), 'objectives').extra = true
    }, '$.map.meta.candidateSelection.objectives.extra'],
  ])('rejects an unknown key at the exact %s path', (_label, mutate, path) => {
    const map = cloneMap()
    mutate(map)
    expectDiagnostic(map, path)
  })

  it('returns the exact temporary diagnostic only for valid V2 metadata', () => {
    expectTemporaryResult(withCandidateSelection())
  })

  it('contains boundary access failures at the root', () => {
    const input = {
      format: 'map-json-v2',
      get map(): unknown {
        throw new Error('map getter failed')
      },
    }

    expect(importGeneratedMapToV3(input)).toEqual({
      success: false,
      diagnostics: [{ path: '$', message: 'boundary_error: map getter failed' }],
    })
  })
})

describe('MapJSON v2 metadata boundary', () => {
  it.each(requiredIntegerMetrics)('accepts a non-negative safe integer for required %s', field => {
    const map = cloneMap()
    metricsOf(map)[field] = Number.MAX_SAFE_INTEGER
    expectTemporaryResult(map)
  })

  it.each(requiredMetrics)('requires metric %s', field => {
    const map = cloneMap()
    delete metricsOf(map)[field]
    expectDiagnostic(map, `$.map.meta.ttrpgMetrics.${field}`)
  })

  it.each(requiredIntegerMetrics)('rejects a negative required count for %s', field => {
    const map = cloneMap()
    metricsOf(map)[field] = -1
    expectDiagnostic(map, `$.map.meta.ttrpgMetrics.${field}`)
  })

  it.each([...requiredIntegerMetrics, ...optionalIntegerMetrics])(
    'rejects a fractional or unsafe integer for %s',
    field => {
      for (const invalid of [0.5, Number.MAX_SAFE_INTEGER + 1]) {
        const map = cloneMap()
        metricsOf(map)[field] = invalid
        expectDiagnostic(map, `$.map.meta.ttrpgMetrics.${field}`)
      }
    },
  )

  it.each(optionalIntegerMetrics)('accepts optional non-negative integer %s', field => {
    const map = cloneMap()
    metricsOf(map)[field] = 1
    expectTemporaryResult(map)
  })

  it.each(finiteMetrics)('accepts finite metric %s', field => {
    const map = cloneMap()
    metricsOf(map)[field] = -0.5
    expectTemporaryResult(map)
  })

  it.each(finiteMetrics)('rejects non-finite metric %s', field => {
    const map = cloneMap()
    metricsOf(map)[field] = Number.POSITIVE_INFINITY
    expectDiagnostic(map, `$.map.meta.ttrpgMetrics.${field}`)
  })

  it.each(nullableDistanceMetrics)('accepts finite or null distance metric %s', field => {
    for (const value of [-1.5, null]) {
      const map = cloneMap()
      metricsOf(map)[field] = value
      expectTemporaryResult(map)
    }
  })

  it.each(nullableDistanceMetrics)('rejects a non-finite distance metric %s', field => {
    const map = cloneMap()
    metricsOf(map)[field] = Number.NaN
    expectDiagnostic(map, `$.map.meta.ttrpgMetrics.${field}`)
  })

  it.each(statusMetrics)('accepts the closed status union for %s', field => {
    for (const value of ['pass', 'warning', 'error']) {
      const map = cloneMap()
      metricsOf(map)[field] = value
      expectTemporaryResult(map)
    }
  })

  it.each(statusMetrics)('rejects an unknown status for %s', field => {
    const map = cloneMap()
    metricsOf(map)[field] = 'unknown'
    expectDiagnostic(map, `$.map.meta.ttrpgMetrics.${field}`)
  })

  it.each(['provided', 'inferred', 'fallback-first-room', 'none'])(
    'accepts entry basis %s',
    entryBasis => {
      const map = cloneMap()
      metricsOf(map).entryBasis = entryBasis
      expectTemporaryResult(map)
    },
  )

  it('rejects an unknown entry basis', () => {
    const map = cloneMap()
    metricsOf(map).entryBasis = 'unknown'
    expectDiagnostic(map, '$.map.meta.ttrpgMetrics.entryBasis')
  })

  it.each(violationCodeMetrics)('requires semantic strings in %s', field => {
    const map = cloneMap()
    metricsOf(map)[field] = ['   ']
    expectDiagnostic(map, `$.map.meta.ttrpgMetrics.${field}[0]`)
  })

  it.each(['xs', 'sm', 'md', 'lg', 'xl'])('accepts size tier %s', sizeTier => {
    const map = cloneMap()
    recordAt(map, 'meta').sizeTier = sizeTier
    expectTemporaryResult(map)
  })

  it('rejects an open-ended size tier', () => {
    const map = cloneMap()
    recordAt(map, 'meta').sizeTier = 'xxl'
    expectDiagnostic(map, '$.map.meta.sizeTier')
  })

  it.each([
    ['documentId', (map: MutableRecord) => { map.documentId = ' document-1 ' }, '$.map.documentId'],
    ['generatorVersion', (map: MutableRecord) => { map.generatorVersion = '   ' }, '$.map.generatorVersion'],
    ['name', (map: MutableRecord) => { recordAt(map, 'meta').name = '' }, '$.map.meta.name'],
    ['subtype', (map: MutableRecord) => { recordAt(map, 'meta').subtype = '\t' }, '$.map.meta.subtype'],
    ['seed', (map: MutableRecord) => { recordAt(map, 'meta').seed = ' ' }, '$.map.meta.seed'],
    ['generatedAt', (map: MutableRecord) => { recordAt(map, 'meta').generatedAt = '\n' }, '$.map.meta.generatedAt'],
    ['tag', (map: MutableRecord) => { recordAt(map, 'meta').tags = [' '] }, '$.map.meta.tags[0]'],
  ])('rejects invalid %s strings', (_label, mutate, path) => {
    const map = cloneMap()
    mutate(map)
    expectDiagnostic(map, path)
  })

  it.each(candidateIntegerFields)('accepts a non-negative candidate integer for %s', field => {
    const map = withCandidateSelection()
    candidateSelectionOf(map)[field] = Number.MAX_SAFE_INTEGER
    expectTemporaryResult(map)
  })

  it.each(candidateIntegerFields)('rejects an invalid candidate integer for %s', field => {
    for (const invalid of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
      const map = withCandidateSelection()
      candidateSelectionOf(map)[field] = invalid
      expectDiagnostic(map, `$.map.meta.candidateSelection.${field}`)
    }
  })

  it.each([
    ['balancedScore', (candidate: MutableRecord) => candidate],
    ['objectives.routeClarity', (candidate: MutableRecord) => recordAt(candidate, 'objectives')],
    ['objectives.hullUseFit', (candidate: MutableRecord) => recordAt(candidate, 'objectives')],
    ['objectives.ttrpgChoice', (candidate: MutableRecord) => recordAt(candidate, 'objectives')],
  ])('accepts finite score %s and rejects infinity', (path, owner) => {
    const field = path.split('.').at(-1)!
    const accepted = withCandidateSelection()
    owner(candidateSelectionOf(accepted))[field] = -2.5
    expectTemporaryResult(accepted)

    const rejected = withCandidateSelection()
    owner(candidateSelectionOf(rejected))[field] = Number.NEGATIVE_INFINITY
    expectDiagnostic(rejected, `$.map.meta.candidateSelection.${path}`)
  })

  it('requires exact transport version and strict canonical units', () => {
    const wrongVersion = cloneMap()
    wrongVersion.version = '2.0.1'
    expectDiagnostic(wrongVersion, '$.map.version')

    const wrongKind = cloneMap()
    recordAt(wrongKind, 'units').kind = 'pixels'
    expectDiagnostic(wrongKind, '$.map.units.kind')

    const wrongScale = cloneMap()
    recordAt(wrongScale, 'units').unitsPerCell = 1000
    expectDiagnostic(wrongScale, '$.map.units.unitsPerCell')
  })
})
