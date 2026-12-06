import { afterEach, describe, expect, it, vi } from 'vitest'
import { captureCanonicalClipboard, commitCanonicalCut, readCanonicalClipboard, writeCanonicalClipboard } from '../canonicalClipboard'
import { insertCanonicalPreset } from '../canonicalPresetActions'
import { normalizeEditorDocument, type EditorDocument } from '../../../domain/editorDocument'
import { stableId as id } from '../../../domain/mapDocumentV2'
import { prepareEditorTransaction } from '../../../domain/editorCommands'
import { builtinEditorPresets } from '../../../domain/builtinEditorPresets'
import { emptyRoomNotes } from '../../../domain/editorNotes'
import { serializeEditorProject, parseEditorProjectJson } from '../../../persistence/editorProjectPersistence'
import { createBlankCanonicalDocument } from '../../../store/editorDocumentController'
import { useEditorStore } from '../../../store/editorStore'
import { createDirectRerouteFixture } from '../../../testing/canonicalRoutingFixtures'

function source(): EditorDocument {
  const blank = createBlankCanonicalDocument('clipboard-source'), deckId = blank.decks[0].id
  const result = prepareEditorTransaction(blank, { commands: [
    { type: 'CreateRoom', deckId, roomId: id('bridge'), name: 'Bridge', roomType: 'bridge', geometry: { kind: 'rect', x: 4096, y: 4096, width: 8192, height: 8192 } },
    { type: 'FurnishRooms', deckId, roomIds: [id('bridge')], seed: 17, mode: 'fill', idPrefix: id('furniture') },
  ] })
  if (result.status !== 'ready') throw new Error('Fixture preparation failed')
  return normalizeEditorDocument({ ...result.candidate,
    annotations: [{ id: id('secret'), deckId, layerId: blank.decks[0].layers.find(layer => layer.role === 'notes')!.id,
      roomId: id('bridge'), text: 'Secret', position: { x: 512, y: 512 }, width: 2048, fontSize: 256, visibility: 'gm' }],
    roomNotes: [{ ...emptyRoomNotes(), deckId, roomId: id('bridge'), purpose: 'Private bridge notes' }],
    groups: [{ id: id('crew'), deckId, name: 'Crew', members: [{ kind: 'room', id: id('bridge') }, { kind: 'annotation', id: id('secret') }] }],
  })
}
function load(document = source()) {
  useEditorStore.getState().loadDocumentBaseline(document)
  useEditorStore.getState().setSelection({ kind: 'room', ids: [document.decks[0].rooms[0].id] })
  vi.stubGlobal('crypto', { randomUUID: () => 'clipboard-test' })
  return document
}
afterEach(() => vi.unstubAllGlobals())

describe('canonical system clipboard controller', () => {
  it('copies and cuts every floor of a shaft, then pastes one atomic assembly',async()=>{
    const builtin=builtinEditorPresets().find(preset=>preset.schemaVersion===2)!
    load(builtin.document)
    const captured=captureCanonicalClipboard(),copied=readCanonicalClipboard(captured.text)
    expect(copied.schemaVersion).toBe(2)
    expect(copied.document.decks).toHaveLength(2)
    const write=vi.fn(async()=>{})
    await writeCanonicalClipboard(true,write)
    expect(write).toHaveBeenCalledOnce()
    expect(useEditorStore.getState().document!.decks.every(deck=>deck.rooms.length===0)).toBe(true)
    expect(useEditorStore.getState().document!.verticalConnections).toBeUndefined()
    expect(useEditorStore.getState().history).toHaveLength(1)
    useEditorStore.getState().undo()
    expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(serializeEditorProject(captured.document))
    const target=createBlankCanonicalDocument('shaft-target')
    useEditorStore.getState().loadDocumentBaseline(target)
    expect(insertCanonicalPreset(copied,{x:4096,y:4096})?.status).toBe('ready')
    expect(useEditorStore.getState().document!.decks).toHaveLength(2)
    expect(useEditorStore.getState().document!.verticalConnections).toHaveLength(1)
    expect(useEditorStore.getState().selection!.ids.length).toBeGreaterThan(0)
    expect(useEditorStore.getState().history).toHaveLength(1)
    useEditorStore.getState().undo()
    expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(serializeEditorProject(target))
  })
  it('copies a bounded complete portable group with pins/privacy/notes without modifying the map or history', () => {
    const document = load(), before = serializeEditorProject(document), state = useEditorStore.getState()
    const capture = captureCanonicalClipboard(), portable = readCanonicalClipboard(capture.text)
    expect(portable).toEqual(capture.preset)
    expect(portable.document.props).toHaveLength(document.props!.length)
    expect(portable.document.annotations?.[0]).toMatchObject({ text: 'Secret', visibility: 'gm' })
    expect(portable.document.roomNotes?.[0].purpose).toBe('Private bridge notes')
    expect(portable.document.groups?.[0].name).toBe('Crew')
    expect(portable.document.decks[0].rooms[0]).toMatchObject({ name: 'Bridge', geometry: { x: 0, y: 0 } })
    expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(before)
    expect(useEditorStore.getState().selection).toBe(state.selection)
    expect(useEditorStore.getState().history).toHaveLength(0)
    expect(useEditorStore.getState().isDirty).toBe(false)
  })
  it('pastes repeatedly in another project with fresh identities, atomic collision rejection and one Undo entry per placement', () => {
    load(); const copied = readCanonicalClipboard(captureCanonicalClipboard().text)
    const target = createBlankCanonicalDocument('clipboard-target')
    useEditorStore.getState().loadDocumentBaseline(target)
    expect(insertCanonicalPreset(copied, { x: 4096, y: 4096 })?.status).toBe('ready')
    const first = serializeEditorProject(useEditorStore.getState().document!)
    expect(insertCanonicalPreset(copied, { x: 4096, y: 4096 })?.status).toBe('rejected')
    expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(first)
    expect(useEditorStore.getState().history).toHaveLength(1)
    expect(insertCanonicalPreset(copied, { x: 16384, y: 4096 })?.status).toBe('ready')
    const pasted = useEditorStore.getState().document!
    expect(new Set(pasted.decks[0].rooms.map(room => room.id)).size).toBe(2)
    expect(pasted.decks[0].rooms.every(room => room.id !== copied.document.decks[0].rooms[0].id)).toBe(true)
    expect(parseEditorProjectJson(serializeEditorProject(pasted)).ok).toBe(true)
    expect(useEditorStore.getState().history).toHaveLength(2)
    useEditorStore.getState().undo()
    expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(first)
    useEditorStore.getState().redo()
    expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(serializeEditorProject(pasted))
  })
  it('cuts only after the clipboard write succeeds and restores the entire group in one Undo/Redo', async () => {
    const document = load(), original = serializeEditorProject(document)
    let clipboard = ''
    await writeCanonicalClipboard(true, async text => { clipboard = text; expect(useEditorStore.getState().history).toHaveLength(0) })
    const cut = serializeEditorProject(useEditorStore.getState().document!)
    expect(readCanonicalClipboard(clipboard).document.props).toHaveLength(document.props!.length)
    expect(useEditorStore.getState().document!.decks[0].rooms).toHaveLength(0)
    expect(useEditorStore.getState().document!.props).toBeUndefined()
    expect(useEditorStore.getState().document!.annotations).toBeUndefined()
    expect(useEditorStore.getState().document!.roomNotes).toBeUndefined()
    expect(useEditorStore.getState().document!.groups).toBeUndefined()
    expect(useEditorStore.getState().history).toHaveLength(1)
    useEditorStore.getState().undo()
    expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(original)
    useEditorStore.getState().redo()
    expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(cut)
  })
  it('leaves the complete source intact if OS clipboard access fails', async () => {
    const document = load(), original = serializeEditorProject(document)
    await expect(writeCanonicalClipboard(true, async () => { throw new Error('Permission denied') })).rejects.toThrow('Permission denied')
    expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(original)
    expect(useEditorStore.getState().history).toHaveLength(0)
  })
  it.each(['selection', 'document', 'deck', 'preview'] as const)('does not cut a stale source after an async write and %s change', async change => {
    const document = load()
    await expect(writeCanonicalClipboard(true, async () => {
      if (change === 'selection') useEditorStore.getState().setSelection(null)
      if (change === 'document') useEditorStore.getState().loadDocumentBaseline(createBlankCanonicalDocument('other'))
      if (change === 'deck') useEditorStore.getState().setActiveDeckId(null)
      if (change === 'preview') useEditorStore.getState().beginPreview({ commands: [{ type: 'MoveRoom', deckId: document.decks[0].id, roomId: id('bridge'), delta: { x: 1024, y: 0 } }] })
    })).rejects.toThrow('source was not cut')
    expect(useEditorStore.getState().history).toHaveLength(0)
    if (change !== 'document') expect(useEditorStore.getState().document!.decks[0].rooms).toHaveLength(1)
  })
  it('rejects protected or cascading cuts before overwriting the clipboard, while allowing Copy', async () => {
    const base = source(), locked = normalizeEditorDocument({ ...base, locks: [{ id: id('lock'), scope: 'content', target: { kind: 'entity', deckId: base.decks[0].id, entityKind: 'room', entityId: id('bridge') } }] })
    load(locked)
    const write = vi.fn(async () => {})
    await expect(writeCanonicalClipboard(true, write)).rejects.toThrow()
    expect(write).not.toHaveBeenCalled()
    expect(() => captureCanonicalClipboard()).not.toThrow()
    load(normalizeEditorDocument(createDirectRerouteFixture()))
    await expect(writeCanonicalClipboard(true, write)).rejects.toThrow('outside the copied selection')
    expect(write).not.toHaveBeenCalled()
    expect(useEditorStore.getState().history).toHaveLength(0)
    expect(() => captureCanonicalClipboard()).not.toThrow()
  })
  it('rejects empty selections, active previews and foreign or unsupported clipboard text', () => {
    const document = load()
    useEditorStore.getState().setSelection(null)
    expect(() => captureCanonicalClipboard()).toThrow('Select objects')
    useEditorStore.getState().beginPreview({ commands: [{ type: 'MoveRoom', deckId: document.decks[0].id, roomId: id('bridge'), delta: { x: 1024, y: 0 } }] })
    expect(() => captureCanonicalClipboard()).toThrow('Finish or cancel')
    expect(() => readCanonicalClipboard('ordinary text')).toThrow()
    useEditorStore.getState().cancelPreview()
    useEditorStore.getState().setSelection({ kind: 'room', ids: [id('bridge')] })
    const capture = captureCanonicalClipboard()
    expect(() => readCanonicalClipboard(capture.text.replace('"schemaVersion": 1', '"schemaVersion": 99'))).toThrow()
    expect(() => commitCanonicalCut(capture)).toThrow('not a cut')
  })
  it('detects collateral deletion even when another deck retains the same route IDs', () => {
    const base = createDirectRerouteFixture(), deck = base.decks[0]
    const document = load(normalizeEditorDocument({ ...base, decks: [deck, { ...deck, id: id('other-deck') }] }))
    const original = serializeEditorProject(document)
    expect(() => captureCanonicalClipboard(true)).toThrow('outside the copied selection')
    expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(original)
    expect(useEditorStore.getState().history).toHaveLength(0)
  })
})
