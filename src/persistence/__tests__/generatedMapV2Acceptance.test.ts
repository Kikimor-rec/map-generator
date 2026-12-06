import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  migrateMapDocumentV2ToV3,
  normalizedDocumentHash,
  normalizedDocumentJson,
} from '../../domain'
import {
  MAP_JSON_V2_UNITS,
  MAP_JSON_V2_VERSION,
  type MapJSONV2,
} from '../../generators/mapJsonV2'
import {
  acceptGeneratedMapV2,
  createCandidateAcceptanceSession,
  importGeneratedMap,
  importGeneratedMapToV3,
  parseMapDocumentV3Json,
  serializeMapDocumentV3,
  type AcceptedGeneratedMapV2Result,
} from '..'
import legacyFixture from '../__fixtures__/legacy/room-route.json'
import envelopeFixture from '../__fixtures__/map-json-v2/envelope-authored.json'
import sectionGraphFixture from '../__fixtures__/map-json-v2/section-graph.json'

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

function cloneSectionGraphMap(): MutableRecord {
  return structuredClone(sectionGraphFixture) as unknown as MutableRecord
}

function activeV1Map() {
  const map = structuredClone(legacyFixture)
  const deck = map.decks[0]
  Object.assign(deck.rooms[0], {
    ports: [{
      id: 'active-port-a', x: 80, y: 80, wall: 'right', connectorId: 'legacy-route',
    }],
  })
  Object.assign(deck.rooms[1], {
    ports: [{
      id: 'active-port-b', x: 160, y: 80, wall: 'left', connectorId: 'legacy-route',
    }],
  })
  Object.assign(deck.connectors[0], {
    representation: 'physical-topology-edge-v1',
    startAnchor: {
      kind: 'roomPort', roomId: 'legacy-room-a', portId: 'active-port-a',
      position: { x: 80, y: 80 },
    },
    endAnchor: {
      kind: 'roomPort', roomId: 'legacy-room-b', portId: 'active-port-b',
      position: { x: 160, y: 80 },
    },
  })
  Object.assign(deck, {
    geometry: {
      unitsPerCell: 1024,
      facilityEnvelope: {
        polygons: [{
          outer: [
            { x: 0, y: 0 }, { x: 10240, y: 0 },
            { x: 10240, y: 5120 }, { x: 0, y: 5120 },
          ],
          holes: [],
        }],
      },
      structuralVoids: [],
    },
    pressure: {
      version: 1,
      outsideCompartmentId: 'outside',
      externalEnvironment: 'vacuum',
      compartments: [{
        id: 'outside', label: 'Outside', kind: 'exterior', nominalState: 'vacuum', roomIds: [],
      }],
      exteriorHatches: [],
      interlockGroups: [],
    },
  })
  return map
}

function assertDeepFrozen(value: unknown, path = '$'): void {
  if (value === null || typeof value !== 'object') return
  expect(Object.isFrozen(value), `${path} must be frozen`).toBe(true)
  for (const key of Reflect.ownKeys(value)) {
    assertDeepFrozen(Reflect.get(value, key), `${path}.${String(key)}`)
  }
}

function objectIdentities(value: unknown, identities = new Set<object>()): Set<object> {
  if (value === null || typeof value !== 'object' || identities.has(value)) return identities
  identities.add(value)
  for (const key of Reflect.ownKeys(value)) objectIdentities(Reflect.get(value, key), identities)
  return identities
}

function expectIdentityDisjoint(left: unknown, right: unknown): void {
  const leftIdentities = objectIdentities(left)
  for (const identity of objectIdentities(right)) expect(leftIdentities.has(identity)).toBe(false)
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

function documentFrom(result: ReturnType<typeof importGeneratedMapToV3>) {
  expect(result.success).toBe(true)
  if (!result.success) throw new Error(JSON.stringify(result.diagnostics))
  return result.document
}

function expectAccepted(map: MutableRecord): void {
  expect(importGeneratedMapToV3({ format: 'map-json-v2', map }).success).toBe(true)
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

  it('accepts valid V2 metadata', () => {
    expectAccepted(withCandidateSelection())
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

describe('MapJSON v2 entity boundary', () => {
  function completeEntityMap(): MutableRecord {
    const map = cloneMap()
    const deck = (map.decks as MutableRecord[])[0]
    deck.structuralVoids = [{
      id: 'void-1', kind: 'machinery', geometry: recordAt(deck, 'facilityEnvelope').geometry,
      traversable: false, visibleToPlayer: true,
    }]
    deck.zonePolygons = [{
      id: 'zone-1', role: 'operations', geometry: recordAt(deck, 'facilityEnvelope').geometry,
      adjacencyConstraints: [{ kind: 'prefer', targetRole: 'engineering', weight: 1 }],
    }]
    deck.rooms = [{
      id: 'room-1', type: 'bridge', name: 'Bridge',
      geometry: { kind: 'rect', x: 0, y: 0, width: 1024, height: 1024 },
      ports: [{ id: 'port-1', side: 'east', offset: 0.5, mode: 'fixed', routeIds: ['route-1'], doorId: 'door-1' }],
      zoneId: 'zone-1', exterior: false, tags: ['command'], circulationRole: 'destination',
      pressureCompartmentId: 'inside-1',
    }]
    deck.doors = [{
      id: 'door-1', roomId: 'room-1', portId: 'port-1', semantic: 'standard',
      routeIds: ['route-1'], pressureBoundary: false, exterior: false,
    }]
    deck.routes = [{
      id: 'route-1', kind: 'corridor', layerId: 'layer-1', width: 256, clearance: 0,
      startAnchor: { kind: 'roomPort', roomId: 'room-1', portId: 'port-1' },
      endAnchor: { kind: 'free', position: { x: 2048, y: 512 } },
      path: {
        kind: 'orthogonal',
        points: [
          { id: 'point-1', position: { x: 1024, y: 512 }, locked: false },
          { id: 'point-2', position: { x: 2048, y: 512 }, locked: true },
        ],
        segmentIds: ['segment-1'],
      },
      linkedRouteIds: [],
      profile: {
        version: 1, purpose: 'corridor', traversalMode: 'walk', exposure: 'interior',
        hazardRoles: [], scenarioRoles: [],
      },
    }]
    deck.junctions = [{ id: 'junction-1', kind: 'T', position: { x: 2048, y: 512 }, routeIds: ['route-1'] }]
    recordAt(deck, 'pressure').compartments = [
      {
        id: 'outside-1', label: 'Outside', kind: 'exterior', nominalState: 'vacuum',
        roomIds: [], facilitySectionIds: [], facilityConnectionIds: [],
      },
      {
        id: 'inside-1', label: 'Inside', kind: 'pressurized', nominalState: 'pressurized',
        roomIds: ['room-1'], facilitySectionIds: [], facilityConnectionIds: [],
      },
    ]
    recordAt(deck, 'pressure').interlockGroups = [{
      id: 'interlock-1', chamberRoomId: 'room-1', innerDoorIds: ['door-1'],
    }]
    deck.layers = [{
      id: 'layer-1', role: 'architecture', name: 'Architecture', visible: true,
      locked: false, opacity: 1, order: 0,
      elements: [
        { kind: 'envelope', id: 'envelope-1' },
        { kind: 'room', id: 'room-1' },
        { kind: 'port', id: 'port-1' },
        { kind: 'door', id: 'door-1' },
        { kind: 'route', id: 'route-1' },
        { kind: 'junction', id: 'junction-1' },
      ],
    }]
    return map
  }

  function deckOf(map: MutableRecord): MutableRecord {
    return (map.decks as MutableRecord[])[0]
  }

  it('imports complete envelope-authored data without inferred document fields', () => {
    const result = importGeneratedMapToV3({ format: 'map-json-v2', map: envelopeFixture })
    const document = documentFrom(result)

    expect(document).toMatchObject({
      id: envelopeFixture.documentId,
      schemaVersion: 3,
      generatorVersion: envelopeFixture.generatorVersion,
      archetype: envelopeFixture.meta.archetype,
      locks: [],
      provenance: {
        source: 'map-json-v2', sourceVersion: '2.0.0', seed: envelopeFixture.meta.seed,
        subtype: envelopeFixture.meta.subtype, sizeTier: envelopeFixture.meta.sizeTier,
        generatedAt: envelopeFixture.meta.generatedAt,
        stages: [{ name: 'generated-map-import', version: '2' }],
      },
    })
    expect(document.decks[0].facilityAuthorship).toEqual({ kind: 'envelope-authored' })
    expect(document.decks[0].facilityEnvelope.id).toBe(envelopeFixture.decks[0].facilityEnvelope.id)
    expect(document.decks[0]).toEqual(envelopeFixture.decks[0])
    expect(document).not.toHaveProperty('meta')
  })

  it.each([
    ['deck', (deck: MutableRecord) => { deck.extra = true }, '$.map.decks[0].extra'],
    ['point', (deck: MutableRecord) => { ((recordAt(recordAt(deck, 'facilityEnvelope'), 'geometry').polygons as MutableRecord[])[0].outer as MutableRecord[])[0].extra = true }, '$.map.decks[0].facilityEnvelope.geometry.polygons[0].outer[0].extra'],
    ['polygon', (deck: MutableRecord) => { (recordAt(recordAt(deck, 'facilityEnvelope'), 'geometry').polygons as MutableRecord[])[0].extra = true }, '$.map.decks[0].facilityEnvelope.geometry.polygons[0].extra'],
    ['room', (deck: MutableRecord) => { (deck.rooms as MutableRecord[])[0].extra = true }, '$.map.decks[0].rooms[0].extra'],
    ['port', (deck: MutableRecord) => { (((deck.rooms as MutableRecord[])[0].ports as MutableRecord[])[0]).extra = true }, '$.map.decks[0].rooms[0].ports[0].extra'],
    ['door', (deck: MutableRecord) => { (deck.doors as MutableRecord[])[0].extra = true }, '$.map.decks[0].doors[0].extra'],
    ['path point', (deck: MutableRecord) => { ((recordAt((deck.routes as MutableRecord[])[0], 'path').points as MutableRecord[])[0]).extra = true }, '$.map.decks[0].routes[0].path.points[0].extra'],
    ['profile', (deck: MutableRecord) => { recordAt((deck.routes as MutableRecord[])[0], 'profile').extra = true }, '$.map.decks[0].routes[0].profile.extra'],
    ['pressure compartment', (deck: MutableRecord) => { (recordAt(deck, 'pressure').compartments as MutableRecord[])[0].extra = true }, '$.map.decks[0].pressure.compartments[0].extra'],
    ['pressure interlock', (deck: MutableRecord) => { (recordAt(deck, 'pressure').interlockGroups as MutableRecord[])[0].extra = true }, '$.map.decks[0].pressure.interlockGroups[0].extra'],
    ['layer element', (deck: MutableRecord) => { (((deck.layers as MutableRecord[])[0].elements as MutableRecord[])[0]).extra = true }, '$.map.decks[0].layers[0].elements[0].extra'],
  ])('rejects an unknown key at the exact nested %s path', (_label, mutate, path) => {
    const map = completeEntityMap()
    mutate(deckOf(map))
    expectDiagnostic(map, path)
  })

  it('reports an oversized unknown collection at its strict-schema path', () => {
    const map = cloneSectionGraphMap()
    const section = (recordAt(
      (map.decks as MutableRecord[])[0],
      'facilityAuthorship',
    ).sections as MutableRecord[])[0]
    section.routeIds = Array(32_769)

    expectDiagnostic(map, '$.map.decks[0].facilityAuthorship.sections[0].routeIds')
  })

  it('reports a deeply nested unknown value without traversing it', () => {
    const map = cloneSectionGraphMap()
    const section = (recordAt(
      (map.decks as MutableRecord[])[0],
      'facilityAuthorship',
    ).sections as MutableRecord[])[0]
    let unknown: MutableRecord = {}
    section.unknown = unknown
    for (let depth = 0; depth < 257; depth += 1) {
      unknown.child = {}
      unknown = unknown.child as MutableRecord
    }

    expectDiagnostic(map, '$.map.decks[0].facilityAuthorship.sections[0].unknown')
  })

  it.each([
    ['envelope', completeEntityMap, (map: MutableRecord) => { recordAt(deckOf(map), 'facilityEnvelope').extra = true }, '$.map.decks[0].facilityEnvelope.extra'],
    ['structural void', completeEntityMap, (map: MutableRecord) => { (deckOf(map).structuralVoids as MutableRecord[])[0].extra = true }, '$.map.decks[0].structuralVoids[0].extra'],
    ['zone', completeEntityMap, (map: MutableRecord) => { (deckOf(map).zonePolygons as MutableRecord[])[0].extra = true }, '$.map.decks[0].zonePolygons[0].extra'],
    ['zone adjacency', completeEntityMap, (map: MutableRecord) => { (((deckOf(map).zonePolygons as MutableRecord[])[0].adjacencyConstraints as MutableRecord[])[0]).extra = true }, '$.map.decks[0].zonePolygons[0].adjacencyConstraints[0].extra'],
    ['route', completeEntityMap, (map: MutableRecord) => { (deckOf(map).routes as MutableRecord[])[0].extra = true }, '$.map.decks[0].routes[0].extra'],
    ['route path', completeEntityMap, (map: MutableRecord) => { recordAt((deckOf(map).routes as MutableRecord[])[0], 'path').extra = true }, '$.map.decks[0].routes[0].path.extra'],
    ['junction', completeEntityMap, (map: MutableRecord) => { (deckOf(map).junctions as MutableRecord[])[0].extra = true }, '$.map.decks[0].junctions[0].extra'],
    ['pressure root', completeEntityMap, (map: MutableRecord) => { recordAt(deckOf(map), 'pressure').extra = true }, '$.map.decks[0].pressure.extra'],
    ['layer', completeEntityMap, (map: MutableRecord) => { (deckOf(map).layers as MutableRecord[])[0].extra = true }, '$.map.decks[0].layers[0].extra'],
    ['envelope authorship', completeEntityMap, (map: MutableRecord) => { recordAt(deckOf(map), 'facilityAuthorship').extra = true }, '$.map.decks[0].facilityAuthorship.extra'],
    ['section', cloneSectionGraphMap, (map: MutableRecord) => { (recordAt(deckOf(map), 'facilityAuthorship').sections as MutableRecord[])[0].extra = true }, '$.map.decks[0].facilityAuthorship.sections[0].extra'],
    ['connection', cloneSectionGraphMap, (map: MutableRecord) => { (recordAt(deckOf(map), 'facilityAuthorship').connections as MutableRecord[])[0].extra = true }, '$.map.decks[0].facilityAuthorship.connections[0].extra'],
    ['from portal', cloneSectionGraphMap, (map: MutableRecord) => { recordAt((recordAt(deckOf(map), 'facilityAuthorship').connections as MutableRecord[])[0], 'from').extra = true }, '$.map.decks[0].facilityAuthorship.connections[0].from.extra'],
    ['to portal', cloneSectionGraphMap, (map: MutableRecord) => { recordAt((recordAt(deckOf(map), 'facilityAuthorship').connections as MutableRecord[])[0], 'to').extra = true }, '$.map.decks[0].facilityAuthorship.connections[0].to.extra'],
    ['section-graph authorship', cloneSectionGraphMap, (map: MutableRecord) => { recordAt(deckOf(map), 'facilityAuthorship').extra = true }, '$.map.decks[0].facilityAuthorship.extra'],
  ] as const)('rejects an unknown key on the strict %s record', (_label, mapFrom, mutate, path) => {
    const map = mapFrom()
    mutate(map)
    expectDiagnostic(map, path)
  })

  it.each([
    ['roomPort', { kind: 'roomPort', roomId: 'room-1', portId: 'port-1', extra: true }],
    ['door', { kind: 'door', roomId: 'room-1', doorId: 'door-1', extra: true }],
    ['junction', { kind: 'junction', junctionId: 'junction-1', extra: true }],
    ['corridorPoint', { kind: 'corridorPoint', corridorId: 'route-1', segmentId: 'segment-1', offset: 0.5, sourcePointId: 'point-1', extra: true }],
    ['free', { kind: 'free', position: { x: 2048, y: 512 }, extra: true }],
  ])('rejects an unknown key on the %s anchor variant', (_kind, anchor) => {
    const map = completeEntityMap()
    ;(deckOf(map).routes as MutableRecord[])[0].startAnchor = anchor
    expectDiagnostic(map, '$.map.decks[0].routes[0].startAnchor.extra')
  })

  it.each([
    ['deck id', (map: MutableRecord) => { deckOf(map).id = ' deck-1' }, '$.map.decks[0].id'],
    ['room type', (map: MutableRecord) => { (deckOf(map).rooms as MutableRecord[])[0].type = '  ' }, '$.map.decks[0].rooms[0].type'],
    ['deck level', (map: MutableRecord) => { deckOf(map).level = 0.5 }, '$.map.decks[0].level'],
    ['rectangle coordinate', (map: MutableRecord) => { recordAt((deckOf(map).rooms as MutableRecord[])[0], 'geometry').x = 0.5 }, '$.map.decks[0].rooms[0].geometry.x'],
    ['point coordinate', (map: MutableRecord) => { ((recordAt((deckOf(map).routes as MutableRecord[])[0], 'path').points as MutableRecord[])[0].position as MutableRecord).x = Number.MAX_SAFE_INTEGER + 1 }, '$.map.decks[0].routes[0].path.points[0].position.x'],
    ['rectangle width', (map: MutableRecord) => { recordAt((deckOf(map).rooms as MutableRecord[])[0], 'geometry').width = 0 }, '$.map.decks[0].rooms[0].geometry.width'],
    ['rectangle height', (map: MutableRecord) => { recordAt((deckOf(map).rooms as MutableRecord[])[0], 'geometry').height = 0 }, '$.map.decks[0].rooms[0].geometry.height'],
    ['route width', (map: MutableRecord) => { (deckOf(map).routes as MutableRecord[])[0].width = 0 }, '$.map.decks[0].routes[0].width'],
    ['room port offset', (map: MutableRecord) => { (((deckOf(map).rooms as MutableRecord[])[0].ports as MutableRecord[])[0]).offset = 1.1 }, '$.map.decks[0].rooms[0].ports[0].offset'],
    ['corridor point offset', (map: MutableRecord) => { (deckOf(map).routes as MutableRecord[])[0].startAnchor = { kind: 'corridorPoint', corridorId: 'route-1', segmentId: 'segment-1', offset: -0.1 } }, '$.map.decks[0].routes[0].startAnchor.offset'],
    ['route clearance', (map: MutableRecord) => { (deckOf(map).routes as MutableRecord[])[0].clearance = -1 }, '$.map.decks[0].routes[0].clearance'],
    ['zone weight', (map: MutableRecord) => { (((deckOf(map).zonePolygons as MutableRecord[])[0].adjacencyConstraints as MutableRecord[])[0]).weight = -0.1 }, '$.map.decks[0].zonePolygons[0].adjacencyConstraints[0].weight'],
    ['layer opacity', (map: MutableRecord) => { (deckOf(map).layers as MutableRecord[])[0].opacity = 1.1 }, '$.map.decks[0].layers[0].opacity'],
    ['layer order', (map: MutableRecord) => { (deckOf(map).layers as MutableRecord[])[0].order = 0.5 }, '$.map.decks[0].layers[0].order'],
    ['polygon ring', (map: MutableRecord) => { (recordAt(recordAt(deckOf(map), 'facilityEnvelope'), 'geometry').polygons as MutableRecord[])[0].outer = [{ x: 0, y: 0 }, { x: 1, y: 0 }] }, '$.map.decks[0].facilityEnvelope.geometry.polygons[0].outer'],
    ['multipolygon', (map: MutableRecord) => { recordAt(recordAt(deckOf(map), 'facilityEnvelope'), 'geometry').polygons = [] }, '$.map.decks[0].facilityEnvelope.geometry.polygons'],
    ['route points', (map: MutableRecord) => { recordAt((deckOf(map).routes as MutableRecord[])[0], 'path').points = [] }, '$.map.decks[0].routes[0].path.points'],
  ])('rejects invalid %s', (_label, mutate, path) => {
    const map = completeEntityMap()
    mutate(map)
    expectDiagnostic(map, path)
  })

  it.each([
    ['closed', (outer: MutableRecord[]) => outer.push(structuredClone(outer[0])), 4],
    ['adjacent duplicate', (outer: MutableRecord[]) => outer.splice(2, 0, structuredClone(outer[1])), 2],
  ] as const)('rejects a %s transport ring before V3 normalization', (_label, mutate, pointIndex) => {
    const map = cloneMap()
    const outer = (recordAt(
      recordAt((map.decks as MutableRecord[])[0], 'facilityEnvelope'),
      'geometry',
    ).polygons as MutableRecord[])[0].outer as MutableRecord[]
    mutate(outer)

    expectDiagnostic(
      map,
      `$.map.decks[0].facilityEnvelope.geometry.polygons[0].outer[${pointIndex}]`,
    )
  })

  it.each([
    ['document', completeEntityMap, (map: MutableRecord) => { delete map.documentId }, '$.map.documentId'],
    ['deck', completeEntityMap, (map: MutableRecord) => { delete deckOf(map).id }, '$.map.decks[0].id'],
    ['envelope', completeEntityMap, (map: MutableRecord) => { delete recordAt(deckOf(map), 'facilityEnvelope').id }, '$.map.decks[0].facilityEnvelope.id'],
    ['structural void', completeEntityMap, (map: MutableRecord) => { delete (deckOf(map).structuralVoids as MutableRecord[])[0].id }, '$.map.decks[0].structuralVoids[0].id'],
    ['zone', completeEntityMap, (map: MutableRecord) => { delete (deckOf(map).zonePolygons as MutableRecord[])[0].id }, '$.map.decks[0].zonePolygons[0].id'],
    ['room', completeEntityMap, (map: MutableRecord) => { delete (deckOf(map).rooms as MutableRecord[])[0].id }, '$.map.decks[0].rooms[0].id'],
    ['room port', completeEntityMap, (map: MutableRecord) => { delete (((deckOf(map).rooms as MutableRecord[])[0].ports as MutableRecord[])[0]).id }, '$.map.decks[0].rooms[0].ports[0].id'],
    ['door', completeEntityMap, (map: MutableRecord) => { delete (deckOf(map).doors as MutableRecord[])[0].id }, '$.map.decks[0].doors[0].id'],
    ['route', completeEntityMap, (map: MutableRecord) => { delete (deckOf(map).routes as MutableRecord[])[0].id }, '$.map.decks[0].routes[0].id'],
    ['route point', completeEntityMap, (map: MutableRecord) => { delete ((recordAt((deckOf(map).routes as MutableRecord[])[0], 'path').points as MutableRecord[])[0]).id }, '$.map.decks[0].routes[0].path.points[0].id'],
    ['route segment', completeEntityMap, (map: MutableRecord) => { delete (recordAt((deckOf(map).routes as MutableRecord[])[0], 'path').segmentIds as unknown[])[0] }, '$.map.decks[0].routes[0].path.segmentIds[0]'],
    ['junction', completeEntityMap, (map: MutableRecord) => { delete (deckOf(map).junctions as MutableRecord[])[0].id }, '$.map.decks[0].junctions[0].id'],
    ['pressure compartment', completeEntityMap, (map: MutableRecord) => { delete (recordAt(deckOf(map), 'pressure').compartments as MutableRecord[])[0].id }, '$.map.decks[0].pressure.compartments[0].id'],
    ['pressure interlock', completeEntityMap, (map: MutableRecord) => { delete (recordAt(deckOf(map), 'pressure').interlockGroups as MutableRecord[])[0].id }, '$.map.decks[0].pressure.interlockGroups[0].id'],
    ['layer', completeEntityMap, (map: MutableRecord) => { delete (deckOf(map).layers as MutableRecord[])[0].id }, '$.map.decks[0].layers[0].id'],
    ['section', cloneSectionGraphMap, (map: MutableRecord) => { delete (recordAt(deckOf(map), 'facilityAuthorship').sections as MutableRecord[])[0].id }, '$.map.decks[0].facilityAuthorship.sections[0].id'],
    ['connection', cloneSectionGraphMap, (map: MutableRecord) => { delete (recordAt(deckOf(map), 'facilityAuthorship').connections as MutableRecord[])[0].id }, '$.map.decks[0].facilityAuthorship.connections[0].id'],
    ['portal', cloneSectionGraphMap, (map: MutableRecord) => { delete recordAt((recordAt(deckOf(map), 'facilityAuthorship').connections as MutableRecord[])[0], 'from').id }, '$.map.decks[0].facilityAuthorship.connections[0].from.id'],
  ] as const)('rejects a missing explicit %s ID', (_label, mapFrom, mutate, path) => {
    const map = mapFrom()
    mutate(map)
    expectDiagnostic(map, path)
  })

  it('requires at least one deck', () => {
    const map = completeEntityMap()
    map.decks = []
    expectDiagnostic(map, '$.map.decks')
  })

  it('requires a positive facility portal width', () => {
    const map = completeEntityMap()
    const deck = deckOf(map)
    const geometry = recordAt(deck, 'facilityEnvelope').geometry
    deck.facilityAuthorship = {
      kind: 'section-graph',
      compilerVersion: 1,
      sections: [
        { id: 'section-a', role: 'a', geometry },
        { id: 'section-b', role: 'b', geometry },
      ],
      connections: [{
        id: 'connection-1', kind: 'sealed-neck', geometry,
        from: {
          id: 'portal-a', sectionId: 'section-a', position: { x: 0, y: 0 },
          width: 0, pressureBoundary: false,
        },
        to: {
          id: 'portal-b', sectionId: 'section-b', position: { x: 1024, y: 0 },
          width: 256, pressureBoundary: false,
        },
      }],
    }
    expectDiagnostic(
      map,
      '$.map.decks[0].facilityAuthorship.connections[0].from.width',
    )
  })

  it('contains the route segment-count invariant at the constructor boundary', () => {
    const map = completeEntityMap()
    recordAt((deckOf(map).routes as MutableRecord[])[0], 'path').segmentIds = []
    const diagnostics = diagnosticsFrom(importGeneratedMapToV3({ format: 'map-json-v2', map }))
    expect(diagnostics).toContainEqual({ path: '$', message: expect.stringContaining('segment') })
  })

  it.each([
    ['pressure', (deck: MutableRecord) => { recordAt(deck, 'pressure').version = 1 }, '$.map.decks[0].pressure.version'],
    ['route profile', (deck: MutableRecord) => { recordAt((deck.routes as MutableRecord[])[0], 'profile').version = 2 }, '$.map.decks[0].routes[0].profile.version'],
    ['facility compiler', (deck: MutableRecord) => {
      deck.facilityAuthorship = { kind: 'section-graph', compilerVersion: 2, sections: [], connections: [] }
    }, '$.map.decks[0].facilityAuthorship.compilerVersion'],
  ])('requires the exact %s version', (_label, mutate, path) => {
    const map = completeEntityMap()
    mutate(deckOf(map))
    expectDiagnostic(map, path)
  })
})

describe('MapJSON v2 section-graph boundary', () => {
  function deckOf(map: MutableRecord): MutableRecord {
    return (map.decks as MutableRecord[])[0]
  }

  function graphOf(map: MutableRecord): MutableRecord {
    return recordAt(deckOf(map), 'facilityAuthorship')
  }

  function expectRootDiagnostic(map: unknown, message: string): void {
    expect(diagnosticsFrom(importGeneratedMapToV3({ format: 'map-json-v2', map }))).toContainEqual({
      path: '$',
      message: expect.stringContaining(message),
    })
  }

  function throwingArray(length: number, message: string): unknown[] {
    return new Proxy(Array(length), {
      get(target, property, receiver) {
        if (property === '0') throw new Error(message)
        return Reflect.get(target, property, receiver)
      },
      getOwnPropertyDescriptor(target, property) {
        if (property === '0') {
          return { configurable: true, enumerable: true, get: () => { throw new Error(message) } }
        }
        return Reflect.getOwnPropertyDescriptor(target, property)
      },
      ownKeys(target) {
        return ['0', ...Reflect.ownKeys(target).filter(key => key !== '0')]
      },
    })
  }

  it('preserves complete section, portal, room, route, pressure, and layer semantics', () => {
    const document = documentFrom(importGeneratedMapToV3({
      format: 'map-json-v2',
      map: sectionGraphFixture,
    }))
    const deck = document.decks[0]

    expect(deck.facilityAuthorship).toEqual(sectionGraphFixture.decks[0].facilityAuthorship)
    expect(deck.rooms[0].facilitySectionId).toBe('section-command')
    expect(deck.routes[0].profile).toEqual(sectionGraphFixture.decks[0].routes[0].profile)
    expect(deck.pressure?.compartments).toEqual(sectionGraphFixture.decks[0].pressure.compartments)
    expect(deck.layers[0].elements).toEqual(sectionGraphFixture.decks[0].layers[0].elements)
  })

  it.each([
    ['room section membership', (deck: MutableRecord) => { delete (deck.rooms as MutableRecord[])[0].facilitySectionId }, 'Room room-command has a dangling facility section reference'],
    ['section-graph zones', (deck: MutableRecord) => { deck.zonePolygons = [{ id: 'zone', role: 'invalid', geometry: recordAt(deck, 'facilityEnvelope').geometry, adjacencyConstraints: [] }] }, 'Section-graph deck deck-main must not contain zones or room zone references'],
    ['room zone membership', (deck: MutableRecord) => { (deck.rooms as MutableRecord[])[0].zoneId = 'zone' }, 'Room room-command has a dangling zone reference'],
    ['stale envelope', (deck: MutableRecord) => { ((recordAt(recordAt(deck, 'facilityEnvelope'), 'geometry').polygons as MutableRecord[])[0].outer as MutableRecord[])[0].x = -256 }, 'facility-envelope-stale'],
    ['pressure reciprocity', (deck: MutableRecord) => { (recordAt(deck, 'pressure').compartments as MutableRecord[])[1].facilitySectionIds = [] }, 'Facility section section-command has a non-reciprocal pressure link'],
    ['missing layer participation', (deck: MutableRecord) => { (deck.layers as MutableRecord[])[0].elements = ((deck.layers as MutableRecord[])[0].elements as MutableRecord[]).filter(element => element.id !== 'section-command') }, 'facilitySection section-command must appear exactly once in a layer'],
    ['duplicate layer participation', (deck: MutableRecord) => { ((deck.layers as MutableRecord[])[0].elements as MutableRecord[]).push({ kind: 'facilitySection', id: 'section-command' }) }, 'Duplicate layer element id in layer-structure: section-command'],
  ])('contains invalid %s at the constructor boundary', (_label, mutate, message) => {
    const map = cloneSectionGraphMap()
    mutate(deckOf(map))
    expectRootDiagnostic(map, message)
  })

  it('requires pressure data in the V2 schema', () => {
    const map = cloneSectionGraphMap()
    delete deckOf(map).pressure
    expectDiagnostic(map, '$.map.decks[0].pressure')
  })

  it('requires pressure topology version 2 in the V2 schema', () => {
    const map = cloneSectionGraphMap()
    recordAt(deckOf(map), 'pressure').version = 1
    expectDiagnostic(map, '$.map.decks[0].pressure.version')
  })

  it('rejects deck 17 before reading deck element zero', () => {
    const map = cloneSectionGraphMap()
    map.decks = throwingArray(17, 'deck element was read')
    expectRootDiagnostic(map, 'facility-validator-cardinality-budget')
  })

  it('rejects 33 connection sources and their 66 portals before reading source zero', () => {
    const map = cloneSectionGraphMap()
    graphOf(map).sections = []
    graphOf(map).connections = throwingArray(33, 'connection source was read')
    expectRootDiagnostic(map, 'facility-compiler-source-budget')
  })

  it.each([
    ['rooms', 513, 'facility-validator-cardinality-budget'],
    ['routes', 513, 'facility-validator-cardinality-budget'],
  ] as const)('rejects %s cardinality before reading entity zero', (key, length, message) => {
    const map = cloneSectionGraphMap()
    deckOf(map)[key] = throwingArray(length, `${key} element was read`)
    expectRootDiagnostic(map, message)
  })

  it('rejects cumulative route point 8,193 before reading point zero', () => {
    const map = cloneSectionGraphMap()
    const first = (deckOf(map).routes as MutableRecord[])[0]
    const second = structuredClone(first)
    first.id = 'route-a'
    second.id = 'route-b'
    recordAt(first, 'path').points = throwingArray(4_096, 'first route point was read')
    recordAt(first, 'path').segmentIds = Array(4_095)
    recordAt(second, 'path').points = throwingArray(4_097, 'second route point was read')
    recordAt(second, 'path').segmentIds = Array(4_096)
    deckOf(map).routes = [first, second]
    expectRootDiagnostic(map, 'facility-validator-cardinality-budget')
  })

  it('rejects geometry/traversal entry 32,769 before reading point zero', () => {
    const map = cloneSectionGraphMap()
    const section = (graphOf(map).sections as MutableRecord[])[0]
    ;(recordAt(section, 'geometry').polygons as MutableRecord[])[0].outer = throwingArray(
      32_769,
      'geometry point was read',
    )
    expectRootDiagnostic(map, 'facility-validator-cardinality-budget')
  })

  it('rejects split cumulative outer and hole entries before reading outer point zero', () => {
    const map = cloneSectionGraphMap()
    const section = (graphOf(map).sections as MutableRecord[])[0]
    ;(recordAt(section, 'geometry').polygons as MutableRecord[])[0] = {
      outer: throwingArray(16_384, 'outer geometry point was read'),
      holes: [throwingArray(16_385, 'hole geometry point was read')],
    }
    expectRootDiagnostic(map, 'facility-validator-cardinality-budget')
  })

  it('accounts for each aliased deck occurrence before reading geometry points', () => {
    const map = cloneMap()
    const deck = (map.decks as MutableRecord[])[0]
    deck.facilityAuthorship = {
      kind: 'section-graph', compilerVersion: 1, sections: [], connections: [],
    }
    ;(recordAt(recordAt(deck, 'facilityEnvelope'), 'geometry').polygons as MutableRecord[])[0]
      .outer = throwingArray(16_381, 'aliased geometry point was read')
    map.decks = [deck, deck]

    expectRootDiagnostic(map, 'facility-validator-cardinality-budget')
  })

  it('reserves the generated provenance stage in the exact traversal boundary', () => {
    const map = cloneMap()
    const deck = deckOf(map)
    deck.facilityAuthorship = {
      kind: 'section-graph', compilerVersion: 1, sections: [], connections: [],
    }
    ;(recordAt(recordAt(deck, 'facilityEnvelope'), 'geometry').polygons as MutableRecord[])[0]
      .outer = throwingArray(32_765, 'boundary geometry point was read')

    expectRootDiagnostic(map, 'facility-validator-cardinality-budget')
  })

  it('contains compiler live-storage overflow', () => {
    const map = cloneSectionGraphMap()
    const outer: MutableRecord[] = [{ x: 0, y: 256 }]
    for (let x = 1; x <= 4_096; x += 1) outer.push({ x: x * 256, y: 256 })
    for (let y = 2; y <= 1_024; y += 1) outer.push({ x: 4_096 * 256, y: y * 256 })
    for (let x = 4_095; x >= 1; x -= 1) outer.push({ x: x * 256, y: 1_024 * 256 })
    outer.push({ x: 256, y: 0 }, { x: 512, y: 0 }, { x: 512, y: 512 }, { x: 0, y: 512 })
    ;(graphOf(map).sections as MutableRecord[])[0].geometry = { polygons: [{ outer, holes: [] }] }
    expectRootDiagnostic(map, 'facility-compiler-live-storage-budget')
  })

  it('contains compiler work overflow', () => {
    const map = cloneSectionGraphMap()
    ;(graphOf(map).sections as MutableRecord[])[0].geometry = {
      polygons: [{
        outer: [
          { x: 0, y: 0 }, { x: 1_048_576, y: 0 },
          { x: 1_048_576, y: 262_144 }, { x: 0, y: 262_144 },
        ],
        holes: [],
      }],
    }
    expectRootDiagnostic(map, 'facility-compiler-work-budget')
  })

  it('reads stateful decks and nested route points exactly once', () => {
    const map = cloneSectionGraphMap()
    const decks = map.decks
    const path = recordAt(((decks as MutableRecord[])[0].routes as MutableRecord[])[0], 'path')
    const points = path.points
    let deckReads = 0
    let pointReads = 0
    Object.defineProperty(map, 'decks', {
      enumerable: true,
      get() {
        deckReads += 1
        return deckReads === 1 ? decks : throwingArray(17, 'second decks value was used')
      },
    })
    Object.defineProperty(path, 'points', {
      enumerable: true,
      get() {
        pointReads += 1
        return pointReads === 1 ? points : throwingArray(8_193, 'second points value was used')
      },
    })

    expect(documentFrom(importGeneratedMapToV3({ format: 'map-json-v2', map })).decks).toHaveLength(1)
    expect({ deckReads, pointReads }).toEqual({ deckReads: 1, pointReads: 1 })
  })

  it('contains nested snapshot access failures as root boundary errors', () => {
    const map = cloneSectionGraphMap()
    Object.defineProperty(deckOf(map), 'rooms', {
      enumerable: true,
      get() {
        throw new Error('rooms getter failed')
      },
    })

    expect(importGeneratedMapToV3({ format: 'map-json-v2', map })).toEqual({
      success: false,
      diagnostics: [{ path: '$', message: 'boundary_error: rooms getter failed' }],
    })
  })
})

describe('MapJSON v2 metadata boundary', () => {
  it.each(requiredIntegerMetrics)('accepts a non-negative safe integer for required %s', field => {
    const map = cloneMap()
    metricsOf(map)[field] = Number.MAX_SAFE_INTEGER
    expectAccepted(map)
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
    expectAccepted(map)
  })

  it.each(finiteMetrics)('accepts finite metric %s', field => {
    const map = cloneMap()
    metricsOf(map)[field] = -0.5
    expectAccepted(map)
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
      expectAccepted(map)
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
      expectAccepted(map)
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
      expectAccepted(map)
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
    expectAccepted(map)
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
    expectAccepted(map)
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
    expectAccepted(accepted)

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

describe('generated Map V3 V1 compatibility and round trips', () => {
  const v1Cases = [
    ['active', 'map-json-v1' as const, activeV1Map],
    ['legacy', 'legacy-map-json-v1' as const, () => structuredClone(legacyFixture)],
  ] as const

  const allSuccessfulCases = [
    ['V2 envelope', 'map-json-v2' as const, () => structuredClone(envelopeFixture)],
    ['V2 section graph', 'map-json-v2' as const, () => structuredClone(sectionGraphFixture)],
    ...v1Cases,
  ] as const

  it.each(v1Cases)('matches explicit old-importer migration for %s input', (_label, format, mapFrom) => {
    const input = { format, map: mapFrom() }
    const imported = importGeneratedMap(input)
    if (!imported.success) throw new Error(JSON.stringify(imported.diagnostics))
    const expected = migrateMapDocumentV2ToV3(imported.document)
    const actual = documentFrom(importGeneratedMapToV3(input))
    expect(normalizedDocumentJson(actual)).toBe(normalizedDocumentJson(expected))
  })

  it('leaves the existing importer V1-only and returning schema V2', () => {
    expect(importGeneratedMap({ format: 'map-json-v2', map: envelopeFixture })).toMatchObject({
      success: false,
    })
    for (const [, format, mapFrom] of v1Cases) {
      const imported = importGeneratedMap({ format, map: mapFrom() })
      expect(imported).toMatchObject({ success: true, document: { schemaVersion: 2 } })
    }
  })

  it('contains migration failure when a valid V1 import has 17 decks', () => {
    const map = structuredClone(legacyFixture)
    const emptyDeck = { ...map.decks[0], rooms: [], connectors: [], junctions: [] }
    map.decks = Array.from({ length: 17 }, (_, index) => ({
      ...structuredClone(emptyDeck),
      index,
      label: `Deck ${index + 1}`,
    }))
    const input = { format: 'legacy-map-json-v1' as const, map }

    const imported = importGeneratedMap(input)
    if (!imported.success) throw new Error(JSON.stringify(imported.diagnostics))
    expect(imported.document.schemaVersion).toBe(2)
    expect(imported.document.decks).toHaveLength(17)
    expect(importGeneratedMapToV3(input)).toEqual({
      success: false,
      diagnostics: [{
        path: '$',
        message: 'facility-validator-cardinality-budget: document has more than 16 decks',
      }],
    })
  })

  it.each(allSuccessfulCases)('does not mutate %s input and returns frozen disjoint output', (
    _label,
    format,
    mapFrom,
  ) => {
    const input = { format, map: mapFrom() }
    const before = structuredClone(input)
    const document = documentFrom(importGeneratedMapToV3(input))

    expect(input).toEqual(before)
    assertDeepFrozen(document)
    expectIdentityDisjoint(input, document)
  })

  it.each([
    ['invalid V2', () => {
      const map = structuredClone(envelopeFixture) as unknown as MutableRecord
      map.version = '2.0.1'
      return { format: 'map-json-v2' as const, map }
    }],
    ['invalid V2 section graph', () => {
      const map = structuredClone(sectionGraphFixture) as unknown as MutableRecord
      map.version = '2.0.1'
      return { format: 'map-json-v2' as const, map }
    }],
    ['invalid active V1', () => {
      const map = activeV1Map()
      delete map.decks[0].geometry
      return { format: 'map-json-v1' as const, map }
    }],
    ['invalid legacy V1', () => {
      const map = structuredClone(legacyFixture)
      map.version = '2.0.0'
      return { format: 'legacy-map-json-v1' as const, map }
    }],
  ] as const)('does not mutate %s failure input', (_label, inputFrom) => {
    const input = inputFrom()
    const before = structuredClone(input)
    expect(importGeneratedMapToV3(input).success).toBe(false)
    expect(input).toEqual(before)
  })

  it.each(v1Cases)('returns unchanged old-importer diagnostics for invalid %s input', (
    _label,
    format,
    mapFrom,
  ) => {
    const map = mapFrom()
    map.version = '2.0.0'
    const input = { format, map }
    const before = structuredClone(input)
    expect(importGeneratedMapToV3(input)).toEqual(importGeneratedMap(input))
    expect(input).toEqual(before)
  })

  it.each([
    ['envelope', envelopeFixture],
    ['section graph', sectionGraphFixture],
  ] as const)('preserves the normalized V3 hash across %s V2 transport JSON', (_label, map) => {
    const original = documentFrom(importGeneratedMapToV3({ format: 'map-json-v2', map }))
    const transported = JSON.parse(JSON.stringify(map))
    const reparsed = documentFrom(importGeneratedMapToV3({ format: 'map-json-v2', map: transported }))
    expect(normalizedDocumentHash(reparsed)).toBe(normalizedDocumentHash(original))
  })

  it.each(allSuccessfulCases)('reopens persisted %s output without fingerprint drift', (
    _label,
    format,
    mapFrom,
  ) => {
    const document = documentFrom(importGeneratedMapToV3({ format, map: mapFrom() }))
    const reparsed = parseMapDocumentV3Json(serializeMapDocumentV3(document))
    expect(reparsed.ok).toBe(true)
    if (!reparsed.ok) throw new Error(JSON.stringify(reparsed.diagnostics))
    expect(normalizedDocumentJson(reparsed.document)).toBe(normalizedDocumentJson(document))
    expect(normalizedDocumentHash(reparsed.document)).toBe(normalizedDocumentHash(document))
  })
})

function acceptedPairFrom(result: AcceptedGeneratedMapV2Result) {
  expect(result.success).toBe(true)
  if (!result.success) throw new Error(JSON.stringify(result.diagnostics))
  return result.accepted
}

describe('dedicated generated Map V2 acceptance ownership', () => {
  it('returns the exact accepted-result shape with one detached frozen payload/document pair', () => {
    const source = structuredClone(envelopeFixture) as MapJSONV2
    const before = structuredClone(source)
    const result = acceptGeneratedMapV2(source)

    expect(Object.keys(result)).toEqual(['success', 'accepted'])
    const accepted = acceptedPairFrom(result)
    expect(Object.keys(accepted)).toEqual(['payload', 'document'])
    expect(accepted.payload).toEqual(before)
    expect(accepted.document.decks[0]).toEqual(accepted.payload.decks[0])
    expect(source).toEqual(before)
    assertDeepFrozen(accepted.payload)
    assertDeepFrozen(accepted.document)
    expectIdentityDisjoint(source, accepted.payload)
    expectIdentityDisjoint(source, accepted.document)
    expectIdentityDisjoint(accepted.payload, accepted.document)

    source.meta.name = 'mutated source'
    expect(accepted.payload.meta.name).toBe(before.meta.name)
    expect(accepted.document.decks[0].name).toBe(before.decks[0].name)
  })

  it('reads stateful payload properties once and pairs the document with that snapshot', () => {
    const source = structuredClone(envelopeFixture) as MapJSONV2
    const decks = source.decks
    let deckReads = 0
    Object.defineProperty(source, 'decks', {
      enumerable: true,
      get() {
        deckReads += 1
        return deckReads === 1 ? decks : []
      },
    })

    const accepted = acceptedPairFrom(acceptGeneratedMapV2(source))
    expect(deckReads).toBe(1)
    expect(accepted.payload.decks).toHaveLength(1)
    expect(accepted.document.decks[0].id).toBe(accepted.payload.decks[0].id)
  })

  it('returns exact dedicated diagnostics without a mixed-dispatch map prefix', () => {
    const map = structuredClone(envelopeFixture) as unknown as Record<string, unknown>
    map.version = '2.0.1'

    expect(acceptGeneratedMapV2(map)).toEqual({
      success: false,
      diagnostics: [{
        path: '$.version',
        message: 'Invalid input: expected "2.0.0"',
      }],
    })
  })

  it('has a V2-only runtime import boundary', () => {
    const source = readFileSync(new URL('../generatedMapV2Acceptance.ts', import.meta.url), 'utf8')
    expect(source).not.toMatch(/generatedMapImporter/)
    expect(source).not.toMatch(/generatedMapV3Importer/)
    expect(source).not.toMatch(/mapDocumentMigration/)
  })
})

describe('candidate acceptance session identity', () => {
  it('resolves only the exact accepted payload identity', () => {
    const session = createCandidateAcceptanceSession()
    const result = session.accept(structuredClone(envelopeFixture) as MapJSONV2)
    expect(result.success).toBe(true)
    if (!result.success) throw new Error(result.diagnostics.join('\n'))

    const accepted = session.resolve(result.payload)
    expect(accepted.payload).toBe(result.payload)
    expect(session.resolve(result.payload)).toBe(accepted)
    expect(() => session.resolve(structuredClone(result.payload))).toThrow(
      'Candidate payload was not accepted by this session',
    )
    expect(() => session.resolve(envelopeFixture as MapJSONV2)).toThrow(
      'Candidate payload was not accepted by this session',
    )
  })

  it('keeps structurally equal accepted payload identities paired separately', () => {
    const session = createCandidateAcceptanceSession()
    const first = session.accept(structuredClone(envelopeFixture) as MapJSONV2)
    const second = session.accept(structuredClone(envelopeFixture) as MapJSONV2)
    if (!first.success || !second.success) throw new Error('Expected both candidates to be accepted')

    expect(first.payload).toEqual(second.payload)
    expect(first.payload).not.toBe(second.payload)
    expect(session.resolve(first.payload)).not.toBe(session.resolve(second.payload))
    expect(session.resolve(first.payload).document).not.toBe(session.resolve(second.payload).document)
  })

  it('formats candidate diagnostics without retaining rejected payloads', () => {
    const session = createCandidateAcceptanceSession()
    const map = structuredClone(envelopeFixture) as unknown as MapJSONV2 & { version: string }
    map.version = '2.0.1'

    expect(session.accept(map)).toEqual({
      success: false,
      diagnostics: ['$.version: Invalid input: expected "2.0.0"'],
    })
    expect(() => session.resolve(map)).toThrow('Candidate payload was not accepted by this session')
  })
})
