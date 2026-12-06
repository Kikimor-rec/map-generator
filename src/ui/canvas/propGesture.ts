import type { StoreApi } from 'zustand/vanilla'
import { normalizedDocumentHash, normalizedDocumentJson, prepareEditorTransaction, stableId, type IntPoint, type StableId } from '../../domain'
import type { EditorDocument } from '../../domain/editorDocument'
import { selectionMoveCommand } from '../../store/editorSelection'
import type { EditorDiagnostic, EditorPreview, EditorSelection, EditorStore, EditorStoreResult, StoreRejectedResult } from '../../store/editorStore'

export interface PropGestureSnapshot {
  readonly deckId: StableId
  readonly propId: StableId
  readonly baseHash: string
  readonly baseJson: string
}

export interface PropGestureAdapter {
  begin(deckId: StableId, propId: StableId): PropGestureSnapshot | null
  update(delta: IntPoint): EditorStoreResult | null
  commit(): EditorStoreResult | null
  cancel(): boolean
  getActiveGesture(): PropGestureSnapshot | null
}

/** Owns only its MoveObjects preview and leaves concurrent editor artifacts untouched. */
export function createPropGestureAdapter(store: StoreApi<EditorStore>): PropGestureAdapter {
  let active: PropGestureSnapshot | null = null
  let baseDocument: EditorDocument | null = null
  let baseSelection: EditorSelection | null = null
  let command: Extract<ReturnType<typeof selectionMoveCommand>, { type: 'MoveObjects' }> | null = null
  let foreignDiagnostics: readonly EditorDiagnostic[] | null = null
  let expectedPreview: EditorPreview | null = null
  let expectedDiagnostics: readonly EditorDiagnostic[] | null = null
  let ownedPreview: EditorPreview | null = null
  let ownedDiagnostics: readonly EditorDiagnostic[] | null = null

  const end = () => { active = null; baseDocument = null; baseSelection = null; command = null; foreignDiagnostics = null; expectedPreview = null; expectedDiagnostics = null; ownedPreview = null; ownedDiagnostics = null }
  const expected = () => {
    const state = store.getState()
    return state.document === baseDocument && state.selection === baseSelection && state.activeDeckId === active?.deckId && state.preview === expectedPreview && state.diagnostics === expectedDiagnostics
  }
  const clearOwned = () => {
    const state = store.getState()
    const changes: { preview?: EditorPreview | null; diagnostics?: readonly EditorDiagnostic[] } = {}
    if (ownedPreview !== null && state.preview === ownedPreview) changes.preview = null
    if (ownedDiagnostics !== null && state.diagnostics === ownedDiagnostics) changes.diagnostics = foreignDiagnostics ?? []
    if (Object.keys(changes).length) store.setState(changes)
    ownedPreview = null; ownedDiagnostics = null
    expectedPreview = store.getState().preview; expectedDiagnostics = store.getState().diagnostics
  }
  const stale = (gesture: PropGestureSnapshot): StoreRejectedResult => {
    const document = store.getState().document
    const nextHash = document ? normalizedDocumentHash(document) : ''
    return { status: 'rejected', code: 'stale-preview', message: 'The prop gesture source changed', commandIndex: -1, baseHash: gesture.baseHash, nextHash, candidate: document }
  }

  return {
    begin: (deckId, propId) => {
      if (active) { clearOwned(); end() }
      const state = store.getState(), document = state.document
      if (!document || state.preview || state.activeDeckId !== deckId || !state.selection?.ids.includes(propId)) return null
      const deck = document.decks.find(value => value.id === deckId)
      const prop = document.props?.find(value => value.deckId === deckId && value.id === propId)
      if (!deck || !prop) return null
      const move = selectionMoveCommand(document, deckId, state.selection, { x: 0, y: 0 })
      if (!move.propIds?.includes(propId) || prepareEditorTransaction(document, { commands: [move] }).status === 'rejected') return null
      active = { deckId: stableId(deckId), propId: stableId(propId), baseHash: normalizedDocumentHash(document), baseJson: normalizedDocumentJson(document) }
      baseDocument = document; baseSelection = state.selection; command = move; foreignDiagnostics = state.diagnostics
      expectedPreview = state.preview; expectedDiagnostics = state.diagnostics; ownedPreview = null; ownedDiagnostics = null
      return active
    },
    update: delta => {
      const gesture = active
      if (!gesture || !command) return null
      if (!expected()) { clearOwned(); end(); return stale(gesture) }
      clearOwned()
      if (!Number.isSafeInteger(delta.x) || !Number.isSafeInteger(delta.y) || !delta.x && !delta.y) {
        const document = store.getState().document!
        return { status: 'noop', baseHash: gesture.baseHash, nextHash: gesture.baseHash, candidate: document }
      }
      const result = store.getState().beginPreview({ commands: [{ ...command, delta: { ...delta } }] })
      if (result.status === 'ready') {
        ownedPreview = store.getState().preview
        store.setState({ diagnostics: foreignDiagnostics ?? [] })
        expectedPreview = store.getState().preview; expectedDiagnostics = store.getState().diagnostics
      } else if (result.status === 'rejected') {
        ownedDiagnostics = [...(foreignDiagnostics ?? []), ...store.getState().diagnostics]
        store.setState({ diagnostics: ownedDiagnostics })
        expectedPreview = null; expectedDiagnostics = ownedDiagnostics
      } else {
        expectedPreview = store.getState().preview; expectedDiagnostics = store.getState().diagnostics
      }
      return result
    },
    commit: () => {
      if (!active) return null
      if (!expected()) { const gesture = active; clearOwned(); end(); return stale(gesture) }
      if (!ownedPreview || store.getState().preview !== ownedPreview) { clearOwned(); end(); return null }
      ownedPreview = null; ownedDiagnostics = null
      const result = store.getState().commitPreview()
      store.setState({ diagnostics: foreignDiagnostics ?? [] })
      end()
      return result
    },
    cancel: () => {
      if (!active) return false
      if (!expected()) { clearOwned(); end(); return false }
      clearOwned(); end(); return true
    },
    getActiveGesture: () => active,
  }
}
