import { describe, expect, it } from 'vitest'
import type { MultiPolygon } from '../../geometry/types'
import {
  EnvelopeProjectionError,
  createMapDocumentV3,
  migrateMapDocumentV2ToV3,
  normalizedDocumentJson,
  projectEnvelopeAuthoredV3ToV2,
  type EnvelopeProjectionErrorCode,
  type MapDocumentV3,
  type MapDocumentV3Content,
} from '..'

const U = 1_024

type Mutable<T> = T extends readonly (infer Item)[]
  ? Mutable<Item>[]
  : T extends object
    ? { -readonly [Key in keyof T]: Mutable<T[Key]> }
    : T

type MutableMapDocumentV3 = Mutable<MapDocumentV3>
type FixtureOverride = (document: MutableMapDocumentV3) => void

function rectangle(x: number, y: number, width: number, height: number): MultiPolygon {
  return {
    polygons: [{
      outer: [
        { x, y },
        { x: x + width, y },
        { x: x + width, y: y + height },
        { x, y: y + height },
      ],
      holes: [],
    }],
  }
}

function defaultProfile(purpose: string) {
  return {
    version: 1 as const,
    purpose,
    traversalMode: 'walk',
    exposure: 'interior' as const,
    hazardRoles: [],
    scenarioRoles: [],
  }
}

function projectableEnvelopeV3Content(): MapDocumentV3Content {
  const ordinaryEntityLocks = [
    ['envelope', 'envelope-a'],
    ['structuralVoid', 'void-a'],
    ['zone', 'zone-a'],
    ['room', 'airlock-a'],
    ['port', 'port-outer-a'],
    ['door', 'door-outer-a'],
    ['route', 'route-trunk-a'],
    ['junction', 'junction-a'],
    ['layer', 'layer-a'],
  ] as const
  const scopes = ['geometry', 'content', 'connections', 'routes', 'hull', 'style'] as const

  return {
    id: 'projection-document',
    archetype: 'ship',
    generatorVersion: 'projection-generator-v1',
    provenance: {
      source: 'projection-fixture',
      sourceVersion: '3.0.0',
      seed: 'fixture-seed',
      subtype: 'courier',
      sizeTier: 'small',
      generatedAt: '2026-08-03T12:00:00.000Z',
      parentDocumentId: 'parent-document',
      stages: [
        { name: 'layout', version: '1' },
        { name: 'topology', version: '2' },
      ],
    },
    locks: [
      { id: 'lock-document', scope: 'style', target: { kind: 'document' }, reason: 'theme' },
      { id: 'lock-deck', scope: 'hull', target: { kind: 'deck', deckId: 'deck-a' } },
      ...ordinaryEntityLocks.map(([entityKind, entityId], index) => ({
        id: `lock-${entityKind}`,
        scope: scopes[index % scopes.length],
        target: { kind: 'entity' as const, deckId: 'deck-a', entityKind, entityId },
        reason: `preserve-${entityKind}`,
      })),
    ],
    decks: [{
      id: 'deck-a',
      name: 'Pressure Deck',
      level: 0,
      facilityEnvelope: {
        id: 'envelope-a',
        archetype: 'ship',
        geometry: rectangle(0, 0, 12 * U, 8 * U),
      },
      facilityAuthorship: { kind: 'envelope-authored' },
      structuralVoids: [{
        id: 'void-a',
        kind: 'reactor-clearance',
        geometry: rectangle(10 * U, 6 * U, U, U),
        traversable: false,
        visibleToPlayer: true,
      }],
      zonePolygons: [{
        id: 'zone-a',
        role: 'operations',
        geometry: rectangle(U, U, 8 * U, 5 * U),
        adjacencyConstraints: [
          { kind: 'prefer', targetRole: 'engineering', weight: 1.5 },
          { kind: 'avoid', targetRole: 'cargo' },
        ],
      }],
      rooms: [{
        id: 'airlock-a',
        type: 'airlock',
        name: 'Main Airlock',
        geometry: { kind: 'rect', x: U, y: U, width: 2 * U, height: 2 * U },
        ports: [{
          id: 'port-outer-a', side: 'west', offset: 0.5, mode: 'fixed',
          routeIds: [], doorId: 'door-outer-a',
        }, {
          id: 'port-inner-a', side: 'east', offset: 0.5, mode: 'sliding',
          routeIds: [], doorId: 'door-inner-a',
        }],
        zoneId: 'zone-a',
        exterior: false,
        tags: ['entry', 'pressure'],
        circulationRole: 'entry',
        pressureCompartmentId: 'pressure-airlock-a',
      }, {
        id: 'room-main-a',
        type: 'bridge',
        name: 'Bridge',
        geometry: { kind: 'rect', x: 4 * U, y: U, width: 3 * U, height: 2 * U },
        ports: [],
        zoneId: 'zone-a',
        exterior: false,
        tags: ['command'],
        pressureCompartmentId: 'pressure-main-a',
      }],
      doors: [{
        id: 'door-outer-a', roomId: 'airlock-a', portId: 'port-outer-a', semantic: 'airlock',
        routeIds: [], pressureBoundary: true, pressureRole: 'outer-hatch',
        interlockGroupId: 'interlock-a', fromCompartmentId: 'pressure-airlock-a',
        toCompartmentId: 'pressure-outside-a', exterior: true,
      }, {
        id: 'door-inner-a', roomId: 'airlock-a', portId: 'port-inner-a', semantic: 'secure',
        routeIds: [], pressureBoundary: true, pressureRole: 'inner-hatch',
        interlockGroupId: 'interlock-a', fromCompartmentId: 'pressure-airlock-a',
        toCompartmentId: 'pressure-main-a', exterior: false,
      }],
      routes: [{
        id: 'route-trunk-a', kind: 'corridor', layerId: 'layer-a', width: U, clearance: 0,
        startAnchor: { kind: 'free', position: { x: 8 * U, y: U } },
        endAnchor: { kind: 'free', position: { x: 8 * U, y: 7 * U } },
        path: {
          kind: 'orthogonal',
          points: [
            { id: 'point-trunk-start-a', position: { x: 8 * U, y: U }, locked: true },
            { id: 'point-trunk-end-a', position: { x: 8 * U, y: 7 * U }, locked: false },
          ],
          segmentIds: ['segment-trunk-a'],
        },
        linkedRouteIds: ['route-branch-a'],
        profile: defaultProfile('corridor'),
      }, {
        id: 'route-branch-a', kind: 'service', layerId: 'layer-a', width: U / 2, clearance: U / 4,
        startAnchor: {
          kind: 'corridorPoint', corridorId: 'route-trunk-a', segmentId: 'segment-trunk-a',
          offset: 0.5, sourcePointId: 'source-point-a',
        },
        endAnchor: { kind: 'free', position: { x: 10 * U, y: 4 * U } },
        path: {
          kind: 'orthogonal',
          points: [
            { id: 'point-branch-start-a', position: { x: 8 * U, y: 4 * U }, locked: false },
            { id: 'point-branch-end-a', position: { x: 10 * U, y: 4 * U }, locked: false },
          ],
          segmentIds: ['segment-branch-a'],
        },
        linkedRouteIds: ['route-trunk-a'],
        profile: defaultProfile('service'),
      }],
      junctions: [{
        id: 'junction-a', kind: 'hub', position: { x: 9 * U, y: 6 * U }, routeIds: [],
      }],
      pressure: {
        version: 2,
        outsideCompartmentId: 'pressure-outside-a',
        externalEnvironment: 'vacuum',
        compartments: [{
          id: 'pressure-outside-a', label: 'Outside', kind: 'exterior', nominalState: 'vacuum',
          roomIds: [], facilitySectionIds: [], facilityConnectionIds: [],
        }, {
          id: 'pressure-airlock-a', label: 'Airlock', kind: 'airlock', nominalState: 'cycling',
          roomIds: ['airlock-a'], facilitySectionIds: [], facilityConnectionIds: [],
        }, {
          id: 'pressure-main-a', label: 'Main', kind: 'pressurized', nominalState: 'pressurized',
          roomIds: ['room-main-a'], facilitySectionIds: [], facilityConnectionIds: [],
        }],
        exteriorHatchDoorIds: ['door-outer-a'],
        interlockGroups: [{
          id: 'interlock-a', chamberRoomId: 'airlock-a', innerDoorIds: ['door-inner-a'],
          outerDoorId: 'door-outer-a',
        }],
      },
      layers: [{
        id: 'layer-a', role: 'architecture', name: 'Deck Architecture', visible: false,
        locked: true, opacity: 0.625, order: -3,
        elements: [
          { kind: 'envelope', id: 'envelope-a' },
          { kind: 'structuralVoid', id: 'void-a' },
          { kind: 'zone', id: 'zone-a' },
          { kind: 'room', id: 'airlock-a' },
          { kind: 'room', id: 'room-main-a' },
          { kind: 'port', id: 'port-outer-a' },
          { kind: 'port', id: 'port-inner-a' },
          { kind: 'door', id: 'door-outer-a' },
          { kind: 'door', id: 'door-inner-a' },
          { kind: 'route', id: 'route-trunk-a' },
          { kind: 'route', id: 'route-branch-a' },
          { kind: 'junction', id: 'junction-a' },
        ],
      }],
    }, {
      id: 'deck-b',
      name: 'Upper Deck',
      level: 1,
      facilityEnvelope: {
        id: 'envelope-b', archetype: 'ship', geometry: rectangle(20 * U, 0, 6 * U, 6 * U),
      },
      facilityAuthorship: { kind: 'envelope-authored' },
      structuralVoids: [],
      zonePolygons: [],
      rooms: [{
        id: 'room-b', type: 'quarters', name: 'Quarters',
        geometry: { kind: 'rect', x: 21 * U, y: U, width: 2 * U, height: 2 * U },
        ports: [], exterior: false, tags: [],
      }],
      doors: [],
      routes: [{
        id: 'route-b', kind: 'corridor', layerId: 'layer-b', width: U, clearance: 0,
        startAnchor: { kind: 'free', position: { x: 21 * U, y: 4 * U } },
        endAnchor: { kind: 'free', position: { x: 25 * U, y: 4 * U } },
        path: {
          kind: 'orthogonal',
          points: [
            { id: 'point-start-b', position: { x: 21 * U, y: 4 * U }, locked: false },
            { id: 'point-end-b', position: { x: 25 * U, y: 4 * U }, locked: false },
          ],
          segmentIds: ['segment-b'],
        },
        linkedRouteIds: [],
        profile: defaultProfile('corridor'),
      }],
      junctions: [],
      pressure: {
        version: 2,
        outsideCompartmentId: 'pressure-outside-b',
        externalEnvironment: 'unknown',
        compartments: [{
          id: 'pressure-outside-b', label: 'Outside', kind: 'exterior', nominalState: 'unknown',
          roomIds: [], facilitySectionIds: [], facilityConnectionIds: [],
        }],
        exteriorHatchDoorIds: [],
        interlockGroups: [],
      },
      layers: [{
        id: 'layer-b', role: 'presentation', name: 'Upper Presentation', visible: true,
        locked: false, opacity: 0.375, order: 7,
        elements: [
          { kind: 'envelope', id: 'envelope-b' },
          { kind: 'room', id: 'room-b' },
          { kind: 'route', id: 'route-b' },
        ],
      }],
    }],
  }
}

function createProjectableEnvelopeV3Fixture(override?: FixtureOverride): MapDocumentV3 {
  const document = createMapDocumentV3(projectableEnvelopeV3Content())
  if (override === undefined) return document
  const mutable = structuredClone(document) as MutableMapDocumentV3
  override(mutable)
  return mutable
}

function assertDeepFrozen(value: unknown, path = '$'): void {
  if (value === null || typeof value !== 'object') return
  expect(Object.isFrozen(value), `${path} must be frozen`).toBe(true)
  for (const key of Reflect.ownKeys(value)) {
    assertDeepFrozen(Reflect.get(value, key), `${path}.${String(key)}`)
  }
}

function assertIdentityDisjointExceptFrozenUnits(source: object, target: object): void {
  const sourceObjects = new WeakSet<object>()
  const collect = (value: unknown): void => {
    if (value === null || typeof value !== 'object' || sourceObjects.has(value)) return
    sourceObjects.add(value)
    for (const child of Object.values(value)) collect(child)
  }
  collect(source)

  const visit = (value: unknown, path = '$'): void => {
    if (value === null || typeof value !== 'object') return
    if (path === '$.units') {
      expect(value).toBe(Reflect.get(source, 'units'))
      expect(Object.isFrozen(value)).toBe(true)
    } else {
      expect(sourceObjects.has(value), `${path} must be detached from the V3 source`).toBe(false)
    }
    for (const [key, child] of Object.entries(value)) visit(child, `${path}.${key}`)
  }
  visit(target)
}

interface RejectionCase {
  readonly name: string
  readonly code: EnvelopeProjectionErrorCode
  readonly deckId: string
  readonly entityId?: string
  readonly message: string
  readonly mutate: FixtureOverride
}

const rejectionCases: readonly RejectionCase[] = [
  {
    name: 'section-graph authorship', code: 'section-graph', deckId: 'deck-a',
    message: 'Deck deck-a uses section-graph authorship',
    mutate: document => {
      for (const deck of document.decks) {
        deck.facilityAuthorship = { kind: 'section-graph', compilerVersion: 1, sections: [], connections: [] }
      }
    },
  },
  {
    name: 'polygon room geometry', code: 'polygon-room', deckId: 'deck-a', entityId: 'airlock-a',
    message: 'Room airlock-a on deck deck-a uses polygon geometry',
    mutate: document => {
      for (const deck of document.decks) deck.rooms[0].geometry = { kind: 'polygon', geometry: rectangle(0, 0, U, U) }
    },
  },
  {
    name: 'room facility membership', code: 'facility-membership', deckId: 'deck-a', entityId: 'airlock-a',
    message: 'Entity airlock-a on deck deck-a has facility membership',
    mutate: document => {
      for (const deck of document.decks) deck.rooms[0].facilitySectionId = `section-${deck.id}`
    },
  },
  {
    name: 'pressure section membership', code: 'facility-membership', deckId: 'deck-a', entityId: 'pressure-outside-a',
    message: 'Entity pressure-outside-a on deck deck-a has facility membership',
    mutate: document => {
      for (const deck of document.decks) deck.pressure!.compartments[0].facilitySectionIds = [`section-${deck.id}`]
    },
  },
  {
    name: 'pressure connection membership', code: 'facility-membership', deckId: 'deck-a', entityId: 'pressure-outside-a',
    message: 'Entity pressure-outside-a on deck deck-a has facility membership',
    mutate: document => {
      for (const deck of document.decks) deck.pressure!.compartments[0].facilityConnectionIds = [`connection-${deck.id}`]
    },
  },
  ...(['facilitySection', 'facilityConnection'] as const).map(kind => ({
    name: `${kind} layer reference`,
    code: 'facility-layer-reference' as const,
    deckId: 'deck-a',
    entityId: `${kind}-deck-a`,
    message: `Layer entity ${kind}-deck-a on deck deck-a references facility structure`,
    mutate: (document: MutableMapDocumentV3) => {
      for (const deck of document.decks) deck.layers[0].elements.push({ kind, id: `${kind}-${deck.id}` })
    },
  })),
  ...(['facilitySection', 'facilityConnection'] as const).map(kind => ({
    name: `${kind} lock reference`,
    code: 'facility-lock-reference' as const,
    deckId: 'deck-a',
    entityId: `lock-${kind}-deck-a`,
    message: `Lock lock-${kind}-deck-a on deck deck-a references facility structure`,
    mutate: (document: MutableMapDocumentV3) => {
      document.locks.unshift(...[...document.decks].reverse().map(deck => ({
        id: `lock-${kind}-${deck.id}`,
        scope: 'geometry' as const,
        target: { kind: 'entity' as const, deckId: deck.id, entityKind: kind, entityId: `${kind}-${deck.id}` },
      })))
    },
  })),
  ...[
    ['purpose', (document: MutableMapDocumentV3) => { document.decks.forEach(deck => { deck.routes[0].profile.purpose = 'cargo' }) }],
    ['traversalMode', (document: MutableMapDocumentV3) => { document.decks.forEach(deck => { deck.routes[0].profile.traversalMode = 'crawl' }) }],
    ['exposure', (document: MutableMapDocumentV3) => { document.decks.forEach(deck => { deck.routes[0].profile.exposure = 'covered' }) }],
    ['accessRole', (document: MutableMapDocumentV3) => { document.decks.forEach(deck => { deck.routes[0].profile.accessRole = 'crew' }) }],
    ['hazardRoles', (document: MutableMapDocumentV3) => { document.decks.forEach(deck => { deck.routes[0].profile.hazardRoles = ['fire'] }) }],
    ['scenarioRoles', (document: MutableMapDocumentV3) => { document.decks.forEach(deck => { deck.routes[0].profile.scenarioRoles = ['escape'] }) }],
  ].map(([field, mutate]) => ({
    name: `non-default route profile ${String(field)}`,
    code: 'non-default-route-profile' as const,
    deckId: 'deck-a',
    entityId: 'route-trunk-a',
    message: 'Route route-trunk-a on deck deck-a has a non-default V2 profile',
    mutate: mutate as FixtureOverride,
  })),
  {
    name: 'invalid pressure version', code: 'invalid-pressure-downgrade',
    deckId: 'deck-a', entityId: 'pressure-outside-a',
    message: 'Pressure entity pressure-outside-a on deck deck-a cannot downgrade to V1',
    mutate: document => {
      for (const deck of document.decks) {
        (deck.pressure as unknown as { version: number }).version = 3
      }
    },
  },
]

describe('projectEnvelopeAuthoredV3ToV2', () => {
  it.each(rejectionCases)('rejects $name with the exact first canonical diagnostic', rejection => {
    const source = createProjectableEnvelopeV3Fixture(rejection.mutate)

    let thrown: unknown
    try {
      projectEnvelopeAuthoredV3ToV2(source)
    } catch (error) {
      thrown = error
    }

    expect(thrown).toBeInstanceOf(EnvelopeProjectionError)
    expect(thrown).toBeInstanceOf(TypeError)
    const error = thrown as EnvelopeProjectionError
    expect(Object.hasOwn(error, 'entityId')).toBe(rejection.entityId !== undefined)
    expect({
      name: error.name,
      code: error.code,
      deckId: error.deckId,
      entityId: error.entityId,
      message: error.message,
    }).toEqual({
      name: 'EnvelopeProjectionError',
      code: rejection.code,
      deckId: rejection.deckId,
      entityId: rejection.entityId,
      message: `${rejection.code}: ${rejection.message}`,
    })
  })

  it('preflights every deck before constructing a V2 candidate', () => {
    const source = createProjectableEnvelopeV3Fixture(document => {
      const geometry = document.decks[0].rooms[0].geometry
      if (geometry.kind !== 'rect') throw new Error('fixture room geometry changed')
      geometry.width = 0
      document.decks[1].routes[0].profile.accessRole = 'crew'
    })

    expect(() => projectEnvelopeAuthoredV3ToV2(source)).toThrow(
      new EnvelopeProjectionError(
        'non-default-route-profile',
        'deck-b',
        'route-b',
        'Route route-b on deck deck-b has a non-default V2 profile',
      ),
    )
  })

  it('preserves all representable data in a frozen, disjoint, reversible V2 projection', () => {
    const source = createProjectableEnvelopeV3Fixture()
    const sourceJson = normalizedDocumentJson(source)

    const projected = projectEnvelopeAuthoredV3ToV2(source)
    const roundTripped = migrateMapDocumentV2ToV3(projected)

    expect(normalizedDocumentJson(source)).toBe(sourceJson)
    expect(normalizedDocumentJson(roundTripped)).toBe(sourceJson)
    expect(projected.schemaVersion).toBe(2)
    expect(projected.decks.map(deck => deck.pressure?.version)).toEqual([1, 1])
    expect(projected.decks.map(deck => deck.layers.map(layer => ({
      id: layer.id,
      role: layer.role,
      name: layer.name,
      visible: layer.visible,
      locked: layer.locked,
      opacity: layer.opacity,
      order: layer.order,
      elements: layer.elements,
    })))).toEqual(source.decks.map(deck => deck.layers))
    expect(projected.locks).toEqual(source.locks)
    expect(projected.provenance).toEqual(source.provenance)
    expect(projected.decks[0].pressure?.interlockGroups).toEqual(source.decks[0].pressure?.interlockGroups)
    expect(projected.decks[0].routes[1].startAnchor).toEqual(source.decks[0].routes[1].startAnchor)
    assertDeepFrozen(projected)
    assertIdentityDisjointExceptFrozenUnits(source, projected)
  })
})
