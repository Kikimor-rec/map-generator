import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDirectRerouteFixture, canonicalRectangle } from '../../../testing/canonicalRoutingFixtures'
import { stableId } from '../../../domain/mapDocumentV2'
import { normalizeEditorDocument } from '../../../domain/editorDocument'
import { normalizedDocumentJson } from '../../../domain/documentFingerprint'
import { useEditorStore } from '../../../store/editorStore'
import { selectionObjects } from '../../../store/editorSelection'
import { duplicateCanonicalSelection, nudgeCanonicalSelection } from '../canonicalSelectionActions'

const id = stableId, deckId = id('deck-main')
function baseline() {
  const source = createDirectRerouteFixture()
  const document = normalizeEditorDocument({ ...source, decks: [{ ...source.decks[0],
    facilityEnvelope: { ...source.decks[0].facilityEnvelope, geometry: canonicalRectangle(0, 0, 16384, 16384) },
    layers: [...source.decks[0].layers, { id: id('labels'), name: 'Labels', role: 'labels', visible: true, locked: false, opacity: .45, order: 2, elements: [] }],
  }], annotations: [
    { id: id('pin'), deckId, layerId: id('labels'), roomId: id('room-left'), text: 'Pin', position: { x: 0, y: 0 }, width: 1024, fontSize: 256, visibility: 'player' },
    { id: id('free'), deckId, layerId: id('labels'), text: 'Secret', position: { x: 2048, y: 4096 }, width: 1024, fontSize: 256, visibility: 'gm' },
  ] })
  useEditorStore.getState().loadDocumentBaseline(document)
  vi.stubGlobal('crypto', { randomUUID: () => 'test-copy' })
  return document
}
afterEach(() => vi.unstubAllGlobals())

describe('canonical duplication selection controller', () => {
  it('selects fresh editable rooms and labels, preserves sources, and commits one history entry', () => {
    const base = baseline(), before = normalizedDocumentJson(base)
    useEditorStore.getState().setSelection({ kind: 'mixed', ids: [id('room-left'), id('room-right'), id('free')] })
    expect(duplicateCanonicalSelection({ x: 0, y: 4096 })?.status).toBe('ready')
    const state = useEditorStore.getState(), copied = normalizedDocumentJson(state.document!)
    const objects = selectionObjects(state.document!, deckId, state.selection)
    expect(objects.map(object => object.kind)).toEqual(['room', 'room', 'annotation', 'annotation'])
    expect(objects.every(object => !['room-left', 'room-right', 'pin', 'free'].includes(object.id))).toBe(true)
    expect(state.history).toHaveLength(1)
    expect(normalizedDocumentJson(base)).toBe(before)
    expect(nudgeCanonicalSelection(0, 512)?.status).toBe('ready')
    state.undo()
    expect(normalizedDocumentJson(useEditorStore.getState().document!)).toBe(copied)
    state.undo()
    expect(normalizedDocumentJson(useEditorStore.getState().document!)).toBe(before)
    expect(useEditorStore.getState().selection).toBeNull()
    state.redo()
    expect(normalizedDocumentJson(useEditorStore.getState().document!)).toBe(copied)
  })
  it('leaves a pending gesture preview, diagnostics, document and selection untouched', () => {
    baseline()
    const store = useEditorStore.getState()
    store.setSelection({ kind: 'room', ids: [id('room-left')] })
    store.beginPreview({ commands: [{ type: 'DuplicateObjects', deckId, idPrefix: id('preview'), entities: [{ kind: 'room', id: id('room-left') }], delta: { x: 0, y: 4096 } }] })
    const before = useEditorStore.getState()
    expect(before.preview).not.toBeNull()
    expect(duplicateCanonicalSelection()).toBeUndefined()
    const after = useEditorStore.getState()
    expect(after.document).toBe(before.document)
    expect(after.preview).toBe(before.preview)
    expect(after.history).toBe(before.history)
    expect(after.selection).toBe(before.selection)
    expect(after.diagnostics).toBe(before.diagnostics)
  })
  it('keeps the source selection and history on an invalid offset or locked source', () => {
    baseline()
    const store = useEditorStore.getState()
    store.setSelection({ kind: 'room', ids: [id('room-left')] })
    const before = useEditorStore.getState()
    expect(duplicateCanonicalSelection({ x: 0, y: 0 })?.status).toBe('rejected')
    expect(useEditorStore.getState().document).toBe(before.document)
    expect(useEditorStore.getState().selection).toBe(before.selection)
    expect(useEditorStore.getState().history).toBe(before.history)
    const locked = normalizeEditorDocument({ ...before.document!, locks: [{ id: id('lock'), scope: 'content',
      target: { kind: 'entity', deckId, entityKind: 'room', entityId: id('room-left') } }] })
    store.loadDocumentBaseline(locked)
    store.setSelection(before.selection)
    expect(duplicateCanonicalSelection()?.status).toBe('rejected')
    expect(useEditorStore.getState().history).toHaveLength(0)
    expect(useEditorStore.getState().selection).toEqual(before.selection)
  })
  it('selects only an independent copy of a free GM label and allows moving it', () => {
    baseline()
    const store = useEditorStore.getState()
    store.setSelection({ kind: 'annotation', ids: [id('free')] })
    expect(duplicateCanonicalSelection()?.status).toBe('ready')
    const state = useEditorStore.getState()
    expect(state.selection?.kind).toBe('annotation')
    expect(state.selection?.ids).toHaveLength(1)
    const copied = state.document!.annotations!.find(note => note.id === state.selection!.ids[0])!
    expect(copied.visibility).toBe('gm')
    expect(copied.position).toEqual({ x: 3072, y: 5120 })
    expect(nudgeCanonicalSelection(1024, 0)?.status).toBe('ready')
    expect(useEditorStore.getState().document!.annotations!.find(note => note.id === copied.id)!.position.x).toBe(4096)
  })
  it('keeps both explicitly copied corridors and labels selected when there are no copied rooms', () => {
    baseline()
    useEditorStore.getState().setSelection({ kind: 'mixed', ids: [id('route-direct'), id('free')] })
    expect(duplicateCanonicalSelection({ x: 0, y: 4096 })?.status).toBe('ready')
    const state = useEditorStore.getState()
    expect(selectionObjects(state.document!, deckId, state.selection).map(object => object.kind)).toEqual(['corridor', 'annotation'])
    expect(state.selection!.ids.every(value => !['route-direct', 'free'].includes(value))).toBe(true)
  })
  it('does not mutate or add history for an empty or stale selection', () => {
    baseline()
    const before = useEditorStore.getState()
    expect(duplicateCanonicalSelection()).toBeUndefined()
    before.setSelection({ kind: 'room', ids: [id('missing')] })
    expect(duplicateCanonicalSelection()).toBeUndefined()
    expect(useEditorStore.getState().document).toBe(before.document)
    expect(useEditorStore.getState().history).toBe(before.history)
  })
})
