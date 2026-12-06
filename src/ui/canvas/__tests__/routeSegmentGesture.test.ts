import { describe, expect, it, vi } from 'vitest'
import { normalizedDocumentJson, stableId } from '../../../domain'
import { createEditorStore } from '../../../store/editorStore'
import { createDirectRerouteFixture } from '../../../testing/canonicalRoutingFixtures'
import { createRouteSegmentGestureAdapter } from '../routeSegmentGesture'

const path = [
  { x: 2048, y: 2560 }, { x: 3072, y: 2560 }, { x: 3072, y: 3072 },
  { x: 5120, y: 3072 }, { x: 5120, y: 2560 }, { x: 6144, y: 2560 },
]
const target = { deckId: stableId('deck-main'), routeId: stableId('route-direct'), segmentIndex: 2 }
function setup() {
  const store = createEditorStore()
  store.getState().bootstrapDocument(createDirectRerouteFixture())
  const prepared = store.getState().executeTransaction({ commands: [{ type: 'UpdateRoutePath', ...target, points: path }] })
  expect(prepared.status).toBe('ready')
  store.getState().loadDocumentBaseline(store.getState().document!)
  return { store, gesture: createRouteSegmentGestureAdapter(store) }
}

describe('canonical route segment gesture', () => {
  it('previews from the original segment, snaps the offset, and commits one undoable edit', () => {
    const { store, gesture } = setup()
    const original = normalizedDocumentJson(store.getState().document!)
    expect(gesture.begin(target)?.axis).toBe('y')
    expect(gesture.update(600)?.status).toBe('ready')
    const preview = store.getState().preview
    expect(preview?.candidate.decks[0].routes[0].path.points[2].position.y).toBe(4096)
    expect(gesture.update(700)?.status).toBe('noop')
    expect(store.getState().preview).toBe(preview)
    expect(gesture.update(1700)?.status).toBe('ready')
    expect(normalizedDocumentJson(store.getState().document!)).toBe(original)
    expect(store.getState().history).toHaveLength(0)
    expect(gesture.commit()?.status).toBe('ready')
    expect(store.getState().document!.decks[0].routes[0].path.points[2].position.y).toBe(5120)
    expect(store.getState().history).toHaveLength(1)
    const changed = normalizedDocumentJson(store.getState().document!)
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(original)
    expect(store.getState().redo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(changed)
    expect(gesture.commit()).toBeNull()
  })

  it('cancels or returns to the origin without touching anchors or history', () => {
    const { store, gesture } = setup()
    const original = normalizedDocumentJson(store.getState().document!)
    gesture.begin(target)
    gesture.update(1024)
    expect(gesture.update(0)?.status).toBe('noop')
    expect(store.getState().preview).toBeNull()
    expect(gesture.commit()).toBeNull()
    gesture.begin(target)
    gesture.update(1024)
    gesture.cancel()
    expect(store.getState().preview).toBeNull()
    expect(normalizedDocumentJson(store.getState().document!)).toBe(original)
    expect(store.getState().history).toHaveLength(0)
  })

  it('does not commit the last valid preview when the final drag collapses a segment', () => {
    const { store, gesture } = setup()
    gesture.begin(target)
    gesture.update(1024)
    expect(gesture.update(-512, 1)?.status).toBe('rejected')
    expect(store.getState().preview).toBeNull()
    expect(gesture.commit()).toBeNull()
    expect(store.getState().history).toHaveLength(0)
  })

  it('preserves another operation preview and diagnostics when a gesture becomes stale', () => {
    const { store, gesture } = setup()
    gesture.begin(target)
    gesture.update(1024)
    store.getState().beginPreview({ commands: [{ type: 'UpdateRoomDetails', deckId: target.deckId,
      roomId: stableId('room-left'), name: 'New name', roomType: 'operations' }] })
    const foreign = store.getState().preview
    expect(foreign).not.toBeNull()
    expect(gesture.update(2048)?.status).toBe('rejected')
    expect(gesture.getActiveGesture()).toBeNull()
    gesture.cancel()
    expect(gesture.commit()).toBeNull()
    expect(store.getState().preview).toBe(foreign)
  })

  it('rejects a stale document and refuses endpoint segment handles', () => {
    const { store, gesture } = setup()
    expect(gesture.begin({ ...target, segmentIndex: 0 })).toBeNull()
    expect(gesture.begin({ ...target, segmentIndex: 4 })).toBeNull()
    gesture.begin(target)
    gesture.update(1024)
    store.getState().undo()
    store.getState().loadDocumentBaseline(createDirectRerouteFixture())
    expect(gesture.update(2048)?.status).toBe('rejected')
    expect(store.getState().preview).toBeNull()
    expect(gesture.commit()).toBeNull()
  })

  it('retains a rejected final placement diagnostic after mouseup', () => {
    const { store, gesture } = setup()
    const beginPreview = vi.fn(store.getState().beginPreview)
    store.setState({ beginPreview })
    gesture.begin(target)
    expect(gesture.update(100000)?.status).toBe('rejected')
    expect(store.getState().diagnostics).not.toHaveLength(0)
    gesture.commit()
    expect(store.getState().diagnostics).not.toHaveLength(0)
    expect(store.getState().history).toHaveLength(0)
  })
})
