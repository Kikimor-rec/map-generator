import { describe, expect, it } from 'vitest'
import type { MultiPolygon } from '../../geometry/types'
import {
  compileFacilityPressureSkinV1,
  classifyFacilityRoute,
  createMapDocumentV3,
  FACILITY_VALIDATOR_V1,
  mapDeckV3StableIds,
  normalizeMultiPolygon,
  normalizeMapDocumentV3,
  preflightMapDocumentV3SectionGraphsV1,
  validateMapDocumentV3,
  type MapDocumentV3Content,
} from '..'
import {
  compileFacilityEnvelopeV1,
  estimateFacilityCompilerWorkV1,
  FACILITY_COMPILER_V1,
} from '../facilityEnvelopeCompiler'

const U = 256

function rectangle(x: number, y: number, width: number, height: number): MultiPolygon {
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

function mainEnvelope(connectionBottom = 5 * U): MultiPolygon {
  return {
    polygons: [{
      outer: [
        { x: 0, y: 0 },
        { x: 6 * U, y: 0 },
        { x: 6 * U, y: 3 * U },
        { x: 10 * U, y: 3 * U },
        { x: 10 * U, y: 0 },
        { x: 16 * U, y: 0 },
        { x: 16 * U, y: 8 * U },
        { x: 10 * U, y: 8 * U },
        { x: 10 * U, y: connectionBottom },
        { x: 6 * U, y: connectionBottom },
        { x: 6 * U, y: 8 * U },
        { x: 0, y: 8 * U },
      ],
      holes: [],
    }],
  }
}

function refreshEnvelope(source: MapDocumentV3Content): void {
  const graph = source.decks[0].facilityAuthorship
  if (graph.kind !== 'section-graph') throw new Error('fixture authorship changed')
  source.decks[0].facilityEnvelope.geometry = compileFacilityEnvelopeV1({
    sections: graph.sections.map(section => ({
      id: section.id,
      geometry: normalizeMultiPolygon(section.geometry),
    })),
    connections: graph.connections.map(connection => ({
      id: connection.id,
      geometry: normalizeMultiPolygon(connection.geometry),
    })),
  })
}

function sectionGraphContent(): MapDocumentV3Content {
  return {
    id: 'facility-map',
    archetype: 'ship',
    provenance: {
      source: 'test',
      sourceVersion: 'v3',
      stages: [],
    },
    locks: [{
      id: 'lock-command',
      scope: 'geometry',
      target: {
        kind: 'entity',
        deckId: 'deck-main',
        entityKind: 'facilitySection',
        entityId: 'section-command',
      },
    }],
    decks: [{
      id: 'deck-main',
      name: 'Main',
      level: 0,
      facilityEnvelope: {
        id: 'envelope',
        archetype: 'ship',
        geometry: mainEnvelope(),
      },
      facilityAuthorship: {
        kind: 'section-graph',
        compilerVersion: 1,
        sections: [
          {
            id: 'section-command',
            role: ' command ',
            geometry: rectangle(0, 0, 6 * U, 8 * U),
            pressureCompartmentId: 'pressure-inside',
          },
          {
            id: 'section-engineering',
            role: 'engineering',
            geometry: rectangle(10 * U, 0, 6 * U, 8 * U),
            pressureCompartmentId: 'pressure-outside',
          },
        ],
        connections: [{
          id: 'connection-spine',
          kind: 'covered-link',
          geometry: rectangle(6 * U, 3 * U, 4 * U, 2 * U),
          pressureCompartmentId: 'pressure-outside',
          from: {
            id: 'portal-command',
            sectionId: 'section-command',
            position: { x: 6 * U, y: 4 * U },
            width: 2 * U,
            pressureBoundary: true,
            pressureRole: 'bulkhead',
            fromCompartmentId: 'pressure-inside',
            toCompartmentId: 'pressure-outside',
          },
          to: {
            id: 'portal-engineering',
            sectionId: 'section-engineering',
            position: { x: 10 * U, y: 4 * U },
            width: 2 * U,
            pressureBoundary: false,
          },
        }],
      },
      structuralVoids: [],
      zonePolygons: [],
      rooms: [{
        id: 'room-command',
        type: 'bridge',
        name: 'Command',
        geometry: { kind: 'rect', x: U, y: U, width: 2 * U, height: 2 * U },
        ports: [],
        exterior: false,
        tags: [],
        facilitySectionId: 'section-command',
        pressureCompartmentId: 'pressure-inside',
      }],
      doors: [],
      routes: [{
        id: 'route-spine',
        kind: 'corridor',
        layerId: 'layer-structure',
        width: 2 * U,
        clearance: 0,
        startAnchor: { kind: 'free', position: { x: 4 * U, y: 4 * U } },
        endAnchor: { kind: 'free', position: { x: 12 * U, y: 4 * U } },
        path: {
          kind: 'orthogonal',
          points: [
            { id: 'route-point-a', position: { x: 4 * U, y: 4 * U }, locked: false },
            { id: 'route-point-b', position: { x: 12 * U, y: 4 * U }, locked: false },
          ],
          segmentIds: ['route-segment'],
        },
        linkedRouteIds: [],
        profile: {
          version: 1,
          purpose: 'crew-primary',
          traversalMode: 'walk',
          exposure: 'interior',
          hazardRoles: [],
          scenarioRoles: [],
        },
      }],
      junctions: [],
      pressure: {
        version: 2,
        outsideCompartmentId: 'pressure-outside',
        externalEnvironment: 'vacuum',
        compartments: [
          {
            id: 'pressure-outside',
            label: 'Outside',
            kind: 'exterior',
            nominalState: 'vacuum',
            roomIds: [],
            facilitySectionIds: ['section-engineering'],
            facilityConnectionIds: ['connection-spine'],
          },
          {
            id: 'pressure-inside',
            label: 'Inside',
            kind: 'pressurized',
            nominalState: 'pressurized',
            roomIds: ['room-command'],
            facilitySectionIds: ['section-command'],
            facilityConnectionIds: [],
          },
        ],
        exteriorHatchDoorIds: [],
        interlockGroups: [],
      },
      layers: [{
        id: 'layer-structure',
        role: 'structure',
        name: 'Structure',
        visible: true,
        locked: false,
        opacity: 1,
        order: 0,
        elements: [
          { kind: 'envelope', id: 'envelope' },
          { kind: 'facilitySection', id: 'section-command' },
          { kind: 'facilitySection', id: 'section-engineering' },
          { kind: 'facilityConnection', id: 'connection-spine' },
          { kind: 'room', id: 'room-command' },
          { kind: 'route', id: 'route-spine' },
        ],
      }],
    }],
  }
}

function cloneFixture(): MapDocumentV3Content {
  return structuredClone(sectionGraphContent())
}

function subdividedRectangle(size: number): MultiPolygon {
  const outer = []
  for (let x = 0; x < size; x += U) outer.push({ x, y: 0 })
  for (let y = 0; y < size; y += U) outer.push({ x: size, y })
  for (let x = size; x > 0; x -= U) outer.push({ x, y: size })
  for (let y = size; y > 0; y -= U) outer.push({ x: 0, y })
  return { polygons: [{ outer, holes: [] }] }
}

function roomContainmentBudgetContent(roomCount: number): MapDocumentV3Content {
  const section = {
    id: 'containment-section',
    role: 'habitation',
    geometry: subdividedRectangle(32 * U),
  }
  const rooms = Array.from({ length: roomCount }, (_, index) => ({
    id: `containment-room-${index}`,
    type: 'quarters',
    name: `Room ${index}`,
    geometry: { kind: 'rect' as const, x: U, y: U, width: U, height: U },
    ports: [],
    exterior: false,
    tags: [],
    facilitySectionId: section.id,
  }))
  return {
    id: 'containment-budget-document',
    archetype: 'station',
    provenance: { source: 'test', sourceVersion: 'v3', stages: [] },
    locks: [],
    decks: [{
      id: 'containment-budget-deck',
      name: 'Containment Budget',
      level: 0,
      facilityEnvelope: {
        id: 'containment-envelope',
        archetype: 'station',
        geometry: compileFacilityEnvelopeV1({ sections: [section], connections: [] }),
      },
      facilityAuthorship: {
        kind: 'section-graph', compilerVersion: 1, sections: [section], connections: [],
      },
      structuralVoids: [], zonePolygons: [], rooms, doors: [], routes: [], junctions: [],
      layers: [{
        id: 'containment-layer', role: 'structure', name: 'Structure', visible: true,
        locked: false, opacity: 1, order: 0,
        elements: [
          { kind: 'envelope', id: 'containment-envelope' },
          { kind: 'facilitySection', id: section.id },
          ...rooms.map(room => ({ kind: 'room' as const, id: room.id })),
        ],
      }],
    }],
  }
}

function cumulativeContainerGeometry(onEntryRead: () => void): unknown {
  const holes = new Proxy(Array(64), {
    get(target, property, receiver) {
      if (typeof property === 'string' && /^\d+$/.test(property)) onEntryRead()
      return Reflect.get(target, property, receiver)
    },
  })
  const polygon = { outer: [], holes }
  const polygons = new Proxy(Array(1_024).fill(polygon), {
    get(target, property, receiver) {
      if (typeof property === 'string' && /^\d+$/.test(property)) onEntryRead()
      return Reflect.get(target, property, receiver)
    },
  })
  return { polygons }
}

function overlapBudgetContent(): MapDocumentV3Content {
  const sections = [
    { id: 'section-left', role: 'left', geometry: normalizeMultiPolygon(rectangle(0, 0, 8 * U, 2_100 * U)) },
    { id: 'section-right', role: 'right', geometry: normalizeMultiPolygon(rectangle(136 * U, 0, 8 * U, 2_100 * U)) },
  ]
  const connections = [100, 700, 1_300, 1_900].map((row, index) => ({
    id: `connection-${index}`,
    kind: 'covered-link' as const,
    geometry: normalizeMultiPolygon(rectangle(8 * U, row * U, 128 * U, 2 * U)),
    from: {
      id: `portal-${index}-left`, sectionId: 'section-left',
      position: { x: 8 * U, y: (row + 1) * U }, width: 2 * U, pressureBoundary: false,
    },
    to: {
      id: `portal-${index}-right`, sectionId: 'section-right',
      position: { x: 136 * U, y: (row + 1) * U }, width: 2 * U, pressureBoundary: false,
    },
  }))
  return {
    id: 'overlap-budget-document', archetype: 'station',
    provenance: { source: 'test', sourceVersion: 'v3', stages: [] }, locks: [],
    decks: [{
      id: 'overlap-budget-deck', name: 'Budget', level: 0,
      facilityEnvelope: {
        id: 'overlap-budget-envelope', archetype: 'station',
        geometry: compileFacilityEnvelopeV1({ sections, connections }),
      },
      facilityAuthorship: { kind: 'section-graph', compilerVersion: 1, sections, connections },
      structuralVoids: [], zonePolygons: [], rooms: [], doors: [], routes: [], junctions: [],
      layers: [{
        id: 'overlap-budget-layer', role: 'structure', name: 'Structure', visible: true,
        locked: false, opacity: 1, order: 0,
        elements: [
          { kind: 'envelope', id: 'overlap-budget-envelope' },
          ...sections.map(section => ({ kind: 'facilitySection' as const, id: section.id })),
          ...connections.map(connection => ({ kind: 'facilityConnection' as const, id: connection.id })),
        ],
      }],
    }],
  }
}

function documentBudgetContent(
  deckId: string,
  width = 1_500,
  height = 1_000,
): MapDocumentV3Content {
  const section = {
    id: `${deckId}-section`,
    role: 'module',
    geometry: normalizeMultiPolygon(rectangle(0, 0, width * U, height * U)),
  }
  return {
    id: `${deckId}-document`,
    archetype: 'station',
    provenance: { source: 'test', sourceVersion: 'v3', stages: [] },
    locks: [],
    decks: [{
      id: deckId,
      name: deckId,
      level: 0,
      facilityEnvelope: {
        id: `${deckId}-envelope`,
        archetype: 'station',
        geometry: compileFacilityEnvelopeV1({ sections: [section], connections: [] }),
      },
      facilityAuthorship: {
        kind: 'section-graph', compilerVersion: 1, sections: [section], connections: [],
      },
      structuralVoids: [], zonePolygons: [], rooms: [], doors: [], routes: [], junctions: [],
      layers: [{
        id: `${deckId}-layer`, role: 'structure', name: 'Structure', visible: true,
        locked: false, opacity: 1, order: 0,
        elements: [
          { kind: 'envelope', id: `${deckId}-envelope` },
          { kind: 'facilitySection', id: `${deckId}-section` },
        ],
      }],
    }],
  }
}

function routeBudgetContent(routeCount: number): MapDocumentV3Content {
  const sections = [
    { id: 'route-section-left', role: 'left', geometry: normalizeMultiPolygon(rectangle(0, 0, 8 * U, 1_000 * U)) },
    { id: 'route-section-right', role: 'right', geometry: normalizeMultiPolygon(rectangle(72 * U, 0, 8 * U, 1_000 * U)) },
  ]
  const connections = [{
    id: 'route-connection', kind: 'covered-link' as const,
    geometry: normalizeMultiPolygon(rectangle(8 * U, 499 * U, 64 * U, 2 * U)),
    from: {
      id: 'route-portal-left', sectionId: 'route-section-left',
      position: { x: 8 * U, y: 500 * U }, width: 2 * U, pressureBoundary: false,
    },
    to: {
      id: 'route-portal-right', sectionId: 'route-section-right',
      position: { x: 72 * U, y: 500 * U }, width: 2 * U, pressureBoundary: false,
    },
  }]
  const routes = Array.from({ length: routeCount }, (_, index) => ({
    id: `budget-route-${index}`, kind: 'corridor', layerId: 'route-budget-layer',
    width: U, clearance: 0,
    startAnchor: { kind: 'free' as const, position: { x: 4 * U, y: 500 * U } },
    endAnchor: { kind: 'free' as const, position: { x: 76 * U, y: 500 * U } },
    path: {
      kind: 'orthogonal' as const,
      points: [
        { id: `budget-route-${index}-start`, position: { x: 4 * U, y: 500 * U }, locked: false },
        { id: `budget-route-${index}-end`, position: { x: 76 * U, y: 500 * U }, locked: false },
      ],
      segmentIds: [`budget-route-${index}-segment`],
    },
    linkedRouteIds: [],
    profile: {
      version: 1 as const, purpose: 'crew', traversalMode: 'walk', exposure: 'interior' as const,
      hazardRoles: [], scenarioRoles: [],
    },
  }))
  return {
    id: 'route-budget-document', archetype: 'station',
    provenance: { source: 'test', sourceVersion: 'v3', stages: [] }, locks: [],
    decks: [{
      id: 'route-budget-deck', name: 'Budget', level: 0,
      facilityEnvelope: {
        id: 'route-budget-envelope', archetype: 'station',
        geometry: compileFacilityEnvelopeV1({ sections, connections }),
      },
      facilityAuthorship: { kind: 'section-graph', compilerVersion: 1, sections, connections },
      structuralVoids: [], zonePolygons: [], rooms: [], doors: [], routes, junctions: [],
      layers: [{
        id: 'route-budget-layer', role: 'structure', name: 'Structure', visible: true,
        locked: false, opacity: 1, order: 0,
        elements: [
          { kind: 'envelope', id: 'route-budget-envelope' },
          ...sections.map(section => ({ kind: 'facilitySection' as const, id: section.id })),
          ...connections.map(connection => ({ kind: 'facilityConnection' as const, id: connection.id })),
          ...routes.map(route => ({ kind: 'route' as const, id: route.id })),
        ],
      }],
    }],
  }
}

function combGeometry(x: number, mirror: boolean): MultiPolygon {
    const local: Ring = [
      { x: 0, y: 0 }, { x: 2 * U, y: 0 },
      { x: 2 * U, y: 100 * U },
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

function endpointBudgetContent(): MapDocumentV3Content {
  const sections = [
    { id: 'endpoint-left', role: 'left', geometry: combGeometry(0, false) },
    { id: 'endpoint-right', role: 'right', geometry: combGeometry(1_002 * U, true) },
  ]
  const connections = [{
    id: 'endpoint-connection', kind: 'covered-link' as const,
    geometry: normalizeMultiPolygon(rectangle(2 * U, 49 * U, 1_000 * U, 2 * U)),
    from: {
      id: 'endpoint-left-portal', sectionId: 'endpoint-left',
      position: { x: 2 * U, y: 50 * U }, width: 2 * U, pressureBoundary: false,
    },
    to: {
      id: 'endpoint-right-portal', sectionId: 'endpoint-right',
      position: { x: 1_002 * U, y: 50 * U }, width: 2 * U, pressureBoundary: false,
    },
  }]
  return {
    id: 'endpoint-budget-document', archetype: 'station',
    provenance: { source: 'test', sourceVersion: 'v3', stages: [] }, locks: [],
    decks: [{
      id: 'endpoint-budget-deck', name: 'Endpoint Budget', level: 0,
      facilityEnvelope: {
        id: 'endpoint-budget-envelope', archetype: 'station',
        geometry: compileFacilityEnvelopeV1({ sections, connections }),
      },
      facilityAuthorship: { kind: 'section-graph', compilerVersion: 1, sections, connections },
      structuralVoids: [], zonePolygons: [], rooms: [], doors: [], routes: [], junctions: [],
      layers: [{
        id: 'endpoint-budget-layer', role: 'structure', name: 'Structure', visible: true,
        locked: false, opacity: 1, order: 0,
        elements: [
          { kind: 'envelope', id: 'endpoint-budget-envelope' },
          ...sections.map(section => ({ kind: 'facilitySection' as const, id: section.id })),
          { kind: 'facilityConnection', id: 'endpoint-connection' },
        ],
      }],
    }],
  }
}

function ownershipBudgetContent(
  owner: 'internal' | 'connection',
  routeCount: number,
): MapDocumentV3Content {
  const sections = [
    { id: 'owner-left', role: 'left', geometry: combGeometry(0, false) },
    { id: 'owner-right', role: 'right', geometry: combGeometry(6 * U, true) },
  ]
  const connections = [{
    id: 'owner-connection', kind: 'covered-link' as const,
    geometry: normalizeMultiPolygon(rectangle(2 * U, 49 * U, 4 * U, 2 * U)),
    from: {
      id: 'owner-left-portal', sectionId: 'owner-left',
      position: { x: 2 * U, y: 50 * U }, width: 2 * U, pressureBoundary: false,
    },
    to: {
      id: 'owner-right-portal', sectionId: 'owner-right',
      position: { x: 6 * U, y: 50 * U }, width: 2 * U, pressureBoundary: false,
    },
  }]
  const start = owner === 'internal' ? { x: U + U / 2, y: 10 * U } : { x: 3 * U, y: 50 * U }
  const end = owner === 'internal' ? { x: U + U / 2, y: 90 * U } : { x: 5 * U, y: 50 * U }
  const routes = Array.from({ length: routeCount }, (_, index) => ({
    id: `${owner}-budget-route-${index}`, kind: 'corridor', layerId: 'owner-budget-layer',
    width: U, clearance: 0,
    startAnchor: { kind: 'free' as const, position: start },
    endAnchor: { kind: 'free' as const, position: end },
    path: {
      kind: 'orthogonal' as const,
      points: [
        { id: `${owner}-budget-route-${index}-start`, position: start, locked: false },
        { id: `${owner}-budget-route-${index}-end`, position: end, locked: false },
      ],
      segmentIds: [`${owner}-budget-route-${index}-segment`],
    },
    linkedRouteIds: [],
    profile: {
      version: 1 as const, purpose: 'crew', traversalMode: 'walk', exposure: 'interior' as const,
      hazardRoles: [], scenarioRoles: [],
    },
  }))
  return {
    id: `${owner}-budget-document`, archetype: 'station',
    provenance: { source: 'test', sourceVersion: 'v3', stages: [] }, locks: [],
    decks: [{
      id: `${owner}-budget-deck`, name: 'Ownership Budget', level: 0,
      facilityEnvelope: {
        id: `${owner}-budget-envelope`, archetype: 'station',
        geometry: compileFacilityEnvelopeV1({ sections, connections }),
      },
      facilityAuthorship: { kind: 'section-graph', compilerVersion: 1, sections, connections },
      structuralVoids: [], zonePolygons: [], rooms: [], doors: [], routes, junctions: [],
      layers: [{
        id: 'owner-budget-layer', role: 'structure', name: 'Structure', visible: true,
        locked: false, opacity: 1, order: 0,
        elements: [
          { kind: 'envelope', id: `${owner}-budget-envelope` },
          ...sections.map(section => ({ kind: 'facilitySection' as const, id: section.id })),
          { kind: 'facilityConnection', id: 'owner-connection' },
          ...routes.map(route => ({ kind: 'route' as const, id: route.id })),
        ],
      }],
    }],
  }
}

describe('MapDocumentV3', () => {
  it('publishes frozen section-graph validator caps', () => {
    expect(FACILITY_VALIDATOR_V1).toEqual({
      maxDecks: 16,
      maxRooms: 512,
      maxRoutes: 512,
      maxRoutePoints: 8_192,
      maxGeometryVertices: 32_768,
    })
    expect(Object.isFrozen(FACILITY_VALIDATOR_V1)).toBe(true)
  })

  it('rejects deck 17 before reading any deck element', () => {
    const source = cloneFixture()
    let deckReads = 0
    source.decks = new Proxy(Array(17), {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) {
          deckReads += 1
          throw new Error('deck element must not be read')
        }
        return Reflect.get(target, property, receiver)
      },
    }) as typeof source.decks

    expect(() => createMapDocumentV3(source)).toThrow('facility-validator-cardinality-budget')
    expect(deckReads).toBe(0)
  })

  it('creates from one bounded top-level decks snapshot', () => {
    const source = cloneFixture()
    const decks = source.decks
    let reads = 0
    Object.defineProperty(source, 'decks', {
      enumerable: true,
      get() {
        reads += 1
        return reads === 1 ? decks : Array(17)
      },
    })

    expect(createMapDocumentV3(source).decks).toHaveLength(1)
    expect(reads).toBe(1)
  })

  it('creates from one bounded nested route-points snapshot', () => {
    const source = cloneFixture()
    const path = source.decks[0].routes![0].path
    const points = path.points
    let reads = 0
    Object.defineProperty(path, 'points', {
      enumerable: true,
      get() {
        reads += 1
        return reads === 1 ? points : Array(8_193)
      },
    })

    expect(createMapDocumentV3(source).decks[0].routes[0].path.points).toHaveLength(points.length)
    expect(reads).toBe(1)
  })

  it('charges route points across all section-graph decks to one traversal budget', () => {
    const routes = [{ path: { points: Array(8_192) } }]
    const decks = Array.from({ length: 4 }, () => ({
      facilityAuthorship: { kind: 'section-graph', sections: [], connections: [] },
      rooms: [],
      routes,
    }))

    expect(() => preflightMapDocumentV3SectionGraphsV1({ decks })).toThrow(
      'facility-validator-cardinality-budget',
    )
  })

  it('rejects raw source 33 before reading any source or portal', () => {
    const source = cloneFixture()
    const graph = source.decks[0].facilityAuthorship
    if (graph.kind !== 'section-graph') throw new Error('fixture changed')
    let sourceReads = 0
    graph.sections = new Proxy(Array(33), {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) {
          sourceReads += 1
          throw new Error('source and portal must not be read')
        }
        return Reflect.get(target, property, receiver)
      },
    }) as typeof graph.sections

    expect(() => createMapDocumentV3(source)).toThrow('facility-compiler-source-budget')
    expect(sourceReads).toBe(0)
  })

  it('rejects raw aggregate route points before reading any point', () => {
    const source = cloneFixture()
    let pointReads = 0
    source.decks[0].routes![0].path.points = new Proxy(Array(8_193), {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) {
          pointReads += 1
          throw new Error('route point must not be read')
        }
        return Reflect.get(target, property, receiver)
      },
    }) as typeof source.decks[0]['routes'][number]['path']['points']

    expect(() => createMapDocumentV3(source)).toThrow('facility-validator-cardinality-budget')
    expect(pointReads).toBe(0)
  })

  it.each([
    ['rooms', 513],
    ['routes', 513],
  ] as const)('rejects raw %s cardinality before reading an entity', (key, length) => {
    const source = cloneFixture()
    let entityReads = 0
    source.decks[0][key] = new Proxy(Array(length), {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) {
          entityReads += 1
          throw new Error(`${key} entity must not be read`)
        }
        return Reflect.get(target, property, receiver)
      },
    }) as never

    expect(() => createMapDocumentV3(source)).toThrow('facility-validator-cardinality-budget')
    expect(entityReads).toBe(0)
  })

  it('rejects raw room geometry vertices before reading any point', () => {
    const source = cloneFixture()
    let pointReads = 0
    source.decks[0].rooms![0].geometry = {
      kind: 'polygon',
      geometry: {
        polygons: [{
          outer: new Proxy(Array(32_769), {
            get(target, property, receiver) {
              if (typeof property === 'string' && /^\d+$/.test(property)) {
                pointReads += 1
                throw new Error('room geometry point must not be read')
              }
              return Reflect.get(target, property, receiver)
            },
          }) as unknown as Ring,
          holes: [],
        }],
      },
    }

    expect(() => createMapDocumentV3(source)).toThrow('facility-validator-cardinality-budget')
    expect(pointReads).toBe(0)
  })

  it.each([
    ['section', (source: MapDocumentV3Content, geometry: unknown) => {
      const graph = source.decks[0].facilityAuthorship
      if (graph.kind !== 'section-graph') throw new Error('fixture changed')
      graph.sections[0].geometry = geometry as never
    }],
    ['connection', (source: MapDocumentV3Content, geometry: unknown) => {
      const graph = source.decks[0].facilityAuthorship
      if (graph.kind !== 'section-graph') throw new Error('fixture changed')
      graph.connections[0].geometry = geometry as never
    }],
    ['forbidden zone', (source: MapDocumentV3Content, geometry: unknown) => {
      source.decks[0].zonePolygons = [{
        id: 'cumulative-zone', role: 'forbidden', geometry, adjacencyConstraints: [],
      }] as never
    }],
    ['room', (source: MapDocumentV3Content, geometry: unknown) => {
      source.decks[0].rooms![0].geometry = { kind: 'polygon', geometry } as never
    }],
    ['structural void', (source: MapDocumentV3Content, geometry: unknown) => {
      source.decks[0].structuralVoids = [{
        id: 'cumulative-void', kind: 'shaft', traversable: false, geometry,
      }] as never
    }],
    ['facility envelope', (source: MapDocumentV3Content, geometry: unknown) => {
      source.decks[0].facilityEnvelope.geometry = geometry as never
    }],
  ] as const)('bounds cumulative %s polygon and hole container traversal', (_label, mutate) => {
    const source = cloneFixture()
    let entryReads = 0
    mutate(source, cumulativeContainerGeometry(() => { entryReads += 1 }))

    expect(() => preflightMapDocumentV3SectionGraphsV1(source)).toThrow(
      'facility-validator-cardinality-budget',
    )
    expect(entryReads).toBeGreaterThan(0)
    expect(entryReads).toBeLessThanOrEqual(FACILITY_VALIDATOR_V1.maxGeometryVertices)
  })

  it('accepts a normal multipolygon within the shared traversal budget', () => {
    const source = cloneFixture()
    source.decks[0].rooms![0].geometry = {
      kind: 'polygon',
      geometry: {
        polygons: [
          rectangle(U, U, U, U).polygons[0],
          {
            ...rectangle(3 * U, U, 2 * U, 2 * U).polygons[0],
            holes: [rectangle(3.5 * U, 1.5 * U, U, U).polygons[0].outer],
          },
        ],
      },
    }

    expect(() => preflightMapDocumentV3SectionGraphsV1(source)).not.toThrow()
  })

  it('rejects raw nested room-port cardinality before reading a port', () => {
    const source = cloneFixture()
    let portReads = 0
    source.decks[0].rooms![0].ports = new Proxy(Array(32_769), {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) {
          portReads += 1
          throw new Error('room port must not be read')
        }
        return Reflect.get(target, property, receiver)
      },
    }) as typeof source.decks[0]['rooms'][number]['ports']

    expect(() => createMapDocumentV3(source)).toThrow('facility-validator-cardinality-budget')
    expect(portReads).toBe(0)
  })

  it.each([
    ['port route ids', (source: MapDocumentV3Content, values: string[]) => {
      source.decks[0].rooms![0].ports = [{
        id: 'oversized-port', side: 'north', offset: 0.5, mode: 'fixed', routeIds: values,
      }]
    }],
    ['door route ids', (source: MapDocumentV3Content, values: string[]) => {
      source.decks[0].doors = [{
        id: 'oversized-door', roomId: 'room-command', portId: 'oversized-port',
        semantic: 'door', routeIds: values, pressureBoundary: false, exterior: false,
      }]
    }],
    ['junction route ids', (source: MapDocumentV3Content, values: string[]) => {
      source.decks[0].junctions = [{
        id: 'oversized-junction', kind: 'T', position: { x: U, y: U }, routeIds: values,
      }]
    }],
    ['forbidden zones', (source: MapDocumentV3Content, values: unknown[]) => {
      source.decks[0].zonePolygons = values as MapDocumentV3Content['decks'][number]['zonePolygons']
    }],
    ['provenance stages', (source: MapDocumentV3Content, values: unknown[]) => {
      source.provenance.stages = values as MapDocumentV3Content['provenance']['stages']
    }],
  ] as const)('rejects oversized raw %s before reading an element', (_label, mutate) => {
    const source = cloneFixture()
    let elementReads = 0
    const values = new Proxy(Array(32_769), {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) {
          elementReads += 1
          throw new Error('oversized nested element must not be read')
        }
        return Reflect.get(target, property, receiver)
      },
    })
    mutate(source, values as never)

    expect(() => createMapDocumentV3(source)).toThrow('facility-validator-cardinality-budget')
    expect(elementReads).toBe(0)
  })

  it.each([
    ['outer ring', (zone: Record<string, unknown>, values: unknown[]) => {
      zone.geometry = { polygons: [{ outer: values, holes: [] }] }
    }],
    ['hole ring', (zone: Record<string, unknown>, values: unknown[]) => {
      zone.geometry = { polygons: [{ outer: rectangle(0, 0, 2 * U, 2 * U).polygons[0].outer, holes: [values] }] }
    }],
    ['adjacency constraints', (zone: Record<string, unknown>, values: unknown[]) => {
      zone.adjacencyConstraints = values
    }],
  ] as const)('rejects an oversized raw zone %s before reading an element', (_label, mutate) => {
    const source = cloneFixture()
    let elementReads = 0
    const values = new Proxy(Array(32_769), {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) {
          elementReads += 1
          throw new Error('oversized zone element must not be read')
        }
        return Reflect.get(target, property, receiver)
      },
    })
    const zone: Record<string, unknown> = {
      id: 'oversized-zone',
      role: 'forbidden',
      geometry: rectangle(0, 0, 2 * U, 2 * U),
      adjacencyConstraints: [],
    }
    mutate(zone, values)
    source.decks[0].zonePolygons = [zone] as never

    expect(() => createMapDocumentV3(source)).toThrow('facility-validator-cardinality-budget')
    expect(elementReads).toBe(0)
  })

  it('direct validation rejects 33 sources before stable-id source traversal', () => {
    const document = createMapDocumentV3(sectionGraphContent())
    const graph = document.decks[0].facilityAuthorship
    if (graph.kind !== 'section-graph') throw new Error('fixture changed')
    let sourceReads = 0
    const connections = new Proxy(Array(31), {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) {
          sourceReads += 1
          throw new Error('stable-id source must not be read')
        }
        return Reflect.get(target, property, receiver)
      },
    }) as unknown as typeof graph.connections
    const overSourceDeck = {
      ...document.decks[0],
      facilityAuthorship: { ...graph, connections },
    }

    expect(() => validateMapDocumentV3({ ...document, decks: [overSourceDeck] })).toThrow(
      'facility-compiler-source-budget',
    )
    expect(sourceReads).toBe(0)
  })

  it('shares one document budget across individually legal overlap compiles', { timeout: 10_000 }, () => {
    const source = overlapBudgetContent()
    const graph = source.decks[0].facilityAuthorship
    if (graph.kind !== 'section-graph') throw new Error('fixture changed')
    const pairEstimates = graph.connections.flatMap((left, leftIndex) =>
      graph.connections.slice(leftIndex + 1).map(right => estimateFacilityCompilerWorkV1({
        sections: [left, right], connections: [],
      })))

    expect(Math.max(...pairEstimates)).toBeLessThan(FACILITY_COMPILER_V1.maxWorkUnits)
    expect(() => createMapDocumentV3(source)).toThrow('facility-compiler-work-budget')
  })

  it('shares one compiler budget across section-graph decks', { timeout: 20_000 }, () => {
    const first = documentBudgetContent('budget-deck-a')
    const second = documentBudgetContent('budget-deck-b')

    expect(() => createMapDocumentV3(first)).not.toThrow()
    expect(() => createMapDocumentV3(second)).not.toThrow()
    expect(() => createMapDocumentV3({
      ...first,
      id: 'multi-deck-budget-document',
      decks: [first.decks[0], second.decks[0]],
    })).toThrow('facility-compiler-work-budget')
  })

  it('meters room containment cumulatively before the first over-limit geometry scan', () => {
    const withinBudget = createMapDocumentV3(roomContainmentBudgetContent(250))
    const deck = withinBudget.decks[0]
    const lastRoom = structuredClone(deck.rooms[0])
    lastRoom.id = 'containment-room-250'
    let pointReads = 0
    const outer = new Proxy(rectangle(U, U, U, U).polygons[0].outer, {
      get(target, property, receiver) {
        if (typeof property === 'string' && /^\d+$/.test(property)) {
          pointReads += 1
          throw new Error('over-limit room geometry must not be scanned')
        }
        return Reflect.get(target, property, receiver)
      },
    })
    lastRoom.geometry = { kind: 'polygon', geometry: { polygons: [{ outer, holes: [] }] } }
    const layer = deck.layers[0]
    const overBudget = {
      ...withinBudget,
      decks: [{
        ...deck,
        rooms: [...deck.rooms, lastRoom],
        layers: [{
          ...layer,
          elements: [...layer.elements, { kind: 'room' as const, id: lastRoom.id }],
        }],
      }],
    }

    expect(() => validateMapDocumentV3(overBudget)).toThrow('facility-compiler-work-budget')
    expect(pointReads).toBe(0)
  })

  it('accepts a normal multi-deck section graph within document budgets', () => {
    const first = documentBudgetContent('normal-deck-a', 8, 8)
    const second = documentBudgetContent('normal-deck-b', 8, 8)

    expect(() => createMapDocumentV3({
      ...first,
      id: 'normal-multi-deck-document',
      decks: [first.decks[0], second.decks[0]],
    })).not.toThrow()
  })

  it('meters endpoint raster work beyond individually legal compiler calls', { timeout: 10_000 }, () => {
    const source = endpointBudgetContent()
    const graph = source.decks[0].facilityAuthorship
    if (graph.kind !== 'section-graph') throw new Error('fixture changed')
    const compilerEstimates = [
      estimateFacilityCompilerWorkV1({ sections: graph.sections, connections: graph.connections }),
      estimateFacilityCompilerWorkV1({ sections: graph.sections, connections: [] }),
      ...graph.sections.map(section => estimateFacilityCompilerWorkV1({
        sections: [section], connections: graph.connections,
      })),
    ]

    expect(Math.max(...compilerEstimates)).toBeLessThan(FACILITY_COMPILER_V1.maxWorkUnits)
    expect(() => createMapDocumentV3(source)).toThrow('facility-compiler-work-budget')
  })

  it('shares one document budget across repeated route transition compiles', { timeout: 10_000 }, () => {
    expect(() => createMapDocumentV3(routeBudgetContent(1))).not.toThrow()
    expect(() => createMapDocumentV3(routeBudgetContent(33))).toThrow(
      'facility-compiler-work-budget',
    )
  })

  it.each(['internal', 'connection'] as const)(
    'shares one document budget across repeated %s-only route scans',
    { timeout: 10_000 },
    (owner) => {
      expect(() => createMapDocumentV3(ownershipBudgetContent(owner, 1))).not.toThrow()
      expect(() => createMapDocumentV3(ownershipBudgetContent(owner, 100))).toThrow(
        'facility-compiler-work-budget',
      )
    },
  )

  it('normalizes and validates a section graph with a connection-only span', () => {
    const normalized = createMapDocumentV3(sectionGraphContent())

    expect(normalized.schemaVersion).toBe(3)
    expect(normalized.decks[0].facilityAuthorship.kind).toBe('section-graph')
    expect(mapDeckV3StableIds(normalized.decks[0])).toContain('section-command')
    expect(normalized.decks[0].routes[0].profile).toEqual({
      version: 1,
      purpose: 'crew-primary',
      traversalMode: 'walk',
      exposure: 'interior',
      hazardRoles: [],
      scenarioRoles: [],
    })
    const pressureSkin = compileFacilityPressureSkinV1(normalized.decks[0])
    expect(pressureSkin.polygons).toHaveLength(1)
    expect(Math.max(...pressureSkin.polygons[0].outer.map(point => point.x))).toBe(6 * U)
    expect(normalizeMapDocumentV3(structuredClone(normalized))).toEqual(normalized)
    expect(Object.isFrozen(normalized)).toBe(true)
  })

  it('accepts coincident paired portals as one adjacent-section crossing', () => {
    const source = cloneFixture()
    const graph = source.decks[0].facilityAuthorship
    graph.sections[1].geometry = rectangle(6 * U, 0, 10 * U, 8 * U)
    graph.connections[0].geometry = rectangle(5 * U, 3 * U, 2 * U, 2 * U)
    graph.connections[0].to.position.x = 6 * U
    refreshEnvelope(source)
    expect(() => createMapDocumentV3(source)).not.toThrow()
  })

  it('returns an empty pressure skin when no pressurized geometry is selected', () => {
    const source = cloneFixture()
    source.decks[0].pressure!.compartments[1].kind = 'exterior'
    source.decks[0].pressure!.outsideCompartmentId = 'pressure-inside'

    const document = createMapDocumentV3(source)
    expect(compileFacilityPressureSkinV1(document.decks[0])).toEqual({ polygons: [] })
  })

  it('rejects facility section membership on an envelope-authored deck', () => {
    const source = cloneFixture()
    source.decks[0].facilityAuthorship = { kind: 'envelope-authored' }
    source.decks[0].layers![0].elements = source.decks[0].layers![0].elements.filter(
      element => element.kind !== 'facilitySection' && element.kind !== 'facilityConnection',
    )
    source.decks[0].pressure!.compartments.forEach(compartment => {
      compartment.facilitySectionIds = []
      compartment.facilityConnectionIds = []
    })
    source.locks = []

    expect(() => createMapDocumentV3(source)).toThrow(
      /facility-section-membership-forbidden.*room-command.*envelope-authored/,
    )
  })

  it.each([
    ['dangling section membership', (source: MapDocumentV3Content) => {
      source.decks[0].rooms![0].facilitySectionId = 'missing-section'
    }, /section reference/],
    ['zones in section graph mode', (source: MapDocumentV3Content) => {
      source.decks[0].zonePolygons = [{
        id: 'zone', role: 'legacy', geometry: rectangle(0, 0, U, U), adjacencyConstraints: [],
      }]
    }, /must not contain zones/],
    ['stale envelope', (source: MapDocumentV3Content) => {
      source.decks[0].facilityEnvelope.geometry = rectangle(0, 0, 15 * U, 8 * U)
    }, /facility-envelope-stale/],
    ['duplicate ids', (source: MapDocumentV3Content) => {
      source.decks[0].facilityAuthorship.sections[0].id = 'envelope'
    }, /Duplicate stable id/],
    ['missing layer references', (source: MapDocumentV3Content) => {
      source.decks[0].layers![0].elements = source.decks[0].layers![0].elements.filter(
        element => element.id !== 'section-command'
      )
    }, /must appear exactly once in a layer/],
    ['portal pressure mismatch', (source: MapDocumentV3Content) => {
      source.decks[0].facilityAuthorship.connections[0].from.toCompartmentId = 'pressure-inside'
    }, /portal pressure ownership/],
    ['forbidden portal hatch role', (source: MapDocumentV3Content) => {
      source.decks[0].facilityAuthorship.connections[0].from.pressureRole = 'inner-hatch' as 'bulkhead'
    }, /bulkhead/],
    ['ambiguous portal overlap', (source: MapDocumentV3Content) => {
      const connection = structuredClone(source.decks[0].facilityAuthorship.connections[0])
      connection.id = 'connection-overlap'
      connection.from.id = 'portal-overlap-a'
      connection.to.id = 'portal-overlap-b'
      source.decks[0].facilityAuthorship.connections.push(connection)
      source.decks[0].pressure!.compartments[0].facilityConnectionIds.push(connection.id)
      source.decks[0].layers![0].elements.push({ kind: 'facilityConnection', id: connection.id })
    }, /ambiguous portal overlap|connection overlap/],
    ['off-lattice geometry', (source: MapDocumentV3Content) => {
      source.decks[0].facilityAuthorship.sections[0].geometry.polygons[0].outer[0].x = 1
    }, /off-lattice/],
    ['route capsule failure', (source: MapDocumentV3Content) => {
      source.decks[0].routes![0].width = 4 * U
    }, /route capsule|portal width/],
  ])('rejects %s', (_name, mutate, expected) => {
    const source = cloneFixture()
    mutate(source)
    expect(() => createMapDocumentV3(source)).toThrow(expected)
  })

  it('rejects connection overlap outside an endpoint portal throat', () => {
    const source = cloneFixture()
    source.decks[0].facilityAuthorship.connections[0].geometry = rectangle(
      5 * U, 0, 6 * U, 8 * U
    )
    refreshEnvelope(source)
    expect(() => createMapDocumentV3(source)).toThrow(/portal throat/)
  })

  it('rejects duplicated portal pressure ownership', () => {
    const source = cloneFixture()
    source.decks[0].facilityAuthorship.sections[0].pressureCompartmentId = 'pressure-outside'
    source.decks[0].pressure!.compartments[0].facilitySectionIds.push('section-command')
    source.decks[0].pressure!.compartments[1].facilitySectionIds = []
    expect(() => createMapDocumentV3(source)).toThrow(/portal pressure ownership/)
  })

  it('restricts facility entity locks to composition scopes', () => {
    const source = cloneFixture()
    source.locks![0].scope = 'content'
    expect(() => createMapDocumentV3(source)).toThrow(/facility lock scope/)
  })

  it('rejects room doors on a facility portal threshold', () => {
    const source = cloneFixture()
    source.decks[0].rooms!.push({
      id: 'room-threshold',
      type: 'vestibule',
      name: 'Vestibule',
      geometry: { kind: 'rect', x: 4 * U, y: 3 * U, width: 2 * U, height: 2 * U },
      ports: [{
        id: 'room-threshold-port',
        side: 'east',
        offset: 0.5,
        mode: 'fixed',
        routeIds: [],
        doorId: 'room-threshold-door',
      }],
      exterior: false,
      tags: [],
      facilitySectionId: 'section-command',
      pressureCompartmentId: 'pressure-inside',
    })
    source.decks[0].doors!.push({
      id: 'room-threshold-door',
      roomId: 'room-threshold',
      portId: 'room-threshold-port',
      semantic: 'door',
      routeIds: [],
      pressureBoundary: false,
      exterior: false,
    })
    source.decks[0].pressure!.compartments[1].roomIds.push('room-threshold')
    expect(() => createMapDocumentV3(source)).toThrow(/same geometric threshold/)
  })

  it('rejects an off-center route capsule that exceeds its portal interval', () => {
    const source = cloneFixture()
    source.decks[0].facilityAuthorship.sections[1].geometry = rectangle(
      6 * U, 0, 10 * U, 8 * U
    )
    const connection = source.decks[0].facilityAuthorship.connections[0]
    connection.geometry = rectangle(5 * U, 2 * U, 2 * U, 4 * U)
    connection.to.position.x = 6 * U
    connection.from.width = 4 * U
    connection.to.width = 4 * U
    const route = source.decks[0].routes![0]
    route.startAnchor = { kind: 'free', position: { x: 4 * U, y: 2 * U } }
    route.endAnchor = { kind: 'free', position: { x: 12 * U, y: 2 * U } }
    route.path.points[0].position.y = 2 * U
    route.path.points[1].position.y = 2 * U
    refreshEnvelope(source)
    expect(() => createMapDocumentV3(source)).toThrow(/portal width/)
  })

  it('rejects a portal interval with an unsampled lattice gap in its connection', () => {
    const source = cloneFixture()
    const connection = source.decks[0].facilityAuthorship.connections[0]
    connection.geometry = {
      polygons: [{
        outer: [
          { x: 6 * U, y: 3 * U },
          { x: 10 * U, y: 3 * U },
          { x: 10 * U, y: 7 * U },
          { x: 6 * U, y: 7 * U },
          { x: 6 * U, y: 5 * U },
          { x: 7 * U, y: 5 * U },
          { x: 7 * U, y: 4 * U },
          { x: 6 * U, y: 4 * U },
        ],
        holes: [],
      }],
    }
    connection.from.position.y = 5 * U
    connection.from.width = 4 * U
    connection.to.position.y = 5 * U
    connection.to.width = 4 * U
    refreshEnvelope(source)
    expect(() => createMapDocumentV3(source)).toThrow(/join.*portal interval/)
  })

  it('rejects a portal-free crossing split by a boundary waypoint', () => {
    const source = cloneFixture()
    const graph = source.decks[0].facilityAuthorship
    const connection = graph.connections[0]
    graph.sections[1].geometry = rectangle(6 * U, 0, 10 * U, 8 * U)
    connection.geometry = rectangle(5 * U, U, 2 * U, 2 * U)
    connection.from.position = { x: 6 * U, y: 2 * U }
    connection.to.position = { x: 6 * U, y: 2 * U }
    const route = source.decks[0].routes![0]
    route.path.points = [
      route.path.points[0],
      { id: 'route-point-boundary', position: { x: 6 * U, y: 4 * U }, locked: false },
      route.path.points[1],
    ]
    route.path.segmentIds = ['route-segment-a', 'route-segment-b']
    refreshEnvelope(source)
    expect(() => createMapDocumentV3(source)).toThrow(/without a connection portal/)
  })

  it('rejects an ordered transition that switches between touching connections', () => {
    const source = cloneFixture()
    const graph = source.decks[0].facilityAuthorship
    const lower = structuredClone(graph.connections[0])
    lower.id = 'connection-lower'
    lower.geometry = rectangle(6 * U, 5 * U, 4 * U, 2 * U)
    lower.from.id = 'portal-lower-command'
    lower.from.position.y = 6 * U
    lower.from.pressureBoundary = false
    delete lower.from.pressureRole
    delete lower.from.fromCompartmentId
    delete lower.from.toCompartmentId
    lower.to.id = 'portal-lower-engineering'
    lower.to.position.y = 6 * U
    graph.connections.push(lower)
    source.decks[0].pressure!.compartments[0].facilityConnectionIds.push(lower.id)
    source.decks[0].layers![0].elements.push({ kind: 'facilityConnection', id: lower.id })
    const route = source.decks[0].routes![0]
    route.endAnchor = { kind: 'free', position: { x: 12 * U, y: 6 * U } }
    route.path.points = [
      route.path.points[0],
      { id: 'route-point-upper', position: { x: 8 * U, y: 4 * U }, locked: false },
      { id: 'route-point-lower', position: { x: 8 * U, y: 6 * U }, locked: false },
      { id: 'route-point-end', position: { x: 12 * U, y: 6 * U }, locked: false },
    ]
    route.path.segmentIds = ['route-upper', 'route-switch', 'route-lower']
    refreshEnvelope(source)
    expect(() => createMapDocumentV3(source)).toThrow(/ordered facility connection/)
  })

  it('rejects a trailing leave that switches into a touching connection and terminates', () => {
    const source = cloneFixture()
    const graph = source.decks[0].facilityAuthorship
    const lower = structuredClone(graph.connections[0])
    lower.id = 'connection-lower'
    lower.geometry = rectangle(6 * U, 5 * U, 4 * U, 2 * U)
    lower.from.id = 'portal-lower-command'
    lower.from.position.y = 6 * U
    lower.from.pressureBoundary = false
    delete lower.from.pressureRole
    delete lower.from.fromCompartmentId
    delete lower.from.toCompartmentId
    lower.to.id = 'portal-lower-engineering'
    lower.to.position.y = 6 * U
    graph.connections.push(lower)
    source.decks[0].pressure!.compartments[0].facilityConnectionIds.push(lower.id)
    source.decks[0].layers![0].elements.push({ kind: 'facilityConnection', id: lower.id })
    const route = source.decks[0].routes![0]
    route.endAnchor = { kind: 'free', position: { x: 8 * U, y: 6 * U } }
    route.path.points = [
      route.path.points[0],
      { id: 'route-point-upper-end', position: { x: 8 * U, y: 4 * U }, locked: false },
      { id: 'route-point-lower-end', position: { x: 8 * U, y: 6 * U }, locked: false },
    ]
    route.path.segmentIds = ['route-upper-partial', 'route-switch-partial']
    refreshEnvelope(source)
    expect(() => createMapDocumentV3(source)).toThrow(/must begin and end within a facility section/)
  })

  it('rejects a leading enter after switching from a touching connection', () => {
    const source = cloneFixture()
    const graph = source.decks[0].facilityAuthorship
    const lower = structuredClone(graph.connections[0])
    lower.id = 'connection-lower'
    lower.geometry = rectangle(6 * U, 5 * U, 4 * U, 2 * U)
    lower.from.id = 'portal-lower-command'
    lower.from.position.y = 6 * U
    lower.from.pressureBoundary = false
    delete lower.from.pressureRole
    delete lower.from.fromCompartmentId
    delete lower.from.toCompartmentId
    lower.to.id = 'portal-lower-engineering'
    lower.to.position.y = 6 * U
    graph.connections.push(lower)
    source.decks[0].pressure!.compartments[0].facilityConnectionIds.push(lower.id)
    source.decks[0].layers![0].elements.push({ kind: 'facilityConnection', id: lower.id })
    const route = source.decks[0].routes![0]
    route.startAnchor = { kind: 'free', position: { x: 8 * U, y: 4 * U } }
    route.endAnchor = { kind: 'free', position: { x: 12 * U, y: 6 * U } }
    route.path.points = [
      { id: 'route-point-upper-start', position: { x: 8 * U, y: 4 * U }, locked: false },
      { id: 'route-point-lower-start', position: { x: 8 * U, y: 6 * U }, locked: false },
      { id: 'route-point-enter-end', position: { x: 12 * U, y: 6 * U }, locked: false },
    ]
    route.path.segmentIds = ['route-switch-leading', 'route-lower-leading']
    refreshEnvelope(source)
    expect(() => createMapDocumentV3(source)).toThrow(/must begin and end within a facility section/)
  })

  it('accepts connection-only route spans and touching connection footprints', () => {
    const first = cloneFixture()
    const graph = first.decks[0].facilityAuthorship
    const lower = structuredClone(graph.connections[0])
    lower.id = 'connection-lower'
    lower.geometry = rectangle(6 * U, 5 * U, 4 * U, 2 * U)
    lower.from.id = 'portal-lower-command'
    lower.from.position.y = 6 * U
    lower.from.pressureBoundary = false
    delete lower.from.pressureRole
    delete lower.from.fromCompartmentId
    delete lower.from.toCompartmentId
    lower.to.id = 'portal-lower-engineering'
    lower.to.position.y = 6 * U
    graph.connections.push(lower)
    first.decks[0].pressure!.compartments[0].facilityConnectionIds.push(lower.id)
    first.decks[0].layers![0].elements.push({ kind: 'facilityConnection', id: lower.id })
    refreshEnvelope(first)
    const second = structuredClone(first)
    second.decks[0].facilityAuthorship.sections.reverse()
    second.decks[0].facilityAuthorship.connections.reverse()

    const normalizedFirst = createMapDocumentV3(first)
    const normalizedSecond = createMapDocumentV3(second)
    expect(normalizedFirst.decks[0].facilityEnvelope.geometry).toEqual(mainEnvelope(7 * U))
    expect(normalizedSecond.decks[0].facilityEnvelope.geometry).toEqual(
      normalizedFirst.decks[0].facilityEnvelope.geometry
    )
  })

  it('attributes a route wholly inside one connection-only span', () => {
    const source = cloneFixture()
    const route = source.decks[0].routes![0]
    route.startAnchor = { kind: 'free', position: { x: 7 * U, y: 4 * U } }
    route.endAnchor = { kind: 'free', position: { x: 9 * U, y: 4 * U } }
    route.path.points[0].position = { x: 7 * U, y: 4 * U }
    route.path.points[1].position = { x: 9 * U, y: 4 * U }

    const document = createMapDocumentV3(source)
    expect(classifyFacilityRoute(document.decks[0], document.decks[0].routes[0])).toEqual({
      whollyInternalSectionIds: [],
      crossingSectionIds: [],
      connectionIds: ['connection-spine'],
    })

    const graph = document.decks[0].facilityAuthorship
    if (graph.kind !== 'section-graph') throw new Error('fixture changed')
    const unowned = {
      ...document.decks[0],
      facilityAuthorship: { ...graph, connections: [] },
    }
    expect(() => classifyFacilityRoute(unowned, unowned.routes[0])).toThrow(/no connection-only owner/)

    const duplicate = structuredClone(graph.connections[0])
    duplicate.id = 'connection-duplicate' as typeof duplicate.id
    duplicate.from.id = 'portal-duplicate-from' as typeof duplicate.from.id
    duplicate.to.id = 'portal-duplicate-to' as typeof duplicate.to.id
    const ambiguous = {
      ...document.decks[0],
      facilityAuthorship: { ...graph, connections: [...graph.connections, duplicate] },
    }
    expect(() => classifyFacilityRoute(ambiguous, ambiguous.routes[0])).toThrow(
      /ambiguous connection-only owner/,
    )
  })

  it('accepts multiple ordered connection transitions in one tactical route', () => {
    const source = cloneFixture()
    const graph = source.decks[0].facilityAuthorship
    graph.sections[0].geometry = rectangle(0, 0, 4 * U, 8 * U)
    graph.sections[1].geometry = rectangle(12 * U, 0, 4 * U, 8 * U)
    const middle = structuredClone(graph.sections[1])
    middle.id = 'section-middle'
    middle.role = 'habitation'
    middle.geometry = rectangle(6 * U, 0, 4 * U, 8 * U)
    graph.sections.splice(1, 0, middle)
    const first = graph.connections[0]
    first.geometry = rectangle(4 * U, 3 * U, 2 * U, 2 * U)
    first.from.position.x = 4 * U
    first.to.sectionId = middle.id
    first.to.position.x = 6 * U
    const second = structuredClone(first)
    second.id = 'connection-second'
    second.geometry = rectangle(10 * U, 3 * U, 2 * U, 2 * U)
    second.from.id = 'portal-middle-second'
    second.from.sectionId = middle.id
    second.from.position.x = 10 * U
    second.from.pressureBoundary = false
    delete second.from.pressureRole
    delete second.from.fromCompartmentId
    delete second.from.toCompartmentId
    second.to.id = 'portal-engineering-second'
    second.to.sectionId = graph.sections[2].id
    second.to.position.x = 12 * U
    graph.connections.push(second)
    source.decks[0].pressure!.compartments[0].facilitySectionIds.push(middle.id)
    source.decks[0].pressure!.compartments[0].facilityConnectionIds.push(second.id)
    source.decks[0].layers![0].elements.push(
      { kind: 'facilitySection', id: middle.id },
      { kind: 'facilityConnection', id: second.id },
    )
    const route = source.decks[0].routes![0]
    route.startAnchor = { kind: 'free', position: { x: 2 * U, y: 4 * U } }
    route.endAnchor = { kind: 'free', position: { x: 14 * U, y: 4 * U } }
    route.path.points[0].position.x = 2 * U
    route.path.points[1].position.x = 14 * U
    refreshEnvelope(source)
    expect(() => createMapDocumentV3(source)).not.toThrow()
  })

  it('rejects a room that spans a concave section opening through boundary vertices', () => {
    const source = cloneFixture()
    const graph = source.decks[0].facilityAuthorship
    graph.sections[0].geometry = {
      polygons: [{
        outer: [
          { x: 0, y: 0 },
          { x: 6 * U, y: 0 },
          { x: 6 * U, y: 8 * U },
          { x: 0, y: 8 * U },
          { x: 0, y: 6 * U },
          { x: 4 * U, y: 6 * U },
          { x: 4 * U, y: 2 * U },
          { x: 0, y: 2 * U },
        ],
        holes: [],
      }],
    }
    source.decks[0].rooms![0].geometry = {
      kind: 'polygon',
      geometry: rectangle(0, 2 * U, 4 * U, 4 * U),
    }
    source.decks[0].routes = []
    source.decks[0].layers![0].elements = source.decks[0].layers![0].elements.filter(
      element => element.kind !== 'route'
    )
    refreshEnvelope(source)
    expect(() => createMapDocumentV3(source)).toThrow(/room-outside-facility-section/)
  })

  it('rejects polygon rooms with boundary ports in section-graph mode', () => {
    const source = cloneFixture()
    const room = source.decks[0].rooms![0]
    room.geometry = { kind: 'polygon', geometry: rectangle(U, U, 2 * U, 2 * U) }
    room.ports.push({
      id: 'polygon-port',
      side: 'east',
      offset: 0.5,
      mode: 'fixed',
      routeIds: [],
    })
    expect(() => createMapDocumentV3(source)).toThrow(/unsupported.*polygon.*threshold/i)
  })

  it('accepts exactly contained polygon rooms without thresholds at arbitrary safe integers', () => {
    const source = cloneFixture()
    source.decks[0].rooms![0].geometry = {
      kind: 'polygon',
      geometry: {
        polygons: [{
          outer: [
            { x: U + 1, y: U + 3 },
            { x: 3 * U - 5, y: U + 7 },
            { x: 2 * U + 11, y: 3 * U - 9 },
          ],
          holes: [],
        }],
      },
    }
    expect(() => createMapDocumentV3(source)).not.toThrow()
  })

  it('rejects every unknown lock scope at runtime', () => {
    const source = cloneFixture()
    source.locks![0].scope = 'unknown-scope' as 'geometry'
    source.locks![0].target = { kind: 'document' }
    expect(() => createMapDocumentV3(source)).toThrow(/unsupported lock scope/i)
  })

  it('rejects unknown lock scopes through direct semantic validation', () => {
    const document = structuredClone(createMapDocumentV3(sectionGraphContent()))
    document.locks[0].scope = 'unknown-scope' as 'geometry'
    document.locks[0].target = { kind: 'document' }
    expect(() => validateMapDocumentV3(document)).toThrow(/unsupported lock scope/i)
  })
})
