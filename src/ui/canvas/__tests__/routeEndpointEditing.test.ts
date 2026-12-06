import { describe, expect, it } from 'vitest'
import { createMapDocumentV2, normalizedDocumentJson, stableId } from '../../../domain'
import { createEditorStore } from '../../../store/editorStore'
import { createDirectRerouteFixture } from '../../../testing/canonicalRoutingFixtures'
import { reconnectRouteEndpointToRoom } from '../routeEndpointEditing'

const id = stableId
function fixture() {
  const source = createDirectRerouteFixture()
  return createMapDocumentV2({ ...source, decks: source.decks.map(deck => ({ ...deck, rooms: [...deck.rooms, {
    id: 'new-room', name: 'New room', type: 'storage', ports: [],
    geometry: { kind: 'rect', x: 6144, y: 4096, width: 1024, height: 1024 },
  }] })) })
}

describe('endpoint reconnect authoring transaction', () => {
  it('reuses an existing wall port without creating another doorway', () => {
    const document = fixture(), deck = document.decks[0], route = deck.routes[0]
    const transaction = reconnectRouteEndpointToRoom(deck, route, 'end', id('room-right'), 'west', id('unused-door'))
    expect(transaction.commands).toEqual([{ type: 'AttachRouteEndpoint', deckId: deck.id, routeId: route.id,
      endpoint: 'end', anchor: route.endAnchor }])
  })
  it('preserves the current secure doorway when another midpoint port precedes it', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(fixture())
    expect(store.getState().executeTransaction({ commands: [
      { type: 'CreateDoor', deckId: id('deck-main'), roomId: id('room-right'), doorId: id('secure-door'),
        side: 'west', offset: 0.5, semantic: 'secure' },
      { type: 'AttachRouteEndpoint', deckId: id('deck-main'), routeId: id('route-direct'), endpoint: 'end',
        anchor: { kind: 'door', roomId: id('room-right'), doorId: id('secure-door') } },
    ] }).status).toBe('ready')
    const document = store.getState().document!, deck = document.decks[0], route = deck.routes[0]
    const before = normalizedDocumentJson(document)
    const transaction = reconnectRouteEndpointToRoom(deck, route, 'end', id('room-right'), 'west', id('unused-door'))
    expect(transaction.commands).toEqual([{ type: 'AttachRouteEndpoint', deckId: deck.id, routeId: route.id,
      endpoint: 'end', anchor: { kind: 'door', roomId: 'room-right', doorId: 'secure-door' } }])
    expect(store.getState().executeTransaction(transaction).status).toBe('noop')
    expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    expect(store.getState().document!.decks[0].doors.find(door => door.id === 'secure-door')?.routeIds).toContain(route.id)
  })
  it('creates a doorway and reconnects atomically with Undo/Redo and intact old doorway', () => {
    const document = fixture(), deck = document.decks[0], route = deck.routes[0]
    const original = normalizedDocumentJson(document)
    const store = createEditorStore()
    store.getState().bootstrapDocument(document)
    const transaction = reconnectRouteEndpointToRoom(deck, route, 'end', id('new-room'), 'west', id('new-door'))
    expect(transaction.commands.map(command => command.type)).toEqual(['CreateDoor', 'AttachRouteEndpoint'])
    expect(normalizedDocumentJson(document)).toBe(original)
    const result = store.getState().executeTransaction(transaction)
    expect(result.status, result.status === 'rejected' ? result.message : '').toBe('ready')
    const next = store.getState().document!.decks[0]
    expect(next.routes[0].endAnchor).toEqual({ kind: 'door', roomId: 'new-room', doorId: 'new-door' })
    expect(next.doors.find(door => door.id === 'new-door')?.routeIds).toContain(route.id)
    expect(next.rooms.find(room => room.id === 'room-right')?.ports[0].routeIds).not.toContain(route.id)
    expect(next.rooms.find(room => room.id === 'room-right')?.ports[0]).toBeDefined()
    const saved = normalizedDocumentJson(store.getState().document!)
    expect(store.getState().history).toHaveLength(1)
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(original)
    expect(store.getState().redo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(saved)
  })
  it('leaves no orphan doorway when the route rejects the reconnection', () => {
    const source = fixture()
    const document = createMapDocumentV2({ ...source, locks: [{ id: 'route-lock', scope: 'connections',
      target: { kind: 'entity', deckId: 'deck-main', entityKind: 'route', entityId: 'route-direct' } }] })
    const deck = document.decks[0], route = deck.routes[0]
    const store = createEditorStore()
    store.getState().bootstrapDocument(document)
    expect(store.getState().executeTransaction(reconnectRouteEndpointToRoom(deck, route, 'end', id('new-room'), 'west', id('new-door'))).status).toBe('rejected')
    expect(normalizedDocumentJson(store.getState().document!)).toBe(normalizedDocumentJson(document))
    expect(store.getState().history).toHaveLength(0)
  })
})
