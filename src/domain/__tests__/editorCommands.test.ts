import { describe, expect, it } from 'vitest'
import {
  createCanonicalRoutingGeometryCache,
  createMapDocumentV2,
  getRoomPortPosition,
  normalizedDocumentHash,
  normalizedDocumentJson,
  prepareEditorTransaction,
  stableId,
  type EditorCommand,
  type MapDocumentV2,
  type MapDocumentV2Content,
} from '..'
import {
  createRouteSegmentTraversabilityPredicate,
  type RoutePortal,
} from '../canonicalRouteRouter'
import {
  canonicalRectangle,
  createDirectRerouteFixture,
  createPinnedStructuralVoidRerouteFixture,
} from '../../testing/canonicalRoutingFixtures'

const U = 512

const rectangle = {
  polygons: [
    {
      outer: [
        { x: -2048, y: -2048 },
        { x: 2048, y: -2048 },
        { x: 2048, y: 2048 },
        { x: -2048, y: 2048 },
      ],
      holes: [],
    },
  ],
}

function content(
  options: {
    layerLocked?: boolean
    locks?: MapDocumentV2Content['locks']
    attachedPolygon?: boolean
    lockedPoints?: readonly string[]
  } = {}
) {
  return {
    id: 'document',
    archetype: 'ship' as const,
    provenance: { source: 'test', sourceVersion: '1', stages: [] },
    locks: options.locks,
    decks: [
      {
        id: 'deck',
        name: 'Deck',
        level: 0,
        facilityEnvelope: { id: 'hull', archetype: 'ship' as const, geometry: rectangle },
        rooms: [
          {
            id: 'room',
            type: 'operations',
            name: 'Operations',
            geometry: { kind: 'rect' as const, x: 0, y: 0, width: 10, height: 10 },
            pressureCompartmentId: 'inside',
            ports: [
              {
                id: 'port',
                side: 'east' as const,
                offset: 0.5,
                mode: 'fixed' as const,
                routeIds: ['route-room'],
                doorId: 'door',
              },
            ],
          },
          {
            id: 'polygon-room',
            type: 'storage',
            name: 'Polygon',
            geometry: {
              kind: 'polygon' as const,
              geometry: {
                polygons: [
                  {
                    outer: [
                      { x: 50, y: 50 },
                      { x: 60, y: 50 },
                      { x: 55, y: 60 },
                    ],
                    holes: [],
                  },
                ],
              },
            },
            ports: options.attachedPolygon
              ? [
                  {
                    id: 'polygon-port',
                    side: 'west' as const,
                    offset: 0.5,
                    mode: 'fixed' as const,
                    routeIds: ['route-free'],
                  },
                ]
              : [],
          },
        ],
        doors: [
          {
            id: 'door',
            roomId: 'room',
            portId: 'port',
            semantic: 'pressure bulkhead',
            routeIds: ['route-room'],
            pressureBoundary: true,
            pressureRole: 'bulkhead' as const,
            fromCompartmentId: 'inside',
            toCompartmentId: 'outside',
            exterior: false,
          },
        ],
        routes: [
          {
            id: 'route-room',
            kind: 'corridor',
            layerId: 'routes-layer',
            width: 1,
            clearance: 0,
            startAnchor: { kind: 'door' as const, roomId: 'room', doorId: 'door' },
            endAnchor: { kind: 'free' as const, position: { x: 30, y: 5 } },
            path: {
              kind: 'orthogonal' as const,
              points: [
                {
                  id: 'room-a',
                  position: { x: 10, y: 5 },
                  locked: options.lockedPoints?.includes('room-a') ?? false,
                },
                { id: 'room-b', position: { x: 30, y: 5 }, locked: false },
              ],
              segmentIds: ['room-segment'],
            },
            linkedRouteIds: [],
          },
          {
            id: 'route-free',
            kind: 'corridor',
            layerId: 'routes-layer',
            width: 1,
            clearance: 0,
            startAnchor: options.attachedPolygon
              ? {
                  kind: 'roomPort' as const,
                  roomId: 'polygon-room',
                  portId: 'polygon-port',
                }
              : { kind: 'free' as const, position: { x: 10, y: 5 } },
            endAnchor: { kind: 'free' as const, position: { x: 20, y: 5 } },
            path: {
              kind: 'orthogonal' as const,
              points: [
                { id: 'free-a', position: { x: 10, y: 5 }, locked: false },
                { id: 'free-b', position: { x: 20, y: 5 }, locked: false },
              ],
              segmentIds: ['free-segment'],
            },
            linkedRouteIds: [],
          },
          {
            id: 'route-source',
            kind: 'corridor',
            layerId: 'routes-layer',
            width: 1,
            clearance: 0,
            startAnchor: { kind: 'free' as const, position: { x: 0, y: 30 } },
            endAnchor: { kind: 'free' as const, position: { x: 40, y: 30 } },
            path: {
              kind: 'orthogonal' as const,
              points: [
                {
                  id: 'source-a',
                  position: { x: 0, y: 30 },
                  locked: options.lockedPoints?.includes('source-a') ?? false,
                },
                { id: 'source-b', position: { x: 40, y: 30 }, locked: false },
              ],
              segmentIds: ['source-segment'],
            },
            linkedRouteIds: [],
          },
          {
            id: 'route-branch',
            kind: 'corridor',
            layerId: 'routes-layer',
            width: 1,
            clearance: 0,
            startAnchor: { kind: 'free' as const, position: { x: 0, y: 30 } },
            endAnchor: { kind: 'free' as const, position: { x: 20, y: 30 } },
            path: {
              kind: 'orthogonal' as const,
              points: [
                {
                  id: 'branch-a',
                  position: { x: 0, y: 30 },
                  locked: options.lockedPoints?.includes('branch-a') ?? false,
                },
                { id: 'branch-b', position: { x: 20, y: 30 }, locked: false },
              ],
              segmentIds: ['branch-segment'],
            },
            linkedRouteIds: ['route-leaf'],
          },
          {
            id: 'route-leaf',
            kind: 'corridor',
            layerId: 'routes-layer',
            width: 1,
            clearance: 0,
            startAnchor: {
              kind: 'corridorPoint' as const,
              corridorId: 'route-branch',
              segmentId: 'branch-segment',
              offset: 0.5,
            },
            endAnchor: { kind: 'free' as const, position: { x: 30, y: 30 } },
            path: {
              kind: 'orthogonal' as const,
              points: [
                {
                  id: 'leaf-a',
                  position: { x: 10, y: 30 },
                  locked: options.lockedPoints?.includes('leaf-a') ?? false,
                },
                { id: 'leaf-b', position: { x: 30, y: 30 }, locked: false },
              ],
              segmentIds: ['leaf-segment'],
            },
            linkedRouteIds: ['route-branch'],
          },
          {
            id: 'route-junction',
            kind: 'corridor',
            layerId: 'routes-layer',
            width: 1,
            clearance: 0,
            startAnchor: { kind: 'free' as const, position: { x: 20, y: 20 } },
            endAnchor: { kind: 'free' as const, position: { x: 40, y: 20 } },
            path: {
              kind: 'orthogonal' as const,
              points: [
                { id: 'junction-a', position: { x: 20, y: 20 }, locked: false },
                { id: 'junction-b', position: { x: 40, y: 20 }, locked: false },
              ],
              segmentIds: ['junction-segment'],
            },
            linkedRouteIds: [],
          },
        ],
        junctions: [
          { id: 'junction', kind: 'T' as const, position: { x: 20, y: 20 }, routeIds: [] },
          { id: 'junction-shift', kind: 'T' as const, position: { x: -10, y: 30 }, routeIds: [] },
        ],
        pressure: {
          version: 1 as const,
          outsideCompartmentId: 'outside',
          externalEnvironment: 'vacuum' as const,
          compartments: [
            {
              id: 'outside',
              label: 'Outside',
              kind: 'exterior' as const,
              nominalState: 'vacuum' as const,
              roomIds: [],
            },
            {
              id: 'inside',
              label: 'Inside',
              kind: 'pressurized' as const,
              nominalState: 'pressurized' as const,
              roomIds: ['room'],
            },
          ],
          exteriorHatchDoorIds: [],
          interlockGroups: [],
        },
        layers: [
          {
            id: 'routes-layer',
            role: 'routes',
            name: 'Routes',
            visible: true,
            locked: options.layerLocked ?? false,
            opacity: 1,
            order: 0,
            elements: [
              'route-room',
              'route-free',
              'route-source',
              'route-branch',
              'route-leaf',
              'route-junction',
            ].map(id => ({ kind: 'route' as const, id })),
          },
        ],
      },
    ],
  } satisfies MapDocumentV2Content
}

const document = (options?: Parameters<typeof content>[0]) => createMapDocumentV2(content(options))
const legacySmallDocument = () => {
  const value = content()
  value.decks[0].facilityEnvelope.geometry = {
    polygons: [{
      outer: [
        { x: -100, y: -100 },
        { x: 100, y: -100 },
        { x: 100, y: 100 },
        { x: -100, y: 100 },
      ],
      holes: [],
    }],
  }
  return createMapDocumentV2(value)
}
const narrowLongDocument = () => {
  const value = content()
  value.decks[0].facilityEnvelope.geometry = {
    polygons: [{
      outer: [
        { x: -100, y: -1000 },
        { x: 100, y: -1000 },
        { x: 100, y: 1000 },
        { x: -100, y: 1000 },
      ],
      holes: [],
    }],
  }
  return createMapDocumentV2(value)
}
const dependentRoomTransformDocument = () => {
  const value = structuredClone(createDirectRerouteFixture())
  const deck = value.decks[0]
  ;(deck as { doors: typeof deck.doors }).doors = [{
    id: ids('door-left'),
    roomId: ids('room-left'),
    portId: ids('port-left-east'),
    semantic: 'standard door',
    routeIds: [ids('route-direct')],
    pressureBoundary: false,
    exterior: false,
  }]
  const room = deck.rooms.find(candidate => candidate.id === 'room-left')!
  const port = room.ports.find(candidate => candidate.id === 'port-left-east')!
  ;(port as { doorId: ReturnType<typeof ids> }).doorId = ids('door-left')
  const route = deck.routes.find(candidate => candidate.id === 'route-direct')!
  ;(route as { startAnchor: typeof route.startAnchor }).startAnchor = {
    kind: 'door', roomId: ids('room-left'), doorId: ids('door-left'),
  }
  return value
}
const ids = (value: string) => stableId(value)

function ready(base: MapDocumentV2, command: EditorCommand) {
  const result = prepareEditorTransaction(base, { commands: [command] })
  if (result.status !== 'ready') throw new Error(result.message)
  return result.candidate
}

function attachBranch(base: MapDocumentV2) {
  return ready(base, {
    type: 'AttachRouteEndpoint',
    deckId: ids('deck'),
    routeId: ids('route-branch'),
    endpoint: 'start',
    anchor: {
      kind: 'corridorPoint',
      corridorId: ids('route-source'),
      segmentId: ids('source-segment'),
      offset: 0,
    },
  })
}

function routePortal(document: MapDocumentV2, endpoint: 'start' | 'end'): RoutePortal | undefined {
  const deck = document.decks[0]
  const route = deck.routes.find(candidate => candidate.id === 'route-direct')!
  const anchor = endpoint === 'start' ? route.startAnchor : route.endAnchor
  if (anchor.kind !== 'roomPort') return undefined
  const room = deck.rooms.find(candidate => candidate.id === anchor.roomId)!
  if (room.geometry.kind !== 'rect') throw new Error('Fixture room must be rectangular')
  const port = room.ports.find(candidate => candidate.id === anchor.portId)!
  return {
    roomId: room.id,
    terminal: getRoomPortPosition(room.geometry, port),
    wallSide: port.side,
  }
}

function expectDirectRouteTraversable(document: MapDocumentV2): void {
  const deck = document.decks[0]
  const route = deck.routes.find(candidate => candidate.id === 'route-direct')!
  const geometry = createCanonicalRoutingGeometryCache().get(
    normalizedDocumentHash(document),
    deck,
  )
  const input = {
    geometry,
    route,
    deckRoutes: deck.routes,
    deckLayers: deck.layers,
    documentLocks: document.locks,
  }
  const base = createRouteSegmentTraversabilityPredicate(input)
  const startPortal = routePortal(document, 'start')
  const endPortal = routePortal(document, 'end')
  const start = startPortal === undefined
    ? base
    : createRouteSegmentTraversabilityPredicate({ ...input, portal: startPortal })
  const end = endPortal === undefined
    ? base
    : createRouteSegmentTraversabilityPredicate({ ...input, portal: endPortal })

  for (let index = 1; index < route.path.points.length; index += 1) {
    const previous = route.path.points[index - 1].position
    const point = route.path.points[index].position
    expect(base(previous, point) || start(previous, point) || end(point, previous)).toBe(true)
  }
}

describe('prepareEditorTransaction', () => {
  it('normalizes applied documents and suppresses normalized JSON no-ops', () => {
    const base = document()
    const supplied = structuredClone(base)
    supplied.decks[0].facilityEnvelope.geometry.polygons[0].outer.push({ x: -2048, y: -2048 })

    const result = prepareEditorTransaction(base, {
      commands: [{ type: 'ApplyGeneratedMap', document: supplied }],
    })

    expect(result.status).toBe('noop')
    expect(result.candidate).toBe(base)
    expect(result.baseHash).toBe(result.nextHash)
  })

  it('moves unattached polygon rooms without mutating the base', () => {
    const base = document()
    const polygonMoved = ready(base, {
      type: 'MoveRoom',
      deckId: ids('deck'),
      roomId: ids('polygon-room'),
      delta: { x: 3, y: 4 },
    })

    expect(base.decks[0].rooms[0].geometry).toMatchObject({ x: 0, y: 0 })
    const polygonGeometry = polygonMoved.decks[0].rooms[1].geometry
    expect(polygonGeometry.kind).toBe('polygon')
    if (polygonGeometry.kind === 'polygon') {
      expect(polygonGeometry.geometry.polygons[0].outer[0]).toEqual({ x: 53, y: 54 })
    }
  })

  it('resizes rect rooms while preserving wall-local doors and pressure metadata', () => {
    const base = dependentRoomTransformDocument()
    const candidate = ready(base, {
      type: 'ResizeRoom',
      deckId: ids('deck-main'),
      roomId: ids('room-left'),
      geometry: { kind: 'rect', x: 2 * U, y: 4 * U, width: 2 * U, height: 4 * U },
    })

    expect(candidate.decks[0].rooms[0].ports).toEqual(base.decks[0].rooms[0].ports)
    expect(candidate.decks[0].doors).toEqual(base.decks[0].doors)
    expect(candidate.decks[0].pressure).toEqual(base.decks[0].pressure)
    expect(candidate.decks[0].routes[0].path.points[0].position).toEqual({ x: 4 * U, y: 6 * U })
  })

  it.each([
    [
      'move',
      {
        type: 'MoveRoom',
        deckId: ids('deck'),
        roomId: ids('room'),
        delta: { x: 5, y: 0 },
      },
      { kind: 'rect', x: 5, y: 0, width: 10, height: 10 },
    ],
    [
      'resize',
      {
        type: 'ResizeRoom',
        deckId: ids('deck'),
        roomId: ids('room'),
        geometry: { kind: 'rect', x: 0, y: 0, width: 15, height: 10 },
      },
      { kind: 'rect', x: 0, y: 0, width: 15, height: 10 },
    ],
  ] as const)('preserves Phase 3 endpoint reconciliation for a legacy small room %s', (
    _, command, geometry,
  ) => {
    const base = legacySmallDocument()
    const baseJson = normalizedDocumentJson(base)

    const result = prepareEditorTransaction(base, { commands: [command] })

    expect(result.status).toBe('ready')
    if (result.status !== 'ready') throw new Error(result.message)
    expect(result.candidate.decks[0].rooms[0].geometry).toEqual(geometry)
    expect(result.candidate.decks[0].routes[0].path.points[0].position).toEqual({ x: 15, y: 5 })
    expect(result.candidate.decks[0].routes[0].path.points).toHaveLength(2)
    expect(normalizedDocumentJson(base)).toBe(baseJson)
  })

  it('does not infer legacy fallback from a canonical-scale baseline obstacle', () => {
    const base = createDirectRerouteFixture({
      structuralVoids: [{
        id: ids('void-barrier'),
        kind: 'keepout',
        geometry: canonicalRectangle(8 * U, 0, 9 * U, 12 * U),
        traversable: false,
        visibleToPlayer: true,
      }],
    })
    const baseJson = normalizedDocumentJson(base)
    const baseHash = normalizedDocumentHash(base)

    const result = prepareEditorTransaction(base, {
      commands: [{
        type: 'MoveRoom',
        deckId: ids('deck-main'),
        roomId: ids('room-left'),
        delta: { x: 0, y: U },
      }],
    })

    expect(result).toMatchObject({
      status: 'rejected',
      code: 'route-no-path',
      context: {
        deckId: 'deck-main',
        routeId: 'route-direct',
        span: { start: { x: 4 * U, y: 6 * U }, end: { x: 12 * U, y: 5 * U } },
        reason: 'obstacle',
        blockerEntityIds: [],
        repairHints: ['cancel', 'move-room'],
      },
      baseHash,
      nextHash: baseHash,
      candidate: base,
    })
    expect(normalizedDocumentJson(result.candidate)).toBe(baseJson)
  })

  it('does not fallback when either envelope axis can contain a lattice edge', () => {
    const base = narrowLongDocument()
    const baseHash = normalizedDocumentHash(base)

    const result = prepareEditorTransaction(base, {
      commands: [{
        type: 'MoveRoom',
        deckId: ids('deck'),
        roomId: ids('room'),
        delta: { x: 5, y: 0 },
      }],
    })

    expect(result).toMatchObject({
      status: 'rejected',
      code: 'route-no-path',
      context: {
        deckId: 'deck',
        reason: 'blocked-stub',
        repairHints: ['cancel', 'move-room'],
      },
      baseHash,
      nextHash: baseHash,
      candidate: base,
    })
  })

  it.each([
    [
      'move',
      {
        type: 'MoveRoom',
        deckId: ids('deck-main'),
        roomId: ids('room-left'),
        delta: { x: 0, y: U },
      },
      { kind: 'rect', x: 2 * U, y: 4 * U, width: 2 * U, height: 4 * U },
    ],
    [
      'resize',
      {
        type: 'ResizeRoom',
        deckId: ids('deck-main'),
        roomId: ids('room-left'),
        geometry: { kind: 'rect', x: 2 * U, y: 4 * U, width: 2 * U, height: 4 * U },
      },
      { kind: 'rect', x: 2 * U, y: 4 * U, width: 2 * U, height: 4 * U },
    ],
  ] as const)('atomically reroutes an eligible room %s with new bends', (_, command, geometry) => {
    const base = createDirectRerouteFixture({ internalLockedPoint: true })
    const baseJson = normalizedDocumentJson(base)
    const baseHash = normalizedDocumentHash(base)
    const lockedBefore = base.decks[0].routes[0].path.points.find(point => point.locked)!
    const unrelatedJson = JSON.stringify(
      base.decks[0].routes.find(route => route.id === 'route-unrelated'),
    )

    const result = prepareEditorTransaction(base, { commands: [command] })

    if (result.status !== 'ready') throw new Error(result.message)
    expect(result.status).toBe('ready')
    const deck = result.candidate.decks[0]
    const route = deck.routes.find(candidate => candidate.id === 'route-direct')!
    const lockedAfter = route.path.points.find(point => point.id === lockedBefore.id)!
    expect(deck.rooms.find(room => room.id === 'room-left')!.geometry).toEqual(geometry)
    expect(route.path.points.length).toBeGreaterThan(2)
    expect(route.path.points[0].position).not.toEqual(base.decks[0].routes[0].path.points[0].position)
    expect(JSON.stringify(lockedAfter)).toBe(JSON.stringify(lockedBefore))
    expectDirectRouteTraversable(result.candidate)
    expect(JSON.stringify(deck.routes.find(candidate => candidate.id === 'route-unrelated')))
      .toBe(unrelatedJson)
    expect(normalizedDocumentJson(base)).toBe(baseJson)
    expect(result.baseHash).toBe(baseHash)
    expect(result.nextHash).toBe(normalizedDocumentHash(result.candidate))
  })

  it('returns typed no-path context without exposing partial room or route changes', () => {
    const base = createPinnedStructuralVoidRerouteFixture()
    const baseJson = normalizedDocumentJson(base)
    const baseHash = normalizedDocumentHash(base)

    const result = prepareEditorTransaction(base, {
      commands: [{
        type: 'MoveRoom',
        deckId: ids('deck-main'),
        roomId: ids('room-moving'),
        delta: { x: 0, y: 2048 },
      }],
    })

    expect(result).toEqual({
      status: 'rejected',
      code: 'route-no-path',
      context: {
        deckId: 'deck-main',
        routeId: 'route-direct',
        span: { start: { x: 3072, y: 5120 }, end: { x: 5120, y: 3072 } },
        reason: 'structural-void',
        blockerEntityIds: ['void-stub'],
        repairHints: ['cancel', 'move-room'],
      },
      message: 'No canonical path for route route-direct: structural-void',
      commandIndex: 0,
      baseHash,
      nextHash: baseHash,
      candidate: base,
    })
    expect(result.candidate).toBe(base)
    expect(normalizedDocumentJson(result.candidate)).toBe(baseJson)
  })

  it.each([
    [
      'corridor-point topology',
      createDirectRerouteFixture({ corridorPointTopology: 'outgoing' }),
      { type: 'MoveRoom', deckId: ids('deck-main'), roomId: ids('room-left'), delta: { x: 0, y: U } },
      'route-reconciliation-required',
      'Route route-direct requires corridor-point reconciliation',
    ],
    [
      'route lock',
      createDirectRerouteFixture({ mutationLockTarget: 'route-direct' }),
      { type: 'MoveRoom', deckId: ids('deck-main'), roomId: ids('room-left'), delta: { x: 0, y: U } },
      'document-locked',
      'Entity is locked',
    ],
    [
      'fractional anchor',
      createDirectRerouteFixture(),
      {
        type: 'ResizeRoom',
        deckId: ids('deck-main'),
        roomId: ids('room-left'),
        geometry: { kind: 'rect', x: 3 * U, y: 3 * U, width: 2 * U, height: 2049 },
      },
      'route-reconciliation-required',
      'Route route-direct has an unsupported non-integer canonical anchor',
    ],
  ] as const)('preserves atomic router rejection for %s', (_, base, command, code, message) => {
    const baseJson = normalizedDocumentJson(base)
    const baseHash = normalizedDocumentHash(base)

    const result = prepareEditorTransaction(base, { commands: [command] })

    expect(result).toMatchObject({
      status: 'rejected', code, message, baseHash, nextHash: baseHash, candidate: base,
    })
    expect('context' in result).toBe(false)
    expect(normalizedDocumentJson(result.candidate)).toBe(baseJson)
  })

  it('rejects attached polygon movement and resize of polygon rooms', () => {
    const base = document()
    const attached = document({ attachedPolygon: true })
    const move = prepareEditorTransaction(attached, {
      commands: [
        {
          type: 'MoveRoom',
          deckId: ids('deck'),
          roomId: ids('polygon-room'),
          delta: { x: 1, y: 0 },
        },
      ],
    })
    const resize = prepareEditorTransaction(base, {
      commands: [
        {
          type: 'ResizeRoom',
          deckId: ids('deck'),
          roomId: ids('polygon-room'),
          geometry: { kind: 'rect', x: 0, y: 0, width: 5, height: 5 },
        },
      ],
    })
    expect(move).toMatchObject({ status: 'rejected', code: 'unsupported-geometry' })
    expect(resize).toMatchObject({ status: 'rejected', code: 'unsupported-geometry' })
  })

  it('attaches and detaches door endpoints with reciprocal port and door links', () => {
    const base = document()
    const attached = ready(base, {
      type: 'AttachRouteEndpoint',
      deckId: ids('deck'),
      routeId: ids('route-free'),
      endpoint: 'start',
      anchor: { kind: 'door', roomId: ids('room'), doorId: ids('door') },
    })
    expect(attached.decks[0].rooms[0].ports[0].routeIds).toEqual(['route-room', 'route-free'])
    expect(attached.decks[0].doors[0].routeIds).toEqual(['route-room', 'route-free'])

    const detached = ready(attached, {
      type: 'DetachRouteEndpoint',
      deckId: ids('deck'),
      routeId: ids('route-free'),
      endpoint: 'start',
    })
    expect(detached.decks[0].routes[1].startAnchor).toEqual({
      kind: 'free',
      position: { x: 10, y: 5 },
    })
    expect(detached.decks[0].rooms[0].ports[0].routeIds).toEqual(['route-room'])
    expect(detached.decks[0].doors[0].routeIds).toEqual(['route-room'])
  })

  it('updates room-port, junction, and corridor-point reciprocal links', () => {
    const base = document()
    const port = ready(base, {
      type: 'AttachRouteEndpoint',
      deckId: ids('deck'),
      routeId: ids('route-free'),
      endpoint: 'start',
      anchor: { kind: 'roomPort', roomId: ids('room'), portId: ids('port') },
    })
    expect(port.decks[0].rooms[0].ports[0].routeIds).toContain('route-free')

    const junction = ready(base, {
      type: 'AttachRouteEndpoint',
      deckId: ids('deck'),
      routeId: ids('route-junction'),
      endpoint: 'start',
      anchor: { kind: 'junction', junctionId: ids('junction') },
    })
    expect(junction.decks[0].junctions[0].routeIds).toEqual(['route-junction'])

    const corridor = ready(base, {
      type: 'AttachRouteEndpoint',
      deckId: ids('deck'),
      routeId: ids('route-branch'),
      endpoint: 'start',
      anchor: {
        kind: 'corridorPoint',
        corridorId: ids('route-source'),
        segmentId: ids('source-segment'),
        offset: 0,
      },
    })
    expect(corridor.decks[0].routes[2].linkedRouteIds).toEqual(['route-branch'])
    expect(corridor.decks[0].routes[3].linkedRouteIds).toEqual([
      'route-leaf',
      'route-source',
    ])
  })

  it('propagates attachment movement through downstream corridor points in fixed-point order', () => {
    const attached = attachBranch(document())
    const candidate = ready(attached, {
      type: 'AttachRouteEndpoint',
      deckId: ids('deck'),
      routeId: ids('route-source'),
      endpoint: 'start',
      anchor: { kind: 'junction', junctionId: ids('junction-shift') },
    })
    const deck = candidate.decks[0]
    const source = deck.routes.find(route => route.id === 'route-source')!
    const branch = deck.routes.find(route => route.id === 'route-branch')!
    const leaf = deck.routes.find(route => route.id === 'route-leaf')!

    expect(source.path.points[0].position).toEqual({ x: -10, y: 30 })
    expect(branch.path.points[0].position).toEqual({ x: -10, y: 30 })
    expect(leaf.path.points[0].position).toEqual({ x: 5, y: 30 })
  })

  it('checks downstream locks only for routes whose endpoint position changes', () => {
    const leafLocked = attachBranch(
      document({
        locks: [
          {
            id: 'leaf-lock',
            scope: 'geometry',
            target: {
              kind: 'entity',
              deckId: 'deck',
              entityKind: 'route',
              entityId: 'route-leaf',
            },
          },
        ],
      })
    )
    const rejected = prepareEditorTransaction(leafLocked, {
      commands: [
        {
          type: 'AttachRouteEndpoint',
          deckId: ids('deck'),
          routeId: ids('route-source'),
          endpoint: 'start',
          anchor: { kind: 'junction', junctionId: ids('junction-shift') },
        },
      ],
    })
    expect(rejected).toMatchObject({ status: 'rejected', code: 'document-locked' })

    const unrelatedLocked = attachBranch(
      document({
        locks: [
          {
            id: 'unrelated-lock',
            scope: 'geometry',
            target: {
              kind: 'entity',
              deckId: 'deck',
              entityKind: 'route',
              entityId: 'route-junction',
            },
          },
        ],
      })
    )
    expect(
      prepareEditorTransaction(unrelatedLocked, {
        commands: [
          {
            type: 'AttachRouteEndpoint',
            deckId: ids('deck'),
            routeId: ids('route-source'),
            endpoint: 'start',
            anchor: { kind: 'junction', junctionId: ids('junction-shift') },
          },
        ],
      }).status
    ).toBe('ready')
  })

  it('retains mutual corridor links until the final relation is detached', () => {
    const oneWay = attachBranch(document())
    const mutual = ready(oneWay, {
      type: 'AttachRouteEndpoint',
      deckId: ids('deck'),
      routeId: ids('route-source'),
      endpoint: 'start',
      anchor: {
        kind: 'corridorPoint',
        corridorId: ids('route-branch'),
        segmentId: ids('branch-segment'),
        offset: 0,
      },
    })
    const stillRelated = ready(mutual, {
      type: 'DetachRouteEndpoint',
      deckId: ids('deck'),
      routeId: ids('route-branch'),
      endpoint: 'start',
    })
    const sourceAfterFirstDetach = stillRelated.decks[0].routes.find(
      route => route.id === 'route-source'
    )!
    const branchAfterFirstDetach = stillRelated.decks[0].routes.find(
      route => route.id === 'route-branch'
    )!
    expect(sourceAfterFirstDetach.linkedRouteIds).toContain('route-branch')
    expect(branchAfterFirstDetach.linkedRouteIds).toContain('route-source')

    const unlinked = ready(stillRelated, {
      type: 'DetachRouteEndpoint',
      deckId: ids('deck'),
      routeId: ids('route-source'),
      endpoint: 'start',
    })
    expect(
      unlinked.decks[0].routes.find(route => route.id === 'route-source')!.linkedRouteIds
    ).not.toContain('route-branch')
    expect(
      unlinked.decks[0].routes.find(route => route.id === 'route-branch')!.linkedRouteIds
    ).not.toContain('route-source')
  })

  it('rejects movement of locked root and downstream path endpoints atomically', () => {
    const root = document({ lockedPoints: ['source-a'] })
    const rootResult = prepareEditorTransaction(root, {
      commands: [
        {
          type: 'AttachRouteEndpoint',
          deckId: ids('deck'),
          routeId: ids('route-source'),
          endpoint: 'start',
          anchor: { kind: 'junction', junctionId: ids('junction-shift') },
        },
      ],
    })
    expect(rootResult).toMatchObject({
      status: 'rejected',
      code: 'path-point-locked',
      candidate: root,
    })

    const downstream = attachBranch(document({ lockedPoints: ['branch-a'] }))
    expect(
      prepareEditorTransaction(downstream, {
        commands: [
          {
            type: 'AttachRouteEndpoint',
            deckId: ids('deck'),
            routeId: ids('route-source'),
            endpoint: 'start',
            anchor: { kind: 'junction', junctionId: ids('junction-shift') },
          },
        ],
      })
    ).toMatchObject({ status: 'rejected', code: 'path-point-locked' })

    const roomEndpoint = document({ lockedPoints: ['room-a'] })
    expect(
      prepareEditorTransaction(roomEndpoint, {
        commands: [
          {
            type: 'MoveRoom',
            deckId: ids('deck'),
            roomId: ids('room'),
            delta: { x: 1, y: 0 },
          },
        ],
      })
    ).toMatchObject({ status: 'rejected', code: 'path-point-locked' })
  })

  it('rejects invalid targets and attachment endpoint geometry', () => {
    const base = document()
    const missing = prepareEditorTransaction(base, {
      commands: [
        {
          type: 'AttachRouteEndpoint',
          deckId: ids('deck'),
          routeId: ids('route-free'),
          endpoint: 'start',
          anchor: { kind: 'junction', junctionId: ids('missing') },
        },
      ],
    })
    const invalidAttachmentGeometry = prepareEditorTransaction(base, {
      commands: [
        {
          type: 'AttachRouteEndpoint',
          deckId: ids('deck'),
          routeId: ids('route-junction'),
          endpoint: 'start',
          anchor: { kind: 'door', roomId: ids('room'), doorId: ids('door') },
        },
      ],
    })

    expect(missing).toMatchObject({ status: 'rejected', code: 'invalid-target' })
    expect(invalidAttachmentGeometry).toMatchObject({
      status: 'rejected',
      code: 'route-reconciliation-required',
    })
  })

  it('enforces document, deck, entity, and layer locks', () => {
    const command: EditorCommand = {
      type: 'MoveRoom',
      deckId: ids('deck'),
      roomId: ids('room'),
      delta: { x: 1, y: 0 },
    }
    const targets: MapDocumentV2Content['locks'][] = [
      [{ id: 'lock', scope: 'geometry', target: { kind: 'document' } }],
      [{ id: 'lock', scope: 'geometry', target: { kind: 'deck', deckId: 'deck' } }],
      [
        {
          id: 'lock',
          scope: 'geometry',
          target: { kind: 'entity', deckId: 'deck', entityKind: 'room', entityId: 'room' },
        },
      ],
    ]
    for (const locks of targets) {
      expect(prepareEditorTransaction(document({ locks }), { commands: [command] }).status).toBe(
        'rejected'
      )
    }
    expect(
      prepareEditorTransaction(document({ layerLocked: true }), { commands: [command] })
    ).toMatchObject({ status: 'rejected', code: 'layer-locked' })

    const multiLayerContent = content()
    multiLayerContent.decks[0].layers.push(
      {
        id: 'room-unlocked',
        role: 'rooms',
        name: 'Unlocked rooms',
        visible: true,
        locked: false,
        opacity: 1,
        order: 1,
        elements: [{ kind: 'room', id: 'room' }],
      },
      {
        id: 'room-locked',
        role: 'rooms',
        name: 'Locked rooms',
        visible: true,
        locked: true,
        opacity: 1,
        order: 2,
        elements: [{ kind: 'room', id: 'room' }],
      }
    )
    expect(
      prepareEditorTransaction(createMapDocumentV2(multiLayerContent), { commands: [command] })
    ).toMatchObject({ status: 'rejected', code: 'layer-locked' })

    const connectionLocked = document({
      locks: [
        {
          id: 'connection-lock',
          scope: 'connections',
          target: {
            kind: 'entity',
            deckId: 'deck',
            entityKind: 'route',
            entityId: 'route-free',
          },
        },
      ],
    })
    expect(
      prepareEditorTransaction(connectionLocked, {
        commands: [
          {
            type: 'AttachRouteEndpoint',
            deckId: ids('deck'),
            routeId: ids('route-free'),
            endpoint: 'start',
            anchor: { kind: 'door', roomId: ids('room'), doorId: ids('door') },
          },
        ],
      })
    ).toMatchObject({ status: 'rejected', code: 'document-locked' })
  })

  it('rejects non-noop map replacement when any current lock or locked layer exists', () => {
    const replacement = structuredClone(document())
    replacement.provenance.source = 'replacement'
    const entityLocked = document({
      locks: [
        {
          id: 'style-lock',
          scope: 'style',
          target: { kind: 'entity', deckId: 'deck', entityKind: 'room', entityId: 'room' },
        },
      ],
    })

    expect(
      prepareEditorTransaction(entityLocked, {
        commands: [{ type: 'ApplyGeneratedMap', document: replacement }],
      })
    ).toMatchObject({ status: 'rejected', code: 'document-locked' })
    expect(
      prepareEditorTransaction(document({ layerLocked: true }), {
        commands: [{ type: 'ApplyGeneratedMap', document: replacement }],
      })
    ).toMatchObject({ status: 'rejected', code: 'layer-locked' })
  })

  it('short-circuits local no-ops before lock checks', () => {
    const locked = document({
      locks: [{ id: 'lock', scope: 'geometry', target: { kind: 'document' } }],
    })
    const commands: EditorCommand[] = [
      {
        type: 'MoveRoom',
        deckId: ids('deck'),
        roomId: ids('room'),
        delta: { x: 0, y: 0 },
      },
      {
        type: 'ResizeRoom',
        deckId: ids('deck'),
        roomId: ids('room'),
        geometry: { kind: 'rect', x: 0, y: 0, width: 10, height: 10 },
      },
      {
        type: 'AttachRouteEndpoint',
        deckId: ids('deck'),
        routeId: ids('route-room'),
        endpoint: 'start',
        anchor: { kind: 'door', roomId: ids('room'), doorId: ids('door') },
      },
      {
        type: 'DetachRouteEndpoint',
        deckId: ids('deck'),
        routeId: ids('route-free'),
        endpoint: 'start',
      },
    ]

    for (const command of commands) {
      expect(prepareEditorTransaction(locked, { commands: [command] })).toMatchObject({
        status: 'noop',
        candidate: locked,
      })
    }
  })

  it('rejects unsafe move, resize, and corridor offsets as invalid geometry', () => {
    const base = document()
    const commands: EditorCommand[] = [
      {
        type: 'MoveRoom',
        deckId: ids('deck'),
        roomId: ids('room'),
        delta: { x: Number.NaN, y: 0 },
      },
      {
        type: 'ResizeRoom',
        deckId: ids('deck'),
        roomId: ids('room'),
        geometry: { kind: 'rect', x: 0, y: 0, width: Number.POSITIVE_INFINITY, height: 10 },
      },
      {
        type: 'AttachRouteEndpoint',
        deckId: ids('deck'),
        routeId: ids('route-branch'),
        endpoint: 'start',
        anchor: {
          kind: 'corridorPoint',
          corridorId: ids('route-source'),
          segmentId: ids('source-segment'),
          offset: Number.NaN,
        },
      },
    ]

    for (const command of commands) {
      expect(prepareEditorTransaction(base, { commands: [command] })).toMatchObject({
        status: 'rejected',
        code: 'invalid-geometry',
        candidate: base,
      })
    }
  })

  it('rolls back every command when a later command fails and preserves hash contract', () => {
    const base = document()
    const hash = normalizedDocumentHash(base)
    const result = prepareEditorTransaction(base, {
      commands: [
        {
          type: 'MoveRoom',
          deckId: ids('deck'),
          roomId: ids('polygon-room'),
          delta: { x: 1, y: 1 },
        },
        {
          type: 'MoveRoom',
          deckId: ids('deck'),
          roomId: ids('room'),
          delta: { x: Number.NaN, y: 1 },
        },
      ],
    })

    expect(result).toMatchObject({
      status: 'rejected',
      commandIndex: 1,
      baseHash: hash,
      nextHash: hash,
      candidate: base,
    })
    expect(normalizedDocumentJson(result.candidate)).toBe(normalizedDocumentJson(base))
  })
})
