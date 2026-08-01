import type { StoreApi } from 'zustand/vanilla'
import {
  normalizedDocumentHash,
  normalizedDocumentJson,
  type IntPoint,
  type MapDocumentV2,
  type RectRoomGeometry,
  type StableId,
} from '../../domain'
import type {
  EditorDiagnostic,
  EditorPreview,
  EditorStore,
  EditorStoreResult,
  StoreRejectedResult,
} from '../../store/editorStore'
import { CANONICAL_UNITS_PER_CELL } from './canonicalCanvasProjection'

export type RoomTransformGestureMode = 'move' | 'resize'
export type RoomTransformCancelReason = 'escape' | 'pointercancel' | 'tool-change'

export interface BeginRoomTransformGesture {
  readonly deckId: StableId
  readonly roomId: StableId
  readonly mode: RoomTransformGestureMode
}

export interface RoomTransformGestureSnapshot extends BeginRoomTransformGesture {
  readonly baseHash: string
  readonly baseJson: string
}

export interface RoomTransformGestureAdapter {
  begin(input: BeginRoomTransformGesture): RoomTransformGestureSnapshot | null
  updateMove(delta: IntPoint): EditorStoreResult | null
  updateResize(geometry: RectRoomGeometry): EditorStoreResult | null
  commit(): EditorStoreResult | null
  cancel(reason: RoomTransformCancelReason): boolean
  getActiveGesture(): RoomTransformGestureSnapshot | null
}

type RoomTransformCommand =
  | {
      readonly type: 'MoveRoom'
      readonly deckId: StableId
      readonly roomId: StableId
      readonly delta: IntPoint
    }
  | {
      readonly type: 'ResizeRoom'
      readonly deckId: StableId
      readonly roomId: StableId
      readonly geometry: RectRoomGeometry
    }

function rectanglesEqual(left: RectRoomGeometry, right: RectRoomGeometry): boolean {
  return left.x === right.x &&
    left.y === right.y &&
    left.width === right.width &&
    left.height === right.height
}

function isSameTransformCommand(
  preview: EditorPreview,
  command: RoomTransformCommand
): boolean {
  if (preview.transaction.commands.length !== 1) return false
  const previous = preview.transaction.commands[0]
  if (
    previous.type !== command.type ||
    previous.deckId !== command.deckId ||
    previous.roomId !== command.roomId
  ) {
    return false
  }
  if (previous.type === 'MoveRoom' && command.type === 'MoveRoom') {
    return previous.delta.x === command.delta.x && previous.delta.y === command.delta.y
  }
  if (previous.type === 'ResizeRoom' && command.type === 'ResizeRoom') {
    return rectanglesEqual(previous.geometry, command.geometry)
  }
  return false
}

function isGestureOrigin(
  command: RoomTransformCommand,
  originalGeometry: RectRoomGeometry | null
): boolean {
  if (command.type === 'MoveRoom') return command.delta.x === 0 && command.delta.y === 0
  return originalGeometry !== null && rectanglesEqual(command.geometry, originalGeometry)
}

function canonicalScale(gridSize: number): number {
  if (!Number.isFinite(gridSize) || gridSize <= 0) {
    throw new TypeError('Canvas grid size must be finite and positive')
  }
  return CANONICAL_UNITS_PER_CELL / gridSize
}

export function canvasDeltaToCanonical(delta: IntPoint, gridSize: number): IntPoint {
  const scale = canonicalScale(gridSize)
  return { x: Math.round(delta.x * scale), y: Math.round(delta.y * scale) }
}

export function canvasRectToCanonical(
  rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  gridSize: number
): RectRoomGeometry {
  const scale = canonicalScale(gridSize)
  return {
    kind: 'rect',
    x: Math.round(rect.x * scale),
    y: Math.round(rect.y * scale),
    width: Math.round(rect.width * scale),
    height: Math.round(rect.height * scale),
  }
}

function staleResult(store: StoreApi<EditorStore>, gesture: RoomTransformGestureSnapshot) {
  const document = store.getState().document
  const currentHash = document === null ? '' : normalizedDocumentHash(document)
  const result: StoreRejectedResult = {
    status: 'rejected',
    code: 'stale-preview',
    message: 'The document changed after this room transform gesture began',
    commandIndex: -1,
    baseHash: gesture.baseHash,
    nextHash: currentHash,
    candidate: document,
  }
  return result
}

/** Bridges one room pointer gesture to detached canonical store previews. */
export function createRoomTransformGestureAdapter(
  store: StoreApi<EditorStore>
): RoomTransformGestureAdapter {
  let active: RoomTransformGestureSnapshot | null = null
  let baseDocument: MapDocumentV2 | null = null
  let ownedPreview: EditorPreview | null = null
  let ownedDiagnostics: {
    readonly array: readonly EditorDiagnostic[]
    readonly diagnostic: EditorDiagnostic
  } | null = null
  let originalGeometry: RectRoomGeometry | null = null

  const clearOwnedArtifacts = (): void => {
    const state = store.getState()
    const clearsPreview = ownedPreview !== null && state.preview === ownedPreview
    const clearsDiagnostics = ownedDiagnostics !== null &&
      state.diagnostics === ownedDiagnostics.array &&
      state.diagnostics[0] === ownedDiagnostics.diagnostic
    if (clearsPreview || clearsDiagnostics) {
      store.setState({
        ...(clearsPreview ? { preview: null } : {}),
        ...(clearsDiagnostics ? { diagnostics: [] } : {}),
      })
    }
    ownedPreview = null
    ownedDiagnostics = null
  }

  const hasOriginalBase = (gesture: RoomTransformGestureSnapshot): boolean => {
    const document = store.getState().document
    if (document === baseDocument) return true
    return (
      document !== null &&
      normalizedDocumentHash(document) === gesture.baseHash &&
      normalizedDocumentJson(document) === gesture.baseJson
    )
  }

  const hasLostOwnership = (): boolean => {
    const state = store.getState()
    if (ownedPreview !== null && state.preview !== ownedPreview) return true
    return ownedDiagnostics !== null && (
      state.preview !== null ||
      state.diagnostics !== ownedDiagnostics.array ||
      state.diagnostics[0] !== ownedDiagnostics.diagnostic
    )
  }

  const endGesture = (): void => {
    active = null
    baseDocument = null
    originalGeometry = null
    ownedPreview = null
    ownedDiagnostics = null
  }

  const update = (
    mode: RoomTransformGestureMode,
    command: RoomTransformCommand
  ): EditorStoreResult | null => {
    const gesture = active
    if (gesture === null || gesture.mode !== mode) return null
    if (!hasOriginalBase(gesture)) {
      clearOwnedArtifacts()
      endGesture()
      return staleResult(store, gesture)
    }
    if (hasLostOwnership()) {
      endGesture()
      return staleResult(store, gesture)
    }
    if (isGestureOrigin(command, originalGeometry)) {
      clearOwnedArtifacts()
      const document = store.getState().document
      if (document === null) {
        endGesture()
        return staleResult(store, gesture)
      }
      return {
        status: 'noop',
        baseHash: gesture.baseHash,
        nextHash: gesture.baseHash,
        candidate: document,
      }
    }
    if (ownedPreview !== null && isSameTransformCommand(ownedPreview, command)) {
      return {
        status: 'noop',
        baseHash: ownedPreview.candidateHash,
        nextHash: ownedPreview.candidateHash,
        candidate: ownedPreview.candidate,
      }
    }

    const result = store.getState().beginPreview({ commands: [command] })
    if (result.status === 'ready') {
      ownedPreview = store.getState().preview
      ownedDiagnostics = null
    }
    if (result.status === 'rejected') {
      const diagnostics = store.getState().diagnostics
      ownedPreview = null
      ownedDiagnostics = diagnostics[0] === undefined
        ? null
        : { array: diagnostics, diagnostic: diagnostics[0] }
    }
    return result
  }

  return {
    begin: input => {
      if (active !== null) clearOwnedArtifacts()
      const document = store.getState().document
      const deck = document?.decks.find(value => value.id === input.deckId)
      const room = deck?.rooms.find(value => value.id === input.roomId)
      if (document === null || room === undefined) {
        active = null
        baseDocument = null
        ownedPreview = null
        ownedDiagnostics = null
        originalGeometry = null
        return null
      }

      active = {
        ...input,
        baseHash: normalizedDocumentHash(document),
        baseJson: normalizedDocumentJson(document),
      }
      baseDocument = document
      ownedPreview = null
      ownedDiagnostics = null
      originalGeometry = room.geometry.kind === 'rect' ? { ...room.geometry } : null
      return active
    },

    updateMove: delta => {
      const gesture = active
      if (gesture === null) return null
      return update('move', {
        type: 'MoveRoom',
        deckId: gesture.deckId,
        roomId: gesture.roomId,
        delta: { ...delta },
      })
    },

    updateResize: geometry => {
      const gesture = active
      if (gesture === null) return null
      return update('resize', {
        type: 'ResizeRoom',
        deckId: gesture.deckId,
        roomId: gesture.roomId,
        geometry: { ...geometry },
      })
    },

    commit: () => {
      if (active === null) return null
      active = null
      baseDocument = null
      originalGeometry = null
      if (ownedPreview === null || store.getState().preview !== ownedPreview) {
        ownedPreview = null
        ownedDiagnostics = null
        return null
      }
      ownedPreview = null
      ownedDiagnostics = null
      return store.getState().commitPreview()
    },

    cancel: _reason => {
      if (active === null) return false
      active = null
      baseDocument = null
      originalGeometry = null
      clearOwnedArtifacts()
      return true
    },

    getActiveGesture: () => active,
  }
}
