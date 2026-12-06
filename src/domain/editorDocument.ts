import { normalizeEditorGroups, type EditorGroup } from './editorGroups'
import { mapDeckStableIds, normalizeMapDocumentV2, stableId, type MapDocumentV2, type StableId } from './mapDocumentV2'
import { normalizeEditorProps, type EditorProp } from './editorProps'
import type { IntPoint } from '../geometry/types'
import { MAX_ROOM_NOTES, normalizeNotebook, normalizeRoomNotes, type EditorNotebook, type EditorRoomNotes } from './editorNotes'
import { normalizeVerticalConnections, type EditorVerticalConnection } from './editorVerticalConnections'
import { normalizeFacilityCompositions, type EditorFacilityComposition } from './editorFacilityComposition'

export const MAX_ANNOTATIONS = 1000
export const MAX_ANNOTATION_TEXT = 4096

export interface AnnotationContent {
  readonly text: string
  /** Absolute coordinates, or an offset from the pinned room's top-left bounds. */
  readonly position: IntPoint
  readonly width: number
  readonly fontSize: number
  readonly visibility: 'player' | 'gm'
  readonly roomId?: StableId
}

export interface EditorAnnotation extends AnnotationContent {
  readonly id: StableId
  readonly deckId: StableId
  readonly layerId: StableId
}

/** Editor snapshots include metadata; generator transport remains MapDocumentV2. */
export interface EditorDocument extends MapDocumentV2 {
  readonly annotations?: readonly EditorAnnotation[]
  readonly roomNotes?: readonly EditorRoomNotes[]
  readonly notebook?: EditorNotebook
  readonly props?: readonly EditorProp[]
  readonly groups?: readonly EditorGroup[]
  readonly verticalConnections?: readonly EditorVerticalConnection[]
  readonly facilityCompositions?: readonly EditorFacilityComposition[]
}

export function annotationPosition(document: EditorDocument, annotation: EditorAnnotation): IntPoint {
  if (annotation.roomId === undefined) return annotation.position
  const room = document.decks.find(deck => deck.id === annotation.deckId)?.rooms.find(room => room.id === annotation.roomId)
  if (!room) throw new TypeError(`Annotation ${annotation.id} refers to a missing room`)
  let originX = room.geometry.kind === 'rect' ? room.geometry.x : Infinity
  let originY = room.geometry.kind === 'rect' ? room.geometry.y : Infinity
  if (room.geometry.kind !== 'rect') for (const polygon of room.geometry.geometry.polygons) {
    for (const point of polygon.outer) {
      originX = Math.min(originX, point.x)
      originY = Math.min(originY, point.y)
    }
  }
  const x = originX + annotation.position.x
  const y = originY + annotation.position.y
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) throw new TypeError('Annotation position exceeds geometry limits')
  return { x, y }
}

export function normalizeEditorDocument(document: EditorDocument): EditorDocument {
  const { annotations, roomNotes, notebook, props, groups, verticalConnections, facilityCompositions, ...map } = document
  const normalized = normalizeMapDocumentV2(map)
  if (annotations !== undefined && (!Array.isArray(annotations) || annotations.length > MAX_ANNOTATIONS)) throw new TypeError(`A map can contain at most ${MAX_ANNOTATIONS} annotations`)
  const usedIds = new Set<string>([normalized.id, ...normalized.decks.flatMap(deck => [deck.id, ...mapDeckStableIds(deck)]),
    ...normalized.locks.map(lock => lock.id)])
  const notes = (annotations ?? []).map(annotation => {
    const id = stableId(annotation.id)
    if (usedIds.has(id)) throw new TypeError(`Duplicate annotation id: ${id}`)
    usedIds.add(id)
    const deck = normalized.decks.find(deck => deck.id === annotation.deckId)
    if (!deck || !deck.layers.some(layer => layer.id === annotation.layerId)) throw new TypeError(`Annotation ${id} has a missing deck or layer`)
    if (typeof annotation.text !== 'string' || !annotation.text.trim() || annotation.text.length > MAX_ANNOTATION_TEXT) {
      throw new TypeError(`Annotation text must contain 1–${MAX_ANNOTATION_TEXT} characters`)
    }
    if (![annotation.position.x, annotation.position.y, annotation.width, annotation.fontSize].every(Number.isSafeInteger)
      || annotation.width < 512 || annotation.width > 131072 || annotation.fontSize < 128 || annotation.fontSize > 1024
      || annotation.width < 2 * annotation.fontSize) {
      throw new TypeError('Annotation position must use integer units; width is 0.5–128 cells, font size is 0.125–1 cell, and width must be at least twice the font size')
    }
    if (annotation.visibility !== 'player' && annotation.visibility !== 'gm') throw new TypeError('Unsupported annotation visibility')
    const note: EditorAnnotation = {
      id, deckId: deck.id, layerId: stableId(annotation.layerId), text: annotation.text,
      position: Object.freeze({ ...annotation.position }), width: annotation.width, fontSize: annotation.fontSize,
      visibility: annotation.visibility, ...(annotation.roomId === undefined ? {} : { roomId: stableId(annotation.roomId) }),
    }
    annotationPosition(normalized, note)
    return Object.freeze(note)
  })
  if (roomNotes !== undefined && (!Array.isArray(roomNotes) || roomNotes.length > MAX_ROOM_NOTES)) throw new TypeError('Too many room notes')
  const keys = new Set<string>()
  const normalizedRoomNotes = (roomNotes ?? []).map(value => {
    const note = normalizeRoomNotes(value)
    const key = JSON.stringify([note.deckId, note.roomId])
    if (keys.has(key)) throw new TypeError('Duplicate room notes')
    keys.add(key)
    if (!normalized.decks.find(deck => deck.id === note.deckId)?.rooms.some(room => room.id === note.roomId)) throw new TypeError('Room notes refer to a missing room')
    return note
  })
  const normalizedProps = props === undefined ? [] : normalizeEditorProps(normalized, props, usedIds)
  const normalizedGroups = groups === undefined ? [] : normalizeEditorGroups({ ...normalized, annotations: notes, props: normalizedProps }, groups, usedIds)
  const normalizedVertical = verticalConnections === undefined ? [] : normalizeVerticalConnections(normalized, verticalConnections, usedIds)
  const normalizedNotebook = notebook === undefined ? undefined : normalizeNotebook(notebook)
  const normalizedCompositions = facilityCompositions === undefined ? [] : normalizeFacilityCompositions(normalized, facilityCompositions)
  // Bound aggregate metadata as well as individual rich documents before it enters history/autosave.
  if (JSON.stringify({ roomNotes: normalizedRoomNotes, notebook: normalizedNotebook }).length > 1048576) throw new TypeError('Notes exceed the 1 MiB aggregate limit')
  return Object.freeze({ ...normalized,
    ...(normalizedCompositions.length ? { facilityCompositions: normalizedCompositions } : {}),
    ...(normalizedVertical.length ? { verticalConnections: normalizedVertical } : {}),
    ...(normalizedGroups.length ? { groups: normalizedGroups } : {}),
    ...(normalizedProps.length ? { props: normalizedProps } : {}),
    ...(notes.length ? { annotations: Object.freeze(notes) } : {}),
    ...(normalizedRoomNotes.length ? { roomNotes: Object.freeze(normalizedRoomNotes) } : {}),
    ...(normalizedNotebook ? { notebook: normalizedNotebook } : {}),
  })
}
