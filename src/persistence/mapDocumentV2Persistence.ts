import { z } from 'zod'

import {
  createMapDocumentV2,
  MAP_DOCUMENT_V2_FORMAT,
  MAP_DOCUMENT_V2_SCHEMA_VERSION,
  type MapDocumentV2,
  type MapDocumentV2Content,
} from '../domain/mapDocumentV2'
import { MAP_DOCUMENT_V2_UNITS } from '../domain/geometryUnits'

export type DiagnosticPath = readonly (string | number)[]

export interface ParseDiagnostic {
  readonly code: string
  readonly path: DiagnosticPath
  readonly message: string
}

export type ParseResult =
  | { readonly ok: true; readonly document: MapDocumentV2 }
  | { readonly ok: false; readonly diagnostics: readonly ParseDiagnostic[] }

export const MAX_MAP_DOCUMENT_JSON_CHARACTERS = 16 * 1024 * 1024

const semanticString = z.string().refine(value => value.trim().length > 0, 'Must not be empty')
const stableIdSchema = semanticString.refine(
  value => value === value.trim(),
  'Must not have leading or trailing whitespace',
)
const finiteNumberSchema = z.number().finite()
const geometryUnitSchema = finiteNumberSchema
  .int()
  .min(Number.MIN_SAFE_INTEGER)
  .max(Number.MAX_SAFE_INTEGER)
const normalizedOffsetSchema = finiteNumberSchema.min(0).max(1)

const pointSchema = z.strictObject({ x: geometryUnitSchema, y: geometryUnitSchema })
const ringSchema = z.array(pointSchema).min(3)
const polygonSchema = z.strictObject({ outer: ringSchema, holes: z.array(ringSchema).optional() })
const multiPolygonSchema = z.strictObject({ polygons: z.array(polygonSchema).min(1) })
const roomGeometrySchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('rect'),
    x: geometryUnitSchema,
    y: geometryUnitSchema,
    width: geometryUnitSchema.positive(),
    height: geometryUnitSchema.positive(),
  }),
  z.strictObject({ kind: z.literal('polygon'), geometry: multiPolygonSchema }),
])
const routeAnchorSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('roomPort'), roomId: stableIdSchema, portId: stableIdSchema }),
  z.strictObject({ kind: z.literal('door'), roomId: stableIdSchema, doorId: stableIdSchema }),
  z.strictObject({ kind: z.literal('junction'), junctionId: stableIdSchema }),
  z.strictObject({
    kind: z.literal('corridorPoint'),
    corridorId: stableIdSchema,
    segmentId: stableIdSchema,
    offset: normalizedOffsetSchema,
    sourcePointId: stableIdSchema.optional(),
  }),
  z.strictObject({ kind: z.literal('free'), position: pointSchema }),
])
const layerElementKindSchema = z.enum([
  'envelope', 'structuralVoid', 'zone', 'room', 'port', 'door', 'route', 'junction',
])
const lockEntityKindSchema = z.enum([
  'envelope', 'structuralVoid', 'zone', 'room', 'port', 'door', 'route', 'junction', 'layer',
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

const roomSchema = z.strictObject({
    id: stableIdSchema,
    type: semanticString,
    name: semanticString,
    geometry: roomGeometrySchema,
    ports: z.array(z.strictObject({
      id: stableIdSchema,
      side: z.enum(['north', 'east', 'south', 'west']),
      offset: normalizedOffsetSchema,
      mode: z.enum(['fixed', 'sliding']),
      routeIds: z.array(stableIdSchema),
      doorId: stableIdSchema.optional(),
    })),
    zoneId: stableIdSchema.optional(),
    exterior: z.boolean(),
    tags: z.array(semanticString),
    circulationRole: semanticString.optional(),
    pressureCompartmentId: stableIdSchema.optional(),
  })

const deckSchema = z.strictObject({
  id: stableIdSchema,
  name: semanticString,
  level: geometryUnitSchema,
  facilityEnvelope: z.strictObject({
    id: stableIdSchema,
    archetype: z.enum(['ship', 'station', 'outpost']),
    geometry: multiPolygonSchema,
  }),
  structuralVoids: z.array(z.strictObject({
    id: stableIdSchema,
    kind: semanticString,
    geometry: multiPolygonSchema,
    traversable: z.boolean(),
    visibleToPlayer: z.boolean(),
  })),
  zonePolygons: z.array(z.strictObject({
    id: stableIdSchema,
    role: semanticString,
    geometry: multiPolygonSchema,
    adjacencyConstraints: z.array(z.strictObject({
      kind: z.enum(['require', 'prefer', 'avoid']),
      targetRole: semanticString,
      weight: finiteNumberSchema.nonnegative().optional(),
    })),
  })),
  rooms: z.array(roomSchema),
  doors: z.array(z.strictObject({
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
  })),
  routes: z.array(z.strictObject({
    id: stableIdSchema,
    kind: semanticString,
    layerId: stableIdSchema,
    width: geometryUnitSchema.positive(),
    clearance: geometryUnitSchema.nonnegative(),
    startAnchor: routeAnchorSchema,
    endAnchor: routeAnchorSchema,
    path: z.strictObject({
      kind: z.literal('orthogonal'),
      points: z.array(z.strictObject({
        id: stableIdSchema,
        position: pointSchema,
        locked: z.boolean(),
      })).min(2),
      segmentIds: z.array(stableIdSchema),
    }),
    linkedRouteIds: z.array(stableIdSchema),
  })),
  junctions: z.array(z.strictObject({
    id: stableIdSchema,
    kind: z.enum(['T', 'X', 'hub', 'airlock-chamber']),
    position: pointSchema,
    routeIds: z.array(stableIdSchema),
  })),
  pressure: z.strictObject({
    version: z.literal(1),
    outsideCompartmentId: stableIdSchema,
    externalEnvironment: z.enum(['vacuum', 'unknown']),
    compartments: z.array(z.strictObject({
      id: stableIdSchema,
      label: semanticString,
      kind: z.enum(['exterior', 'pressurized', 'airlock']),
      nominalState: z.enum(['vacuum', 'pressurized', 'cycling', 'unknown']),
      roomIds: z.array(stableIdSchema),
    })),
    exteriorHatchDoorIds: z.array(stableIdSchema),
    interlockGroups: z.array(z.strictObject({
      id: stableIdSchema,
      chamberRoomId: stableIdSchema,
      innerDoorIds: z.array(stableIdSchema),
      outerDoorId: stableIdSchema.optional(),
    })),
  }).optional(),
  layers: z.array(z.strictObject({
    id: stableIdSchema,
    role: semanticString,
    name: semanticString,
    visible: z.boolean(),
    locked: z.boolean(),
    opacity: finiteNumberSchema.min(0).max(1),
    order: geometryUnitSchema,
    elements: z.array(z.strictObject({ kind: layerElementKindSchema, id: stableIdSchema })),
  })),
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
      addId(point.id, ['routes', routeIndex, 'path', 'points', pointIndex, 'id']))
    route.path.segmentIds.forEach((id, segmentIndex) =>
      addId(id, ['routes', routeIndex, 'path', 'segmentIds', segmentIndex]))
  })
  deck.junctions.forEach((value, index) => addId(value.id, ['junctions', index, 'id']))
  deck.layers.forEach((value, index) => addId(value.id, ['layers', index, 'id']))
  deck.pressure?.compartments.forEach((value, index) =>
    addId(value.id, ['pressure', 'compartments', index, 'id']))
  deck.pressure?.interlockGroups.forEach((value, index) =>
    addId(value.id, ['pressure', 'interlockGroups', index, 'id']))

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
  locks: z.array(z.strictObject({
    id: stableIdSchema,
    scope: z.enum(['geometry', 'content', 'connections', 'routes', 'hull', 'style']),
    target: lockTargetSchema,
    reason: semanticString.optional(),
  })),
  provenance: z.strictObject({
    source: semanticString,
    sourceVersion: semanticString,
    seed: semanticString.optional(),
    subtype: semanticString.optional(),
    sizeTier: semanticString.optional(),
    generatedAt: semanticString.optional(),
    parentDocumentId: stableIdSchema.optional(),
    stages: z.array(z.strictObject({ name: semanticString, version: semanticString })),
  }),
})

const editorPortSchema = roomSchema.shape.ports.element.extend({ boundary: z.strictObject({
  polygonIndex: geometryUnitSchema.nonnegative(), holeIndex: geometryUnitSchema.nonnegative().optional(), edgeIndex: geometryUnitSchema.nonnegative(),
}).optional() })
const editorRoomSchema = roomSchema.extend({ ports: z.array(editorPortSchema) })
const editorMapSchema = mapDocumentV2Schema.extend({ decks: z.array(deckSchema.safeExtend({ rooms: z.array(editorRoomSchema) })).min(1) })

class V2BoundaryAccessError extends TypeError {
  constructor(error: unknown) {
    let message = 'Document boundary access failed'
    try {
      if (error instanceof Error && typeof error.message === 'string') message = error.message
    } catch {
      // The thrown value itself may be hostile.
    }
    super(message)
    this.name = 'V2BoundaryAccessError'
  }
}

function snapshotMapDocumentV2(input: unknown): unknown {
  if (input === null || typeof input !== 'object') return input
  const cache = new WeakMap<object, Map<PropertyKey, unknown>>()
  const clones = new WeakMap<object, object>()
  const active = new WeakSet<object>()
  const boundary = <T>(read: () => T): T => {
    try {
      return read()
    } catch (error) {
      if (error instanceof V2BoundaryAccessError) throw error
      throw new V2BoundaryAccessError(error)
    }
  }
  const isArray = (value: object): boolean => boundary(() => Array.isArray(value))
  const readOnce = (source: object, property: PropertyKey): unknown => {
    let values = cache.get(source)
    if (values === undefined) {
      values = new Map()
      cache.set(source, values)
    }
    if (values.has(property)) return values.get(property)
    const value = boundary(() => {
      if (isArray(source) && property === 'length') return (source as unknown[]).length
      const descriptor = Object.getOwnPropertyDescriptor(source, property)
      if (descriptor === undefined || !descriptor.enumerable) return undefined
      return Reflect.get(source, property)
    })
    values.set(property, value)
    return value
  }
  const clone = (source: unknown, depth: number): unknown => {
    if (source === null || typeof source !== 'object') return source
    if (depth > 256) throw new TypeError('facility-validator-cardinality-budget: document snapshot exceeds the nesting limit')
    if (active.has(source)) throw new TypeError('facility-validator-cardinality-budget: document snapshot contains a cycle')
    const existing = clones.get(source)
    if (existing !== undefined) return existing
    active.add(source)
    if (isArray(source)) {
      const length = readOnce(source, 'length') as number
      const result = new Array(length)
      clones.set(source, result)
      for (let index = 0; index < length; index += 1) {
        const key = String(index)
        if (boundary(() => Object.prototype.propertyIsEnumerable.call(source, key))) {
          result[index] = clone(readOnce(source, key), depth + 1)
        }
      }
      active.delete(source)
      return result
    }
    const result = Object.create(null) as Record<string, unknown>
    clones.set(source, result)
    for (const key of boundary(() => Object.keys(source))) {
      result[key] = clone(readOnce(source, key), depth + 1)
    }
    active.delete(source)
    return result
  }
  return clone(input, 0)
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

function zodDiagnostics(error: z.ZodError): ParseDiagnostic[] {
  return error.issues.map(issue => ({
    code: issue.code,
    path: issue.path.map(part => (typeof part === 'symbol' ? part.description ?? part.toString() : part)),
    message: issue.message,
  }))
}

function failure(error: unknown): ParseResult {
  return {
    ok: false,
    diagnostics: [{
      code: error instanceof V2BoundaryAccessError ? 'boundary_error' : 'semantic_validation',
      path: [],
      message: errorMessage(error),
    }],
  }
}

function parseSnapshot(snapshot: unknown, editorWalls = false): ParseResult {
  try {
    const parsed = (editorWalls ? editorMapSchema : mapDocumentV2Schema).safeParse(snapshot)
    if (!parsed.success) return { ok: false, diagnostics: zodDiagnostics(parsed.error) }
    try {
      return {
        ok: true,
        document: createMapDocumentV2(parsed.data satisfies MapDocumentV2Content),
      }
    } catch (error) {
      return failure(error)
    }
  } catch (error) {
    return failure(error)
  }
}

/** Only the versioned editor envelope may opt into polygon wall descriptors. */
export function parseEditorMapWithWalls(input: unknown): ParseResult {
  try { return parseSnapshot(snapshotMapDocumentV2(input), true) }
  catch (error) { return failure(error) }
}

/** Parses already materialized plain JSON-compatible V2 data. */
export function parseMapDocumentV2(input: unknown): ParseResult {
  try {
    return parseSnapshot(snapshotMapDocumentV2(input))
  } catch (error) {
    return failure(error)
  }
}

function oversizedJsonDiagnostic(text: string): ParseResult | undefined {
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

function serializeMapDocumentJson(document: MapDocumentV2): string {
  const pretty = `${JSON.stringify(document, null, 2)}\n`
  if (pretty.length <= MAX_MAP_DOCUMENT_JSON_CHARACTERS) return pretty
  const compact = `${JSON.stringify(document)}\n`
  if (compact.length <= MAX_MAP_DOCUMENT_JSON_CHARACTERS) return compact
  throw new TypeError(
    `document-json-size-budget: Map document JSON exceeds ${MAX_MAP_DOCUMENT_JSON_CHARACTERS} characters`,
  )
}

export function serializeMapDocumentV2(document: MapDocumentV2): string {
  const prepared = parseMapDocumentV2(document)
  if (!prepared.ok) {
    const detail = prepared.diagnostics.map(item => item.message).join('; ')
    throw new TypeError(`Cannot serialize invalid MapDocumentV2: ${detail}`)
  }
  return serializeMapDocumentJson(prepared.document)
}

export function serializeEditorMapWithWalls(document: MapDocumentV2): string {
  const parsed = parseEditorMapWithWalls(document)
  if (!parsed.ok) throw new TypeError(parsed.diagnostics.map(value => value.message).join('; '))
  return serializeMapDocumentJson(parsed.document)
}
