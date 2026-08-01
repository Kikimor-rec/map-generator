import type { MultiPolygon } from '../geometry/types'
import {
  createMapDocumentV2,
  type MapDocumentV2,
  type MapDocumentV2Content,
  type StructuralVoid,
} from '../domain/mapDocumentV2'
const U = 512

export function canonicalRectangle(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): MultiPolygon {
  return {
    polygons: [{
      outer: [
        { x: minX, y: minY },
        { x: maxX, y: minY },
        { x: maxX, y: maxY },
        { x: minX, y: maxY },
        { x: minX, y: minY },
      ],
      holes: [],
    }],
  }
}

export interface DirectRerouteFixtureOptions {
  readonly structuralVoids?: readonly StructuralVoid[]
  readonly corridorPointTopology?: 'none' | 'incoming' | 'outgoing' | 'transitive'
  readonly attachedLockedEndpoint?: boolean
  readonly internalLockedPoint?: boolean
  readonly lockedObstacleRoute?: boolean
  readonly collisionOnlyRoute?: boolean
  readonly collisionOnlyRouteRegion?: 'old' | 'new'
  readonly mutationLockTarget?: 'document' | 'deck' | 'layer' | 'route-direct'
  readonly mutationLockScope?: 'geometry' | 'routes'
  readonly routeLayerLocked?: boolean
}

export function createDirectRerouteFixture(
  options: DirectRerouteFixtureOptions = {},
): MapDocumentV2 {
  const topology = options.corridorPointTopology ?? 'none'
  const directEndX = topology === 'incoming' ? 10 * U : 12 * U
  const directPoints = options.internalLockedPoint
    ? [
        {
          id: 'direct-start',
          position: { x: 4 * U, y: 5 * U },
          locked: options.attachedLockedEndpoint ?? false,
        },
        { id: 'direct-middle', position: { x: 8 * U, y: 5 * U }, locked: true },
        { id: 'direct-end', position: { x: directEndX, y: 5 * U }, locked: false },
      ]
    : [
        {
          id: 'direct-start',
          position: { x: 4 * U, y: 5 * U },
          locked: options.attachedLockedEndpoint ?? false,
        },
        { id: 'direct-end', position: { x: directEndX, y: 5 * U }, locked: false },
      ]

  const topologyRoutes: MapDocumentV2Content['decks'][number]['routes'] = topology === 'none'
    ? []
    : topology === 'incoming'
      ? [{
          id: 'route-topology-source',
          kind: 'corridor',
          layerId: 'layer-routes',
          width: U,
          clearance: 0,
          startAnchor: { kind: 'free', position: { x: 8 * U, y: 5 * U } },
          endAnchor: { kind: 'roomPort', roomId: 'room-right', portId: 'port-right-west' },
          path: {
            kind: 'orthogonal',
            points: [
              { id: 'topology-source-start', position: { x: 8 * U, y: 5 * U }, locked: false },
              { id: 'topology-source-end', position: { x: 12 * U, y: 5 * U }, locked: false },
            ],
            segmentIds: ['topology-source-segment'],
          },
          linkedRouteIds: ['route-direct'],
        }]
      : [{
          id: 'route-topology-dependent',
          kind: 'corridor',
          layerId: 'layer-routes',
          width: U,
          clearance: 0,
          startAnchor: {
            kind: 'corridorPoint',
            corridorId: 'route-direct',
            segmentId: options.internalLockedPoint ? 'direct-segment-a' : 'direct-segment',
            offset: options.internalLockedPoint ? 1 : 0.5,
          },
          endAnchor: { kind: 'free', position: { x: 8 * U, y: 8 * U } },
          path: {
            kind: 'orthogonal',
            points: [
              { id: 'topology-dependent-start', position: { x: 8 * U, y: 5 * U }, locked: false },
              { id: 'topology-dependent-end', position: { x: 8 * U, y: 8 * U }, locked: false },
            ],
            segmentIds: ['topology-dependent-segment'],
          },
          linkedRouteIds: [
            'route-direct',
            ...(topology === 'transitive' ? ['route-topology-leaf'] : []),
          ],
        }, ...(topology === 'transitive'
          ? [{
              id: 'route-topology-leaf',
              kind: 'corridor',
              layerId: 'layer-routes',
              width: U,
              clearance: 0,
              startAnchor: {
                kind: 'corridorPoint' as const,
                corridorId: 'route-topology-dependent',
                segmentId: 'topology-dependent-segment',
                offset: 2 / 3,
              },
              endAnchor: { kind: 'free' as const, position: { x: 10 * U, y: 7 * U } },
              path: {
                kind: 'orthogonal' as const,
                points: [
                  { id: 'topology-leaf-start', position: { x: 8 * U, y: 7 * U }, locked: false },
                  { id: 'topology-leaf-end', position: { x: 10 * U, y: 7 * U }, locked: false },
                ],
                segmentIds: ['topology-leaf-segment'],
              },
              linkedRouteIds: ['route-topology-dependent'],
            }]
          : [])]

  const content: MapDocumentV2Content = {
    id: 'direct-reroute-document',
    archetype: 'ship',
    provenance: {
      source: 'canonical-routing-fixture',
      sourceVersion: '1',
      stages: [],
    },
    locks: [
      ...(options.lockedObstacleRoute ? [{
          id: 'lock-unrelated-route',
          scope: 'routes' as const,
          target: {
            kind: 'entity' as const,
            deckId: 'deck-main',
            entityKind: 'route' as const,
            entityId: 'route-unrelated',
          },
        }] : []),
      ...(options.mutationLockTarget === undefined ? [] : [{
        id: `lock-${options.mutationLockTarget}`,
        scope: options.mutationLockScope ?? 'routes',
        target: options.mutationLockTarget === 'document'
          ? { kind: 'document' as const }
          : options.mutationLockTarget === 'deck'
            ? { kind: 'deck' as const, deckId: 'deck-main' }
            : {
                kind: 'entity' as const,
                deckId: 'deck-main',
                entityKind: options.mutationLockTarget === 'layer' ? 'layer' as const : 'route' as const,
                entityId: options.mutationLockTarget === 'layer' ? 'layer-routes' : 'route-direct',
              },
      }]),
    ],
    decks: [{
      id: 'deck-main',
      name: 'Main Deck',
      level: 0,
      facilityEnvelope: {
        id: 'envelope-main',
        archetype: 'ship',
        geometry: canonicalRectangle(0, 0, 16 * U, 12 * U),
      },
      structuralVoids: options.structuralVoids ?? [],
      zonePolygons: [],
      rooms: [
        {
          id: 'room-left',
          type: 'generic',
          name: 'Left Room',
          geometry: { kind: 'rect', x: 2 * U, y: 3 * U, width: 2 * U, height: 4 * U },
          ports: [{
            id: 'port-left-east',
            side: 'east',
            offset: 0.5,
            mode: 'fixed',
            routeIds: ['route-direct'],
          }],
        },
        {
          id: 'room-right',
          type: 'generic',
          name: 'Right Room',
          geometry: { kind: 'rect', x: 12 * U, y: 3 * U, width: 2 * U, height: 4 * U },
          ports: [{
            id: 'port-right-west',
            side: 'west',
            offset: 0.5,
            mode: 'fixed',
            routeIds: topology === 'incoming' ? ['route-topology-source'] : ['route-direct'],
          }],
        },
      ],
      doors: [],
      routes: [
        {
          id: 'route-direct',
          kind: 'corridor',
          layerId: 'layer-routes',
          width: U,
          clearance: 0,
          startAnchor: { kind: 'roomPort', roomId: 'room-left', portId: 'port-left-east' },
          endAnchor: topology === 'incoming'
            ? {
                kind: 'corridorPoint',
                corridorId: 'route-topology-source',
                segmentId: 'topology-source-segment',
                offset: 0.5,
              }
            : { kind: 'roomPort', roomId: 'room-right', portId: 'port-right-west' },
          path: {
            kind: 'orthogonal',
            points: directPoints,
            segmentIds: options.internalLockedPoint
              ? ['direct-segment-a', 'direct-segment-b']
              : ['direct-segment'],
          },
          linkedRouteIds: topology === 'none' ? [] : [
            topology === 'incoming' ? 'route-topology-source' : 'route-topology-dependent',
          ],
        },
        {
          id: 'route-unrelated',
          kind: 'corridor',
          layerId: 'layer-routes',
          width: U,
          clearance: 0,
          startAnchor: { kind: 'free', position: { x: 2 * U, y: 9 * U } },
          endAnchor: { kind: 'free', position: { x: 6 * U, y: 9 * U } },
          path: {
            kind: 'orthogonal',
            points: [
              { id: 'unrelated-start', position: { x: 2 * U, y: 9 * U }, locked: false },
              { id: 'unrelated-end', position: { x: 6 * U, y: 9 * U }, locked: false },
            ],
            segmentIds: ['unrelated-segment'],
          },
          linkedRouteIds: [],
        },
        ...(options.collisionOnlyRoute
          ? [{
              id: 'route-collision-only',
              kind: 'corridor',
              layerId: 'layer-routes',
              width: U,
              clearance: 0,
              startAnchor: {
                kind: 'free' as const,
                position: { x: (options.collisionOnlyRouteRegion === 'old' ? 3 : 7) * U, y: 2 * U },
              },
              endAnchor: {
                kind: 'free' as const,
                position: { x: (options.collisionOnlyRouteRegion === 'old' ? 3 : 7) * U, y: 8 * U },
              },
              path: {
                kind: 'orthogonal' as const,
                points: [
                  {
                    id: 'collision-start',
                    position: {
                      x: (options.collisionOnlyRouteRegion === 'old' ? 3 : 7) * U,
                      y: 2 * U,
                    },
                    locked: false,
                  },
                  {
                    id: 'collision-end',
                    position: {
                      x: (options.collisionOnlyRouteRegion === 'old' ? 3 : 7) * U,
                      y: 8 * U,
                    },
                    locked: false,
                  },
                ],
                segmentIds: ['collision-segment'],
              },
              linkedRouteIds: [],
            }]
          : []),
        ...topologyRoutes,
      ],
      junctions: [],
      layers: [{
        id: 'layer-routes',
        role: 'routes',
        name: 'Routes',
        visible: true,
        locked: options.routeLayerLocked ?? false,
        opacity: 1,
        order: 0,
        elements: [
          { kind: 'route', id: 'route-direct' },
          { kind: 'route', id: 'route-unrelated' },
          ...(options.collisionOnlyRoute
            ? [{ kind: 'route' as const, id: 'route-collision-only' }]
            : []),
          ...topologyRoutes.map(route => ({ kind: 'route' as const, id: route.id })),
        ],
      }],
    }],
  }

  return createMapDocumentV2(content)
}

export function createPinnedStructuralVoidRerouteFixture(): MapDocumentV2 {
  const content: MapDocumentV2Content = {
    id: 'structural-void-reroute-document',
    archetype: 'ship',
    provenance: {
      source: 'canonical-routing-fixture',
      sourceVersion: '1',
      stages: [],
    },
    locks: [],
    decks: [{
      id: 'deck-main',
      name: 'Main Deck',
      level: 0,
      facilityEnvelope: {
        id: 'envelope-main',
        archetype: 'ship',
        geometry: canonicalRectangle(0, 0, 8192, 8192),
      },
      structuralVoids: [{
        id: 'void-stub',
        kind: 'keepout',
        geometry: canonicalRectangle(3584, 4608, 4608, 5632),
        traversable: false,
        visibleToPlayer: true,
      }],
      zonePolygons: [],
      rooms: [{
        id: 'room-moving',
        type: 'generic',
        name: 'Moving Room',
        geometry: { kind: 'rect', x: 1024, y: 2048, width: 2048, height: 2048 },
        ports: [{
          id: 'port-moving-east',
          side: 'east',
          offset: 0.5,
          mode: 'fixed',
          routeIds: ['route-direct'],
        }],
      }, {
        id: 'room-target',
        type: 'generic',
        name: 'Target Room',
        geometry: { kind: 'rect', x: 5120, y: 2048, width: 2048, height: 2048 },
        ports: [{
          id: 'port-target-west',
          side: 'west',
          offset: 0.5,
          mode: 'fixed',
          routeIds: ['route-direct'],
        }],
      }],
      doors: [],
      routes: [{
        id: 'route-direct',
        kind: 'corridor',
        layerId: 'layer-routes',
        width: 1024,
        clearance: 0,
        startAnchor: {
          kind: 'roomPort', roomId: 'room-moving', portId: 'port-moving-east',
        },
        endAnchor: {
          kind: 'roomPort', roomId: 'room-target', portId: 'port-target-west',
        },
        path: {
          kind: 'orthogonal',
          points: [
            { id: 'direct-start', position: { x: 3072, y: 3072 }, locked: false },
            { id: 'direct-end', position: { x: 5120, y: 3072 }, locked: false },
          ],
          segmentIds: ['direct-segment'],
        },
        linkedRouteIds: [],
      }],
      junctions: [],
      layers: [{
        id: 'layer-routes',
        role: 'routes',
        name: 'Routes',
        visible: true,
        locked: false,
        opacity: 1,
        order: 0,
        elements: [{ kind: 'route', id: 'route-direct' }],
      }],
    }],
  }
  return createMapDocumentV2(content)
}
