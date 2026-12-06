import {
  generateMap,
  type GenerationResult,
  type GeneratorOptions,
} from '../generators/generator'
import type { MapJSONV2 } from '../generators/mapJsonV2'
import type { GridMaterializationSnapshot } from '../generators/gridGenerator/occupancyMaterialization'
import { writeGridMaterializationAsMapJsonV1ForCorpus } from '../generators/gridGenerator/mapJsonV1CompatibilityWriter'
import type { ValidationIssue } from '../generators/types'
import type { ProductionGenerationDependencies } from '../generators/productionGenerationDependencies'
import {
  normalizeMultiPolygon,
  type Door,
  type Junction,
  type PressureCompartment,
  type PressureInterlockGroup,
  type Room,
  type RoomPort,
  type Route,
  type RouteAnchor,
} from '../domain/mapDocumentV2'
import type { MapDeckV3, MapDocumentV3 } from '../domain/mapDocumentV3'
import type { CandidateAcceptanceSession } from '../persistence/generatedMapV2Acceptance'
import { createCandidateAcceptanceSession } from '../persistence/generatedMapV2Acceptance'
import { importGeneratedMapToV3 } from '../persistence/generatedMapV3Importer'
import { generateGridMaterialization } from '../generators/gridGenerator/occupancyMaterialization'

import { stableHash, stableJson } from './stableJson'
import { createStrictTestProductionGenerationDependencies } from './productionGenerationDependencies'

type ExplicitRequestFields =
  | 'seed'
  | 'archetype'
  | 'subtype'
  | 'sizeTier'
  | 'loopiness'
  | 'danger'
  | 'qualityProfile'

export type GenerationCorpusRequest =
  & Required<Pick<GeneratorOptions, ExplicitRequestFields>>
  & Pick<GeneratorOptions, 'styleProfile'>

type SemanticStatus = 'pass' | 'warning' | 'error'
type SemanticStatusKey =
  | 'playabilityStatus'
  | 'facilityStructureStatus'
  | 'pressureStatus'

export interface GenerationCorpusCase {
  id: string
  request: GenerationCorpusRequest
  expected: GenerationCorpusSummary
  v2Expected: CorpusPinValues
}

export interface GenerationCorpusSummary {
  caseId: string
  requestHash: string
  documentHash: string
  roomCount: number
  connectorCount: number
  doorCount: number
  candidateCount: number
  selectedCandidateIndex: number
  issueCodes: string[]
  playabilityStatus: SemanticStatus
  facilityStructureStatus: SemanticStatus
  pressureStatus: SemanticStatus
}

export interface GenerationHistoricalInputCase extends Omit<GenerationCorpusCase, 'v2Expected'> {
  coverage: string
  request: GenerationCorpusRequest & Required<Pick<GeneratorOptions, 'styleProfile'>>
}

export type GenerationCorpusRunner = (
  options: GeneratorOptions,
  dependencies: ProductionGenerationDependencies,
) => GenerationResult

export class GenerationCorpusError extends Error {
  constructor(
    public readonly caseId: string,
    public readonly issues: readonly ValidationIssue[],
  ) {
    const detail = issues.map(issue => `${issue.stage}: ${issue.message}`).join('; ')
    super(`Generation corpus case ${caseId} failed: ${detail || 'no issue data'}`)
    this.name = 'GenerationCorpusError'
  }

  toJSON(): { caseId: string; issues: readonly ValidationIssue[] } {
    return {
      caseId: this.caseId,
      issues: this.issues,
    }
  }
}

export const GENERATION_CORPUS = [
  {
    id: 'ship-courier-xs',
    request: {
      seed: 'corpus-ship-courier-v1',
      archetype: 'ship',
      subtype: 'courier',
      sizeTier: 'xs',
      loopiness: 0.45,
      danger: 0.3,
      qualityProfile: 'standard',
    },
    expected: {
      caseId: 'ship-courier-xs',
      requestHash: 'deb7a7f7',
      documentHash: '4af57c3d',
      roomCount: 8,
      connectorCount: 16,
      doorCount: 9,
      candidateCount: 4,
      selectedCandidateIndex: 1,
      issueCodes: [],
      playabilityStatus: 'warning',
      facilityStructureStatus: 'pass',
      pressureStatus: 'pass',
    },
    v2Expected: {
      selectedIndex: 1,
      transportHash: 'd1aa672e',
      importedHash: '0a7ea559',
      semanticHash: '0578e179',
    },
  },
  {
    id: 'station-research-xs',
    request: {
      seed: 'corpus-station-research-v1',
      archetype: 'station',
      subtype: 'research',
      sizeTier: 'xs',
      loopiness: 0.55,
      danger: 0.35,
      qualityProfile: 'standard',
    },
    expected: {
      caseId: 'station-research-xs',
      requestHash: '68410663',
      documentHash: '0b5ea889',
      roomCount: 8,
      connectorCount: 25,
      doorCount: 9,
      candidateCount: 4,
      selectedCandidateIndex: 1,
      issueCodes: [],
      playabilityStatus: 'pass',
      facilityStructureStatus: 'pass',
      pressureStatus: 'pass',
    },
    v2Expected: {
      selectedIndex: 1,
      transportHash: '107c7c44',
      importedHash: '1ef6c536',
      semanticHash: 'ec7593de',
    },
  },
  {
    id: 'outpost-mining-xs',
    request: {
      seed: 'corpus-outpost-mining-v1',
      archetype: 'outpost',
      subtype: 'mining',
      sizeTier: 'xs',
      loopiness: 0.4,
      danger: 0.4,
      qualityProfile: 'standard',
    },
    expected: {
      caseId: 'outpost-mining-xs',
      requestHash: '9000ff49',
      documentHash: '5d02e11b',
      roomCount: 8,
      connectorCount: 20,
      doorCount: 10,
      candidateCount: 4,
      selectedCandidateIndex: 2,
      issueCodes: [],
      playabilityStatus: 'pass',
      facilityStructureStatus: 'pass',
      pressureStatus: 'pass',
    },
    v2Expected: {
      selectedIndex: 2,
      transportHash: 'd317cd5c',
      importedHash: 'c8d5d455',
      semanticHash: '187483ce',
    },
  },
] as const satisfies readonly GenerationCorpusCase[]

export const GENERATION_HISTORICAL_INPUTS = [
  {
    id: 'ship-freighter-qwhjgv9k-historical-grid-smoke',
    request: {
      seed: 'QWHJGV9K',
      archetype: 'ship',
      subtype: 'freighter',
      styleProfile: 'utilitarian',
      sizeTier: 'md',
      loopiness: 0.5,
      danger: 0.3,
      qualityProfile: 'draft',
    },
    coverage: 'current occupancy-engine smoke coverage using the historical QWHJGV9K freeze input',
    expected: {
      caseId: 'ship-freighter-qwhjgv9k-historical-grid-smoke',
      requestHash: '5b1aff1c',
      documentHash: 'ea0aea69',
      roomCount: 18,
      connectorCount: 33,
      doorCount: 22,
      candidateCount: 1,
      selectedCandidateIndex: 0,
      issueCodes: [],
      playabilityStatus: 'warning',
      facilityStructureStatus: 'pass',
      pressureStatus: 'pass',
    },
  },
] as const satisfies readonly GenerationHistoricalInputCase[]

export function runGenerationCorpusCase(
  fixture: GenerationCorpusCase,
  runner: GenerationCorpusRunner = generateMap,
): GenerationCorpusSummary {
  const result = runner(
    fixture.request,
    createStrictTestProductionGenerationDependencies('2026-08-03T00:00:00.000Z'),
  )

  if (!result.success || !result.map) {
    const issues = result.issues.length > 0
      ? result.issues.map(issue => ({ ...issue }))
      : [{
          severity: 'error' as const,
          stage: 'generator',
          message: 'Generation failed without issue data',
        }]
    throw new GenerationCorpusError(fixture.id, issues)
  }

  const document = JSON.parse(JSON.stringify(result.map)) as typeof result.map
  const { generatedAt: _generatedAt, ...stableMeta } = document.meta
  const normalizedDocument = { ...document, meta: stableMeta }

  const metrics = document.meta.ttrpgMetrics
  const selection = document.meta.candidateSelection
  if (!selection) {
    throw new GenerationCorpusError(fixture.id, [{
      severity: 'error',
      stage: 'corpus',
      message: 'Missing candidate selection metadata',
    }])
  }
  const roomCount = document.decks.reduce((count, deck) => count + deck.rooms.length, 0)
  const connectorCount = document.decks.reduce((count, deck) => count + deck.routes.length, 0)
  const doorCount = document.decks.reduce((count, deck) => count + deck.doors.length, 0)

  return {
    caseId: fixture.id,
    requestHash: stableHash(fixture.request),
    documentHash: stableHash(normalizedDocument),
    roomCount,
    connectorCount,
    doorCount,
    candidateCount: selection.requestedCandidates,
    selectedCandidateIndex: selection.selectedIndex,
    issueCodes: result.issues
      .map(issue => `${issue.severity}:${issue.stage}:${issue.message}`)
      .sort(),
    playabilityStatus: requireSemanticStatus(fixture.id, metrics, 'playabilityStatus'),
    facilityStructureStatus: requireSemanticStatus(fixture.id, metrics, 'facilityStructureStatus'),
    pressureStatus: requireSemanticStatus(fixture.id, metrics, 'pressureStatus'),
  }
}

export function runProductionCorpusV2Parity(
  fixture: GenerationCorpusCase,
): CorpusParityEvidence & { readonly pins: CorpusPinValues } {
  const generatedAt = '2026-08-03T00:00:00.000Z'
  const session = createCandidateAcceptanceSession()
  const result = generateMap(fixture.request, {
    generatedAt: () => generatedAt,
    candidateAcceptance: map => {
      const accepted = session.accept(map)
      return accepted.success
        ? { success: true, payload: accepted.payload }
        : {
            success: false,
            diagnostics: accepted.diagnostics,
          }
    },
  })
  if (!result.success || !result.map?.meta.candidateSelection) {
    throw new GenerationCorpusError(fixture.id, result.issues)
  }
  const selectedSeed = result.map.meta.candidateSelection.selectedSeed
  const generated = generateGridMaterialization(
    { ...fixture.request, seed: selectedSeed },
    generatedAt,
    [],
  )
  if (!generated.success || !generated.snapshot) {
    throw new TypeError(`Corpus selected materialization failed: ${fixture.id}`)
  }
  const registry = new CorpusCandidateMaterializationRegistry()
  registry.record(result.map, generated.snapshot)
  const parity = runV2AndV1ParityForSelectedMaterialization({
    payload: result.map,
    selectedSeed,
    registry,
    session,
  })
  const accepted = session.resolve(result.map)
  return {
    ...parity,
    pins: {
      selectedIndex: result.map.meta.candidateSelection.selectedIndex,
      transportHash: stableHash(normalizeGeneratedMapV2ForCorpus(result.map)),
      importedHash: stableHash(normalizeImportedV3ForCorpus(accepted.document)),
      semanticHash: stableHash(parity.v2),
    },
  }
}

function requireSemanticStatus(
  caseId: string,
  metrics: {
    readonly playabilityStatus?: SemanticStatus
    readonly facilityStructureStatus?: SemanticStatus
    readonly pressureStatus?: SemanticStatus
  },
  key: SemanticStatusKey,
): SemanticStatus {
  const status = metrics[key]
  if (status === undefined) {
    throw new GenerationCorpusError(caseId, [{
      severity: 'error',
      stage: 'corpus',
      message: `Missing semantic validator status: ${key}`,
    }])
  }

  return status
}

export function normalizeGeneratedMapV2ForCorpus(map: Readonly<MapJSONV2>): unknown {
  const normalized = jsonCopy(map)
  return {
    ...normalized,
    meta: { ...normalized.meta, generatedAt: '<generated-at>' },
  }
}

export function normalizeImportedV3ForCorpus(document: MapDocumentV3): unknown {
  const normalized = jsonCopy(document)
  return {
    ...normalized,
    provenance: {
      ...normalized.provenance,
      ...(normalized.provenance.generatedAt === undefined
        ? {}
        : { generatedAt: '<generated-at>' }),
    },
  }
}

export interface GeneratedSemanticsCorpusInput {
  readonly payload: Readonly<MapJSONV2>
  readonly document: MapDocumentV3
}

export function projectGeneratedSemanticsForCorpus(
  input: GeneratedSemanticsCorpusInput,
): unknown {
  const selection = input.payload.meta.candidateSelection
  if (selection === undefined) {
    throw new TypeError('Corpus semantic projection requires candidate selection metadata')
  }

  return {
    archetype: input.payload.meta.archetype,
    decks: [...input.document.decks]
      .sort((left, right) => compareSemanticValues(
        [left.level, left.name, normalizeMultiPolygon(left.facilityEnvelope.geometry)],
        [right.level, right.name, normalizeMultiPolygon(right.facilityEnvelope.geometry)],
      ))
      .map((deck, deckOrdinal) => projectDeckSemantics(deck, deckOrdinal)),
    metrics: jsonCopy(input.payload.meta.ttrpgMetrics),
    candidateSelection: {
      selectedSeed: selection.selectedSeed,
      selectedIndex: selection.selectedIndex,
      objectives: jsonCopy(selection.objectives),
      reasonCodes: [...selection.reasonCodes],
    },
  }
}

interface SemanticIndexes {
  readonly room: ReadonlyMap<string, string>
  readonly port: ReadonlyMap<string, string>
  readonly route: ReadonlyMap<string, string>
  readonly junction: ReadonlyMap<string, string>
  readonly door: ReadonlyMap<string, string>
  readonly compartment: ReadonlyMap<string, string>
  readonly interlock: ReadonlyMap<string, string>
  readonly segment: ReadonlyMap<string, string>
  readonly routeReversed: ReadonlyMap<string, boolean>
}

function projectDeckSemantics(deck: MapDeckV3, deckOrdinal: number): unknown {
  const roomBase = new Map(deck.rooms.map(room => [String(room.id), roomSemanticBase(room)]))
  const portBase = new Map(deck.rooms.flatMap(room => room.ports.map(port => [
    String(port.id),
    { room: roomBase.get(String(room.id)), ...portSemanticBase(port) },
  ] as const)))
  const routeBase = new Map(deck.routes.map(route => [
    String(route.id), canonicalRouteBase(route),
  ]))
  const junctionBase = new Map(deck.junctions.map(junction => [String(junction.id), junctionSemanticBase(junction)]))
  const doorBase = new Map(deck.doors.map(door => [String(door.id), doorSemanticBase(door)]))
  const compartments = deck.pressure?.compartments ?? []
  const interlocks = deck.pressure?.interlockGroups ?? []
  const compartmentBase = new Map(compartments.map(compartment => [
    String(compartment.id), compartmentSemanticBase(compartment),
  ]))
  const interlockBase = new Map(interlocks.map(interlock => [
    String(interlock.id), interlockSemanticBase(interlock),
  ]))
  const semanticReference = (id: string, values: ReadonlyMap<string, unknown>) =>
    values.get(id) ?? null

  const rooms = orderSemanticEntities(
    'room', deckOrdinal, deck.rooms,
    room => [room.type, room.name, room.geometry],
    room => ({
      ...roomSemanticBase(room),
      pressureCompartment: room.pressureCompartmentId === undefined
        ? null
        : semanticReference(String(room.pressureCompartmentId), compartmentBase),
    }),
  )
  const roomOrdinal = tokenMap(rooms, room => String(room.id), 'room')

  const portsWithRoom = deck.rooms.flatMap(room => room.ports.map(port => ({ room, port })))
  const ports = orderSemanticEntities(
    'port', deckOrdinal, portsWithRoom,
    item => [requireToken(roomOrdinal, item.room.id), sideOrdinal(item.port.side), item.port.offset],
    item => ({
      room: roomBase.get(String(item.room.id)),
      ...portSemanticBase(item.port),
      routes: item.port.routeIds.map(id => semanticReference(String(id), routeBase)).sort(compareSemanticValues),
      door: item.port.doorId === undefined
        ? null
        : semanticReference(String(item.port.doorId), doorBase),
    }),
  )
  const portOrdinal = tokenMap(ports, item => String(item.port.id), 'port')

  const junctions = orderSemanticEntities(
    'junction', deckOrdinal, deck.junctions,
    junction => [junction.position.y, junction.position.x, junction.kind],
    junction => ({
      ...junctionSemanticBase(junction),
      routes: junction.routeIds.map(id => semanticReference(String(id), routeBase)).sort(compareSemanticValues),
    }),
  )
  const junctionOrdinal = tokenMap(junctions, junction => String(junction.id), 'junction')

  const doors = orderSemanticEntities(
    'door', deckOrdinal, deck.doors,
    door => [
      requireToken(roomOrdinal, door.roomId),
      requireToken(portOrdinal, door.portId),
      door.semantic,
    ],
    door => ({
      ...doorSemanticBase(door),
      room: semanticReference(String(door.roomId), roomBase),
      port: semanticReference(String(door.portId), portBase),
      routes: door.routeIds.map(id => semanticReference(String(id), routeBase)).sort(compareSemanticValues),
      interlock: door.interlockGroupId === undefined
        ? null
        : semanticReference(String(door.interlockGroupId), interlockBase),
      fromCompartment: door.fromCompartmentId === undefined
        ? null
        : semanticReference(String(door.fromCompartmentId), compartmentBase),
      toCompartment: door.toCompartmentId === undefined
        ? null
        : semanticReference(String(door.toCompartmentId), compartmentBase),
    }),
  )
  const doorOrdinal = tokenMap(doors, door => String(door.id), 'door')

  const anchorSemanticKey = (anchor: RouteAnchor): unknown => {
    switch (anchor.kind) {
      case 'roomPort':
        return {
          kind: anchor.kind,
          room: semanticReference(String(anchor.roomId), roomBase),
          port: semanticReference(String(anchor.portId), portBase),
        }
      case 'door':
        return {
          kind: anchor.kind,
          room: semanticReference(String(anchor.roomId), roomBase),
          door: semanticReference(String(anchor.doorId), doorBase),
        }
      case 'junction':
        return { kind: anchor.kind, junction: semanticReference(String(anchor.junctionId), junctionBase) }
      case 'corridorPoint':
        const targetRoute = deck.routes.find(route => String(route.id) === String(anchor.corridorId))
        const targetReversed = targetRoute === undefined ? false : routeUsesReversedPath(targetRoute)
        return {
          kind: anchor.kind,
          route: semanticReference(String(anchor.corridorId), routeBase),
          segment: {
            route: semanticReference(String(anchor.corridorId), routeBase),
            index: canonicalSegmentIndex(
              deck.routes,
              String(anchor.corridorId),
              String(anchor.segmentId),
              targetReversed,
            ),
          },
          offset: targetReversed ? 1 - anchor.offset : anchor.offset,
        }
      case 'free':
        return { kind: anchor.kind, position: anchor.position }
    }
  }
  const routes = orderSemanticEntities(
    'route', deckOrdinal, deck.routes,
    route => [
      route.kind,
      canonicalRouteSemantics(route, anchorSemanticKey),
    ],
    route => ({
      ...canonicalRouteSemantics(route, anchorSemanticKey),
      linkedRoutes: route.linkedRouteIds
        .map(id => semanticReference(String(id), routeBase))
        .sort(compareSemanticValues),
    }),
  )
  const routeOrdinal = tokenMap(routes, route => String(route.id), 'route')
  const segmentOrdinal = new Map<string, string>()
  const routeReversed = new Map<string, boolean>()
  routes.forEach((route, routeIndex) => {
    const reversed = routeUsesReversedPath(route)
    routeReversed.set(String(route.id), reversed)
    const segmentIds = reversed ? [...route.path.segmentIds].reverse() : route.path.segmentIds
    segmentIds.forEach((id, index) => {
      segmentOrdinal.set(String(id), `segment:${routeIndex}:${index}`)
    })
  })

  const orderedCompartments = orderSemanticEntities(
    'compartment', deckOrdinal, compartments,
    compartment => [
      compartment.kind, compartment.label, compartment.nominalState,
      sortCanonicalTokens(compartment.roomIds.map(id => requireToken(roomOrdinal, id))),
    ],
    compartment => ({
      ...compartmentSemanticBase(compartment),
      rooms: compartment.roomIds.map(id => semanticReference(String(id), roomBase)).sort(compareSemanticValues),
    }),
  )
  const compartmentOrdinal = tokenMap(
    orderedCompartments, compartment => String(compartment.id), 'compartment',
  )
  const orderedInterlocks = orderSemanticEntities(
    'interlock', deckOrdinal, interlocks,
    interlock => [
      requireToken(roomOrdinal, interlock.chamberRoomId),
      sortCanonicalTokens(interlock.innerDoorIds.map(id => requireToken(doorOrdinal, id))),
      interlock.outerDoorId === undefined ? null : requireToken(doorOrdinal, interlock.outerDoorId),
    ],
    interlock => ({
      chamberRoom: semanticReference(String(interlock.chamberRoomId), roomBase),
      innerDoors: interlock.innerDoorIds.map(id => semanticReference(String(id), doorBase)).sort(compareSemanticValues),
      outerDoor: interlock.outerDoorId === undefined
        ? null
        : semanticReference(String(interlock.outerDoorId), doorBase),
    }),
  )
  const interlockOrdinal = tokenMap(
    orderedInterlocks, interlock => String(interlock.id), 'interlock',
  )
  const indexes: SemanticIndexes = {
    room: roomOrdinal,
    port: portOrdinal,
    route: routeOrdinal,
    junction: junctionOrdinal,
    door: doorOrdinal,
    compartment: compartmentOrdinal,
    interlock: interlockOrdinal,
    segment: segmentOrdinal,
    routeReversed,
  }
  const exteriorHatches = new Set(
    (deck.pressure?.exteriorHatchDoorIds ?? []).map(String),
  )

  return {
    envelope: normalizeMultiPolygon(deck.facilityEnvelope.geometry),
    structuralVoids: deck.structuralVoids
      .map(item => normalizeMultiPolygon(item.geometry))
      .sort(compareSemanticValues),
    rooms: rooms.map(room => ({
      ...roomSemanticBase(room),
      pressureCompartment: optionalToken(indexes.compartment, room.pressureCompartmentId),
    })),
    ports: ports.map(({ room, port }) => ({
      room: requireToken(indexes.room, room.id),
      ...portSemanticBase(port),
      routes: sortCanonicalTokens(port.routeIds.map(id => requireToken(indexes.route, id))),
      door: optionalToken(indexes.door, port.doorId),
    })),
    routes: routes.map(route => {
      const canonical = canonicalRouteSemantics(route, anchor => projectAnchor(anchor, indexes))
      return {
      kind: route.kind,
      width: route.width,
      clearance: route.clearance,
      startAnchor: canonical.startAnchor,
      endAnchor: canonical.endAnchor,
      path: {
        points: canonical.points.map(position => ({ position: jsonCopy(position) })),
        segments: canonical.segmentIds.map(id => requireToken(indexes.segment, id)),
      },
      linkedRoutes: sortCanonicalTokens(
        route.linkedRouteIds.map(id => requireToken(indexes.route, id)),
      ),
    }}),
    junctions: junctions.map(junction => ({
      kind: junction.kind,
      position: jsonCopy(junction.position),
      routes: sortCanonicalTokens(junction.routeIds.map(id => requireToken(indexes.route, id))),
    })),
    doors: doors.map(door => ({
      room: requireToken(indexes.room, door.roomId),
      port: requireToken(indexes.port, door.portId),
      semantic: door.semantic,
      routes: sortCanonicalTokens(door.routeIds.map(id => requireToken(indexes.route, id))),
      pressureBoundary: door.pressureBoundary,
      pressureRole: door.pressureRole ?? null,
      interlock: optionalToken(indexes.interlock, door.interlockGroupId),
      fromCompartment: optionalToken(indexes.compartment, door.fromCompartmentId),
      toCompartment: optionalToken(indexes.compartment, door.toCompartmentId),
      exterior: door.exterior,
      exteriorHatch: exteriorHatches.has(String(door.id)),
    })),
    pressure: {
      outsideCompartment: deck.pressure === undefined
        ? null
        : requireToken(indexes.compartment, deck.pressure.outsideCompartmentId),
      externalEnvironment: deck.pressure?.externalEnvironment ?? null,
      compartments: orderedCompartments.map(compartment => ({
        label: compartment.label,
        kind: compartment.kind,
        nominalState: compartment.nominalState,
        rooms: sortCanonicalTokens(compartment.roomIds.map(id => requireToken(indexes.room, id))),
      })),
      interlocks: orderedInterlocks.map(interlock => ({
        chamberRoom: requireToken(indexes.room, interlock.chamberRoomId),
        innerDoors: sortCanonicalTokens(
          interlock.innerDoorIds.map(id => requireToken(indexes.door, id)),
        ),
        outerDoor: optionalToken(indexes.door, interlock.outerDoorId),
      })),
    },
  }
}

function roomSemanticBase(room: Room) {
  return {
    type: room.type,
    name: room.name,
    geometry: jsonCopy(room.geometry),
    exterior: room.exterior,
    tags: [...room.tags].sort(),
    circulationRole: room.circulationRole ?? null,
  }
}

function portSemanticBase(port: RoomPort) {
  return { side: port.side, offset: port.offset, mode: port.mode }
}

function canonicalRouteBase(route: Route) {
  const points = routeUsesReversedPath(route)
    ? [...route.path.points].reverse().map(point => point.position)
    : route.path.points.map(point => point.position)
  return {
    kind: route.kind,
    width: route.width,
    clearance: route.clearance,
    path: points,
  }
}

function routeUsesReversedPath(route: Route): boolean {
  return compareSemanticValues(
    route.path.points.map(point => point.position),
    [...route.path.points].reverse().map(point => point.position),
  ) > 0
}

function canonicalRouteSemantics(
  route: Route,
  projectAnchorValue: (anchor: RouteAnchor) => unknown,
) {
  const forward = {
    startAnchor: projectAnchorValue(route.startAnchor),
    endAnchor: projectAnchorValue(route.endAnchor),
    points: route.path.points.map(point => point.position),
    segmentIds: [...route.path.segmentIds],
  }
  const reverse = {
    startAnchor: projectAnchorValue(route.endAnchor),
    endAnchor: projectAnchorValue(route.startAnchor),
    points: [...route.path.points].reverse().map(point => point.position),
    segmentIds: [...route.path.segmentIds].reverse(),
  }
  return compareSemanticValues(
    [forward.points, forward.startAnchor, forward.endAnchor],
    [reverse.points, reverse.startAnchor, reverse.endAnchor],
  ) <= 0 ? forward : reverse
}

function junctionSemanticBase(junction: Junction) {
  return { kind: junction.kind, position: junction.position }
}

function doorSemanticBase(door: Door) {
  return {
    semantic: door.semantic,
    pressureBoundary: door.pressureBoundary,
    pressureRole: door.pressureRole ?? null,
    exterior: door.exterior,
  }
}

function compartmentSemanticBase(compartment: PressureCompartment) {
  return {
    label: compartment.label,
    kind: compartment.kind,
    nominalState: compartment.nominalState,
  }
}

function interlockSemanticBase(_interlock: PressureInterlockGroup) {
  return { kind: 'pressure-interlock' }
}

function orderSemanticEntities<T>(
  kind: string,
  deckOrdinal: number,
  values: readonly T[],
  primary: (value: T) => unknown,
  full: (value: T) => unknown,
): T[] {
  const keyed = values.map(value => ({
    value,
    primary: primary(value),
    full: stableJson(full(value)),
  }))
  keyed.sort((left, right) =>
    compareSemanticValues(left.primary, right.primary) || compareText(left.full, right.full))
  for (let index = 1; index < keyed.length; index++) {
    if (
      compareSemanticValues(keyed[index - 1].primary, keyed[index].primary) === 0 &&
      keyed[index - 1].full === keyed[index].full
    ) {
      throw new TypeError(
        `Corpus semantic ordering is ambiguous for ${kind} on deck ${deckOrdinal}`,
      )
    }
  }
  return keyed.map(item => item.value)
}

function tokenMap<T>(
  values: readonly T[],
  id: (value: T) => string,
  kind: string,
): ReadonlyMap<string, string> {
  return new Map(values.map((value, index) => [id(value), `${kind}:${index}`]))
}

function requireToken(tokens: ReadonlyMap<string, string>, id: unknown): string {
  const token = tokens.get(String(id))
  if (token === undefined) {
    throw new TypeError(`Corpus semantic reference does not resolve: ${String(id)}`)
  }
  return token
}

function optionalToken(tokens: ReadonlyMap<string, string>, id: unknown): string | null {
  return id === undefined ? null : requireToken(tokens, id)
}

function projectAnchor(anchor: RouteAnchor, indexes: SemanticIndexes): unknown {
  switch (anchor.kind) {
    case 'roomPort':
      return {
        kind: anchor.kind,
        room: requireToken(indexes.room, anchor.roomId),
        port: requireToken(indexes.port, anchor.portId),
      }
    case 'door':
      return {
        kind: anchor.kind,
        room: requireToken(indexes.room, anchor.roomId),
        door: requireToken(indexes.door, anchor.doorId),
      }
    case 'junction':
      return { kind: anchor.kind, junction: requireToken(indexes.junction, anchor.junctionId) }
    case 'corridorPoint':
      const reversed = indexes.routeReversed.get(String(anchor.corridorId)) ?? false
      return {
        kind: anchor.kind,
        route: requireToken(indexes.route, anchor.corridorId),
        segment: requireToken(indexes.segment, anchor.segmentId),
        offset: reversed ? 1 - anchor.offset : anchor.offset,
      }
    case 'free':
      return { kind: anchor.kind, position: jsonCopy(anchor.position) }
  }
}

function sideOrdinal(side: RoomPort['side']): number {
  return ['north', 'east', 'south', 'west'].indexOf(side)
}

function canonicalSegmentIndex(
  routes: readonly Route[],
  routeId: string,
  id: string,
  reversed: boolean,
): number | null {
  const route = routes.find(candidate => String(candidate.id) === routeId)
  if (route === undefined) return null
  const segmentIds = reversed ? [...route.path.segmentIds].reverse() : route.path.segmentIds
  const index = segmentIds.findIndex(candidate => String(candidate) === id)
  return index >= 0 ? index : null
}

function sortCanonicalTokens(tokens: string[]): string[] {
  return tokens.sort((left, right) => {
    const [leftKind, ...leftOrdinals] = left.split(':')
    const [rightKind, ...rightOrdinals] = right.split(':')
    const kindOrder = compareText(leftKind, rightKind)
    if (kindOrder !== 0) return kindOrder
    for (let index = 0; index < Math.max(leftOrdinals.length, rightOrdinals.length); index++) {
      const ordinalOrder = Number(leftOrdinals[index] ?? -1) - Number(rightOrdinals[index] ?? -1)
      if (ordinalOrder !== 0) return ordinalOrder
    }
    return 0
  })
}

function compareSemanticValues(left: unknown, right: unknown): number {
  if (Object.is(left, right)) return 0
  if (left === null) return -1
  if (right === null) return 1
  if (typeof left === 'number' && typeof right === 'number') return left - right
  if (typeof left === 'string' && typeof right === 'string') return compareText(left, right)
  if (typeof left === 'boolean' && typeof right === 'boolean') return left ? 1 : -1
  if (Array.isArray(left) && Array.isArray(right)) {
    const sharedLength = Math.min(left.length, right.length)
    for (let index = 0; index < sharedLength; index++) {
      const compared = compareSemanticValues(left[index], right[index])
      if (compared !== 0) return compared
    }
    return left.length - right.length
  }
  return compareText(stableJson(left), stableJson(right))
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

export class CorpusCandidateMaterializationRegistry {
  readonly #snapshots = new WeakMap<object, GridMaterializationSnapshot>()

  record(
    payload: Readonly<MapJSONV2>,
    snapshot: GridMaterializationSnapshot,
  ): void {
    if (payload.meta.seed !== String(snapshot.geometry.request.seed)) {
      throw new TypeError('Corpus candidate payload seed does not match its materialization snapshot')
    }
    const recorded = this.#snapshots.get(payload)
    if (recorded !== undefined && recorded !== snapshot) {
      throw new TypeError('Corpus candidate payload identity is already recorded')
    }
    this.#snapshots.set(payload, snapshot)
  }

  resolve(
    payload: Readonly<MapJSONV2>,
    selectedSeed: string,
  ): GridMaterializationSnapshot {
    const snapshot = this.#snapshots.get(payload)
    if (snapshot === undefined) {
      throw new TypeError('Corpus candidate payload identity was not recorded')
    }
    if (
      selectedSeed !== String(snapshot.geometry.request.seed) ||
      selectedSeed !== payload.meta.seed ||
      (
        payload.meta.candidateSelection !== undefined &&
        selectedSeed !== payload.meta.candidateSelection.selectedSeed
      )
    ) {
      throw new TypeError(
        'Corpus candidate selected seed does not match its materialization snapshot',
      )
    }
    return snapshot
  }
}

export interface CorpusParityInput {
  readonly payload: Readonly<MapJSONV2>
  readonly selectedSeed: string
  readonly registry: CorpusCandidateMaterializationRegistry
  readonly session: CandidateAcceptanceSession
}

export interface CorpusParityEvidence {
  readonly selectedSeed: string
  readonly v2: unknown
  readonly v1: unknown
  readonly parity: boolean
}

export function runV2AndV1ParityForSelectedMaterialization(
  input: CorpusParityInput,
): CorpusParityEvidence {
  const snapshot = input.registry.resolve(input.payload, input.selectedSeed)
  const accepted = input.session.resolve(input.payload)
  const importedV1 = importGeneratedMapToV3({
    format: 'map-json-v1',
    map: writeGridMaterializationAsMapJsonV1ForCorpus(snapshot),
  })
  if (!importedV1.success) {
    throw new TypeError(
      `Corpus V1 compatibility import failed: ${importedV1.diagnostics
        .map(diagnostic => `${diagnostic.path}: ${diagnostic.message}`)
        .join('; ')}`,
    )
  }
  const v2 = projectGeneratedSemanticsForCorpus({
    payload: accepted.payload,
    document: accepted.document,
  })
  const v1 = projectGeneratedSemanticsForCorpus({
    payload: input.payload,
    document: importedV1.document,
  })
  return {
    selectedSeed: input.selectedSeed,
    v2,
    v1,
    parity: stableJson(v2) === stableJson(v1),
  }
}

export interface CorpusPinValues {
  readonly selectedIndex: number
  readonly transportHash: string
  readonly importedHash: string
  readonly semanticHash: string
}

export interface CorpusApprovalEvidenceInput {
  readonly caseId: string
  readonly expected: CorpusPinValues
  readonly actual: CorpusPinValues
}

export function formatCorpusApprovalEvidence(input: CorpusApprovalEvidenceInput): string {
  const hashes = [
    input.expected.transportHash,
    input.expected.importedHash,
    input.expected.semanticHash,
    input.actual.transportHash,
    input.actual.importedHash,
    input.actual.semanticHash,
  ]
  if (hashes.some(hash => !/^[0-9a-f]{8}$/.test(hash))) {
    throw new TypeError('Corpus approval hashes must be exact lowercase eight-hex literals')
  }
  const reasons = [
    ...(input.expected.selectedIndex === input.actual.selectedIndex
      ? []
      : ['selected-materialization-change']),
    ...(input.expected.transportHash === input.actual.transportHash
      ? []
      : ['transport-change']),
    ...(input.expected.importedHash === input.actual.importedHash
      ? []
      : ['imported-change']),
    ...(input.expected.semanticHash === input.actual.semanticHash
      ? []
      : ['semantic-change']),
  ]
  return [
    `Corpus pin approval evidence: ${input.caseId}`,
    `selectedIndex: ${input.expected.selectedIndex} -> ${input.actual.selectedIndex}`,
    `transportHash: ${input.actual.transportHash}`,
    `importedHash: ${input.actual.importedHash}`,
    `semanticHash: ${input.actual.semanticHash}`,
    `reasons: ${reasons.length > 0 ? reasons.join(', ') : 'none'}`,
    'approval: inspect normalized diff, then enter these exact literals in fixture source',
  ].join('\n')
}

function jsonCopy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
