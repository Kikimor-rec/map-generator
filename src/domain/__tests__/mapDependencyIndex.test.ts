import { describe, expect, it } from 'vitest'
import {
  createMapDependencyIndex,
  createMapDocumentV2,
  stableId,
  type MapDeckContent,
  type MapDocumentV2Content,
  type StableId,
} from '..'

const rectangle = {
  polygons: [
    {
      outer: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 0, y: 100 },
      ],
      holes: [],
    },
  ],
}

function primaryDeck(): MapDeckContent {
  return {
    id: 'deck-a',
    name: 'Deck A',
    level: 0,
    facilityEnvelope: { id: 'hull', archetype: 'ship', geometry: rectangle },
    rooms: [
      {
        id: 'chamber',
        type: 'airlock',
        name: 'Chamber',
        geometry: { kind: 'rect', x: 0, y: 0, width: 10, height: 10 },
        pressureCompartmentId: 'compartment-chamber',
        ports: [
          {
            id: 'port-door',
            side: 'east',
            offset: 0.2,
            mode: 'fixed',
            routeIds: ['route-direct'],
            doorId: 'door-direct',
          },
          {
            id: 'port-other-door',
            side: 'east',
            offset: 0.8,
            mode: 'fixed',
            routeIds: [],
            doorId: 'door-other',
          },
        ],
      },
      {
        id: 'main-room',
        type: 'operations',
        name: 'Operations',
        geometry: { kind: 'rect', x: 0, y: 20, width: 10, height: 10 },
        pressureCompartmentId: 'compartment-main',
        ports: [
          {
            id: 'port-direct',
            side: 'west',
            offset: 0.5,
            mode: 'fixed',
            routeIds: ['route-port'],
          },
        ],
      },
    ],
    doors: [
      {
        id: 'door-direct',
        roomId: 'chamber',
        portId: 'port-door',
        semantic: 'inner hatch',
        routeIds: ['route-direct'],
        pressureBoundary: true,
        pressureRole: 'inner-hatch',
        interlockGroupId: 'interlock',
        fromCompartmentId: 'compartment-chamber',
        toCompartmentId: 'compartment-main',
        exterior: false,
      },
      {
        id: 'door-other',
        roomId: 'chamber',
        portId: 'port-other-door',
        semantic: 'inner hatch',
        routeIds: [],
        pressureBoundary: true,
        pressureRole: 'inner-hatch',
        interlockGroupId: 'interlock',
        fromCompartmentId: 'compartment-chamber',
        toCompartmentId: 'compartment-main',
        exterior: false,
      },
    ],
    routes: [
      {
        id: 'route-leaf',
        kind: 'corridor',
        layerId: 'routes-layer',
        width: 1,
        clearance: 0,
        startAnchor: {
          kind: 'corridorPoint',
          corridorId: 'route-downstream',
          segmentId: 'segment-downstream',
          offset: 0.5,
        },
        endAnchor: { kind: 'free', position: { x: 25, y: 7 } },
        path: {
          kind: 'orthogonal',
          points: [
            { id: 'point-leaf-a', position: { x: 15, y: 7 }, locked: false },
            { id: 'point-leaf-b', position: { x: 25, y: 7 }, locked: false },
          ],
          segmentIds: ['segment-leaf'],
        },
        linkedRouteIds: ['route-downstream'],
      },
      {
        id: 'route-direct',
        kind: 'corridor',
        layerId: 'routes-layer',
        width: 1,
        clearance: 0,
        startAnchor: { kind: 'door', roomId: 'chamber', doorId: 'door-direct' },
        endAnchor: { kind: 'free', position: { x: 20, y: 2 } },
        path: {
          kind: 'orthogonal',
          points: [
            { id: 'point-direct-a', position: { x: 10, y: 2 }, locked: false },
            { id: 'point-direct-b', position: { x: 20, y: 2 }, locked: false },
          ],
          segmentIds: ['segment-direct'],
        },
        linkedRouteIds: ['route-downstream'],
      },
      {
        id: 'route-downstream',
        kind: 'corridor',
        layerId: 'routes-layer',
        width: 1,
        clearance: 0,
        startAnchor: {
          kind: 'corridorPoint',
          corridorId: 'route-direct',
          segmentId: 'segment-direct',
          offset: 0.5,
        },
        endAnchor: { kind: 'free', position: { x: 15, y: 12 } },
        path: {
          kind: 'orthogonal',
          points: [
            { id: 'point-downstream-a', position: { x: 15, y: 2 }, locked: false },
            { id: 'point-downstream-b', position: { x: 15, y: 12 }, locked: false },
          ],
          segmentIds: ['segment-downstream'],
        },
        linkedRouteIds: ['route-direct', 'route-leaf'],
      },
      {
        id: 'route-port',
        kind: 'corridor',
        layerId: 'routes-layer',
        width: 1,
        clearance: 0,
        startAnchor: { kind: 'roomPort', roomId: 'main-room', portId: 'port-direct' },
        endAnchor: { kind: 'free', position: { x: -10, y: 25 } },
        path: {
          kind: 'orthogonal',
          points: [
            { id: 'point-port-a', position: { x: 0, y: 25 }, locked: false },
            { id: 'point-port-b', position: { x: -10, y: 25 }, locked: false },
          ],
          segmentIds: ['segment-port'],
        },
        linkedRouteIds: [],
      },
      {
        id: 'route-junction',
        kind: 'corridor',
        layerId: 'routes-layer',
        width: 1,
        clearance: 0,
        startAnchor: { kind: 'junction', junctionId: 'junction' },
        endAnchor: { kind: 'free', position: { x: 40, y: 30 } },
        path: {
          kind: 'orthogonal',
          points: [
            { id: 'point-junction-a', position: { x: 30, y: 30 }, locked: false },
            { id: 'point-junction-b', position: { x: 40, y: 30 }, locked: false },
          ],
          segmentIds: ['segment-junction'],
        },
        linkedRouteIds: [],
      },
      {
        id: 'route-cycle-a',
        kind: 'corridor',
        layerId: 'routes-layer',
        width: 1,
        clearance: 0,
        startAnchor: {
          kind: 'corridorPoint',
          corridorId: 'route-cycle-b',
          segmentId: 'segment-cycle-b',
          offset: 0,
        },
        endAnchor: { kind: 'free', position: { x: 60, y: 40 } },
        path: {
          kind: 'orthogonal',
          points: [
            { id: 'point-cycle-a-1', position: { x: 50, y: 40 }, locked: false },
            { id: 'point-cycle-a-2', position: { x: 60, y: 40 }, locked: false },
          ],
          segmentIds: ['segment-cycle-a'],
        },
        linkedRouteIds: ['route-cycle-b'],
      },
      {
        id: 'route-cycle-b',
        kind: 'corridor',
        layerId: 'routes-layer',
        width: 1,
        clearance: 0,
        startAnchor: {
          kind: 'corridorPoint',
          corridorId: 'route-cycle-a',
          segmentId: 'segment-cycle-a',
          offset: 0,
        },
        endAnchor: { kind: 'free', position: { x: 50, y: 50 } },
        path: {
          kind: 'orthogonal',
          points: [
            { id: 'point-cycle-b-1', position: { x: 50, y: 40 }, locked: false },
            { id: 'point-cycle-b-2', position: { x: 50, y: 50 }, locked: false },
          ],
          segmentIds: ['segment-cycle-b'],
        },
        linkedRouteIds: ['route-cycle-a'],
      },
    ],
    junctions: [
      { id: 'junction', kind: 'T', position: { x: 30, y: 30 }, routeIds: ['route-junction'] },
    ],
    pressure: {
      version: 1,
      outsideCompartmentId: 'compartment-outside',
      externalEnvironment: 'vacuum',
      compartments: [
        {
          id: 'compartment-outside',
          label: 'Outside',
          kind: 'exterior',
          nominalState: 'vacuum',
          roomIds: [],
        },
        {
          id: 'compartment-chamber',
          label: 'Chamber',
          kind: 'airlock',
          nominalState: 'cycling',
          roomIds: ['chamber'],
        },
        {
          id: 'compartment-main',
          label: 'Main',
          kind: 'pressurized',
          nominalState: 'pressurized',
          roomIds: ['main-room'],
        },
      ],
      exteriorHatchDoorIds: [],
      interlockGroups: [
        {
          id: 'interlock',
          chamberRoomId: 'chamber',
          innerDoorIds: ['door-direct', 'door-other'],
        },
      ],
    },
    layers: [
      {
        id: 'routes-layer',
        role: 'routes',
        name: 'Routes',
        visible: true,
        locked: false,
        opacity: 1,
        order: 0,
        elements: [
          'route-leaf',
          'route-direct',
          'route-downstream',
          'route-port',
          'route-junction',
          'route-cycle-a',
          'route-cycle-b',
        ].map(id => ({ kind: 'route' as const, id })),
      },
    ],
  }
}

function documentContent(): MapDocumentV2Content {
  return {
    id: 'document',
    archetype: 'ship',
    provenance: { source: 'test', sourceVersion: '1', stages: [] },
    decks: [
      primaryDeck(),
      {
        id: 'deck-b',
        name: 'Deck B',
        level: 1,
        facilityEnvelope: { id: 'hull', archetype: 'ship', geometry: rectangle },
        rooms: [
          {
            id: 'chamber',
            type: 'storage',
            name: 'Duplicate ID',
            geometry: { kind: 'rect', x: 0, y: 0, width: 10, height: 10 },
            ports: [],
          },
        ],
      },
    ],
  }
}

describe('MapDependencyIndex', () => {
  it('keeps duplicate entity ids deck-scoped and derives direct anchor relationships', () => {
    const document = createMapDocumentV2(documentContent())
    const index = createMapDependencyIndex(document)
    const [deckA, deckB] = document.decks

    expect(index.routesAffectedByRoom(deckA.id, stableId('chamber'))).toEqual([
      'route-direct',
      'route-downstream',
      'route-leaf',
    ])
    expect(index.routesAffectedByRoom(deckB.id, stableId('chamber'))).toEqual([])
    expect(index.routesAffectedByPort(deckA.id, stableId('port-door'))).toEqual([
      'route-direct',
      'route-downstream',
      'route-leaf',
    ])
    expect(index.routesAffectedByDoor(deckA.id, stableId('door-direct'))).toEqual([
      'route-direct',
      'route-downstream',
      'route-leaf',
    ])
    expect(index.routesAffectedByPort(deckA.id, stableId('port-direct'))).toEqual(['route-port'])
    expect(index.routesAffectedByJunction(deckA.id, stableId('junction'))).toEqual([
      'route-junction',
    ])
  })

  it('walks directed downstream dependencies recursively and terminates on cycles', () => {
    const document = createMapDocumentV2(documentContent())
    const index = createMapDependencyIndex(document)
    const deckId = document.decks[0].id

    expect(index.routesAffectedByRoute(deckId, stableId('route-direct'))).toEqual([
      'route-direct',
      'route-downstream',
      'route-leaf',
    ])
    expect(index.routesAffectedByRoute(deckId, stableId('route-leaf'))).toEqual(['route-leaf'])
    expect(index.routesAffectedByRoute(deckId, stableId('route-cycle-a'))).toEqual([
      'route-cycle-a',
      'route-cycle-b',
    ])
  })

  it('reports direct pressure compartment and interlock impact', () => {
    const document = createMapDocumentV2(documentContent())
    const index = createMapDependencyIndex(document)
    const deckId = document.decks[0].id

    expect(index.pressureAffectedByRoom(deckId, stableId('chamber'))).toEqual({
      compartmentIds: ['compartment-chamber', 'compartment-main'],
      interlockGroupIds: ['interlock'],
    })
    expect(index.pressureAffectedByDoor(deckId, stableId('door-direct'))).toEqual({
      compartmentIds: ['compartment-chamber', 'compartment-main'],
      interlockGroupIds: ['interlock'],
    })
  })

  it('returns deterministic immutable results without exposing mutable collections', () => {
    const document = createMapDocumentV2(documentContent())
    const index = createMapDependencyIndex(document)
    const deckId = document.decks[0].id
    const routes = index.routesAffectedByRoom(deckId, stableId('chamber'))
    const pressure = index.pressureAffectedByDoor(deckId, stableId('door-direct'))

    expect(Object.isFrozen(index)).toBe(true)
    expect(Object.isFrozen(routes)).toBe(true)
    expect(Object.isFrozen(pressure)).toBe(true)
    expect(Object.isFrozen(pressure.compartmentIds)).toBe(true)
    expect(() => (routes as StableId[]).push(stableId('mutated'))).toThrow()
    expect(() => (pressure.compartmentIds as StableId[]).sort()).toThrow()
    expect(index.routesAffectedByRoom(deckId, stableId('chamber'))).toEqual(routes)
  })
})
