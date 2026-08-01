import type { StoreApi } from 'zustand/vanilla'

import {
  createMapDocumentV2,
  stableId,
  type MapDocumentV2,
} from '../domain'
import {
  importGeneratedMap,
  parseMapDocumentV2Json,
  serializeMapDocumentV2,
} from '../persistence'
import type { EditorStore } from './editorStore'

export const CANONICAL_AUTOSAVE_KEY = 'scifi-map-canonical-autosave-v2'

export function createBlankCanonicalDocument(id = 'new-map'): MapDocumentV2 {
  return createMapDocumentV2({
    id: stableId(id),
    archetype: 'ship',
    provenance: { source: 'editor', sourceVersion: '1', stages: [] },
    decks: [{
      id: `${id}-deck-1`,
      name: 'Deck 1',
      level: 1,
      facilityEnvelope: {
        id: `${id}-envelope-1`,
        archetype: 'ship',
        geometry: {
          polygons: [{
            outer: [
              { x: 0, y: 0 },
              { x: 1024, y: 0 },
              { x: 1024, y: 1024 },
              { x: 0, y: 1024 },
            ],
            holes: [],
          }],
        },
      },
      layers: [],
    }],
  })
}

export function applyGeneratedMapToEditor(store: StoreApi<EditorStore>, unknownMap: unknown) {
  const imported = importGeneratedMap({ format: 'map-json-v1', map: unknownMap })
  if (!imported.success) return imported

  return store.getState().executeTransaction({
    commands: [{ type: 'ApplyGeneratedMap', document: imported.document }],
  })
}

export function openCanonicalDocumentJson(store: StoreApi<EditorStore>, text: string) {
  const parsed = parseMapDocumentV2Json(text)
  if (!parsed.ok) return parsed

  store.getState().loadDocumentBaseline(parsed.document)
  return parsed
}

export function saveCanonicalDocument(store: StoreApi<EditorStore>): string {
  const document = store.getState().document
  if (document === null) throw new Error('Cannot save before a document is loaded')

  return serializeMapDocumentV2(document)
}

export function restoreCanonicalAutosave(store: StoreApi<EditorStore>, text: string) {
  const parsed = parseMapDocumentV2Json(text)
  if (!parsed.ok) return parsed

  if (store.getState().document === null) {
    return store.getState().bootstrapDocument(parsed.document)
  }
  return store.getState().executeTransaction({
    commands: [{ type: 'ApplyGeneratedMap', document: parsed.document }],
  })
}
