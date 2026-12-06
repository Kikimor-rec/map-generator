import { describe, expect, it } from 'vitest'
import { rectangleHullGeometry } from '../editorHullGeometry'
import { stableId } from '../mapDocumentV2'
import { normalizeEditorDocument, type EditorDocument } from '../editorDocument'
import { prepareEditorTransaction, type EditorCommand } from '../editorCommands'
import { propPosition, propContactsGeometry, validateEditorPropPlacements } from '../editorProps'
import { createDirectRerouteFixture } from '../../testing/canonicalRoutingFixtures'
import { normalizedDocumentJson } from '../documentFingerprint'
import { createBlankCanonicalDocument } from '../../store/editorDocumentController'
import { createEditorStore } from '../../store/editorStore'
import { parseEditorProjectJson, serializeEditorProject } from '../../persistence/editorProjectPersistence'
import { selectionMoveCommand } from '../../store/editorSelection'
import { canonicalObjectEntries } from '../../ui/canvas/canonicalObjects'
const id = stableId, U = 1024
function execute(source: EditorDocument, ...commands: EditorCommand[]): EditorDocument {
  const result = prepareEditorTransaction(source, { commands })
  if (result.status !== 'ready') throw new Error(result.message)
  return result.candidate
}
function fixture(): EditorDocument {
  const source = createBlankCanonicalDocument('props-map')
  return execute(source, { type: 'CreateRoom', deckId: source.decks[0].id, roomId: id('room'), name: 'Мостик', roomType: 'bridge',
    geometry: { kind: 'rect', x: 4*U, y: 4*U, width: 8*U, height: 6*U } })
}
function create(source: EditorDocument, pinned = true): EditorCommand {
  return { type: 'CreateProp', deckId: source.decks[0].id, prop: { id: id('table'), templateId: 'table', name: 'Стол',
    position: { x: (pinned ? 2 : 6)*U, y: (pinned ? 2 : 6)*U }, width: U, height: U, rotation: 37, visibility: 'player',
    ...(pinned ? { roomId: id('room') } : {}) } }
}
describe('canonical prop commands and project contract', () => {
  it('creates, edits, previews and round-trips exact snapshots with one Undo/Redo entry', () => {
    const source = fixture(), store = createEditorStore(), before = serializeEditorProject(source)
    store.getState().loadDocumentBaseline(source)
    expect(store.getState().beginPreview({ commands: [create(source)] }).status).toBe('ready')
    expect(serializeEditorProject(store.getState().document!)).toBe(before)
    store.getState().commitPreview()
    const next = store.getState().document!, saved = serializeEditorProject(next)
    expect(store.getState().history).toHaveLength(1)
    expect(JSON.parse(saved)).toMatchObject({ schemaVersion: 3, props: [{ name: 'Стол', rotation: 37 }] })
    const parsed = parseEditorProjectJson(saved)
    expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(serializeEditorProject(parsed.document)).toBe(saved)
    store.getState().undo(); expect(serializeEditorProject(store.getState().document!)).toBe(before)
    store.getState().redo(); expect(serializeEditorProject(store.getState().document!)).toBe(saved)
    const prop = next.props![0]
    const edited = execute(next, { type: 'UpdateProp', deckId: prop.deckId, propId: prop.id, content: { ...prop, rotation: 90, name: 'Терминал', templateId: 'terminal', visibility: 'gm' } })
    expect(edited.props![0]).toMatchObject({ templateId: 'terminal', visibility: 'gm', rotation: 90 })
    expect(execute(edited, { type: 'DeleteProp', deckId: prop.deckId, propId: prop.id }).props).toBeUndefined()
  })
  it('moves mixed room/prop selection once, copies pins with their parent and deletes/undoes the closure', () => {
    const base = fixture(), source = execute(base, create(base)), prop = source.props![0], deckId = prop.deckId
    const move = selectionMoveCommand(source, deckId, { kind: 'mixed', ids: [id('room'), prop.id] }, { x: U, y: 0 })
    const moved = execute(source, move)
    expect(moved.props![0].position).toEqual(prop.position)
    expect(propPosition(moved, moved.props![0])).toEqual({ x: 7*U, y: 6*U })
    const copy = execute(source, { type: 'DuplicateObjects', deckId, idPrefix: id('copy'), entities: [{ kind: 'room', id: id('room') }], delta: { x: 12*U, y: 0 } })
    expect(copy.props).toHaveLength(2)
    const copied = copy.props![1]
    expect(copied.roomId).toBe(copy.decks[0].rooms[1].id)
    expect(copied.id).not.toBe(prop.id)
    expect(copied.position).toEqual(prop.position)
    expect(propPosition(copy, copied)).toEqual({ x: 18*U, y: 6*U })
    expect(canonicalObjectEntries(copy, deckId).filter(value => value.kind === 'prop')).toHaveLength(2)
    const store = createEditorStore(); store.getState().loadDocumentBaseline(copy)
    store.getState().setSelection({ kind: 'prop', ids: [copied.id] })
    expect(store.getState().selection?.ids).toEqual([copied.id])
    expect(store.getState().executeTransaction({ commands: [{ type: 'DeleteRoom', deckId, roomId: copied.roomId! }] }).status).toBe('ready')
    expect(store.getState().document!.props).toHaveLength(1)
    store.getState().undo(); expect(normalizedDocumentJson(store.getState().document!)).toBe(normalizedDocumentJson(copy))
  })
  it('duplicates an individual pinned prop detached from the original room and searches past a collision', () => {
    const base = fixture(), source = execute(base, create(base)), prop = source.props![0]
    const copy = execute(source, { type: 'DuplicateObjects', deckId: prop.deckId, idPrefix: id('copy'), entities: [{ kind: 'prop', id: prop.id }] })
    expect(copy.props).toHaveLength(2)
    expect(copy.props![1].roomId).toBeUndefined()
    expect(copy.props![0]).toEqual(prop)
    expect(propPosition(copy, copy.props![1])).not.toEqual(propPosition(source, prop))
  })
  it('rejects collisions, room shrink and own/parent/layer locks atomically and supports unlock', () => {
    const base = fixture(), source = execute(base, create(base)), prop = source.props![0], deckId = prop.deckId
    const collision = create(source) as Extract<EditorCommand, { type: 'CreateProp' }>
    for (const command of [
      { ...collision, prop: { ...collision.prop, id: id('collision') } },
      { type: 'ResizeRoom', deckId, roomId: id('room'), geometry: { kind: 'rect', x: 4*U, y: 4*U, width: U, height: U } },
    ] as EditorCommand[]) expect(prepareEditorTransaction(source, { commands: [command] })).toMatchObject({ status: 'rejected', candidate: source })
    const locked = execute(source, { type: 'SetPropLocked', deckId, propId: prop.id, locked: true })
    for (const command of [
      { type: 'MoveProp', deckId, propId: prop.id, delta: { x: 128, y: 0 } },
      { type: 'MoveRoom', deckId, roomId: id('room'), delta: { x: U, y: 0 } },
      { type: 'DeleteRoom', deckId, roomId: id('room') },
      { type: 'DuplicateObjects', deckId, idPrefix: id('copy'), entities: [{ kind: 'room', id: id('room') }] },
    ] as EditorCommand[]) expect(prepareEditorTransaction(locked, { commands: [command] })).toMatchObject({ status: 'rejected', candidate: locked })
    expect(execute(locked, { type: 'SetPropLocked', deckId, propId: prop.id, locked: false }).props![0].locked).toBe(false)
    const layerLocked = execute(source, { type: 'UpdateLayer', deckId, layerId: prop.layerId, patch: { locked: true } })
    expect(prepareEditorTransaction(layerLocked, { commands: [{ type: 'SetPropLocked', deckId, propId: prop.id, locked: false }] }).status).toBe('rejected')
  })
  it('keeps new doors, free room walls and buffered corridors clear', () => {
    const base = fixture(), source = execute(base, { type: 'CreateProp', deckId: base.decks[0].id, prop: {
      id: id('approach'), templateId: 'chair', name: 'Chair', roomId: id('room'), position: { x: 4*U, y: 384 }, width: 384, height: 384, rotation: 0, visibility: 'player',
    } })
    expect(prepareEditorTransaction(source, { commands: [{ type: 'CreateDoor', deckId: source.decks[0].id, roomId: id('room'), doorId: id('door'), side: 'north', offset: .5, semantic: 'standard' }] }).status).toBe('rejected')
    const wall = create(base, false) as Extract<EditorCommand, { type: 'CreateProp' }>
    expect(prepareEditorTransaction(base, { commands: [{ ...wall, prop: { ...wall.prop, position: { x: 4*U, y: 6*U } } }] }).status).toBe('rejected')
    const routing = createDirectRerouteFixture(), route = routing.decks[0].routes[0]
    const a = route.path.points[0].position, b = route.path.points[route.path.points.length - 1].position
    expect(prepareEditorTransaction(routing, { commands: [{ type: 'CreateProp', deckId: routing.decks[0].id, prop: { ...wall.prop, position: { x: (a.x+b.x)/2, y: (a.y+b.y)/2 }, width: 128, height: 128 } }] }).status).toBe('rejected')
  })
  it('rejects corrupt v3 records while preserving raw map and earlier envelopes', () => {
    const base = fixture(), source = execute(base, create(base)), saved = JSON.parse(serializeEditorProject(source)), prop = saved.props[0]
    const records = [{ ...prop, id: source.id }, { ...prop, templateId: '__proto__' }, { ...prop, extra: true },
      { ...prop, roomId: 'missing' }, { ...prop, layerId: source.decks[0].layers.find(layer => layer.role === 'labels')!.id },
      { ...prop, rotation: 360 }, { ...prop, position: { x: 999999, y: 999999 } }, { ...prop, width: Number.MAX_SAFE_INTEGER }]
    for (const record of records) expect(parseEditorProjectJson(JSON.stringify({ ...saved, props: [record] })).ok).toBe(false)
    expect(parseEditorProjectJson(JSON.stringify({ ...saved, props: [prop, prop] })).ok).toBe(false)
    expect(parseEditorProjectJson(serializeEditorProject(base)).ok).toBe(true)
    const note = normalizeEditorDocument({ ...base, annotations: [{ id: id('note'), deckId: base.decks[0].id, layerId: base.decks[0].layers.find(layer => layer.role === 'labels')!.id, text: 'Метка', position: { x: U, y: U }, width: U, fontSize: 256, visibility: 'player' }] })
    const text = serializeEditorProject(note)
    expect(JSON.parse(text).schemaVersion).toBe(1)
    const parsed = parseEditorProjectJson(text); expect(parsed.ok).toBe(true)
    if (parsed.ok) expect(serializeEditorProject(parsed.document)).toBe(text)
  })
  it('handles concave/multiple geometry contact without treating its convex hull as occupied', () => {
    const shape = { polygons: [{ outer: [{x:0,y:0},{x:8*U,y:0},{x:8*U,y:2*U},{x:2*U,y:2*U},{x:2*U,y:8*U},{x:0,y:8*U}] }] }
    expect(propContactsGeometry(rectangleHullGeometry(4*U,4*U,U,U), shape)).toBe(false)
    expect(propContactsGeometry(rectangleHullGeometry(U,U,U,U), shape)).toBe(true)
    const base = fixture(), source = execute(base, create(base))
    expect(() => validateEditorPropPlacements(source, source.decks[0].id)).not.toThrow()
  })
  it('enforces the same aggregate placement limit on edits, Save and Open', () => {
    const base = createBlankCanonicalDocument('budget'), deck = base.decks[0]
    const layerId = deck.layers.find(layer => layer.role === 'props')!.id
    const props = Array.from({ length: 717 }, (_, index) => ({ id: id(`prop-${index}`), deckId: deck.id, layerId,
      templateId: 'chair', name: 'Chair', position: { x: U + (index % 40)*64, y: U + Math.floor(index / 40)*64 },
      width: 32, height: 32, rotation: 0, visibility: 'player' as const }))
    const unsafe = normalizeEditorDocument({ ...base, props })
    expect(() => serializeEditorProject(unsafe)).toThrow(/batch exceeds/)
    const empty = JSON.parse(serializeEditorProject(base))
    expect(parseEditorProjectJson(JSON.stringify({ format: 'sci-fi-map-editor-project', schemaVersion: 3, map: empty, annotations: [], roomNotes: [], props })).ok).toBe(false)
    const source = normalizeEditorDocument({ ...base, props: props.slice(0, -1) })
    expect(prepareEditorTransaction(source, { commands: [{ type: 'CreateProp', deckId: deck.id, prop: props[props.length - 1] }] })).toMatchObject({ status: 'rejected', candidate: source })
  })
})
