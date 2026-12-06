import { describe, expect, it } from 'vitest'
import { createEditorStore } from '../editorStore'
import { createBlankCanonicalDocument, openCanonicalDocumentJson, restoreCanonicalAutosave, saveCanonicalDocument } from '../editorDocumentController'
import { stableId } from '../../domain/mapDocumentV2'
import { normalizedDocumentJson } from '../../domain/documentFingerprint'
import { emptyRichText, normalizeRichText, type RoomNotesContent } from '../../domain/editorNotes'
import { parseEditorProjectJson } from '../../persistence/editorProjectPersistence'

const id = stableId
function fixture() {
  const store = createEditorStore()
  store.getState().loadDocumentBaseline(createBlankCanonicalDocument('notes', 'Станция'))
  const deckId = store.getState().document!.decks[0].id
  expect(store.getState().executeTransaction({ commands: [{ type: 'CreateRoom', deckId, roomId: id('lab'), name: 'Лаборатория', roomType: 'generic',
    geometry: { kind: 'rect', x: 2048, y: 2048, width: 4096, height: 4096 } }] }).status).toBe('ready')
  return { store, deckId }
}
const content: RoomNotesContent = { purpose: 'Исследования', hazardTags: ['Радиация'], loot: 'Образец', clue: 'Не тот экипаж', encounter: 'Учёный', visibleToPlayer: false,
  notes: { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Секрет', marks: [{ type: 'bold' }] }] }] } }

describe('room notes and notebook transactions', () => {
  it('includes formatted notes in dirty state, no-op, preview cancellation, undo/redo and project save/autosave', () => {
    const { store, deckId } = fixture()
    store.getState().markSaved()
    const before = normalizedDocumentJson(store.getState().document!)
    const transaction = { commands: [{ type: 'UpdateRoomNotes' as const, deckId, roomId: id('lab'), content }] }
    expect(store.getState().beginPreview(transaction).status).toBe('ready')
    expect(store.getState().document!.roomNotes).toBeUndefined()
    store.getState().cancelPreview()
    expect(store.getState().isDirty).toBe(false)
    expect(store.getState().executeTransaction(transaction).status).toBe('ready')
    const after = normalizedDocumentJson(store.getState().document!)
    expect(store.getState().isDirty).toBe(true)
    expect(Object.isFrozen(store.getState().document!.roomNotes![0].notes.content)).toBe(true)
    expect(store.getState().executeTransaction(transaction).status).toBe('noop')
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    expect(store.getState().redo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(after)
    const saved = saveCanonicalDocument(store)
    expect(JSON.parse(saved).schemaVersion).toBe(2)
    for (const autosave of [false, true]) {
      const reopened = createEditorStore()
      expect(autosave ? restoreCanonicalAutosave(reopened, saved) : openCanonicalDocumentJson(reopened, saved).ok).toBe(true)
      expect(normalizedDocumentJson(reopened.getState().document!)).toBe(after)
    }
  })

  it('deletes room notes with a room, preserves notebook references and restores everything in one undo', () => {
    const { store, deckId } = fixture()
    const notebook = { gm: normalizeRichText({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'roomReference', attrs: { deckId, roomId: id('lab') } }] }] }), player: emptyRichText() }
    expect(store.getState().executeTransaction({ commands: [{ type: 'UpdateRoomNotes', deckId, roomId: id('lab'), content }, { type: 'UpdateNotebook', deckId, notebook }] }).status).toBe('ready')
    const before = normalizedDocumentJson(store.getState().document!)
    expect(store.getState().executeTransaction({ commands: [{ type: 'DeleteRoom', deckId, roomId: id('lab') }] }).status).toBe('ready')
    expect(store.getState().document!.roomNotes).toBeUndefined()
    expect(store.getState().document!.notebook).toEqual(notebook)
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    expect(store.getState().executeTransaction({ commands: [{ type: 'ClearRoomNotes', deckId, roomId: id('lab') }] }).status).toBe('ready')
    expect(store.getState().document!.roomNotes).toBeUndefined()
  })

  it('rejects invalid/dangling/duplicate notes and content locks atomically', () => {
    const { store, deckId } = fixture()
    const before = normalizedDocumentJson(store.getState().document!)
    expect(store.getState().executeTransaction({ commands: [{ type: 'UpdateRoomNotes', deckId, roomId: id('lab'), content },
      { type: 'UpdateRoomNotes', deckId, roomId: id('missing'), content }] }).status).toBe('rejected')
    expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    store.getState().executeTransaction({ commands: [{ type: 'UpdateRoomNotes', deckId, roomId: id('lab'), content }] })
    const saved = JSON.parse(saveCanonicalDocument(store))
    for (const roomNotes of [[{ ...saved.roomNotes[0], roomId: 'missing' }], [saved.roomNotes[0], saved.roomNotes[0]], [{ ...saved.roomNotes[0], visibleToPlayer: 'yes' }], [{ ...saved.roomNotes[0], extra: true }]]) {
      expect(parseEditorProjectJson(JSON.stringify({ ...saved, roomNotes })).ok).toBe(false)
    }
    const document = store.getState().document!
    store.getState().loadDocumentBaseline({ ...document, locks: [{ id: id('lock'), target: { kind: 'entity', deckId, entityKind: 'room', entityId: id('lab') }, scope: 'content' }] })
    expect(store.getState().executeTransaction({ commands: [{ type: 'ClearRoomNotes', deckId, roomId: id('lab') }] }).status).toBe('rejected')
  })

  it('rejects unknown rich nodes, unsafe attributes, invalid nesting, excessive depth and text', () => {
    const invalid: unknown[] = [
      { type: 'doc', content: [{ type: 'image', attrs: { src: 'javascript:alert(1)' } }] },
      { type: 'doc', content: [{ type: 'paragraph', attrs: { onclick: 'x' } }] },
      { type: 'doc', content: [{ type: 'text', text: 'wrong placement' }] },
      { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a', marks: [{ type: 'link', attrs: { href: 'javascript:x' } }] }] }] },
      { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(65537) }] }] },
    ]
    let nested: unknown = { type: 'paragraph' }
    for (let i = 0; i < 20; i++) nested = { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }, nested] }] }
    invalid.push({ type: 'doc', content: [nested] })
    for (const value of invalid) expect(() => normalizeRichText(value)).toThrow()
  })
})
