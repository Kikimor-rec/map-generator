import { describe, expect, it, vi } from 'vitest'

import { mapDeckV3StableIds } from '../../../domain/mapDocumentV3'
import { importGeneratedMapToV3 } from '../../../persistence/generatedMapV3Importer'
import type {
  DeckPressureTopology,
  GenerationRequest,
  ProgrammedRoom,
} from '../../types'
import { createCanvasCustom, fillRect } from '../canvas'
import {
  captureGridGeometrySnapshot,
  generateGridMaterialization,
  type AuthoredFreeTerminalSource,
  type GridMaterializationSnapshot,
} from '../occupancyMaterialization'
import { generateGridDebugOutput } from '../gridDebugOutput'
import { writeGridMaterializationAsMapJsonV1 } from '../mapJsonV1CompatibilityWriter'
import { calculateGridMaterializationMetrics } from '../metrics'
import {
  materializeGridV2Routes,
  materializeGridV2StaticEntities,
  writeGridMapJsonV2,
} from '../mapJsonV2Writer'
import { TileType, type GridCanvas, type RoomPlacement } from '../types'
import type { CorridorGraph } from '../corridorGraph'

const request: GenerationRequest = {
  seed: 'snapshot-fixture',
  archetype: 'ship',
  subtype: 'courier',
  styleProfile: 'utilitarian',
  sizeTier: 'xs',
  loopiness: -0,
  danger: 0.3,
  debug: true,
  outputVersion: 'ignored',
}

function programmedRoom(): ProgrammedRoom {
  return {
    id: 'room-a',
    roomType: 'bridge',
    label: 'Bridge',
    importance: 'primary',
    zone: 'command',
    accessLevel: 1,
    estimatedTiles: 4,
    estimatedWidth: 2,
    estimatedHeight: 2,
    tags: ['command'],
    adjacencyPreferences: [],
    forbiddenAdjacencies: [],
    isExterior: false,
  }
}

function fixture() {
  const canvas = createCanvasCustom(6, 5, 'ship', 'xs', 40)
  fillRect(canvas, { x: 0, y: 0, width: 6, height: 5 }, TileType.HULL)
  fillRect(canvas, { x: 1, y: 1, width: 2, height: 2 }, TileType.FLOOR, {
    roomId: 'room-a',
    zoneId: 'command',
  })
  canvas.tiles[2][2] = { type: TileType.DOOR, roomId: 'room-a', zoneId: 'command' }
  canvas.tiles[2][3] = { type: TileType.CORRIDOR, corridorId: 'room-a__network' }
  canvas.tiles[2][4] = { type: TileType.CORRIDOR, corridorId: 'room-a__network' }
  canvas.originalHullMask = canvas.tiles.map(row => row.map(() => true))

  const placements: RoomPlacement[] = [{
    roomId: 'room-a',
    roomType: 'bridge',
    label: 'Bridge',
    tiles: [
      { x: 1, y: 1 }, { x: 2, y: 1 },
      { x: 1, y: 2 }, { x: 2, y: 2 },
    ],
    bounds: { x: 1, y: 1, width: 2, height: 2 },
    zone: 'command',
    doorPositions: [{ x: 2, y: 2 }],
    circulationRole: 'terminal',
    program: programmedRoom(),
  }]

  return { canvas, placements }
}

function expectDeepFrozen(value: unknown, seen = new Set<object>()): void {
  if (value === null || typeof value !== 'object' || seen.has(value)) return
  seen.add(value)
  expect(Object.isFrozen(value)).toBe(true)
  for (const child of Object.values(value)) expectDeepFrozen(child, seen)
}

describe('immutable grid materialization foundation', () => {
  it('captures detached plain JSON data, explicit terminals, and normalized identity', () => {
    const { canvas, placements } = fixture()
    const source: AuthoredFreeTerminalSource = {
      sourceKey: 'fixture-terminal-east',
      position: { x: 4096, y: 2048 },
    }
    const snapshot = captureGridGeometrySnapshot({
      request,
      generatedAt: '2026-08-03T12:00:00.000Z',
      canvas,
      placements,
      authoredFreeTerminals: [source],
    })
    const before = JSON.stringify(snapshot)

    canvas.tiles[0][0].type = TileType.VOID
    placements[0].label = 'Mutated'
    source.position.x = 0

    expect(JSON.stringify(snapshot)).toBe(before)
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot)
    expect(Object.getPrototypeOf(snapshot.canvas)).toBe(Object.prototype)
    expect(snapshot.canvas).not.toBe(canvas)
    expect(snapshot.placements[0]).not.toBe(placements[0])
    expect(snapshot.authoredFreeTerminals[0]).not.toBe(source)
    expect(snapshot.generationIdentity).toBe('{"accessPolicy":"soft","archetype":"ship","boundsHint":null,"candidateSeed":"snapshot-fixture","danger":0.3,"decks":1,"excludeList":[],"gridUnit":1024,"includeList":[],"loopiness":0,"maxCorridorLength":null,"maxDeadEndRatio":null,"maxRoomsPerDeck":null,"maxRoomsTotal":null,"minAltPathsBetweenCritical":null,"modularity":null,"mustHaveSetpieces":[],"readability":null,"roomCountTarget":null,"secretness":null,"setpieceBias":null,"sizeTier":"xs","styleProfile":"utilitarian","subtype":"courier","symmetry":null,"verticality":0}')
    expectDeepFrozen(snapshot)
  })

  it.each([
    ['blank key', [{ sourceKey: ' ', position: { x: 0, y: 0 } }]],
    ['untrimmed key', [{ sourceKey: ' east ', position: { x: 0, y: 0 } }]],
    ['duplicate key', [
      { sourceKey: 'east', position: { x: 0, y: 0 } },
      { sourceKey: 'east', position: { x: 1024, y: 0 } },
    ]],
    ['duplicate position', [
      { sourceKey: 'east', position: { x: 0, y: 0 } },
      { sourceKey: 'west', position: { x: 0, y: 0 } },
    ]],
    ['non-canonical position', [{ sourceKey: 'east', position: { x: 0.5, y: 0 } }]],
  ])('rejects %s terminal sources', (_label, authoredFreeTerminals) => {
    const { canvas, placements } = fixture()
    expect(() => captureGridGeometrySnapshot({
      request,
      generatedAt: '2026-08-03T12:00:00.000Z',
      canvas,
      placements,
      authoredFreeTerminals,
    })).toThrow(TypeError)
  })

  it.each([
    ['function', () => undefined],
    ['symbol', Symbol('invalid')],
    ['non-finite number', Number.POSITIVE_INFINITY],
    ['custom prototype', Object.create({ inherited: true })],
  ])('rejects %s values instead of silently changing the snapshot', (_label, invalid) => {
    const { canvas, placements } = fixture()
    ;(canvas.tiles[0][0].metadata as Record<string, unknown>) = { invalid }
    expect(() => captureGridGeometrySnapshot({
      request,
      generatedAt: '2026-08-03T12:00:00.000Z',
      canvas,
      placements,
      authoredFreeTerminals: [],
    })).toThrow(TypeError)
  })

  it('rejects cyclic source data', () => {
    const { canvas, placements } = fixture()
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    canvas.tiles[0][0].metadata = cyclic
    expect(() => captureGridGeometrySnapshot({
      request,
      generatedAt: '2026-08-03T12:00:00.000Z',
      canvas,
      placements,
      authoredFreeTerminals: [],
    })).toThrow(TypeError)
  })

  it.each([
    ['custom prototype', () => Object.assign(Object.create({ inherited: true }), request)],
    ['cycle', () => {
      const invalid = { ...request } as GenerationRequest & { self?: unknown }
      invalid.self = invalid
      return invalid
    }],
    ['symbol', () => ({ ...request, invalid: Symbol('invalid') })],
    ['function', () => ({ ...request, invalid: () => undefined })],
    ['accessor', () => Object.defineProperty({ ...request }, 'invalid', {
      enumerable: true,
      get: () => 'invalid',
    })],
  ])('rejects request input with a %s', (_label, createInvalidRequest) => {
    const { canvas, placements } = fixture()
    expect(() => captureGridGeometrySnapshot({
      request: createInvalidRequest() as GenerationRequest,
      generatedAt: '2026-08-03T12:00:00.000Z',
      canvas,
      placements,
      authoredFreeTerminals: [],
    })).toThrow(TypeError)
  })

  it.each([
    ['custom-prototype array', () => {
      const invalid = [{ sourceKey: 'east', position: { x: 0, y: 0 } }]
      Object.setPrototypeOf(invalid, Object.create(Array.prototype))
      return invalid
    }],
    ['custom prototype', () => [Object.assign(Object.create({ inherited: true }), {
      sourceKey: 'east', position: { x: 0, y: 0 },
    })]],
    ['cycle', () => {
      const invalid: Record<string, unknown> = {
        sourceKey: 'east', position: { x: 0, y: 0 },
      }
      invalid.self = invalid
      return [invalid]
    }],
    ['symbol', () => [{
      sourceKey: 'east', position: { x: 0, y: 0 }, invalid: Symbol('invalid'),
    }]],
    ['function', () => [{
      sourceKey: 'east', position: { x: 0, y: 0 }, invalid: () => undefined,
    }]],
    ['accessor', () => [Object.defineProperty({
      sourceKey: 'east', position: { x: 0, y: 0 },
    }, 'invalid', {
      enumerable: true,
      get: () => 'invalid',
    })]],
  ])('rejects authored terminal input with a %s', (_label, createInvalidSources) => {
    const { canvas, placements } = fixture()
    expect(() => captureGridGeometrySnapshot({
      request,
      generatedAt: '2026-08-03T12:00:00.000Z',
      canvas,
      placements,
      authoredFreeTerminals: createInvalidSources() as AuthoredFreeTerminalSource[],
    })).toThrow(TypeError)
  })

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects a non-finite runtime deck count: %s',
    decks => {
      const { canvas, placements } = fixture()
      expect(() => captureGridGeometrySnapshot({
        request: { ...request, decks },
        generatedAt: '2026-08-03T12:00:00.000Z',
        canvas,
        placements,
        authoredFreeTerminals: [],
      })).toThrow(TypeError)
    },
  )

  it('extracts graph, pressure, envelope, and void geometry once per capture', async () => {
    vi.resetModules()
    const corridorGraph = await import('../corridorGraph')
    const pressureTopology = await import('../pressureTopology')
    const geometry = await import('../geometry')
    const graphSpy = vi.spyOn(corridorGraph, 'buildCorridorGraph')
    const pressureSpy = vi.spyOn(pressureTopology, 'buildDeckPressureTopology')
    const envelopeSpy = vi.spyOn(geometry, 'extractFacilityEnvelope')
    const voidSpy = vi.spyOn(geometry, 'extractStructuralVoids')
    const materialization = await import('../occupancyMaterialization')
    const { canvas, placements } = fixture()

    materialization.captureGridGeometrySnapshot({
      request,
      generatedAt: '2026-08-03T12:00:00.000Z',
      canvas,
      placements,
      authoredFreeTerminals: [],
    })

    expect(graphSpy).toHaveBeenCalledOnce()
    expect(pressureSpy).toHaveBeenCalledOnce()
    expect(envelopeSpy).toHaveBeenCalledOnce()
    expect(voidSpy).toHaveBeenCalledOnce()
  })

  it('keeps debug bytes and the temporary V1 writer behavior stable', () => {
    const { canvas, placements } = fixture()
    const geometry = captureGridGeometrySnapshot({
      request,
      generatedAt: '2026-08-03T12:00:00.000Z',
      canvas,
      placements,
      authoredFreeTerminals: [],
    })
    const metrics = {
      totalRooms: 1,
      totalConnectors: 1,
      estimatedCombatEncounters: 0,
      estimatedExplorationMinutes: 4,
      keyLocations: 1,
      hiddenAreas: 0,
    }

    expect(generateGridDebugOutput(geometry.canvas)).toBe(
      '......\n.RR...\n.RR==.\n......\n......\n',
    )
    expect(writeGridMaterializationAsMapJsonV1({ geometry, metrics }).version).toBe('1.0.0')
  })

  it('retains finalized V1 connector turns in materialized and exported metrics', () => {
    const { canvas, placements } = fixture()
    const geometry = captureGridGeometrySnapshot({
      request,
      generatedAt: '2026-08-03T12:00:00.000Z',
      canvas,
      placements,
      authoredFreeTerminals: [],
    })
    const metrics = calculateGridMaterializationMetrics(
      geometry.canvas as GridCanvas,
      geometry.placements as readonly RoomPlacement[],
      geometry.corridorGraph as CorridorGraph,
      geometry.pressureSource as DeckPressureTopology,
      geometry.request,
    )
    const map = writeGridMaterializationAsMapJsonV1({ geometry, metrics })

    expect(map.decks[0].connectors[0].path).toEqual([
      { x: 100, y: 120 },
      { x: 100, y: 100 },
      { x: 180, y: 100 },
    ])
    expect(metrics.averageCorridorTurns).toBe(0)
    expect(map.meta.ttrpgMetrics.averageCorridorTurns).toBe(0)
  })
})

function staticFixture(): GridMaterializationSnapshot {
  const tiles = Array.from({ length: 6 }, () => (
    Array.from({ length: 8 }, () => ({ type: TileType.HULL }))
  ))
  const doors = [
    { x: 2, y: 3, semantic: 'standard' },
    { x: 1, y: 2, semantic: 'bulkhead' },
    { x: 3, y: 2, semantic: 'secure' },
    { x: 2, y: 1, semantic: 'airlock' },
    { x: 5, y: 1, semantic: 'secure' },
  ] as const
  for (const door of doors) {
    tiles[door.y][door.x] = {
      type: TileType.DOOR,
      roomId: door.x < 4 ? 'room-a' : 'room-b',
      zoneId: door.x < 4 ? 'alpha' : 'beta',
      metadata: {
        doorSemantic: door.semantic,
        doorAccess: {
          pressureBoundary: door.semantic === 'airlock' || door.semantic === 'bulkhead',
          interlocked: door.semantic === 'airlock',
        },
      },
    }
  }

  const roomA = programmedRoom()
  roomA.id = 'room-a'
  roomA.roomType = 'airlock'
  roomA.label = 'Airlock'
  roomA.zone = 'alpha'
  roomA.tags = ['entry', 'pressure']
  roomA.isExterior = true
  const roomB = programmedRoom()
  roomB.id = 'room-b'
  roomB.label = 'Bridge'
  roomB.zone = 'beta'
  roomB.tags = ['command']

  return {
    geometry: {
      request: {
        seed: 'static-fixture',
        archetype: 'ship',
        subtype: 'courier',
        styleProfile: 'utilitarian',
        sizeTier: 'xs',
      },
      generationIdentity: 'identity-é',
      generatedAt: '2026-08-03T12:00:00.000Z',
      canvas: {
        width: 8,
        height: 6,
        tileSize: 40,
        tiles,
        archetype: 'ship',
        sizeTier: 'xs',
      },
      placements: [
        {
          roomId: 'room-b',
          roomType: 'bridge',
          label: 'Bridge',
          tiles: [
            { x: 5, y: 1 }, { x: 6, y: 1 },
            { x: 5, y: 2 }, { x: 6, y: 2 },
          ],
          bounds: { x: 5, y: 1, width: 2, height: 2 },
          zone: 'beta',
          doorPositions: [{ x: 5, y: 1 }],
          circulationRole: 'terminal',
          program: roomB,
        },
        {
          roomId: 'room-a',
          roomType: 'airlock',
          label: 'Airlock',
          tiles: [
            { x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 },
            { x: 1, y: 2 }, { x: 2, y: 2 }, { x: 3, y: 2 },
            { x: 1, y: 3 }, { x: 2, y: 3 }, { x: 3, y: 3 },
          ],
          bounds: { x: 1, y: 1, width: 3, height: 3 },
          zone: 'alpha',
          doorPositions: [
            { x: 2, y: 3 },
            { x: 1, y: 2 },
            { x: 3, y: 2 },
            { x: 2, y: 1 },
          ],
          circulationRole: 'through',
          program: roomA,
        },
      ],
      corridorGraph: { nodes: [], edges: [], junctions: [] },
      pressureSource: {
        version: 1,
        outsideCompartmentId: 'pressure:vacuum',
        externalEnvironment: 'vacuum',
        compartments: [
          {
            id: 'pressure:facility-main',
            label: 'Main pressurized facility',
            kind: 'pressurized',
            nominalState: 'pressurized',
            roomIds: ['room-b'],
          },
          {
            id: 'pressure:vacuum',
            label: 'Exterior vacuum',
            kind: 'exterior',
            nominalState: 'vacuum',
            roomIds: [],
          },
          {
            id: 'pressure:airlock:room-a',
            label: 'Airlock chamber',
            kind: 'airlock',
            nominalState: 'cycling',
            roomIds: ['room-a'],
          },
        ],
        exteriorHatches: [{
          id: 'hatch-room-a-exterior',
          roomId: 'room-a',
          portId: 'port-room-a-exterior-hatch',
          wall: 'bottom',
          position: { x: 140, y: 160 },
          doorType: 'airlock',
          pressureRole: 'outer-hatch',
          pressureBoundary: true,
          interlockGroupId: 'interlock:room-a',
          fromCompartmentId: 'pressure:airlock:room-a',
          toCompartmentId: 'pressure:vacuum',
        }],
        interlockGroups: [{
          id: 'interlock:room-a',
          chamberRoomId: 'room-a',
          innerPortIds: ['port-room-a-3'],
          outerHatchId: 'hatch-room-a-exterior',
        }],
      },
      facilityEnvelope: {
        polygons: [{
          outer: [
            { x: 0, y: 0 },
            { x: 8192, y: 0 },
            { x: 8192, y: 6144 },
            { x: 0, y: 6144 },
          ],
        }],
      },
      structuralVoids: [{
        polygons: [{
          outer: [
            { x: 3072, y: 4096 },
            { x: 4096, y: 4096 },
            { x: 4096, y: 5120 },
            { x: 3072, y: 5120 },
          ],
        }],
      }],
      authoredFreeTerminals: [],
    },
    metrics: {
      totalRooms: 2,
      totalConnectors: 0,
      estimatedCombatEncounters: 0,
      estimatedExplorationMinutes: 8,
      keyLocations: 2,
      hiddenAreas: 0,
    },
  }
}

function mutableStaticFixture(): GridMaterializationSnapshot {
  return JSON.parse(JSON.stringify(staticFixture())) as GridMaterializationSnapshot
}

type MutableRouteFixture = GridMaterializationSnapshot & {
  geometry: {
    authoredFreeTerminals: Array<{
      sourceKey: string
      position: { x: number; y: number }
    }>
    corridorGraph: {
      nodes: Array<{
        id: string
        x: number
        y: number
        degree: number
        kind: 'endpoint' | 'bend' | 'junction'
        connectorIds: string[]
      }>
      edges: Array<{
        id: string
        fromNodeId: string
        toNodeId: string
        path: Array<{ x: number; y: number }>
        connectorIds: string[]
      }>
      junctions: Array<{
        id: string
        x: number
        y: number
        connectorIds: string[]
        type: 'tee' | 'cross' | 'hub'
      }>
    }
  }
}

function routeFixture(input: {
  nodes: MutableRouteFixture['geometry']['corridorGraph']['nodes']
  edges: MutableRouteFixture['geometry']['corridorGraph']['edges']
  junctions?: MutableRouteFixture['geometry']['corridorGraph']['junctions']
  authoredFreeTerminals?: MutableRouteFixture['geometry']['authoredFreeTerminals']
}): MutableRouteFixture {
  const snapshot = mutableStaticFixture() as MutableRouteFixture
  snapshot.geometry.corridorGraph = {
    nodes: input.nodes,
    edges: input.edges,
    junctions: input.junctions ?? [],
  }
  snapshot.geometry.authoredFreeTerminals = input.authoredFreeTerminals ?? []
  return snapshot
}

function graphNode(
  id: string,
  x: number,
  y: number,
  kind: 'endpoint' | 'bend' | 'junction' = 'endpoint',
) {
  return { id, x, y, degree: kind === 'junction' ? 3 : 1, kind, connectorIds: [] }
}

function graphEdge(
  id: string,
  fromNodeId: string,
  toNodeId: string,
  path: Array<{ x: number; y: number }>,
) {
  return { id, fromNodeId, toNodeId, path, connectorIds: [id] }
}

describe('canonical MapJSON v2 static materialization', () => {
  it('authors exact root identities, units, canonical geometry, and source IDs', () => {
    const snapshot = staticFixture()
    const result = materializeGridV2StaticEntities(snapshot)

    expect(result).toMatchObject({
      documentId: 'generated-document-554f7527',
      deckId: 'generated-deck-0-a708a7fb',
      sourceOrdinal: 0,
      level: 0,
      layerId: 'layer-generated-deck-0-a708a7fb-architecture',
      facilityEnvelope: {
        id: 'envelope-generated-deck-0-a708a7fb',
        archetype: 'ship',
      },
    })
    expect(result.facilityEnvelope.geometry).toEqual(snapshot.geometry.facilityEnvelope)
    expect(result.facilityEnvelope.geometry).not.toBe(snapshot.geometry.facilityEnvelope)
    expect(result.structuralVoids).toEqual([{
      id: 'void-d1d9a3a1-0',
      kind: 'generated-structural-void',
      geometry: snapshot.geometry.structuralVoids[0],
      traversable: false,
      visibleToPlayer: true,
    }])
    expect(result.pressureSource).toEqual(snapshot.geometry.pressureSource)
  })

  it('converts boundaries and half-cell wall positions without tile-size scaling', () => {
    const result = materializeGridV2StaticEntities(staticFixture())
    const room = result.rooms.find(candidate => candidate.id === 'room-a')!

    expect(room.geometry).toEqual({
      kind: 'rect', x: 1024, y: 1024, width: 3072, height: 3072,
    })
    expect(result.portPositions.filter(port => port.portId.startsWith('port-room-a'))).toEqual([
      { portId: 'port-room-a-3', position: { x: 2560, y: 1024 } },
      { portId: 'port-room-a-2', position: { x: 4096, y: 2560 } },
      { portId: 'port-room-a-0', position: { x: 2560, y: 4096 } },
      { portId: 'port-room-a-exterior-hatch', position: { x: 3584, y: 4096 } },
      { portId: 'port-room-a-1', position: { x: 1024, y: 2560 } },
    ])
    expect(room.ports.map(port => ({
      id: port.id, side: port.side, offset: port.offset, mode: port.mode,
    }))).toEqual([
      { id: 'port-room-a-3', side: 'north', offset: 0.5, mode: 'fixed' },
      { id: 'port-room-a-2', side: 'east', offset: 0.5, mode: 'fixed' },
      { id: 'port-room-a-0', side: 'south', offset: 0.5, mode: 'fixed' },
      { id: 'port-room-a-exterior-hatch', side: 'south', offset: 5 / 6, mode: 'fixed' },
      { id: 'port-room-a-1', side: 'west', offset: 0.5, mode: 'fixed' },
    ])
    expect(room.ports.every(port => port.routeIds.length === 0)).toBe(true)
  })

  it('preserves room semantics and required door semantics with canonical ordering', () => {
    const result = materializeGridV2StaticEntities(staticFixture())

    expect(result.rooms.map(room => room.id)).toEqual(['room-a', 'room-b'])
    expect(result.rooms[0]).toMatchObject({
      id: 'room-a',
      type: 'airlock',
      name: 'Airlock',
      zoneId: 'zone-d3b88bf6-0',
      exterior: true,
      tags: ['entry', 'pressure'],
      circulationRole: 'through',
      pressureCompartmentId: 'pressure:airlock:room-a',
    })
    expect(result.doors.map(door => [door.id, door.semantic])).toEqual([
      ['door-port-room-a-0', 'standard'],
      ['door-port-room-a-1', 'bulkhead'],
      ['door-port-room-a-2', 'secure'],
      ['door-port-room-a-3', 'airlock'],
      ['hatch-room-a-exterior', 'airlock'],
      ['door-port-room-b-0', 'secure'],
    ])
    expect(result.doors.find(door => door.id === 'hatch-room-a-exterior')).toEqual({
      id: 'hatch-room-a-exterior',
      roomId: 'room-a',
      portId: 'port-room-a-exterior-hatch',
      semantic: 'airlock',
      routeIds: [],
      pressureBoundary: true,
      pressureRole: 'outer-hatch',
      interlockGroupId: 'interlock:room-a',
      fromCompartmentId: 'pressure:airlock:room-a',
      toCompartmentId: 'pressure:vacuum',
      exterior: true,
    })
  })

  it('authors explicit zones from sorted room rectangles in canonical order', () => {
    const result = materializeGridV2StaticEntities(staticFixture())

    expect(result.zonePolygons).toEqual([
      {
        id: 'zone-d3b88bf6-0',
        role: 'alpha',
        geometry: { polygons: [{ outer: [
          { x: 1024, y: 1024 },
          { x: 4096, y: 1024 },
          { x: 4096, y: 4096 },
          { x: 1024, y: 4096 },
        ] }] },
        adjacencyConstraints: [],
      },
      {
        id: 'zone-99962f77-0',
        role: 'beta',
        geometry: { polygons: [{ outer: [
          { x: 5120, y: 1024 },
          { x: 7168, y: 1024 },
          { x: 7168, y: 3072 },
          { x: 5120, y: 3072 },
        ] }] },
        adjacencyConstraints: [],
      },
    ])
  })

  it('assigns zero-based collision ordinals by full canonical keys', () => {
    const snapshot = mutableStaticFixture() as GridMaterializationSnapshot & {
      geometry: { placements: RoomPlacement[]; pressureSource: { compartments: Array<{ roomIds: string[] }> } }
    }
    const unitTiles = [{ x: 0, y: 0 }]
    snapshot.geometry.placements = [
      {
        ...snapshot.geometry.placements[0],
        roomId: 'collision-room-a',
        zone: 'collision-90928',
        bounds: { x: 0, y: 0, width: 1, height: 1 },
        tiles: unitTiles,
        doorPositions: [],
        program: { ...snapshot.geometry.placements[0].program, id: 'collision-room-a', zone: 'collision-90928' },
      },
      {
        ...snapshot.geometry.placements[1],
        roomId: 'collision-room-b',
        zone: 'collision-1049200',
        bounds: { x: 0, y: 0, width: 1, height: 1 },
        tiles: unitTiles,
        doorPositions: [],
        program: { ...snapshot.geometry.placements[1].program, id: 'collision-room-b', zone: 'collision-1049200' },
      },
    ]
    snapshot.geometry.pressureSource.compartments = [
      {
        id: 'pressure:facility-main',
        label: 'Main',
        kind: 'pressurized',
        nominalState: 'pressurized',
        roomIds: ['collision-room-a', 'collision-room-b'],
      },
      {
        id: 'pressure:vacuum',
        label: 'Exterior',
        kind: 'exterior',
        nominalState: 'vacuum',
        roomIds: [],
      },
    ] as never
    snapshot.geometry.pressureSource.exteriorHatches = []
    snapshot.geometry.pressureSource.interlockGroups = []
    snapshot.geometry.pressureSource.outsideCompartmentId = 'pressure:vacuum'

    expect(materializeGridV2StaticEntities(snapshot).zonePolygons.map(zone => zone.id)).toEqual([
      'zone-5acccc3f-1',
      'zone-5acccc3f-0',
    ])
  })

  it('assigns structural-void collision ordinals without depending on source order', () => {
    const snapshot = mutableStaticFixture() as GridMaterializationSnapshot & {
      geometry: { structuralVoids: Array<{ polygons: Array<{ outer: Array<{ x: number; y: number }> }> }> }
    }
    const first = { polygons: [{ outer: [
      { x: 1813504, y: 14336 }, { x: 1814528, y: 14336 },
      { x: 1814528, y: 15360 }, { x: 1813504, y: 15360 },
    ] }] }
    const second = { polygons: [{ outer: [
      { x: 1009664, y: 17408 }, { x: 1010688, y: 17408 },
      { x: 1010688, y: 18432 }, { x: 1009664, y: 18432 },
    ] }] }
    snapshot.geometry.structuralVoids = [first, second]
    const forward = materializeGridV2StaticEntities(snapshot).structuralVoids
    snapshot.geometry.structuralVoids.reverse()
    const reversed = materializeGridV2StaticEntities(snapshot).structuralVoids

    expect(forward.map(entity => entity.id)).toEqual([
      'void-462d04e8-0',
      'void-462d04e8-1',
    ])
    expect(reversed).toEqual(forward)
  })

  it.each([
    ['polygon room', (snapshot: any) => snapshot.geometry.placements[0].tiles.pop()],
    ['missing door semantic', (snapshot: any) => delete snapshot.geometry.canvas.tiles[3][2].metadata.doorSemantic],
    ['unknown door semantic', (snapshot: any) => { snapshot.geometry.canvas.tiles[3][2].metadata.doorSemantic = 'portal' }],
    ['duplicate room source ID', (snapshot: any) => { snapshot.geometry.placements[0].roomId = 'room-a' }],
    ['duplicate compartment source ID', (snapshot: any) => { snapshot.geometry.pressureSource.compartments[1].id = 'pressure:facility-main' }],
    ['duplicate interlock source ID', (snapshot: any) => snapshot.geometry.pressureSource.interlockGroups.push({ ...snapshot.geometry.pressureSource.interlockGroups[0] })],
    ['duplicate hatch source ID', (snapshot: any) => snapshot.geometry.pressureSource.exteriorHatches.push({ ...snapshot.geometry.pressureSource.exteriorHatches[0] })],
    ['duplicate port source ID', (snapshot: any) => { snapshot.geometry.pressureSource.exteriorHatches[0].portId = 'port-room-a-0' }],
    ['invalid safe integer', (snapshot: any) => { snapshot.geometry.placements[0].bounds.x = Number.MAX_SAFE_INTEGER }],
    ['unresolved zone', (snapshot: any) => { snapshot.geometry.placements[0].zone = '' }],
    ['duplicate zone key', (snapshot: any) => {
      snapshot.geometry.placements[1].zone = 'alpha'
      snapshot.geometry.placements[1].bounds = { ...snapshot.geometry.placements[0].bounds }
      snapshot.geometry.placements[1].tiles = snapshot.geometry.placements[0].tiles.map((point: any) => ({ ...point }))
      snapshot.geometry.placements[1].doorPositions = []
    }],
  ])('rejects %s', (_label, mutate) => {
    const snapshot = mutableStaticFixture()
    mutate(snapshot)
    expect(() => materializeGridV2StaticEntities(snapshot)).toThrow(TypeError)
  })

  it('rejects a preserved source ID colliding with a derived entity ID', () => {
    const snapshot = mutableStaticFixture() as GridMaterializationSnapshot & {
      geometry: { placements: RoomPlacement[]; pressureSource: { compartments: Array<{ roomIds: string[] }> } }
    }
    snapshot.geometry.placements[0].roomId = 'envelope-generated-deck-0-a708a7fb'
    snapshot.geometry.placements[0].program.id = 'envelope-generated-deck-0-a708a7fb'
    snapshot.geometry.pressureSource.compartments[2].roomIds = ['envelope-generated-deck-0-a708a7fb']
    expect(() => materializeGridV2StaticEntities(snapshot)).toThrow(TypeError)
  })

  it.each([
    ['inner hatch pressure boundary false', (snapshot: any) => {
      snapshot.geometry.canvas.tiles[1][2].metadata.doorAccess.pressureBoundary = false
    }],
    ['inner hatch interlocked flag missing', (snapshot: any) => {
      delete snapshot.geometry.canvas.tiles[1][2].metadata.doorAccess.interlocked
    }],
    ['exterior hatch pressure boundary false', (snapshot: any) => {
      snapshot.geometry.pressureSource.exteriorHatches[0].pressureBoundary = false
    }],
    ['exterior hatch semantic missing', (snapshot: any) => {
      delete snapshot.geometry.pressureSource.exteriorHatches[0].doorType
    }],
    ['exterior hatch pressure role contradictory', (snapshot: any) => {
      snapshot.geometry.pressureSource.exteriorHatches[0].pressureRole = 'inner-hatch'
    }],
    ['exterior hatch compartment unresolved', (snapshot: any) => {
      snapshot.geometry.pressureSource.exteriorHatches[0].toCompartmentId = 'pressure:missing'
    }],
    ['exterior hatch chamber compartment contradictory', (snapshot: any) => {
      snapshot.geometry.pressureSource.exteriorHatches[0].fromCompartmentId = 'pressure:facility-main'
    }],
    ['exterior hatch interlock unresolved', (snapshot: any) => {
      snapshot.geometry.pressureSource.exteriorHatches[0].interlockGroupId = 'interlock:missing'
    }],
    ['interlock chamber room unresolved', (snapshot: any) => {
      snapshot.geometry.pressureSource.interlockGroups[0].chamberRoomId = 'room-missing'
    }],
    ['interlock outer hatch unresolved', (snapshot: any) => {
      snapshot.geometry.pressureSource.interlockGroups[0].outerHatchId = 'hatch-missing'
    }],
    ['interlock inner port unresolved', (snapshot: any) => {
      snapshot.geometry.pressureSource.interlockGroups[0].innerPortIds = ['port-room-a-missing']
    }],
  ])('rejects malformed pressure source: %s', (_label, mutate) => {
    const snapshot = mutableStaticFixture()
    mutate(snapshot)
    expect(() => materializeGridV2StaticEntities(snapshot)).toThrow(TypeError)
  })

  it('rejects repeated doorPositions with the same canonical room-port key', () => {
    const snapshot = mutableStaticFixture() as GridMaterializationSnapshot & {
      geometry: { placements: RoomPlacement[] }
    }
    snapshot.geometry.placements[1].doorPositions.push({ x: 2, y: 1 })

    expect(() => materializeGridV2StaticEntities(snapshot)).toThrow(TypeError)
  })

  it('rejects an exterior hatch sharing a generated canonical room-port key', () => {
    const snapshot = mutableStaticFixture()
    snapshot.geometry.pressureSource.exteriorHatches[0].position.x = 100

    expect(() => materializeGridV2StaticEntities(snapshot)).toThrow(TypeError)
  })
})

describe('canonical MapJSON v2 route endpoint classification', () => {
  it('authors room-port and ordinary one-occurrence hub anchors with reciprocal indexes', () => {
    const snapshot = routeFixture({
      nodes: [graphNode('room-node', 4, 2), graphNode('terminal-node', 4, 5)],
      edges: [graphEdge('source-room-route', 'room-node', 'terminal-node', [
        { x: 4, y: 2 }, { x: 4, y: 3 }, { x: 4, y: 4 }, { x: 4, y: 5 },
      ])],
    })
    const staticEntities = materializeGridV2StaticEntities(snapshot)
    const result = materializeGridV2Routes(snapshot, staticEntities)
    const route = result.routes[0]

    expect(route).toMatchObject({
      kind: 'corridor',
      layerId: staticEntities.layerId,
      width: 1024,
      clearance: 0,
      linkedRouteIds: [],
      profile: {
        version: 1,
        purpose: 'corridor',
        traversalMode: 'walk',
        exposure: 'interior',
        hazardRoles: [],
        scenarioRoles: [],
      },
    })
    expect(route.profile).not.toHaveProperty('accessRole')
    expect([route.startAnchor, route.endAnchor]).toEqual(expect.arrayContaining([
      { kind: 'roomPort', roomId: 'room-a', portId: 'port-room-a-2' },
      expect.objectContaining({ kind: 'junction' }),
    ]))
    expect(route.path.points.every(point => point.locked === false)).toBe(true)
    expect(result.junctions).toEqual([
      expect.objectContaining({ kind: 'hub', position: { x: 4608, y: 5632 }, routeIds: [route.id] }),
    ])
    expect(result.rooms.find(room => room.id === 'room-a')?.ports
      .find(port => port.id === 'port-room-a-2')?.routeIds).toEqual([route.id])
    expect(result.doors.find(door => door.id === 'door-port-room-a-2')?.routeIds).toEqual([route.id])
    expect(result.rooms.find(room => room.id === 'room-a')?.ports
      .find(port => port.id === 'port-room-a-exterior-hatch')?.routeIds).toEqual([])
    expect(result.doors.find(door => door.id === 'hatch-room-a-exterior')?.routeIds).toEqual([])
  })

  it('gives explicit graph junctions precedence and indexes every incident route', () => {
    const center = graphNode('explicit-junction', 6, 4, 'junction')
    const leaves = [
      graphNode('north', 6, 2), graphNode('east', 8, 4), graphNode('south', 6, 6),
    ]
    const snapshot = routeFixture({
      nodes: [center, ...leaves],
      edges: [
        graphEdge('north-route', 'north', center.id, [{ x: 6, y: 2 }, { x: 6, y: 4 }]),
        graphEdge('east-route', center.id, 'east', [{ x: 6, y: 4 }, { x: 8, y: 4 }]),
        graphEdge('south-route', center.id, 'south', [{ x: 6, y: 4 }, { x: 6, y: 6 }]),
      ],
      junctions: [{
        id: 'junction-6-4', x: 260, y: 180, connectorIds: [], type: 'tee',
      }],
    })
    const result = materializeGridV2Routes(snapshot, materializeGridV2StaticEntities(snapshot))
    const junction = result.junctions.find(candidate => candidate.position.x === 6656 && candidate.position.y === 4608)

    expect(junction).toMatchObject({ kind: 'T' })
    expect(junction?.routeIds).toHaveLength(3)
    expect(result.routes.filter(route => (
      route.startAnchor.kind === 'junction' || route.endAnchor.kind === 'junction'
    ))).toHaveLength(3)
    expect(result.routes.flatMap(route => [route.startAnchor, route.endAnchor]))
      .not.toContainEqual(expect.objectContaining({ kind: 'free' }))
  })

  it('uses reciprocal corridor points for exactly two distinct route occurrences', () => {
    const snapshot = routeFixture({
      nodes: [graphNode('west', 20, 1), graphNode('shared', 22, 1), graphNode('east', 24, 1)],
      edges: [
        graphEdge('west-route', 'west', 'shared', [{ x: 20, y: 1 }, { x: 22, y: 1 }]),
        graphEdge('east-route', 'shared', 'east', [{ x: 22, y: 1 }, { x: 24, y: 1 }]),
      ],
      authoredFreeTerminals: [
        { sourceKey: 'west-terminal', position: { x: 20992, y: 1536 } },
        { sourceKey: 'east-terminal', position: { x: 25088, y: 1536 } },
      ],
    })
    const result = materializeGridV2Routes(snapshot, materializeGridV2StaticEntities(snapshot))
    const [left, right] = result.routes

    expect(left.linkedRouteIds).toEqual([right.id])
    expect(right.linkedRouteIds).toEqual([left.id])
    const reciprocalAnchors = result.routes.flatMap(route => [route.startAnchor, route.endAnchor])
      .filter(anchor => anchor.kind === 'corridorPoint')
    expect(reciprocalAnchors).toHaveLength(2)
    expect(reciprocalAnchors).toEqual(expect.arrayContaining([
      expect.objectContaining({ corridorId: left.id, offset: expect.any(Number) }),
      expect.objectContaining({ corridorId: right.id, offset: expect.any(Number) }),
    ]))
    expect(result.junctions).toEqual([])
  })

  it('authors free only for an exact captured terminal and never infers it', () => {
    const snapshot = routeFixture({
      nodes: [graphNode('authored', 7, 3), graphNode('ordinary', 9, 3)],
      edges: [graphEdge('terminal-route', 'authored', 'ordinary', [
        { x: 7, y: 3 }, { x: 9, y: 3 },
      ])],
      authoredFreeTerminals: [{
        sourceKey: 'fixture-terminal-east',
        position: { x: 7680, y: 3584 },
      }],
    })
    const result = materializeGridV2Routes(snapshot, materializeGridV2StaticEntities(snapshot))
    const anchors = [result.routes[0].startAnchor, result.routes[0].endAnchor]

    expect(anchors.filter(anchor => anchor.kind === 'free')).toEqual([
      { kind: 'free', position: { x: 7680, y: 3584 } },
    ])
    expect(result.junctions).toEqual([
      expect.objectContaining({ kind: 'hub', position: { x: 9728, y: 3584 } }),
    ])

    snapshot.geometry.authoredFreeTerminals[0].position.x += 1
    const withoutExactMatch = materializeGridV2Routes(
      snapshot,
      materializeGridV2StaticEntities(snapshot),
    )
    expect(withoutExactMatch.routes.flatMap(route => [route.startAnchor, route.endAnchor]))
      .not.toContainEqual(expect.objectContaining({ kind: 'free' }))
    expect(withoutExactMatch.junctions).toHaveLength(2)
  })

  it('counts parallel routes as distinct reciprocal occurrences', () => {
    const snapshot = routeFixture({
      nodes: [graphNode('left', 1, 5), graphNode('right', 3, 5)],
      edges: [
        graphEdge('parallel-a', 'left', 'right', [{ x: 1, y: 5 }, { x: 3, y: 5 }]),
        graphEdge('parallel-b', 'right', 'left', [{ x: 3, y: 5 }, { x: 1, y: 5 }]),
      ],
    })
    const result = materializeGridV2Routes(snapshot, materializeGridV2StaticEntities(snapshot))

    expect(result.routes).toHaveLength(2)
    expect(result.junctions).toEqual([])
    expect(result.routes[0].linkedRouteIds).toEqual([result.routes[1].id])
    expect(result.routes[1].linkedRouteIds).toEqual([result.routes[0].id])
    expect(result.routes.flatMap(route => [route.startAnchor, route.endAnchor])
      .every(anchor => anchor.kind === 'corridorPoint')).toBe(true)
  })

  it('materializes multi-route, duplicate-occurrence, self-edge, and closed-loop endpoints as junctions', () => {
    const spokeSnapshot = routeFixture({
      nodes: [
        graphNode('center', 10, 8),
        graphNode('left', 8, 8), graphNode('right', 12, 8), graphNode('top', 10, 6),
      ],
      edges: [
        graphEdge('left-spoke', 'left', 'center', [{ x: 8, y: 8 }, { x: 10, y: 8 }]),
        graphEdge('right-spoke', 'center', 'right', [{ x: 10, y: 8 }, { x: 12, y: 8 }]),
        graphEdge('top-spoke', 'top', 'center', [{ x: 10, y: 6 }, { x: 10, y: 8 }]),
      ],
    })
    const spokeResult = materializeGridV2Routes(
      spokeSnapshot,
      materializeGridV2StaticEntities(spokeSnapshot),
    )
    expect(spokeResult.junctions.find(junction => (
      junction.position.x === 10752 && junction.position.y === 8704
    ))?.routeIds).toHaveLength(3)

    const loopSnapshot = routeFixture({
      nodes: [graphNode('loop-node', 12, 12, 'bend')],
      edges: [graphEdge('closed-loop', 'loop-node', 'loop-node', [
        { x: 12, y: 12 }, { x: 14, y: 12 }, { x: 14, y: 14 },
        { x: 12, y: 14 }, { x: 12, y: 12 },
      ])],
    })
    const loopResult = materializeGridV2Routes(
      loopSnapshot,
      materializeGridV2StaticEntities(loopSnapshot),
    )
    const loopRoute = loopResult.routes[0]

    expect(loopResult.junctions).toEqual([
      expect.objectContaining({ kind: 'hub', routeIds: [loopRoute.id] }),
    ])
    expect(loopRoute.startAnchor).toEqual(loopRoute.endAnchor)
    expect(loopRoute.startAnchor.kind).toBe('junction')
    expect(loopRoute.linkedRouteIds).toEqual([])
  })
})

describe('canonical MapJSON v2 route geometry and identity', () => {
  it('chooses the lexicographically smaller open tuple and assigns exact route child IDs', () => {
    const snapshot = routeFixture({
      nodes: [graphNode('high', 9, 9), graphNode('low', 7, 7)],
      edges: [graphEdge('open-source', 'high', 'low', [
        { x: 9, y: 9 }, { x: 7, y: 9 }, { x: 7, y: 7 },
      ])],
      authoredFreeTerminals: [
        { sourceKey: 'high-terminal', position: { x: 9728, y: 9728 } },
        { sourceKey: 'low-terminal', position: { x: 7680, y: 7680 } },
      ],
    })
    const route = materializeGridV2Routes(
      snapshot,
      materializeGridV2StaticEntities(snapshot),
    ).routes[0]

    expect(route.id).toBe('route-38354a08-0')
    expect(route.startAnchor).toEqual({
      kind: 'free', position: { x: 7680, y: 7680 },
    })
    expect(route.endAnchor).toEqual({
      kind: 'free', position: { x: 9728, y: 9728 },
    })
    expect(route.path).toEqual({
      kind: 'orthogonal',
      points: [
        { id: 'route-38354a08-0-point-0', position: { x: 7680, y: 7680 }, locked: false },
        { id: 'route-38354a08-0-point-1', position: { x: 7680, y: 9728 }, locked: false },
        { id: 'route-38354a08-0-point-2', position: { x: 9728, y: 9728 }, locked: false },
      ],
      segmentIds: [
        'route-38354a08-0-segment-0',
        'route-38354a08-0-segment-1',
      ],
    })
  })

  it('chooses the minimum closed rotation across directions and pins closed IDs', () => {
    const snapshot = routeFixture({
      nodes: [graphNode('loop-node', 14, 14, 'bend')],
      edges: [graphEdge('closed-loop', 'loop-node', 'loop-node', [
        { x: 14, y: 14 }, { x: 12, y: 14 }, { x: 12, y: 12 },
        { x: 14, y: 12 }, { x: 14, y: 14 },
      ])],
    })
    const result = materializeGridV2Routes(snapshot, materializeGridV2StaticEntities(snapshot))
    const route = result.routes[0]

    expect(route.id).toBe('route-a8f4c97d-0')
    expect(route.path.points.map(point => point.position)).toEqual([
      { x: 12800, y: 12800 },
      { x: 12800, y: 14848 },
      { x: 14848, y: 14848 },
      { x: 14848, y: 12800 },
      { x: 12800, y: 12800 },
    ])
    expect(result.junctions).toEqual([{
      id: 'junction-46f5c77e-0',
      kind: 'hub',
      position: { x: 12800, y: 12800 },
      routeIds: ['route-a8f4c97d-0'],
    }])
  })

  it('rotates the corresponding node ownership marker to break tied closed rotations', () => {
    const snapshot = routeFixture({
      nodes: [graphNode('tied-loop-node', 30, 30, 'bend')],
      edges: [graphEdge('tied-closed', 'tied-loop-node', 'tied-loop-node', [
        { x: 30, y: 30 }, { x: 30, y: 32 }, { x: 32, y: 32 }, { x: 32, y: 30 },
        { x: 30, y: 30 }, { x: 30, y: 32 }, { x: 32, y: 32 }, { x: 32, y: 30 },
        { x: 30, y: 30 },
      ])],
    })
    const result = materializeGridV2Routes(snapshot, materializeGridV2StaticEntities(snapshot))
    const route = result.routes[0]

    expect(route.path.points.map(point => point.position)).toEqual([
      { x: 31232, y: 31232 }, { x: 31232, y: 33280 },
      { x: 33280, y: 33280 }, { x: 33280, y: 31232 },
      { x: 31232, y: 31232 }, { x: 31232, y: 33280 },
      { x: 33280, y: 33280 }, { x: 33280, y: 31232 },
      { x: 31232, y: 31232 },
    ])
    expect(route.id).toBe('route-749009c1-0')
    expect(result.junctions).toEqual([{
      id: 'junction-3a2f9f97-0',
      kind: 'hub',
      position: { x: 31232, y: 31232 },
      routeIds: ['route-749009c1-0'],
    }])
  })

  it('removes projected duplicate and collinear automatic points before assigning exact IDs', () => {
    const snapshot = routeFixture({
      nodes: [graphNode('room-node', 4, 2), graphNode('terminal-node', 4, 5)],
      edges: [graphEdge('source-room-route', 'room-node', 'terminal-node', [
        { x: 4, y: 2 }, { x: 4, y: 2 }, { x: 4, y: 3 },
        { x: 4, y: 4 }, { x: 4, y: 5 },
      ])],
    })
    const result = materializeGridV2Routes(snapshot, materializeGridV2StaticEntities(snapshot))
    const route = result.routes[0]

    expect(route.id).toBe('route-b5dd5935-0')
    expect(route.path.points.map(point => point.position)).toEqual([
      { x: 4096, y: 2560 },
      { x: 4608, y: 2560 },
      { x: 4608, y: 5632 },
    ])
    expect(result.junctions[0].id).toBe('junction-36cfb664-0')
    expect(route.path.points.map(point => point.id)).toEqual([
      'route-b5dd5935-0-point-0',
      'route-b5dd5935-0-point-1',
      'route-b5dd5935-0-point-2',
    ])
    expect(route.path.segmentIds).toEqual([
      'route-b5dd5935-0-segment-0',
      'route-b5dd5935-0-segment-1',
    ])
  })

  it('sorts routes canonically and keeps existing bytes under graph reversal, permutation, and unrelated insertion', () => {
    const makeSnapshot = () => routeFixture({
      nodes: [
        graphNode('a-start', 2, 10), graphNode('a-end', 4, 10),
        graphNode('b-start', 8, 10), graphNode('b-end', 10, 10),
      ],
      edges: [
        graphEdge('stable-a', 'a-start', 'a-end', [{ x: 2, y: 10 }, { x: 4, y: 10 }]),
        graphEdge('stable-b', 'b-start', 'b-end', [{ x: 8, y: 10 }, { x: 10, y: 10 }]),
      ],
      authoredFreeTerminals: [
        { sourceKey: 'a-start', position: { x: 2560, y: 10752 } },
        { sourceKey: 'a-end', position: { x: 4608, y: 10752 } },
        { sourceKey: 'b-start', position: { x: 8704, y: 10752 } },
        { sourceKey: 'b-end', position: { x: 10752, y: 10752 } },
      ],
    })
    const base = makeSnapshot()
    const baseResult = materializeGridV2Routes(base, materializeGridV2StaticEntities(base))
    const changed = makeSnapshot()
    changed.geometry.corridorGraph.nodes.reverse()
    changed.geometry.corridorGraph.edges = changed.geometry.corridorGraph.edges
      .reverse()
      .map(edge => ({
        ...edge,
        fromNodeId: edge.toNodeId,
        toNodeId: edge.fromNodeId,
        path: [...edge.path].reverse(),
      }))
    changed.geometry.corridorGraph.nodes.push(
      graphNode('unrelated-start', 15, 10), graphNode('unrelated-end', 17, 10),
    )
    changed.geometry.corridorGraph.edges.unshift({
      ...graphEdge('unrelated', 'unrelated-start', 'unrelated-end', [
        { x: 15, y: 10 }, { x: 17, y: 10 },
      ]),
    })
    changed.geometry.authoredFreeTerminals.push(
      { sourceKey: 'unrelated-start', position: { x: 15872, y: 10752 } },
      { sourceKey: 'unrelated-end', position: { x: 17920, y: 10752 } },
    )
    const changedResult = materializeGridV2Routes(
      changed,
      materializeGridV2StaticEntities(changed),
    )
    const retained = changedResult.routes.filter(route => (
      route.path.points.every(point => point.position.x < 15000)
    ))

    expect(baseResult.routes.map(route => route.path.points[0].position.x)).toEqual([10752, 2560])
    expect(JSON.stringify(retained)).toBe(JSON.stringify(baseResult.routes))
  })
})

describe('standalone MapJSON v2 pressure, layer, and root writing', () => {
  it('preserves room-port root anchors and matching door route IDs through strict import', () => {
    const snapshot = routeFixture({
      nodes: [graphNode('room-node', 4, 2), graphNode('terminal-node', 4, 5)],
      edges: [graphEdge('source-room-route', 'room-node', 'terminal-node', [
        { x: 4, y: 2 }, { x: 4, y: 5 },
      ])],
    })
    const map = writeGridMapJsonV2(snapshot)
    const route = map.decks[0].routes[0]
    const roomAnchor = [route.startAnchor, route.endAnchor].find(
      anchor => anchor.kind === 'roomPort',
    )

    expect(roomAnchor).toEqual({
      kind: 'roomPort', roomId: 'room-a', portId: 'port-room-a-2',
    })
    expect(map.decks[0].doors.find(door => door.id === 'door-port-room-a-2')?.routeIds)
      .toEqual([route.id])
    const imported = importGeneratedMapToV3({ format: 'map-json-v2', map })
    if (!imported.success) throw new Error(JSON.stringify(imported.diagnostics))
    const importedRoute = imported.document.decks[0].routes[0]
    expect([importedRoute.startAnchor, importedRoute.endAnchor]).toContainEqual(roomAnchor)
  })

  it('maps pressure v1 source identities to sorted final v2 door identities', () => {
    const map = writeGridMapJsonV2(staticFixture())

    expect(map.decks[0].pressure).toEqual({
      version: 2,
      outsideCompartmentId: 'pressure:vacuum',
      externalEnvironment: 'vacuum',
      compartments: [
        {
          id: 'pressure:airlock:room-a',
          label: 'Airlock chamber',
          kind: 'airlock',
          nominalState: 'cycling',
          roomIds: ['room-a'],
          facilitySectionIds: [],
          facilityConnectionIds: [],
        },
        {
          id: 'pressure:facility-main',
          label: 'Main pressurized facility',
          kind: 'pressurized',
          nominalState: 'pressurized',
          roomIds: ['room-b'],
          facilitySectionIds: [],
          facilityConnectionIds: [],
        },
        {
          id: 'pressure:vacuum',
          label: 'Exterior vacuum',
          kind: 'exterior',
          nominalState: 'vacuum',
          roomIds: [],
          facilitySectionIds: [],
          facilityConnectionIds: [],
        },
      ],
      exteriorHatchDoorIds: ['hatch-room-a-exterior'],
      interlockGroups: [{
        id: 'interlock:room-a',
        chamberRoomId: 'room-a',
        innerDoorIds: ['door-port-room-a-3'],
        outerDoorId: 'hatch-room-a-exterior',
      }],
    })
  })

  it.each([
    ['missing inner-port mapping', /unresolved inner port/, (snapshot: any) => {
      snapshot.geometry.pressureSource.interlockGroups[0].innerPortIds = ['port-room-a-missing']
    }],
    ['duplicate inner-port mapping', /duplicate inner port/, (snapshot: any) => {
      snapshot.geometry.pressureSource.interlockGroups[0].innerPortIds.push('port-room-a-3')
    }],
    ['conflicting inner-port mapping', /Duplicate interlock inner port/, (snapshot: any) => {
      snapshot.geometry.pressureSource.interlockGroups.push({
        id: 'interlock:room-a-secondary',
        chamberRoomId: 'room-a',
        innerPortIds: ['port-room-a-3'],
      })
    }],
    ['cross-compartment hatch mapping', /contradictory compartment references/, (snapshot: any) => {
      snapshot.geometry.pressureSource.exteriorHatches[0].fromCompartmentId = 'pressure:facility-main'
    }],
  ])('rejects %s', (_label, message, mutate) => {
    const snapshot = mutableStaticFixture()
    mutate(snapshot)
    expect(() => writeGridMapJsonV2(snapshot)).toThrow(message)
  })

  it.each([
    ['unknown room membership', /unknown room: room-missing/, (snapshot: any) => {
      snapshot.geometry.pressureSource.compartments[0].roomIds.push('room-missing')
    }],
    ['missing room membership', /missing pressure compartment ownership: room-b/, (snapshot: any) => {
      snapshot.geometry.pressureSource.compartments[0].roomIds = []
    }],
  ])('rejects pressure compartments with %s', (_label, message, mutate) => {
    const snapshot = mutableStaticFixture()
    mutate(snapshot)
    expect(() => writeGridMapJsonV2(snapshot)).toThrow(message)
  })

  it('authors one total architecture layer in fixed kind and ID order', () => {
    const map = writeGridMapJsonV2(staticFixture())
    const deck = map.decks[0]

    expect(deck.layers).toEqual([{
      id: 'layer-generated-deck-0-a708a7fb-architecture',
      role: 'architecture',
      name: 'Architecture',
      visible: true,
      locked: false,
      opacity: 1,
      order: 0,
      elements: [
        { kind: 'envelope', id: 'envelope-generated-deck-0-a708a7fb' },
        { kind: 'structuralVoid', id: 'void-d1d9a3a1-0' },
        { kind: 'zone', id: 'zone-99962f77-0' },
        { kind: 'zone', id: 'zone-d3b88bf6-0' },
        { kind: 'room', id: 'room-a' },
        { kind: 'room', id: 'room-b' },
        { kind: 'port', id: 'port-room-a-0' },
        { kind: 'port', id: 'port-room-a-1' },
        { kind: 'port', id: 'port-room-a-2' },
        { kind: 'port', id: 'port-room-a-3' },
        { kind: 'port', id: 'port-room-a-exterior-hatch' },
        { kind: 'port', id: 'port-room-b-0' },
        { kind: 'door', id: 'door-port-room-a-0' },
        { kind: 'door', id: 'door-port-room-a-1' },
        { kind: 'door', id: 'door-port-room-a-2' },
        { kind: 'door', id: 'door-port-room-a-3' },
        { kind: 'door', id: 'door-port-room-b-0' },
        { kind: 'door', id: 'hatch-room-a-exterior' },
      ],
    }])
    expect(deck.routes.every(route => route.layerId === deck.layers[0].id)).toBe(true)
    expect(new Set(deck.layers[0].elements.map(element => `${element.kind}:${element.id}`)).size)
      .toBe(deck.layers[0].elements.length)
  })

  it('writes exact effective metadata and recursively freezes detached output', () => {
    const snapshot = mutableStaticFixture()
    const map = writeGridMapJsonV2(snapshot)

    expect(map).toMatchObject({
      version: '2.0.0',
      documentId: 'generated-document-554f7527',
      generatorVersion: '0.1.0',
      units: { kind: 'fixed-point-grid', unitsPerCell: 1024 },
      meta: {
        name: 'Ship courier',
        archetype: 'ship',
        subtype: 'courier',
        sizeTier: 'xs',
        seed: 'static-fixture',
        generatedAt: '2026-08-03T12:00:00.000Z',
        tags: ['ship', 'courier', 'xs', 'grid-generated'],
        ttrpgMetrics: snapshot.metrics,
      },
      decks: [{
        id: 'generated-deck-0-a708a7fb',
        name: 'Main Deck',
        level: 0,
        facilityAuthorship: { kind: 'envelope-authored' },
      }],
    })
    expect(map.meta.ttrpgMetrics).not.toBe(snapshot.metrics)
    expect(map.decks[0].facilityEnvelope).not.toBe(snapshot.geometry.facilityEnvelope)
    expectDeepFrozen(map)
  })

  it.each([
    ['ship', 'courier', 'standalone-v2-ship'],
    ['station', 'research', 'standalone-v2-station'],
    ['outpost', 'mining', 'standalone-v2-outpost'],
  ] as const)('strict-imports a generated %s snapshot with unique V3 stable IDs', (
    archetype,
    subtype,
    seed,
  ) => {
    const generated = generateGridMaterialization({
      seed,
      archetype,
      subtype,
      sizeTier: 'xs',
      loopiness: 0.5,
      danger: 0.3,
    }, '2026-08-03T12:00:00.000Z', [])
    expect(generated.success).toBe(true)
    const map = writeGridMapJsonV2(generated.snapshot!)
    const imported = importGeneratedMapToV3({ format: 'map-json-v2', map })

    if (!imported.success) throw new Error(JSON.stringify(imported.diagnostics))
    expect(imported.document.decks).toHaveLength(1)
    expect(imported.document.decks[0].facilityAuthorship).toEqual({ kind: 'envelope-authored' })
    const stableIds = mapDeckV3StableIds(imported.document.decks[0])
    expect(new Set(stableIds).size).toBe(stableIds.length)
    expect(imported.document.id).not.toBe(imported.document.decks[0].id)
  })
})
