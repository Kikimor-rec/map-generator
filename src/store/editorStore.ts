import { applyPatches, enablePatches, produceWithPatches, type Patch } from 'immer'
import { create, type StateCreator } from 'zustand'
import { createStore } from 'zustand/vanilla'
import {
  createMapDependencyIndex,
  normalizeMapDocumentV2,
  normalizedDocumentHash,
  normalizedDocumentJson,
  prepareEditorTransaction,
  type EditorRejectionCode,
  type EditorRejectionContext,
  type EditorTransaction,
  type MapDependencyIndex,
  type MapDocumentV2,
  type PreparedEditorTransaction,
  type RejectedEditorTransaction,
  type StableId,
} from '../domain'

enablePatches()

export interface EditorViewport {
  readonly x: number
  readonly y: number
  readonly zoom: number
}

export interface EditorSelection {
  readonly kind: string
  readonly ids: readonly StableId[]
}

export interface EditorHover {
  readonly kind: string
  readonly id: StableId
}

export interface EditorHistoryEntry {
  readonly transaction: EditorTransaction
  readonly patches: readonly Patch[]
  readonly inversePatches: readonly Patch[]
  readonly beforeHash: string
  readonly beforeJson: string
  readonly afterHash: string
  readonly afterJson: string
}

export interface EditorPreview {
  readonly transaction: EditorTransaction
  readonly baseHash: string
  readonly baseJson: string
  readonly candidate: MapDocumentV2
  readonly candidateHash: string
  readonly candidateJson: string
}

export interface EditorDiagnostic {
  readonly code:
    | EditorRejectionCode
    | 'document-not-loaded'
    | 'preview-not-started'
    | 'stale-preview'
    | 'commit-verification-failed'
    | 'undo-fingerprint-mismatch'
    | 'undo-patch-failed'
    | 'redo-fingerprint-mismatch'
    | 'redo-patch-failed'
  readonly message: string
  readonly commandIndex?: number
  readonly context?: EditorRejectionContext
}

interface StoreRejectedResultBase {
  readonly status: 'rejected'
  readonly message: string
  readonly commandIndex: number
  readonly baseHash: string
  readonly nextHash: string
  readonly candidate: MapDocumentV2 | null
}

export type StoreRejectedResult = StoreRejectedResultBase & (
  | { readonly code: 'route-no-path'; readonly context: EditorRejectionContext }
  | {
      readonly code: Exclude<EditorDiagnostic['code'], 'route-no-path'>
      readonly context?: never
    }
)

export type EditorStoreResult = PreparedEditorTransaction | StoreRejectedResult

export interface EditorStoreState {
  readonly document: MapDocumentV2 | null
  readonly dependencyIndex: MapDependencyIndex | null
  readonly savedDocumentJson: string | null
  readonly isDirty: boolean
  readonly history: readonly EditorHistoryEntry[]
  readonly redoHistory: readonly EditorHistoryEntry[]

  readonly activeDeckId: StableId | null
  readonly viewport: EditorViewport
  readonly selection: EditorSelection | null
  readonly hover: EditorHover | null

  readonly preview: EditorPreview | null
  readonly diagnostics: readonly EditorDiagnostic[]
}

export interface EditorStoreActions {
  bootstrapDocument(document: MapDocumentV2): boolean
  loadDocumentBaseline(document: MapDocumentV2): void
  markSaved(): void
  executeTransaction(transaction: EditorTransaction): EditorStoreResult
  undo(): boolean
  redo(): boolean

  setActiveDeckId(deckId: StableId | null): void
  setViewport(viewport: Partial<EditorViewport>): void
  setSelection(selection: EditorSelection | null): void
  setHover(hover: EditorHover | null): void

  beginPreview(transaction: EditorTransaction): EditorStoreResult
  commitPreview(): EditorStoreResult
  cancelPreview(): void
}

export type EditorStore = EditorStoreState & EditorStoreActions

const initialState: EditorStoreState = {
  document: null,
  dependencyIndex: null,
  savedDocumentJson: null,
  isDirty: false,
  history: [],
  redoHistory: [],
  activeDeckId: null,
  viewport: { x: 0, y: 0, zoom: 1 },
  selection: null,
  hover: null,
  preview: null,
  diagnostics: [],
}

function diagnosticFromResult(
  result: StoreRejectedResult | RejectedEditorTransaction
): EditorDiagnostic {
  return {
    code: result.code,
    message: result.message,
    ...(result.commandIndex >= 0 ? { commandIndex: result.commandIndex } : {}),
    ...(result.code === 'route-no-path' ? { context: result.context } : {}),
  }
}

function rejectedResult(
  code: Exclude<StoreRejectedResult['code'], 'route-no-path'>,
  message: string,
  document: MapDocumentV2 | null
): StoreRejectedResult {
  const hash = document === null ? '' : normalizedDocumentHash(document)
  return {
    status: 'rejected',
    code,
    message,
    commandIndex: -1,
    baseHash: hash,
    nextHash: hash,
    candidate: document,
  }
}

function fingerprintsMatch(document: MapDocumentV2, hash: string, json: string): boolean {
  return normalizedDocumentHash(document) === hash && normalizedDocumentJson(document) === json
}

function entityExists(document: MapDocumentV2, kind: string, id: StableId): boolean {
  if (kind === 'deck') return document.decks.some(deck => deck.id === id)
  for (const deck of document.decks) {
    if (kind === 'envelope' && deck.facilityEnvelope.id === id) return true
    if (kind === 'structuralVoid' && deck.structuralVoids.some(value => value.id === id)) return true
    if (kind === 'zone' && deck.zonePolygons.some(value => value.id === id)) return true
    if (kind === 'room' && deck.rooms.some(value => value.id === id)) return true
    if (kind === 'port' && deck.rooms.some(room => room.ports.some(value => value.id === id))) {
      return true
    }
    if (kind === 'door' && deck.doors.some(value => value.id === id)) return true
    if ((kind === 'route' || kind === 'corridor') && deck.routes.some(value => value.id === id)) {
      return true
    }
    if (kind === 'junction' && deck.junctions.some(value => value.id === id)) return true
    if (kind === 'layer' && deck.layers.some(value => value.id === id)) return true
  }
  return false
}

function reconciledViewState(state: EditorStore, document: MapDocumentV2) {
  const activeDeckId = document.decks.some(deck => deck.id === state.activeDeckId)
    ? state.activeDeckId
    : (document.decks[0]?.id ?? null)
  const selection =
    state.selection !== null &&
    state.selection.ids.every(id => entityExists(document, state.selection!.kind, id))
      ? state.selection
      : null
  const hover =
    state.hover !== null && entityExists(document, state.hover.kind, state.hover.id)
      ? state.hover
      : null
  return { activeDeckId, selection, hover }
}

function historyFailure(
  code: EditorDiagnostic['code'],
  message: string
): readonly EditorDiagnostic[] {
  return [{ code, message }]
}

const MAX_HISTORY_ENTRIES = 50

const createEditorState: StateCreator<EditorStore> = (set, get) => ({
  ...initialState,

  bootstrapDocument: suppliedDocument => {
    if (get().document !== null) return false
    const document = normalizeMapDocumentV2(suppliedDocument)
    const savedDocumentJson = normalizedDocumentJson(document)
    set({
      document,
      dependencyIndex: createMapDependencyIndex(document),
      savedDocumentJson,
      isDirty: false,
      history: [],
      redoHistory: [],
      activeDeckId: document.decks[0]?.id ?? null,
      preview: null,
      diagnostics: [],
    })
    return true
  },

  loadDocumentBaseline: suppliedDocument => {
    const document = normalizeMapDocumentV2(suppliedDocument)
    const savedDocumentJson = normalizedDocumentJson(document)
    set({
      document,
      dependencyIndex: createMapDependencyIndex(document),
      savedDocumentJson,
      isDirty: false,
      history: [],
      redoHistory: [],
      activeDeckId: document.decks[0]?.id ?? null,
      preview: null,
      diagnostics: [],
      selection: null,
      hover: null,
    })
  },

  markSaved: () => {
    const document = get().document
    if (document === null) return
    set({ savedDocumentJson: normalizedDocumentJson(document), isDirty: false })
  },

  executeTransaction: transaction => {
    const state = get()
    if (state.document === null) {
      const result = rejectedResult(
        'document-not-loaded',
        'A document must be bootstrapped before executing editor commands',
        null
      )
      set({ preview: null, diagnostics: [diagnosticFromResult(result)] })
      return result
    }

    const prepared = prepareEditorTransaction(state.document, transaction)
    if (prepared.status === 'rejected') {
      set({
        preview: null,
        diagnostics: [diagnosticFromResult(prepared)],
      })
      return prepared
    }
    if (prepared.status === 'noop') {
      set({ diagnostics: [] })
      return prepared
    }

    const beforeJson = normalizedDocumentJson(state.document)
    // Accepted Phase 3 limitation: detached candidates currently produce an Immer root replacement.
    const [patchedDocument, patches, inversePatches] = produceWithPatches(
      state.document,
      () => prepared.candidate
    )
    const document = normalizeMapDocumentV2(patchedDocument)
    const afterJson = normalizedDocumentJson(document)
    if (
      prepared.baseHash !== normalizedDocumentHash(state.document) ||
      prepared.nextHash !== normalizedDocumentHash(document) ||
      afterJson !== normalizedDocumentJson(prepared.candidate)
    ) {
      const result = rejectedResult(
        'commit-verification-failed',
        'Prepared transaction did not match its Immer patch result',
        state.document
      )
      set({ preview: null, diagnostics: [diagnosticFromResult(result)] })
      return result
    }

    const entry: EditorHistoryEntry = {
      transaction: structuredClone(transaction),
      patches,
      inversePatches,
      beforeHash: prepared.baseHash,
      beforeJson,
      afterHash: prepared.nextHash,
      afterJson,
    }
    set({
      document,
      dependencyIndex: createMapDependencyIndex(document),
      isDirty: afterJson !== state.savedDocumentJson,
      history: [...state.history, entry].slice(-MAX_HISTORY_ENTRIES),
      redoHistory: [],
      ...reconciledViewState(state, document),
      preview: null,
      diagnostics: [],
    })
    return prepared
  },

  undo: () => {
    const state = get()
    const entry = state.history[state.history.length - 1]
    if (state.document === null || entry === undefined) return false
    if (!fingerprintsMatch(state.document, entry.afterHash, entry.afterJson)) {
      set({
        diagnostics: historyFailure(
          'undo-fingerprint-mismatch',
          'Current document does not match the undo entry after fingerprint'
        ),
      })
      return false
    }

    try {
      const document = normalizeMapDocumentV2(applyPatches(state.document, entry.inversePatches))
      if (!fingerprintsMatch(document, entry.beforeHash, entry.beforeJson)) {
        set({
          diagnostics: historyFailure(
            'undo-fingerprint-mismatch',
            'Undo patch result does not match the entry before fingerprint'
          ),
        })
        return false
      }
      const documentJson = normalizedDocumentJson(document)
      set({
        document,
        dependencyIndex: createMapDependencyIndex(document),
        isDirty: documentJson !== state.savedDocumentJson,
        history: state.history.slice(0, -1),
        redoHistory: [...state.redoHistory, entry],
        ...reconciledViewState(state, document),
        preview: null,
        diagnostics: [],
      })
      return true
    } catch {
      set({
        diagnostics: historyFailure('undo-patch-failed', 'Undo patches could not be applied'),
      })
      return false
    }
  },

  redo: () => {
    const state = get()
    const entry = state.redoHistory[state.redoHistory.length - 1]
    if (state.document === null || entry === undefined) return false
    if (!fingerprintsMatch(state.document, entry.beforeHash, entry.beforeJson)) {
      set({
        diagnostics: historyFailure(
          'redo-fingerprint-mismatch',
          'Current document does not match the redo entry before fingerprint'
        ),
      })
      return false
    }

    try {
      const document = normalizeMapDocumentV2(applyPatches(state.document, entry.patches))
      if (!fingerprintsMatch(document, entry.afterHash, entry.afterJson)) {
        set({
          diagnostics: historyFailure(
            'redo-fingerprint-mismatch',
            'Redo patch result does not match the entry after fingerprint'
          ),
        })
        return false
      }
      const documentJson = normalizedDocumentJson(document)
      set({
        document,
        dependencyIndex: createMapDependencyIndex(document),
        isDirty: documentJson !== state.savedDocumentJson,
        history: [...state.history, entry],
        redoHistory: state.redoHistory.slice(0, -1),
        ...reconciledViewState(state, document),
        preview: null,
        diagnostics: [],
      })
      return true
    } catch {
      set({
        diagnostics: historyFailure('redo-patch-failed', 'Redo patches could not be applied'),
      })
      return false
    }
  },

  setActiveDeckId: activeDeckId => set({ activeDeckId }),
  setViewport: viewport => set(state => ({ viewport: { ...state.viewport, ...viewport } })),
  setSelection: selection => set({ selection }),
  setHover: hover => set({ hover }),

  beginPreview: transaction => {
    const document = get().document
    if (document === null) {
      const result = rejectedResult(
        'document-not-loaded',
        'A document must be bootstrapped before preparing a preview',
        null
      )
      set({ preview: null, diagnostics: [diagnosticFromResult(result)] })
      return result
    }

    const prepared = prepareEditorTransaction(document, transaction)
    if (prepared.status === 'rejected') {
      set({
        preview: null,
        diagnostics: [diagnosticFromResult(prepared)],
      })
      return prepared
    }
    if (prepared.status === 'noop') {
      set({ diagnostics: [] })
      return prepared
    }

    set({
      preview: {
        transaction: structuredClone(transaction),
        baseHash: prepared.baseHash,
        baseJson: normalizedDocumentJson(document),
        candidate: prepared.candidate,
        candidateHash: prepared.nextHash,
        candidateJson: normalizedDocumentJson(prepared.candidate),
      },
      diagnostics: [],
    })
    return prepared
  },

  commitPreview: () => {
    const { document, preview } = get()
    if (preview === null) {
      const result = rejectedResult(
        'preview-not-started',
        'There is no editor preview to commit',
        document
      )
      set({ diagnostics: [diagnosticFromResult(result)] })
      return result
    }
    if (
      document === null ||
      !fingerprintsMatch(document, preview.baseHash, preview.baseJson)
    ) {
      const result = rejectedResult(
        'stale-preview',
        'The document changed after this preview was prepared',
        document
      )
      set({ preview: null, diagnostics: [diagnosticFromResult(result)] })
      return result
    }

    const result = get().executeTransaction(preview.transaction)
    set({ preview: null })
    return result
  },

  cancelPreview: () => set({ preview: null, diagnostics: [] }),
})

export const createEditorStore = () => createStore<EditorStore>()(createEditorState)
export const useEditorStore = create<EditorStore>()(createEditorState)

export const selectActiveDeck = (state: EditorStore) =>
  state.document?.decks.find(deck => deck.id === state.activeDeckId) ?? null
export const selectRooms = (state: EditorStore) => selectActiveDeck(state)?.rooms ?? []
export const selectRoutes = (state: EditorStore) => selectActiveDeck(state)?.routes ?? []
export const selectCanUndo = (state: EditorStore) => state.history.length > 0
export const selectCanRedo = (state: EditorStore) => state.redoHistory.length > 0
