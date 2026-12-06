import { describe, expect, it } from 'vitest'
import { normalizedDocumentHash } from '../documentFingerprint'
import type {
  MapDeck,
  MapDocumentV2,
  OrthogonalPath,
  Room,
  Route,
  RouteAnchor,
  StructuralVoid,
} from '../mapDocumentV2'
import { mapDeckStableIds, normalizeMapDocumentV2, stableId } from '../mapDocumentV2'
import {
  CANONICAL_ROUTE_LATTICE_UNITS,
  createCanonicalRoutingGeometryCache,
  createRouteSegmentTraversabilityPredicate,
  projectToHalfCell,
  rerouteCanonicalRoomRoutes,
  routeDirectCanonicalPath,
  routeSafetyPadding,
  terminalConnectorCandidates,
} from '../canonicalRouteRouter'
import {
  compareCanonicalRouteSearchPriorities,
  type CanonicalRouteDirectionTrace,
  type CanonicalRouteSearchPriority,
} from '../canonicalRouteSearchPriority'
import {
  canonicalRectangle,
  createDirectRerouteFixture,
  createPinnedStructuralVoidRerouteFixture,
} from '../../testing/canonicalRoutingFixtures'

const U = 512
const EXPECTED_CANONICAL_ROUTE_MAX_EXPANSIONS = 4096

describe('canonical route search priority', () => {
  const directionTraces = () => {
    const root: CanonicalRouteDirectionTrace = { id: 0, depth: 0, order: -1, ancestors: [] }
    const east: CanonicalRouteDirectionTrace = { id: 1, depth: 1, order: 0, ancestors: [root] }
    return {
      eastThenSouth: { id: 2, depth: 2, order: 1, ancestors: [east, root] },
      eastThenNorth: { id: 3, depth: 2, order: 3, ancestors: [east, root] },
    } satisfies Record<string, CanonicalRouteDirectionTrace>
  }

  const priority = (
    directionTrace: CanonicalRouteSearchPriority['directionTrace'],
    lexicalKey: string,
  ): CanonicalRouteSearchPriority => ({
    length: 4096n,
    bends: 2,
    newEdges: 3,
    directionTrace,
    lexicalKey,
  })

  it('uses the lexical state key after all earlier costs tie', () => {
    const completeTrace = directionTraces().eastThenSouth

    expect(compareCanonicalRouteSearchPriorities(
      priority(completeTrace, '1024,512,east'),
      priority(completeTrace, '512,512,east'),
    )).toBeLessThan(0)
  })

  it('uses an earlier complete direction-trace difference before the lexical state key', () => {
    const { eastThenSouth, eastThenNorth } = directionTraces()

    expect(compareCanonicalRouteSearchPriorities(
      priority(eastThenSouth, '4096,0,east'),
      priority(eastThenNorth, '0,0,east'),
    )).toBeLessThan(0)
  })
})

function directRouteDeck(
  points: readonly { readonly x: number; readonly y: number }[],
  options: {
    readonly rooms?: readonly Room[]
    readonly structuralVoids?: readonly StructuralVoid[]
    readonly envelope?: ReturnType<typeof canonicalRectangle>
    readonly width?: number
  } = {},
): { readonly deck: MapDeck; readonly route: Route } {
  const base = createDirectRerouteFixture().decks[0]
  const route: Route = {
    ...base.routes[0],
    width: options.width ?? 1,
    startAnchor: { kind: 'free', position: points[0] },
    endAnchor: { kind: 'free', position: points[points.length - 1] },
    path: {
      kind: 'orthogonal',
      points: points.map((position, index) => ({
        id: stableId(index === 0
          ? 'preserved-start'
          : index === points.length - 1
            ? 'preserved-end'
            : `old-point-${index}`),
        position,
        locked: false,
      })),
      segmentIds: points.slice(1).map((_, index) => stableId(`old-segment-${index}`)),
    },
    linkedRouteIds: [],
  }
  return {
    route,
    deck: {
      ...base,
      facilityEnvelope: {
        ...base.facilityEnvelope,
        geometry: options.envelope ?? canonicalRectangle(U, U, 12 * U, 12 * U),
      },
      rooms: options.rooms ?? [],
      structuralVoids: options.structuralVoids ?? [],
      routes: [route],
      layers: base.layers.map(layer => ({
        ...layer,
        elements: [{ kind: 'route', id: route.id }],
      })),
    },
  }
}

function withRoutePath(
  deck: MapDeck,
  points: Route['path']['points'],
): { readonly deck: MapDeck; readonly route: Route } {
  const source = deck.routes[0]
  const route = {
    ...source,
    path: {
      kind: 'orthogonal' as const,
      points,
      segmentIds: points.slice(1).map((_, index) => stableId(`source-segment-${index}`)),
    },
  }
  return { deck: { ...deck, routes: [route] }, route }
}

function expectCanonicalPath(path: OrthogonalPath): void {
  expect(path.points.length).toBeGreaterThanOrEqual(2)
  expect(path.segmentIds).toHaveLength(path.points.length - 1)
  for (let index = 1; index < path.points.length; index += 1) {
    const start = path.points[index - 1].position
    const end = path.points[index].position
    expect(start).not.toEqual(end)
    expect(start.x === end.x || start.y === end.y).toBe(true)
  }
}

function testCoordinateSequenceDigest(
  points: readonly { readonly x: number; readonly y: number }[],
): string {
  const serialized = points.map(point => `${point.x},${point.y}`).join(';')
  let hash = 0x811c9dc5
  for (let index = 0; index < serialized.length; index += 1) {
    hash ^= serialized.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

describe('canonical routing lattice', () => {
  it('projects ties toward the lower coordinate using integer arithmetic', () => {
    expect(CANONICAL_ROUTE_LATTICE_UNITS).toBe(U)
    expect(projectToHalfCell(768)).toBe(512)
    expect(projectToHalfCell(769)).toBe(1024)
    expect(projectToHalfCell(-768)).toBe(-1024)
  })

  it('rejects projection and connector arithmetic that would leave safe integers', () => {
    expect(projectToHalfCell(Number.MAX_SAFE_INTEGER - 511))
      .toBe(Number.MAX_SAFE_INTEGER - 511)
    expect(() => projectToHalfCell(Number.MAX_SAFE_INTEGER)).toThrow(RangeError)
    expect(() => terminalConnectorCandidates({
      terminal: { x: Number.MAX_SAFE_INTEGER - 511, y: 0 },
      wallSide: 'east',
      safetyPadding: 0,
    }, () => true)).toThrow(RangeError)
  })

  it('builds H/V and V/H connectors and sorts equal lengths lexically', () => {
    const candidates = terminalConnectorCandidates(
      { terminal: { x: 769, y: 769 }, safetyPadding: 0 },
      () => true,
    )

    expect(candidates).toEqual([
      [{ x: 769, y: 769 }, { x: 769, y: 1024 }, { x: 1024, y: 1024 }],
      [{ x: 769, y: 769 }, { x: 1024, y: 769 }, { x: 1024, y: 1024 }],
    ])
  })

  it('includes only the mandatory outward wall connector', () => {
    const candidates = terminalConnectorCandidates(
      {
        terminal: { x: 1024, y: 769 },
        wallSide: 'west',
        safetyPadding: 128,
        roomGeometry: { kind: 'rect', x: 1024, y: 0, width: 1024, height: 2048 },
      },
      (start, end) => start.x >= end.x,
    )

    expect(candidates).toEqual([[
      { x: 1024, y: 769 },
      { x: 512, y: 769 },
      { x: 512, y: 1024 },
    ]])
  })

  it('rejects a wall port closer to a corner than its padding', () => {
    expect(terminalConnectorCandidates(
      {
        terminal: { x: 1024, y: 64 },
        wallSide: 'west',
        safetyPadding: 65,
        roomGeometry: { kind: 'rect', x: 1024, y: 0, width: 1024, height: 2048 },
      },
      () => true,
    )).toEqual([])
  })
})

describe('conservative routing geometry', () => {
  const geometryFor = (document = createDirectRerouteFixture()) => {
    const deck = document.decks[0]
    return createCanonicalRoutingGeometryCache().get(normalizedDocumentHash(document), deck)
  }

  const routeFor = (width: number, clearance: number): Route => ({
    ...createDirectRerouteFixture().decks[0].routes[0],
    width,
    clearance,
  })

  it('ceil-rounds capsule padding for odd widths', () => {
    expect(routeSafetyPadding(routeFor(513, 0))).toBe(257)
    expect(routeSafetyPadding(routeFor(511, 0.5))).toBe(256)
    expect(() => routeSafetyPadding({
      width: Number.MAX_SAFE_INTEGER,
      clearance: Number.MAX_SAFE_INTEGER,
    })).toThrow(RangeError)
  })

  it('checks complete edges against rooms rather than endpoints only', () => {
    const document = createDirectRerouteFixture()
    const predicate = createRouteSegmentTraversabilityPredicate({
      geometry: geometryFor(document),
      route: routeFor(256, 0),
      deckRoutes: document.decks[0].routes,
      deckLayers: document.decks[0].layers,
    })

    expect(predicate({ x: 512, y: 2048 }, { x: 7680, y: 2048 })).toBe(false)
  })

  it('treats exact rectangle side tangency at route padding as a collision', () => {
    const document = createDirectRerouteFixture()
    const room: Room = {
      ...document.decks[0].rooms[0],
      id: stableId('rectangle-tangent-room'),
      geometry: { kind: 'rect', x: 4 * U, y: 4 * U, width: 2 * U, height: 2 * U },
      ports: [],
    }
    const predicate = createRouteSegmentTraversabilityPredicate({
      geometry: { ...geometryFor(document), rooms: [room] },
      route: routeFor(2 * U, 0),
      deckRoutes: document.decks[0].routes,
      deckLayers: document.decks[0].layers,
    })

    expect(predicate({ x: 4 * U, y: 3 * U }, { x: 6 * U, y: 3 * U })).toBe(false)
  })

  it.each([
    ['side', { start: { x: 4 * U, y: 3 * U }, end: { x: 6 * U, y: 3 * U } }],
    ['vertex', { start: { x: 3 * U, y: 2 * U }, end: { x: 3 * U, y: 4 * U } }],
  ] as const)('treats exact polygon %s tangency at route padding as a collision', (_, edge) => {
    const document = createDirectRerouteFixture()
    const room: Room = {
      ...document.decks[0].rooms[0],
      id: stableId('polygon-tangent-room'),
      geometry: {
        kind: 'polygon',
        geometry: { polygons: [{
          outer: [
            { x: 4 * U, y: 4 * U },
            { x: 6 * U, y: 4 * U },
            { x: 6 * U, y: 6 * U },
            { x: 4 * U, y: 6 * U },
          ],
          holes: [],
        }] },
      },
      ports: [],
    }
    const predicate = createRouteSegmentTraversabilityPredicate({
      geometry: { ...geometryFor(document), rooms: [room] },
      route: routeFor(2 * U, 0),
      deckRoutes: document.decks[0].routes,
      deckLayers: document.decks[0].layers,
    })

    expect(predicate(edge.start, edge.end)).toBe(false)
  })

  it('allows only the exact outward portal centreline through its owner room', () => {
    const document = createDirectRerouteFixture()
    const room = document.decks[0].rooms.find(candidate => candidate.id === 'room-left')!
    const predicate = createRouteSegmentTraversabilityPredicate({
      geometry: geometryFor(document),
      route: routeFor(2 * U, 0),
      deckRoutes: document.decks[0].routes,
      deckLayers: document.decks[0].layers,
      portal: {
        roomId: room.id,
        terminal: { x: 4 * U, y: 5 * U },
        wallSide: 'east',
      },
    })

    expect(predicate({ x: 4 * U, y: 5 * U }, { x: 5 * U, y: 5 * U })).toBe(true)
    expect(predicate({ x: 4 * U, y: 4 * U }, { x: 5 * U, y: 4 * U })).toBe(false)
  })

  it('carves only the exact outward endpoint portal and rejects owner re-entry', () => {
    const document = createDirectRerouteFixture()
    const route = routeFor(256, 0)
    const predicate = createRouteSegmentTraversabilityPredicate({
      geometry: geometryFor(document),
      route,
      deckRoutes: document.decks[0].routes,
      deckLayers: document.decks[0].layers,
      portal: {
        roomId: stableId('room-left'),
        terminal: { x: 2048, y: 2560 },
        wallSide: 'east',
      },
    })

    expect(predicate({ x: 2048, y: 2560 }, { x: 2560, y: 2560 })).toBe(true)
    expect(predicate({ x: 2560, y: 2560 }, { x: 2048, y: 2560 })).toBe(false)
    expect(predicate({ x: 1536, y: 2560 }, { x: 2048, y: 2560 })).toBe(false)
  })

  it('erodes the envelope by padding', () => {
    const document = createDirectRerouteFixture()
    const predicate = createRouteSegmentTraversabilityPredicate({
      geometry: geometryFor(document),
      route: routeFor(256, 0),
      deckRoutes: document.decks[0].routes,
      deckLayers: document.decks[0].layers,
    })
    expect(predicate({ x: 64, y: 512 }, { x: 64, y: 1024 })).toBe(false)
    expect(predicate({ x: 128, y: 512 }, { x: 128, y: 1024 })).toBe(true)
  })

  it('blocks non-traversable voids and ignores traversable voids', () => {
    const voidGeometry = canonicalRectangle(3072, 512, 4096, 1536)
    const blocked = createDirectRerouteFixture({ structuralVoids: [{
      id: stableId('void-blocked'),
      kind: 'keepout',
      geometry: voidGeometry,
      traversable: false,
      visibleToPlayer: true,
    }] })
    const passable = createDirectRerouteFixture({ structuralVoids: [{
      id: stableId('void-passable'),
      kind: 'open',
      geometry: voidGeometry,
      traversable: true,
      visibleToPlayer: true,
    }] })
    const edge = [{ x: 2560, y: 1024 }, { x: 4608, y: 1024 }] as const

    expect(createRouteSegmentTraversabilityPredicate({
      geometry: geometryFor(blocked), route: routeFor(128, 0),
      deckRoutes: blocked.decks[0].routes,
      deckLayers: blocked.decks[0].layers,
    })(...edge)).toBe(false)
    expect(createRouteSegmentTraversabilityPredicate({
      geometry: geometryFor(passable), route: routeFor(128, 0),
      deckRoutes: passable.decks[0].routes,
      deckLayers: passable.decks[0].layers,
    })(...edge)).toBe(true)
  })

  const lockedRoutePredicate = (document: MapDocumentV2) => createRouteSegmentTraversabilityPredicate({
    geometry: { ...geometryFor(document) },
    route: document.decks[0].routes[0],
    deckRoutes: document.decks[0].routes,
    deckLayers: document.decks[0].layers,
    documentLocks: document.locks,
  })

  it.each(['geometry', 'routes'] as const)(
    'treats an unaffected route-target %s lock as a padded obstacle',
    scope => {
      const fixture = createDirectRerouteFixture({ lockedObstacleRoute: true })
      const document = normalizeMapDocumentV2({
        ...fixture,
        locks: fixture.locks.map(lock => ({ ...lock, scope })),
      })
      expect(lockedRoutePredicate(document)(
        { x: 2048, y: 4096 },
        { x: 2048, y: 5120 },
      )).toBe(false)
    },
  )

  it('does not treat a content-scoped route-target lock as a geometry obstacle', () => {
    const document = createDirectRerouteFixture({ lockedObstacleRoute: true })
    const contentLocked = normalizeMapDocumentV2({
      ...document,
      locks: document.locks.map(lock => ({ ...lock, scope: 'content' as const })),
    })
    expect(lockedRoutePredicate(contentLocked)(
      { x: 2048, y: 4096 },
      { x: 2048, y: 5120 },
    )).toBe(true)
  })

  it.each(['geometry', 'routes'] as const)(
    'treats a %s lock targeting a route layer as an obstacle',
    scope => {
      const fixture = createDirectRerouteFixture({ lockedObstacleRoute: true })
      const document = normalizeMapDocumentV2({
        ...fixture,
        locks: fixture.locks.map(lock => ({
          ...lock,
          scope,
          target: {
            kind: 'entity' as const,
            deckId: stableId('deck-main'),
            entityKind: 'layer' as const,
            entityId: stableId('layer-routes'),
          },
        })),
      })
      expect(lockedRoutePredicate(document)(
        { x: 2048, y: 4096 },
        { x: 2048, y: 5120 },
      )).toBe(false)
    },
  )

  it.each(['content', 'style'] as const)(
    'does not treat a %s lock targeting a route layer as an obstacle',
    scope => {
      const fixture = createDirectRerouteFixture({ lockedObstacleRoute: true })
      const document = normalizeMapDocumentV2({
        ...fixture,
        locks: fixture.locks.map(lock => ({
          ...lock,
          scope,
          target: {
            kind: 'entity' as const,
            deckId: stableId('deck-main'),
            entityKind: 'layer' as const,
            entityId: stableId('layer-routes'),
          },
        })),
      })
      expect(lockedRoutePredicate(document)(
        { x: 2048, y: 4096 },
        { x: 2048, y: 5120 },
      )).toBe(true)
    },
  )

  it('blocks an unrelated polygon room', () => {
    const document = createDirectRerouteFixture()
    const polygonRoom: Room = {
      id: stableId('polygon-room'),
      type: 'generic',
      name: 'Polygon',
      geometry: { kind: 'polygon', geometry: canonicalRectangle(3072, 512, 4096, 1536) },
      ports: [],
      exterior: false,
      tags: [],
    }
    const geometry = { ...geometryFor(document), rooms: [...document.decks[0].rooms, polygonRoom] }
    const predicate = createRouteSegmentTraversabilityPredicate({
      geometry,
      route: routeFor(128, 0),
      deckRoutes: document.decks[0].routes,
      deckLayers: document.decks[0].layers,
    })
    expect(predicate({ x: 2560, y: 1024 }, { x: 4608, y: 1024 })).toBe(false)
  })

  it('does not report a disjoint diagonal polygon edge as intersecting', () => {
    const document = createDirectRerouteFixture()
    const diagonalRoom: Room = {
      id: stableId('diagonal-room'),
      type: 'generic',
      name: 'Diagonal',
      geometry: {
        kind: 'polygon',
        geometry: {
          polygons: [{
            outer: [
              { x: 20 * U, y: 0 },
              { x: 5 * U, y: 10 * U },
              { x: 20 * U, y: 10 * U },
            ],
            holes: [],
          }],
        },
      },
      ports: [],
      exterior: false,
      tags: [],
    }
    const geometry = {
      ...geometryFor(document),
      envelope: canonicalRectangle(-10 * U, -10 * U, 30 * U, 20 * U),
      rooms: [diagonalRoom],
    }
    const predicate = createRouteSegmentTraversabilityPredicate({
      geometry,
      route: routeFor(1, 0),
      deckRoutes: document.decks[0].routes,
      deckLayers: document.decks[0].layers,
    })

    expect(predicate({ x: 0, y: 0 }, { x: 10 * U, y: 0 })).toBe(true)
    expect(predicate({ x: 0, y: 8 * U }, { x: 20 * U, y: 8 * U })).toBe(false)
    expect(predicate({ x: 10 * U, y: 0 }, { x: 20 * U, y: 0 })).toBe(false)
  })

  it('classifies near-safe-limit envelope geometry without precision loss', () => {
    const document = createDirectRerouteFixture()
    const max = Number.MAX_SAFE_INTEGER
    const geometry = {
      ...geometryFor(document),
      rooms: [],
      envelope: canonicalRectangle(max - 4096, 0, max, 4096),
    }
    const predicate = createRouteSegmentTraversabilityPredicate({
      geometry,
      route: routeFor(1, 0),
      deckRoutes: document.decks[0].routes,
      deckLayers: document.decks[0].layers,
    })
    expect(predicate(
      { x: max - 3072, y: 2048 },
      { x: max - 1024, y: 2048 },
    )).toBe(true)
  })

  it('rejects edges crossing a concave notch or envelope hole', () => {
    const document = createDirectRerouteFixture()
    const route = routeFor(1, 0)
    const concave = {
      ...geometryFor(document),
      rooms: [],
      envelope: {
        polygons: [{
          outer: [
            { x: 0, y: 0 }, { x: 8 * U, y: 0 }, { x: 8 * U, y: 8 * U },
            { x: 5 * U, y: 8 * U }, { x: 5 * U, y: 3 * U },
            { x: 3 * U, y: 3 * U }, { x: 3 * U, y: 8 * U }, { x: 0, y: 8 * U },
          ],
          holes: [],
        }],
      },
    }
    const holed = {
      ...concave,
      envelope: {
        polygons: [{
          outer: canonicalRectangle(0, 0, 8 * U, 8 * U).polygons[0].outer,
          holes: [canonicalRectangle(3 * U, 3 * U, 5 * U, 5 * U).polygons[0].outer],
        }],
      },
    }
    const context = {
      route,
      deckRoutes: document.decks[0].routes,
      deckLayers: document.decks[0].layers,
    }
    expect(createRouteSegmentTraversabilityPredicate({
      ...context, geometry: concave,
    })({ x: U, y: 6 * U }, { x: 7 * U, y: 6 * U })).toBe(false)
    expect(createRouteSegmentTraversabilityPredicate({
      ...context, geometry: holed,
    })({ x: U, y: 4 * U }, { x: 7 * U, y: 4 * U })).toBe(false)
  })
})

describe('direct canonical path routing', () => {
  const positions = (result: ReturnType<typeof routeDirectCanonicalPath>) => {
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    return result.path.points.map(point => point.position)
  }

  it('orders equal shortest paths by fewer bends and east before south', () => {
    const start = { x: 2 * U, y: 2 * U }
    const end = { x: 4 * U, y: 4 * U }
    const { deck, route } = directRouteDeck([
      start,
      { x: U, y: 2 * U },
      { x: U, y: 5 * U },
      { x: 5 * U, y: 5 * U },
      { x: 5 * U, y: 4 * U },
      end,
    ])
    expectCanonicalPath(route.path)

    expect(positions(routeDirectCanonicalPath({
      deck,
      route,
      start,
      end,
    }))).toEqual([
      start,
      { x: 4 * U, y: 2 * U },
      end,
    ])
  })

  it('optimizes the complete route across all legal connector pairs', () => {
    const start = { x: 513, y: 513 }
    const end = { x: 1537, y: 513 }
    const { deck, route } = directRouteDeck([start, end], {
      envelope: canonicalRectangle(0, 0, 3072, 3072),
      width: 1,
    })
    const result = routeDirectCanonicalPath({ deck, route, start, end })

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    expectCanonicalPath(result.path)
    expect(result.path.points.map(point => point.position)).toEqual([
      { x: 513, y: 513 },
      { x: 513, y: 512 },
      { x: 1537, y: 512 },
      { x: 1537, y: 513 },
    ])
  })

  it('prefers previous edges after length and bend count', () => {
    const blocker: Room = {
      id: stableId('room-blocker'),
      type: 'generic',
      name: 'Blocker',
      geometry: { kind: 'rect', x: 4 * U, y: 4 * U, width: 2 * U, height: 2 * U },
      ports: [],
      exterior: false,
      tags: [],
    }
    const oldPoints = [
      { x: 2 * U, y: 5 * U },
      { x: 2 * U, y: 7 * U },
      { x: 8 * U, y: 7 * U },
      { x: 8 * U, y: 5 * U },
    ]
    const { deck, route } = directRouteDeck(oldPoints, { rooms: [blocker] })

    expect(positions(routeDirectCanonicalPath({
      deck, route, start: oldPoints[0], end: oldPoints[oldPoints.length - 1],
    }))).toEqual(oldPoints)
  })

  it('prefers shorter length before reusing the previous detour', () => {
    const oldPoints = [
      { x: 2 * U, y: 5 * U },
      { x: 2 * U, y: 8 * U },
      { x: 8 * U, y: 8 * U },
      { x: 8 * U, y: 5 * U },
    ]
    const { deck, route } = directRouteDeck(oldPoints)

    expect(positions(routeDirectCanonicalPath({
      deck, route, start: oldPoints[0], end: oldPoints[oldPoints.length - 1],
    }))).toEqual([oldPoints[0], oldPoints[oldPoints.length - 1]])
  })

  it('prefers fewer bends over an equal-length path that reuses a previous edge', () => {
    const blocker: Room = {
      id: stableId('room-blocker'),
      type: 'generic',
      name: 'Blocker',
      geometry: { kind: 'rect', x: 4 * U, y: 4 * U, width: 2 * U, height: 2 * U },
      ports: [],
      exterior: false,
      tags: [],
    }
    const oldPoints = [{ x: 2 * U, y: 5 * U }, { x: 8 * U, y: 5 * U }]
    const { deck, route } = directRouteDeck(oldPoints, { rooms: [blocker] })
    expectCanonicalPath(route.path)

    expect(positions(routeDirectCanonicalPath({
      deck, route, start: oldPoints[0], end: oldPoints[1],
    }))).toEqual([
      { x: 2 * U, y: 5 * U },
      { x: 2 * U, y: 7 * U },
      { x: 8 * U, y: 7 * U },
      { x: 8 * U, y: 5 * U },
    ])
  })

  it('compares complete direction traces before lexical coordinate keys', () => {
    const room = (id: string, x: number, y: number, width: number, height: number): Room => ({
      id: stableId(id),
      type: 'generic',
      name: id,
      geometry: { kind: 'rect', x, y, width, height },
      ports: [], exterior: false, tags: [],
    })
    const rooms = [
      room('room-blocker', 4 * U, 4 * U, 2 * U, 2 * U),
      room('room-start-north', 1.5 * U, 3 * U, U, U),
      room('room-start-south', 1.5 * U, 6 * U, U, U),
    ]
    const oldPoints = [{ x: 2 * U, y: 5 * U }, { x: 8 * U, y: 5 * U }]
    const { deck, route } = directRouteDeck(oldPoints, { rooms })

    expect(positions(routeDirectCanonicalPath({
      deck, route, start: oldPoints[0], end: oldPoints[1],
    }))).toEqual([
      { x: 2 * U, y: 5 * U },
      { x: 3 * U, y: 5 * U },
      { x: 3 * U, y: 7 * U },
      { x: 8 * U, y: 7 * U },
      { x: 8 * U, y: 5 * U },
    ])
  })

  it('chooses a byte-identical path across reordered broad equal-cost frontiers', () => {
    const rooms: Room[] = [
      {
        id: stableId('room-z'), type: 'generic', name: 'Z',
        geometry: { kind: 'rect', x: 6 * U, y: 3 * U, width: U, height: 3 * U },
        ports: [], exterior: false, tags: [],
      },
      {
        id: stableId('room-a'), type: 'generic', name: 'A',
        geometry: { kind: 'rect', x: 5 * U, y: 3 * U, width: U, height: 3 * U },
        ports: [], exterior: false, tags: [],
      },
    ]
    const structuralVoids: StructuralVoid[] = [
      {
        id: stableId('void-z'), kind: 'keepout',
        geometry: canonicalRectangle(6 * U, 6 * U, 7 * U, 9 * U),
        traversable: false, visibleToPlayer: true,
      },
      {
        id: stableId('void-a'), kind: 'keepout',
        geometry: canonicalRectangle(5 * U, 6 * U, 6 * U, 9 * U),
        traversable: false, visibleToPlayer: true,
      },
    ]
    const oldPoints = [{ x: 2 * U, y: 6 * U }, { x: 10 * U, y: 6 * U }]
    const { deck, route } = directRouteDeck(oldPoints, { rooms, structuralVoids })
    const unrelated = createDirectRerouteFixture().decks[0].routes[1]
    const forward = routeDirectCanonicalPath({
      deck: { ...deck, routes: [route, unrelated] }, route,
      start: oldPoints[0], end: oldPoints[1],
    })
    const reversed = routeDirectCanonicalPath({
      deck: {
        ...deck,
        rooms: [...rooms].reverse(),
        structuralVoids: [...structuralVoids].reverse(),
        routes: [unrelated, route],
      },
      route,
      start: oldPoints[0], end: oldPoints[1],
    })

    expect(positions(forward)).toEqual([
      oldPoints[0],
      { x: 2 * U, y: 10 * U },
      { x: 10 * U, y: 10 * U },
      oldPoints[1],
    ])
    expect(JSON.stringify(reversed)).toBe(JSON.stringify(forward))
  })

  it('preserves endpoint IDs and derives exact stable IDs from the FNV-1a digest', () => {
    const start = { x: 2 * U, y: 2 * U }
    const end = { x: 4 * U, y: 4 * U }
    const { deck, route } = directRouteDeck([
      start,
      { x: U, y: 2 * U },
      { x: U, y: 5 * U },
      { x: 5 * U, y: 5 * U },
      { x: 5 * U, y: 4 * U },
      end,
    ])
    expectCanonicalPath(route.path)
    const request = {
      deck, route, start, end,
    }
    const first = routeDirectCanonicalPath(request)
    const second = routeDirectCanonicalPath(request)

    expect(first).toEqual(second)
    expect(first.ok).toBe(true)
    if (!first.ok) throw new Error(first.message)
    expectCanonicalPath(first.path)
    const digest = testCoordinateSequenceDigest(
      first.path.points.map(point => point.position),
    )
    expect(first.path.points.map(point => point.id)).toEqual([
      'preserved-start',
      `path-point-route-direct-reroute-${digest}-1`,
      'preserved-end',
    ])
    expect(first.path.points[1].locked).toBe(false)
    expect(first.path.segmentIds).toEqual([
      `path-segment-route-direct-reroute-${digest}-0`,
      `path-segment-route-direct-reroute-${digest}-1`,
    ])
  })

  it('suffixes generated IDs that collide with unrelated deck entities', () => {
    const start = { x: 2 * U, y: 2 * U }
    const end = { x: 4 * U, y: 4 * U }
    const fixture = directRouteDeck([
      start,
      { x: U, y: 2 * U },
      { x: U, y: 5 * U },
      { x: 5 * U, y: 5 * U },
      { x: 5 * U, y: 4 * U },
      end,
    ])
    const baseResult = routeDirectCanonicalPath({ ...fixture, start, end })
    expect(baseResult.ok).toBe(true)
    if (!baseResult.ok) throw new Error(baseResult.message)
    const pointBase = baseResult.path.points[1].id
    const segmentBase = baseResult.path.segmentIds[0]
    const collisionIds = [pointBase, stableId(`${pointBase}-1`), segmentBase]
    const deck: MapDeck = {
      ...fixture.deck,
      zonePolygons: [
        ...fixture.deck.zonePolygons,
        ...collisionIds.map((id, index) => ({
          id,
          role: 'generated-id-collision',
          geometry: canonicalRectangle((20 + index) * U, 20 * U, (21 + index) * U, 21 * U),
          adjacencyConstraints: [],
        })),
      ],
    }

    const result = routeDirectCanonicalPath({ deck, route: fixture.route, start, end })

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    expect(result.path.points[0].id).toBe(fixture.route.path.points[0].id)
    expect(result.path.points[result.path.points.length - 1].id)
      .toBe(fixture.route.path.points[fixture.route.path.points.length - 1].id)
    expect(result.path.points[1].id).toBe(`${pointBase}-2`)
    expect(result.path.segmentIds[0]).toBe(`${segmentBase}-1`)
    const resultDeck = {
      ...deck,
      routes: deck.routes.map(route => route.id === fixture.route.id
        ? { ...route, path: result.path }
        : route),
    }
    const resultIds = mapDeckStableIds(resultDeck)
    expect(new Set(resultIds).size).toBe(resultIds.length)
    expect(collisionIds.every(id => resultIds.includes(id))).toBe(true)
  })

  it('returns the original path object when the coordinate sequence is unchanged', () => {
    const oldPoints = [{ x: 2 * U, y: 2 * U }, { x: 5 * U, y: 2 * U }]
    const { deck, route } = directRouteDeck(oldPoints)
    const result = routeDirectCanonicalPath({
      deck, route, start: oldPoints[0], end: oldPoints[1],
    })

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    expect(result.path).toBe(route.path)
  })

  it('preserves a collinear internal locked point record when the route changes', () => {
    const start = { x: 2 * U, y: 2 * U }
    const lockedPosition = { x: 5 * U, y: 2 * U }
    const end = { x: 9 * U, y: 2 * U }
    const points = [
      { id: stableId('protected-start'), position: start, locked: false },
      { id: stableId('old-auto-before-a'), position: { x: 2 * U, y: 3 * U }, locked: false },
      { id: stableId('old-auto-before-b'), position: { x: 5 * U, y: 3 * U }, locked: false },
      { id: stableId('protected-locked'), position: lockedPosition, locked: true },
      { id: stableId('old-auto-after-a'), position: { x: 5 * U, y: 3 * U }, locked: false },
      { id: stableId('old-auto-after-b'), position: { x: 9 * U, y: 3 * U }, locked: false },
      { id: stableId('protected-end'), position: end, locked: false },
    ]
    const base = directRouteDeck(points.map(point => point.position))
    const { deck, route } = withRoutePath(base.deck, points)
    const oldLocked = route.path.points.find(point => point.locked)!

    const result = routeDirectCanonicalPath({ deck, route, start, end })

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    expect(result.path).not.toBe(route.path)
    expect(result.path.points.map(point => point.position)).toEqual([start, lockedPosition, end])
    const newLocked = result.path.points.find(point => point.id === oldLocked.id)
    expect(newLocked).toBe(oldLocked)
    expect(JSON.stringify(newLocked)).toBe(JSON.stringify(oldLocked))
    expect(result.path.points[0].id).toBe(points[0].id)
    expect(result.path.points[result.path.points.length - 1].id).toBe(points[points.length - 1].id)
  })

  it('preserves every internal locked point record when a route with two locks changes', () => {
    const points = [
      { id: stableId('identity-two-start'), position: { x: 2 * U, y: 2 * U }, locked: false },
      { id: stableId('identity-two-first'), position: { x: 4 * U, y: 6 * U }, locked: true },
      { id: stableId('identity-two-second'), position: { x: 8 * U, y: 3 * U }, locked: true },
      { id: stableId('identity-two-end'), position: { x: 10 * U, y: 8 * U }, locked: false },
    ]
    const base = directRouteDeck(points.map(point => point.position))
    const { deck, route } = withRoutePath(base.deck, points)
    const oldLocked = route.path.points.filter(point => point.locked)

    const result = routeDirectCanonicalPath({
      deck,
      route,
      start: points[0].position,
      end: points[points.length - 1].position,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    expect(result.path).not.toBe(route.path)
    for (const sourcePoint of oldLocked) {
      expect(result.path.points.find(point => point.id === sourcePoint.id)).toBe(sourcePoint)
    }
  })

  it('preserves an endpoint ID when its routed coordinate changes', () => {
    const sourceStart = { x: 2 * U, y: 2 * U }
    const movedStart = { x: 2 * U, y: 3 * U }
    const end = { x: 8 * U, y: 2 * U }
    const { deck, route } = directRouteDeck([sourceStart, end])

    const result = routeDirectCanonicalPath({ deck, route, start: movedStart, end })

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    expect(result.path.points[0]).toMatchObject({
      id: route.path.points[0].id,
      position: movedStart,
    })
  })

  it('returns the original path object when coordinates and locks are unchanged', () => {
    const points = [
      { id: stableId('unchanged-locked-start'), position: { x: 2 * U, y: 2 * U }, locked: false },
      { id: stableId('unchanged-locked-middle'), position: { x: 5 * U, y: 2 * U }, locked: true },
      { id: stableId('unchanged-locked-end'), position: { x: 9 * U, y: 2 * U }, locked: false },
    ]
    const base = directRouteDeck(points.map(point => point.position))
    const { deck, route } = withRoutePath(base.deck, points)

    const result = routeDirectCanonicalPath({
      deck,
      route,
      start: points[0].position,
      end: points[points.length - 1].position,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    expect(result.path).toBe(route.path)
  })

  it.each([
    ['one', [
      { id: stableId('locked-one-start'), position: { x: 2 * U, y: 2 * U }, locked: false },
      { id: stableId('locked-one-middle'), position: { x: 5 * U, y: 4 * U }, locked: true },
      { id: stableId('locked-one-end'), position: { x: 9 * U, y: 7 * U }, locked: false },
    ]],
    ['two', [
      { id: stableId('locked-two-start'), position: { x: 2 * U, y: 2 * U }, locked: false },
      { id: stableId('locked-two-first'), position: { x: 4 * U, y: 6 * U }, locked: true },
      { id: stableId('locked-two-second'), position: { x: 8 * U, y: 3 * U }, locked: true },
      { id: stableId('locked-two-end'), position: { x: 10 * U, y: 8 * U }, locked: false },
    ]],
  ] as const)('visits %s internal locked waypoint set in source order', (_, points) => {
    const base = directRouteDeck(points.map(point => point.position))
    const { deck, route } = withRoutePath(base.deck, points)
    const start = points[0].position
    const end = points[points.length - 1].position
    const locked = route.path.points.filter(point => point.locked)

    const result = routeDirectCanonicalPath({ deck, route, start, end })

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    expect(result.path.points.filter(point => point.locked).map(point => point.position))
      .toEqual(locked.map(point => point.position))
    expectCanonicalPath(result.path)
  })

  it('routes an off-lattice locked waypoint orthogonally and deterministically', () => {
    const points = [
      { id: stableId('off-lattice-start'), position: { x: 2 * U, y: 2 * U }, locked: false },
      { id: stableId('off-lattice-locked'), position: { x: 8 * U + 1, y: 5 * U }, locked: true },
      { id: stableId('off-lattice-end'), position: { x: 10 * U, y: 8 * U }, locked: false },
    ] as const
    const base = directRouteDeck(points.map(point => point.position))
    const { deck, route } = withRoutePath(base.deck, points)
    const request = {
      deck,
      route,
      start: points[0].position,
      end: points[points.length - 1].position,
    }

    const first = routeDirectCanonicalPath(request)
    const second = routeDirectCanonicalPath(request)

    expect(first.ok).toBe(true)
    if (!first.ok) throw new Error(first.message)
    expect(first.path.points.filter(point => point.locked).map(point => point.position))
      .toEqual([points[1].position])
    expectCanonicalPath(first.path)
    expect(JSON.stringify(second)).toBe(JSON.stringify(first))
  })

  it('does not let an internal terminal borrow an outer endpoint portal', () => {
    const document = createDirectRerouteFixture()
    const sourceDeck = document.decks[0]
    const blocker: Room = {
      id: stableId('room-internal-terminal'),
      type: 'generic',
      name: 'Internal terminal room',
      geometry: { kind: 'rect', x: 7 * U, y: 4 * U, width: 2 * U, height: 2 * U },
      ports: [],
      exterior: false,
      tags: [],
    }
    const points = [
      sourceDeck.routes[0].path.points[0],
      { id: stableId('locked-inside-room'), position: { x: 8 * U, y: 5 * U }, locked: true },
      sourceDeck.routes[0].path.points[sourceDeck.routes[0].path.points.length - 1],
    ]
    const { deck, route } = withRoutePath({ ...sourceDeck, rooms: [...sourceDeck.rooms, blocker] }, points)
    const start = points[0].position
    const end = points[points.length - 1].position

    expect(routeDirectCanonicalPath({ deck, route, start, end })).toMatchObject({
      ok: false,
      code: 'route-no-path',
      context: {
        reason: 'obstacle',
        span: { start, end: points[1].position },
      },
    })
  })

  it('preflights a later coincident pair before an earlier span search can fail', () => {
    const start = { x: 2 * U, y: 6 * U }
    const repeatedPosition = { x: 9 * U, y: 6 * U }
    const end = { x: 10 * U, y: 6 * U }
    const barrier: StructuralVoid = {
      id: stableId('void-before-coincident-pair'),
      kind: 'keepout',
      geometry: canonicalRectangle(5 * U, U, 6 * U, 12 * U),
      traversable: false,
      visibleToPlayer: true,
    }
    const points = [
      { id: stableId('preflight-start'), position: start, locked: false },
      { id: stableId('preflight-first-locked'), position: repeatedPosition, locked: true },
      { id: stableId('preflight-intervening-auto'), position: end, locked: false },
      { id: stableId('preflight-second-locked'), position: repeatedPosition, locked: true },
      { id: stableId('preflight-end'), position: end, locked: false },
    ]
    const base = directRouteDeck(points.map(point => point.position), {
      structuralVoids: [barrier],
    })
    const { deck, route } = withRoutePath(base.deck, points)

    expect(routeDirectCanonicalPath({ deck, route, start, end })).toMatchObject({
      ok: false,
      code: 'route-no-path',
      context: {
        reason: 'obstacle',
        span: { start: repeatedPosition, end: repeatedPosition },
      },
    })
  })

  it.each([
    ['the start coordinate', [
      { id: stableId('repeat-start'), position: { x: 2 * U, y: 2 * U }, locked: false },
      { id: stableId('repeat-start-locked'), position: { x: 2 * U, y: 2 * U }, locked: true },
      { id: stableId('repeat-start-end'), position: { x: 8 * U, y: 2 * U }, locked: false },
    ], { x: 2 * U, y: 2 * U }],
    ['the previous locked coordinate after intervening source edges', [
      { id: stableId('repeat-locked-start'), position: { x: 2 * U, y: 2 * U }, locked: false },
      { id: stableId('repeat-locked-first'), position: { x: 4 * U, y: 2 * U }, locked: true },
      { id: stableId('repeat-locked-auto'), position: { x: 6 * U, y: 2 * U }, locked: false },
      { id: stableId('repeat-locked-second'), position: { x: 4 * U, y: 2 * U }, locked: true },
      { id: stableId('repeat-locked-end'), position: { x: 8 * U, y: 2 * U }, locked: false },
    ], { x: 4 * U, y: 2 * U }],
  ] as const)('reports the first coincident required span at %s', (_, points, repeatedPosition) => {
    const base = directRouteDeck(points.map(point => point.position))
    const { deck, route } = withRoutePath(base.deck, points)

    const result = routeDirectCanonicalPath({
      deck,
      route,
      start: points[0].position,
      end: points[points.length - 1].position,
    })

    expect(result).toMatchObject({
      ok: false,
      code: 'route-no-path',
      context: {
        reason: 'obstacle',
        span: { start: repeatedPosition, end: repeatedPosition },
      },
    })
  })

  it('rejects coincident terminals instead of constructing a one-point path', () => {
    const oldPoints = [{ x: 2 * U, y: 2 * U }, { x: 4 * U, y: 2 * U }]
    const { deck, route } = directRouteDeck(oldPoints)
    expectCanonicalPath(route.path)

    expect(routeDirectCanonicalPath({
      deck,
      route,
      start: oldPoints[0],
      end: oldPoints[0],
    })).toEqual({
      ok: false,
      code: 'route-no-path',
      message: 'No canonical path for route route-direct: obstacle',
      context: {
        deckId: stableId('deck-main'),
        routeId: stableId('route-direct'),
        span: { start: oldPoints[0], end: oldPoints[0] },
        reason: 'obstacle',
        blockerEntityIds: [],
        repairHints: ['cancel', 'move-room'],
      },
    })
  })

  it('attributes coincident terminals outside the eroded envelope before zero length', () => {
    const oldPoints = [{ x: U, y: 2 * U }, { x: 4 * U, y: 2 * U }]
    const { deck, route } = directRouteDeck(oldPoints)

    expect(routeDirectCanonicalPath({
      deck,
      route,
      start: oldPoints[0],
      end: oldPoints[0],
    })).toMatchObject({
      ok: false,
      code: 'route-no-path',
      context: {
        reason: 'outside-envelope',
        blockerEntityIds: [],
        repairHints: ['cancel', 'move-room'],
      },
    })
  })

  it('attributes coincident terminals in blocking voids before zero length', () => {
    const terminal = { x: 2 * U, y: 2 * U }
    const oldPoints = [terminal, { x: 4 * U, y: 2 * U }]
    const voids: StructuralVoid[] = ['void-z', 'void-a'].map(id => ({
      id: stableId(id),
      kind: 'keepout',
      geometry: canonicalRectangle(U, U, 3 * U, 3 * U),
      traversable: false,
      visibleToPlayer: true,
    }))
    const { deck, route } = directRouteDeck(oldPoints, { structuralVoids: voids })

    expect(routeDirectCanonicalPath({
      deck, route, start: terminal, end: terminal,
    })).toMatchObject({
      ok: false,
      code: 'route-no-path',
      context: {
        reason: 'structural-void',
        blockerEntityIds: ['void-a', 'void-z'],
        repairHints: ['cancel', 'move-room'],
      },
    })
  })

  it('returns blocked-stub for a wall terminal too close to its room corner', () => {
    const document = createDirectRerouteFixture()
    const deck = document.decks[0]
    const route = { ...deck.routes[0], width: U }
    const result = routeDirectCanonicalPath({
      deck,
      route,
      start: { x: 4 * U, y: 3 * U },
      end: { x: 12 * U, y: 5 * U },
    })

    expect(result).toEqual({
      ok: false,
      code: 'route-no-path',
      message: 'No canonical path for route route-direct: blocked-stub',
      context: {
        deckId: stableId('deck-main'),
        routeId: stableId('route-direct'),
        span: { start: { x: 4 * U, y: 3 * U }, end: { x: 12 * U, y: 5 * U } },
        reason: 'blocked-stub',
        blockerEntityIds: [],
        repairHints: ['cancel', 'move-room'],
      },
    })
  })

  it.each([
    ['free', { kind: 'free', position: { x: 2 * U + 1, y: 2 * U } }],
    ['junction', { kind: 'junction', junctionId: stableId('blocked-outer-junction') }],
    ['corridorPoint', {
      kind: 'corridorPoint',
      corridorId: stableId('blocked-outer-corridor'),
      segmentId: stableId('blocked-outer-segment'),
      offset: 0.5,
    }],
  ] satisfies readonly (readonly [string, RouteAnchor])[])(
    'preserves blocked-stub for a blocked portal-less %s outer endpoint',
    (_, startAnchor) => {
      const start = { x: 2 * U + 1, y: 2 * U }
      const end = { x: 8 * U, y: 2 * U }
      const blocker: Room = {
        id: stableId('room-blocked-outer-terminal'),
        type: 'generic',
        name: 'Blocked outer terminal',
        geometry: { kind: 'rect', x: U, y: U, width: 2 * U, height: 2 * U },
        ports: [],
        exterior: false,
        tags: [],
      }
      const base = directRouteDeck([start, end], { rooms: [blocker] })
      const route = { ...base.route, startAnchor }
      const deck = { ...base.deck, routes: [route] }

      expect(routeDirectCanonicalPath({ deck, route, start, end })).toMatchObject({
        ok: false,
        code: 'route-no-path',
        context: {
          reason: 'blocked-stub',
          span: { start, end },
        },
      })
    },
  )

  it('attributes a terminal outside the eroded envelope deterministically', () => {
    const oldPoints = [{ x: U, y: 2 * U }, { x: 4 * U, y: 2 * U }]
    const { deck, route } = directRouteDeck(oldPoints)

    expect(routeDirectCanonicalPath({
      deck, route, start: oldPoints[0], end: oldPoints[1],
    })).toMatchObject({
      ok: false,
      code: 'route-no-path',
      context: {
        reason: 'outside-envelope',
        blockerEntityIds: [],
        repairHints: ['cancel', 'move-room'],
      },
    })
  })

  it('returns stable sorted structural-void blockers for a terminal connector', () => {
    const voids: StructuralVoid[] = ['void-z', 'void-a'].map(id => ({
      id: stableId(id),
      kind: 'keepout',
      geometry: canonicalRectangle(4 * U, 4 * U, 6 * U, 6 * U),
      traversable: false,
      visibleToPlayer: true,
    }))
    const document = createDirectRerouteFixture({ structuralVoids: voids })
    const deck = document.decks[0]
    const route = { ...deck.routes[0], width: 1 }
    const request = {
      route,
      start: { x: 4 * U, y: 5 * U },
      end: { x: 12 * U, y: 5 * U },
    }
    const forward = routeDirectCanonicalPath({ deck, ...request })
    const reversed = routeDirectCanonicalPath({
      deck: { ...deck, structuralVoids: [...voids].reverse() }, ...request,
    })

    expect(reversed).toEqual(forward)
    expect(forward).toMatchObject({
      ok: false,
      context: {
        reason: 'structural-void',
        blockerEntityIds: ['void-a', 'void-z'],
        repairHints: ['cancel', 'move-room'],
      },
    })
  })

  it('returns obstacle with no blockers when bounded A* exhausts the envelope', () => {
    const barrier: StructuralVoid = {
      id: stableId('void-barrier'),
      kind: 'keepout',
      geometry: canonicalRectangle(5 * U, U, 6 * U, 12 * U),
      traversable: false,
      visibleToPlayer: true,
    }
    const oldPoints = [{ x: 2 * U, y: 6 * U }, { x: 9 * U, y: 6 * U }]
    const { deck, route } = directRouteDeck(oldPoints, { structuralVoids: [barrier] })
    const result = routeDirectCanonicalPath({
      deck, route, start: oldPoints[0], end: oldPoints[1],
    })

    expect(result).toMatchObject({
      ok: false,
      code: 'route-no-path',
      context: {
        span: { start: oldPoints[0], end: oldPoints[1] },
        reason: 'obstacle',
        blockerEntityIds: [],
        repairHints: ['cancel', 'move-room'],
      },
    })
  })

  it('atomically rejects an open route that exceeds the deterministic expansion budget', () => {
    const edgeCount = EXPECTED_CANONICAL_ROUTE_MAX_EXPANSIONS + 1
    const start = { x: 2 * U, y: 2 * U }
    const end = { x: (edgeCount + 2) * U, y: 2 * U }
    const { deck, route } = directRouteDeck([start, end], {
      envelope: canonicalRectangle(U, U, (edgeCount + 3) * U, 3 * U),
    })
    const request = { deck, route, start, end }
    const expected = {
      ok: false,
      code: 'route-no-path',
      message: 'Canonical routing search budget exhausted for route route-direct',
      context: {
        deckId: stableId('deck-main'),
        routeId: stableId('route-direct'),
        span: { start, end },
        reason: 'obstacle',
        blockerEntityIds: [],
        repairHints: ['cancel', 'move-room'],
      },
    }

    const first = routeDirectCanonicalPath(request)
    const second = routeDirectCanonicalPath(request)

    expect(first).toEqual(expected)
    expect(JSON.stringify(second)).toBe(JSON.stringify(first))
  })

  it('still returns a complete path after using the full live expansion budget', () => {
    const edgeCount = EXPECTED_CANONICAL_ROUTE_MAX_EXPANSIONS
    const start = { x: 2 * U, y: 2 * U }
    const end = { x: (edgeCount + 2) * U, y: 2 * U }
    const { deck, route } = directRouteDeck([start, end], {
      envelope: canonicalRectangle(U, U, (edgeCount + 3) * U, 3 * U),
    })

    expect(positions(routeDirectCanonicalPath({ deck, route, start, end }))).toEqual([start, end])
  })

  it('does not charge stale queue entries against the meaningful-work boundary', () => {
    const start = { x: 2 * U, y: 2 * U }
    const lockedPosition = { x: 4 * U, y: 4 * U }
    const fixture = (tailEdges: number) => {
      const end = { x: (4 + tailEdges) * U, y: 4 * U }
      const oldPositions = [
        start,
        { x: U, y: 2 * U },
        { x: U, y: 5 * U },
        { x: 5 * U, y: 5 * U },
        { x: 5 * U, y: 4 * U },
        lockedPosition,
        end,
      ]
      const base = directRouteDeck(oldPositions, {
        envelope: canonicalRectangle(U, U, (5 + tailEdges) * U, 6 * U),
      })
      return withRoutePath(base.deck, base.route.path.points.map((point, index) => ({
        ...point,
        locked: index === oldPositions.length - 2,
      })))
    }
    const exact = fixture(EXPECTED_CANONICAL_ROUTE_MAX_EXPANSIONS - 11)
    const over = fixture(EXPECTED_CANONICAL_ROUTE_MAX_EXPANSIONS - 10)
    const exactEnd = exact.route.path.points.at(-1)!.position
    const overEnd = over.route.path.points.at(-1)!.position

    expect(positions(routeDirectCanonicalPath({
      ...exact, start, end: exactEnd,
    }))).toEqual([start, { x: 4 * U, y: 2 * U }, lockedPosition, exactEnd])
    expect(routeDirectCanonicalPath({
      ...over, start, end: overEnd,
    })).toMatchObject({
      ok: false,
      code: 'route-no-path',
      message: 'Canonical routing search budget exhausted for route route-direct',
      context: {
        reason: 'obstacle',
        span: { start: lockedPosition, end: overEnd },
      },
    })
  })

  it('fails when the shared budget expires before every legal connector pair is evaluated', () => {
    const edgeCount = EXPECTED_CANONICAL_ROUTE_MAX_EXPANSIONS
    const start = { x: 2 * U + 1, y: 2 * U + 1 }
    const end = { x: (edgeCount + 2) * U + 1, y: 2 * U + 1 }
    const { deck, route } = directRouteDeck([start, end], {
      envelope: canonicalRectangle(U, U, (edgeCount + 3) * U, 3 * U),
    })

    expect(routeDirectCanonicalPath({ deck, route, start, end })).toEqual({
      ok: false,
      code: 'route-no-path',
      message: 'Canonical routing search budget exhausted for route route-direct',
      context: {
        deckId: stableId('deck-main'),
        routeId: stableId('route-direct'),
        span: { start, end },
        reason: 'obstacle',
        blockerEntityIds: [],
        repairHints: ['cancel', 'move-room'],
      },
    })
  })

  it('shares the full live expansion budget across locked spans', () => {
    const edgeCount = EXPECTED_CANONICAL_ROUTE_MAX_EXPANSIONS
    const start = { x: 2 * U, y: 2 * U }
    const lockedPosition = { x: 3 * U, y: 2 * U }
    const end = { x: (edgeCount + 2) * U, y: 2 * U }
    const base = directRouteDeck([start, lockedPosition, end], {
      envelope: canonicalRectangle(U, U, (edgeCount + 3) * U, 3 * U),
    })
    const { deck, route } = withRoutePath(base.deck, [
      { ...base.route.path.points[0], position: start },
      { ...base.route.path.points[1], position: lockedPosition, locked: true },
      { ...base.route.path.points[2], position: end },
    ])

    const result = routeDirectCanonicalPath({ deck, route, start, end })

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    expect(result.path.points.filter(point => point.locked).map(point => point.position))
      .toEqual([lockedPosition])
    expectCanonicalPath(result.path)
  })

  it('attributes aggregate locked-span budget exhaustion to the later span', () => {
    const edgeCount = EXPECTED_CANONICAL_ROUTE_MAX_EXPANSIONS + 1
    const start = { x: 2 * U, y: 2 * U }
    const lockedPosition = { x: 3 * U, y: 2 * U }
    const end = { x: (edgeCount + 2) * U, y: 2 * U }
    const base = directRouteDeck([start, lockedPosition, end], {
      envelope: canonicalRectangle(U, U, (edgeCount + 3) * U, 3 * U),
    })
    const { deck, route } = withRoutePath(base.deck, [
      { ...base.route.path.points[0], position: start },
      { ...base.route.path.points[1], position: lockedPosition, locked: true },
      { ...base.route.path.points[2], position: end },
    ])

    expect(routeDirectCanonicalPath({ deck, route, start, end })).toMatchObject({
      ok: false,
      code: 'route-no-path',
      context: {
        reason: 'obstacle',
        span: { start: lockedPosition, end },
      },
    })
  })

  it('bounds deterministic no-path search on a moderate lattice', () => {
    const sizes = process.env.BENCHMARK_CANONICAL_ROUTER === '1' ? [40, 80] : [24]
    for (const size of sizes) {
      const middle = Math.floor(size / 2)
      const y = middle * U
      const oldPoints = [{ x: 2 * U, y }, { x: size * U, y }]
      const barrier: StructuralVoid = {
        id: stableId('void-benchmark-barrier'),
        kind: 'keepout',
        geometry: canonicalRectangle(middle * U, U, (middle + 1) * U, (size + 1) * U),
        traversable: false,
        visibleToPlayer: true,
      }
      const { deck, route } = directRouteDeck(oldPoints, {
        envelope: canonicalRectangle(U, U, (size + 1) * U, (size + 1) * U),
        structuralVoids: [barrier],
      })
      const startedAt = performance.now()
      const result = routeDirectCanonicalPath({
        deck, route, start: oldPoints[0], end: oldPoints[1],
      })
      const elapsed = performance.now() - startedAt

      expect(result).toMatchObject({
        ok: false,
        context: { reason: 'obstacle', blockerEntityIds: [] },
      })
      if (process.env.BENCHMARK_CANONICAL_ROUTER === '1') {
        console.info(`canonical-router no-path ${size}x${size}: ${elapsed.toFixed(1)}ms`)
      }
    }
  }, 30_000)

  it('does not expand previous-edge reuse proportional to huge coordinate spans', () => {
    const start = { x: 2 * U, y: 4 * U }
    const end = { x: 4 * U, y: 5 * U }
    const farX = 500_000_000
    const { deck, route } = directRouteDeck([
      start,
      { x: farX, y: start.y },
      { x: farX, y: end.y },
      end,
    ])
    const startedAt = performance.now()

    expect(positions(routeDirectCanonicalPath({ deck, route, start, end }))).toEqual([
      start,
      { x: end.x, y: start.y },
      end,
    ])
    if (process.env.BENCHMARK_CANONICAL_ROUTER === '1') {
      console.info(`canonical-router huge-span: ${(performance.now() - startedAt).toFixed(1)}ms`)
    }
  }, 2_000)
})

describe('canonical static geometry cache', () => {
  it('reuses hash/deck entries and misses changed hashes', () => {
    const document = createDirectRerouteFixture()
    const deck = document.decks[0]
    const cache = createCanonicalRoutingGeometryCache()
    const first = cache.get('hash-0', deck)
    expect(cache.get('hash-0', deck)).toBe(first)
    expect(cache.get('changed-hash', deck)).not.toBe(first)
  })

  it('replaces a colliding hash/deck entry when the exact source deck changes', () => {
    const deck = createDirectRerouteFixture().decks[0]
    const cache = createCanonicalRoutingGeometryCache()
    const first = cache.get('colliding-hash', deck)
    const changedDeck = {
      ...deck,
      facilityEnvelope: {
        ...deck.facilityEnvelope,
        geometry: canonicalRectangle(0, 0, 15 * U, 12 * U),
      },
    }

    const replacement = cache.get('colliding-hash', changedDeck)

    expect(replacement).not.toBe(first)
    expect(replacement.envelope).toEqual(canonicalRectangle(0, 0, 15 * U, 12 * U))
    expect(cache.size).toBe(1)
    expect(cache.get('colliding-hash', changedDeck)).toBe(replacement)
  })

  it('evicts exactly the oldest entry when inserting the ninth default entry', () => {
    const deck = createDirectRerouteFixture().decks[0]
    const cache = createCanonicalRoutingGeometryCache()
    const oldest = cache.get('hash-0', deck)
    const retained = cache.get('hash-1', deck)
    for (let index = 2; index < 8; index += 1) cache.get(`hash-${index}`, deck)
    expect(cache.size).toBe(8)
    cache.get('hash-8', deck)
    expect(cache.size).toBe(8)
    expect(cache.get('hash-1', deck)).toBe(retained)
    expect(cache.get('hash-0', deck)).not.toBe(oldest)
  })

  it('records only deck-intrinsic locked route layers in static geometry', () => {
    const document = createDirectRerouteFixture()
    const deck = document.decks[0]
    const unrelated = deck.routes[1]
    const deckWithLockedLayer = {
      ...deck,
      routes: [deck.routes[0], { ...unrelated, layerId: stableId('layer-locked') }],
      layers: [
        { ...deck.layers[0], elements: [{ kind: 'route' as const, id: deck.routes[0].id }] },
        {
          ...deck.layers[0],
          id: stableId('layer-locked'),
          locked: true,
          elements: [{ kind: 'route' as const, id: unrelated.id }],
        },
      ],
    }
    const geometry = createCanonicalRoutingGeometryCache().get('hash', deckWithLockedLayer)
    expect(geometry.lockedRouteIds).toEqual([stableId('route-unrelated')])
    expect(createRouteSegmentTraversabilityPredicate({
      geometry: { ...geometry },
      route: deckWithLockedLayer.routes[0],
      deckRoutes: deckWithLockedLayer.routes,
      deckLayers: deckWithLockedLayer.layers,
    })({ x: 2560, y: 4096 }, { x: 2560, y: 5120 })).toBe(false)
    expect(JSON.stringify(document)).not.toContain('lockedRouteIds')
  })

  it('supports a bounded custom capacity', () => {
    const deck = createDirectRerouteFixture().decks[0]
    const cache = createCanonicalRoutingGeometryCache(1)
    cache.get('a', deck)
    cache.get('b', deck)
    expect(cache.size).toBe(1)
  })
})

function movedRoomDeck(
  document: MapDocumentV2,
  roomId: string,
  delta: { readonly x: number; readonly y: number },
): MapDeck {
  const deck = document.decks[0]
  return {
    ...deck,
    rooms: deck.rooms.map(room => {
      if (room.id !== roomId) return room
      if (room.geometry.kind !== 'rect') throw new Error('Fixture room must be rectangular')
      return {
        ...room,
        geometry: {
          ...room.geometry,
          x: room.geometry.x + delta.x,
          y: room.geometry.y + delta.y,
        },
      }
    }),
  }
}

function fractionalRoomPortDeck(document: MapDocumentV2): MapDeck {
  const moved = movedRoomDeck(document, 'room-left', { x: U, y: 0 })
  return {
    ...moved,
    rooms: moved.rooms.map(room => room.id === 'room-left' && room.geometry.kind === 'rect'
      ? { ...room, geometry: { ...room.geometry, height: 2049 } }
      : room),
  }
}

describe('dirty canonical room rerouting', () => {
  const isolatedCache = () => createCanonicalRoutingGeometryCache()

  it('reserves imported automatic IDs while replacing two dirty routes in lexical order', () => {
    const generatedBase = stableId('path-point-route-collision-only-reroute-718d90c4-1')
    const source = createDirectRerouteFixture({ collisionOnlyRoute: true })
    const sourceDeck = source.decks[0]
    const original = normalizeMapDocumentV2({
      ...source,
      decks: [{
        ...sourceDeck,
        routes: sourceDeck.routes.map(route => route.id === 'route-direct'
          ? {
              ...route,
              path: {
                kind: 'orthogonal' as const,
                points: [
                  route.path.points[0],
                  {
                    id: generatedBase,
                    position: { x: 8 * U, y: 5 * U },
                    locked: false,
                  },
                  route.path.points.at(-1)!,
                ],
                segmentIds: [stableId('direct-imported-a'), stableId('direct-imported-b')],
              },
            }
          : route),
      }],
    })
    const candidate = movedRoomDeck(original, 'room-left', { x: 4 * U, y: 0 })
    const first = rerouteCanonicalRoomRoutes(
      original, candidate, stableId('room-left'), isolatedCache(),
    )
    const second = rerouteCanonicalRoomRoutes(
      original, candidate, stableId('room-left'), isolatedCache(),
    )

    expect(first.ok).toBe(true)
    if (!first.ok) throw new Error(first.message)
    expect(first.dirtyRouteIds).toEqual(['route-collision-only', 'route-direct'])
    for (const routeId of first.dirtyRouteIds) {
      const route = first.deck.routes.find(candidateRoute => candidateRoute.id === routeId)!
      expectCanonicalPath(route.path)
      const candidateRoute = candidate.routes.find(routeCandidate => routeCandidate.id === routeId)!
      expect(route.path).not.toEqual(candidateRoute.path)
    }
    const earlier = first.deck.routes.find(route => route.id === 'route-collision-only')!
    expect(earlier.path.points[1].id).toBe(`${generatedBase}-1`)
    expect(JSON.stringify(second)).toBe(JSON.stringify(first))
    const resultIds = mapDeckStableIds(first.deck)
    expect(new Set(resultIds).size).toBe(resultIds.length)
  })

  it('reroutes the sorted union of attached and new-collision routes only', () => {
    const original = createDirectRerouteFixture({ collisionOnlyRoute: true })
    const candidate = movedRoomDeck(original, 'room-left', { x: 4 * U, y: 0 })
    const originalJson = JSON.stringify(original)
    const candidateJson = JSON.stringify(candidate)
    const unrelatedJson = JSON.stringify(
      candidate.routes.find(route => route.id === 'route-unrelated'),
    )

    const result = rerouteCanonicalRoomRoutes(
      original, candidate, stableId('room-left'), isolatedCache(),
    )

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    expect(result.dirtyRouteIds).toEqual(['route-collision-only', 'route-direct'])
    expect(result.deck).not.toBe(candidate)
    expect(result.deck.routes).not.toBe(candidate.routes)
    expect(result.deck.rooms).toBe(candidate.rooms)
    expect(result.deck.layers).toBe(candidate.layers)
    expect(result.deck.facilityEnvelope).toBe(candidate.facilityEnvelope)
    expect(result.deck.structuralVoids).toBe(candidate.structuralVoids)
    expect(result.deck.doors).toBe(candidate.doors)
    expect(result.deck.junctions).toBe(candidate.junctions)
    const resultUnrelated = result.deck.routes.find(route => route.id === 'route-unrelated')
    const candidateUnrelated = candidate.routes.find(route => route.id === 'route-unrelated')
    expect(resultUnrelated).toBe(candidateUnrelated)
    expect(JSON.stringify(resultUnrelated)).toBe(unrelatedJson)
    expect(result.deck.routes.find(route => route.id === 'route-direct'))
      .not.toBe(candidate.routes.find(route => route.id === 'route-direct'))
    expect(result.deck.routes.find(route => route.id === 'route-collision-only'))
      .not.toBe(candidate.routes.find(route => route.id === 'route-collision-only'))
    expect(JSON.stringify(result.deck.routes.find(route => route.id === 'route-direct')?.path))
      .not.toBe(JSON.stringify(candidate.routes.find(route => route.id === 'route-direct')?.path))
    expect(JSON.stringify(result.deck.routes.find(route => route.id === 'route-collision-only')?.path))
      .not.toBe(JSON.stringify(candidate.routes.find(route => route.id === 'route-collision-only')?.path))
    expect(JSON.stringify(original)).toBe(originalJson)
    expect(JSON.stringify(candidate)).toBe(candidateJson)
  })

  it('uses the candidate envelope rather than the cached original envelope', () => {
    const original = createDirectRerouteFixture()
    const moved = movedRoomDeck(original, 'room-left', { x: 0, y: U })
    const candidate = {
      ...moved,
      facilityEnvelope: {
        ...moved.facilityEnvelope,
        geometry: canonicalRectangle(0, 0, 11 * U, 12 * U),
      },
    }

    expect(rerouteCanonicalRoomRoutes(
      original, candidate, stableId('room-left'), isolatedCache(),
    )).toMatchObject({
      ok: false,
      code: 'route-no-path',
      context: { routeId: 'route-direct', reason: 'outside-envelope' },
    })
  })

  it('uses candidate structural voids that are absent from the cached original deck', () => {
    const original = createDirectRerouteFixture()
    const moved = movedRoomDeck(original, 'room-left', { x: 0, y: U })
    const candidate = {
      ...moved,
      structuralVoids: [{
        id: stableId('candidate-void-barrier'),
        kind: 'keepout' as const,
        geometry: canonicalRectangle(8 * U, 0, 9 * U, 12 * U),
        traversable: false,
        visibleToPlayer: true,
      }],
    }

    expect(rerouteCanonicalRoomRoutes(
      original, candidate, stableId('room-left'), isolatedCache(),
    )).toMatchObject({
      ok: false,
      code: 'route-no-path',
      context: { routeId: 'route-direct', reason: 'obstacle' },
    })
  })

  it('uses every candidate room rather than overlaying only the changed room', () => {
    const original = createDirectRerouteFixture()
    const moved = movedRoomDeck(original, 'room-left', { x: 0, y: U })
    const blocker: Room = {
      id: stableId('candidate-room-barrier'),
      type: 'generic',
      name: 'Candidate barrier',
      geometry: { kind: 'rect', x: 8 * U, y: 0, width: U, height: 12 * U },
      ports: [],
      exterior: false,
      tags: [],
    }
    const candidate = { ...moved, rooms: [...moved.rooms, blocker] }

    expect(rerouteCanonicalRoomRoutes(
      original, candidate, stableId('room-left'), isolatedCache(),
    )).toMatchObject({
      ok: false,
      code: 'route-no-path',
      context: { routeId: 'route-direct', reason: 'obstacle' },
    })
  })

  it('atomically rejects a fractional resolved room-port terminal without throwing', () => {
    const original = createDirectRerouteFixture()
    const candidate = fractionalRoomPortDeck(original)
    const originalJson = JSON.stringify(original)
    const candidateJson = JSON.stringify(candidate)
    let result: ReturnType<typeof rerouteCanonicalRoomRoutes> | undefined

    expect(() => {
      result = rerouteCanonicalRoomRoutes(
        original, candidate, stableId('room-left'), isolatedCache(),
      )
    }).not.toThrow()
    expect(result).toEqual({
      ok: false,
      code: 'route-reconciliation-required',
      message: 'Route route-direct has an unsupported non-integer canonical anchor',
    })
    expect(JSON.stringify(original)).toBe(originalJson)
    expect(JSON.stringify(candidate)).toBe(candidateJson)
  })

  it('prioritizes a displaced locked endpoint over a fractional anchor rejection', () => {
    const original = createDirectRerouteFixture({ attachedLockedEndpoint: true })
    const candidate = fractionalRoomPortDeck(original)
    const originalJson = JSON.stringify(original)
    const candidateJson = JSON.stringify(candidate)

    expect(rerouteCanonicalRoomRoutes(
      original, candidate, stableId('room-left'), isolatedCache(),
    )).toEqual({
      ok: false,
      code: 'path-point-locked',
      message: 'Route route-direct contains a locked path point',
    })
    expect(JSON.stringify(original)).toBe(originalJson)
    expect(JSON.stringify(candidate)).toBe(candidateJson)
  })

  it('does not let an internal lock mask a fractional anchor rejection', () => {
    const original = createDirectRerouteFixture({ internalLockedPoint: true })
    const candidate = fractionalRoomPortDeck(original)

    expect(rerouteCanonicalRoomRoutes(
      original, candidate, stableId('room-left'), isolatedCache(),
    )).toEqual({
      ok: false,
      code: 'route-reconciliation-required',
      message: 'Route route-direct has an unsupported non-integer canonical anchor',
    })
  })

  it('does not expose an earlier lexical route replacement when a later locked span fails', () => {
    const original = createDirectRerouteFixture({
      collisionOnlyRoute: true,
      internalLockedPoint: true,
    })
    const moved = movedRoomDeck(original, 'room-left', { x: 4 * U, y: 0 })
    const unlockedOriginal = createDirectRerouteFixture({ collisionOnlyRoute: true })
    const successfulProbe = rerouteCanonicalRoomRoutes(
      unlockedOriginal,
      movedRoomDeck(unlockedOriginal, 'room-left', { x: 4 * U, y: 0 }),
      stableId('room-left'),
      isolatedCache(),
    )
    expect(successfulProbe.ok).toBe(true)
    if (!successfulProbe.ok) throw new Error(successfulProbe.message)
    expect(successfulProbe.deck.routes.find(route => route.id === 'route-collision-only')?.path)
      .not.toEqual(moved.routes.find(route => route.id === 'route-collision-only')?.path)

    const originalJson = JSON.stringify(original)
    const candidateJson = JSON.stringify(moved)
    const result = rerouteCanonicalRoomRoutes(
      original, moved, stableId('room-left'), isolatedCache(),
    )

    expect(result).toMatchObject({
      ok: false,
      code: 'route-no-path',
      context: {
        routeId: 'route-direct',
        reason: 'obstacle',
        span: { start: { x: 8 * U, y: 5 * U }, end: { x: 8 * U, y: 5 * U } },
      },
    })
    expect('deck' in result).toBe(false)
    expect(JSON.stringify(original)).toBe(originalJson)
    expect(JSON.stringify(moved)).toBe(candidateJson)
  })

  it('does not treat an earlier unlocked reroute as an obstacle to a later crossing route', () => {
    const original = createDirectRerouteFixture({
      collisionOnlyRoute: true,
    })
    const candidate = movedRoomDeck(original, 'room-left', { x: 4 * U, y: 0 })

    const result = rerouteCanonicalRoomRoutes(
      original, candidate, stableId('room-left'), isolatedCache(),
    )

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    const earlier = result.deck.routes.find(route => route.id === 'route-collision-only')!
    const later = result.deck.routes.find(route => route.id === 'route-direct')!
    expect(earlier.path).not.toEqual(
      candidate.routes.find(route => route.id === 'route-collision-only')!.path,
    )
    const pathsCross = earlier.path.points.slice(1).some((earlierEnd, earlierIndex) => {
      const earlierStart = earlier.path.points[earlierIndex].position
      if (earlierStart.x !== earlierEnd.position.x) return false
      return later.path.points.slice(1).some((laterEnd, laterIndex) => {
        const laterStart = later.path.points[laterIndex].position
        if (laterStart.y !== laterEnd.position.y) return false
        return earlierStart.x > Math.min(laterStart.x, laterEnd.position.x)
          && earlierStart.x < Math.max(laterStart.x, laterEnd.position.x)
          && laterStart.y > Math.min(earlierStart.y, earlierEnd.position.y)
          && laterStart.y < Math.max(earlierStart.y, earlierEnd.position.y)
      })
    })
    expect(pathsCross).toBe(true)
  })

  it('keeps routes intersecting only the old inflated room region in the dirty set', () => {
    const original = createDirectRerouteFixture({
      collisionOnlyRoute: true,
      collisionOnlyRouteRegion: 'old',
    })
    const candidate = movedRoomDeck(original, 'room-left', { x: 4 * U, y: 0 })

    const result = rerouteCanonicalRoomRoutes(
      original, candidate, stableId('room-left'), isolatedCache(),
    )

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    expect(result.dirtyRouteIds).toEqual(['route-collision-only', 'route-direct'])
    expect(result.deck.routes.find(route => route.id === 'route-collision-only'))
      .toBe(candidate.routes.find(route => route.id === 'route-collision-only'))
  })

  it('reroutes a moved room whose route terminates on an unchanged corridor point', () => {
    const original = createDirectRerouteFixture({ corridorPointTopology: 'incoming' })
    const candidate = movedRoomDeck(original, 'room-left', { x: 0, y: U })
    const originalJson = JSON.stringify(original)
    const candidateJson = JSON.stringify(candidate)

    const result = rerouteCanonicalRoomRoutes(
      original, candidate, stableId('room-left'), isolatedCache(),
    )

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    const direct = result.deck.routes.find(route => route.id === 'route-direct')!
    expect(direct.endAnchor).toEqual({
      kind: 'corridorPoint',
      corridorId: 'route-topology-source',
      segmentId: 'topology-source-segment',
      offset: 0.5,
    })
    expect(direct.path.points[0].position).toEqual({ x: 4 * U, y: 6 * U })
    expect(direct.path.points.at(-1)?.position).toEqual({ x: 10 * U, y: 5 * U })
    expect(result.deck.routes.find(route => route.id === 'route-topology-source'))
      .toBe(candidate.routes.find(route => route.id === 'route-topology-source'))
    expect(() => normalizeMapDocumentV2({ ...original, decks: [result.deck] })).not.toThrow()
    expect(JSON.stringify(original)).toBe(originalJson)
    expect(JSON.stringify(candidate)).toBe(candidateJson)
  })

  it.each(['outgoing', 'transitive'] as const)(
    'atomically rejects %s topology when an interior corridor attachment leaves its source path',
    corridorPointTopology => {
      const original = createDirectRerouteFixture({ corridorPointTopology })
      const candidate = movedRoomDeck(original, 'room-left', { x: 0, y: U })
      const candidateJson = JSON.stringify(candidate)

      expect(rerouteCanonicalRoomRoutes(
        original, candidate, stableId('room-left'), isolatedCache(),
      )).toEqual({
        ok: false,
        code: 'route-reconciliation-required',
        message: 'Route route-topology-dependent corridor-point attachment no longer lies on route-direct',
      })
      expect(JSON.stringify(candidate)).toBe(candidateJson)
    },
  )

  it.each(['route-topology-dependent', 'route-direct'] as const)(
    'rejects corridor anchor remap when connections are locked on %s',
    lockedRouteId => {
      const base = createDirectRerouteFixture({
        corridorPointTopology: 'outgoing',
        internalLockedPoint: true,
      })
      const original = normalizeMapDocumentV2({
        ...base,
        locks: [...base.locks, {
          id: stableId(`connections-lock-${lockedRouteId}`),
          scope: 'connections',
          target: {
            kind: 'entity',
            deckId: stableId('deck-main'),
            entityKind: 'route',
            entityId: stableId(lockedRouteId),
          },
        }],
      })
      const candidate = movedRoomDeck(original, 'room-left', { x: 0, y: U })
      const originalJson = JSON.stringify(original)
      const candidateJson = JSON.stringify(candidate)

      expect(rerouteCanonicalRoomRoutes(
        original, candidate, stableId('room-left'), isolatedCache(),
      )).toEqual({
        ok: false,
        code: 'document-locked',
        message: 'Entity is locked',
      })
      expect(JSON.stringify(original)).toBe(originalJson)
      expect(JSON.stringify(candidate)).toBe(candidateJson)
    },
  )

  it('rejects a corridor offset that cannot reconstruct its integer attachment exactly', () => {
    const base = createDirectRerouteFixture({ corridorPointTopology: 'outgoing' })
    const deck = base.decks[0]
    const direct = deck.routes.find(route => route.id === 'route-direct')!
    const dependent = deck.routes.find(route => route.id === 'route-topology-dependent')!
    const original = normalizeMapDocumentV2({
      ...base,
      decks: [{
        ...deck,
        facilityEnvelope: {
          ...deck.facilityEnvelope,
          geometry: canonicalRectangle(-2048, 0, 14336, 6144),
        },
        rooms: deck.rooms.map(room => room.id === 'room-left'
          ? {
              ...room,
              geometry: { kind: 'rect', x: -1280, y: 512, width: 1024, height: 2048 },
            }
          : {
              ...room,
              geometry: { kind: 'rect', x: 12544, y: 512, width: 1024, height: 2048 },
            }),
        routes: deck.routes.map(route => route.id === direct.id
          ? {
              ...direct,
              path: {
                kind: 'orthogonal',
                points: [
                  { ...direct.path.points[0], position: { x: -256, y: 1536 } },
                  { id: stableId('direct-middle'), position: { x: 256, y: 1536 }, locked: false },
                  { ...direct.path.points.at(-1)!, position: { x: 12544, y: 1536 } },
                ],
                segmentIds: [stableId('direct-segment-a'), stableId('direct-segment-b')],
              },
            }
          : route.id === dependent.id
            ? {
                ...dependent,
                width: 1,
                startAnchor: {
                  kind: 'corridorPoint',
                  corridorId: direct.id,
                  segmentId: stableId('direct-segment-a'),
                  offset: 1,
                },
                path: {
                  kind: 'orthogonal',
                  points: [
                    { ...dependent.path.points[0], position: { x: 256, y: 1536 } },
                    {
                      id: stableId('dependent-middle'),
                      position: { x: 256, y: 4096 },
                      locked: false,
                    },
                    { ...dependent.path.points.at(-1)!, position: { x: 4096, y: 4096 } },
                  ],
                  segmentIds: [
                    stableId('dependent-segment-a'),
                    stableId('dependent-segment-b'),
                  ],
                },
              }
            : route),
      }],
    })
    const candidate = movedRoomDeck(original, 'room-left', { x: 256, y: 0 })
    const originalJson = JSON.stringify(original)
    const candidateJson = JSON.stringify(candidate)

    expect(rerouteCanonicalRoomRoutes(
      original, candidate, stableId('room-left'), isolatedCache(),
    )).toEqual({
      ok: false,
      code: 'route-reconciliation-required',
      message: 'Route route-topology-dependent corridor-point attachment cannot be represented safely',
    })
    expect(JSON.stringify(original)).toBe(originalJson)
    expect(JSON.stringify(candidate)).toBe(candidateJson)
  })

  it('rejects a displaced locked endpoint before routing', () => {
    const original = createDirectRerouteFixture({ attachedLockedEndpoint: true })
    const candidate = movedRoomDeck(original, 'room-left', { x: 0, y: U })
    const candidateJson = JSON.stringify(candidate)

    expect(rerouteCanonicalRoomRoutes(
      original, candidate, stableId('room-left'), isolatedCache(),
    )).toEqual({
      ok: false,
      code: 'path-point-locked',
      message: 'Route route-direct contains a locked path point',
    })
    expect(JSON.stringify(candidate)).toBe(candidateJson)
  })

  it('reroutes around an internal locked point while preserving its exact object', () => {
    const original = createDirectRerouteFixture({ internalLockedPoint: true })
    const candidate = movedRoomDeck(original, 'room-left', { x: 0, y: U })
    const before = original.decks[0].routes[0].path.points.find(point => point.locked)!

    const result = rerouteCanonicalRoomRoutes(
      original, candidate, stableId('room-left'), isolatedCache(),
    )

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    const after = result.deck.routes[0].path.points.find(point => point.id === before.id)!
    expect(after).toBe(before)
    expect(JSON.stringify(after)).toBe(JSON.stringify(before))
    expect(JSON.stringify(result.deck.routes[0].path))
      .not.toBe(JSON.stringify(original.decks[0].routes[0].path))
  })

  it('allows path-only rerouting under a document connections lock', () => {
    const base = createDirectRerouteFixture()
    const original = normalizeMapDocumentV2({
      ...base,
      locks: [{
        id: stableId('connections-lock-document'),
        scope: 'connections',
        target: { kind: 'document' },
      }],
    })
    const candidate = movedRoomDeck(original, 'room-left', { x: 0, y: U })
    const result = rerouteCanonicalRoomRoutes(
      original, candidate, stableId('room-left'), isolatedCache(),
    )

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.message)
    expect(result.deck.routes.map(route => [route.startAnchor, route.endAnchor]))
      .toEqual(candidate.routes.map(route => [route.startAnchor, route.endAnchor]))
  })

  it.each([
    [
      'document',
      { mutationLockTarget: 'document', mutationLockScope: 'geometry' },
      'document-locked',
      'Document is locked',
    ],
    ['deck', { mutationLockTarget: 'deck' }, 'document-locked', 'Deck deck-main is locked'],
    ['layer flag', { routeLayerLocked: true }, 'layer-locked', 'Layer layer-routes is locked'],
    [
      'layer target',
      { mutationLockTarget: 'layer', mutationLockScope: 'geometry' },
      'layer-locked',
      'Layer layer-routes is locked',
    ],
    ['dirty route target', { mutationLockTarget: 'route-direct' }, 'document-locked', 'Entity is locked'],
  ] as const)('applies the existing %s lock policy before routing', (_, options, code, message) => {
    const original = createDirectRerouteFixture(options)
    const candidate = movedRoomDeck(original, 'room-left', { x: 0, y: U })

    expect(rerouteCanonicalRoomRoutes(
      original, candidate, stableId('room-left'), isolatedCache(),
    )).toEqual({ ok: false, code, message })
  })

  it('returns the full pinned structural-void connector context', () => {
    const original = createPinnedStructuralVoidRerouteFixture()
    const candidate = movedRoomDeck(original, 'room-moving', { x: 0, y: 2048 })
    const candidateJson = JSON.stringify(candidate)

    expect(rerouteCanonicalRoomRoutes(
      original, candidate, stableId('room-moving'), isolatedCache(),
    )).toEqual({
      ok: false,
      code: 'route-no-path',
      message: 'No canonical path for route route-direct: structural-void',
      context: {
        deckId: 'deck-main',
        routeId: 'route-direct',
        span: { start: { x: 3072, y: 5120 }, end: { x: 5120, y: 3072 } },
        reason: 'structural-void',
        blockerEntityIds: ['void-stub'],
        repairHints: ['cancel', 'move-room'],
      },
    })
    expect(JSON.stringify(candidate)).toBe(candidateJson)
  })

  it('returns outside-envelope for a moved attached terminal beyond the eroded hull', () => {
    const original = createDirectRerouteFixture()
    const candidate = movedRoomDeck(original, 'room-left', { x: -4 * U, y: 0 })

    expect(rerouteCanonicalRoomRoutes(
      original, candidate, stableId('room-left'), isolatedCache(),
    )).toEqual({
      ok: false,
      code: 'route-no-path',
      message: 'No canonical path for route route-direct: outside-envelope',
      context: {
        deckId: 'deck-main',
        routeId: 'route-direct',
        span: { start: { x: 0, y: 5 * U }, end: { x: 12 * U, y: 5 * U } },
        reason: 'outside-envelope',
        blockerEntityIds: [],
        repairHints: ['cancel', 'move-room'],
      },
    })
  })

  it('returns obstacle without frontier blockers when bounded search exhausts', () => {
    const barrier: StructuralVoid = {
      id: stableId('void-barrier'),
      kind: 'keepout',
      geometry: canonicalRectangle(8 * U, 0, 9 * U, 12 * U),
      traversable: false,
      visibleToPlayer: true,
    }
    const original = createDirectRerouteFixture({ structuralVoids: [barrier] })
    const candidate = movedRoomDeck(original, 'room-left', { x: 0, y: U })

    expect(rerouteCanonicalRoomRoutes(
      original, candidate, stableId('room-left'), isolatedCache(),
    )).toEqual({
      ok: false,
      code: 'route-no-path',
      message: 'No canonical path for route route-direct: obstacle',
      context: {
        deckId: 'deck-main',
        routeId: 'route-direct',
        span: { start: { x: 4 * U, y: 6 * U }, end: { x: 12 * U, y: 5 * U } },
        reason: 'obstacle',
        blockerEntityIds: [],
        repairHints: ['cancel', 'move-room'],
      },
    })
  })
})

describe('direct reroute fixtures', () => {
  it('builds the exact default two-room and two-route fixture', () => {
    const deck = createDirectRerouteFixture().decks[0]
    expect(deck.facilityEnvelope.geometry).toEqual({
      polygons: [{
        outer: [
          { x: 0, y: 0 },
          { x: 16 * U, y: 0 },
          { x: 16 * U, y: 12 * U },
          { x: 0, y: 12 * U },
        ],
        holes: [],
      }],
    })
    expect(deck.rooms.map(room => [room.id, room.geometry])).toEqual([
      ['room-left', { kind: 'rect', x: 2 * U, y: 3 * U, width: 2 * U, height: 4 * U }],
      ['room-right', { kind: 'rect', x: 12 * U, y: 3 * U, width: 2 * U, height: 4 * U }],
    ])
    expect(deck.routes.map(route => route.id)).toEqual(['route-direct', 'route-unrelated'])
    expect(deck.routes[0].startAnchor).toEqual({
      kind: 'roomPort', roomId: 'room-left', portId: 'port-left-east',
    })
    expect(deck.routes[0].endAnchor).toEqual({
      kind: 'roomPort', roomId: 'room-right', portId: 'port-right-west',
    })
  })

  it('builds concrete incoming, outgoing, and transitive corridorPoint relations', () => {
    const incoming = createDirectRerouteFixture({ corridorPointTopology: 'incoming' }).decks[0]
    expect(incoming.routes[0].endAnchor).toMatchObject({
      kind: 'corridorPoint', corridorId: 'route-topology-source',
    })
    expect(incoming.routes.find(route => route.id === 'route-topology-source')?.linkedRouteIds)
      .toEqual(['route-direct'])

    const outgoing = createDirectRerouteFixture({ corridorPointTopology: 'outgoing' }).decks[0]
    expect(outgoing.routes.find(route => route.id === 'route-topology-dependent')?.startAnchor)
      .toMatchObject({ kind: 'corridorPoint', corridorId: 'route-direct' })

    const transitive = createDirectRerouteFixture({ corridorPointTopology: 'transitive' }).decks[0]
    expect(transitive.routes.find(route => route.id === 'route-topology-leaf')?.startAnchor)
      .toMatchObject({ kind: 'corridorPoint', corridorId: 'route-topology-dependent' })
    expect(transitive.routes.map(route => route.id)).toEqual([
      'route-direct',
      'route-unrelated',
      'route-topology-dependent',
      'route-topology-leaf',
    ])
  })

  it('marks the requested internal point locked and creates the collision-only route', () => {
    const deck = createDirectRerouteFixture({
      internalLockedPoint: true,
      collisionOnlyRoute: true,
    }).decks[0]
    expect(deck.routes[0].path.points.map(point => [point.id, point.locked])).toEqual([
      ['direct-start', false],
      ['direct-middle', true],
      ['direct-end', false],
    ])
    expect(deck.routes[0].path.segmentIds).toEqual(['direct-segment-a', 'direct-segment-b'])
    expect(deck.routes.find(route => route.id === 'route-collision-only')).toMatchObject({
      startAnchor: { kind: 'free', position: { x: 7 * U, y: 2 * U } },
      endAnchor: { kind: 'free', position: { x: 7 * U, y: 8 * U } },
    })
  })
})
