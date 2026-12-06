import { describe, expect, it } from 'vitest'
import { createEditorStore } from '../editorStore'
import { createBlankCanonicalDocument, openCanonicalDocumentJson, restoreCanonicalAutosave, saveCanonicalDocument } from '../editorDocumentController'
import { stableId } from '../../domain/mapDocumentV2'
import { normalizedDocumentJson } from '../../domain/documentFingerprint'
import { annotationPosition, type EditorAnnotation } from '../../domain/editorDocument'

const id = stableId
function fixture() {
  const store = createEditorStore()
  store.getState().loadDocumentBaseline(createBlankCanonicalDocument('notes', 'Заметки'))
  const deckId = store.getState().document!.decks[0].id
  const result = store.getState().executeTransaction({ commands: [{
    type: 'CreateRoom', deckId, roomId: id('room'), name: 'Lab', roomType: 'generic',
    geometry: { kind: 'rect', x: 2048, y: 2048, width: 4096, height: 4096 },
  }] })
  expect(result.status).toBe('ready')
  return { store, deckId }
}
const content = { text: 'Сигнал\n<secret & clue>', position: { x: 512, y: 1024 },
  width: 8192, fontSize: 384, visibility: 'gm' as const, roomId: id('room') }

describe('transactional annotations', () => {
  it('creates, edits, moves and deletes notes with exact undo/redo and no-op detection', () => {
    const { store, deckId } = fixture()
    const before = normalizedDocumentJson(store.getState().document!)
    const create = store.getState().executeTransaction({ commands: [{ type: 'CreateAnnotation', deckId,
      annotation: { id: id('note'), ...content } }] })
    expect(create.status).toBe('ready')
    const created = store.getState().document!
    expect(created.annotations).toHaveLength(1)
    expect(Object.isFrozen(created.annotations![0])).toBe(true)
    expect(annotationPosition(created, created.annotations![0])).toEqual({ x: 2560, y: 3072 })
    expect(store.getState().executeTransaction({ commands: [{ type: 'UpdateAnnotation', deckId,
      annotationId: id('note'), content }] }).status).toBe('noop')
    expect(store.getState().executeTransaction({ commands: [{ type: 'MoveAnnotation', deckId,
      annotationId: id('note'), delta: { x: 1024, y: -512 } }] }).status).toBe('ready')
    const moved = normalizedDocumentJson(store.getState().document!)
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(normalizedDocumentJson(created))
    expect(store.getState().redo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(moved)
    expect(store.getState().executeTransaction({ commands: [{ type: 'DeleteAnnotation', deckId,
      annotationId: id('note') }] }).status).toBe('ready')
    expect(store.getState().document!.annotations).toBeUndefined()
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(moved)
    store.getState().undo(); store.getState().undo()
    expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
  })

  it('keeps room pins through room edits and removes them atomically with a deleted room', () => {
    const { store, deckId } = fixture()
    store.getState().executeTransaction({ commands: [{ type: 'CreateAnnotation', deckId,
      annotation: { id: id('note'), ...content } }] })
    expect(store.getState().executeTransaction({ commands: [{ type: 'MoveRoom', deckId,
      roomId: id('room'), delta: { x: 1024, y: 0 } }] }).status).toBe('ready')
    const moved = store.getState().document!
    expect(annotationPosition(moved, moved.annotations![0])).toEqual({ x: 3584, y: 3072 })
    expect(store.getState().executeTransaction({ commands: [{ type: 'ResizeRoom', deckId,
      roomId: id('room'), geometry: { kind: 'rect', x: 3072, y: 2048, width: 5120, height: 3072 } }] }).status).toBe('ready')
    const resized = store.getState().document!
    expect(annotationPosition(resized, resized.annotations![0])).toEqual({ x: 3584, y: 3072 })
    const beforeDelete = normalizedDocumentJson(resized)
    expect(store.getState().executeTransaction({ commands: [{ type: 'DeleteRoom', deckId, roomId: id('room') }] }).status).toBe('ready')
    expect(store.getState().document!.annotations).toBeUndefined()
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(beforeDelete)
  })

  it('rejects invalid content, duplicate IDs, dangling pins and locked layers without changing history', () => {
    const { store, deckId } = fixture()
    const before = normalizedDocumentJson(store.getState().document!)
    for (const annotation of [
      { id: id('note'), ...content, text: ' ' }, { id: id('room'), ...content },
      { id: id('note'), ...content, roomId: id('missing') },
      { id: id('note'), ...content, width: 0 },
      { id: id('note'), ...content, position: { x: NaN, y: 0 } },
    ]) {
      expect(store.getState().executeTransaction({ commands: [{ type: 'CreateAnnotation', deckId, annotation }] }).status).toBe('rejected')
      expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    }
    const document = store.getState().document!
    store.getState().loadDocumentBaseline({ ...document, decks: document.decks.map(deck => ({ ...deck,
      layers: deck.layers.map(layer => ({ ...layer, locked: true })) })) })
    expect(store.getState().executeTransaction({ commands: [{ type: 'CreateAnnotation', deckId,
      annotation: { id: id('note'), ...content } }] }).status).toBe('rejected')
    expect(store.getState().history).toHaveLength(0)
  })

  it('includes notes in preview, cancellation, dirty detection and the real Save/Open cycle', () => {
    const { store, deckId } = fixture()
    store.getState().markSaved()
    const baseline = normalizedDocumentJson(store.getState().document!)
    const transaction = { commands: [{ type: 'CreateAnnotation' as const, deckId, annotation: { id: id('note'), ...content } }] }
    expect(store.getState().beginPreview(transaction).status).toBe('ready')
    expect(store.getState().document!.annotations).toBeUndefined()
    expect(store.getState().preview!.candidate.annotations).toHaveLength(1)
    store.getState().cancelPreview()
    expect(normalizedDocumentJson(store.getState().document!)).toBe(baseline)
    expect(store.getState().isDirty).toBe(false)
    store.getState().executeTransaction(transaction)
    const saved = saveCanonicalDocument(store)
    expect(JSON.parse(saved).format).toBe('sci-fi-map-editor-project')
    const reopened = createEditorStore()
    expect(openCanonicalDocumentJson(reopened, saved).ok).toBe(true)
    expect(normalizedDocumentJson(reopened.getState().document!)).toBe(normalizedDocumentJson(store.getState().document!))
    expect(reopened.getState().history).toHaveLength(0)
    expect(reopened.getState().document!.annotations![0] as EditorAnnotation).toMatchObject(content)
    const recovered = createEditorStore()
    expect(restoreCanonicalAutosave(recovered, saved)).toBe(true)
    expect(normalizedDocumentJson(recovered.getState().document!)).toBe(normalizedDocumentJson(store.getState().document!))
  })

  it('replaces notes with a generated map in one transaction and restores the complete snapshot', () => {
    const { store, deckId } = fixture()
    store.getState().executeTransaction({ commands: [{ type: 'CreateAnnotation', deckId,
      annotation: { id: id('note'), ...content } }] })
    const annotated = normalizedDocumentJson(store.getState().document!)
    store.getState().markSaved()
    expect(store.getState().executeTransaction({ commands: [{ type: 'ApplyGeneratedMap',
      document: createBlankCanonicalDocument('replacement') }] }).status).toBe('ready')
    expect(store.getState().document!.annotations).toBeUndefined()
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(annotated)
    expect(store.getState().isDirty).toBe(false)
  })

  it('rejects a failing batch atomically and reconciles deleted-note selection', () => {
    const { store, deckId } = fixture()
    const before = normalizedDocumentJson(store.getState().document!)
    const command = { type: 'CreateAnnotation' as const, deckId, annotation: { id: id('note'), ...content } }
    expect(store.getState().executeTransaction({ commands: [command, command] }).status).toBe('rejected')
    expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    store.getState().executeTransaction({ commands: [command] })
    store.getState().setSelection({ kind: 'annotation', ids: [id('note')] })
    expect(store.getState().executeTransaction({ commands: [{ type: 'DeleteAnnotation', deckId, annotationId: id('note') }] }).status).toBe('ready')
    expect(store.getState().selection).toBeNull()
  })
})
