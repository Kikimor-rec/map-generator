import { describe, expect, it } from 'vitest'

import {
  createMapDocumentV2,
  normalizedDocumentHash,
  normalizedDocumentJson,
  prepareEditorTransaction,
  stableId,
  type EditorTransaction,
  type MapDocumentV2,
} from '../../domain'
import { generateMap } from '../../generators'
import { importGeneratedMap, parseMapDocumentV2Json } from '../../persistence'
import { GENERATION_CORPUS } from '../../testing/generationCorpus'
import {
  applyGeneratedMapToEditor,
  createBlankCanonicalDocument,
  openCanonicalDocumentJson,
  restoreCanonicalAutosave,
  saveCanonicalDocument,
} from '../editorDocumentController'
import { createEditorStore } from '../editorStore'

function generateDocument(index = 0) {
  const generated = generateMap(GENERATION_CORPUS[index].request)
  if (!generated.success || !generated.map) throw new Error('Generation fixture failed')
  const imported = importGeneratedMap({ format: 'map-json-v1', map: generated.map })
  if (!imported.success) throw new Error(JSON.stringify(imported.diagnostics))
  return { map: generated.map, document: imported.document }
}

function alignedMove(document: MapDocumentV2): EditorTransaction {
  const deck = document.decks[0]
  for (const room of deck.rooms.filter(candidate =>
    candidate.ports.some(port => port.routeIds.length > 0)
  )) {
    for (const delta of [{ x: 1024, y: 0 }, { x: -1024, y: 0 }, { x: 0, y: 1024 }, { x: 0, y: -1024 }]) {
      const transaction: EditorTransaction = {
        commands: [{ type: 'MoveRoom', deckId: deck.id, roomId: room.id, delta }],
      }
      if (prepareEditorTransaction(document, transaction).status === 'ready') return transaction
    }
  }
  throw new Error('Generated fixture has no attached room supporting an aligned move')
}

function bootstrapVariant(document: MapDocumentV2): MapDocumentV2 {
  return createMapDocumentV2({
    ...document,
    id: stableId(`${document.id}-bootstrap`),
    provenance: { ...document.provenance, source: 'controller-test-bootstrap' },
  })
}

describe.each(GENERATION_CORPUS)('editor production boundary: $id', fixture => {
  it('imports, applies and exactly restores the imported document after an aligned move', () => {
    const generated = generateMap(fixture.request)
    if (!generated.success || !generated.map) throw new Error('Generation fixture failed')
    const imported = importGeneratedMap({ format: 'map-json-v1', map: generated.map })
    if (!imported.success) throw new Error(JSON.stringify(imported.diagnostics))
    const store = createEditorStore()
    store.getState().bootstrapDocument(bootstrapVariant(imported.document))

    expect(applyGeneratedMapToEditor(store, generated.map)).toMatchObject({ status: 'ready' })
    expect(store.getState().history).toHaveLength(1)
    const importedJson = normalizedDocumentJson(imported.document)
    const importedHash = normalizedDocumentHash(imported.document)
    const pressure = structuredClone(imported.document.decks[0].pressure)
    const stableIds = imported.document.decks[0].rooms.map(room => room.id)

    expect(store.getState().executeTransaction(alignedMove(imported.document))).toMatchObject({ status: 'ready' })
    expect(store.getState().document!.decks[0].pressure).toEqual(pressure)
    expect(store.getState().document!.decks[0].rooms.map(room => room.id)).toEqual(stableIds)
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(importedJson)
    expect(normalizedDocumentHash(store.getState().document!)).toBe(importedHash)
  })
})

describe('canonical document controller failures and persistence', () => {
  it('creates a valid blank baseline so the first generated apply is undoable', () => {
    const { map } = generateDocument()
    const store = createEditorStore()
    const blank = createBlankCanonicalDocument()
    expect(store.getState().bootstrapDocument(blank)).toBe(true)

    expect(applyGeneratedMapToEditor(store, map)).toMatchObject({ status: 'ready' })
    expect(store.getState().history).toHaveLength(1)
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(normalizedDocumentJson(blank))
  })

  it('leaves document fingerprints and both histories untouched after invalid boundaries', () => {
    const { map, document } = generateDocument()
    const store = createEditorStore()
    store.getState().bootstrapDocument(bootstrapVariant(document))
    applyGeneratedMapToEditor(store, map)
    store.getState().executeTransaction(alignedMove(document))
    store.getState().undo()
    const before = store.getState()
    const fingerprint = [normalizedDocumentJson(before.document!), normalizedDocumentHash(before.document!)]

    expect(applyGeneratedMapToEditor(store, { invalid: true })).toMatchObject({ success: false })
    expect(openCanonicalDocumentJson(store, '{')).toMatchObject({ ok: false })
    expect(restoreCanonicalAutosave(store, '{}')).toMatchObject({ ok: false })

    const after = store.getState()
    expect([normalizedDocumentJson(after.document!), normalizedDocumentHash(after.document!)]).toEqual(fingerprint)
    expect(after.history).toBe(before.history)
    expect(after.redoHistory).toBe(before.redoHistory)
  })

  it('serializes without marking the document saved before the caller persists it', () => {
    const { document } = generateDocument()
    const store = createEditorStore()
    store.getState().bootstrapDocument(bootstrapVariant(document))
    openCanonicalDocumentJson(store, JSON.stringify(document))
    expect(store.getState().isDirty).toBe(false)
    expect(store.getState().history).toEqual([])
    store.getState().executeTransaction(alignedMove(document))
    expect(store.getState().isDirty).toBe(true)

    const text = saveCanonicalDocument(store)
    expect(parseMapDocumentV2Json(text)).toMatchObject({ ok: true })
    expect(store.getState().isDirty).toBe(true)
    store.getState().markSaved()
    expect(store.getState().isDirty).toBe(false)

    store.getState().undo()
    expect(store.getState().isDirty).toBe(true)
    store.getState().redo()
    expect(store.getState().isDirty).toBe(false)
  })

  it('bootstraps a valid autosave only when empty and applies it when loaded', () => {
    const { document } = generateDocument()
    const text = JSON.stringify(document)
    const emptyStore = createEditorStore()
    expect(restoreCanonicalAutosave(emptyStore, text)).toBe(true)
    expect(emptyStore.getState().history).toEqual([])

    const loadedStore = createEditorStore()
    loadedStore.getState().bootstrapDocument(bootstrapVariant(document))
    expect(restoreCanonicalAutosave(loadedStore, text)).toMatchObject({ status: 'ready' })
    expect(loadedStore.getState().history).toHaveLength(1)
  })
})
