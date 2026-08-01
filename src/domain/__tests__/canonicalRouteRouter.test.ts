import { describe, expect, it } from 'vitest'
import { normalizedDocumentHash } from '../documentFingerprint'
import type { RectRoomGeometry, Room, Route } from '../mapDocumentV2'
import { stableId } from '../mapDocumentV2'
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
    return createCanonicalRoutingGeometryCache().get(
      normalizedDocumentHash(document),
      deck,
      document.locks,
    )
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

  it('treats unaffected route-target locks as padded obstacles', () => {
    const document = createDirectRerouteFixture({ lockedObstacleRoute: true })
    const predicate = createRouteSegmentTraversabilityPredicate({
      geometry: geometryFor(document),
      route: document.decks[0].routes[0],
    })
    expect(predicate({ x: 2048, y: 4096 }, { x: 2048, y: 5120 })).toBe(false)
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
  it('reuses hash/deck entries, misses changed hashes, and evicts the oldest ninth entry', () => {
    const document = createDirectRerouteFixture()
    const deck = document.decks[0]
    const cache = createCanonicalRoutingGeometryCache()
    const first = cache.get('hash-0', deck)
    expect(cache.get('hash-0', deck)).toBe(first)
    expect(cache.get('changed-hash', deck)).not.toBe(first)

    for (let index = 1; index < 8; index += 1) cache.get(`hash-${index}`, deck)
    expect(cache.size).toBe(8)
    cache.get('hash-8', deck)
    expect(cache.size).toBe(8)
    expect(cache.get('hash-0', deck)).not.toBe(first)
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
  it('constructs every requested corridorPoint topology with stable lattice coordinates', () => {
    for (const topology of ['none', 'incoming', 'outgoing', 'transitive'] as const) {
      const document = createDirectRerouteFixture({ corridorPointTopology: topology })
      expect(document.decks[0].routes.flatMap(route => route.path.points).every(point =>
        point.position.x % U === 0 && point.position.y % U === 0
      )).toBe(true)
    }
  })
})

// Compile-time guard for the wall-specific portal geometry contract.
const _rectGeometry: RectRoomGeometry = { kind: 'rect', x: 0, y: 0, width: U, height: U }
void _rectGeometry
