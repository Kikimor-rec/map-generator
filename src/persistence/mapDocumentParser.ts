import { z } from 'zod'
import {
  createMapDocumentV2,
  FACILITY_VALIDATOR_V1,
  MAP_DOCUMENT_V2_FORMAT,
  MAP_DOCUMENT_V2_SCHEMA_VERSION,
  MAP_DOCUMENT_V2_UNITS,
  MAP_DOCUMENT_V3_SCHEMA_VERSION,
  migrateMapDocumentV2ToV3,
  preflightMapDocumentV3SectionGraphsV1,
  type MapDocumentV2,
  type MapDocumentV2Content,
  type MapDocumentV3,
  type MapDocumentV3Content,
} from '../domain'
import {
  MapDocumentV3BoundaryAccessError,
  createMapDocumentV3FromSnapshot,
  snapshotMapDocumentV3,
} from '../domain/mapDocumentV3Internal'

export type DiagnosticPath = readonly (string | number)[]

export interface ParseDiagnostic {
  readonly code: string
  readonly path: DiagnosticPath
  readonly message: string
}

export type ParseResult =
  | { readonly ok: true; readonly document: MapDocumentV2 }
  | { readonly ok: false; readonly diagnostics: readonly ParseDiagnostic[] }

export type MapDocumentParseResult =
  | { readonly ok: true; readonly document: MapDocumentV3 }
  | { readonly ok: false; readonly diagnostics: readonly ParseDiagnostic[] }

export const MAX_MAP_DOCUMENT_JSON_CHARACTERS = 16 * 1024 * 1024

const semanticString = z.string().refine(value => value.trim().length > 0, 'Must not be empty')
const stableIdSchema = semanticString.refine(
  value => value === value.trim(),
  'Must not have leading or trailing whitespace'
)
const finiteNumberSchema = z.number().finite()
const geometryUnitSchema = finiteNumberSchema
  .int()
  .min(Number.MIN_SAFE_INTEGER)
  .max(Number.MAX_SAFE_INTEGER)
const normalizedOffsetSchema = finiteNumberSchema.min(0).max(1)

const pointSchema = z.strictObject({
  x: geometryUnitSchema,
  y: geometryUnitSchema,
})

const ringSchema = z.array(pointSchema).min(3)
const polygonSchema = z.strictObject({
  outer: ringSchema,
  holes: z.array(ringSchema).optional(),
})
const multiPolygonSchema = z.strictObject({
  polygons: z.array(polygonSchema).min(1),
})

const roomGeometrySchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('rect'),
    x: geometryUnitSchema,
    y: geometryUnitSchema,
    width: geometryUnitSchema.positive(),
    height: geometryUnitSchema.positive(),
  }),
  z.strictObject({
    kind: z.literal('polygon'),
    geometry: multiPolygonSchema,
  }),
])

const routeAnchorSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('roomPort'),
    roomId: stableIdSchema,
    portId: stableIdSchema,
  }),
  z.strictObject({
    kind: z.literal('door'),
    roomId: stableIdSchema,
    doorId: stableIdSchema,
  }),
  z.strictObject({
    kind: z.literal('junction'),
    junctionId: stableIdSchema,
  }),
  z.strictObject({
    kind: z.literal('corridorPoint'),
    corridorId: stableIdSchema,
    segmentId: stableIdSchema,
    offset: normalizedOffsetSchema,
    sourcePointId: stableIdSchema.optional(),
  }),
  z.strictObject({
    kind: z.literal('free'),
    position: pointSchema,
  }),
])

const layerElementKindSchema = z.enum([
  'envelope',
  'structuralVoid',
  'zone',
  'room',
  'port',
  'door',
  'route',
  'junction',
])

const lockEntityKindSchema = z.enum([
  'envelope',
  'structuralVoid',
  'zone',
  'room',
  'port',
  'door',
  'route',
  'junction',
  'layer',
])

const lockTargetSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('document') }),
  z.strictObject({ kind: z.literal('deck'), deckId: stableIdSchema }),
  z.strictObject({
    kind: z.literal('entity'),
    deckId: stableIdSchema,
    entityKind: lockEntityKindSchema,
    entityId: stableIdSchema,
  }),
])

const deckSchema = z.strictObject({
  id: stableIdSchema,
  name: semanticString,
  level: geometryUnitSchema,
  facilityEnvelope: z.strictObject({
    id: stableIdSchema,
    archetype: z.enum(['ship', 'station', 'outpost']),
    geometry: multiPolygonSchema,
  }),
  structuralVoids: z.array(
    z.strictObject({
      id: stableIdSchema,
      kind: semanticString,
      geometry: multiPolygonSchema,
      traversable: z.boolean(),
      visibleToPlayer: z.boolean(),
    })
  ),
  zonePolygons: z.array(
    z.strictObject({
      id: stableIdSchema,
      role: semanticString,
      geometry: multiPolygonSchema,
      adjacencyConstraints: z.array(
        z.strictObject({
          kind: z.enum(['require', 'prefer', 'avoid']),
          targetRole: semanticString,
          weight: finiteNumberSchema.nonnegative().optional(),
        })
      ),
    })
  ),
  rooms: z.array(
    z.strictObject({
      id: stableIdSchema,
      type: semanticString,
      name: semanticString,
      geometry: roomGeometrySchema,
      ports: z.array(
        z.strictObject({
          id: stableIdSchema,
          side: z.enum(['north', 'east', 'south', 'west']),
          offset: normalizedOffsetSchema,
          mode: z.enum(['fixed', 'sliding']),
          routeIds: z.array(stableIdSchema),
          doorId: stableIdSchema.optional(),
        })
      ),
      zoneId: stableIdSchema.optional(),
      exterior: z.boolean(),
      tags: z.array(semanticString),
      circulationRole: semanticString.optional(),
      pressureCompartmentId: stableIdSchema.optional(),
    })
  ),
  doors: z.array(
    z.strictObject({
      id: stableIdSchema,
      roomId: stableIdSchema,
      portId: stableIdSchema,
      semantic: semanticString,
      routeIds: z.array(stableIdSchema),
      pressureBoundary: z.boolean(),
      pressureRole: z.enum(['inner-hatch', 'outer-hatch', 'bulkhead']).optional(),
      interlockGroupId: stableIdSchema.optional(),
      fromCompartmentId: stableIdSchema.optional(),
      toCompartmentId: stableIdSchema.optional(),
      exterior: z.boolean(),
    })
  ),
  routes: z.array(
    z.strictObject({
      id: stableIdSchema,
      kind: semanticString,
      layerId: stableIdSchema,
      width: geometryUnitSchema.positive(),
      clearance: geometryUnitSchema.nonnegative(),
      startAnchor: routeAnchorSchema,
      endAnchor: routeAnchorSchema,
      path: z.strictObject({
        kind: z.literal('orthogonal'),
        points: z.array(
          z.strictObject({
            id: stableIdSchema,
            position: pointSchema,
            locked: z.boolean(),
          })
        ).min(2),
        segmentIds: z.array(stableIdSchema),
      }),
      linkedRouteIds: z.array(stableIdSchema),
    })
  ),
  junctions: z.array(
    z.strictObject({
      id: stableIdSchema,
      kind: z.enum(['T', 'X', 'hub', 'airlock-chamber']),
      position: pointSchema,
      routeIds: z.array(stableIdSchema),
    })
  ),
  pressure: z.strictObject({
    version: z.literal(1),
    outsideCompartmentId: stableIdSchema,
    externalEnvironment: z.enum(['vacuum', 'unknown']),
    compartments: z.array(
      z.strictObject({
        id: stableIdSchema,
        label: semanticString,
        kind: z.enum(['exterior', 'pressurized', 'airlock']),
        nominalState: z.enum(['vacuum', 'pressurized', 'cycling', 'unknown']),
        roomIds: z.array(stableIdSchema),
      })
    ),
    exteriorHatchDoorIds: z.array(stableIdSchema),
    interlockGroups: z.array(
      z.strictObject({
        id: stableIdSchema,
        chamberRoomId: stableIdSchema,
        innerDoorIds: z.array(stableIdSchema),
        outerDoorId: stableIdSchema.optional(),
      })
    ),
  }).optional(),
  layers: z.array(
    z.strictObject({
      id: stableIdSchema,
      role: semanticString,
      name: semanticString,
      visible: z.boolean(),
      locked: z.boolean(),
      opacity: finiteNumberSchema.min(0).max(1),
      order: geometryUnitSchema,
      elements: z.array(
        z.strictObject({
          kind: layerElementKindSchema,
          id: stableIdSchema,
        })
      ),
    })
  ),
}).superRefine((deck, context) => {
  const ids = new Map<string, (string | number)[]>()
  const addId = (id: string, path: (string | number)[]) => {
    if (ids.has(id)) {
      context.addIssue({ code: 'custom', path, message: `Duplicate stable id on deck ${deck.id}: ${id}` })
    } else {
      ids.set(id, path)
    }
  }

  addId(deck.facilityEnvelope.id, ['facilityEnvelope', 'id'])
  deck.structuralVoids.forEach((value, index) => addId(value.id, ['structuralVoids', index, 'id']))
  deck.zonePolygons.forEach((value, index) => addId(value.id, ['zonePolygons', index, 'id']))
  deck.rooms.forEach((room, roomIndex) => {
    addId(room.id, ['rooms', roomIndex, 'id'])
    room.ports.forEach((port, portIndex) => addId(port.id, ['rooms', roomIndex, 'ports', portIndex, 'id']))
  })
  deck.doors.forEach((value, index) => addId(value.id, ['doors', index, 'id']))
  deck.routes.forEach((route, routeIndex) => {
    addId(route.id, ['routes', routeIndex, 'id'])
    route.path.points.forEach((point, pointIndex) =>
      addId(point.id, ['routes', routeIndex, 'path', 'points', pointIndex, 'id'])
    )
    route.path.segmentIds.forEach((id, segmentIndex) =>
      addId(id, ['routes', routeIndex, 'path', 'segmentIds', segmentIndex])
    )
  })
  deck.junctions.forEach((value, index) => addId(value.id, ['junctions', index, 'id']))
  deck.layers.forEach((value, index) => addId(value.id, ['layers', index, 'id']))
  deck.pressure?.compartments.forEach((value, index) =>
    addId(value.id, ['pressure', 'compartments', index, 'id'])
  )
  deck.pressure?.interlockGroups.forEach((value, index) =>
    addId(value.id, ['pressure', 'interlockGroups', index, 'id'])
  )

  const layerIds = new Set(deck.layers.map(layer => layer.id))
  deck.routes.forEach((route, index) => {
    if (!layerIds.has(route.layerId)) {
      context.addIssue({
        code: 'custom',
        path: ['routes', index, 'layerId'],
        message: `Route ${route.id} has a dangling layer`,
      })
    }
  })
})

const mapDocumentV2Schema = z.strictObject({
  format: z.literal(MAP_DOCUMENT_V2_FORMAT),
  schemaVersion: z.literal(MAP_DOCUMENT_V2_SCHEMA_VERSION),
  generatorVersion: semanticString,
  units: z.strictObject({
    kind: z.literal(MAP_DOCUMENT_V2_UNITS.kind),
    unitsPerCell: z.literal(MAP_DOCUMENT_V2_UNITS.unitsPerCell),
  }),
  id: stableIdSchema,
  archetype: z.enum(['ship', 'station', 'outpost']),
  decks: z.array(deckSchema).min(1),
  locks: z.array(
    z.strictObject({
      id: stableIdSchema,
      scope: z.enum(['geometry', 'content', 'connections', 'routes', 'hull', 'style']),
      target: lockTargetSchema,
      reason: semanticString.optional(),
    })
  ),
  provenance: z.strictObject({
    source: semanticString,
    sourceVersion: semanticString,
    seed: semanticString.optional(),
    subtype: semanticString.optional(),
    sizeTier: semanticString.optional(),
    generatedAt: semanticString.optional(),
    parentDocumentId: stableIdSchema.optional(),
    stages: z.array(
      z.strictObject({
        name: semanticString,
        version: semanticString,
      })
    ),
  }),
})

const facilitySectionSchema = z.strictObject({
  id: stableIdSchema,
  role: semanticString,
  geometry: multiPolygonSchema,
  pressureCompartmentId: stableIdSchema.optional(),
})

const facilityBoundaryPortalSchema = z.strictObject({
  id: stableIdSchema,
  sectionId: stableIdSchema,
  position: pointSchema,
  width: geometryUnitSchema.positive(),
  pressureBoundary: z.boolean(),
  pressureRole: z.literal('bulkhead').optional(),
  fromCompartmentId: stableIdSchema.optional(),
  toCompartmentId: stableIdSchema.optional(),
  accessRole: semanticString.optional(),
})

const facilityConnectionSchema = z.strictObject({
  id: stableIdSchema,
  kind: z.enum(['sealed-neck', 'covered-link', 'exposed-link', 'buried-link']),
  geometry: multiPolygonSchema,
  pressureCompartmentId: stableIdSchema.optional(),
  from: facilityBoundaryPortalSchema,
  to: facilityBoundaryPortalSchema,
})

const facilityAuthorshipSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('envelope-authored') }),
  z.strictObject({
    kind: z.literal('section-graph'),
    compilerVersion: z.literal(1),
    sections: z.array(facilitySectionSchema),
    connections: z.array(facilityConnectionSchema),
  }),
])

const roomV3Schema = z.strictObject({
  id: stableIdSchema,
  type: semanticString,
  name: semanticString,
  geometry: roomGeometrySchema,
  ports: z.array(
    z.strictObject({
      id: stableIdSchema,
      side: z.enum(['north', 'east', 'south', 'west']),
      offset: normalizedOffsetSchema,
      mode: z.enum(['fixed', 'sliding']),
      routeIds: z.array(stableIdSchema),
      doorId: stableIdSchema.optional(),
    })
  ),
  zoneId: stableIdSchema.optional(),
  exterior: z.boolean(),
  tags: z.array(semanticString),
  circulationRole: semanticString.optional(),
  pressureCompartmentId: stableIdSchema.optional(),
  facilitySectionId: stableIdSchema.optional(),
})

const routeV3Schema = z.strictObject({
  id: stableIdSchema,
  kind: semanticString,
  layerId: stableIdSchema,
  width: geometryUnitSchema.positive(),
  clearance: geometryUnitSchema.nonnegative(),
  startAnchor: routeAnchorSchema,
  endAnchor: routeAnchorSchema,
  path: z.strictObject({
    kind: z.literal('orthogonal'),
    points: z.array(
      z.strictObject({
        id: stableIdSchema,
        position: pointSchema,
        locked: z.boolean(),
      })
    ).min(2),
    segmentIds: z.array(stableIdSchema),
  }),
  linkedRouteIds: z.array(stableIdSchema),
  profile: z.strictObject({
    version: z.literal(1),
    purpose: semanticString,
    traversalMode: semanticString,
    exposure: z.enum(['interior', 'covered', 'exposed', 'buried']),
    accessRole: semanticString.optional(),
    hazardRoles: z.array(semanticString),
    scenarioRoles: z.array(semanticString),
  }),
})

const pressureV3Schema = z.strictObject({
  version: z.literal(2),
  outsideCompartmentId: stableIdSchema,
  externalEnvironment: z.enum(['vacuum', 'unknown']),
  compartments: z.array(
    z.strictObject({
      id: stableIdSchema,
      label: semanticString,
      kind: z.enum(['exterior', 'pressurized', 'airlock']),
      nominalState: z.enum(['vacuum', 'pressurized', 'cycling', 'unknown']),
      roomIds: z.array(stableIdSchema),
      facilitySectionIds: z.array(stableIdSchema),
      facilityConnectionIds: z.array(stableIdSchema),
    })
  ),
  exteriorHatchDoorIds: z.array(stableIdSchema),
  interlockGroups: z.array(
    z.strictObject({
      id: stableIdSchema,
      chamberRoomId: stableIdSchema,
      innerDoorIds: z.array(stableIdSchema),
      outerDoorId: stableIdSchema.optional(),
    })
  ),
})

const layerElementKindV3Schema = z.enum([
  'envelope',
  'structuralVoid',
  'zone',
  'facilitySection',
  'facilityConnection',
  'room',
  'port',
  'door',
  'route',
  'junction',
])

const layerV3Schema = z.strictObject({
  id: stableIdSchema,
  role: semanticString,
  name: semanticString,
  visible: z.boolean(),
  locked: z.boolean(),
  opacity: finiteNumberSchema.min(0).max(1),
  order: geometryUnitSchema,
  elements: z.array(z.strictObject({
    kind: layerElementKindV3Schema,
    id: stableIdSchema,
  })),
})

const lockEntityKindV3Schema = z.enum([
  'envelope',
  'structuralVoid',
  'zone',
  'facilitySection',
  'facilityConnection',
  'room',
  'port',
  'door',
  'route',
  'junction',
  'layer',
])

const lockTargetV3Schema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('document') }),
  z.strictObject({ kind: z.literal('deck'), deckId: stableIdSchema }),
  z.strictObject({
    kind: z.literal('entity'),
    deckId: stableIdSchema,
    entityKind: lockEntityKindV3Schema,
    entityId: stableIdSchema,
  }),
])

const deckV3Schema = z.strictObject({
  ...deckSchema.shape,
  facilityAuthorship: facilityAuthorshipSchema,
  rooms: z.array(roomV3Schema),
  routes: z.array(routeV3Schema),
  pressure: pressureV3Schema.optional(),
  layers: z.array(layerV3Schema),
})

const mapDocumentV3Schema = z.strictObject({
  ...mapDocumentV2Schema.shape,
  schemaVersion: z.literal(MAP_DOCUMENT_V3_SCHEMA_VERSION),
  decks: z.array(deckV3Schema).min(1),
  locks: z.array(z.strictObject({
    id: stableIdSchema,
    scope: z.enum(['geometry', 'content', 'connections', 'routes', 'hull', 'style']),
    target: lockTargetV3Schema,
    reason: semanticString.optional(),
  })),
})

function zodDiagnostics(error: z.ZodError): ParseDiagnostic[] {
  return error.issues.map(issue => ({
    code: issue.code,
    path: issue.path.map(part => (typeof part === 'symbol' ? part.description ?? part.toString() : part)),
    message: issue.message,
  }))
}

function errorMessage(error: unknown): string {
  try {
    return error instanceof Error && typeof error.message === 'string'
      ? error.message
      : 'Document validation failed'
  } catch {
    return 'Document validation failed'
  }
}

function parseMapDocumentV2FromSnapshot(snapshot: unknown): ParseResult {
  try {
    const parsed = mapDocumentV2Schema.safeParse(snapshot)
    if (!parsed.success) {
      return { ok: false, diagnostics: zodDiagnostics(parsed.error) }
    }

    let document: MapDocumentV2
    try {
      document = createMapDocumentV2(parsed.data satisfies MapDocumentV2Content)
    } catch (error) {
      return {
        ok: false,
        diagnostics: [{ code: 'semantic_validation', path: [], message: errorMessage(error) }],
      }
    }
    return {
      ok: true,
      document,
    }
  } catch (error) {
    return {
      ok: false,
      diagnostics: [{
        code: error instanceof MapDocumentV3BoundaryAccessError
          ? 'boundary_error'
          : 'semantic_validation',
        path: [],
        message: errorMessage(error),
      }],
    }
  }
}

/** Parses already materialized plain JSON-compatible V2 data. */
export function parseMapDocumentV2(input: unknown): ParseResult {
  try {
    return parseMapDocumentV2FromSnapshot(snapshotMapDocumentV3(input))
  } catch (error) {
    return {
      ok: false,
      diagnostics: [{
        code: error instanceof MapDocumentV3BoundaryAccessError
          ? 'boundary_error'
          : 'semantic_validation',
        path: [],
        message: errorMessage(error),
      }],
    }
  }
}

export function parseMapDocumentV2Json(text: string): ParseResult {
  const oversized = oversizedJsonDiagnostic(text)
  if (oversized !== undefined) return oversized
  try {
    return parseMapDocumentV2(JSON.parse(text))
  } catch (error) {
    return {
      ok: false,
      diagnostics: [{ code: 'invalid_json', path: [], message: errorMessage(error) }],
    }
  }
}

function oversizedJsonDiagnostic(
  text: string,
): { readonly ok: false; readonly diagnostics: readonly ParseDiagnostic[] } | undefined {
  return text.length > MAX_MAP_DOCUMENT_JSON_CHARACTERS
    ? {
        ok: false,
        diagnostics: [{
          code: 'document-json-size-budget',
          path: [],
          message: `Map document JSON exceeds ${MAX_MAP_DOCUMENT_JSON_CHARACTERS} characters`,
        }],
      }
    : undefined
}

function parseMapDocumentV3FromSnapshot(snapshot: unknown): MapDocumentParseResult {
  preflightMapDocumentV3SectionGraphsV1(snapshot)
  let parsed: ReturnType<typeof mapDocumentV3Schema.safeParse>
  try {
    parsed = mapDocumentV3Schema.safeParse(snapshot)
  } catch (error) {
    return {
      ok: false,
      diagnostics: [{ code: 'semantic_validation', path: [], message: errorMessage(error) }],
    }
  }
  if (!parsed.success) {
    return { ok: false, diagnostics: zodDiagnostics(parsed.error) }
  }

  try {
    return {
      ok: true,
      document: createMapDocumentV3FromSnapshot(parsed.data satisfies MapDocumentV3Content),
    }
  } catch (error) {
    return {
      ok: false,
      diagnostics: [{ code: 'semantic_validation', path: [], message: errorMessage(error) }],
    }
  }
}

/** Parses already materialized plain JSON-compatible V3 data. */
export function parseMapDocumentV3(input: unknown): MapDocumentParseResult {
  try {
    return parseMapDocumentV3FromSnapshot(snapshotMapDocumentV3(input))
  } catch (error) {
    return {
      ok: false,
      diagnostics: [{
        code: error instanceof MapDocumentV3BoundaryAccessError
          ? 'boundary_error'
          : 'semantic_validation',
        path: [],
        message: errorMessage(error),
      }],
    }
  }
}

export function parseMapDocumentV3Json(text: string): MapDocumentParseResult {
  const oversized = oversizedJsonDiagnostic(text)
  if (oversized !== undefined) return oversized
  try {
    return parseMapDocumentV3(JSON.parse(text))
  } catch (error) {
    return {
      ok: false,
      diagnostics: [{ code: 'invalid_json', path: [], message: errorMessage(error) }],
    }
  }
}

/** Dispatches already materialized plain JSON-compatible document data. */
export function parseMapDocument(input: unknown): MapDocumentParseResult {
  try {
    const snapshot = snapshotMapDocumentV3(input)
    const candidate = snapshot as {
      readonly format?: unknown
      readonly schemaVersion?: unknown
      readonly decks?: unknown
    }
    const format = candidate?.format
    const schemaVersion = candidate?.schemaVersion
    if (format !== MAP_DOCUMENT_V2_FORMAT) {
      return {
        ok: false,
        diagnostics: [{
          code: 'unsupported_format',
          path: ['format'],
          message: `Unsupported map document format: ${String(format)}`,
        }],
      }
    }
    if (schemaVersion === MAP_DOCUMENT_V3_SCHEMA_VERSION) {
      return parseMapDocumentV3FromSnapshot(snapshot)
    }
    if (schemaVersion === MAP_DOCUMENT_V2_SCHEMA_VERSION) {
      const decks = candidate.decks
      if (Array.isArray(decks) && decks.length > FACILITY_VALIDATOR_V1.maxDecks) {
        return {
          ok: false,
          diagnostics: [{
            code: 'semantic_validation',
            path: [],
            message: `facility-validator-cardinality-budget: document has more than ${FACILITY_VALIDATOR_V1.maxDecks} decks`,
          }],
        }
      }
      const parsed = parseMapDocumentV2FromSnapshot(snapshot)
      if (!parsed.ok) return parsed
      try {
        return { ok: true, document: migrateMapDocumentV2ToV3(parsed.document) }
      } catch (error) {
        return {
          ok: false,
          diagnostics: [{ code: 'semantic_validation', path: [], message: errorMessage(error) }],
        }
      }
    }
    return {
      ok: false,
      diagnostics: [{
        code: 'unsupported_version',
        path: ['schemaVersion'],
        message: `Unsupported map document schema version: ${String(schemaVersion)}`,
      }],
    }
  } catch (error) {
    return {
      ok: false,
      diagnostics: [{
        code: error instanceof MapDocumentV3BoundaryAccessError
          ? 'boundary_error'
          : 'semantic_validation',
        path: [],
        message: errorMessage(error),
      }],
    }
  }
}

/** Bounded untrusted persistence boundary for version-dispatched document JSON. */
export function parseMapDocumentJson(text: string): MapDocumentParseResult {
  const oversized = oversizedJsonDiagnostic(text)
  if (oversized !== undefined) return oversized
  try {
    return parseMapDocument(JSON.parse(text))
  } catch (error) {
    return {
      ok: false,
      diagnostics: [{ code: 'invalid_json', path: [], message: errorMessage(error) }],
    }
  }
}

/** Prepares a detached candidate; the optional current document is never read or mutated. */
export function prepareDocumentImport(
  input: unknown,
  _currentDocument?: Readonly<MapDocumentV2>
): ParseResult {
  return parseMapDocumentV2(input)
}

function serializeMapDocumentJson(document: MapDocumentV2 | MapDocumentV3): string {
  const pretty = `${JSON.stringify(document, null, 2)}\n`
  if (pretty.length <= MAX_MAP_DOCUMENT_JSON_CHARACTERS) return pretty

  const compact = `${JSON.stringify(document)}\n`
  if (compact.length <= MAX_MAP_DOCUMENT_JSON_CHARACTERS) return compact

  throw new TypeError(
    `document-json-size-budget: Map document JSON exceeds ${MAX_MAP_DOCUMENT_JSON_CHARACTERS} characters`,
  )
}

export function serializeMapDocumentV2(document: MapDocumentV2): string {
  const prepared = prepareDocumentImport(document)
  if (!prepared.ok) {
    const detail = prepared.diagnostics.map(item => item.message).join('; ')
    throw new TypeError(`Cannot serialize invalid MapDocumentV2: ${detail}`)
  }
  return serializeMapDocumentJson(prepared.document)
}

export function serializeMapDocumentV3(document: MapDocumentV3): string {
  const parsed = parseMapDocumentV3(document)
  if (!parsed.ok) {
    const detail = parsed.diagnostics.map(item => item.message).join('; ')
    throw new TypeError(`Cannot serialize invalid MapDocumentV3: ${detail}`)
  }
  return serializeMapDocumentJson(parsed.document)
}
