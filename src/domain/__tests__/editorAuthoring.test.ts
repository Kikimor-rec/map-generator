import { describe, expect, it } from 'vitest'

import {
  createMapDocumentV2,
  normalizedDocumentJson,
  prepareEditorTransaction,
  stableId,
  type EditorCommand,
  type MapDocumentV2,
  type MapDocumentV2Content,
} from '..'
import { createEditorStore } from '../../store/editorStore'
import {
  openCanonicalDocumentJson,
  saveCanonicalDocument,
} from '../../store/editorDocumentController'

const ids = (value: string) => stableId(value)

function authoringDocument(
  options: { architectureLocked?: boolean; routesLocked?: boolean } = {},
): MapDocumentV2 {
  const content: MapDocumentV2Content = {
    id: 'authoring-document',
    archetype: 'ship',
    provenance: { source: 'test', sourceVersion: '1', stages: [] },
    decks: [{
      id: 'deck',
      name: 'Deck',
      level: 0,
      facilityEnvelope: {
        id: 'hull',
        archetype: 'ship',
        geometry: { polygons: [{ outer: [
          { x: 0, y: 0 },
          { x: 8192, y: 0 },
          { x: 8192, y: 8192 },
          { x: 0, y: 8192 },
        ], holes: [] }] },
      },
      rooms: [
        {
          id: 'room-a', type: 'operations', name: 'A',
          geometry: { kind: 'rect', x: 1024, y: 1024, width: 1024, height: 1024 },
          ports: [], pressureCompartmentId: 'inside',
        },
        {
          id: 'room-b', type: 'engineering', name: 'B',
          geometry: { kind: 'rect', x: 5120, y: 1024, width: 1024, height: 1024 },
          ports: [], pressureCompartmentId: 'inside',
        },
        {
          id: 'room-obstacle', type: 'storage', name: 'Obstacle',
          geometry: { kind: 'rect', x: 3072, y: 2560, width: 1024, height: 1024 },
          ports: [], pressureCompartmentId: 'inside',
        },
      ],
      doors: [],
      routes: [],
      junctions: [],
      pressure: {
        version: 1,
        outsideCompartmentId: 'outside',
        externalEnvironment: 'vacuum',
        compartments: [
          { id: 'outside', label: 'Outside', kind: 'exterior', nominalState: 'vacuum', roomIds: [] },
          {
            id: 'inside', label: 'Inside', kind: 'pressurized',
            nominalState: 'pressurized', roomIds: ['room-a', 'room-b', 'room-obstacle'],
          },
        ],
        exteriorHatchDoorIds: [],
        interlockGroups: [],
      },
      layers: [
        {
          id: 'layer-architecture', role: 'architecture', name: 'Architecture',
          visible: true, locked: options.architectureLocked ?? false, opacity: 1, order: 0,
          elements: [
            { kind: 'envelope', id: 'hull' },
            { kind: 'room', id: 'room-a' },
            { kind: 'room', id: 'room-b' },
            { kind: 'room', id: 'room-obstacle' },
          ],
        },
        {
          id: 'layer-routes', role: 'routes', name: 'Routes',
          visible: true, locked: options.routesLocked ?? false, opacity: 1, order: 1, elements: [],
        },
      ],
    }],
  }
  return createMapDocumentV2(content)
}

function prepare(base: MapDocumentV2, ...commands: EditorCommand[]) {
  return prepareEditorTransaction(base, { commands })
}

function withDependentRoute(base: MapDocumentV2): MapDocumentV2 {
  const document = structuredClone(base)
  const deck = document.decks[0]
  const source = deck.routes.find(route => route.id === 'route-new')!
  const sourceStart = source.path.points[0].position
  const sourceEnd = source.path.points[1].position
  const position = {
    x: sourceStart.x + (sourceEnd.x - sourceStart.x) * 0.5,
    y: sourceStart.y + (sourceEnd.y - sourceStart.y) * 0.5,
  }
  const room = deck.rooms.find(value => value.id === 'room-obstacle')!
  const port = {
    id: ids('route-dependent:end-port'),
    side: 'north' as const,
    offset: 0.5,
    mode: 'fixed' as const,
    routeIds: [ids('route-dependent')],
  }
  ;(room as { ports: typeof room.ports }).ports = [...room.ports, port]
  ;(source as { linkedRouteIds: typeof source.linkedRouteIds }).linkedRouteIds =
    [ids('route-dependent')]
  ;(deck as { routes: typeof deck.routes }).routes = [...deck.routes, {
    id: ids('route-dependent'),
    kind: 'corridor',
    layerId: ids('layer-routes'),
    width: 128,
    clearance: 0,
    startAnchor: {
      kind: 'corridorPoint',
      corridorId: source.id,
      segmentId: source.path.segmentIds[0],
      offset: 0.5,
    },
    endAnchor: {
      kind: 'roomPort',
      roomId: room.id,
      portId: port.id,
    },
    path: {
      kind: 'orthogonal',
      points: [
        { id: ids('route-dependent:point:0'), position, locked: false },
        { id: ids('route-dependent:point:1'), position: { x: position.x, y: 2560 }, locked: false },
      ],
      segmentIds: [ids('route-dependent:segment:0')],
    },
    linkedRouteIds: [source.id],
  }]
  const architecture = deck.layers.find(layer => layer.id === 'layer-architecture')!
  ;(architecture as { elements: typeof architecture.elements }).elements = [
    ...architecture.elements,
    { kind: 'port', id: port.id },
  ]
  const routes = deck.layers.find(layer => layer.id === 'layer-routes')!
  ;(routes as { elements: typeof routes.elements }).elements = [
    ...routes.elements,
    { kind: 'route', id: ids('route-dependent') },
  ]
  return createMapDocumentV2(document)
}

const createRoute = (): EditorCommand => ({
  type: 'CreateRoute',
  deckId: ids('deck'),
  routeId: ids('route-new'),
  startRoomId: ids('room-a'),
  endRoomId: ids('room-b'),
  width: 256,
})

describe('canonical authoring commands', () => {
  it('creates rooms and doors with deterministic reciprocal ids and layer membership', () => {
    const base = authoringDocument()
    const result = prepare(
      base,
      {
        type: 'CreateRoom', deckId: ids('deck'), roomId: ids('room-new'),
        geometry: { kind: 'rect', x: 1024, y: 5120, width: 1024, height: 1024 },
        name: 'Crew', roomType: 'crew',
      },
      {
        type: 'CreateDoor', deckId: ids('deck'), doorId: ids('door-new'),
        roomId: ids('room-new'), side: 'east', offset: 0.25, semantic: 'standard',
      },
    )

    expect(result.status).toBe('ready')
    const deck = result.candidate.decks[0]
    const room = deck.rooms.find(value => value.id === 'room-new')!
    const door = deck.doors.find(value => value.id === 'door-new')!
    expect(room).toMatchObject({
      name: 'Crew', type: 'crew', exterior: false, tags: [],
      ports: [{ id: 'door-new:port', side: 'east', offset: 0.25, routeIds: [], doorId: 'door-new' }],
    })
    expect(room).not.toHaveProperty('pressureCompartmentId')
    expect(door).toEqual({
      id: ids('door-new'), roomId: ids('room-new'), portId: ids('door-new:port'),
      semantic: 'standard', routeIds: [], pressureBoundary: false, exterior: false,
    })
    expect(deck.layers[0].elements).toEqual(expect.arrayContaining([
      { kind: 'room', id: 'room-new' },
    ]))
    expect(deck.layers[1].elements).toEqual(expect.arrayContaining([
      { kind: 'port', id: 'door-new:port' },
      { kind: 'door', id: 'door-new' },
    ]))
    expect(() => createMapDocumentV2(result.candidate)).not.toThrow()
  })

  it('allows walls along envelope holes but rejects room interiors entering or enclosing them', () => {
    const base = structuredClone(authoringDocument())
    const polygon = base.decks[0].facilityEnvelope.geometry.polygons[0]
    ;(polygon as { holes: typeof polygon.holes }).holes = [[
      { x: 2048, y: 5120 }, { x: 4096, y: 5120 },
      { x: 4096, y: 6144 }, { x: 2048, y: 6144 },
    ]]
    const create = (x: number, y: number, width: number, height: number): EditorCommand => ({
      type: 'CreateRoom', deckId: ids('deck'), roomId: ids('courtyard-room'),
      geometry: { kind: 'rect', x, y, width, height }, name: 'Courtyard room', roomType: 'crew',
    })
    const created = prepare(base, create(1024, 4096, 2048, 1024))
    expect(created.status).toBe('ready')
    const resized = prepare(created.candidate, {
      type: 'ResizeRoom', deckId: ids('deck'), roomId: ids('courtyard-room'),
      geometry: { kind: 'rect', x: 1024, y: 4096, width: 1024, height: 1024 },
    })
    expect(resized.status).toBe('ready')
    for (const command of [
      create(1024, 4096, 2048, 1025), // Cross the courtyard wall by one unit.
      create(2560, 5376, 512, 512), // Wholly inside the hole.
      create(2048, 5120, 2048, 1024), // Same boundary as the hole.
      create(1024, 4096, 4096, 3072), // Enclose the hole between sample points.
    ]) {
      const rejected = prepare(base, command)
      expect(rejected).toMatchObject({ status: 'rejected', code: 'invalid-geometry' })
      expect(normalizedDocumentJson(rejected.candidate)).toBe(normalizedDocumentJson(base))
    }
  })

  it('creates, reroutes and manually edits an orthogonal route without crossing obstacles', () => {
    const base = authoringDocument()
    const created = prepare(base, createRoute())
    expect(created.status).toBe('ready')
    const route = created.candidate.decks[0].routes[0]
    expect(route.layerId).toBe('layer-routes')
    expect(route.startAnchor).toEqual({
      kind: 'roomPort', roomId: ids('room-a'), portId: ids('route-new:start-port'),
    })
    expect(route.endAnchor).toEqual({
      kind: 'roomPort', roomId: ids('room-b'), portId: ids('route-new:end-port'),
    })
    expect(route.path.points.every(point => point.id.startsWith('route-new:point:'))).toBe(true)

    const resized = prepare(created.candidate, {
      type: 'UpdateRouteWidth', deckId: ids('deck'), routeId: ids('route-new'), width: 128,
    })
    expect(resized.status).toBe('ready')
    expect(resized.candidate.decks[0].routes[0].width).toBe(128)

    const validPoints = [
      { x: 2048, y: 1536 }, { x: 2560, y: 1536 }, { x: 2560, y: 512 },
      { x: 4608, y: 512 }, { x: 4608, y: 1536 }, { x: 5120, y: 1536 },
    ]
    const edited = prepare(resized.candidate, {
      type: 'UpdateRoutePath', deckId: ids('deck'), routeId: ids('route-new'), points: validPoints,
    })
    expect(
      edited.status,
      edited.status === 'rejected' ? `${edited.code}: ${edited.message}` : undefined,
    ).toBe('ready')
    expect(edited.candidate.decks[0].routes[0].path.points.map(point => point.position))
      .toEqual(validPoints)

    const blockedPoints = [
      { x: 2048, y: 1536 }, { x: 2560, y: 1536 }, { x: 2560, y: 3072 },
      { x: 4608, y: 3072 }, { x: 4608, y: 1536 }, { x: 5120, y: 1536 },
    ]
    const blocked = prepare(edited.candidate, {
      type: 'UpdateRoutePath', deckId: ids('deck'), routeId: ids('route-new'), points: blockedPoints,
    })
    expect(blocked).toMatchObject({ status: 'rejected', candidate: edited.candidate })
  })

  it('remaps retained corridor-point attachments and restores them through undo and redo', () => {
    const created = prepare(authoringDocument(), createRoute())
    expect(created.status).toBe('ready')
    const base = withDependentRoute(created.candidate)
    const before = normalizedDocumentJson(base)
    const points = [
      { x: 2048, y: 1536 }, { x: 4096, y: 1536 }, { x: 4096, y: 512 },
      { x: 4608, y: 512 }, { x: 4608, y: 1536 }, { x: 5120, y: 1536 },
    ]
    const store = createEditorStore()
    store.getState().bootstrapDocument(base)

    expect(store.getState().executeTransaction({ commands: [{
      type: 'UpdateRoutePath', deckId: ids('deck'), routeId: ids('route-new'), points,
    }] }).status).toBe('ready')
    const edited = store.getState().document!
    const deck = edited.decks[0]
    const source = deck.routes.find(route => route.id === 'route-new')!
    const dependent = deck.routes.find(route => route.id === 'route-dependent')!
    expect(dependent.startAnchor).toMatchObject({
      kind: 'corridorPoint', corridorId: source.id,
      segmentId: source.path.segmentIds[0], offset: 0.75,
    })
    expect(dependent.path.points[0].position).toEqual({ x: 3584, y: 1536 })
    expect(source.linkedRouteIds).toEqual(['route-dependent'])
    expect(dependent.linkedRouteIds).toEqual(['route-new'])
    expect(() => createMapDocumentV2(edited)).not.toThrow()
    const after = normalizedDocumentJson(edited)

    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    expect(store.getState().redo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(after)
  })

  it('rejects displaced and ambiguous corridor-point remaps atomically', () => {
    const created = prepare(authoringDocument(), createRoute())
    expect(created.status).toBe('ready')
    const base = withDependentRoute(created.candidate)
    const displaced = [
      { x: 2048, y: 1536 }, { x: 2560, y: 1536 }, { x: 2560, y: 512 },
      { x: 4608, y: 512 }, { x: 4608, y: 1536 }, { x: 5120, y: 1536 },
    ]
    expect(prepare(base, {
      type: 'UpdateRoutePath', deckId: ids('deck'), routeId: ids('route-new'), points: displaced,
    })).toMatchObject({
      status: 'rejected', code: 'route-reconciliation-required', candidate: base,
    })

    const ambiguous = [
      { x: 2048, y: 1536 }, { x: 3584, y: 1536 }, { x: 3584, y: 512 },
      { x: 4608, y: 512 }, { x: 4608, y: 1536 }, { x: 5120, y: 1536 },
    ]
    expect(prepare(base, {
      type: 'UpdateRoutePath', deckId: ids('deck'), routeId: ids('route-new'), points: ambiguous,
    })).toMatchObject({
      status: 'rejected', code: 'route-reconciliation-required', candidate: base,
    })
  })

  it('honors dependent connection locks while remapping corridor points', () => {
    const created = prepare(authoringDocument(), createRoute())
    expect(created.status).toBe('ready')
    const dependent = withDependentRoute(created.candidate)
    const locked = createMapDocumentV2({
      ...dependent,
      locks: [{
        id: ids('dependent-connection-lock'), scope: 'connections',
        target: {
          kind: 'entity', deckId: ids('deck'), entityKind: 'route',
          entityId: ids('route-dependent'),
        },
      }],
    })
    const points = [
      { x: 2048, y: 1536 }, { x: 4096, y: 1536 }, { x: 4096, y: 512 },
      { x: 4608, y: 512 }, { x: 4608, y: 1536 }, { x: 5120, y: 1536 },
    ]
    expect(prepare(locked, {
      type: 'UpdateRoutePath', deckId: ids('deck'), routeId: ids('route-new'), points,
    })).toMatchObject({ status: 'rejected', code: 'document-locked', candidate: locked })
  })

  it('reroutes a route orthogonally when attaching an endpoint to a moved wall target', () => {
    const result = prepare(
      authoringDocument(),
      createRoute(),
      {
        type: 'CreateDoor', deckId: ids('deck'), doorId: ids('north-door'),
        roomId: ids('room-a'), side: 'north', offset: 0.5, semantic: 'standard',
      },
      {
        type: 'AttachRouteEndpoint', deckId: ids('deck'), routeId: ids('route-new'),
        endpoint: 'start',
        anchor: { kind: 'door', roomId: ids('room-a'), doorId: ids('north-door') },
      },
    )

    expect(
      result.status,
      result.status === 'rejected' ? `${result.code}: ${result.message}` : undefined,
    ).toBe('ready')
    const route = result.candidate.decks[0].routes.find(value => value.id === 'route-new')!
    expect(route.startAnchor).toEqual({
      kind: 'door', roomId: ids('room-a'), doorId: ids('north-door'),
    })
    expect(route.path.points[0].position).toEqual({ x: 1536, y: 1024 })
    expect(route.path.points.slice(1).every((point, index) => {
      const previous = route.path.points[index].position
      return previous.x === point.position.x || previous.y === point.position.y
    })).toBe(true)
    expect(() => createMapDocumentV2(result.candidate)).not.toThrow()
  })

  it('does not let a short route bypass canonical obstacle checks during endpoint attach', () => {
    const draft = structuredClone(authoringDocument())
    const deck = draft.decks[0]
    ;(deck as { structuralVoids: typeof deck.structuralVoids }).structuralVoids = [{
      id: ids('short-route-void'), kind: 'keepout', traversable: false, visibleToPlayer: true,
      geometry: { polygons: [{ outer: [
        { x: 3180, y: 4500 }, { x: 3220, y: 4500 },
        { x: 3220, y: 4700 }, { x: 3180, y: 4700 },
      ], holes: [] }] },
    }]
    ;(deck as { routes: typeof deck.routes }).routes = [{
      id: ids('short-route'), kind: 'corridor', layerId: ids('layer-routes'),
      width: 128, clearance: 0,
      startAnchor: { kind: 'free', position: { x: 3000, y: 4608 } },
      endAnchor: { kind: 'free', position: { x: 3100, y: 4608 } },
      path: {
        kind: 'orthogonal',
        points: [
          { id: ids('short-route:start'), position: { x: 3000, y: 4608 }, locked: false },
          { id: ids('short-route:end'), position: { x: 3100, y: 4608 }, locked: false },
        ],
        segmentIds: [ids('short-route:segment')],
      },
      linkedRouteIds: [],
    }]
    const routeLayer = deck.layers.find(layer => layer.id === 'layer-routes')!
    ;(routeLayer as { elements: typeof routeLayer.elements }).elements = [
      { kind: 'route', id: ids('short-route') },
    ]
    const base = createMapDocumentV2(draft)
    const result = prepare(
      base,
      {
        type: 'CreateRoom', deckId: ids('deck'), roomId: ids('short-target'),
        geometry: { kind: 'rect', x: 3300, y: 4096, width: 1024, height: 1024 },
        name: 'Short target', roomType: 'storage',
      },
      {
        type: 'CreateDoor', deckId: ids('deck'), doorId: ids('short-target-door'),
        roomId: ids('short-target'), side: 'west', offset: 0.5, semantic: 'standard',
      },
      {
        type: 'AttachRouteEndpoint', deckId: ids('deck'), routeId: ids('short-route'),
        endpoint: 'end',
        anchor: {
          kind: 'door', roomId: ids('short-target'), doorId: ids('short-target-door'),
        },
      },
    )

    if (result.status === 'ready') {
      const route = result.candidate.decks[0].routes.find(value => value.id === 'short-route')!
      const crossesVoid = route.path.points.slice(1).some((point, index) => {
        const previous = route.path.points[index].position
        if (previous.y === point.position.y) {
          return previous.y >= 4500 && previous.y <= 4700
            && Math.max(previous.x, point.position.x) >= 3180
            && Math.min(previous.x, point.position.x) <= 3220
        }
        return previous.x >= 3180 && previous.x <= 3220
          && Math.max(previous.y, point.position.y) >= 4500
          && Math.min(previous.y, point.position.y) <= 4700
      })
      expect(crossesVoid).toBe(false)
    } else {
      expect(result).toMatchObject({ status: 'rejected', code: 'route-no-path', candidate: base })
    }
  })

  it('cascades corridorPoint dependents when deleting a route or its owning room', () => {
    const created = prepare(authoringDocument(), createRoute())
    expect(created.status).toBe('ready')
    const dependent = withDependentRoute(created.candidate)

    const deletedRoute = prepare(dependent, {
      type: 'DeleteRoute', deckId: ids('deck'), routeId: ids('route-new'),
    })
    expect(deletedRoute.status).toBe('ready')
    expect(deletedRoute.candidate.decks[0].routes).toEqual([])
    expect(deletedRoute.candidate.decks[0].rooms.flatMap(room => room.ports)).toEqual([])

    const deletedRoom = prepare(dependent, {
      type: 'DeleteRoom', deckId: ids('deck'), roomId: ids('room-a'),
    })
    expect(deletedRoom.status).toBe('ready')
    expect(deletedRoom.candidate.decks[0].routes).toEqual([])
    expect(() => createMapDocumentV2(deletedRoom.candidate)).not.toThrow()
  })

  it('updates and deletes a door while preserving an attached route through its room port', () => {
    const base = authoringDocument()
    const prepared = prepare(
      base,
      createRoute(),
      {
        type: 'CreateDoor', deckId: ids('deck'), doorId: ids('door-new'), roomId: ids('room-a'),
        side: 'east', offset: 0.5, semantic: 'standard',
      },
      {
        type: 'AttachRouteEndpoint', deckId: ids('deck'), routeId: ids('route-new'), endpoint: 'start',
        anchor: { kind: 'door', roomId: ids('room-a'), doorId: ids('door-new') },
      },
      {
        type: 'UpdateDoor', deckId: ids('deck'), doorId: ids('door-new'),
        semantic: 'secure', side: 'east', offset: 0.375,
      },
    )
    expect(prepared.status).toBe('ready')
    const updatedDeck = prepared.candidate.decks[0]
    expect(updatedDeck.doors[0]).toMatchObject({ semantic: 'secure', routeIds: ['route-new'] })
    expect(updatedDeck.rooms[0].ports.find(port => port.id === 'door-new:port'))
      .toMatchObject({ offset: 0.375, routeIds: ['route-new'], doorId: 'door-new' })

    const deleted = prepare(prepared.candidate, {
      type: 'DeleteDoor', deckId: ids('deck'), doorId: ids('door-new'),
    })
    expect(deleted.status).toBe('ready')
    const deck = deleted.candidate.decks[0]
    expect(deck.doors).toEqual([])
    expect(deck.routes[0].startAnchor).toEqual({
      kind: 'roomPort', roomId: ids('room-a'), portId: ids('door-new:port'),
    })
    const retainedPort = deck.rooms[0].ports.find(port => port.id === 'door-new:port')
    expect(retainedPort).toMatchObject({ routeIds: ['route-new'] })
    expect(retainedPort).not.toHaveProperty('doorId')
  })

  it('cascades room and route deletion without dangling layer, pressure or anchor references', () => {
    const created = prepare(authoringDocument(), createRoute())
    expect(created.status).toBe('ready')
    const deletedRoom = prepare(created.candidate, {
      type: 'DeleteRoom', deckId: ids('deck'), roomId: ids('room-a'),
    })
    expect(deletedRoom.status).toBe('ready')
    const deck = deletedRoom.candidate.decks[0]
    expect(deck.rooms.some(room => room.id === 'room-a')).toBe(false)
    expect(deck.routes).toEqual([])
    expect(deck.pressure?.compartments.find(value => value.id === 'inside')?.roomIds)
      .toEqual(['room-b', 'room-obstacle'])
    expect(deck.layers.flatMap(layer => layer.elements).some(value =>
      value.id === 'room-a' || value.id === 'route-new'
    )).toBe(false)
    expect(() => createMapDocumentV2(deletedRoom.candidate)).not.toThrow()

    const recreated = prepare(authoringDocument(), createRoute())
    const deletedRoute = prepare(recreated.candidate, {
      type: 'DeleteRoute', deckId: ids('deck'), routeId: ids('route-new'),
    })
    expect(deletedRoute.status).toBe('ready')
    expect(deletedRoute.candidate.decks[0].routes).toEqual([])
    expect(deletedRoute.candidate.decks[0].rooms.flatMap(room => room.ports)).toEqual([])
  })

  it('enforces hull containment and non-overlap for create, move and resize', () => {
    const base = authoringDocument()
    expect(prepare(base, {
      type: 'CreateRoom', deckId: ids('deck'), roomId: ids('overlap'),
      geometry: { kind: 'rect', x: 1536, y: 1536, width: 1024, height: 1024 },
      name: 'Overlap', roomType: 'storage',
    })).toMatchObject({ status: 'rejected', code: 'invalid-geometry', candidate: base })
    expect(prepare(base, {
      type: 'MoveRoom', deckId: ids('deck'), roomId: ids('room-a'), delta: { x: -2048, y: 0 },
    })).toMatchObject({ status: 'rejected', code: 'invalid-geometry', candidate: base })
    expect(prepare(base, {
      type: 'MoveRoom', deckId: ids('deck'), roomId: ids('room-a'), delta: { x: 4096, y: 0 },
    })).toMatchObject({ status: 'rejected', code: 'invalid-geometry', candidate: base })
    expect(prepare(base, {
      type: 'ResizeRoom', deckId: ids('deck'), roomId: ids('room-a'),
      geometry: { kind: 'rect', x: 1024, y: 1024, width: 4608, height: 1024 },
    })).toMatchObject({ status: 'rejected', code: 'invalid-geometry', candidate: base })
    expect(prepare(base, {
      type: 'MoveRoom', deckId: ids('deck'), roomId: ids('room-a'), delta: { x: 0, y: 1024 },
    }).status).toBe('ready')

    const holed = structuredClone(base)
    ;(holed.decks[0].facilityEnvelope.geometry.polygons[0] as {
      holes: readonly (readonly { x: number; y: number }[])[]
    }).holes = [[
      { x: 1800, y: 5600 }, { x: 1900, y: 5600 },
      { x: 1900, y: 5700 }, { x: 1800, y: 5700 },
    ]]
    expect(prepare(createMapDocumentV2(holed), {
      type: 'CreateRoom', deckId: ids('deck'), roomId: ids('around-hole'),
      geometry: { kind: 'rect', x: 1024, y: 5120, width: 2048, height: 2048 },
      name: 'Around hole', roomType: 'storage',
    })).toMatchObject({ status: 'rejected', code: 'invalid-geometry' })
  })

  it('rejects hull, duplicate-id and preferred-layer lock violations atomically', () => {
    const base = authoringDocument()
    const outside = prepare(base, {
      type: 'CreateRoom', deckId: ids('deck'), roomId: ids('outside'),
      geometry: { kind: 'rect', x: 7800, y: 7800, width: 1024, height: 1024 },
      name: 'Outside', roomType: 'storage',
    })
    expect(outside).toMatchObject({ status: 'rejected', candidate: base })
    const duplicate = prepare(base, {
      type: 'CreateRoom', deckId: ids('deck'), roomId: ids('room-a'),
      geometry: { kind: 'rect', x: 4096, y: 5120, width: 512, height: 512 },
      name: 'Duplicate', roomType: 'storage',
    })
    expect(duplicate).toMatchObject({ status: 'rejected', candidate: base })
    const locked = authoringDocument({ architectureLocked: true })
    expect(prepare(locked, {
      type: 'CreateDoor', deckId: ids('deck'), doorId: ids('locked-door'),
      roomId: ids('room-a'), side: 'north', offset: 0.5, semantic: 'standard',
    })).toMatchObject({ status: 'rejected', code: 'layer-locked', candidate: locked })
  })

  it('does not remove a detached derived port through a locked layer', () => {
    const created = prepare(authoringDocument(), createRoute())
    expect(created.status).toBe('ready')
    const detached = prepare(created.candidate, {
      type: 'DetachRouteEndpoint', deckId: ids('deck'), routeId: ids('route-new'), endpoint: 'start',
    })
    expect(detached.status).toBe('ready')
    const protectedDocument = structuredClone(detached.candidate)
    ;(protectedDocument.decks[0] as {
      layers: typeof protectedDocument.decks[0]['layers']
    }).layers = [...protectedDocument.decks[0].layers, {
      id: ids('layer-protected-port'), role: 'protected', name: 'Protected port',
      visible: true, locked: true, opacity: 1, order: 2,
      elements: [{ kind: 'port', id: ids('route-new:start-port') }],
    }]
    const locked = createMapDocumentV2(protectedDocument)
    expect(prepare(locked, {
      type: 'DeleteRoute', deckId: ids('deck'), routeId: ids('route-new'),
    })).toMatchObject({ status: 'rejected', code: 'layer-locked', candidate: locked })
  })

  it('treats entity-locked routes as obstacles during automatic routing', () => {
    const value = structuredClone(authoringDocument())
    const deck = value.decks[0]
    ;(deck as { routes: typeof deck.routes }).routes = [{
      id: ids('locked-crossing-route'), kind: 'corridor', layerId: ids('layer-routes'),
      width: 256, clearance: 0,
      startAnchor: { kind: 'free', position: { x: 3584, y: 0 } },
      endAnchor: { kind: 'free', position: { x: 3584, y: 8192 } },
      path: {
        kind: 'orthogonal',
        points: [
          { id: ids('locked-crossing:start'), position: { x: 3584, y: 0 }, locked: false },
          { id: ids('locked-crossing:end'), position: { x: 3584, y: 8192 }, locked: false },
        ],
        segmentIds: [ids('locked-crossing:segment')],
      },
      linkedRouteIds: [],
    }]
    const layer = deck.layers.find(candidate => candidate.id === 'layer-routes')!
    ;(layer as { elements: typeof layer.elements }).elements = [
      ...layer.elements,
      { kind: 'route', id: ids('locked-crossing-route') },
    ]
    ;(value as { locks: typeof value.locks }).locks = [{
      id: ids('locked-crossing-geometry'),
      scope: 'geometry',
      target: {
        kind: 'entity', deckId: ids('deck'), entityKind: 'route',
        entityId: ids('locked-crossing-route'),
      },
    }]
    const locked = createMapDocumentV2(value)
    expect(prepare(locked, createRoute())).toMatchObject({
      status: 'rejected', candidate: locked,
    })
  })

  it('preserves the order and identity of locked waypoints during manual path edits', () => {
    const created = prepare(authoringDocument(), createRoute())
    expect(created.status).toBe('ready')
    const points = [
      { x: 2048, y: 1536 }, { x: 2560, y: 1536 }, { x: 2560, y: 512 },
      { x: 4608, y: 512 }, { x: 4608, y: 1536 }, { x: 5120, y: 1536 },
    ]
    const edited = prepare(created.candidate, {
      type: 'UpdateRoutePath', deckId: ids('deck'), routeId: ids('route-new'), points,
    })
    expect(edited.status).toBe('ready')
    const locked = structuredClone(edited.candidate)
    const route = locked.decks[0].routes[0]
    ;(route.path.points[1] as { locked: boolean }).locked = true
    ;(route.path.points[2] as { locked: boolean }).locked = true
    const normalized = createMapDocumentV2(locked)
    const reordered = [
      { x: 2048, y: 1536 }, { x: 2304, y: 1536 }, { x: 2304, y: 512 },
      { x: 2560, y: 512 }, { x: 2560, y: 1536 },
      { x: 4608, y: 1536 }, { x: 5120, y: 1536 },
    ]
    expect(prepare(normalized, {
      type: 'UpdateRoutePath', deckId: ids('deck'), routeId: ids('route-new'),
      points: reordered,
    })).toMatchObject({ status: 'rejected', code: 'path-point-locked', candidate: normalized })
  })

  it('preserves locked point identity when an unlocked point shares its coordinate', () => {
    const created = prepare(authoringDocument(), createRoute())
    expect(created.status).toBe('ready')
    const ambiguous = structuredClone(created.candidate)
    const route = ambiguous.decks[0].routes[0]
    ;(route as { path: typeof route.path }).path = {
      kind: 'orthogonal',
      points: [
        { id: ids('loop-p0'), position: { x: 2048, y: 1536 }, locked: false },
        { id: ids('loop-p1-unlocked'), position: { x: 2560, y: 1536 }, locked: false },
        { id: ids('loop-p2'), position: { x: 2560, y: 512 }, locked: false },
        { id: ids('loop-p3'), position: { x: 3072, y: 512 }, locked: false },
        { id: ids('loop-p4'), position: { x: 3072, y: 1536 }, locked: false },
        { id: ids('loop-p5-locked'), position: { x: 2560, y: 1536 }, locked: true },
        { id: ids('loop-p6'), position: { x: 4608, y: 1536 }, locked: false },
        { id: ids('loop-p7'), position: { x: 5120, y: 1536 }, locked: false },
      ],
      segmentIds: Array.from({ length: 7 }, (_value, index) => ids(`loop-s${index}`)),
    }
    const normalized = createMapDocumentV2(ambiguous)
    const result = prepare(normalized, {
      type: 'UpdateRoutePath',
      deckId: ids('deck'),
      routeId: ids('route-new'),
      points: [
        { x: 2048, y: 1536 },
        { x: 2560, y: 1536 },
        { x: 5120, y: 1536 },
      ],
    })
    expect(result.status).toBe('ready')
    const point = result.candidate.decks[0].routes[0].path.points[1]
    expect(point).toMatchObject({ id: 'loop-p5-locked', locked: true })
  })

  it('applies document, entity and target-layer locks to authoring mutations', () => {
    const documentLocked = createMapDocumentV2({
      ...authoringDocument(),
      locks: [{ id: 'document-geometry', scope: 'geometry', target: { kind: 'document' } }],
    })
    expect(prepare(documentLocked, {
      type: 'CreateRoom', deckId: ids('deck'), roomId: ids('locked-room'),
      geometry: { kind: 'rect', x: 1024, y: 5120, width: 512, height: 512 },
      name: 'Locked', roomType: 'storage',
    })).toMatchObject({ status: 'rejected', code: 'document-locked', candidate: documentLocked })

    const doorCreated = prepare(authoringDocument(), {
      type: 'CreateDoor', deckId: ids('deck'), doorId: ids('geometry-locked-door'),
      roomId: ids('room-a'), side: 'north', offset: 0.5, semantic: 'standard',
    })
    expect(doorCreated.status).toBe('ready')
    const doorGeometryLocked = createMapDocumentV2({
      ...doorCreated.candidate,
      locks: [{ id: 'door-geometry', scope: 'geometry', target: { kind: 'document' } }],
    })
    expect(prepare(doorGeometryLocked, {
      type: 'DeleteDoor', deckId: ids('deck'), doorId: ids('geometry-locked-door'),
    })).toMatchObject({
      status: 'rejected', code: 'document-locked', candidate: doorGeometryLocked,
    })

    const routesLocked = authoringDocument({ routesLocked: true })
    expect(prepare(routesLocked, createRoute())).toMatchObject({
      status: 'rejected', code: 'layer-locked', candidate: routesLocked,
    })

    const created = prepare(authoringDocument(), createRoute())
    expect(created.status).toBe('ready')
    const routeLocked = createMapDocumentV2({
      ...created.candidate,
      locks: [{
        id: 'route-lock', scope: 'routes',
        target: { kind: 'entity', deckId: 'deck', entityKind: 'route', entityId: 'route-new' },
      }],
    })
    expect(prepare(routeLocked, {
      type: 'UpdateRouteWidth', deckId: ids('deck'), routeId: ids('route-new'), width: 128,
    })).toMatchObject({ status: 'rejected', code: 'document-locked', candidate: routeLocked })
  })

  it('round-trips authored entities and restores exact undo/redo fingerprints', () => {
    const base = authoringDocument()
    const store = createEditorStore()
    store.getState().bootstrapDocument(base)
    expect(store.getState().executeTransaction({ commands: [createRoute()] }).status).toBe('ready')
    const saved = saveCanonicalDocument(store)
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(normalizedDocumentJson(base))
    expect(store.getState().redo()).toBe(true)
    expect(saveCanonicalDocument(store)).toBe(saved)
    const reopened = createEditorStore()
    expect(openCanonicalDocumentJson(reopened, saved).ok).toBe(true)
    expect(saveCanonicalDocument(reopened)).toBe(saved)
  })
})
