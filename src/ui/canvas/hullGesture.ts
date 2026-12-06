import { supportsRoomPorts } from '../../domain/roomPortGeometry'
import type { StoreApi } from 'zustand/vanilla'
import type { EditorStore, EditorPreview, EditorDiagnostic, EditorStoreResult } from '../../store/editorStore'
import { isEntityEditLocked } from '../../domain/editorLayers'
import { stableId } from '../../domain/mapDocumentV2'
import { offsetHullPoints, type HullTarget } from './hullEditing'
import type { IntPoint, Ring } from '../../geometry/types'
import { roomFootprint } from '../../domain/editorRoomGeometry'

export interface HullGestureTarget extends HullTarget { readonly corners: readonly number[]; readonly roomId?: string; readonly holeIndex?: number }
/** The pointer owns only its own preview and never commits the last valid shape after an invalid release. */
export function createHullGestureAdapter(store: StoreApi<EditorStore>) {
  let active: HullGestureTarget | null = null
  let ring: Ring = []
  let base = store.getState().document
  let ownedPreview: EditorPreview | null = null
  let ownedDiagnostics: readonly EditorDiagnostic[] | null = null
  let expectedPreview = store.getState().preview
  let expectedDiagnostics = store.getState().diagnostics
  const refresh = () => { expectedPreview = store.getState().preview; expectedDiagnostics = store.getState().diagnostics }
  const unchanged = () => { const state = store.getState(); return state.document === base && state.preview === expectedPreview && state.diagnostics === expectedDiagnostics && state.activeDeckId === active?.deckId }
  const clearOwned = () => {
    const state = store.getState()
    if (ownedPreview && state.preview === ownedPreview) {
      const foreignDiagnostics = state.diagnostics !== ownedDiagnostics ? state.diagnostics : null
      state.cancelPreview()
      if (foreignDiagnostics) store.setState({ diagnostics: foreignDiagnostics })
    }
    if (ownedDiagnostics && store.getState().diagnostics === ownedDiagnostics) store.setState({ diagnostics: [] })
    ownedPreview = null; ownedDiagnostics = null; refresh()
  }
  const end = () => { active = null; ring = []; ownedPreview = null; ownedDiagnostics = null }
  return {
    begin(target: HullGestureTarget): boolean {
      if (active || store.getState().preview) return false
      const state = store.getState(), deck = state.document?.decks.find(deck => deck.id === target.deckId)
      const room = target.roomId ? deck?.rooms.find(room => room.id === target.roomId) : undefined
      const polygon = (target.roomId ? room && roomFootprint(room.geometry) : deck?.facilityEnvelope.geometry)?.polygons[target.polygonIndex]
      const source = target.holeIndex === undefined ? polygon?.outer : polygon?.holes?.[target.holeIndex]
      if (!deck || !source || target.roomId && (!room || !supportsRoomPorts(room)) || !target.corners.length || target.corners.some(index => !source[index]) || state.activeDeckId !== target.deckId ||
        isEntityEditLocked(state.document!, deck, room ? 'room' : 'envelope', room?.id ?? deck.facilityEnvelope.id, undefined, room ? ['geometry', 'routes'] : ['geometry', 'hull'])) return false
      active = { ...target, corners: [...target.corners] }; ring = source.map(point => ({ ...point })); base = state.document; refresh()
      return true
    },
    update(delta: IntPoint, snapStep = 1024): EditorStoreResult | null {
      if (!active) return null
      if (!unchanged()) { clearOwned(); end(); return null }
      try {
        if (!Number.isSafeInteger(snapStep) || snapStep <= 0 || !Number.isFinite(delta.x) || !Number.isFinite(delta.y)) throw new TypeError('Invalid hull movement')
        const snapped = { x: Math.round(delta.x / snapStep) * snapStep, y: Math.round(delta.y / snapStep) * snapStep }
        if (!snapped.x && !snapped.y) { clearOwned(); return null }
        const points = offsetHullPoints(ring, active.corners, snapped)
        const result = store.getState().beginPreview({ commands: [active.roomId
          ? { type: 'UpdateRoomOutline', deckId: stableId(active.deckId), roomId: stableId(active.roomId), polygonIndex: active.polygonIndex, holeIndex: active.holeIndex, points }
          : { type: 'UpdateHullOutline', deckId: stableId(active.deckId), polygonIndex: active.polygonIndex, points }] })
        refresh(); ownedPreview = result.status === 'ready' ? expectedPreview : null; ownedDiagnostics = result.status === 'rejected' ? expectedDiagnostics : null
        return result
      } catch (error) {
        clearOwned()
        ownedDiagnostics = [{ code: 'invalid-geometry', message: error instanceof Error ? error.message : 'Invalid hull movement' }]
        store.setState({ diagnostics: ownedDiagnostics }); refresh()
        return null
      }
    },
    commit(): EditorStoreResult | null {
      if (!active) return null
      if (!unchanged()) { clearOwned(); end(); return null }
      if (!ownedPreview) { end(); return null }
      const result = store.getState().commitPreview(); end(); return result
    },
    cancel() { if (active) { clearOwned(); end() } },
    getActiveGesture: () => active,
  }
}
