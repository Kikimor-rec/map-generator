import { z } from 'zod'

import {
  createMapDocumentV2,
  type MapDocumentV2,
  type MapDocumentV2Content,
} from '../domain/mapDocumentV2'
import { GEOMETRY_UNITS_PER_CELL } from '../domain/geometryUnits'
import { normalizeConnectorRepresentation } from '../generators/connectorRepresentation'
import type { GeneratedMapImportDiagnostic } from './generatedMapImportDiagnostic'

export type { GeneratedMapImportDiagnostic } from './generatedMapImportDiagnostic'

export type GeneratedMapInput =
  | { readonly format: 'map-json-v1'; readonly map: unknown }
  | { readonly format: 'legacy-map-json-v1'; readonly map: unknown }

export type GeneratedMapImportResult =
  | { readonly success: true; readonly document: MapDocumentV2 }
  | { readonly success: false; readonly diagnostics: readonly GeneratedMapImportDiagnostic[] }

const finiteNumber = z.number().finite()
const nonEmptyString = z.string().refine(value => value.trim().length > 0, 'Must not be empty')
const stableIdString = nonEmptyString.refine(
  value => value === value.trim(),
  'Must not have leading or trailing whitespace'
)
const pointSchema = z.object({ x: finiteNumber, y: finiteNumber })
const canonicalPointSchema = z.object({ x: z.number().int(), y: z.number().int() })
const multiPolygonSchema = z.object({
  polygons: z.array(z.object({
    outer: z.array(canonicalPointSchema).min(3),
    holes: z.array(z.array(canonicalPointSchema).min(3)).optional(),
  })).min(1),
})
const representationSchema = z.enum(['room-route-v1', 'physical-topology-edge-v1'])
const wallSchema = z.enum(['top', 'bottom', 'left', 'right'])

const anchorSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('roomPort'),
    roomId: stableIdString,
    portId: stableIdString,
    doorId: stableIdString.optional(),
    position: pointSchema,
  }),
  z.object({
    kind: z.literal('junction'),
    junctionId: stableIdString,
    position: pointSchema,
  }),
  z.object({
    kind: z.literal('corridorPoint'),
    pointId: stableIdString,
    position: pointSchema,
  }),
  z.object({ kind: z.literal('free'), position: pointSchema }),
])

const portSchema = z.object({
  id: stableIdString,
  x: finiteNumber,
  y: finiteNumber,
  wall: wallSchema,
  connectorId: stableIdString.nullable(),
  doorType: nonEmptyString.optional(),
  pressureRole: z.enum(['inner-hatch', 'outer-hatch', 'bulkhead']).optional(),
  pressureBoundary: z.boolean().optional(),
  interlockGroupId: stableIdString.optional(),
  fromCompartmentId: stableIdString.optional(),
  toCompartmentId: stableIdString.optional(),
  exterior: z.boolean().optional(),
})

const roomSchema = z.object({
  id: stableIdString,
  roomType: nonEmptyString,
  label: nonEmptyString,
  x: finiteNumber,
  y: finiteNumber,
  width: finiteNumber.positive(),
  height: finiteNumber.positive(),
  gridX: finiteNumber,
  gridY: finiteNumber,
  gridWidth: finiteNumber.positive(),
  gridHeight: finiteNumber.positive(),
  zone: stableIdString,
  ports: z.array(portSchema),
  isExterior: z.boolean(),
  tags: z.array(nonEmptyString).optional(),
  circulationRole: nonEmptyString.optional(),
  pressureCompartmentId: stableIdString.optional(),
})

const connectorSchema = z.object({
  id: stableIdString,
  representation: representationSchema.optional(),
  fromRoomId: stableIdString,
  toRoomId: stableIdString,
  kind: nonEmptyString,
  path: z.array(pointSchema).min(2),
  width: finiteNumber.positive(),
  widthClass: z.enum(['narrow', 'standard', 'wide']).optional(),
  startAnchor: anchorSchema.optional(),
  endAnchor: anchorSchema.optional(),
})

const junctionSchema = z.object({
  id: stableIdString,
  x: finiteNumber,
  y: finiteNumber,
  connectorIds: z.array(stableIdString),
  type: z.enum(['tee', 'cross', 'hub']),
})

const pressureSchema = z.object({
  version: z.literal(1),
  outsideCompartmentId: stableIdString,
  externalEnvironment: z.enum(['vacuum', 'unknown']),
  compartments: z.array(z.object({
    id: stableIdString,
    label: nonEmptyString,
    kind: z.enum(['exterior', 'pressurized', 'airlock']),
    nominalState: z.enum(['vacuum', 'pressurized', 'cycling', 'unknown']),
    roomIds: z.array(stableIdString),
  })),
  exteriorHatches: z.array(z.object({
    id: stableIdString,
    roomId: stableIdString,
    portId: stableIdString,
    wall: wallSchema,
    position: pointSchema,
    doorType: z.literal('airlock'),
    pressureRole: z.literal('outer-hatch'),
    pressureBoundary: z.literal(true),
    interlockGroupId: stableIdString,
    fromCompartmentId: stableIdString,
    toCompartmentId: stableIdString,
  })),
  interlockGroups: z.array(z.object({
    id: stableIdString,
    chamberRoomId: stableIdString,
    innerPortIds: z.array(stableIdString),
    outerHatchId: stableIdString.optional(),
  })),
})

const geometrySchema = z.object({
  unitsPerCell: z.literal(GEOMETRY_UNITS_PER_CELL),
  facilityEnvelope: multiPolygonSchema,
  structuralVoids: z.array(multiPolygonSchema),
})

const mapSchema = z.object({
  version: z.literal('1.0.0'),
  meta: z.object({
    name: nonEmptyString,
    archetype: z.enum(['ship', 'station', 'outpost']),
    subtype: nonEmptyString,
    sizeTier: nonEmptyString,
    seed: nonEmptyString,
    generatedAt: nonEmptyString,
  }).passthrough(),
  grid: z.object({
    cellSize: finiteNumber.positive(),
    snapEnabled: z.boolean(),
  }),
  zones: z.array(z.object({
    id: stableIdString,
    label: nonEmptyString,
    color: nonEmptyString,
  })),
  decks: z.array(z.object({
    index: z.number().int(),
    label: nonEmptyString,
    gridWidth: finiteNumber.positive(),
    gridHeight: finiteNumber.positive(),
    rooms: z.array(roomSchema),
    connectors: z.array(connectorSchema),
    junctions: z.array(junctionSchema),
    geometry: geometrySchema.optional(),
    pressure: pressureSchema.optional(),
  })).min(1),
})

type ParsedMap = z.infer<typeof mapSchema>
type ParsedDeck = ParsedMap['decks'][number]
type ParsedRoom = ParsedDeck['rooms'][number]
type ParsedConnector = ParsedDeck['connectors'][number]
type ParsedAnchor = NonNullable<ParsedConnector['startAnchor']>

function sourceDiagnostic(path: string, message: string): GeneratedMapImportDiagnostic {
  return { path, message }
}

function pointsEqual(
  left: { readonly x: number; readonly y: number },
  right: { readonly x: number; readonly y: number },
): boolean {
  return left.x === right.x && left.y === right.y
}

function validateSourceMap(
  map: ParsedMap,
  format: GeneratedMapInput['format'],
): GeneratedMapImportDiagnostic[] {
  const diagnostics: GeneratedMapImportDiagnostic[] = []
  map.decks.forEach((deck, deckIndex) => {
    const deckPath = `$.map.decks[${deckIndex}]`
    const rooms = new Map(deck.rooms.map(room => [room.id, room]))
    const junctions = new Map(deck.junctions.map(junction => [junction.id, junction]))
    const corridorPoints = new Map<string, { position: { x: number; y: number }; path: string }>()

    if (format === 'map-json-v1') {
      if (deck.geometry === undefined) {
        diagnostics.push(sourceDiagnostic(
          `${deckPath}.geometry`,
          'Active map-json-v1 decks require facility geometry',
        ))
      }
      if (deck.pressure === undefined) {
        diagnostics.push(sourceDiagnostic(
          `${deckPath}.pressure`,
          'Active map-json-v1 decks require pressure topology',
        ))
      }
    }

    deck.connectors.forEach((connector, connectorIndex) => {
      const connectorPath = `${deckPath}.connectors[${connectorIndex}]`
      if (format === 'map-json-v1' && connector.representation === undefined) {
        diagnostics.push(sourceDiagnostic(
          `${connectorPath}.representation`,
          'Active map-json-v1 connectors require an explicit representation',
        ))
      }
      if (format === 'map-json-v1') {
        if (connector.startAnchor === undefined) {
          diagnostics.push(sourceDiagnostic(
            `${connectorPath}.startAnchor`,
            'Active map-json-v1 connectors require an explicit start anchor',
          ))
        }
        if (connector.endAnchor === undefined) {
          diagnostics.push(sourceDiagnostic(
            `${connectorPath}.endAnchor`,
            'Active map-json-v1 connectors require an explicit end anchor',
          ))
        }
        connector.path.slice(1).forEach((point, pointIndex) => {
          const previous = connector.path[pointIndex]
          if (previous.x !== point.x && previous.y !== point.y) {
            diagnostics.push(sourceDiagnostic(
              `${connectorPath}.path[${pointIndex + 1}]`,
              'Active map-json-v1 connector paths must be orthogonal',
            ))
          }
        })
      }

      for (const endpoint of ['start', 'end'] as const) {
        const anchor = endpoint === 'start' ? connector.startAnchor : connector.endAnchor
        if (anchor === undefined) continue
        const anchorPath = `${connectorPath}.${endpoint}Anchor`
        const pathPoint = endpoint === 'start'
          ? connector.path[0]
          : connector.path[connector.path.length - 1]
        if (!pointsEqual(anchor.position, pathPoint)) {
          diagnostics.push(sourceDiagnostic(
            `${anchorPath}.position`,
            `Connector ${endpoint} anchor position must equal its path endpoint`,
          ))
        }
        if (anchor.kind === 'roomPort') {
          const room = rooms.get(anchor.roomId)
          const port = room?.ports.find(candidate => candidate.id === anchor.portId)
          if (!room) {
            diagnostics.push(sourceDiagnostic(
              `${anchorPath}.roomId`,
              `Anchor references missing room ${anchor.roomId}`,
            ))
          } else if (!port) {
            diagnostics.push(sourceDiagnostic(
              `${anchorPath}.portId`,
              `Anchor references missing port ${anchor.portId} on room ${anchor.roomId}`,
            ))
          } else if (!pointsEqual(anchor.position, port)) {
            diagnostics.push(sourceDiagnostic(
              `${anchorPath}.position`,
              `Room-port anchor position must equal port ${anchor.portId} coordinates`,
            ))
          }
        } else if (anchor.kind === 'junction') {
          const junction = junctions.get(anchor.junctionId)
          if (!junction) {
            diagnostics.push(sourceDiagnostic(
              `${anchorPath}.junctionId`,
              `Anchor references missing junction ${anchor.junctionId}`,
            ))
          } else if (!pointsEqual(anchor.position, junction)) {
            diagnostics.push(sourceDiagnostic(
              `${anchorPath}.position`,
              `Junction anchor position must equal junction ${anchor.junctionId} coordinates`,
            ))
          }
        } else if (anchor.kind === 'corridorPoint') {
          const existing = corridorPoints.get(anchor.pointId)
          if (existing && !pointsEqual(existing.position, anchor.position)) {
            diagnostics.push(sourceDiagnostic(
              `${anchorPath}.position`,
              `Corridor point ${anchor.pointId} position must agree with ${existing.path}`,
            ))
          } else if (!existing) {
            corridorPoints.set(anchor.pointId, { position: anchor.position, path: `${anchorPath}.position` })
          }
        }
      }
    })
  })
  return diagnostics
}

/** Parses and converts an untrusted generated bridge without mutating it. */
export function importGeneratedMap(input: unknown): GeneratedMapImportResult {
  try {
    const tagged = z.object({
      format: z.enum(['map-json-v1', 'legacy-map-json-v1']),
      map: z.unknown(),
    }).safeParse(input)
    if (!tagged.success) return zodFailure(tagged.error)

    const parsed = mapSchema.safeParse(tagged.data.map)
    if (!parsed.success) return zodFailure(parsed.error, ['map'])

    const sourceDiagnostics = validateSourceMap(parsed.data, tagged.data.format)
    if (sourceDiagnostics.length > 0) return { success: false, diagnostics: sourceDiagnostics }

    return {
      success: true,
      document: convertMap(parsed.data, tagged.data.format),
    }
  } catch (error) {
    return {
      success: false,
      diagnostics: [{
        path: '$',
        message: error instanceof Error ? error.message : 'Generated map conversion failed',
      }],
    }
  }
}

function convertMap(
  map: ParsedMap,
  format: GeneratedMapInput['format'],
): MapDocumentV2 {
  const sourceKey = [
    format,
    map.version,
    map.meta.archetype,
    map.meta.subtype,
    map.meta.sizeTier,
    map.meta.seed,
  ].join('\u0000')
  const documentId = `mapjson-document-${stableHash(sourceKey)}`
  const usedDeckIds = new Set<string>([documentId])
  const decks = map.decks.map((deck, deckPosition) => {
    const deckId = derivedUniqueId(
      `mapjson-deck-${stableHash(`${sourceKey}\u0000${deck.index}\u0000${deckPosition}`)}`,
      usedDeckIds,
    )
    return convertDeck(map, deck, deckId, format)
  })

  const compatibilityStages = format === 'legacy-map-json-v1'
    ? [
        { name: 'legacy-mapjson-compatibility', version: '1' },
        ...(map.decks.some(deck => deck.geometry === undefined)
          ? [{ name: 'legacy-envelope-bounds-default', version: '1' }]
          : []),
        ...(map.decks.some(deck => deck.pressure === undefined)
          ? [{ name: 'legacy-pressure-absent', version: '1' }]
          : []),
        ...(map.decks.some(deck => deck.connectors.some(connector =>
          connector.path.slice(1).some((point, index) => {
            const previous = connector.path[index]
            return previous.x !== point.x && previous.y !== point.y
          })
        ))
          ? [{ name: 'legacy-route-orthogonalization', version: '1' }]
          : []),
        ...(map.decks.some(deck => deck.connectors.some(connector =>
          normalizeConnectorRepresentation(connector) === 'room-route-v1' &&
          (connector.startAnchor === undefined || connector.endAnchor === undefined)
        ))
          ? [{ name: 'legacy-room-route-endpoint-inference', version: '1' }]
          : []),
      ]
    : []
  return createMapDocumentV2({
    id: documentId,
    archetype: map.meta.archetype,
    decks,
    locks: [],
    provenance: {
      source: format,
      sourceVersion: map.version,
      seed: map.meta.seed,
      subtype: map.meta.subtype,
      sizeTier: map.meta.sizeTier,
      generatedAt: map.meta.generatedAt,
      stages: [
        { name: 'generated-map-import', version: '1' },
        ...compatibilityStages,
      ],
    },
  })
}

function convertDeck(
  map: ParsedMap,
  deck: ParsedDeck,
  deckId: string,
  format: GeneratedMapInput['format'],
): MapDocumentV2Content['decks'][number] {
  const scale = GEOMETRY_UNITS_PER_CELL / map.grid.cellSize
  const connectorRepresentations = new Map(deck.connectors.map(connector => [
    connector.id,
    format === 'legacy-map-json-v1'
      ? normalizeConnectorRepresentation(connector)
      : connector.representation!,
  ]))
  const connectorsById = new Map(deck.connectors.map(connector => [connector.id, connector]))
  const roomsById = new Map(deck.rooms.map(room => [room.id, room]))
  const syntheticPorts = new Map<string, Array<ReturnType<typeof syntheticPort>>>()
  const syntheticJunctions = new Map<string, { id: string; position: { x: number; y: number } }>()
  const pointOccurrences = new Map<string, Array<{
    connectorId: string
    endpoint: 'start' | 'end'
  }>>()
  for (const connector of deck.connectors) {
    if (connector.startAnchor?.kind === 'corridorPoint') {
      appendOccurrence(pointOccurrences, connector.startAnchor.pointId, connector.id, 'start')
    }
    if (connector.endAnchor?.kind === 'corridorPoint') {
      appendOccurrence(pointOccurrences, connector.endAnchor.pointId, connector.id, 'end')
    }
  }

  const routeAnchors = new Map<string, { start: ConvertedAnchor; end: ConvertedAnchor }>()
  for (const connector of deck.connectors) {
    const representation = connectorRepresentations.get(connector.id)!
    const start = convertAnchor(
      connector.startAnchor,
      connector,
      'start',
      representation,
      roomsById,
      syntheticPorts,
      syntheticJunctions,
      pointOccurrences,
      connectorsById,
      scale,
    )
    const end = convertAnchor(
      connector.endAnchor,
      connector,
      'end',
      representation,
      roomsById,
      syntheticPorts,
      syntheticJunctions,
      pointOccurrences,
      connectorsById,
      scale,
    )
    routeAnchors.set(connector.id, { start, end })
  }

  const routeIdsByPort = new Map<string, string[]>()
  const routeIdsByDoor = new Map<string, string[]>()
  const routeIdsByJunction = new Map<string, string[]>()
  const anchorDoorByPort = new Map<string, string>()
  for (const connector of deck.connectors) {
    for (const anchor of [connector.startAnchor, connector.endAnchor]) {
      if (anchor?.kind === 'roomPort' && anchor.doorId) {
        anchorDoorByPort.set(anchor.portId, anchor.doorId)
      }
    }
  }
  for (const [routeId, anchors] of routeAnchors) {
    for (const anchor of [anchors.start, anchors.end]) {
      if (anchor.anchor.kind === 'roomPort') append(routeIdsByPort, anchor.anchor.portId, routeId)
      if (anchor.anchor.kind === 'roomPort') {
        const doorId = anchorDoorByPort.get(anchor.anchor.portId)
        if (doorId !== undefined) append(routeIdsByDoor, doorId, routeId)
      }
      if (anchor.anchor.kind === 'door') {
        append(routeIdsByDoor, anchor.anchor.doorId, routeId)
        append(routeIdsByPort, anchor.portId!, routeId)
      }
      if (anchor.anchor.kind === 'junction') append(routeIdsByJunction, anchor.anchor.junctionId, routeId)
    }
  }

  const hatchByPort = new Map(
    (deck.pressure?.exteriorHatches ?? []).map(hatch => [hatch.portId, hatch])
  )
  const sourceDoorIdByPort = new Map<string, string>()
  for (const room of deck.rooms) {
    for (const port of room.ports) {
      sourceDoorIdByPort.set(
        port.id,
        hatchByPort.get(port.id)?.id ?? anchorDoorByPort.get(port.id) ?? `door-${port.id}`,
      )
    }
  }
  for (const ports of syntheticPorts.values()) {
    for (const port of ports) sourceDoorIdByPort.set(port.id, port.doorId)
  }

  const rooms = deck.rooms.map(room => {
    const allPorts = [
      ...room.ports.map(port => ({
        id: port.id,
        side: wallToSide(port.wall),
        offset: portOffset(room, port.x, port.y, port.wall),
        doorId: sourceDoorIdByPort.get(port.id)!,
      })),
      ...(syntheticPorts.get(room.id) ?? []),
    ]
    return {
      id: room.id,
      type: room.roomType,
      name: room.label,
      geometry: {
        kind: 'rect' as const,
        x: worldUnits(room.x, scale),
        y: worldUnits(room.y, scale),
        width: worldUnits(room.width, scale),
        height: worldUnits(room.height, scale),
      },
      ports: allPorts.map(port => ({
        id: port.id,
        side: port.side,
        offset: port.offset,
        mode: 'fixed' as const,
        routeIds: routeIdsByPort.get(port.id) ?? [],
        doorId: port.doorId,
      })),
      zoneId: room.zone,
      exterior: room.isExterior,
      tags: room.tags ?? [],
      ...(room.circulationRole === undefined
        ? {}
        : { circulationRole: room.circulationRole }),
      ...(room.pressureCompartmentId === undefined
        ? {}
        : { pressureCompartmentId: room.pressureCompartmentId }),
    }
  })

  const doors = deck.rooms.flatMap(room => {
    const sourcePorts = room.ports.map(port => {
      const hatch = hatchByPort.get(port.id)
      const id = sourceDoorIdByPort.get(port.id)!
      const fromCompartmentId = hatch?.fromCompartmentId ?? port.fromCompartmentId
      const toCompartmentId = hatch?.toCompartmentId ?? port.toCompartmentId
      const pressureBoundary = hatch?.pressureBoundary ?? port.pressureBoundary ?? false
      return {
        id,
        roomId: room.id,
        portId: port.id,
        semantic: hatch?.doorType ?? port.doorType ?? 'standard',
        routeIds: routeIdsByDoor.get(id) ?? [],
        pressureBoundary,
        ...(pressureBoundary && (hatch?.pressureRole ?? port.pressureRole)
          ? { pressureRole: hatch?.pressureRole ?? port.pressureRole }
          : {}),
        ...(pressureBoundary && (hatch?.interlockGroupId ?? port.interlockGroupId)
          ? { interlockGroupId: hatch?.interlockGroupId ?? port.interlockGroupId }
          : {}),
        ...(pressureBoundary && fromCompartmentId !== undefined
          ? { fromCompartmentId }
          : {}),
        ...(pressureBoundary && toCompartmentId !== undefined
          ? { toCompartmentId }
          : {}),
        exterior: pressureBoundary && (hatch !== undefined || port.exterior === true),
      }
    })
    const generatedPorts = (syntheticPorts.get(room.id) ?? []).map(port => ({
      id: port.doorId,
      roomId: room.id,
      portId: port.id,
      semantic: port.semantic,
      routeIds: routeIdsByDoor.get(port.doorId) ?? [],
      pressureBoundary: false,
      exterior: false,
    }))
    return [...sourcePorts, ...generatedPorts]
  })

  const layerId = `layer-${deckId}-architecture`
  const routes = deck.connectors.map(connector => {
    const anchors = routeAnchors.get(connector.id)!
    const sourcePath = format === 'legacy-map-json-v1'
      ? orthogonalPath(connector.path)
      : deduplicatePath(connector.path)
    const path = sourcePath.map(position => scalePoint(position, scale))
    return {
      id: connector.id,
      kind: connector.kind,
      layerId,
      width: worldUnits(connector.width, scale),
      clearance: 0,
      startAnchor: anchors.start.anchor,
      endAnchor: anchors.end.anchor,
      path: {
        kind: 'orthogonal' as const,
        points: path.map((position, index) => ({
          id: `path-point-${connector.id}-${index}`,
          position,
          locked: false,
        })),
        segmentIds: path.slice(1).map((_point, index) =>
          `path-segment-${connector.id}-${index}`
        ),
      },
      linkedRouteIds: [anchors.start.anchor, anchors.end.anchor].flatMap(anchor =>
        anchor.kind === 'corridorPoint' ? [anchor.corridorId] : []
      ),
    }
  })

  const sourceJunctions = deck.junctions.map(junction => ({
    id: junction.id,
    kind: junction.type === 'tee' ? 'T' as const
      : junction.type === 'cross' ? 'X' as const
      : 'hub' as const,
    position: scalePoint(junction, scale),
    routeIds: routeIdsByJunction.get(junction.id) ?? [],
  }))
  const junctions = [
    ...sourceJunctions,
    ...[...syntheticJunctions.values()]
      .map(junction => ({
        id: junction.id,
        kind: 'hub' as const,
        position: junction.position,
        routeIds: routeIdsByJunction.get(junction.id) ?? [],
      })),
  ]

  const geometry = deck.geometry
  const envelopeId = `envelope-${deckId}`
  const structuralVoids = (geometry?.structuralVoids ?? []).map((voidGeometry, index) => ({
    id: `structural-void-${deckId}-${index}`,
    kind: geometry ? 'generated-structural-void' : 'legacy-structural-void',
    geometry: voidGeometry,
    traversable: false,
    visibleToPlayer: true,
  }))
  const zonePolygons = map.zones.flatMap(zone => {
    const zoneRooms = deck.rooms.filter(room => room.zone === zone.id)
    if (zoneRooms.length === 0) return []
    return [{
      id: zone.id,
      role: zone.id,
      geometry: {
        polygons: zoneRooms.map(room => ({
          outer: rectangleRing(
            worldUnits(room.x, scale),
            worldUnits(room.y, scale),
            worldUnits(room.width, scale),
            worldUnits(room.height, scale),
          ),
          holes: [],
        })),
      },
      adjacencyConstraints: [],
    }]
  })
  const elements = [
    { kind: 'envelope' as const, id: envelopeId },
    ...structuralVoids.map(item => ({ kind: 'structuralVoid' as const, id: item.id })),
    ...zonePolygons.map(item => ({ kind: 'zone' as const, id: item.id })),
    ...rooms.map(room => ({ kind: 'room' as const, id: room.id })),
    ...rooms.flatMap(room => room.ports.map(port => ({ kind: 'port' as const, id: port.id }))),
    ...doors.map(door => ({ kind: 'door' as const, id: door.id })),
    ...routes.map(route => ({ kind: 'route' as const, id: route.id })),
    ...junctions.map(junction => ({ kind: 'junction' as const, id: junction.id })),
  ]

  return {
    id: deckId,
    name: deck.label,
    level: deck.index,
    facilityEnvelope: {
      id: envelopeId,
      archetype: map.meta.archetype,
      geometry: geometry?.facilityEnvelope ?? {
        polygons: [{
          outer: rectangleRing(
            0,
            0,
            worldUnits(deck.gridWidth * map.grid.cellSize, scale),
            worldUnits(deck.gridHeight * map.grid.cellSize, scale),
          ),
          holes: [],
        }],
      },
    },
    structuralVoids,
    zonePolygons,
    rooms,
    doors,
    routes,
    junctions,
    ...(deck.pressure === undefined
      ? {}
      : {
          pressure: {
            version: 1 as const,
            outsideCompartmentId: deck.pressure.outsideCompartmentId,
            externalEnvironment: deck.pressure.externalEnvironment,
            compartments: deck.pressure.compartments,
            exteriorHatchDoorIds: deck.pressure.exteriorHatches.map(hatch => hatch.id),
            interlockGroups: deck.pressure.interlockGroups.map(group => ({
              id: group.id,
              chamberRoomId: group.chamberRoomId,
              innerDoorIds: group.innerPortIds.map(portId => sourceDoorIdByPort.get(portId)!),
              ...(group.outerHatchId === undefined ? {} : { outerDoorId: group.outerHatchId }),
            })),
          },
        }),
    layers: [{
      id: layerId,
      role: 'architecture',
      name: 'Architecture',
      visible: true,
      locked: false,
      opacity: 1,
      order: 0,
      elements,
    }],
  }
}

type CanonicalAnchor =
  | { readonly kind: 'roomPort'; readonly roomId: string; readonly portId: string }
  | { readonly kind: 'door'; readonly roomId: string; readonly doorId: string }
  | { readonly kind: 'junction'; readonly junctionId: string }
  | {
      readonly kind: 'corridorPoint'
      readonly corridorId: string
      readonly segmentId: string
      readonly offset: number
      readonly sourcePointId?: string
    }
  | { readonly kind: 'free'; readonly position: { readonly x: number; readonly y: number } }

interface ConvertedAnchor {
  readonly anchor: CanonicalAnchor
  readonly portId?: string
}

function convertAnchor(
  anchor: ParsedAnchor | undefined,
  connector: ParsedConnector,
  endpoint: 'start' | 'end',
  representation: z.infer<typeof representationSchema>,
  roomsById: ReadonlyMap<string, ParsedRoom>,
  syntheticPorts: Map<string, Array<ReturnType<typeof syntheticPort>>>,
  syntheticJunctions: Map<string, { id: string; position: { x: number; y: number } }>,
  pointOccurrences: ReadonlyMap<string, readonly {
    connectorId: string
    endpoint: 'start' | 'end'
  }[]>,
  connectorsById: ReadonlyMap<string, ParsedConnector>,
  scale: number,
): ConvertedAnchor {
  if (anchor) {
    if (anchor.kind === 'roomPort') {
      return {
        anchor: { kind: 'roomPort', roomId: anchor.roomId, portId: anchor.portId },
        portId: anchor.portId,
      }
    }
    if (anchor.kind === 'junction') {
      return { anchor: { kind: 'junction', junctionId: anchor.junctionId } }
    }
    if (anchor.kind === 'corridorPoint') {
      const occurrences = pointOccurrences.get(anchor.pointId) ?? []
      if (occurrences.length === 2) {
        const other = occurrences.find(occurrence => occurrence.connectorId !== connector.id)
        const targetConnector = other ? connectorsById.get(other.connectorId) : undefined
        if (other && targetConnector) {
          const targetRoute = targetConnector.id
          const linked = other.endpoint === 'start'
            ? { segmentId: `path-segment-${targetRoute}-0`, offset: 0 }
            : {
                segmentId: `path-segment-${targetRoute}-${orthogonalPath(targetConnector.path).length - 2}`,
                offset: 1,
              }
          return {
            anchor: {
              kind: 'corridorPoint',
              corridorId: targetRoute,
              segmentId: linked.segmentId,
              offset: linked.offset,
              sourcePointId: anchor.pointId,
            },
          }
        }
      }
      const id = anchor.pointId
      syntheticJunctions.set(id, { id, position: scalePoint(anchor.position, scale) })
      return { anchor: { kind: 'junction', junctionId: id } }
    }
    return { anchor: { kind: 'free', position: scalePoint(anchor.position, scale) } }
  }

  const pathIndex = endpoint === 'start' ? 0 : connector.path.length - 1
  const position = connector.path[pathIndex]
  if (representation === 'physical-topology-edge-v1') {
    return { anchor: { kind: 'free', position: scalePoint(position, scale) } }
  }

  const roomId = endpoint === 'start' ? connector.fromRoomId : connector.toRoomId
  const room = roomsById.get(roomId)
  if (!room) return { anchor: { kind: 'free', position: scalePoint(position, scale) } }
  const id = `port-${connector.id}-${endpoint}`
  const doorId = `door-${connector.id}-${endpoint}`
  const side = closestSide(room, position)
  const port = syntheticPort(id, doorId, connector.kind, side, portOffset(
    room,
    position.x,
    position.y,
    sideToWall(side),
  ))
  const ports = syntheticPorts.get(roomId) ?? []
  ports.push(port)
  syntheticPorts.set(roomId, ports)
  return {
    anchor: { kind: 'door', roomId, doorId },
    portId: id,
  }
}

function syntheticPort(
  id: string,
  doorId: string,
  semantic: string,
  side: 'north' | 'east' | 'south' | 'west',
  offset: number,
) {
  return { id, doorId, semantic, side, offset }
}

function wallToSide(wall: z.infer<typeof wallSchema>): 'north' | 'east' | 'south' | 'west' {
  return wall === 'top' ? 'north'
    : wall === 'right' ? 'east'
    : wall === 'bottom' ? 'south'
    : 'west'
}

function sideToWall(side: 'north' | 'east' | 'south' | 'west'): z.infer<typeof wallSchema> {
  return side === 'north' ? 'top'
    : side === 'east' ? 'right'
    : side === 'south' ? 'bottom'
    : 'left'
}

function closestSide(room: ParsedRoom, point: { x: number; y: number }) {
  const distances = [
    { side: 'north' as const, distance: Math.abs(point.y - room.y) },
    { side: 'east' as const, distance: Math.abs(point.x - (room.x + room.width)) },
    { side: 'south' as const, distance: Math.abs(point.y - (room.y + room.height)) },
    { side: 'west' as const, distance: Math.abs(point.x - room.x) },
  ]
  distances.sort((left, right) => left.distance - right.distance)
  return distances[0].side
}

function portOffset(
  room: ParsedRoom,
  x: number,
  y: number,
  wall: z.infer<typeof wallSchema>,
): number {
  const raw = wall === 'top' || wall === 'bottom'
    ? (x - room.x) / room.width
    : (y - room.y) / room.height
  return Math.max(0, Math.min(1, raw))
}

function scalePoint(point: { x: number; y: number }, scale: number) {
  return { x: worldUnits(point.x, scale), y: worldUnits(point.y, scale) }
}

function orthogonalPath(
  source: readonly { readonly x: number; readonly y: number }[],
): Array<{ x: number; y: number }> {
  const result: Array<{ x: number; y: number }> = []
  for (const point of source) {
    const previous = result[result.length - 1]
    if (!previous) {
      result.push({ ...point })
      continue
    }
    if (previous.x === point.x && previous.y === point.y) continue
    if (previous.x !== point.x && previous.y !== point.y) {
      result.push({ x: point.x, y: previous.y })
    }
    result.push({ ...point })
  }
  return result
}

function deduplicatePath(
  source: readonly { readonly x: number; readonly y: number }[],
): Array<{ x: number; y: number }> {
  return source.filter((point, index) => index === 0 || !pointsEqual(source[index - 1], point))
    .map(point => ({ ...point }))
}

function worldUnits(value: number, scale: number): number {
  const result = value * scale
  if (!Number.isSafeInteger(result)) {
    throw new RangeError(`World coordinate ${value} does not map exactly to fixed geometry units`)
  }
  return result
}

function rectangleRing(x: number, y: number, width: number, height: number) {
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ]
}

function append(map: Map<string, string[]>, key: string, value: string): void {
  const values = map.get(key) ?? []
  if (!values.includes(value)) values.push(value)
  map.set(key, values)
}

function appendOccurrence(
  map: Map<string, Array<{ connectorId: string; endpoint: 'start' | 'end' }>>,
  key: string,
  connectorId: string,
  endpoint: 'start' | 'end',
): void {
  const values = map.get(key) ?? []
  values.push({ connectorId, endpoint })
  map.set(key, values)
}

function derivedUniqueId(candidate: string, used: Set<string>): string {
  let result = candidate
  let suffix = 1
  while (used.has(result)) result = `${candidate}-${suffix++}`
  used.add(result)
  return result
}

function stableHash(value: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function zodFailure(error: z.ZodError, prefix: PropertyKey[] = []): GeneratedMapImportResult {
  return {
    success: false,
    diagnostics: error.issues.map(issue => ({
      path: formatPath([...prefix, ...issue.path]),
      message: issue.message,
    })),
  }
}

function formatPath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((result, part) =>
    typeof part === 'number'
      ? `${result}[${part}]`
      : `${result}.${String(part)}`,
  '$')
}
