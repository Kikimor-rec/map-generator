import { describe, expect, it } from 'vitest'
import type { MultiPolygon } from '../../geometry/types'
import {
  compileFacilityPressureSkinV1,
  createMapDocumentV3,
  mapDeckV3StableIds,
  normalizeMapDocumentV3,
  type MapDocumentV3Content,
} from '..'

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
        geometry: rectangle(0, 0, 16 * U, 8 * U),
      },
      facilityAuthorship: {
        kind: 'section-graph',
        compilerVersion: 1,
        sections: [
          {
            id: 'section-command',
            role: ' command ',
            geometry: rectangle(0, 0, 8 * U, 8 * U),
            pressureCompartmentId: 'pressure-inside',
          },
          {
            id: 'section-engineering',
            role: 'engineering',
            geometry: rectangle(8 * U, 0, 8 * U, 8 * U),
            pressureCompartmentId: 'pressure-outside',
          },
        ],
        connections: [{
          id: 'connection-spine',
          kind: 'covered-link',
          geometry: rectangle(7 * U, 3 * U, 2 * U, 2 * U),
          pressureCompartmentId: 'pressure-outside',
          from: {
            id: 'portal-command',
            sectionId: 'section-command',
            position: { x: 8 * U, y: 4 * U },
            width: 2 * U,
            pressureBoundary: true,
            pressureRole: 'bulkhead',
            fromCompartmentId: 'pressure-inside',
            toCompartmentId: 'pressure-outside',
          },
          to: {
            id: 'portal-engineering',
            sectionId: 'section-engineering',
            position: { x: 8 * U, y: 4 * U },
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

describe('MapDocumentV3', () => {
  it('normalizes and validates a section graph with coincident adjacent portals', () => {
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
    expect(Math.max(...pressureSkin.polygons[0].outer.map(point => point.x))).toBe(8 * U)
    expect(normalizeMapDocumentV3(structuredClone(normalized))).toEqual(normalized)
    expect(Object.isFrozen(normalized)).toBe(true)
  })

  it('returns an empty pressure skin when no pressurized geometry is selected', () => {
    const source = cloneFixture()
    source.decks[0].pressure!.compartments[1].kind = 'exterior'
    source.decks[0].pressure!.outsideCompartmentId = 'pressure-inside'

    const document = createMapDocumentV3(source)
    expect(compileFacilityPressureSkinV1(document.decks[0])).toEqual({ polygons: [] })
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
      7 * U, 0, 2 * U, 8 * U
    )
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
      geometry: { kind: 'rect', x: 6 * U, y: 3 * U, width: 2 * U, height: 2 * U },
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
    const connection = source.decks[0].facilityAuthorship.connections[0]
    connection.geometry = rectangle(7 * U, 2 * U, 2 * U, 4 * U)
    connection.from.width = 4 * U
    connection.to.width = 4 * U
    const route = source.decks[0].routes![0]
    route.startAnchor = { kind: 'free', position: { x: 4 * U, y: 2 * U } }
    route.endAnchor = { kind: 'free', position: { x: 12 * U, y: 2 * U } }
    route.path.points[0].position.y = 2 * U
    route.path.points[1].position.y = 2 * U
    expect(() => createMapDocumentV3(source)).toThrow(/portal width/)
  })
})
