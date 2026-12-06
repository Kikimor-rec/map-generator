import { describe, expect, it } from 'vitest'
import { createMapDocumentV2, normalizedDocumentJson, stableId } from '../../../domain'
import { createEditorStore } from '../../../store/editorStore'
import { createPropGestureAdapter } from '../propGesture'

const U = 1024
function setup() {
  const document = createMapDocumentV2({ id: 'map', archetype: 'station', provenance: { source: 'test', sourceVersion: '1', stages: [] }, decks: [{
    id: 'deck', name: 'Deck', level: 0, facilityEnvelope: { id: 'hull', archetype: 'station', geometry: { polygons: [{ outer: [{ x: 0, y: 0 }, { x: 12 * U, y: 0 }, { x: 12 * U, y: 12 * U }, { x: 0, y: 12 * U }], holes: [] }] } },
    rooms: [], doors: [], routes: [], junctions: [], layers: [{ id: 'props', role: 'props', name: 'Props', visible: true, locked: false, opacity: 1, order: 0, elements: [] }],
  }] })
  const store = createEditorStore()
  store.getState().loadDocumentBaseline({ ...document, props: [{ id: stableId('prop'), deckId: stableId('deck'), layerId: stableId('props'), templateId: 'chair', name: 'Chair', position: { x: 4 * U, y: 4 * U }, width: U, height: U, rotation: 0, visibility: 'player', locked: false }] })
  store.getState().setSelection({ kind: 'prop', ids: [stableId('prop')] })
  return { store, gesture: createPropGestureAdapter(store) }
}
const begin = (gesture: ReturnType<typeof createPropGestureAdapter>) => gesture.begin(stableId('deck'), stableId('prop'))

describe('prop gesture adapter', () => {
  it('commits one MoveObjects history entry and supports undo/redo', () => {
    const { store, gesture } = setup(); const before = normalizedDocumentJson(store.getState().document!)
    expect(begin(gesture)).not.toBeNull(); expect(gesture.update({ x: U, y: 0 })?.status).toBe('ready'); expect(gesture.commit()?.status).toBe('ready')
    expect(store.getState().history).toHaveLength(1); expect(store.getState().document!.props![0].position.x).toBe(5 * U)
    expect(store.getState().undo()).toBe(true); expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    expect(store.getState().redo()).toBe(true); expect(store.getState().document!.props![0].position.x).toBe(5 * U)
  })
  it.each(['invalid-final', 'zero'])('does not commit an older preview after %s', mode => {
    const { store, gesture } = setup(); const before = normalizedDocumentJson(store.getState().document!)
    begin(gesture); gesture.update({ x: U, y: 0 }); if (mode === 'invalid-final') gesture.update({ x: 20 * U, y: 0 }); else gesture.update({ x: 0, y: 0 })
    expect(gesture.commit()).toBeNull(); expect(store.getState().preview).toBeNull(); expect(store.getState().history).toHaveLength(0); expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
  })
  it('restores the exact foreign diagnostic identity on cancel', () => {
    const { store, gesture } = setup(); const foreign = [{ code: 'invalid-geometry' as const, message: 'Foreign' }]
    store.setState({ diagnostics: foreign }); begin(gesture); gesture.update({ x: U, y: 0 }); expect(store.getState().diagnostics).toBe(foreign)
    expect(gesture.cancel()).toBe(true); expect(store.getState().diagnostics).toBe(foreign); expect(store.getState().preview).toBeNull()
  })
  it('never changes foreign preview or diagnostics and cancels stale selection', () => {
    const { store, gesture } = setup(); const foreign = [{ code: 'invalid-geometry' as const, message: 'Foreign' }]
    store.setState({ diagnostics: foreign }); begin(gesture); store.setState({ diagnostics: foreign })
    expect(gesture.update({ x: U, y: 0 })?.status).toBe('ready'); const replacement = [{ code: 'invalid-geometry' as const, message: 'Replacement' }]; store.setState({ diagnostics: replacement })
    expect(gesture.commit()).toMatchObject({ status: 'rejected', code: 'stale-preview' }); expect(store.getState().diagnostics).toBe(replacement)
    const stale = setup(); begin(stale.gesture); stale.store.getState().setSelection({ kind: 'prop', ids: [stableId('prop')] }); const selection = stale.store.getState().selection
    expect(stale.gesture.update({ x: U, y: 0 })).toMatchObject({ status: 'rejected', code: 'stale-preview' }); expect(stale.store.getState().selection).toBe(selection)
    const other = setup(); other.store.getState().beginPreview({ commands: [{ type: 'MoveObjects', deckId: stableId('deck'), roomIds: [], annotationIds: [], propIds: [stableId('prop')], delta: { x: U, y: 0 } }] }); const preview = other.store.getState().preview
    expect(begin(other.gesture)).toBeNull(); expect(other.store.getState().preview).toBe(preview)
  })
})
