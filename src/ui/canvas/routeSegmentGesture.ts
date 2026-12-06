import type { StoreApi } from 'zustand/vanilla'
import { normalizedDocumentHash, type IntPoint, type StableId } from '../../domain'
import type { EditorStore, EditorPreview, EditorDiagnostic, EditorStoreResult, StoreRejectedResult } from '../../store/editorStore'
import { offsetInteriorRouteSegment } from './routePathEditing'

interface SegmentTarget {
  readonly deckId: StableId
  readonly routeId: StableId
  readonly segmentIndex: number
}
interface SegmentGesture extends SegmentTarget {
  readonly axis: 'x' | 'y'
  readonly points: readonly IntPoint[]
}

/** Owns only the preview created by this pointer gesture, never another editor action. */
export function createRouteSegmentGestureAdapter(store: StoreApi<EditorStore>) {
  let active: SegmentGesture | null = null
  let base = store.getState().document
  let ownedPreview: EditorPreview | null = null
  let ownedDiagnostics: readonly EditorDiagnostic[] | null = null
  let expectedPreview = store.getState().preview
  let expectedDiagnostics = store.getState().diagnostics
  let lastOffset: number | null = null

  const refresh = () => {
    expectedPreview = store.getState().preview
    expectedDiagnostics = store.getState().diagnostics
  }
  const unchanged = () => {
    const state = store.getState()
    return state.document === base && state.preview === expectedPreview
      && state.diagnostics === expectedDiagnostics && state.activeDeckId === active?.deckId
  }
  const clearOwned = () => {
    const state = store.getState()
    store.setState({
      ...(ownedPreview && state.preview === ownedPreview ? { preview: null } : {}),
      ...(ownedDiagnostics && state.diagnostics === ownedDiagnostics ? { diagnostics: [] } : {}),
    })
    ownedPreview = null
    ownedDiagnostics = null
    lastOffset = null
    refresh()
  }
  const end = () => {
    active = null
    base = null
    ownedPreview = null
    ownedDiagnostics = null
    lastOffset = null
  }
  const rejection = (message: string, stale = false): StoreRejectedResult => ({
    status: 'rejected', code: stale ? 'stale-preview' : 'invalid-geometry', message,
    commandIndex: -1,
    baseHash: base ? normalizedDocumentHash(base) : '',
    nextHash: store.getState().document ? normalizedDocumentHash(store.getState().document!) : '',
    candidate: store.getState().document,
  })

  return {
    begin(target: SegmentTarget): SegmentGesture | null {
      if (active) { clearOwned(); end() }
      const state = store.getState()
      const route = state.document?.decks.find(deck => deck.id === target.deckId)?.routes.find(route => route.id === target.routeId)
      const index = target.segmentIndex
      if (!route || state.preview || state.activeDeckId !== target.deckId || !Number.isInteger(index)
        || index < 1 || index >= route.path.points.length - 2) return null
      const points = route.path.points.map(point => ({ ...point.position }))
      active = { ...target, points, axis: points[index].y === points[index + 1].y ? 'y' : 'x' }
      base = state.document
      refresh()
      return active
    },
    update(delta: number, snapStep = 1024): EditorStoreResult | null {
      if (!active) return null
      if (!unchanged()) {
        const result = rejection('The map or another editor operation changed during this drag.', true)
        clearOwned()
        end()
        return result
      }
      const offset = Math.round(delta / snapStep) * snapStep
      if (offset === 0 && Number.isFinite(delta) && snapStep > 0) {
        clearOwned()
        const hash = normalizedDocumentHash(base!)
        return { status: 'noop', baseHash: hash, nextHash: hash, candidate: base! }
      }
      if (offset === lastOffset && ownedPreview) {
        return { status: 'noop', baseHash: ownedPreview.baseHash,
          nextHash: ownedPreview.candidateHash, candidate: ownedPreview.candidate }
      }
      const points = Number.isSafeInteger(snapStep) && snapStep > 0
        ? offsetInteriorRouteSegment(active.points, active.segmentIndex, offset) : null
      if (!points) {
        clearOwned()
        const result = rejection('This move would collapse a corridor segment. Move it further or in the other direction.')
        ownedDiagnostics = [{ code: result.code, message: result.message }]
        store.setState({ diagnostics: ownedDiagnostics })
        refresh()
        return result
      }
      const result = store.getState().beginPreview({ commands: [{
        type: 'UpdateRoutePath', deckId: active.deckId, routeId: active.routeId, points,
      }] })
      refresh()
      ownedPreview = result.status === 'ready' ? expectedPreview : null
      ownedDiagnostics = result.status === 'rejected' ? expectedDiagnostics : null
      lastOffset = offset
      return result
    },
    commit(): EditorStoreResult | null {
      if (!active) return null
      if (!unchanged()) { clearOwned(); end(); return null }
      // A rejected final position must never commit the earlier valid position.
      if (!ownedPreview) { end(); return null }
      const result = store.getState().commitPreview()
      end()
      return result
    },
    cancel() { if (active) { clearOwned(); end() } },
    getActiveGesture: () => active,
  }
}
