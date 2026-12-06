import { assertHullEditingBudget, validateHullTopology } from '../domain/editorHullGeometry'
import { MAX_VERTICAL_CONNECTIONS, MAX_VERTICAL_STOPS, VERTICAL_KINDS } from '../domain/editorVerticalConnections'
import { GROUP_MEMBER_KINDS, MAX_EDITOR_GROUPS, MAX_EDITOR_GROUP_MEMBERS, MAX_EDITOR_GROUP_NAME } from '../domain/editorGroups'
import { z } from 'zod'
import { MAX_EDITOR_PROPS, MAX_EDITOR_PROP_NAME, MIN_EDITOR_PROP_SIZE, MAX_EDITOR_PROP_SIZE, validateEditorPropPlacements } from '../domain/editorProps'
import { normalizeEditorDocument, MAX_ANNOTATIONS, MAX_ANNOTATION_TEXT, type EditorDocument } from '../domain/editorDocument'
import { MAX_MAP_DOCUMENT_JSON_CHARACTERS, parseMapDocumentV2, serializeMapDocumentV2, parseEditorMapWithWalls, serializeEditorMapWithWalls, type ParseDiagnostic } from './mapDocumentV2Persistence'
import { acceptGeneratedMapV2 } from './generatedMapV2Acceptance'
import { projectEnvelopeAuthoredV3ToV2 } from '../domain/mapDocumentProjection'
import { reifyGeneratedVerticalConnections } from '../generation/generatedVerticalConnections'
import { MAX_EDITOR_FACILITY_COMPOSITIONS, parseEditorFacilityComposition } from '../domain/editorFacilityComposition'

export const EDITOR_PROJECT_FORMAT = 'sci-fi-map-editor-project'
const id = z.string().min(1).refine(value => value === value.trim(), 'ID must not have surrounding whitespace')
const unit = z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER)
const annotation = z.strictObject({
  id, deckId: id, layerId: id,
  text: z.string().min(1).max(MAX_ANNOTATION_TEXT),
  position: z.strictObject({ x: unit, y: unit }),
  width: unit.min(512).max(131072), fontSize: unit.min(128).max(1024),
  visibility: z.enum(['player', 'gm']), roomId: id.optional(),
})
const envelopeV1 = z.strictObject({
  format: z.literal(EDITOR_PROJECT_FORMAT), schemaVersion: z.literal(1),
  map: z.unknown(), annotations: z.array(annotation).max(MAX_ANNOTATIONS),
})
const envelopeV2 = z.strictObject({
  format: z.literal(EDITOR_PROJECT_FORMAT), schemaVersion: z.literal(2),
  map: z.unknown(), annotations: z.array(annotation).max(MAX_ANNOTATIONS),
  roomNotes: z.array(z.unknown()).max(1000), notebook: z.unknown().optional(),
})
const prop = z.strictObject({
  id, deckId: id, layerId: id, templateId: id, name: z.string().min(1).max(MAX_EDITOR_PROP_NAME),
  position: z.strictObject({x: unit, y: unit}), width: unit.min(MIN_EDITOR_PROP_SIZE).max(MAX_EDITOR_PROP_SIZE),
  height: unit.min(MIN_EDITOR_PROP_SIZE).max(MAX_EDITOR_PROP_SIZE), rotation: unit.min(0).max(359),
  visibility: z.enum(['player','gm']), roomId: id.optional(), locked: z.boolean().optional(),
  origin: z.literal('interior').optional(),
})
const envelopeV3 = z.strictObject({ ...envelopeV2.shape, schemaVersion: z.literal(3), props: z.array(prop).max(MAX_EDITOR_PROPS) })
const group = z.strictObject({
  id: id.max(128), deckId: id, name: z.string().min(1).max(MAX_EDITOR_GROUP_NAME),
  members: z.array(z.strictObject({ kind: z.enum(GROUP_MEMBER_KINDS), id })).min(1).max(MAX_EDITOR_GROUP_MEMBERS),
})
const envelopeV4 = z.strictObject({ ...envelopeV3.shape, schemaVersion: z.literal(4), groups: z.array(group).max(MAX_EDITOR_GROUPS) })
const envelopeV5 = z.strictObject({ ...envelopeV4.shape, schemaVersion: z.literal(5) })
const verticalConnection = z.strictObject({
  id: id.max(128), name: z.string().min(1).max(128), kind: z.enum(VERTICAL_KINDS),
  access: z.enum(['public','restricted']), visibility: z.enum(['player','gm']),
  stops: z.array(z.strictObject({id:id.max(128),deckId:id,roomId:id})).min(2).max(MAX_VERTICAL_STOPS),
})
const envelopeV6 = z.strictObject({ ...envelopeV5.shape, schemaVersion: z.literal(6), verticalConnections:z.array(verticalConnection).max(MAX_VERTICAL_CONNECTIONS) })
const facilityComposition = z.strictObject({
  deckId: id,
  kind: z.enum(['freighter-v1', 'ship-v1', 'station-v1']),
  plan: z.unknown(),
})
const envelopeV7 = z.strictObject({ ...envelopeV6.shape, schemaVersion: z.literal(7),
  facilityCompositions: z.array(facilityComposition).min(1).max(MAX_EDITOR_FACILITY_COMPOSITIONS),
})
const envelope = z.discriminatedUnion('schemaVersion', [envelopeV1, envelopeV2, envelopeV3, envelopeV4, envelopeV5, envelopeV6, envelopeV7])

export type EditorProjectParseResult = { readonly ok: true; readonly document: EditorDocument }
  | { readonly ok: false; readonly diagnostics: readonly ParseDiagnostic[] }

export function parseEditorProjectJson(text: string): EditorProjectParseResult {
  if (text.length > MAX_MAP_DOCUMENT_JSON_CHARACTERS) return { ok: false, diagnostics: [{ code: 'size-limit', path: [], message: 'Map JSON exceeds the 16 MiB character limit' }] }
  let value: unknown
  try { value = JSON.parse(text) }
  catch { return { ok: false, diagnostics: [{ code: 'invalid-json', path: [], message: 'Map file is not valid JSON' }] } }
  if (value !== null && typeof value === 'object' && (value as {version?:unknown}).version === '2.0.0') {
    const accepted = acceptGeneratedMapV2(value)
    if (!accepted.success) return {ok:false,diagnostics:accepted.diagnostics.map(item=>({code:'invalid-generated-map',path:[],message:`${item.path}: ${item.message}`}))}
    try {
      return {ok:true,document:reifyGeneratedVerticalConnections(accepted.accepted.payload,projectEnvelopeAuthoredV3ToV2(accepted.accepted.document))}
    } catch(error) {
      return {ok:false,diagnostics:[{code:'invalid-generated-vertical-metadata',path:[],message:error instanceof Error?error.message:String(error)}]}
    }
  }
  if (value === null || typeof value !== 'object' || (value as { format?: unknown }).format !== EDITOR_PROJECT_FORMAT) return parseMapDocumentV2(value)
  const parsed = envelope.safeParse(value)
  if (!parsed.success) return { ok: false, diagnostics: parsed.error.issues.map(issue => ({
    code: issue.code, path: issue.path.map(key => typeof key === 'symbol' ? String(key) : key), message: issue.message,
  })) }
  const map = parsed.data.schemaVersion >= 5 ? parseEditorMapWithWalls(parsed.data.map) : parseMapDocumentV2(parsed.data.map)
  if (!map.ok) return { ok: false, diagnostics: map.diagnostics.map(item => ({ ...item, path: ['map', ...item.path] })) }
  try {
    const document = normalizeEditorDocument({ ...map.document,
      annotations: parsed.data.annotations as unknown as EditorDocument['annotations'],
      ...('groups' in parsed.data ? { groups: parsed.data.groups as unknown as EditorDocument['groups'] } : {}),
      ...('props' in parsed.data ? { props: parsed.data.props as unknown as EditorDocument['props'] } : {}),
      ...('verticalConnections' in parsed.data ? {verticalConnections:parsed.data.verticalConnections as unknown as EditorDocument['verticalConnections']} : {}),
      ...(parsed.data.schemaVersion === 7 ? { facilityCompositions: parsed.data.facilityCompositions.map(parseEditorFacilityComposition) } : {}),
      ...(parsed.data.schemaVersion !== 1 ? {
        roomNotes: parsed.data.roomNotes as EditorDocument['roomNotes'],
        ...(parsed.data.notebook === undefined ? {} : { notebook: parsed.data.notebook as EditorDocument['notebook'] }),
      } : {}),
    })
    validatePolygonWalls(document)
    for (const deck of document.decks) validateEditorPropPlacements(document, deck.id)
    return { ok: true, document }
  } catch (error) {
    return { ok: false, diagnostics: [{ code: 'invalid-editor-metadata', path: [],
      message: error instanceof Error ? error.message : 'Invalid editor metadata' }] }
  }
}

/** Maps without editor metadata retain the exact legacy V2 file contract. */
export function serializeEditorProject(document: EditorDocument): string {
  const normalized = normalizeEditorDocument(document)
  for (const deck of normalized.decks) validateEditorPropPlacements(normalized, deck.id)
  validatePolygonWalls(normalized)
  const walls = normalized.decks.some(deck => deck.rooms.some(room => room.ports.some(port => port.boundary !== undefined)))
  const { annotations, roomNotes, notebook, props, groups, verticalConnections, facilityCompositions, ...map } = normalized
  const vertical = Boolean(verticalConnections?.length)
  const composed = Boolean(facilityCompositions?.length)
  const mapJson = walls ? serializeEditorMapWithWalls(map) : serializeMapDocumentV2(map)
  if (!annotations?.length && !roomNotes?.length && !notebook && !props?.length && !groups?.length && !walls && !vertical && !composed) return mapJson
  const extended = Boolean(roomNotes?.length || notebook || props?.length || groups?.length || walls || vertical || composed)
  const result = JSON.stringify({ format: EDITOR_PROJECT_FORMAT, schemaVersion: composed ? 7 : vertical ? 6 : walls ? 5 : groups?.length ? 4 : props?.length ? 3 : extended ? 2 : 1,
    map: JSON.parse(mapJson), annotations: annotations ?? [],
    ...(walls || groups?.length || vertical || composed ? { groups: groups ?? [], props: props ?? [] } : props?.length ? { props } : {}),
    ...(vertical || composed ? {verticalConnections: verticalConnections ?? []} : {}),
    ...(composed ? { facilityCompositions } : {}),
    ...(extended ? { roomNotes: roomNotes ?? [], ...(notebook ? { notebook } : {}) } : {}),
  }, null, 2)
  if (result.length > MAX_MAP_DOCUMENT_JSON_CHARACTERS) throw new RangeError('Saved project exceeds the 16 MiB character limit')
  return result
}

function validatePolygonWalls(document: EditorDocument): void {
  for (const deck of document.decks) for (const room of deck.rooms) {
    if (room.geometry.kind !== 'polygon' || !room.ports.some(port => port.boundary !== undefined)) continue
    if (room.ports.some(port => port.boundary === undefined)) throw new TypeError('Polygon walls cannot mix explicit and legacy ports')
    assertHullEditingBudget(room.geometry.geometry, [], room.ports.length)
    validateHullTopology(room.geometry.geometry)
  }
}
