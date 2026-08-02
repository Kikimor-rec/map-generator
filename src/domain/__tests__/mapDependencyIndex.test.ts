import { describe, expect, it } from 'vitest'
import {
  createFacilityDependencyIndex,
  createMapDependencyIndex,
  createMapDocumentV2,
  createMapDocumentV3,
  stableId,
  type MapDeckContent,
  type MapDocumentV2Content,
  type MapDocumentV3Content,
  type StableId,
} from '..'
import { compileFacilityEnvelopeV1 } from '../facilityEnvelopeCompiler'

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

const U = 256

function facilityRectangle(x: number, y: number, width: number, height: number) {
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

function facilityDocumentContent(): MapDocumentV3Content {
  const sections = [
    {
      id: 'section-a',
      role: 'habitat',
      geometry: facilityRectangle(0, 0, 6 * U, 8 * U),
      pressureCompartmentId: 'pressure-a',
    },
    {
      id: 'section-b',
      role: 'engineering',
      geometry: facilityRectangle(10 * U, 0, 6 * U, 8 * U),
      pressureCompartmentId: 'pressure-b',
    },
  ]
  const connections = [
    {
      id: 'connection-z',
      kind: 'covered-link' as const,
      geometry: facilityRectangle(6 * U, 5 * U, 4 * U, 2 * U),
      pressureCompartmentId: 'pressure-b',
      from: {
        id: 'portal-z-a', sectionId: 'section-a', position: { x: 6 * U, y: 6 * U },
        width: 2 * U, pressureBoundary: false,
      },
      to: {
        id: 'portal-z-b', sectionId: 'section-b', position: { x: 10 * U, y: 6 * U },
        width: 2 * U, pressureBoundary: false,
      },
    },
    {
      id: 'connection-a',
      kind: 'covered-link' as const,
      geometry: facilityRectangle(6 * U, U, 4 * U, 2 * U),
      pressureCompartmentId: 'pressure-b',
      from: {
        id: 'portal-a-a', sectionId: 'section-a', position: { x: 6 * U, y: 2 * U },
        width: 2 * U, pressureBoundary: false,
      },
      to: {
        id: 'portal-a-b', sectionId: 'section-b', position: { x: 10 * U, y: 2 * U },
        width: 2 * U, pressureBoundary: false,
      },
    },
  ]
  const routes = [
    {
      id: 'route-z-internal',
      start: { x: U, y: 4 * U },
      end: { x: 3 * U, y: 4 * U },
    },
    {
      id: 'route-crossing',
      start: { x: 4 * U, y: 2 * U },
      end: { x: 12 * U, y: 2 * U },
    },
    {
      id: 'route-a-internal',
      start: { x: U, y: 3 * U },
      end: { x: 3 * U, y: 3 * U },
    },
    {
      id: 'route-connection-only',
      start: { x: 7 * U, y: 2 * U },
      end: { x: 9 * U, y: 2 * U },
    },
  ].map(route => ({
    id: route.id,
    kind: 'corridor',
    layerId: 'layer',
    width: U,
    clearance: 0,
    startAnchor: { kind: 'free' as const, position: route.start },
    endAnchor: { kind: 'free' as const, position: route.end },
    path: {
      kind: 'orthogonal' as const,
      points: [
        { id: `${route.id}-start`, position: route.start, locked: false },
        { id: `${route.id}-end`, position: route.end, locked: false },
      ],
      segmentIds: [`${route.id}-segment`],
    },
    linkedRouteIds: [],
    profile: {
      version: 1 as const,
      purpose: 'crew',
      traversalMode: 'walk',
      exposure: 'interior' as const,
      hazardRoles: [],
      scenarioRoles: [],
    },
  }))
  return {
    id: 'facility-document',
    archetype: 'ship',
    provenance: { source: 'test', sourceVersion: '1', stages: [] },
    decks: [{
      id: 'facility-deck',
      name: 'Facility Deck',
      level: 0,
      facilityEnvelope: {
        id: 'facility-envelope',
        archetype: 'ship',
        geometry: compileFacilityEnvelopeV1({ sections, connections }),
      },
      facilityAuthorship: { kind: 'section-graph', compilerVersion: 1, sections, connections },
      rooms: [
        {
          id: 'room-z', type: 'quarters', name: 'Z',
          geometry: { kind: 'rect', x: U, y: U, width: U, height: U },
          ports: [], facilitySectionId: 'section-a', pressureCompartmentId: 'pressure-a',
        },
        {
          id: 'room-a', type: 'quarters', name: 'A',
          geometry: { kind: 'rect', x: 3 * U, y: U, width: U, height: U },
          ports: [], facilitySectionId: 'section-a', pressureCompartmentId: 'pressure-a',
        },
      ],
      routes,
      pressure: {
        version: 2,
        outsideCompartmentId: 'pressure-b',
        externalEnvironment: 'vacuum',
        compartments: [
          {
            id: 'pressure-b', label: 'Outside', kind: 'exterior', nominalState: 'vacuum',
            roomIds: [], facilitySectionIds: ['section-b'],
            facilityConnectionIds: ['connection-z', 'connection-a'],
          },
          {
            id: 'pressure-a', label: 'Inside', kind: 'pressurized', nominalState: 'pressurized',
            roomIds: ['room-z', 'room-a'], facilitySectionIds: ['section-a'],
            facilityConnectionIds: [],
          },
        ],
        exteriorHatchDoorIds: [],
        interlockGroups: [],
      },
      layers: [{
        id: 'layer', role: 'structure', name: 'Structure', visible: true, locked: false,
        opacity: 1, order: 0,
        elements: [
          { kind: 'envelope', id: 'facility-envelope' },
          ...sections.map(value => ({ kind: 'facilitySection' as const, id: value.id })),
          ...connections.map(value => ({ kind: 'facilityConnection' as const, id: value.id })),
          { kind: 'room', id: 'room-z' },
          { kind: 'room', id: 'room-a' },
          ...routes.map(value => ({ kind: 'route' as const, id: value.id })),
        ],
      }],
    }],
  }
}

function dependencyBudgetDocument() {
  const source = facilityDocumentContent()
  const deck = source.decks[0]
  const graph = deck.facilityAuthorship
  if (graph.kind !== 'section-graph') throw new Error('fixture changed')
  graph.sections[0].geometry = facilityRectangle(0, 0, 8 * U, 1_000 * U)
  graph.sections[1].geometry = facilityRectangle(72 * U, 0, 8 * U, 1_000 * U)
  delete graph.sections[0].pressureCompartmentId
  delete graph.sections[1].pressureCompartmentId
  const connection = graph.connections[1]
  connection.geometry = facilityRectangle(8 * U, 499 * U, 64 * U, 2 * U)
  connection.from.position = { x: 8 * U, y: 500 * U }
  connection.to.position = { x: 72 * U, y: 500 * U }
  delete connection.pressureCompartmentId
  graph.connections = [connection]
  const route = deck.routes!.find(value => value.id === 'route-crossing')!
  route.startAnchor = { kind: 'free', position: { x: 4 * U, y: 500 * U } }
  route.endAnchor = { kind: 'free', position: { x: 76 * U, y: 500 * U } }
  route.path.points[0].position = { x: 4 * U, y: 500 * U }
  route.path.points[1].position = { x: 76 * U, y: 500 * U }
  deck.rooms = []
  deck.routes = [route]
  delete deck.pressure
  deck.facilityEnvelope.geometry = compileFacilityEnvelopeV1({
    sections: graph.sections,
    connections: graph.connections,
  })
  deck.layers![0].elements = [
    { kind: 'envelope', id: deck.facilityEnvelope.id },
    ...graph.sections.map(section => ({ kind: 'facilitySection' as const, id: section.id })),
    { kind: 'facilityConnection', id: connection.id },
    { kind: 'route', id: route.id },
  ]
  return createMapDocumentV3(source)
}

function dependencyCombGeometry(x: number, mirror: boolean) {
  const local = [
    { x: 0, y: 0 }, { x: 2 * U, y: 0 }, { x: 2 * U, y: 100 * U },
  ]
  for (let row = 100; row >= 2; row -= 2) {
    local.push(
      { x: U, y: row * U },
      { x: U, y: (row - 1) * U },
      { x: 0, y: (row - 1) * U },
      ...((row === 2 ? [] : [{ x: 0, y: (row - 2) * U }])),
    )
  }
  return {
    polygons: [{
      outer: local.map(point => ({
        x: x + (mirror ? 2 * U - point.x : point.x),
        y: point.y,
      })),
      holes: [],
    }],
  }
}

function ownershipDependencyDocument(owner: 'internal' | 'connection') {
  const source = facilityDocumentContent()
  const deck = source.decks[0]
  const graph = deck.facilityAuthorship
  if (graph.kind !== 'section-graph') throw new Error('fixture changed')
  graph.sections[0].geometry = dependencyCombGeometry(0, false)
  graph.sections[1].geometry = dependencyCombGeometry(6 * U, true)
  delete graph.sections[0].pressureCompartmentId
  delete graph.sections[1].pressureCompartmentId
  const connection = graph.connections[1]
  connection.geometry = facilityRectangle(2 * U, 49 * U, 4 * U, 2 * U)
  connection.from.position = { x: 2 * U, y: 50 * U }
  connection.to.position = { x: 6 * U, y: 50 * U }
  delete connection.pressureCompartmentId
  graph.connections = [connection]
  const route = deck.routes!.find(value => value.id === (
    owner === 'internal' ? 'route-a-internal' : 'route-connection-only'
  ))!
  const start = owner === 'internal' ? { x: U + U / 2, y: 10 * U } : { x: 3 * U, y: 50 * U }
  const end = owner === 'internal' ? { x: U + U / 2, y: 90 * U } : { x: 5 * U, y: 50 * U }
  route.startAnchor = { kind: 'free', position: start }
  route.endAnchor = { kind: 'free', position: end }
  route.path.points[0].position = start
  route.path.points[1].position = end
  deck.rooms = []
  deck.routes = [route]
  delete deck.pressure
  deck.facilityEnvelope.geometry = compileFacilityEnvelopeV1({
    sections: graph.sections,
    connections: graph.connections,
  })
  deck.layers![0].elements = [
    { kind: 'envelope', id: deck.facilityEnvelope.id },
    ...graph.sections.map(section => ({ kind: 'facilitySection' as const, id: section.id })),
    { kind: 'facilityConnection', id: connection.id },
    { kind: 'route', id: route.id },
  ]
  return createMapDocumentV3(source)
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

describe('FacilityDependencyIndex', () => {
  it('shares one compiler budget across route classifications', { timeout: 10_000 }, () => {
    const document = dependencyBudgetDocument()
    expect(() => createFacilityDependencyIndex(document)).not.toThrow()
    const route = document.decks[0].routes[0]
    const routes = Array.from({ length: 36 }, (_, index) => ({
      ...route,
      id: stableId(`dependency-budget-route-${index}`),
      path: {
        ...route.path,
        points: route.path.points.map((point, pointIndex) => ({
          ...point,
          id: stableId(`dependency-budget-route-${index}-point-${pointIndex}`),
        })),
        segmentIds: [stableId(`dependency-budget-route-${index}-segment`)],
      },
    }))
    const overBudget = {
      ...document,
      decks: [{ ...document.decks[0], routes }],
    }

    expect(() => createFacilityDependencyIndex(overBudget)).toThrow(
      'facility-compiler-work-budget',
    )
  })

  it.each(['internal', 'connection'] as const)(
    'shares one dependency budget across repeated %s-only route scans',
    { timeout: 10_000 },
    (owner) => {
      const document = ownershipDependencyDocument(owner)
      expect(() => createFacilityDependencyIndex(document)).not.toThrow()
      const route = document.decks[0].routes[0]
      const routes = Array.from({ length: 100 }, (_, index) => ({
        ...route,
        id: stableId(`${owner}-dependency-route-${index}`),
        path: {
          ...route.path,
          points: route.path.points.map((point, pointIndex) => ({
            ...point,
            id: stableId(`${owner}-dependency-route-${index}-point-${pointIndex}`),
          })),
          segmentIds: [stableId(`${owner}-dependency-route-${index}-segment`)],
        },
      }))
      const overBudget = {
        ...document,
        decks: [{ ...document.decks[0], routes }],
      }

      expect(() => createFacilityDependencyIndex(overBudget)).toThrow(
        'facility-compiler-work-budget',
      )
    },
  )

  it('returns sorted section contents and routes for exact connection crossings', () => {
    const document = createMapDocumentV3(facilityDocumentContent())
    const index = createFacilityDependencyIndex(document)
    const deckId = document.decks[0].id

    expect(index.contentsOfSection(deckId, stableId('section-a'))).toEqual({
      roomIds: ['room-a', 'room-z'],
      connectionIds: ['connection-a', 'connection-z'],
      whollyInternalRouteIds: ['route-a-internal', 'route-z-internal'],
      crossingRouteIds: ['route-crossing'],
      pressureCompartmentIds: ['pressure-a'],
    })
    expect(index.routesAffectedByConnection(deckId, stableId('connection-a'))).toEqual([
      'route-connection-only',
      'route-crossing',
    ])
    expect(index.routesAffectedByConnection(deckId, stableId('connection-z'))).toEqual([])
  })

  it('returns deeply immutable values without exposing mutable collections', () => {
    const document = createMapDocumentV3(facilityDocumentContent())
    const index = createFacilityDependencyIndex(document)
    const contents = index.contentsOfSection(document.decks[0].id, stableId('section-a'))

    expect(Object.isFrozen(index)).toBe(true)
    expect(Object.isFrozen(contents)).toBe(true)
    expect(Object.isFrozen(contents.roomIds)).toBe(true)
    expect(Object.isFrozen(index.routesAffectedByConnection(
      document.decks[0].id,
      stableId('connection-a')
    ))).toBe(true)
    expect(() => (contents.crossingRouteIds as StableId[]).push(stableId('mutated'))).toThrow()
  })
})
