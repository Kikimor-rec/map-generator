import { describe, expect, it } from 'vitest'
import { createMapDocumentV2, normalizedDocumentJson, prepareEditorTransaction, stableId, type EditorCommand, type MapDocumentV2, type MapLock } from '..'
import { createDirectRerouteFixture } from '../../testing/canonicalRoutingFixtures'
import { createEditorStore } from '../../store/editorStore'
import { openCanonicalDocumentJson, saveCanonicalDocument } from '../../store/editorDocumentController'

const command = (name = 'Medical bay', roomType = 'medical'): EditorCommand => ({
  type: 'UpdateRoomDetails', deckId: stableId('deck-main'), roomId: stableId('room-left'), name, roomType,
})

function edit(base: MapDocumentV2, change = command()) {
  return prepareEditorTransaction(base, { commands: [change] })
}

describe('room details transactions', () => {
  it('changes name and semantic type without changing room geometry, ports or routes', () => {
    const base = createDirectRerouteFixture()
    const before = normalizedDocumentJson(base)
    const result = edit(base)
    expect(result.status).toBe('ready')
    expect(result.candidate.decks[0].rooms[0]).toEqual({ ...base.decks[0].rooms[0], name: 'Medical bay', type: 'medical' })
    expect(result.candidate.decks[0].routes).toEqual(base.decks[0].routes)
    expect(result.candidate.decks[0].doors).toEqual(base.decks[0].doors)
    expect(normalizedDocumentJson(base)).toBe(before)
  })

  it.each(['', '   '])('rejects blank names and types atomically (%j)', value => {
    const base = createDirectRerouteFixture()
    for (const change of [command(value), command('Medical bay', value)]) {
      const result = edit(base, change)
      expect(result.status).toBe('rejected')
      expect(result.candidate).toBe(base)
    }
  })

  it.each([
    { kind: 'document' },
    { kind: 'deck', deckId: 'deck-main' },
    { kind: 'entity', deckId: 'deck-main', entityKind: 'room', entityId: 'room-left' },
  ] as const)('respects content lock on $kind', target => {
    const base = createMapDocumentV2({ ...createDirectRerouteFixture(), locks: [{ id: 'content-lock', scope: 'content', target } as MapLock] })
    expect(edit(base)).toMatchObject({ status: 'rejected', code: 'document-locked', candidate: base })
  })

  it('respects a locked room layer but allows a name change under a geometry-only lock', () => {
    const base = createDirectRerouteFixture()
    const locked = createMapDocumentV2({ ...base, decks: [{ ...base.decks[0], layers: [...base.decks[0].layers, {
      id: 'rooms', role: 'rooms', name: 'Rooms', visible: true, locked: true, opacity: 1, order: 1,
      elements: [{ kind: 'room', id: 'room-left' }],
    }] }] })
    expect(edit(locked)).toMatchObject({ status: 'rejected', code: 'layer-locked' })
    const geometryLocked = createMapDocumentV2({ ...base, locks: [{ id: 'geometry-lock', scope: 'geometry', target: { kind: 'document' } }] })
    expect(edit(geometryLocked).status).toBe('ready')
  })

  it('rejects a missing room and preserves custom semantic types when merely renaming', () => {
    const base = createDirectRerouteFixture()
    expect(edit(base, { ...command(), roomId: stableId('missing') } as EditorCommand)).toMatchObject({ status: 'rejected', code: 'entity-not-found' })
    expect(edit(base, command('Custom', 'custom-science-lab')).candidate.decks[0].rooms[0].type).toBe('custom-science-lab')
  })

  it('commits once, ignores unchanged details, restores exact history and survives Save/Open', () => {
    const base = createDirectRerouteFixture()
    const store = createEditorStore()
    store.getState().bootstrapDocument(base)
    expect(store.getState().executeTransaction({ commands: [command()] }).status).toBe('ready')
    expect(store.getState().executeTransaction({ commands: [command()] }).status).toBe('noop')
    expect(store.getState().history).toHaveLength(1)
    const saved = saveCanonicalDocument(store)
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(normalizedDocumentJson(base))
    expect(store.getState().redo()).toBe(true)
    expect(saveCanonicalDocument(store)).toBe(saved)
    const reopened = createEditorStore()
    expect(openCanonicalDocumentJson(reopened, saved).ok).toBe(true)
    expect(reopened.getState().document!.decks[0].rooms[0]).toMatchObject({ name: 'Medical bay', type: 'medical' })
    expect(saveCanonicalDocument(reopened)).toBe(saved)
  })
})
