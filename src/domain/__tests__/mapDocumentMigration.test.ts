import { describe, expect, it } from 'vitest'
import type { MultiPolygon } from '../../geometry/types'
import {
  GEOMETRY_UNITS_PER_CELL,
  createMapDocumentV2,
  migrateMapDocumentV2ToV3,
  normalizedDocumentJson,
  type MapDocumentV2Content,
} from '..'

const U = GEOMETRY_UNITS_PER_CELL

function rectangle(x = 0, y = 0, width = 10 * U, height = 8 * U): MultiPolygon {
  return {
    polygons: [{
      outer: [
        { x, y },
        { x: x + width, y },
        { x: x + width, y: y + height },
        { x, y: y + height },
        { x, y },
      ],
      holes: [],
    }],
  }
}

function isUpgradedVersionPath(path: string): boolean {
  return path === '$.schemaVersion' || /^\$\.decks\[\d+\]\.pressure\.version$/.test(path)
}

function assertPreservedTreeIsIdentityDisjoint(
  source: unknown,
  target: unknown,
  path = '$',
): void {
  if (path === '$.units') {
    expect(target, `${path} is the intentionally shared immutable units singleton`).toBe(source)
    return
  }
  if (source === null || typeof source !== 'object') {
    if (!isUpgradedVersionPath(path)) expect(target, path).toBe(source)
    return
  }

  expect(target, `${path} must remain an object or array`).not.toBeNull()
  expect(typeof target, `${path} must remain an object or array`).toBe('object')
  expect(target, `${path} must be detached from the V2 source`).not.toBe(source)
  if (Array.isArray(source)) {
    expect(Array.isArray(target), `${path} must remain an array`).toBe(true)
    if (!Array.isArray(target)) return
    expect(target, `${path} must preserve array length`).toHaveLength(source.length)
    source.forEach((value, index) => {
      assertPreservedTreeIsIdentityDisjoint(value, target[index], `${path}[${index}]`)
    })
    return
  }
  if (target === null || typeof target !== 'object') return
  for (const key of Object.keys(source)) {
    expect(Reflect.has(target, key), `${path}.${key} must remain present`).toBe(true)
    assertPreservedTreeIsIdentityDisjoint(
      Reflect.get(source, key),
      Reflect.get(target, key),
      `${path}.${key}`,
    )
  }
}

function assertDeepFrozen(value: unknown, path = '$'): void {
  if (value === null || typeof value !== 'object') return
  expect(Object.isFrozen(value), `${path} must be frozen`).toBe(true)
  for (const key of Reflect.ownKeys(value)) {
    assertDeepFrozen(Reflect.get(value, key), `${path}.${String(key)}`)
  }
}

function pressureRouteDocument(): MapDocumentV2Content {
  return {
    id: 'map-1',
    archetype: 'ship',
    generatorVersion: ' generator-custom ',
    provenance: {
      source: ' occupancy-generator ',
      sourceVersion: ' map-json-v1 ',
      seed: ' seed-42 ',
      subtype: ' deep-space-carrier ',
      sizeTier: ' capital ',
      generatedAt: ' 2026-07-30T18:00:00Z ',
      parentDocumentId: 'parent-map',
      stages: [{ name: ' layout ', version: ' 3 ' }],
    },
    locks: [
      {
        id: 'lock-room',
        scope: 'geometry',
        target: {
          kind: 'entity',
          deckId: 'deck-a',
          entityKind: 'room',
          entityId: 'chamber',
        },
        reason: ' preserve airlock ',
      },
      {
        id: 'lock-deck',
        scope: 'hull',
        target: { kind: 'deck', deckId: 'deck-a' },
      },
      {
        id: 'lock-document',
        scope: 'style',
        target: { kind: 'document' },
      },
    ],
    decks: [{
      id: 'deck-a',
      name: ' Deck A ',
      level: 0,
      facilityEnvelope: {
        id: 'hull',
        archetype: 'ship',
        geometry: rectangle(),
      },
      structuralVoids: [{
        id: 'void',
        kind: ' future-reactor-keepout ',
        geometry: rectangle(8 * U, 6 * U, U, U),
        traversable: false,
        visibleToPlayer: true,
      }],
      zonePolygons: [{
        id: 'zone',
        role: ' experimental-engineering ',
        geometry: rectangle(),
        adjacencyConstraints: [{ kind: 'prefer', targetRole: ' future-cargo ', weight: 2 }],
      }],
      rooms: [
        {
          id: 'chamber',
          type: ' custom-airlock ',
          name: ' Chamber ',
          geometry: { kind: 'rect', x: U, y: U, width: 2 * U, height: 2 * U },
          pressureCompartmentId: 'pressure-chamber',
          ports: [
            {
              id: 'port-outer',
              side: 'west',
              offset: 0.5,
              mode: 'fixed',
              routeIds: [],
              doorId: 'door-outer',
            },
            {
              id: 'port-inner',
              side: 'east',
              offset: 0.5,
              mode: 'sliding',
              routeIds: ['route-door'],
              doorId: 'door-inner',
            },
          ],
        },
        {
          id: 'main-room',
          type: ' unknown-future-room ',
          name: ' Main ',
          geometry: { kind: 'polygon', geometry: rectangle(4 * U, U, 4 * U, 4 * U) },
          zoneId: 'zone',
          exterior: true,
          tags: [' generated ', ' high-risk '],
          circulationRole: ' through-room ',
          pressureCompartmentId: 'pressure-main',
          ports: [{
            id: 'port-main',
            side: 'south',
            offset: 0,
            mode: 'fixed',
            routeIds: ['route-port'],
          }],
        },
        {
          id: 'internal-chamber',
          type: ' internal-airlock ',
          name: ' Internal Chamber ',
          geometry: { kind: 'rect', x: U, y: 5 * U, width: 2 * U, height: 2 * U },
          pressureCompartmentId: 'pressure-internal-chamber',
          ports: [
            {
              id: 'port-internal-a',
              side: 'west',
              offset: 0.5,
              mode: 'fixed',
              routeIds: [],
              doorId: 'door-internal-a',
            },
            {
              id: 'port-internal-b',
              side: 'east',
              offset: 0.5,
              mode: 'fixed',
              routeIds: [],
              doorId: 'door-internal-b',
            },
          ],
        },
      ],
      doors: [
        {
          id: 'door-outer',
          roomId: 'chamber',
          portId: 'port-outer',
          semantic: ' future-docking-hatch ',
          routeIds: [],
          pressureBoundary: true,
          pressureRole: 'outer-hatch',
          interlockGroupId: 'interlock',
          fromCompartmentId: 'pressure-chamber',
          toCompartmentId: 'pressure-outside',
          exterior: true,
        },
        {
          id: 'door-inner',
          roomId: 'chamber',
          portId: 'port-inner',
          semantic: ' secure ',
          routeIds: ['route-door'],
          pressureBoundary: true,
          pressureRole: 'inner-hatch',
          interlockGroupId: 'interlock',
          fromCompartmentId: 'pressure-chamber',
          toCompartmentId: 'pressure-main',
          exterior: false,
        },
        {
          id: 'door-internal-a',
          roomId: 'internal-chamber',
          portId: 'port-internal-a',
          semantic: ' internal-hatch-a ',
          routeIds: [],
          pressureBoundary: true,
          pressureRole: 'inner-hatch',
          interlockGroupId: 'internal-interlock',
          fromCompartmentId: 'pressure-internal-chamber',
          toCompartmentId: 'pressure-main',
          exterior: false,
        },
        {
          id: 'door-internal-b',
          roomId: 'internal-chamber',
          portId: 'port-internal-b',
          semantic: ' internal-hatch-b ',
          routeIds: [],
          pressureBoundary: true,
          pressureRole: 'inner-hatch',
          interlockGroupId: 'internal-interlock',
          fromCompartmentId: 'pressure-internal-chamber',
          toCompartmentId: 'pressure-main',
          exterior: false,
        },
      ],
      routes: [
        {
          id: 'route-door',
          kind: ' future-main-circulation ',
          layerId: 'layer-main',
          width: U,
          clearance: 0,
          startAnchor: { kind: 'door', roomId: 'chamber', doorId: 'door-inner' },
          endAnchor: { kind: 'junction', junctionId: 'junction' },
          path: {
            kind: 'orthogonal',
            points: [
              { id: 'point-d1', position: { x: 3 * U, y: 2 * U }, locked: true },
              { id: 'point-d2', position: { x: 5 * U, y: 2 * U }, locked: false },
            ],
            segmentIds: ['segment-door'],
          },
          linkedRouteIds: [],
        },
        {
          id: 'route-junction',
          kind: ' service ',
          layerId: 'layer-main',
          width: U,
          clearance: U,
          startAnchor: { kind: 'junction', junctionId: 'junction' },
          endAnchor: { kind: 'free', position: { x: 7 * U, y: 4 * U } },
          path: {
            kind: 'orthogonal',
            points: [
              { id: 'point-j1', position: { x: 5 * U, y: 2 * U }, locked: false },
              { id: 'point-j2', position: { x: 5 * U, y: 4 * U }, locked: false },
              { id: 'point-j3', position: { x: 7 * U, y: 4 * U }, locked: false },
            ],
            segmentIds: ['segment-j1', 'segment-j2'],
          },
          linkedRouteIds: [],
        },
        {
          id: 'route-port',
          kind: ' main ',
          layerId: 'layer-main',
          width: U,
          clearance: 0,
          startAnchor: { kind: 'roomPort', roomId: 'main-room', portId: 'port-main' },
          endAnchor: { kind: 'free', position: { x: 6 * U, y: 7 * U } },
          path: {
            kind: 'orthogonal',
            points: [
              { id: 'point-p1', position: { x: 4 * U, y: 5 * U }, locked: false },
              { id: 'point-p2', position: { x: 4 * U, y: 7 * U }, locked: false },
              { id: 'point-p3', position: { x: 6 * U, y: 7 * U }, locked: false },
            ],
            segmentIds: ['segment-p1', 'segment-p2'],
          },
          linkedRouteIds: [],
        },
        {
          id: 'route-target',
          kind: ' main ',
          layerId: 'layer-main',
          width: U,
          clearance: 0,
          startAnchor: { kind: 'free', position: { x: 8 * U, y: U } },
          endAnchor: { kind: 'free', position: { x: 8 * U, y: 5 * U } },
          path: {
            kind: 'orthogonal',
            points: [
              { id: 'point-t1', position: { x: 8 * U, y: U }, locked: false },
              { id: 'point-t2', position: { x: 8 * U, y: 5 * U }, locked: false },
            ],
            segmentIds: ['segment-target'],
          },
          linkedRouteIds: ['route-branch'],
        },
        {
          id: 'route-branch',
          kind: ' main ',
          layerId: 'layer-main',
          width: U,
          clearance: 0,
          startAnchor: {
            kind: 'corridorPoint',
            corridorId: 'route-target',
            segmentId: 'segment-target',
            offset: 0.5,
            sourcePointId: 'source-point-exact',
          },
          endAnchor: { kind: 'free', position: { x: 9 * U, y: 3 * U } },
          path: {
            kind: 'orthogonal',
            points: [
              { id: 'point-b1', position: { x: 8 * U, y: 3 * U }, locked: false },
              { id: 'point-b2', position: { x: 9 * U, y: 3 * U }, locked: false },
            ],
            segmentIds: ['segment-branch'],
          },
          linkedRouteIds: ['route-target'],
        },
      ],
      junctions: [{
        id: 'junction',
        kind: 'T',
        position: { x: 5 * U, y: 2 * U },
        routeIds: ['route-door', 'route-junction'],
      }],
      pressure: {
        version: 1,
        outsideCompartmentId: 'pressure-outside',
        externalEnvironment: 'vacuum',
        compartments: [
          {
            id: 'pressure-outside',
            label: ' Outside ',
            kind: 'exterior',
            nominalState: 'vacuum',
            roomIds: [],
          },
          {
            id: 'pressure-chamber',
            label: ' Chamber ',
            kind: 'airlock',
            nominalState: 'cycling',
            roomIds: ['chamber'],
          },
          {
            id: 'pressure-main',
            label: ' Main ',
            kind: 'pressurized',
            nominalState: 'pressurized',
            roomIds: ['main-room'],
          },
          {
            id: 'pressure-internal-chamber',
            label: ' Internal Chamber ',
            kind: 'airlock',
            nominalState: 'cycling',
            roomIds: ['internal-chamber'],
          },
        ],
        exteriorHatchDoorIds: ['door-outer'],
        interlockGroups: [
          {
            id: 'interlock',
            chamberRoomId: 'chamber',
            innerDoorIds: ['door-inner'],
            outerDoorId: 'door-outer',
          },
          {
            id: 'internal-interlock',
            chamberRoomId: 'internal-chamber',
            innerDoorIds: ['door-internal-a', 'door-internal-b'],
          },
        ],
      },
      layers: [{
        id: 'layer-main',
        role: ' future-architecture ',
        name: ' Structure ',
        visible: true,
        locked: false,
        opacity: 1,
        order: 0,
        elements: [
          { kind: 'envelope', id: 'hull' },
          { kind: 'structuralVoid', id: 'void' },
          { kind: 'zone', id: 'zone' },
          { kind: 'room', id: 'chamber' },
          { kind: 'port', id: 'port-inner' },
          { kind: 'door', id: 'door-inner' },
          { kind: 'route', id: 'route-door' },
          { kind: 'route', id: 'route-junction' },
          { kind: 'route', id: 'route-port' },
          { kind: 'route', id: 'route-target' },
          { kind: 'route', id: 'route-branch' },
          { kind: 'junction', id: 'junction' },
        ],
      }],
    }, {
      id: 'deck-b',
      name: ' Deck B ',
      level: 1,
      facilityEnvelope: {
        id: 'hull-b',
        archetype: 'ship',
        geometry: rectangle(-2 * U, -U, 4 * U, 3 * U),
      },
      structuralVoids: [],
      zonePolygons: [{
        id: 'zone-b',
        role: ' observation ',
        geometry: rectangle(-2 * U, -U, 4 * U, 3 * U),
        adjacencyConstraints: [],
      }],
      rooms: [{
        id: 'room-b',
        type: ' observation ',
        name: ' Observation ',
        geometry: { kind: 'rect', x: -U, y: 0, width: U, height: U },
        ports: [],
        zoneId: 'zone-b',
      }],
      doors: [],
      routes: [],
      junctions: [],
      layers: [{
        id: 'layer-b',
        role: ' structure ',
        name: ' Structure B ',
        visible: true,
        locked: false,
        opacity: 0.75,
        order: 1,
        elements: [
          { kind: 'envelope', id: 'hull-b' },
          { kind: 'zone', id: 'zone-b' },
          { kind: 'room', id: 'room-b' },
        ],
      }],
    }],
  }
}

describe('migrateMapDocumentV2ToV3', () => {
  it('caches the normalized V2 source decks array once', () => {
    const source = createMapDocumentV2(pressureRouteDocument())
    const decks = source.decks
    const input = { ...source }
    let reads = 0
    Object.defineProperty(input, 'decks', {
      enumerable: true,
      get() {
        reads += 1
        if (reads === 1) return decks
        throw new Error('migration reread source decks')
      },
    })

    expect(migrateMapDocumentV2ToV3(input).decks).toHaveLength(decks.length)
    expect(reads).toBe(1)
  })

  it('detaches and preserves normalized V2 data while adding deterministic V3 defaults', () => {
    const v2 = createMapDocumentV2(pressureRouteDocument())
    const before = normalizedDocumentJson(v2)

    const migrated = migrateMapDocumentV2ToV3(v2)
    const migratedAgain = migrateMapDocumentV2ToV3(v2)

    expect(normalizedDocumentJson(v2)).toBe(before)
    expect(normalizedDocumentJson(migratedAgain)).toBe(normalizedDocumentJson(migrated))
    assertPreservedTreeIsIdentityDisjoint(v2, migrated)
    assertDeepFrozen(migrated)
    expect(migrated.schemaVersion).toBe(3)
    expect(migrated.generatorVersion).toBe(v2.generatorVersion)
    expect(migrated.units).toEqual(v2.units)
    expect(migrated.id).toBe(v2.id)
    expect(migrated.archetype).toBe(v2.archetype)
    expect(migrated.locks).toEqual(v2.locks)
    expect(migrated.provenance).toEqual(v2.provenance)
    expect(migrated.provenance.parentDocumentId).toBe('parent-map')
    expect(migrated.locks.map(lock => lock.target.kind)).toEqual(['entity', 'deck', 'document'])
    expect(migrated.decks.map(deck => deck.facilityAuthorship)).toEqual([
      { kind: 'envelope-authored' },
      { kind: 'envelope-authored' },
    ])
    expect(migrated.decks[1].pressure).toBeUndefined()
    expect(migrated.decks[1].zonePolygons).toEqual(v2.decks[1].zonePolygons)
    expect(migrated.decks[1].rooms).toEqual(v2.decks[1].rooms)

    const sourceDeck = v2.decks[0]
    const deck = migrated.decks[0]
    expect(deck).not.toBe(sourceDeck)
    expect(deck.facilityAuthorship).toEqual({ kind: 'envelope-authored' })
    expect(deck.facilityEnvelope).toEqual(sourceDeck.facilityEnvelope)
    expect(deck.facilityEnvelope).not.toBe(sourceDeck.facilityEnvelope)
    expect(deck.structuralVoids).toEqual(sourceDeck.structuralVoids)
    expect(deck.zonePolygons).toEqual(sourceDeck.zonePolygons)
    expect(deck.rooms).toEqual(sourceDeck.rooms)
    expect(deck.doors).toEqual(sourceDeck.doors)
    expect(deck.junctions).toEqual(sourceDeck.junctions)
    expect(deck.layers).toEqual(sourceDeck.layers)
    expect(deck.routes.map(({ profile: _profile, ...route }) => route)).toEqual(sourceDeck.routes)
    expect(deck.routes.map(route => route.profile)).toEqual(sourceDeck.routes.map(route => ({
      version: 1,
      purpose: route.kind,
      traversalMode: 'walk',
      exposure: 'interior',
      hazardRoles: [],
      scenarioRoles: [],
    })))

    expect(deck.pressure?.version).toBe(2)
    expect(deck.pressure?.compartments.map(compartment => ({
      id: compartment.id,
      label: compartment.label,
      kind: compartment.kind,
      nominalState: compartment.nominalState,
      roomIds: compartment.roomIds,
    }))).toEqual(sourceDeck.pressure?.compartments)
    expect(deck.pressure?.compartments.every(compartment =>
      compartment.facilitySectionIds.length === 0
      && compartment.facilityConnectionIds.length === 0
    )).toBe(true)
    expect(deck.pressure).toMatchObject({
      outsideCompartmentId: sourceDeck.pressure?.outsideCompartmentId,
      externalEnvironment: sourceDeck.pressure?.externalEnvironment,
      exteriorHatchDoorIds: sourceDeck.pressure?.exteriorHatchDoorIds,
      interlockGroups: sourceDeck.pressure?.interlockGroups,
    })
    expect(deck.pressure?.interlockGroups[0].outerDoorId).toBe('door-outer')
    expect(deck.pressure?.interlockGroups[1]).not.toHaveProperty('outerDoorId')
  })
})
