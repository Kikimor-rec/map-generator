import { createRNG } from '../generators/rng'
import type { StoreApi } from 'zustand/vanilla'

import {
  createMapDocumentV2,
  stableId,
  type MapDocumentV2,
} from '../domain/mapDocumentV2'
import { parseEditorProjectJson, serializeEditorProject } from '../persistence/editorProjectPersistence'
import { organizeDeckLayers } from '../domain/editorLayers'
import type { EditorDocument } from '../domain/editorDocument'
import type { EditorStore } from './editorStore'

export const CANONICAL_AUTOSAVE_KEY = 'scifi-map-canonical-autosave-v2'

/** Preserve an unreadable save before a blank editor can start autosaving. */
export function preserveRejectedCanonicalAutosave(storage: Pick<Storage, 'setItem'>, source: string): string {
  // Separate tabs must never race to replace the same recovery slot.
  const key = `${CANONICAL_AUTOSAVE_KEY}-recovery-${crypto.randomUUID()}`
  storage.setItem(key, source)
  return key
}

export function serializeCanonicalAutosaveRecovery(source: string): string {
  // JSON escapes lone UTF-16 surrogates that cannot be encoded in a URI directly.
  return JSON.stringify({ source })
}

export function createBlankCanonicalDocument(id = 'new-map', name = 'New map'): MapDocumentV2 {
  const document = structuredClone(createMapDocumentV2({
    id: stableId(id),
    archetype: 'ship',
    provenance: { source: 'editor', sourceVersion: '1', subtype: name, stages: [] },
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
              { x: 40 * 1024, y: 0 },
              { x: 40 * 1024, y: 30 * 1024 },
              { x: 0, y: 30 * 1024 },
            ],
            holes: [],
          }],
        },
      },
      layers: [{
        id: `${id}-architecture-1`, role: 'architecture', name: 'Architecture',
        visible: true, locked: false, opacity: 1, order: 0,
        elements: [{ kind: 'envelope', id: `${id}-envelope-1` }],
      }],
    }],
  }))
  for (const deck of document.decks) organizeDeckLayers(document, deck)
  return createMapDocumentV2({ ...document, decks: document.decks.map(deck => ({ ...deck,
    layers: deck.layers.filter(layer => layer.role !== 'architecture'),
  })) })
}

export function applyGeneratedMapToEditor(
  store: StoreApi<EditorStore>,
  applyDocument: EditorDocument,
) {
  return store.getState().executeTransaction({
    commands: [{ type: 'ApplyGeneratedMap', document: applyDocument },
      ...applyDocument.decks.map(deck => ({ type: 'OrganizeLayers' as const, deckId: deck.id })),
      ...(store.getState().autoFurnishNewRooms ? applyDocument.decks.map(deck => ({type:'FurnishRooms' as const,
        deckId:deck.id,roomIds:deck.rooms.map(room=>room.id),seed:createRNG(applyDocument.provenance.seed ?? applyDocument.id).randomInt(0,0xFFFFFFFF),
        mode:'fill' as const,idPrefix:stableId(`${applyDocument.id}-interior-${deck.id}`)})) : [])],
  })
}

export function openCanonicalDocumentJson(store: StoreApi<EditorStore>, text: string) {
  const parsed = parseEditorProjectJson(text)
  if (!parsed.ok) return parsed

  store.getState().loadDocumentBaseline(parsed.document)
  return parsed
}

export function saveCanonicalDocument(store: StoreApi<EditorStore>): string {
  const document = store.getState().document
  if (document === null) throw new Error('Cannot save before a document is loaded')

  return serializeEditorProject(document)
}

export function restoreCanonicalAutosave(store: StoreApi<EditorStore>, text: string) {
  const parsed = parseEditorProjectJson(text)
  if (!parsed.ok) return parsed

  if (store.getState().document === null) {
    return store.getState().bootstrapDocument(parsed.document)
  }
  return store.getState().executeTransaction({
    commands: [{ type: 'ApplyGeneratedMap', document: parsed.document }],
  })
}
