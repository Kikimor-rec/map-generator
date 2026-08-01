import type { StoreApi } from 'zustand/vanilla'
import {
  normalizedDocumentHash,
  normalizedDocumentJson,
  type IntPoint,
  type RectRoomGeometry,
  type StableId,
} from '../../domain'
import type {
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
  let ownedPreview: EditorPreview | null = null

  const clearOwnedPreview = (): void => {
    if (ownedPreview !== null && store.getState().preview === ownedPreview) {
      store.getState().cancelPreview()
    }
    ownedPreview = null
  }

  const hasOriginalBase = (gesture: RoomTransformGestureSnapshot): boolean => {
    const document = store.getState().document
    return (
      document !== null &&
      normalizedDocumentHash(document) === gesture.baseHash &&
      normalizedDocumentJson(document) === gesture.baseJson
    )
  }

  const update = (
    mode: RoomTransformGestureMode,
    command:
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
  ): EditorStoreResult | null => {
    const gesture = active
    if (gesture === null || gesture.mode !== mode) return null
    if (!hasOriginalBase(gesture)) {
      clearOwnedPreview()
      active = null
      return staleResult(store, gesture)
    }

    const result = store.getState().beginPreview({ commands: [command] })
    ownedPreview = result.status === 'ready' ? store.getState().preview : null
    return result
  }

  return {
    begin: input => {
      if (active !== null) clearOwnedPreview()
      const document = store.getState().document
      const deck = document?.decks.find(value => value.id === input.deckId)
      if (document === null || !deck?.rooms.some(room => room.id === input.roomId)) {
        active = null
        ownedPreview = null
        return null
      }

      active = {
        ...input,
        baseHash: normalizedDocumentHash(document),
        baseJson: normalizedDocumentJson(document),
      }
      ownedPreview = null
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
      if (ownedPreview === null || store.getState().preview !== ownedPreview) {
        ownedPreview = null
        return null
      }
      ownedPreview = null
      return store.getState().commitPreview()
    },

    cancel: _reason => {
      if (active === null) return false
      active = null
      clearOwnedPreview()
      return true
    },

    getActiveGesture: () => active,
  }
}
