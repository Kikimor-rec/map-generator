import { describe, expect, it } from 'vitest'
import { normalizedDocumentHash } from '../documentFingerprint'
import type { MapDocumentV2, Room, Route } from '../mapDocumentV2'
import { normalizeMapDocumentV2, stableId } from '../mapDocumentV2'
import {
  CANONICAL_ROUTE_LATTICE_UNITS,
  createCanonicalRoutingGeometryCache,
  createRouteSegmentTraversabilityPredicate,
  projectToHalfCell,
  routeSafetyPadding,
  terminalConnectorCandidates,
} from '../canonicalRouteRouter'
import {
  canonicalRectangle,
  createDirectRerouteFixture,
} from '../../testing/canonicalRoutingFixtures'

const U = 512

describe('canonical routing lattice', () => {
  it('projects ties toward the lower coordinate using integer arithmetic', () => {
    expect(CANONICAL_ROUTE_LATTICE_UNITS).toBe(U)
    expect(projectToHalfCell(768)).toBe(512)
    expect(projectToHalfCell(769)).toBe(1024)
    expect(projectToHalfCell(-768)).toBe(-1024)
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
  })

  it('checks complete edges against rooms rather than endpoints only', () => {
    const predicate = createRouteSegmentTraversabilityPredicate({
      geometry: geometryFor(),
      route: routeFor(256, 0),
    })

    expect(predicate({ x: 512, y: 2048 }, { x: 7680, y: 2048 })).toBe(false)
  })

  it('carves only the exact outward endpoint portal and rejects owner re-entry', () => {
    const route = routeFor(256, 0)
    const predicate = createRouteSegmentTraversabilityPredicate({
      geometry: geometryFor(),
      route,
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
    const predicate = createRouteSegmentTraversabilityPredicate({
      geometry: geometryFor(),
      route: routeFor(256, 0),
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
    })(...edge)).toBe(false)
    expect(createRouteSegmentTraversabilityPredicate({
      geometry: geometryFor(passable), route: routeFor(128, 0),
    })(...edge)).toBe(true)
  })

  const lockedRoutePredicate = (document: MapDocumentV2) => createRouteSegmentTraversabilityPredicate({
    geometry: geometryFor(document),
    route: document.decks[0].routes[0],
    deckRoutes: document.decks[0].routes,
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
    })
    expect(predicate({ x: 2560, y: 1024 }, { x: 4608, y: 1024 })).toBe(false)
  })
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
      geometry,
      route: deckWithLockedLayer.routes[0],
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
