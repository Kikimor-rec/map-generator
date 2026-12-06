import { describe, expect, it } from 'vitest'
import { createBlankCanonicalDocument } from '../../../store/editorDocumentController'
import { createEditorStore } from '../../../store/editorStore'
import { stableId } from '../../../domain/mapDocumentV2'
import { emptyRichText } from '../../../domain/editorNotes'
import { buildNotesDocument, notesDocumentMarkdown } from '../notesDocument'

function fixture() {
  const store = createEditorStore()
  store.getState().loadDocumentBaseline(createBlankCanonicalDocument('notes', 'Корабль'))
  const deckId = store.getState().document!.decks[0].id
  for (const [i, name] of ['Лаборатория', 'Мостик'].entries()) store.getState().executeTransaction({ commands: [{ type: 'CreateRoom', deckId, roomId: stableId(`room${i}`), name, roomType: 'generic', geometry: { kind: 'rect', x: 2048 + i * 8192, y: 2048, width: 4096, height: 4096 } }] })
  for (const [i, secret] of ['GM_SECRET_ROOM', 'Видимая улика'].entries()) store.getState().executeTransaction({ commands: [{ type: 'UpdateRoomNotes', deckId, roomId: stableId(`room${i}`), content: { purpose: secret, hazardTags: ['Радиация'], loot: '', clue: '', encounter: '', visibleToPlayer: i === 1, notes: emptyRichText() } }] })
  store.getState().executeTransaction({ commands: [{ type: 'UpdateNotebook', deckId, notebook: {
    gm: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'GM_SECRET_BODY' }] }] },
    player: { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Брифинг' }] },
      { type: 'paragraph', content: [{ type: 'text', text: '<script>alert(1)</script> [x](javascript:x)', marks: [{ type: 'bold' }] }, { type: 'roomReference', attrs: { deckId, roomId: stableId('room1') } }, { type: 'noteIcon', attrs: { name: 'clue' } }] }] },
  } }] })
  return { store, deckId }
}

describe('filtered semantic notes documents', () => {
  it('filters private notes before building any player export and preserves formatting/references', () => {
    const { store } = fixture()
    const player = buildNotesDocument(store.getState().document!, 'player')
    expect(JSON.stringify(player)).not.toContain('GM_SECRET')
    const markdown = notesDocumentMarkdown(player)
    expect(markdown).toContain('Видимая улика')
    expect(markdown).toContain('**Назначение:** Видимая улика')
    expect(markdown).not.toContain('**Назначение: **')
    expect(markdown).toContain('## Брифинг')
    expect(markdown).toContain('**&lt;script&gt;')
    expect(markdown).not.toContain('<script>')
    expect(markdown).not.toContain('[x](javascript:x)')
    expect(markdown).toContain('](#room-')
    expect(markdown).toContain('Улика')
    expect(JSON.stringify(buildNotesDocument(store.getState().document!, 'gm'))).toContain('GM_SECRET_BODY')
    expect(notesDocumentMarkdown(buildNotesDocument(store.getState().document!, 'gm'))).toContain('GM\\_SECRET\\_BODY')
  })

  it('resolves room links after rename, marks deleted rooms without exposing private notes', () => {
    const { store, deckId } = fixture()
    store.getState().executeTransaction({ commands: [{ type: 'UpdateRoomDetails', deckId, roomId: stableId('room1'), name: 'Новый мостик', roomType: 'generic' }] })
    expect(notesDocumentMarkdown(buildNotesDocument(store.getState().document!, 'player'))).toContain('Новый мостик')
    store.getState().executeTransaction({ commands: [{ type: 'DeleteRoom', deckId, roomId: stableId('room1') }] })
    expect(notesDocumentMarkdown(buildNotesDocument(store.getState().document!, 'player'))).toContain('Удалённая комната')
    expect(store.getState().document!.notebook!.player.content).toHaveLength(2)
    store.getState().undo()
    expect(notesDocumentMarkdown(buildNotesDocument(store.getState().document!, 'player'))).toContain('Новый мостик')
  })
  it('rejects room-reference output amplification before exporting a huge document', () => {
    const { store, deckId } = fixture()
    store.getState().executeTransaction({ commands: [{ type: 'UpdateRoomDetails', deckId, roomId: stableId('room1'), name: 'x'.repeat(10000), roomType: 'generic' },
      { type: 'UpdateNotebook', deckId, notebook: { gm: emptyRichText(), player: { type: 'doc', content: [{ type: 'paragraph', content: Array.from({ length: 200 }, () => ({ type: 'roomReference' as const, attrs: { deckId, roomId: stableId('room1') } })) }] } } }] })
    expect(() => buildNotesDocument(store.getState().document!, 'player')).toThrow(/export exceeds/)
  })

})
