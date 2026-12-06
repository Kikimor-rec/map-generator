import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMapDocumentV2, stableId } from '../../../domain'
import { normalizeEditorDocument, type EditorDocument } from '../../../domain/editorDocument'
import { useEditorStore } from '../../../store/editorStore'
import { canonicalMarqueeObjects, canonicalObjectEntries, canonicalObjectViewport, canonicalSelectionBounds, filterCanonicalObjects } from '../canonicalObjects'
import { centerCanonicalSelection } from '../canonicalSelectionActions'
import { createDirectRerouteFixture } from '../../../testing/canonicalRoutingFixtures'

function fixture(): EditorDocument {
  const map = createMapDocumentV2({
    id: 'map', archetype: 'station', provenance: { source: 'test', sourceVersion: '1', stages: [] },
    decks: [{ id: 'deck', name: 'Deck', level: 0,
      facilityEnvelope: { id: 'hull', archetype: 'station', geometry: { polygons: [{
        outer: [{ x: 0, y: 0 }, { x: 8192, y: 0 }, { x: 8192, y: 8192 }, { x: 0, y: 8192 }], holes: [],
      }] } },
      rooms: [{ id: 'room', type: 'operations', name: 'Центр связи', tags: ['crew', 'terminal'],
        geometry: { kind: 'rect', x: 1024, y: 2048, width: 2048, height: 2048 },
        ports: [{ id: 'port', side: 'east', offset: 0.5, mode: 'fixed', routeIds: ['route'], doorId: 'door' }],
      }],
      doors: [{ id: 'door', roomId: 'room', portId: 'port', semantic: 'secure hatch', routeIds: ['route'], pressureBoundary: false, exterior: false }],
      routes: [{ id: 'route', kind: 'service', layerId: 'routes', width: 512, clearance: 0,
        startAnchor: { kind: 'door', roomId: 'room', doorId: 'door' }, endAnchor: { kind: 'junction', junctionId: 'junction' },
        path: { kind: 'orthogonal', points: [{ id: 'p1', position: { x: 3072, y: 3072 }, locked: false },
          { id: 'p2', position: { x: 5120, y: 3072 }, locked: false }], segmentIds: ['segment'] }, linkedRouteIds: [],
      }],
      junctions: [{ id: 'junction', kind: 'T', position: { x: 5120, y: 3072 }, routeIds: ['route'] }],
      layers: [
        { id: 'rooms', name: 'Rooms', role: 'rooms', visible: true, locked: false, opacity: 1, order: 0,
          elements: [{ kind: 'room', id: 'room' }, { kind: 'port', id: 'port' }] },
        { id: 'routes', name: 'Routes', role: 'routes', visible: false, locked: true, opacity: 1, order: 1,
          elements: [{ kind: 'route', id: 'route' }, { kind: 'door', id: 'door' }, { kind: 'junction', id: 'junction' }] },
        { id: 'labels', name: 'Метки', role: 'labels', visible: true, locked: false, opacity: 1, order: 2, elements: [] },
      ],
    }],
  })
  return normalizeEditorDocument({ ...map, annotations: [{ id: stableId('note'), deckId: stableId('deck'), layerId: stableId('labels'),
    text: 'Терминал\nсекретный код', position: { x: 0, y: 1024 }, width: 2048, fontSize: 256, visibility: 'gm', roomId: stableId('room') }] })
}
afterEach(() => vi.unstubAllGlobals())

describe('canonical object inventory and navigation', () => {
  it('lists actual active-deck objects with stable room numbering and scoped notes', () => {
    const document = fixture()
    const entries = canonicalObjectEntries(document, 'deck')
    expect(entries.map(entry => entry.kind)).toEqual(['room', 'corridor', 'door', 'junction', 'annotation'])
    expect(entries[0].title).toBe('01 · Центр связи')
    expect(canonicalObjectEntries(document, 'missing')).toEqual([])
    const other = { ...document, annotations: [...document.annotations!, { ...document.annotations![0], id: stableId('other-note'), deckId: stableId('other-deck') }] }
    expect(canonicalObjectEntries(other, 'deck')).toHaveLength(5)
  })
  it('searches Cyrillic names, multiple words, tags and the complete note text', () => {
    const entries = canonicalObjectEntries(fixture(), 'deck')
    expect(filterCanonicalObjects(entries, { kind: 'room', query: 'ЦЕНТР terminal' }).map(entry => entry.id)).toEqual(['room'])
    expect(filterCanonicalObjects(entries, { kind: 'annotation', query: 'код СЕКРЕТНЫЙ' }).map(entry => entry.id)).toEqual(['note'])
    expect(filterCanonicalObjects(entries, { query: 'missing' })).toEqual([])
    expect(filterCanonicalObjects(entries, { query: '  \t ' })).toHaveLength(5)
    expect(filterCanonicalObjects(entries, { kind: 'room', query: 'связи' })[0].title).toBe('01 · Центр связи')
  })
  it('describes corridor attachments without presenting them as free endpoints', () => {
    const map = createDirectRerouteFixture({ corridorPointTopology: 'incoming' })
    const entries = canonicalObjectEntries(map, 'deck-main')
    expect(entries.some(entry => entry.detail.includes('Corridor connection'))).toBe(true)
  })
  it('intersects type, ownership, hidden and locked filters including opacity zero', () => {
    const document = fixture()
    const entries = canonicalObjectEntries(document, 'deck')
    expect(filterCanonicalObjects(entries, { hiddenOnly: true, lockedOnly: true }).map(entry => entry.id)).toEqual(['route', 'door', 'junction'])
    expect(filterCanonicalObjects(entries, { layerId: 'labels' }).map(entry => entry.id)).toEqual(['note'])
    expect(filterCanonicalObjects(entries, { kind: 'room', hiddenOnly: true })).toEqual([])
    const zero = { ...document, decks: document.decks.map(deck => ({ ...deck, layers: deck.layers.map(layer => ({ ...layer, visible: true, opacity: 0 })) })) }
    expect(filterCanonicalObjects(canonicalObjectEntries(zero, 'deck'), { hiddenOnly: true })).toHaveLength(5)
  })
  it('reflects explicit document locks and pinned-room protection without hiding objects', () => {
    const document = fixture()
    const locked = normalizeEditorDocument({ ...document, locks: [{ id: stableId('lock'), scope: 'geometry', reason: 'test',
      target: { kind: 'entity', deckId: stableId('deck'), entityKind: 'room', entityId: stableId('room') } }] })
    const entries = canonicalObjectEntries(locked, 'deck')
    expect(entries.find(entry => entry.id === 'note')).toMatchObject({ locked: true, hidden: false })
    const allLocked = { ...document, locks: [{ id: stableId('lock'), scope: 'content' as const, reason: 'test', target: { kind: 'document' as const } }] }
    expect(canonicalObjectEntries(allLocked, 'deck').every(entry => entry.locked)).toBe(true)
  })
  it('uses rendered coordinate bounds for rooms, route width, wall doors, junctions and pinned text', () => {
    const entries = canonicalObjectEntries(fixture(), 'deck')
    expect(entries[0].bounds).toEqual({ x: 40, y: 80, width: 80, height: 80 })
    expect(entries[1].bounds).toEqual({ x: 110, y: 110, width: 100, height: 20 })
    expect(entries[2].bounds).toEqual({ x: 100, y: 100, width: 40, height: 40 })
    expect(entries[3].bounds).toEqual({ x: 170, y: 90, width: 60, height: 60 })
    expect(entries[4].bounds).toEqual({ x: 40, y: 120, width: 80, height: 47.5 })
    const polygon = fixture()
    const polyDocument = { ...polygon, decks: polygon.decks.map(deck => ({ ...deck, rooms: deck.rooms.map(room => ({ ...room,
      geometry: { kind: 'polygon' as const, geometry: { polygons: [{ outer: [{ x: 1024, y: 2048 }, { x: 3072, y: 2048 }, { x: 3072, y: 4096 }], holes: [] }] } },
    })) })) }
    expect(canonicalObjectEntries(polyDocument, 'deck')[0].bounds).toEqual(entries[0].bounds)
  })
  it('centers all selection types, supports route aliases and rejects stale or invalid bounds', () => {
    const entries = canonicalObjectEntries(fixture(), 'deck')
    for (const entry of entries) {
      const bounds = canonicalSelectionBounds(entries, { kind: entry.kind, ids: [entry.id] })!
      const view = canonicalObjectViewport(bounds, { x: 0, y: 0, zoom: 0.5 }, { width: 800, height: 600 })!
      expect(view.zoom).toBe(0.5)
      expect((bounds.x + bounds.width / 2) * view.zoom + view.x).toBe(400)
      expect((bounds.y + bounds.height / 2) * view.zoom + view.y).toBe(300)
    }
    expect(canonicalSelectionBounds(entries, { kind: 'route', ids: [stableId('route')] })).toEqual(entries[1].bounds)
    expect(canonicalSelectionBounds(entries, { kind: 'room', ids: [stableId('door')] })).toBeNull()
    expect(canonicalSelectionBounds(entries, null)).toBeNull()
    expect(canonicalObjectViewport(null, { x: 0, y: 0, zoom: 1 }, { width: 800, height: 600 })).toBeNull()
    expect(canonicalObjectViewport({ x: NaN, y: 0, width: 1, height: 1 }, { x: 0, y: 0, zoom: 1 }, { width: 800, height: 600 })).toBeNull()
    expect(canonicalObjectViewport(entries[0].bounds, { x: 0, y: 0, zoom: 1 }, { width: 0, height: 600 })).toBeNull()
    const fit = canonicalObjectViewport({ x: 0, y: 0, width: 1000, height: 200 }, { x: 0, y: 0, zoom: 1 }, { width: 800, height: 600 }, true)!
    expect(fit.zoom).toBeCloseTo(0.72)
  })
  it('actual navigation of hidden objects preserves canonical JSON, visibility, dirty state and history', () => {
    const document = fixture()
    useEditorStore.getState().loadDocumentBaseline(document)
    useEditorStore.getState().setSelection({ kind: 'door', ids: [stableId('door')] })
    const before = useEditorStore.getState()
    vi.stubGlobal('document', { querySelector: () => ({ getBoundingClientRect: () => ({ width: 800, height: 600 }) }) })
    expect(centerCanonicalSelection(true)).toBe(true)
    const after = useEditorStore.getState()
    expect(after.document).toBe(before.document)
    expect(after.savedDocumentJson).toBe(before.savedDocumentJson)
    expect(after.isDirty).toBe(false)
    expect(after.history).toBe(before.history)
    expect(after.viewport).toEqual({ x: 160, y: 60, zoom: 2 })
    useEditorStore.getState().setSelection({ kind: 'door', ids: [stableId('missing')] })
    expect(centerCanonicalSelection()).toBe(false)
    expect(useEditorStore.getState().viewport).toBe(after.viewport)
    useEditorStore.getState().setActiveDeckId(stableId('missing-deck'))
    expect(centerCanonicalSelection()).toBe(false)
    const store = useEditorStore.getState()
    store.setActiveDeckId(stableId('deck'))
    store.setSelection({ kind: 'annotation', ids: [stableId('note')] })
    expect(store.beginPreview({ commands: [{ type: 'MoveAnnotation', deckId: stableId('deck'), annotationId: stableId('note'), delta: { x: 1024, y: 0 } }] }).status).not.toBe('rejected')
    expect(centerCanonicalSelection()).toBe(false)
    store.cancelPreview()

  })
})


describe('mixed navigation and marquee', () => {
  it('focuses the union of different kinds and ignores stale IDs', () => {
    const entries = canonicalObjectEntries(fixture(), 'deck')
    const bounds = canonicalSelectionBounds(entries, { kind: 'mixed', ids: [stableId('room'), stableId('note'), stableId('stale')] })
    expect(bounds).toEqual({ x: 40, y: 80, width: 80, height: 87.5 })
  })
  it('selects visible rooms and multiline pins while excluding hidden routes, doors and junctions', () => {
    const selected = canonicalMarqueeObjects(fixture(), 'deck', { x: 0, y: 0, width: 300, height: 300 })
    expect(selected.map(value => value.kind)).toEqual(['room', 'annotation'])
  })
  it('detects corridor crossings with both endpoints outside the rectangle', () => {
    const map = createDirectRerouteFixture()
    const hit = canonicalMarqueeObjects(map, 'deck-main', { x: 150, y: 95, width: 10, height: 10 })
    expect(hit.map(value => value.id)).toContain('route-direct')
  })
})
