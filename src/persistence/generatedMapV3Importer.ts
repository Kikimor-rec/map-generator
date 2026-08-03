import { z } from 'zod'

import type {
  MapDeckV3Content,
  MapDocumentV3,
  MapDocumentV3Content,
} from '../domain/mapDocumentV3'
import {
  createMapDocumentV3FromSnapshot,
  snapshotMapDocumentV3,
} from '../domain/mapDocumentV3Internal'
import {
  MAP_JSON_V2_UNITS,
  MAP_JSON_V2_VERSION,
  type MapJSONV2,
  type MapJSONV2Deck,
  type MapJSONV2RoomGeometry,
  type MapJSONV2RouteAnchor,
} from '../generators/mapJsonV2'
import type { GeneratedMapImportDiagnostic } from './generatedMapImporter'

export type GeneratedMapV3Input =
  | { readonly format: 'map-json-v2'; readonly map: unknown }
  | { readonly format: 'map-json-v1'; readonly map: unknown }
  | { readonly format: 'legacy-map-json-v1'; readonly map: unknown }

export type GeneratedMapV3ImportResult =
  | { readonly success: true; readonly document: MapDocumentV3 }
  | { readonly success: false; readonly diagnostics: readonly GeneratedMapImportDiagnostic[] }

const semanticString = z.string().refine(value => value.trim().length > 0, 'Must not be empty')
const stableId = semanticString.refine(
  value => value === value.trim(),
  'Must not have surrounding whitespace',
)
const safeInteger = z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER)
const nonNegativeInteger = safeInteger.nonnegative()
const positiveInteger = safeInteger.positive()
const finiteNumber = z.number().finite()
const normalizedOffset = finiteNumber.min(0).max(1)
const status = z.enum(['pass', 'warning', 'error'])

const candidateSelectionObjectivesSchema = z.strictObject({
  routeClarity: finiteNumber,
  hullUseFit: finiteNumber,
  ttrpgChoice: finiteNumber,
})

const candidateSelectionSchema = z.strictObject({
  schemaVersion: z.literal(2),
  evaluatorVersion: z.literal('grid-candidate-v2'),
  masterSeed: semanticString,
  requestedCandidates: nonNegativeInteger,
  evaluatedCandidates: nonNegativeInteger,
  passedCandidates: nonNegativeInteger,
  rejectedCandidates: nonNegativeInteger,
  selectedSeed: semanticString,
  selectedIndex: nonNegativeInteger,
  paretoRank: nonNegativeInteger,
  balancedScore: finiteNumber,
  objectives: candidateSelectionObjectivesSchema,
  reasonCodes: z.array(semanticString),
})

const ttrpgMetricsSchema = z.strictObject({
  totalRooms: nonNegativeInteger,
  totalConnectors: nonNegativeInteger,
  estimatedCombatEncounters: nonNegativeInteger,
  estimatedExplorationMinutes: finiteNumber,
  keyLocations: nonNegativeInteger,
  hiddenAreas: nonNegativeInteger,
  playabilityStatus: status.optional(),
  connectedRoomPercent: finiteNumber.optional(),
  isolatedRooms: nonNegativeInteger.optional(),
  loopCount: nonNegativeInteger.optional(),
  deadEndRatio: finiteNumber.optional(),
  corridorDeadEndCount: nonNegativeInteger.optional(),
  junctionCount: nonNegativeInteger.optional(),
  maxJunctionDegree: nonNegativeInteger.optional(),
  averageCorridorTurns: finiteNumber.optional(),
  criticalReachability: finiteNumber.optional(),
  reachableRoomPairPercent: finiteNumber.optional(),
  alternateRoutePairPercent: finiteNumber.optional(),
  alternateRoutePairCandidateCount: nonNegativeInteger.optional(),
  entryBasis: z.enum(['provided', 'inferred', 'fallback-first-room', 'none']).optional(),
  circulationCycleRank: nonNegativeInteger.optional(),
  averageRoomRouteDistance: finiteNumber.nullable().optional(),
  longestRoomRouteDistance: finiteNumber.nullable().optional(),
  criticalRoomPairPathDistance: finiteNumber.nullable().optional(),
  averageEntryToCriticalDistance: finiteNumber.nullable().optional(),
  zoneTransitionCount: nonNegativeInteger.optional(),
  playabilityViolationCodes: z.array(semanticString).optional(),
  throughRoomCount: nonNegativeInteger.optional(),
  circulationHubRoomCount: nonNegativeInteger.optional(),
  aestheticStatus: status.optional(),
  aestheticViolationCodes: z.array(semanticString).optional(),
  hullUtilizationPercent: finiteNumber.optional(),
  corridorTurnRatio: finiteNumber.optional(),
  clusteredJunctionPairs: nonNegativeInteger.optional(),
  ambiguousDoorCount: nonNegativeInteger.optional(),
  doorMetadataMismatchCount: nonNegativeInteger.optional(),
  facilityStructureStatus: status.optional(),
  facilityStructureViolationCodes: z.array(semanticString).optional(),
  hullComponentCount: nonNegativeInteger.optional(),
  structuralVoidCount: nonNegativeInteger.optional(),
  structuralVoidCollisionCount: nonNegativeInteger.optional(),
  hullAspectRatio: finiteNumber.optional(),
  hullSymmetryPercent: finiteNumber.optional(),
  silhouetteFitScore: finiteNumber.optional(),
  pressureStatus: status.optional(),
  pressureViolationCodes: z.array(semanticString).optional(),
  airlockRoomCount: nonNegativeInteger.optional(),
  validAirlockRoomCount: nonNegativeInteger.optional(),
  exteriorAirlockRoomCount: nonNegativeInteger.optional(),
  internalAirlockRoomCount: nonNegativeInteger.optional(),
  pressureBoundaryDoorCount: nonNegativeInteger.optional(),
  invalidPressureDoorCount: nonNegativeInteger.optional(),
  exteriorHatchCount: nonNegativeInteger.optional(),
  unresolvedExteriorHatchCount: nonNegativeInteger.optional(),
  pressureCompartmentCount: nonNegativeInteger.optional(),
  interlockGroupCount: nonNegativeInteger.optional(),
  invalidInterlockGroupCount: nonNegativeInteger.optional(),
})

const metadataSchema: z.ZodType<MapJSONV2['meta']> = z.strictObject({
  name: semanticString,
  archetype: z.enum(['ship', 'station', 'outpost']),
  subtype: semanticString,
  sizeTier: z.enum(['xs', 'sm', 'md', 'lg', 'xl']),
  seed: semanticString,
  generatedAt: semanticString,
  tags: z.array(semanticString),
  ttrpgMetrics: ttrpgMetricsSchema,
  candidateSelection: candidateSelectionSchema.optional(),
})

const unitsSchema = z.strictObject({
  kind: z.literal(MAP_JSON_V2_UNITS.kind),
  unitsPerCell: z.literal(MAP_JSON_V2_UNITS.unitsPerCell),
})

const pointSchema = z.strictObject({
  x: safeInteger,
  y: safeInteger,
})

const ringSchema = z.array(pointSchema).min(3)

const polygonSchema = z.strictObject({
  outer: ringSchema,
  holes: z.array(ringSchema).optional(),
})

const multiPolygonSchema = z.strictObject({
  polygons: z.array(polygonSchema).min(1),
})

const facilityEnvelopeSchema = z.strictObject({
  id: stableId,
  archetype: z.enum(['ship', 'station', 'outpost']),
  geometry: multiPolygonSchema,
})

const structuralVoidSchema = z.strictObject({
  id: stableId,
  kind: semanticString,
  geometry: multiPolygonSchema,
  traversable: z.boolean(),
  visibleToPlayer: z.boolean(),
})

const zoneAdjacencySchema = z.strictObject({
  kind: z.enum(['require', 'prefer', 'avoid']),
  targetRole: semanticString,
  weight: finiteNumber.nonnegative().optional(),
})

const zonePolygonSchema = z.strictObject({
  id: stableId,
  role: semanticString,
  geometry: multiPolygonSchema,
  adjacencyConstraints: z.array(zoneAdjacencySchema),
})

const facilitySectionSchema = z.strictObject({
  id: stableId,
  role: semanticString,
  geometry: multiPolygonSchema,
  pressureCompartmentId: stableId.optional(),
})

const facilityPortalSchema = z.strictObject({
  id: stableId,
  sectionId: stableId,
  position: pointSchema,
  width: positiveInteger,
  pressureBoundary: z.boolean(),
  pressureRole: z.literal('bulkhead').optional(),
  fromCompartmentId: stableId.optional(),
  toCompartmentId: stableId.optional(),
  accessRole: semanticString.optional(),
})

const facilityConnectionSchema = z.strictObject({
  id: stableId,
  kind: z.enum(['sealed-neck', 'covered-link', 'exposed-link', 'buried-link']),
  geometry: multiPolygonSchema,
  pressureCompartmentId: stableId.optional(),
  from: facilityPortalSchema,
  to: facilityPortalSchema,
})

const envelopeAuthorshipSchema = z.strictObject({
  kind: z.literal('envelope-authored'),
})

const sectionGraphAuthorshipSchema = z.strictObject({
  kind: z.literal('section-graph'),
  compilerVersion: z.literal(1),
  sections: z.array(facilitySectionSchema),
  connections: z.array(facilityConnectionSchema),
})

const facilityAuthorshipSchema = z.discriminatedUnion('kind', [
  envelopeAuthorshipSchema,
  sectionGraphAuthorshipSchema,
])

const rectRoomGeometrySchema = z.strictObject({
  kind: z.literal('rect'),
  x: safeInteger,
  y: safeInteger,
  width: positiveInteger,
  height: positiveInteger,
})

const polygonRoomGeometrySchema = z.strictObject({
  kind: z.literal('polygon'),
  geometry: multiPolygonSchema,
})

const roomGeometrySchema = z.discriminatedUnion('kind', [
  rectRoomGeometrySchema,
  polygonRoomGeometrySchema,
])

const roomPortSchema = z.strictObject({
  id: stableId,
  side: z.enum(['north', 'east', 'south', 'west']),
  offset: normalizedOffset,
  mode: z.enum(['fixed', 'sliding']),
  routeIds: z.array(stableId),
  doorId: stableId.optional(),
})

const roomSchema = z.strictObject({
  id: stableId,
  type: semanticString,
  name: semanticString,
  geometry: roomGeometrySchema,
  ports: z.array(roomPortSchema),
  zoneId: stableId.optional(),
  exterior: z.boolean(),
  tags: z.array(semanticString),
  circulationRole: semanticString.optional(),
  pressureCompartmentId: stableId.optional(),
  facilitySectionId: stableId.optional(),
})

const doorSchema = z.strictObject({
  id: stableId,
  roomId: stableId,
  portId: stableId,
  semantic: semanticString,
  routeIds: z.array(stableId),
  pressureBoundary: z.boolean(),
  pressureRole: z.enum(['inner-hatch', 'outer-hatch', 'bulkhead']).optional(),
  interlockGroupId: stableId.optional(),
  fromCompartmentId: stableId.optional(),
  toCompartmentId: stableId.optional(),
  exterior: z.boolean(),
})

const roomPortAnchorSchema = z.strictObject({
  kind: z.literal('roomPort'),
  roomId: stableId,
  portId: stableId,
})

const doorAnchorSchema = z.strictObject({
  kind: z.literal('door'),
  roomId: stableId,
  doorId: stableId,
})

const junctionAnchorSchema = z.strictObject({
  kind: z.literal('junction'),
  junctionId: stableId,
})

const corridorPointAnchorSchema = z.strictObject({
  kind: z.literal('corridorPoint'),
  corridorId: stableId,
  segmentId: stableId,
  offset: normalizedOffset,
  sourcePointId: stableId.optional(),
})

const freeAnchorSchema = z.strictObject({
  kind: z.literal('free'),
  position: pointSchema,
})

const routeAnchorSchema = z.discriminatedUnion('kind', [
  roomPortAnchorSchema,
  doorAnchorSchema,
  junctionAnchorSchema,
  corridorPointAnchorSchema,
  freeAnchorSchema,
])

const routePathPointSchema = z.strictObject({
  id: stableId,
  position: pointSchema,
  locked: z.boolean(),
})

const routePathSchema = z.strictObject({
  kind: z.literal('orthogonal'),
  points: z.array(routePathPointSchema).min(2),
  segmentIds: z.array(stableId),
})

const routeProfileSchema = z.strictObject({
  version: z.literal(1),
  purpose: semanticString,
  traversalMode: semanticString,
  exposure: z.enum(['interior', 'covered', 'exposed', 'buried']),
  accessRole: semanticString.optional(),
  hazardRoles: z.array(semanticString),
  scenarioRoles: z.array(semanticString),
})

const routeSchema = z.strictObject({
  id: stableId,
  kind: semanticString,
  layerId: stableId,
  width: positiveInteger,
  clearance: nonNegativeInteger,
  startAnchor: routeAnchorSchema,
  endAnchor: routeAnchorSchema,
  path: routePathSchema,
  linkedRouteIds: z.array(stableId),
  profile: routeProfileSchema,
})

const junctionSchema = z.strictObject({
  id: stableId,
  kind: z.enum(['T', 'X', 'hub', 'airlock-chamber']),
  position: pointSchema,
  routeIds: z.array(stableId),
})

const pressureCompartmentSchema = z.strictObject({
  id: stableId,
  label: semanticString,
  kind: z.enum(['exterior', 'pressurized', 'airlock']),
  nominalState: z.enum(['vacuum', 'pressurized', 'cycling', 'unknown']),
  roomIds: z.array(stableId),
  facilitySectionIds: z.array(stableId),
  facilityConnectionIds: z.array(stableId),
})

const pressureInterlockGroupSchema = z.strictObject({
  id: stableId,
  chamberRoomId: stableId,
  innerDoorIds: z.array(stableId),
  outerDoorId: stableId.optional(),
})

const pressureTopologySchema = z.strictObject({
  version: z.literal(2),
  outsideCompartmentId: stableId,
  externalEnvironment: z.enum(['vacuum', 'unknown']),
  compartments: z.array(pressureCompartmentSchema),
  exteriorHatchDoorIds: z.array(stableId),
  interlockGroups: z.array(pressureInterlockGroupSchema),
})

const layerElementSchema = z.strictObject({
  kind: z.enum([
    'envelope', 'structuralVoid', 'zone', 'room', 'port', 'door', 'route',
    'junction', 'facilitySection', 'facilityConnection',
  ]),
  id: stableId,
})

const layerSchema = z.strictObject({
  id: stableId,
  role: semanticString,
  name: semanticString,
  visible: z.boolean(),
  locked: z.boolean(),
  opacity: normalizedOffset,
  order: safeInteger,
  elements: z.array(layerElementSchema),
})

const deckSchema = z.strictObject({
  id: stableId,
  name: semanticString,
  level: safeInteger,
  facilityEnvelope: facilityEnvelopeSchema,
  facilityAuthorship: facilityAuthorshipSchema,
  structuralVoids: z.array(structuralVoidSchema),
  zonePolygons: z.array(zonePolygonSchema),
  rooms: z.array(roomSchema),
  doors: z.array(doorSchema),
  routes: z.array(routeSchema),
  junctions: z.array(junctionSchema),
  pressure: pressureTopologySchema,
  layers: z.array(layerSchema),
})

const mapJsonV2RootSchema: z.ZodType<MapJSONV2> = z.strictObject({
  version: z.literal(MAP_JSON_V2_VERSION),
  documentId: stableId,
  generatorVersion: semanticString,
  units: unitsSchema,
  meta: metadataSchema,
  decks: z.array(deckSchema).min(1),
})

const dispatchSchema = z.strictObject({
  format: z.enum(['map-json-v2', 'map-json-v1', 'legacy-map-json-v1']),
  map: z.unknown(),
})

/** Validates the generated-map dispatch boundary before V3 conversion. */
export function importGeneratedMapToV3(input: unknown): GeneratedMapV3ImportResult {
  try {
    const tagged = dispatchSchema.safeParse(input)
    if (!tagged.success) return zodFailure(tagged.error)

    if (tagged.data.format === 'map-json-v2') {
      const snapshot = snapshotMapDocumentV3(tagged.data.map)
      const parsed = mapJsonV2RootSchema.safeParse(snapshot)
      if (!parsed.success) return zodFailure(parsed.error, ['map'])

      try {
        return { success: true, document: createMapDocumentV3FromSnapshot(copyMapJsonV2(parsed.data)) }
      } catch (error) {
        return {
          success: false,
          diagnostics: [{ path: '$', message: safeErrorMessage(error) }],
        }
      }
    }

    return {
      success: false,
      diagnostics: [{ path: '$', message: 'map-json-v1-migration-not-implemented' }],
    }
  } catch (error) {
    return {
      success: false,
      diagnostics: [{ path: '$', message: `boundary_error: ${safeErrorMessage(error)}` }],
    }
  }
}

function copyMultiPolygon(geometry: MapJSONV2Deck['facilityEnvelope']['geometry']) {
  return {
    polygons: geometry.polygons.map(polygon => ({
      outer: polygon.outer.map(point => ({ x: point.x, y: point.y })),
      ...(polygon.holes === undefined
        ? {}
        : { holes: polygon.holes.map(hole => hole.map(point => ({ x: point.x, y: point.y }))) }),
    })),
  }
}

function copyRoomGeometry(geometry: MapJSONV2RoomGeometry) {
  return geometry.kind === 'rect'
    ? {
        kind: geometry.kind,
        x: geometry.x,
        y: geometry.y,
        width: geometry.width,
        height: geometry.height,
      }
    : { kind: geometry.kind, geometry: copyMultiPolygon(geometry.geometry) }
}

function copyRouteAnchor(anchor: MapJSONV2RouteAnchor): MapJSONV2RouteAnchor {
  switch (anchor.kind) {
    case 'roomPort':
      return { kind: anchor.kind, roomId: anchor.roomId, portId: anchor.portId }
    case 'door':
      return { kind: anchor.kind, roomId: anchor.roomId, doorId: anchor.doorId }
    case 'junction':
      return { kind: anchor.kind, junctionId: anchor.junctionId }
    case 'corridorPoint':
      return {
        kind: anchor.kind,
        corridorId: anchor.corridorId,
        segmentId: anchor.segmentId,
        offset: anchor.offset,
        ...(anchor.sourcePointId === undefined ? {} : { sourcePointId: anchor.sourcePointId }),
      }
    case 'free':
      return { kind: anchor.kind, position: { x: anchor.position.x, y: anchor.position.y } }
  }
}

function copyFacilityAuthorship(authorship: MapJSONV2Deck['facilityAuthorship']) {
  if (authorship.kind === 'envelope-authored') return { kind: authorship.kind }
  return {
    kind: authorship.kind,
    compilerVersion: authorship.compilerVersion,
    sections: authorship.sections.map(section => ({
      id: section.id,
      role: section.role,
      geometry: copyMultiPolygon(section.geometry),
      ...(section.pressureCompartmentId === undefined
        ? {}
        : { pressureCompartmentId: section.pressureCompartmentId }),
    })),
    connections: authorship.connections.map(connection => ({
      id: connection.id,
      kind: connection.kind,
      geometry: copyMultiPolygon(connection.geometry),
      ...(connection.pressureCompartmentId === undefined
        ? {}
        : { pressureCompartmentId: connection.pressureCompartmentId }),
      from: {
        id: connection.from.id,
        sectionId: connection.from.sectionId,
        position: { x: connection.from.position.x, y: connection.from.position.y },
        width: connection.from.width,
        pressureBoundary: connection.from.pressureBoundary,
        ...(connection.from.pressureRole === undefined ? {} : { pressureRole: connection.from.pressureRole }),
        ...(connection.from.fromCompartmentId === undefined ? {} : { fromCompartmentId: connection.from.fromCompartmentId }),
        ...(connection.from.toCompartmentId === undefined ? {} : { toCompartmentId: connection.from.toCompartmentId }),
        ...(connection.from.accessRole === undefined ? {} : { accessRole: connection.from.accessRole }),
      },
      to: {
        id: connection.to.id,
        sectionId: connection.to.sectionId,
        position: { x: connection.to.position.x, y: connection.to.position.y },
        width: connection.to.width,
        pressureBoundary: connection.to.pressureBoundary,
        ...(connection.to.pressureRole === undefined ? {} : { pressureRole: connection.to.pressureRole }),
        ...(connection.to.fromCompartmentId === undefined ? {} : { fromCompartmentId: connection.to.fromCompartmentId }),
        ...(connection.to.toCompartmentId === undefined ? {} : { toCompartmentId: connection.to.toCompartmentId }),
        ...(connection.to.accessRole === undefined ? {} : { accessRole: connection.to.accessRole }),
      },
    })),
  }
}

function copyMapJsonV2Deck(deck: MapJSONV2Deck): MapDeckV3Content {
  return {
    id: deck.id,
    name: deck.name,
    level: deck.level,
    facilityEnvelope: {
      id: deck.facilityEnvelope.id,
      archetype: deck.facilityEnvelope.archetype,
      geometry: copyMultiPolygon(deck.facilityEnvelope.geometry),
    },
    facilityAuthorship: copyFacilityAuthorship(deck.facilityAuthorship),
    structuralVoids: deck.structuralVoids.map(voidValue => ({
      id: voidValue.id,
      kind: voidValue.kind,
      geometry: copyMultiPolygon(voidValue.geometry),
      traversable: voidValue.traversable,
      visibleToPlayer: voidValue.visibleToPlayer,
    })),
    zonePolygons: deck.zonePolygons.map(zone => ({
      id: zone.id,
      role: zone.role,
      geometry: copyMultiPolygon(zone.geometry),
      adjacencyConstraints: zone.adjacencyConstraints.map(constraint => ({
        kind: constraint.kind,
        targetRole: constraint.targetRole,
        ...(constraint.weight === undefined ? {} : { weight: constraint.weight }),
      })),
    })),
    rooms: deck.rooms.map(room => ({
      id: room.id,
      type: room.type,
      name: room.name,
      geometry: copyRoomGeometry(room.geometry),
      ports: room.ports.map(port => ({
        id: port.id,
        side: port.side,
        offset: port.offset,
        mode: port.mode,
        routeIds: [...port.routeIds],
        ...(port.doorId === undefined ? {} : { doorId: port.doorId }),
      })),
      ...(room.zoneId === undefined ? {} : { zoneId: room.zoneId }),
      exterior: room.exterior,
      tags: [...room.tags],
      ...(room.circulationRole === undefined ? {} : { circulationRole: room.circulationRole }),
      ...(room.pressureCompartmentId === undefined
        ? {}
        : { pressureCompartmentId: room.pressureCompartmentId }),
      ...(room.facilitySectionId === undefined ? {} : { facilitySectionId: room.facilitySectionId }),
    })),
    doors: deck.doors.map(door => ({
      id: door.id,
      roomId: door.roomId,
      portId: door.portId,
      semantic: door.semantic,
      routeIds: [...door.routeIds],
      pressureBoundary: door.pressureBoundary,
      ...(door.pressureRole === undefined ? {} : { pressureRole: door.pressureRole }),
      ...(door.interlockGroupId === undefined ? {} : { interlockGroupId: door.interlockGroupId }),
      ...(door.fromCompartmentId === undefined ? {} : { fromCompartmentId: door.fromCompartmentId }),
      ...(door.toCompartmentId === undefined ? {} : { toCompartmentId: door.toCompartmentId }),
      exterior: door.exterior,
    })),
    routes: deck.routes.map(route => ({
      id: route.id,
      kind: route.kind,
      layerId: route.layerId,
      width: route.width,
      clearance: route.clearance,
      startAnchor: copyRouteAnchor(route.startAnchor),
      endAnchor: copyRouteAnchor(route.endAnchor),
      path: {
        kind: route.path.kind,
        points: route.path.points.map(point => ({
          id: point.id,
          position: { x: point.position.x, y: point.position.y },
          locked: point.locked,
        })),
        segmentIds: [...route.path.segmentIds],
      },
      linkedRouteIds: [...route.linkedRouteIds],
      profile: {
        version: route.profile.version,
        purpose: route.profile.purpose,
        traversalMode: route.profile.traversalMode,
        exposure: route.profile.exposure,
        ...(route.profile.accessRole === undefined ? {} : { accessRole: route.profile.accessRole }),
        hazardRoles: [...route.profile.hazardRoles],
        scenarioRoles: [...route.profile.scenarioRoles],
      },
    })),
    junctions: deck.junctions.map(junction => ({
      id: junction.id,
      kind: junction.kind,
      position: { x: junction.position.x, y: junction.position.y },
      routeIds: [...junction.routeIds],
    })),
    pressure: {
      version: deck.pressure.version,
      outsideCompartmentId: deck.pressure.outsideCompartmentId,
      externalEnvironment: deck.pressure.externalEnvironment,
      compartments: deck.pressure.compartments.map(compartment => ({
        id: compartment.id,
        label: compartment.label,
        kind: compartment.kind,
        nominalState: compartment.nominalState,
        roomIds: [...compartment.roomIds],
        facilitySectionIds: [...compartment.facilitySectionIds],
        facilityConnectionIds: [...compartment.facilityConnectionIds],
      })),
      exteriorHatchDoorIds: [...deck.pressure.exteriorHatchDoorIds],
      interlockGroups: deck.pressure.interlockGroups.map(group => ({
        id: group.id,
        chamberRoomId: group.chamberRoomId,
        innerDoorIds: [...group.innerDoorIds],
        ...(group.outerDoorId === undefined ? {} : { outerDoorId: group.outerDoorId }),
      })),
    },
    layers: deck.layers.map(layer => ({
      id: layer.id,
      role: layer.role,
      name: layer.name,
      visible: layer.visible,
      locked: layer.locked,
      opacity: layer.opacity,
      order: layer.order,
      elements: layer.elements.map(element => ({ kind: element.kind, id: element.id })),
    })),
  }
}

function copyMapJsonV2(map: MapJSONV2): MapDocumentV3Content {
  return {
    id: map.documentId,
    archetype: map.meta.archetype,
    generatorVersion: map.generatorVersion,
    decks: map.decks.map(copyMapJsonV2Deck),
    locks: [],
    provenance: {
      source: 'map-json-v2',
      sourceVersion: MAP_JSON_V2_VERSION,
      seed: map.meta.seed,
      subtype: map.meta.subtype,
      sizeTier: map.meta.sizeTier,
      generatedAt: map.meta.generatedAt,
      stages: [{ name: 'generated-map-import', version: '2' }],
    },
  }
}

function safeErrorMessage(error: unknown): string {
  try {
    return error instanceof Error ? error.message : String(error)
  } catch {
    return 'Unknown generated map boundary error'
  }
}

function zodFailure(
  error: z.ZodError,
  prefix: readonly PropertyKey[] = [],
): GeneratedMapV3ImportResult {
  const diagnostics = error.issues.flatMap(issue => {
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map(key => ({
        path: formatPath([...prefix, ...issue.path, key]),
        message: issue.message,
      }))
    }
    return [{
      path: formatPath([...prefix, ...issue.path]),
      message: issue.message,
    }]
  })
  return { success: false, diagnostics }
}

function formatPath(path: readonly PropertyKey[]): string {
  return path.reduce<string>((result, part) =>
    typeof part === 'number'
      ? `${result}[${part}]`
      : `${result}.${String(part)}`,
  '$')
}
