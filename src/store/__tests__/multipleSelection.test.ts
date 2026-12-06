import { describe, expect, it } from 'vitest'
import { createMapDocumentV2, normalizedDocumentJson, prepareEditorTransaction, stableId, type EditorCommand } from '../../domain'
import { annotationPosition, normalizeEditorDocument } from '../../domain/editorDocument'
import { createDirectRerouteFixture } from '../../testing/canonicalRoutingFixtures'
import { createEditorStore, useEditorStore } from '../editorStore'
import { objectsSelection, selectionContains, selectionMoveCommand, selectionObjects, toggleObjectSelection } from '../editorSelection'
import { deleteCanonicalSelection } from '../../ui/canvas/canonicalSelectionActions'

const id = stableId
const deckId = id('deck-main')
function fixture(adjacent = false) {
  const map = createDirectRerouteFixture()
  const deck = map.decks[0]
  const document = createMapDocumentV2({ ...map, decks: [{ ...deck,
    rooms: adjacent ? deck.rooms.map((room, index) => ({ ...room, ports: [], geometry: { kind: 'rect' as const, x: 1024 + index * 1024, y: 1024, width: 1024, height: 1024 } })) : deck.rooms,
    routes: adjacent ? [] : deck.routes,
    layers: [{ ...deck.layers[0], elements: adjacent ? [] : deck.layers[0].elements },
      { id: id('labels'), role: 'labels', name: 'Labels', order: 2, visible: true, locked: false, opacity: 1, elements: [] }],
  }] })
  return normalizeEditorDocument({ ...document, annotations: [
    { id: id('pin'), deckId, layerId: id('labels'), roomId: id('room-left'), text: 'Pinned', visibility: 'player', position: { x: 128, y: 128 }, width: 1024, fontSize: 256 },
    { id: id('free-note'), deckId, layerId: id('labels'), text: 'Free', visibility: 'gm', position: { x: 2048, y: 4096 }, width: 1024, fontSize: 256 },
  ] })
}
function command(roomIds = ['room-left', 'room-right'], annotationIds = ['pin', 'free-note'], x = 0, y = 512): EditorCommand {
  return { type: 'MoveObjects', deckId, roomIds: roomIds.map(id), annotationIds: annotationIds.map(id), delta: { x, y } }
}

describe('atomic multiple-object movement', () => {
  it('moves into another selected room vacated position and checks final geometry', () => {
    const base = fixture(true)
    const result = prepareEditorTransaction(base, { commands: [command(undefined, undefined, 1024, 0)] })
    expect(result.status).toBe('ready')
    if (result.status !== 'ready') return
    expect(result.candidate.decks[0].rooms.map(room => room.geometry)).toEqual([
      { kind: 'rect', x: 2048, y: 1024, width: 1024, height: 1024 },
      { kind: 'rect', x: 3072, y: 1024, width: 1024, height: 1024 },
    ])
    expect(base.decks[0].rooms[0].geometry).toMatchObject({ x: 1024 })
  })
  it('reconciles both connected terminals and keeps IDs and unselected route unchanged', () => {
    const base = fixture()
    const result = prepareEditorTransaction(base, { commands: [command()] })
    expect(result.status).toBe('ready')
    if (result.status !== 'ready') return
    const route = result.candidate.decks[0].routes[0]
    expect(route.id).toBe(base.decks[0].routes[0].id)
    expect(route.startAnchor).toEqual(base.decks[0].routes[0].startAnchor)
    expect(route.endAnchor).toEqual(base.decks[0].routes[0].endAnchor)
    expect(route.path.points.map(point => point.position)).toEqual([{ x: 2048, y: 3072 }, { x: 6144, y: 3072 }])
    expect(result.candidate.decks[0].routes[1]).toEqual(base.decks[0].routes[1])
    expect(result.candidate.annotations![0].position).toEqual(base.annotations![0].position)
    expect(annotationPosition(result.candidate, result.candidate.annotations![0])).toEqual({ x: 1152, y: 2176 })
    expect(result.candidate.annotations![1].position).toEqual({ x: 2048, y: 4608 })
  })
  it('moves a pinned label alone by its offset and a selected room with an unselected pin', () => {
    const base = fixture()
    const noteOnly = prepareEditorTransaction(base, { commands: [command([], ['pin'])] })
    expect(noteOnly.candidate?.annotations![0].position).toEqual({ x: 128, y: 640 })
    const roomOnly = prepareEditorTransaction(base, { commands: [command(['room-left'], [])] })
    expect(roomOnly.status).toBe('ready')
    expect(roomOnly.candidate?.annotations![0].position).toEqual({ x: 128, y: 128 })
  })
  it.each(['room', 'pin-layer', 'route', 'document'])('rejects %s locks without partial mutation', target => {
    const base = fixture()
    const locked = normalizeEditorDocument(target === 'pin-layer' ? { ...base, decks: [{ ...base.decks[0], layers: base.decks[0].layers.map(layer => layer.id === 'labels' ? { ...layer, locked: true } : layer) }] }
      : { ...base, locks: [{ id: id('lock'), scope: target === 'route' ? 'routes' : 'geometry', target: target === 'document' ? { kind: 'document' } : { kind: 'entity', deckId, entityKind: target === 'room' ? 'room' : 'route', entityId: id(target === 'room' ? 'room-right' : 'route-direct') } }] })
    const before = normalizedDocumentJson(locked)
    const result = prepareEditorTransaction(locked, { commands: [command()] })
    expect(result.status).toBe('rejected')
    expect(result.candidate).toBe(locked)
    expect(normalizedDocumentJson(locked)).toBe(before)
  })
  it('rejects locked endpoints, unsafe coordinates, missing members and hull collisions atomically', () => {
    const locked = createDirectRerouteFixture({ attachedLockedEndpoint: true })
    expect(prepareEditorTransaction(locked, { commands: [command(undefined, [])] })).toMatchObject({ status: 'rejected', code: 'path-point-locked', candidate: locked })
    const base = fixture()
    for (const move of [command(undefined, undefined, Number.MAX_SAFE_INTEGER, 0), command(['missing']), command(undefined, undefined, 8192, 0)]) {
      expect(prepareEditorTransaction(base, { commands: [move] })).toMatchObject({ status: 'rejected', candidate: base })
    }
  })
  it('rejects collision with an unselected room, but moves linked and independent corridors in a mixed selection', () => {
    const base = fixture(true)
    expect(prepareEditorTransaction(base, { commands: [command(['room-left'], [], 1024, 0)] })).toMatchObject({ status: 'rejected', candidate: base })
    const linked = fixture()
    const selection = objectsSelection([{ kind: 'room', id: id('room-left') }, { kind: 'corridor', id: id('route-direct') }])
    expect(prepareEditorTransaction(linked, { commands: [selectionMoveCommand(linked, deckId, selection, { x: 0, y: 512 })] }).status).toBe('ready')
    const standalone = objectsSelection([{ kind: 'room', id: id('room-left') }, { kind: 'corridor', id: id('route-unrelated') }])
    const moved = prepareEditorTransaction(linked, { commands: [selectionMoveCommand(linked, deckId, standalone, { x: 0, y: 512 })] })
    expect(moved.status).toBe('ready')
    if (moved.status === 'ready') expect(moved.candidate.decks[0].routes[1].path.points[0].position.y).toBe(linked.decks[0].routes[1].path.points[0].position.y + 512)
  })
  it('updates both legacy sub-lattice terminals before validating their shared route', () => {
    const map = createDirectRerouteFixture()
    const deck = map.decks[0]
    const scale = (point: { x: number; y: number }) => ({ x: point.x / 512, y: point.y / 512 })
    const tiny = createMapDocumentV2({ ...map, decks: [{ ...deck,
      facilityEnvelope: { ...deck.facilityEnvelope, geometry: { polygons: deck.facilityEnvelope.geometry.polygons.map(polygon => ({ outer: polygon.outer.map(scale), holes: [] })) } },
      rooms: deck.rooms.map(room => ({ ...room, geometry: room.geometry.kind === 'rect' ? { ...room.geometry, x: room.geometry.x / 512, y: room.geometry.y / 512, width: room.geometry.width / 512, height: room.geometry.height / 512 } : room.geometry })),
      routes: deck.routes.map(route => ({ ...route, width: route.width / 512, clearance: route.clearance / 512,
        startAnchor: route.startAnchor.kind === 'free' ? { ...route.startAnchor, position: scale(route.startAnchor.position) } : route.startAnchor,
        endAnchor: route.endAnchor.kind === 'free' ? { ...route.endAnchor, position: scale(route.endAnchor.position) } : route.endAnchor,
        path: { ...route.path, points: route.path.points.map(point => ({ ...point, position: scale(point.position) })) } })),
    }] })
    const result = prepareEditorTransaction(tiny, { commands: [command(undefined, [], 0, 1)] })
    expect(result.status).toBe('ready')
    expect(result.candidate?.decks[0].routes[0].path.points.map(point => point.position)).toEqual([{ x: 4, y: 6 }, { x: 12, y: 6 }])
  })
  it('preserves movement of a single unconnected polygon room and its selected labels', () => {
    const base = fixture(true)
    const polygon = normalizeEditorDocument({ ...base, decks: [{ ...base.decks[0], rooms: base.decks[0].rooms.map((room, index) => index === 0 ? { ...room, geometry: { kind: 'polygon', geometry: { polygons: [{ outer: [{ x: 1024, y: 1024 }, { x: 2048, y: 1024 }, { x: 2048, y: 2048 }, { x: 1024, y: 2048 }], holes: [] }] } } } : room) }] })
    const result = prepareEditorTransaction(polygon, { commands: [command(['room-left'], ['pin', 'free-note'])] })
    expect(result.status).toBe('ready')
    if (result.status !== 'ready') return
    expect(annotationPosition(result.candidate, result.candidate.annotations![0])).toEqual({ x: 1152, y: 1664 })
    expect(result.candidate.annotations![0].position).toEqual({ x: 128, y: 128 })
    expect(result.candidate.annotations![1].position).toEqual({ x: 2048, y: 4608 })
  })
  it('previews and commits as one history entry with exact Undo/Redo', () => {
    const store = createEditorStore(); store.getState().loadDocumentBaseline(fixture())
    const before = normalizedDocumentJson(store.getState().document!)
    expect(store.getState().beginPreview({ commands: [command()] }).status).toBe('ready')
    expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    expect(store.getState().commitPreview().status).toBe('ready')
    const after = normalizedDocumentJson(store.getState().document!)
    expect(store.getState().history).toHaveLength(1)
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    expect(store.getState().redo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(after)
  })
})

describe('canonical mixed selection', () => {
  it('toggles across kinds, deduplicates and restores homogeneous selection', () => {
    const base = fixture()
    const room = { kind: 'room' as const, id: id('room-left') }, note = { kind: 'annotation' as const, id: id('pin') }
    const mixed = toggleObjectSelection(base, deckId, objectsSelection([room]), note)
    expect(mixed).toEqual({ kind: 'mixed', ids: ['room-left', 'pin'] })
    expect(selectionContains(mixed, 'room', 'room-left')).toBe(true)
    expect(selectionObjects(base, 'missing', mixed)).toEqual([])
    expect(objectsSelection([room, room])).toEqual({ kind: 'room', ids: ['room-left'] })
    expect(toggleObjectSelection(base, deckId, mixed, room)).toEqual({ kind: 'annotation', ids: ['pin'] })
    expect(toggleObjectSelection(base, deckId, objectsSelection([room]), room)).toBe(null)
  })
  it('keeps view-only selection out of JSON/history and clears it on deck change', () => {
    const store = createEditorStore(); store.getState().loadDocumentBaseline(fixture())
    const before = normalizedDocumentJson(store.getState().document!)
    store.getState().setSelection({ kind: 'mixed', ids: [id('room-left'), id('pin')] })
    store.getState().setActiveDeckId(id('other'))
    expect(store.getState().selection).toBe(null)
    expect(store.getState().history).toHaveLength(0)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
  })
  it('retains and reconciles surviving mixed members after transactions and undo', () => {
    const store = createEditorStore(); store.getState().loadDocumentBaseline(fixture())
    store.getState().setSelection({ kind: 'mixed', ids: [id('room-left'), id('pin'), id('free-note')] })
    store.getState().executeTransaction({ commands: [{ type: 'DeleteAnnotation', deckId, annotationId: id('free-note') }] })
    expect(store.getState().selection).toEqual({ kind: 'mixed', ids: ['room-left', 'pin'] })
    store.getState().undo()
    expect(store.getState().selection).toEqual({ kind: 'mixed', ids: ['room-left', 'pin'] })
  })
  it('deletes a room, its selected pin and attached route once in a single undoable transaction', () => {
    useEditorStore.getState().loadDocumentBaseline(fixture())
    const before = normalizedDocumentJson(useEditorStore.getState().document!)
    useEditorStore.getState().setSelection({ kind: 'mixed', ids: [id('pin'), id('route-direct'), id('room-left')] })
    deleteCanonicalSelection()
    expect(useEditorStore.getState().history).toHaveLength(1)
    expect(useEditorStore.getState().document!.decks[0].rooms).toHaveLength(1)
    expect(useEditorStore.getState().document!.annotations).toHaveLength(1)
    useEditorStore.getState().undo()
    expect(normalizedDocumentJson(useEditorStore.getState().document!)).toBe(before)
  })
})
