import { describe, expect, it } from 'vitest'
import type { MultiPolygon } from '../../geometry/types'
import {
  CURRENT_GENERATOR_VERSION,
  GEOMETRY_UNITS_PER_CELL,
  MAP_DOCUMENT_V2_FORMAT,
  MAP_DOCUMENT_V2_SCHEMA_VERSION,
  cellsToGeometryUnits,
  createMapDocumentV2,
  geometryUnits,
  geometryUnitsToCells,
  mapDeckStableIds,
  normalizeMapDocumentV2,
  type MapDocumentV2Content,
} from '..'

const U = GEOMETRY_UNITS_PER_CELL

function rectangle(x = 0, y = 0, width = 10 * U, height = 8 * U): MultiPolygon {
  return {
    polygons: [
      {
        outer: [
          { x, y },
          { x: x + width, y },
          { x: x + width, y: y + height },
          { x, y: y + height },
          { x, y },
        ],
        holes: [],
      },
    ],
  }
}

function documentContent(): MapDocumentV2Content {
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
    ],
    decks: [
      {
        id: 'deck-a',
        name: ' Deck A ',
        level: 0,
        facilityEnvelope: {
          id: 'hull',
          archetype: 'ship',
          geometry: rectangle(),
        },
        structuralVoids: [
          {
            id: 'void',
            kind: ' future-reactor-keepout ',
            geometry: rectangle(8 * U, 6 * U, U, U),
            traversable: false,
            visibleToPlayer: true,
          },
        ],
        zonePolygons: [
          {
            id: 'zone',
            role: ' experimental-engineering ',
            geometry: rectangle(),
            adjacencyConstraints: [
              { kind: 'prefer', targetRole: ' future-cargo ', weight: 2 },
            ],
          },
        ],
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
            ports: [
              {
                id: 'port-main',
                side: 'south',
                offset: 0,
                mode: 'fixed',
                routeIds: ['route-port'],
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
        junctions: [
          {
            id: 'junction',
            kind: 'T',
            position: { x: 5 * U, y: 2 * U },
            routeIds: ['route-door', 'route-junction'],
          },
        ],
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
          ],
          exteriorHatchDoorIds: ['door-outer'],
          interlockGroups: [
            {
              id: 'interlock',
              chamberRoomId: 'chamber',
              innerDoorIds: ['door-inner'],
              outerDoorId: 'door-outer',
            },
          ],
        },
        layers: [
          {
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
          },
        ],
      },
    ],
  }
}

function cloneContent(): MapDocumentV2Content {
  return structuredClone(documentContent())
}

describe('geometry units', () => {
  it('uses exact fixed-point geometry and rejects unsafe values', () => {
    expect(cellsToGeometryUnits(1)).toBe(1024)
    expect(cellsToGeometryUnits(0.5)).toBe(512)
    expect(geometryUnitsToCells(cellsToGeometryUnits(2.25))).toBe(2.25)
    expect(() => cellsToGeometryUnits(0.1)).toThrow(/safe integer/)
    expect(() => geometryUnits(Number.MAX_SAFE_INTEGER + 1)).toThrow(/safe integer/)
  })
})

describe('MapDocumentV2', () => {
  it('maps the canonical deck stable ID namespace', () => {
    const document = createMapDocumentV2(documentContent())
    const deck = document.decks[0]
    const ids = mapDeckStableIds(deck)

    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toContain(deck.facilityEnvelope.id)
    expect(ids).toContain(deck.routes[0].path.points[0].id)
    expect(ids).toContain(deck.routes[0].path.segmentIds[0])
  })

  it('normalizes a complete immutable deck document and open semantic strings', () => {
    const source = documentContent()
    const document = createMapDocumentV2(source)

    expect(document).toMatchObject({
      format: MAP_DOCUMENT_V2_FORMAT,
      schemaVersion: MAP_DOCUMENT_V2_SCHEMA_VERSION,
      generatorVersion: ' generator-custom ',
      id: 'map-1',
      archetype: 'ship',
      units: { kind: 'fixed-point-grid', unitsPerCell: 1024 },
      provenance: {
        source: ' occupancy-generator ',
        sourceVersion: ' map-json-v1 ',
        subtype: ' deep-space-carrier ',
        sizeTier: ' capital ',
        generatedAt: ' 2026-07-30T18:00:00Z ',
      },
    })
    expect(document.decks[0].facilityEnvelope.geometry.polygons[0].outer).toHaveLength(4)
    expect(document.decks[0].rooms[1].type).toBe(' unknown-future-room ')
    expect(document.decks[0].rooms[1]).toMatchObject({
      zoneId: 'zone',
      exterior: true,
      tags: [' generated ', ' high-risk '],
      circulationRole: ' through-room ',
    })
    expect(document.decks[0].routes[0].kind).toBe(' future-main-circulation ')
    expect(document.decks[0].layers[0].role).toBe(' future-architecture ')
    expect(Object.isFrozen(document)).toBe(true)
    expect(Object.isFrozen(document.decks[0].routes[0].path.points)).toBe(true)
    expect(source.id).toBe('map-1')
    expect(source.decks[0].facilityEnvelope.geometry.polygons[0].outer).toHaveLength(5)
  })

  it('defaults optional collections and generator metadata', () => {
    const source = documentContent()
    delete source.generatorVersion
    const deck = source.decks[0]
    delete deck.structuralVoids
    delete deck.zonePolygons
    delete deck.rooms![1].zoneId
    deck.layers![0].elements = deck.layers![0].elements.filter(
      element => element.kind !== 'structuralVoid' && element.kind !== 'zone'
    )

    const document = createMapDocumentV2(source)
    expect(document.generatorVersion).toBe(CURRENT_GENERATOR_VERSION)
    expect(document.decks[0].structuralVoids).toEqual([])
    expect(document.decks[0].zonePolygons).toEqual([])
    expect(document.decks[0].rooms[0]).toMatchObject({ exterior: false, tags: [] })
  })

  it('rejects dangling room zone references', () => {
    const source = cloneContent()
    source.decks[0].rooms[1].zoneId = 'missing-zone'
    expect(() => createMapDocumentV2(source)).toThrow(/dangling zone reference/)
  })

  it('allows deck-scoped ids to repeat on another deck but not within one deck', () => {
    const source = cloneContent()
    source.decks.push({
      id: 'deck-b',
      name: 'Deck B',
      level: 1,
      facilityEnvelope: { id: 'hull', archetype: 'ship', geometry: rectangle() },
    })
    expect(() => createMapDocumentV2(source)).not.toThrow()

    const duplicate = cloneContent()
    duplicate.decks[0].rooms[0].id = 'hull'
    expect(() => createMapDocumentV2(duplicate)).toThrow(/Duplicate stable id on deck/)
  })

  it('rejects unsafe geometry, invalid offsets, diagonal paths, and bad segment identity', () => {
    const unsafe = cloneContent()
    unsafe.decks[0].rooms[0].geometry = {
      kind: 'rect',
      x: 1.5,
      y: 0,
      width: U,
      height: U,
    }
    expect(() => createMapDocumentV2(unsafe)).toThrow(/safe integer/)

    const offset = cloneContent()
    offset.decks[0].rooms[0].ports[0].offset = 1.01
    expect(() => createMapDocumentV2(offset)).toThrow(/between 0 and 1/)

    const diagonal = cloneContent()
    diagonal.decks[0].routes[0].path.points[1].position.y += U
    expect(() => createMapDocumentV2(diagonal)).toThrow(/orthogonal/)

    const segments = cloneContent()
    segments.decks[0].routes[0].path.segmentIds.push('extra')
    expect(() => createMapDocumentV2(segments)).toThrow(/one segment id per segment/)
  })

  it('validates reciprocal room-port and door route links', () => {
    const port = cloneContent()
    port.decks[0].rooms[1].ports[0].routeIds.length = 0
    expect(() => createMapDocumentV2(port)).toThrow(/roomPort anchor/)

    const door = cloneContent()
    door.decks[0].doors[1].routeIds.length = 0
    expect(() => createMapDocumentV2(door)).toThrow(/door anchor/)

    const portDoor = cloneContent()
    portDoor.decks[0].rooms[0].ports[1].doorId = 'door-outer'
    expect(() => createMapDocumentV2(portDoor)).toThrow(/non-reciprocal door link/)
  })

  it('accepts an attached room-port anchor as door reciprocity', () => {
    const attached = cloneContent()
    attached.decks[0].routes[0].startAnchor = {
      kind: 'roomPort', roomId: 'chamber', portId: 'port-inner',
    }
    expect(() => createMapDocumentV2(attached)).not.toThrow()
  })

  it('does not use a different room port to satisfy door reciprocity', () => {
    const differentPort = cloneContent()
    differentPort.decks[0].rooms[0].ports[0].routeIds = ['route-door']
    differentPort.decks[0].routes[0].startAnchor = {
      kind: 'roomPort', roomId: 'chamber', portId: 'port-outer',
    }
    differentPort.decks[0].routes[0].path.points[0].position.x = U
    expect(() => createMapDocumentV2(differentPort)).toThrow(/Port port-inner has a non-reciprocal route link/)
  })

  it('validates reciprocal junction and corridor-point links', () => {
    const junction = cloneContent()
    junction.decks[0].junctions[0].routeIds.length = 1
    expect(() => createMapDocumentV2(junction)).toThrow(/junction anchor/)

    const route = cloneContent()
    route.decks[0].routes[3].linkedRouteIds.length = 0
    expect(() => createMapDocumentV2(route)).toThrow(/corridorPoint anchor|route link/)

    const segment = cloneContent()
    const branchAnchor = segment.decks[0].routes[4].startAnchor
    if (branchAnchor.kind !== 'corridorPoint') throw new Error('fixture anchor changed')
    branchAnchor.segmentId = 'missing-segment'
    expect(() => createMapDocumentV2(segment)).toThrow(/corridorPoint anchor/)
  })

  it('normalizes corridor source point ids without changing their bytes', () => {
    const document = createMapDocumentV2(documentContent())
    expect(document.decks[0].routes[4].startAnchor).toMatchObject({
      kind: 'corridorPoint',
      sourcePointId: 'source-point-exact',
    })

    const whitespace = cloneContent()
    const anchor = whitespace.decks[0].routes[4].startAnchor
    if (anchor.kind !== 'corridorPoint') throw new Error('fixture anchor changed')
    anchor.sourcePointId = ' source-point-exact '
    expect(() => createMapDocumentV2(whitespace)).toThrow(/surrounding whitespace/)
  })

  it('requires derivable anchors to equal their route path endpoint', () => {
    const free = cloneContent()
    const freeAnchor = free.decks[0].routes[1].endAnchor
    if (freeAnchor.kind !== 'free') throw new Error('fixture anchor changed')
    freeAnchor.position.x += U
    expect(() => createMapDocumentV2(free)).toThrow(/anchor position/)

    const junction = cloneContent()
    junction.decks[0].junctions[0].position.y += U
    expect(() => createMapDocumentV2(junction)).toThrow(/anchor position/)

    const door = cloneContent()
    door.decks[0].routes[0].path.points[0].position.x -= U
    expect(() => createMapDocumentV2(door)).toThrow(/anchor position/)

    const port = cloneContent()
    port.decks[0].doors[1].routeIds = []
    port.decks[0].routes[0].startAnchor = {
      kind: 'roomPort',
      roomId: 'chamber',
      portId: 'port-inner',
    }
    port.decks[0].routes[0].path.points[0].position.x -= U
    expect(() => createMapDocumentV2(port)).toThrow(/anchor position/)

    const corridorPoint = cloneContent()
    const corridorAnchor = corridorPoint.decks[0].routes[4].startAnchor
    if (corridorAnchor.kind !== 'corridorPoint') throw new Error('fixture anchor changed')
    corridorAnchor.offset = 0.25
    expect(() => createMapDocumentV2(corridorPoint)).toThrow(/anchor position/)
  })

  it('skips wall-local anchor derivation for polygon room geometry', () => {
    const source = cloneContent()
    source.decks[0].routes[2].path.points[0].position.y += U
    expect(() => createMapDocumentV2(source)).not.toThrow()
  })

  it('rejects dangling layer and lock references while allowing typed valid targets', () => {
    const layer = cloneContent()
    layer.decks[0].layers[0].elements.push({ kind: 'door', id: 'missing' })
    expect(() => createMapDocumentV2(layer)).toThrow(/dangling door reference/)

    const lock = cloneContent()
    const target = lock.locks?.[0].target
    if (target?.kind !== 'entity') throw new Error('fixture target changed')
    target.entityId = 'missing'
    expect(() => createMapDocumentV2(lock)).toThrow(/dangling entity target/)
  })

  it('requires each route exactly once in its declared layer', () => {
    const missing = cloneContent()
    missing.decks[0].layers[0].elements = missing.decks[0].layers[0].elements.filter(
      element => element.kind !== 'route' || element.id !== 'route-branch'
    )
    expect(() => createMapDocumentV2(missing)).toThrow(/exactly once in its declared layer/)

    const otherLayer = cloneContent()
    otherLayer.decks[0].layers.push({
      id: 'layer-other',
      role: 'alternate',
      name: 'Alternate',
      visible: true,
      locked: false,
      opacity: 1,
      order: 1,
      elements: [{ kind: 'route', id: 'route-branch' }],
    })
    expect(() => createMapDocumentV2(otherLayer)).toThrow(/exactly once in its declared layer/)
  })

  it('validates the complete pressure exterior-hatch and interlock chain', () => {
    const document = createMapDocumentV2(documentContent())
    const pressure = document.decks[0].pressure
    expect(pressure?.exteriorHatchDoorIds).toEqual(['door-outer'])
    expect(pressure?.interlockGroups[0]).toEqual({
      id: 'interlock',
      chamberRoomId: 'chamber',
      innerDoorIds: ['door-inner'],
      outerDoorId: 'door-outer',
    })

    const outside = cloneContent()
    const outsidePressure = outside.decks[0].pressure
    if (!outsidePressure) throw new Error('fixture pressure changed')
    outsidePressure.outsideCompartmentId = 'pressure-main'
    expect(() => createMapDocumentV2(outside)).toThrow(/outside compartment/)

    const hatch = cloneContent()
    hatch.decks[0].doors[0].interlockGroupId = 'missing'
    expect(() => createMapDocumentV2(hatch)).toThrow(/Exterior hatch.*interlock chain/)

    const inner = cloneContent()
    inner.decks[0].doors[1].interlockGroupId = 'missing'
    expect(() => createMapDocumentV2(inner)).toThrow(/Inner hatch.*interlock chain/)

    const missingTopology = cloneContent()
    delete missingTopology.decks[0].pressure
    expect(() => createMapDocumentV2(missingTopology)).toThrow(
      /pressure references without pressure topology/
    )
  })

  it('allows endpoint-free bulkheads but rejects partial or identical endpoint pairs', () => {
    const source = cloneContent()
    source.decks[0].rooms[1].ports.push({
      id: 'port-bulkhead',
      side: 'north',
      offset: 0.5,
      mode: 'fixed',
      routeIds: [],
      doorId: 'door-bulkhead',
    })
    source.decks[0].doors.push({
      id: 'door-bulkhead',
      roomId: 'main-room',
      portId: 'port-bulkhead',
      semantic: ' bulkhead ',
      routeIds: [],
      pressureBoundary: true,
      pressureRole: 'bulkhead',
      exterior: false,
    })
    expect(() => createMapDocumentV2(source)).not.toThrow()

    const partial = structuredClone(source)
    partial.decks[0].doors[2].fromCompartmentId = 'pressure-main'
    expect(() => createMapDocumentV2(partial)).toThrow(/incomplete compartment chain/)

    const identical = structuredClone(source)
    identical.decks[0].doors[2].fromCompartmentId = 'pressure-main'
    identical.decks[0].doors[2].toCompartmentId = 'pressure-main'
    expect(() => createMapDocumentV2(identical)).toThrow(/incomplete compartment chain/)
  })

  it('accepts a two-sided internal airlock without an outer door', () => {
    const source = cloneContent()
    const pressure = source.decks[0].pressure
    if (!pressure) throw new Error('fixture pressure changed')
    const outer = source.decks[0].doors[0]
    outer.pressureRole = 'inner-hatch'
    outer.toCompartmentId = 'pressure-main'
    outer.exterior = false
    pressure.exteriorHatchDoorIds = []
    pressure.interlockGroups[0].innerDoorIds = ['door-inner', 'door-outer']
    delete pressure.interlockGroups[0].outerDoorId

    const document = createMapDocumentV2(source)
    expect(document.decks[0].pressure?.interlockGroups[0]).toEqual({
      id: 'interlock',
      chamberRoomId: 'chamber',
      innerDoorIds: ['door-inner', 'door-outer'],
    })
  })

  it('requires inner hatches to connect the chamber to an internal compartment', () => {
    const exterior = cloneContent()
    exterior.decks[0].doors[1].exterior = true
    expect(() => createMapDocumentV2(exterior)).toThrow(/Inner hatch.*interlock chain/)

    const outside = cloneContent()
    outside.decks[0].doors[1].toCompartmentId = 'pressure-outside'
    expect(() => createMapDocumentV2(outside)).toThrow(/invalid inner hatch chain/)
  })

  it('normalizes an existing V2 value purely and rejects unknown metadata', () => {
    const original = createMapDocumentV2(documentContent())
    const imported = structuredClone(original)
    imported.generatorVersion = ' imported-generator '

    const normalized = normalizeMapDocumentV2(imported)
    expect(normalized.generatorVersion).toBe(' imported-generator ')
    expect(imported.generatorVersion).toBe(' imported-generator ')

    const wrongSchema = { ...original, schemaVersion: 3 } as unknown as typeof original
    expect(() => normalizeMapDocumentV2(wrongSchema)).toThrow(/schema version/)
  })

  it('rejects empty extensible semantic values instead of substituting enums', () => {
    const source = cloneContent()
    source.decks[0].routes[0].kind = '   '
    expect(() => createMapDocumentV2(source)).toThrow(/Route kind must not be empty/)

    const tag = cloneContent()
    tag.decks[0].rooms[1].tags = ['   ']
    expect(() => createMapDocumentV2(tag)).toThrow(/Room tag must not be empty/)

    const intent = cloneContent()
    intent.provenance.subtype = '   '
    expect(() => createMapDocumentV2(intent)).toThrow(/Provenance subtype must not be empty/)
  })

  it('rejects surrounding whitespace in stable ids instead of changing their bytes', () => {
    const source = cloneContent()
    source.id = ' map-1 '
    expect(() => createMapDocumentV2(source)).toThrow(/surrounding whitespace/)
  })
})
