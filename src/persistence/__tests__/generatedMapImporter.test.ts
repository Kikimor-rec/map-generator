import { describe, expect, it } from 'vitest'

import { createMapDocumentV2 } from '../../domain/mapDocumentV2'
import { generateMap } from '../../generators/generator'
import type { MapJSON } from '../../generators/types'
import { GENERATION_CORPUS } from '../../testing/generationCorpus'
import { createStrictTestProductionGenerationDependencies } from '../../testing/productionGenerationDependencies'
import { acceptGeneratedMapV2 } from '../generatedMapV2Acceptance'
import { projectEnvelopeAuthoredV3ToV2 } from '../../domain/mapDocumentProjection'
import { stableHash } from '../../testing/stableJson'
import mixedFixture from '../__fixtures__/legacy/mixed.json'
import physicalFixture from '../__fixtures__/legacy/prefixed-physical.json'
import roomRouteFixture from '../__fixtures__/legacy/room-route.json'
import {
  importGeneratedMap,
  type GeneratedMapImportDiagnostic,
  type GeneratedMapImportResult,
} from '../generatedMapImporter'

const _sourceCompatibleDiagnostic: GeneratedMapImportDiagnostic = {
  path: '$',
  message: 'source-compatible type re-export',
}
void _sourceCompatibleDiagnostic

function documentFrom(result: GeneratedMapImportResult) {
  if (!result.success) throw new Error(JSON.stringify(result.diagnostics))
  expect(result.success).toBe(true)
  return result.document
}

function activeMap() {
  const map = structuredClone(roomRouteFixture)
  const deck = map.decks[0]
  Object.assign(deck.rooms[0], {
    ports: [{
      id: 'active-port-a', x: 80, y: 80, wall: 'right', connectorId: 'legacy-route',
    }],
    tags: ['  exact tag  '],
    circulationRole: '  exact circulation  ',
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
          outer: [{ x: 0, y: 0 }, { x: 10240, y: 0 }, { x: 10240, y: 5120 }, { x: 0, y: 5120 }],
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

function diagnosticsFrom(result: GeneratedMapImportResult) {
  expect(result.success).toBe(false)
  return result.success ? [] : result.diagnostics
}

describe.each(GENERATION_CORPUS)('active generated import: $id', fixture => {
  it('is deterministic and survives a canonical JSON round trip', () => {
    const generated = generateMap(
      fixture.request,
      createStrictTestProductionGenerationDependencies('2026-08-03T00:00:00.000Z'),
    )
    expect(generated.success).toBe(true)
    expect(generated.map).toBeDefined()

    const firstAccepted = acceptGeneratedMapV2(generated.map)
    const secondAccepted = acceptGeneratedMapV2(generated.map)
    if (!firstAccepted.success || !secondAccepted.success) throw new Error('V2 acceptance failed')
    const first = projectEnvelopeAuthoredV3ToV2(firstAccepted.accepted.document)
    const second = projectEnvelopeAuthoredV3ToV2(secondAccepted.accepted.document)
    const reparsed = createMapDocumentV2(JSON.parse(JSON.stringify(first)))

    expect(first.archetype).toBe(fixture.request.archetype)
    expect(stableHash(first)).toBe(stableHash(second))
    expect(stableHash(reparsed)).toBe(stableHash(first))
    expect(first.decks[0].rooms.map(room => room.id)).toEqual(
      generated.map!.decks[0].rooms.map(room => room.id)
    )
    expect(first.decks[0].routes.map(route => route.id)).toEqual(
      generated.map!.decks[0].routes.map(route => route.id)
    )
    expect(first.decks[0].routes.flatMap(route => route.path.points).every(point => !point.locked))
      .toBe(true)

    const pressure = first.decks[0].pressure
    expect(pressure).toBeDefined()
    for (const hatchId of pressure?.exteriorHatchDoorIds ?? []) {
      const hatch = first.decks[0].doors.find(door => door.id === hatchId)
      expect(hatch).toMatchObject({ pressureRole: 'outer-hatch', exterior: true })
      expect(pressure?.interlockGroups.some(group => group.outerDoorId === hatchId)).toBe(true)
    }
  })
})

describe('generated bridge validation', () => {
  it('preserves unknown extensible semantic strings', () => {
    const map = structuredClone(roomRouteFixture)
    map.decks[0].rooms[0].roomType = '  unknown room semantic  '
    map.decks[0].connectors[0].kind = '  unknown route semantic  '
    const document = documentFrom(importGeneratedMap({ format: 'legacy-map-json-v1', map }))
    expect(document.decks[0].rooms[0].type).toBe('  unknown room semantic  ')
    expect(document.decks[0].routes[0].kind).toBe('  unknown route semantic  ')
    expect(document.decks[0].zonePolygons[0].role).toBe('unknown-zone-role')
  })

  it('rejects stable IDs with surrounding whitespace instead of trimming them', () => {
    const map = structuredClone(roomRouteFixture)
    map.decks[0].rooms[0].id = ' legacy-room-a '
    expect(diagnosticsFrom(importGeneratedMap({ format: 'legacy-map-json-v1', map }))).toContainEqual(
      expect.objectContaining({ path: '$.map.decks[0].rooms[0].id' })
    )
  })

  it.each([
    { format: 'map-json-v1', map: { version: '2.0.0' } },
    { format: 'future-map-json', map: roomRouteFixture },
    { format: 'map-json-v1', map: null },
  ])('rejects wrong versions, tags, and malformed maps', input => {
    const result = importGeneratedMap(input)
    expect(result.success).toBe(false)
    if (!result.success) expect(result.diagnostics[0].path).toMatch(/^\$/)
  })

  it('rejects a missing representation only at the active boundary', () => {
    const map = structuredClone(roomRouteFixture)
    expect(importGeneratedMap({ format: 'map-json-v1', map })).toMatchObject({ success: false })
    expect(importGeneratedMap({ format: 'legacy-map-json-v1', map })).toMatchObject({ success: true })
  })

  it('uses the active discriminator even when the id has the historical physical prefix', () => {
    const map = activeMap()
    map.decks[0].connectors[0].id = 'corridor-edge-explicit-room-route'
    Object.assign(map.decks[0].connectors[0], { representation: 'room-route-v1' })

    const document = documentFrom(importGeneratedMap({ format: 'map-json-v1', map }))
    expect(document.decks[0].routes[0].startAnchor.kind).toBe('roomPort')
  })

  it('requires active anchors and rejects diagonal paths without repairing them', () => {
    const missingAnchor = activeMap()
    const connector = missingAnchor.decks[0].connectors[0] as typeof missingAnchor.decks[0]['connectors'][0] & {
      startAnchor?: unknown
    }
    delete connector.startAnchor
    expect(diagnosticsFrom(importGeneratedMap({ format: 'map-json-v1', map: missingAnchor }))).toContainEqual(
      expect.objectContaining({ path: '$.map.decks[0].connectors[0].startAnchor' })
    )

    const diagonal = activeMap()
    diagonal.decks[0].connectors[0].path[1] = { x: 160, y: 100 }
    Object.assign(diagonal.decks[0].connectors[0], {
      endAnchor: { kind: 'free', position: { x: 160, y: 100 } },
    })
    expect(diagnosticsFrom(importGeneratedMap({ format: 'map-json-v1', map: diagonal }))).toContainEqual(
      expect.objectContaining({ path: '$.map.decks[0].connectors[0].path[1]' })
    )
  })

  it('returns exact source paths for endpoint, room-port, and junction coordinate mismatches', () => {
    const endpoint = activeMap()
    Object.assign(endpoint.decks[0].connectors[0], {
      startAnchor: { kind: 'free', position: { x: 81, y: 80 } },
    })
    expect(diagnosticsFrom(importGeneratedMap({ format: 'map-json-v1', map: endpoint }))).toContainEqual(
      expect.objectContaining({ path: '$.map.decks[0].connectors[0].startAnchor.position' })
    )

    const roomPort = activeMap()
    Object.assign(roomPort.decks[0].connectors[0], {
      startAnchor: {
        kind: 'roomPort', roomId: 'legacy-room-a', portId: 'active-port-a',
        position: { x: 80, y: 81 },
      },
    })
    roomPort.decks[0].connectors[0].path[0] = { x: 80, y: 81 }
    expect(diagnosticsFrom(importGeneratedMap({ format: 'map-json-v1', map: roomPort }))).toContainEqual(
      expect.objectContaining({
        path: '$.map.decks[0].connectors[0].startAnchor.position',
        message: expect.stringContaining('port active-port-a coordinates'),
      })
    )

    const junction = activeMap()
    junction.decks[0].junctions.push({
      id: 'junction-1', x: 80, y: 80, connectorIds: ['legacy-route'], type: 'hub',
    })
    Object.assign(junction.decks[0].connectors[0], {
      startAnchor: { kind: 'junction', junctionId: 'junction-1', position: { x: 80, y: 81 } },
    })
    junction.decks[0].connectors[0].path[0] = { x: 80, y: 81 }
    expect(diagnosticsFrom(importGeneratedMap({ format: 'map-json-v1', map: junction }))).toContainEqual(
      expect.objectContaining({
        path: '$.map.decks[0].connectors[0].startAnchor.position',
        message: expect.stringContaining('junction junction-1 coordinates'),
      })
    )
  })

  it('rejects corridorPoint occurrences that disagree in position', () => {
    const map = activeMap()
    Object.assign(map.decks[0].connectors[0], {
      endAnchor: { kind: 'corridorPoint', pointId: 'shared-point', position: { x: 160, y: 80 } },
    })
    Object.assign(map.decks[0], {
      connectors: [...map.decks[0].connectors, {
        id: 'second-route', fromRoomId: 'legacy-room-a', toRoomId: 'legacy-room-b',
        kind: 'corridor', path: [{ x: 160, y: 81 }, { x: 200, y: 81 }], width: 40,
        representation: 'physical-topology-edge-v1',
        startAnchor: {
          kind: 'corridorPoint', pointId: 'shared-point', position: { x: 160, y: 81 },
        },
        endAnchor: { kind: 'free', position: { x: 200, y: 81 } },
      }],
    })
    expect(diagnosticsFrom(importGeneratedMap({ format: 'map-json-v1', map }))).toContainEqual(
      expect.objectContaining({ path: '$.map.decks[0].connectors[1].startAnchor.position' })
    )
  })

  it('preserves paired corridor point ids as canonical source metadata', () => {
    const map = activeMap()
    Object.assign(map.decks[0].connectors[0], {
      endAnchor: {
        kind: 'corridorPoint', pointId: 'Production Point ID', position: { x: 160, y: 80 },
      },
    })
    map.decks[0].connectors.push({
      id: 'second-route', fromRoomId: 'legacy-room-a', toRoomId: 'legacy-room-b',
      kind: 'corridor', path: [{ x: 160, y: 80 }, { x: 200, y: 80 }], width: 40,
      representation: 'physical-topology-edge-v1',
      startAnchor: {
        kind: 'corridorPoint', pointId: 'Production Point ID', position: { x: 160, y: 80 },
      },
      endAnchor: { kind: 'free', position: { x: 200, y: 80 } },
    })

    const routes = documentFrom(importGeneratedMap({ format: 'map-json-v1', map })).decks[0].routes
    expect(routes[0].endAnchor).toMatchObject({
      kind: 'corridorPoint',
      corridorId: 'second-route',
      sourcePointId: 'Production Point ID',
    })
    expect(routes[1].startAnchor).toMatchObject({
      kind: 'corridorPoint',
      corridorId: 'legacy-route',
      sourcePointId: 'Production Point ID',
    })
  })

  it('uses an unpaired source point id as its junction id and rejects collisions', () => {
    const map = activeMap()
    Object.assign(map.decks[0].connectors[0], {
      endAnchor: {
        kind: 'corridorPoint', pointId: 'unpaired-production-point', position: { x: 160, y: 80 },
      },
    })
    const document = documentFrom(importGeneratedMap({ format: 'map-json-v1', map }))
    expect(document.decks[0].routes[0].endAnchor).toEqual({
      kind: 'junction', junctionId: 'unpaired-production-point',
    })
    expect(document.decks[0].junctions).toContainEqual(expect.objectContaining({
      id: 'unpaired-production-point',
    }))

    map.decks[0].junctions.push({
      id: 'unpaired-production-point', x: 200, y: 80, connectorIds: [], type: 'hub',
    })
    expect(diagnosticsFrom(importGeneratedMap({ format: 'map-json-v1', map }))).toContainEqual(
      expect.objectContaining({ message: expect.stringContaining('Duplicate stable id') })
    )
  })

  it('preserves room metadata and exact generation provenance', () => {
    const map = activeMap()
    map.decks[0].rooms[0].isExterior = true
    const document = documentFrom(importGeneratedMap({ format: 'map-json-v1', map }))
    expect(document.decks[0].rooms[0]).toMatchObject({
      zoneId: 'unknown-zone-role',
      exterior: true,
      tags: ['  exact tag  '],
      circulationRole: '  exact circulation  ',
    })
    expect(document.provenance).toMatchObject({
      seed: map.meta.seed,
      subtype: map.meta.subtype,
      sizeTier: map.meta.sizeTier,
      generatedAt: map.meta.generatedAt,
    })
  })

  it('preserves a true bulkhead boundary without compartment endpoints', () => {
    const map = activeMap()
    Object.assign(map.decks[0].rooms[0].ports[0], {
      doorType: '  armored bulkhead  ',
      pressureRole: 'bulkhead',
      pressureBoundary: true,
    })
    const door = documentFrom(importGeneratedMap({ format: 'map-json-v1', map }))
      .decks[0].doors.find(candidate => candidate.portId === 'active-port-a')
    expect(door).toMatchObject({
      semantic: '  armored bulkhead  ',
      pressureBoundary: true,
      pressureRole: 'bulkhead',
    })
    expect(door).not.toHaveProperty('fromCompartmentId')
    expect(door).not.toHaveProperty('toCompartmentId')
  })

  it('preserves an internal interlock group without an outer hatch', () => {
    const map = activeMap()
    Object.assign(map.decks[0], {
      rooms: [
        {
          id: 'left-room', roomType: 'hab', label: 'Left', x: 0, y: 40,
          width: 80, height: 80, gridX: 0, gridY: 1, gridWidth: 2, gridHeight: 2,
          zone: 'unknown-zone-role', ports: [], isExterior: false,
          pressureCompartmentId: 'left-compartment',
        },
        {
          id: 'chamber-room', roomType: 'airlock', label: 'Chamber', x: 80, y: 40,
          width: 80, height: 80, gridX: 2, gridY: 1, gridWidth: 2, gridHeight: 2,
          zone: 'unknown-zone-role', isExterior: false, pressureCompartmentId: 'chamber-compartment',
          ports: [
            {
              id: 'inner-left', x: 80, y: 80, wall: 'left', connectorId: null,
              pressureRole: 'inner-hatch', pressureBoundary: true,
              interlockGroupId: 'internal-interlock',
              fromCompartmentId: 'left-compartment', toCompartmentId: 'chamber-compartment',
            },
            {
              id: 'inner-right', x: 160, y: 80, wall: 'right', connectorId: null,
              pressureRole: 'inner-hatch', pressureBoundary: true,
              interlockGroupId: 'internal-interlock',
              fromCompartmentId: 'chamber-compartment', toCompartmentId: 'right-compartment',
            },
          ],
        },
        {
          id: 'right-room', roomType: 'hab', label: 'Right', x: 160, y: 40,
          width: 80, height: 80, gridX: 4, gridY: 1, gridWidth: 2, gridHeight: 2,
          zone: 'unknown-zone-role', ports: [], isExterior: false,
          pressureCompartmentId: 'right-compartment',
        },
      ],
      connectors: [],
      pressure: {
        version: 1,
        outsideCompartmentId: 'outside',
        externalEnvironment: 'vacuum',
        compartments: [
          { id: 'outside', label: 'Outside', kind: 'exterior', nominalState: 'vacuum', roomIds: [] },
          {
            id: 'left-compartment', label: 'Left', kind: 'pressurized',
            nominalState: 'pressurized', roomIds: ['left-room'],
          },
          {
            id: 'chamber-compartment', label: 'Chamber', kind: 'airlock',
            nominalState: 'cycling', roomIds: ['chamber-room'],
          },
          {
            id: 'right-compartment', label: 'Right', kind: 'pressurized',
            nominalState: 'pressurized', roomIds: ['right-room'],
          },
        ],
        exteriorHatches: [],
        interlockGroups: [{
          id: 'internal-interlock', chamberRoomId: 'chamber-room',
          innerPortIds: ['inner-left', 'inner-right'],
        }],
      },
    })
    const pressure = documentFrom(importGeneratedMap({ format: 'map-json-v1', map }))
      .decks[0].pressure
    expect(pressure?.interlockGroups).toEqual([{
      id: 'internal-interlock',
      chamberRoomId: 'chamber-room',
      innerDoorIds: ['door-inner-left', 'door-inner-right'],
    }])
  })

  it('includes generation intent in deterministic document and multi-deck IDs', () => {
    const firstMap = activeMap()
    const secondDeck = structuredClone(firstMap.decks[0])
    secondDeck.index = 1
    secondDeck.label = 'Second Deck'
    firstMap.decks.push(secondDeck)
    const first = documentFrom(importGeneratedMap({ format: 'map-json-v1', map: firstMap }))
    const repeat = documentFrom(importGeneratedMap({ format: 'map-json-v1', map: firstMap }))
    expect(first.id).toBe(repeat.id)
    expect(first.decks.map(deck => deck.id)).toEqual(repeat.decks.map(deck => deck.id))
    expect(new Set(first.decks.map(deck => deck.id)).size).toBe(2)

    const subtypeMap = activeMap()
    subtypeMap.meta.subtype = 'different-subtype'
    const sizeMap = activeMap()
    sizeMap.meta.sizeTier = 'different-size'
    expect(documentFrom(importGeneratedMap({ format: 'map-json-v1', map: subtypeMap })).id).not.toBe(first.id)
    expect(documentFrom(importGeneratedMap({ format: 'map-json-v1', map: sizeMap })).id).not.toBe(first.id)
  })

  it('does not mutate untrusted input on success or failure', () => {
    const source = structuredClone(roomRouteFixture)
    const before = JSON.stringify(source)
    importGeneratedMap({ format: 'legacy-map-json-v1', map: source })
    importGeneratedMap({ format: 'map-json-v1', map: source })
    expect(JSON.stringify(source)).toBe(before)
  })

  it('returns diagnostics when hostile input access throws', () => {
    const hostile = Object.defineProperty({}, 'format', {
      get() {
        throw new Error('hostile getter')
      },
    })

    expect(() => importGeneratedMap(hostile)).not.toThrow()
    expect(diagnosticsFrom(importGeneratedMap(hostile))).toEqual([
      expect.objectContaining({ path: '$', message: 'hostile getter' }),
    ])
  })
})

describe('checked-in legacy fixtures', () => {
  it('migrates a room route with compatibility envelope and no invented pressure', () => {
    const document = documentFrom(importGeneratedMap({
      format: 'legacy-map-json-v1',
      map: roomRouteFixture,
    }))
    const deck = document.decks[0]
    expect(deck.routes[0].startAnchor.kind).toBe('door')
    expect(deck.rooms.flatMap(room => room.ports)).toHaveLength(2)
    expect(deck.pressure).toBeUndefined()
    expect(document.provenance.stages.map(stage => stage.name)).toContain('legacy-mapjson-compatibility')
    expect(deck.facilityEnvelope.geometry.polygons[0].outer[2]).toEqual({ x: 10240, y: 5120 })
    expect(document.provenance.stages.map(stage => stage.name)).toContain(
      'legacy-room-route-endpoint-inference'
    )
  })

  it('orthogonalizes diagonal legacy paths and records the migration', () => {
    const map = structuredClone(roomRouteFixture)
    map.decks[0].connectors[0].path = [
      { x: 80, y: 80 },
      { x: 120, y: 100 },
      { x: 160, y: 80 },
    ]
    const document = documentFrom(importGeneratedMap({ format: 'legacy-map-json-v1', map }))
    expect(document.decks[0].routes[0].path.points.map(point => point.position)).toEqual([
      { x: 2048, y: 2048 },
      { x: 3072, y: 2048 },
      { x: 3072, y: 2560 },
      { x: 4096, y: 2560 },
      { x: 4096, y: 2048 },
    ])
    expect(document.provenance.stages.map(stage => stage.name)).toContain(
      'legacy-route-orthogonalization'
    )
  })

  it('normalizes a discriminator-free prefixed connector as physical', () => {
    const deck = documentFrom(importGeneratedMap({
      format: 'legacy-map-json-v1',
      map: physicalFixture,
    })).decks[0]
    expect(deck.routes[0].id).toBe('corridor-edge-7')
    expect(deck.routes[0].startAnchor).toEqual({
      kind: 'roomPort', roomId: 'physical-room-a', portId: 'physical-port-a',
    })
    expect(deck.doors.find(door => door.portId === 'physical-port-a')?.semantic).toBe('xeno-seal')
    expect(deck.rooms.flatMap(room => room.ports)).toHaveLength(2)
  })

  it('normalizes mixed connectors independently and lets explicit shape win', () => {
    const deck = documentFrom(importGeneratedMap({
      format: 'legacy-map-json-v1',
      map: mixedFixture,
    })).decks[0]
    const physical = deck.routes.find(route => route.id === 'arbitrary-physical')!
    const roomRoute = deck.routes.find(route => route.id === 'arbitrary-room-route')!
    expect(physical.startAnchor.kind).toBe('roomPort')
    expect(roomRoute.startAnchor.kind).toBe('door')
    expect(deck.rooms.flatMap(room => room.ports)).toHaveLength(4)
  })
})

// Compile-time assertion that active callers can pass the production bridge type.
const _activeBridge: { format: 'map-json-v1'; map: MapJSON } | undefined = undefined
void _activeBridge
