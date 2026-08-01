import { describe, expect, it } from 'vitest'
import {
  createMapDocumentV2,
  normalizedDocumentHash,
  normalizedDocumentJson,
  prepareEditorTransaction,
  stableId,
  type EditorCommand,
  type MapDocumentV2,
  type MapDocumentV2Content,
} from '..'

const rectangle = {
  polygons: [
    {
      outer: [
        { x: -100, y: -100 },
        { x: 100, y: -100 },
        { x: 100, y: 100 },
        { x: -100, y: 100 },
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
const ids = (value: string) => stableId(value)

function ready(base: MapDocumentV2, command: EditorCommand) {
  const result = prepareEditorTransaction(base, { commands: [command] })
  expect(result.status).toBe('ready')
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

describe('prepareEditorTransaction', () => {
  it('normalizes applied documents and suppresses normalized JSON no-ops', () => {
    const base = document()
    const supplied = structuredClone(base)
    supplied.decks[0].facilityEnvelope.geometry.polygons[0].outer.push({ x: -100, y: -100 })

    const result = prepareEditorTransaction(base, {
      commands: [{ type: 'ApplyGeneratedMap', document: supplied }],
    })

    expect(result.status).toBe('noop')
    expect(result.candidate).toBe(base)
    expect(result.baseHash).toBe(result.nextHash)
  })

  it('moves rect and polygon rooms without mutating the base', () => {
    const base = document()
    const moved = ready(base, {
      type: 'MoveRoom',
      deckId: ids('deck'),
      roomId: ids('room'),
      delta: { x: 5, y: 0 },
    })
    const polygonMoved = ready(base, {
      type: 'MoveRoom',
      deckId: ids('deck'),
      roomId: ids('polygon-room'),
      delta: { x: 3, y: 4 },
    })

    expect(base.decks[0].rooms[0].geometry).toMatchObject({ x: 0, y: 0 })
    expect(moved.decks[0].rooms[0].geometry).toMatchObject({ x: 5, y: 0 })
    expect(moved.decks[0].routes[0].path.points[0].position).toEqual({ x: 15, y: 5 })
    expect(moved.decks[0].doors).toEqual(base.decks[0].doors)
    expect(moved.decks[0].pressure).toEqual(base.decks[0].pressure)
    const polygonGeometry = polygonMoved.decks[0].rooms[1].geometry
    expect(polygonGeometry.kind).toBe('polygon')
    if (polygonGeometry.kind === 'polygon') {
      expect(polygonGeometry.geometry.polygons[0].outer[0]).toEqual({ x: 53, y: 54 })
    }
  })

  it('resizes rect rooms while preserving wall-local doors and pressure metadata', () => {
    const base = document()
    const candidate = ready(base, {
      type: 'ResizeRoom',
      deckId: ids('deck'),
      roomId: ids('room'),
      geometry: { kind: 'rect', x: 0, y: 0, width: 15, height: 10 },
    })

    expect(candidate.decks[0].rooms[0].ports).toEqual(base.decks[0].rooms[0].ports)
    expect(candidate.decks[0].rooms[0].pressureCompartmentId).toBe('inside')
    expect(candidate.decks[0].doors).toEqual(base.decks[0].doors)
    expect(candidate.decks[0].pressure).toEqual(base.decks[0].pressure)
    expect(candidate.decks[0].routes[0].path.points[0].position).toEqual({ x: 15, y: 5 })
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

  it('rejects invalid targets and endpoint geometry', () => {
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
    const diagonal = prepareEditorTransaction(base, {
      commands: [
        {
          type: 'MoveRoom',
          deckId: ids('deck'),
          roomId: ids('room'),
          delta: { x: 0, y: 1 },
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
    expect(diagonal).toMatchObject({
      status: 'rejected',
      code: 'route-reconciliation-required',
      candidate: base,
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
          delta: { x: 0, y: 1 },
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
