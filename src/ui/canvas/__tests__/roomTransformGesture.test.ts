import { describe, expect, it, vi } from 'vitest'
import {
  createMapDocumentV2,
  normalizedDocumentHash,
  normalizedDocumentJson,
  stableId,
  type MapDocumentV2,
} from '../../../domain'
import { createEditorStore } from '../../../store/editorStore'
import {
  createDirectRerouteFixture,
  createPinnedStructuralVoidRerouteFixture,
} from '../../../testing/canonicalRoutingFixtures'
import {
  canvasDeltaToCanonical,
  canvasRectToCanonical,
  createRoomTransformGestureAdapter,
} from '../roomTransformGesture'
import {
  CANONICAL_CANVAS_GRID_SIZE,
  CANONICAL_UNITS_PER_CELL,
  projectCanonicalDocumentForCanvas,
} from '../canonicalCanvasProjection'

const U = 512

function document(): MapDocumentV2 {
  return createMapDocumentV2({
    id: 'document',
    archetype: 'ship',
    provenance: { source: 'gesture-test', sourceVersion: '1', stages: [] },
    decks: [
      {
        id: 'deck',
        name: 'Deck',
        level: 0,
        facilityEnvelope: {
          id: 'hull',
          archetype: 'ship',
          geometry: {
            polygons: [
              {
                outer: [
                  { x: -100, y: -100 },
                  { x: 100, y: -100 },
                  { x: 100, y: 100 },
                  { x: -100, y: 100 },
                ],
                holes: [],
              },
            ],
          },
        },
        rooms: [
          {
            id: 'room-a',
            type: 'operations',
            name: 'A',
            geometry: { kind: 'rect', x: 0, y: 0, width: 10, height: 10 },
            ports: [
              {
                id: 'port-a',
                side: 'east',
                offset: 0.5,
                mode: 'fixed',
                routeIds: ['route'],
              },
            ],
          },
          {
            id: 'room-b',
            type: 'storage',
            name: 'B',
            geometry: { kind: 'rect', x: 40, y: 0, width: 10, height: 10 },
            ports: [],
          },
        ],
        routes: [
          {
            id: 'route',
            kind: 'corridor',
            layerId: 'routes',
            width: 1,
            clearance: 0,
            startAnchor: { kind: 'roomPort', roomId: 'room-a', portId: 'port-a' },
            endAnchor: { kind: 'free', position: { x: 30, y: 5 } },
            path: {
              kind: 'orthogonal',
              points: [
                { id: 'point-a', position: { x: 10, y: 5 }, locked: false },
                { id: 'point-b', position: { x: 30, y: 5 }, locked: false },
              ],
              segmentIds: ['segment'],
            },
            linkedRouteIds: [],
          },
        ],
        layers: [
          {
            id: 'routes',
            role: 'routes',
            name: 'Routes',
            visible: true,
            locked: false,
            opacity: 1,
            order: 0,
            elements: [{ kind: 'route', id: 'route' }],
          },
        ],
      },
    ],
  })
}

const begin = (mode: 'move' | 'resize') => ({
  deckId: stableId('deck'),
  roomId: stableId('room-a'),
  mode,
})

describe('room transform gesture adapter', () => {
  it('converts canvas transforms to safe canonical fixed-point geometry', () => {
    expect(canvasDeltaToCanonical({ x: 40, y: -20 }, 40)).toEqual({ x: 1024, y: -512 })
    expect(canvasRectToCanonical({ x: 40, y: 20, width: 80, height: 40 }, 40)).toEqual({
      kind: 'rect', x: 1024, y: 512, width: 2048, height: 1024,
    })
    expect(() => canvasDeltaToCanonical({ x: 1, y: 1 }, 0)).toThrow(/grid size/)
  })

  it('replaces move previews from the gesture origin and commits only the final update', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(document())
    let commitCalls = 0
    const commitPreview = store.getState().commitPreview
    store.setState({
      commitPreview: () => {
        commitCalls++
        return commitPreview()
      },
    })
    const gesture = createRoomTransformGestureAdapter(store)

    expect(gesture.begin(begin('move'))).toMatchObject({ mode: 'move', baseHash: expect.any(String) })
    expect(gesture.updateMove({ x: 2, y: 0 })?.status).toBe('ready')
    expect(gesture.updateMove({ x: 5, y: 0 })?.status).toBe('ready')
    expect(gesture.updateMove({ x: 9, y: 0 })?.status).toBe('ready')
    expect(store.getState().preview?.transaction.commands).toEqual([
      {
        type: 'MoveRoom',
        deckId: 'deck',
        roomId: 'room-a',
        delta: { x: 9, y: 0 },
      },
    ])
    expect(store.getState().document!.decks[0].rooms[0].geometry).toMatchObject({ x: 0 })
    expect(store.getState().history).toEqual([])

    expect(gesture.commit()?.status).toBe('ready')
    expect(gesture.commit()).toBeNull()
    expect(commitCalls).toBe(1)
    expect(store.getState().history).toHaveLength(1)
    expect(store.getState().document!.decks[0].rooms[0].geometry).toMatchObject({ x: 9 })
  })

  it('deduplicates an identical snapped move without replacing gesture-owned preview identity', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createDirectRerouteFixture())
    const beginPreview = vi.fn(store.getState().beginPreview)
    store.setState({ beginPreview })
    const gesture = createRoomTransformGestureAdapter(store)
    const snapshot = gesture.begin({
      deckId: stableId('deck-main'), roomId: stableId('room-left'), mode: 'move',
    })!

    expect(gesture.updateMove({ x: 0, y: U })?.status).toBe('ready')
    const preview = store.getState().preview
    const duplicate = gesture.updateMove({ x: 0, y: U })
    expect(duplicate).toMatchObject({
      status: 'noop',
      baseHash: snapshot.baseHash,
      nextHash: preview?.candidateHash,
      candidate: preview?.candidate,
    })

    expect(beginPreview).toHaveBeenCalledTimes(1)
    expect(store.getState().preview).toBe(preview)
    expect(gesture.commit()?.status).toBe('ready')
    expect(store.getState().history).toHaveLength(1)
  })

  it('refuses to begin over a preexisting external preview', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createDirectRerouteFixture())
    expect(store.getState().beginPreview({
      commands: [{
        type: 'MoveRoom',
        deckId: stableId('deck-main'),
        roomId: stableId('room-left'),
        delta: { x: 0, y: U },
      }],
    }).status).toBe('ready')
    const externalPreview = store.getState().preview
    const gesture = createRoomTransformGestureAdapter(store)

    expect(gesture.begin({
      deckId: stableId('deck-main'), roomId: stableId('room-left'), mode: 'move',
    })).toBeNull()
    expect(store.getState().preview).toBe(externalPreview)
  })

  it('terminates before the first update when an external preview appears after begin', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createDirectRerouteFixture())
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin({ deckId: stableId('deck-main'), roomId: stableId('room-left'), mode: 'move' })
    expect(store.getState().beginPreview({
      commands: [{
        type: 'MoveRoom',
        deckId: stableId('deck-main'),
        roomId: stableId('room-left'),
        delta: { x: U, y: U },
      }],
    }).status).toBe('ready')
    const externalPreview = store.getState().preview

    expect(gesture.updateMove({ x: 0, y: U })).toMatchObject({
      status: 'rejected', code: 'stale-preview',
    })
    expect(store.getState().preview).toBe(externalPreview)
    expect(gesture.getActiveGesture()).toBeNull()
  })

  it('clears an owned move preview when the gesture returns to its origin', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createDirectRerouteFixture())
    const beforeJson = normalizedDocumentJson(store.getState().document!)
    const beforeHash = normalizedDocumentHash(store.getState().document!)
    const beginPreview = vi.fn(store.getState().beginPreview)
    store.setState({ beginPreview })
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin({ deckId: stableId('deck-main'), roomId: stableId('room-left'), mode: 'move' })

    expect(gesture.updateMove({ x: 0, y: U })?.status).toBe('ready')
    expect(gesture.updateMove({ x: 0, y: 0 })?.status).toBe('noop')
    expect(beginPreview).toHaveBeenCalledTimes(1)
    expect(store.getState().preview).toBeNull()
    expect(gesture.commit()).toBeNull()
    expect(store.getState().history).toEqual([])
    expect(normalizedDocumentJson(store.getState().document!)).toBe(beforeJson)
    expect(normalizedDocumentHash(store.getState().document!)).toBe(beforeHash)
  })

  it('clears an owned resize preview when the gesture returns to its original rectangle', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createDirectRerouteFixture())
    const beforeJson = normalizedDocumentJson(store.getState().document!)
    const beforeHash = normalizedDocumentHash(store.getState().document!)
    const original = { kind: 'rect' as const, x: 2 * U, y: 3 * U, width: 2 * U, height: 4 * U }
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin({ deckId: stableId('deck-main'), roomId: stableId('room-left'), mode: 'resize' })

    expect(gesture.updateResize({ ...original, y: 4 * U })?.status).toBe('ready')
    expect(gesture.updateResize(original)?.status).toBe('noop')
    expect(store.getState().preview).toBeNull()
    expect(gesture.commit()).toBeNull()
    expect(store.getState().history).toEqual([])
    expect(normalizedDocumentJson(store.getState().document!)).toBe(beforeJson)
    expect(normalizedDocumentHash(store.getState().document!)).toBe(beforeHash)
  })

  it('terminates before updating when an external preview appears after origin cleanup', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createDirectRerouteFixture())
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin({ deckId: stableId('deck-main'), roomId: stableId('room-left'), mode: 'move' })
    expect(gesture.updateMove({ x: 0, y: U })?.status).toBe('ready')
    expect(gesture.updateMove({ x: 0, y: 0 })?.status).toBe('noop')
    expect(store.getState().beginPreview({
      commands: [{
        type: 'MoveRoom',
        deckId: stableId('deck-main'),
        roomId: stableId('room-left'),
        delta: { x: U, y: U },
      }],
    }).status).toBe('ready')
    const externalPreview = store.getState().preview

    expect(gesture.updateMove({ x: 0, y: U })).toMatchObject({
      status: 'rejected', code: 'stale-preview',
    })
    expect(store.getState().preview).toBe(externalPreview)
    expect(gesture.getActiveGesture()).toBeNull()
  })

  it('preserves external diagnostics installed after begin on update', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createDirectRerouteFixture())
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin({ deckId: stableId('deck-main'), roomId: stableId('room-left'), mode: 'move' })
    const externalDiagnostics = [{ code: 'preview-not-started' as const, message: 'external' }]
    store.setState({ diagnostics: externalDiagnostics })

    expect(gesture.updateMove({ x: 0, y: U })).toMatchObject({
      status: 'rejected', code: 'stale-preview',
    })
    expect(store.getState().diagnostics).toBe(externalDiagnostics)
    expect(store.getState().preview).toBeNull()
  })

  it('preserves external diagnostics installed after origin cleanup on cancel', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createDirectRerouteFixture())
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin({ deckId: stableId('deck-main'), roomId: stableId('room-left'), mode: 'move' })
    expect(gesture.updateMove({ x: 0, y: U })?.status).toBe('ready')
    expect(gesture.updateMove({ x: 0, y: 0 })?.status).toBe('noop')
    const externalDiagnostics = [{ code: 'preview-not-started' as const, message: 'external' }]
    store.setState({ diagnostics: externalDiagnostics })

    expect(gesture.cancel('escape')).toBe(false)
    expect(store.getState().diagnostics).toBe(externalDiagnostics)
    expect(store.getState().preview).toBeNull()
    expect(gesture.getActiveGesture()).toBeNull()
  })

  it('releases an owned preview but preserves external diagnostics on cancel mismatch', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createDirectRerouteFixture())
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin({ deckId: stableId('deck-main'), roomId: stableId('room-left'), mode: 'move' })
    expect(gesture.updateMove({ x: 0, y: U })?.status).toBe('ready')
    const externalDiagnostics = [{ code: 'preview-not-started' as const, message: 'external' }]
    store.setState({ diagnostics: externalDiagnostics })

    expect(gesture.cancel('escape')).toBe(false)
    expect(store.getState().preview).toBeNull()
    expect(store.getState().diagnostics).toBe(externalDiagnostics)
    expect(gesture.begin({
      deckId: stableId('deck-main'), roomId: stableId('room-left'), mode: 'move',
    })).not.toBeNull()
    expect(store.getState().diagnostics).toBe(externalDiagnostics)
  })

  it('does not commit an owned preview when external diagnostics replace its generation', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createDirectRerouteFixture())
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin({ deckId: stableId('deck-main'), roomId: stableId('room-left'), mode: 'move' })
    expect(gesture.updateMove({ x: 0, y: U })?.status).toBe('ready')
    const externalDiagnostics = [{ code: 'preview-not-started' as const, message: 'external' }]
    store.setState({ diagnostics: externalDiagnostics })

    expect(gesture.commit()).toBeNull()
    expect(store.getState().preview).toBeNull()
    expect(store.getState().diagnostics).toBe(externalDiagnostics)
    expect(store.getState().history).toEqual([])
  })

  it('releases an owned preview without overwriting external diagnostics on update mismatch', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createDirectRerouteFixture())
    const beginPreview = vi.fn(store.getState().beginPreview)
    store.setState({ beginPreview })
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin({ deckId: stableId('deck-main'), roomId: stableId('room-left'), mode: 'move' })
    expect(gesture.updateMove({ x: 0, y: U })?.status).toBe('ready')
    const externalDiagnostics = [{ code: 'preview-not-started' as const, message: 'external' }]
    store.setState({ diagnostics: externalDiagnostics })

    expect(gesture.updateMove({ x: U, y: U })).toMatchObject({
      status: 'rejected', code: 'stale-preview',
    })
    expect(beginPreview).toHaveBeenCalledTimes(1)
    expect(store.getState().preview).toBeNull()
    expect(store.getState().diagnostics).toBe(externalDiagnostics)
    expect(store.getState().history).toEqual([])
  })

  it('terminates without cancelling an external preview when returning to the gesture origin', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createDirectRerouteFixture())
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin({ deckId: stableId('deck-main'), roomId: stableId('room-left'), mode: 'move' })
    expect(gesture.updateMove({ x: 0, y: U })?.status).toBe('ready')
    expect(store.getState().beginPreview({
      commands: [{
        type: 'MoveRoom',
        deckId: stableId('deck-main'),
        roomId: stableId('room-left'),
        delta: { x: U, y: U },
      }],
    }).status).toBe('ready')
    const externalPreview = store.getState().preview

    expect(gesture.updateMove({ x: 0, y: 0 })).toMatchObject({
      status: 'rejected', code: 'stale-preview',
    })
    expect(store.getState().preview).toBe(externalPreview)
    expect(gesture.getActiveGesture()).toBeNull()
    expect(gesture.commit()).toBeNull()
    expect(store.getState().preview).toBe(externalPreview)
    expect(store.getState().history).toEqual([])
  })

  it('terminates before overwriting an external preview on another nonzero update', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createDirectRerouteFixture())
    const beginPreview = vi.fn(store.getState().beginPreview)
    store.setState({ beginPreview })
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin({ deckId: stableId('deck-main'), roomId: stableId('room-left'), mode: 'move' })
    expect(gesture.updateMove({ x: 0, y: U })?.status).toBe('ready')
    expect(store.getState().beginPreview({
      commands: [{
        type: 'MoveRoom',
        deckId: stableId('deck-main'),
        roomId: stableId('room-left'),
        delta: { x: U, y: U },
      }],
    }).status).toBe('ready')
    const externalPreview = store.getState().preview
    const externalDiagnostics = store.getState().diagnostics

    expect(gesture.updateMove({ x: 0, y: 2 * U })).toMatchObject({
      status: 'rejected', code: 'stale-preview',
    })
    expect(beginPreview).toHaveBeenCalledTimes(2)
    expect(store.getState().preview).toBe(externalPreview)
    expect(store.getState().diagnostics).toBe(externalDiagnostics)
    expect(gesture.getActiveGesture()).toBeNull()
  })

  it.each([
    [
      'move',
      (gesture: ReturnType<typeof createRoomTransformGestureAdapter>) =>
        gesture.updateMove({ x: 0, y: U }),
    ],
    [
      'resize',
      (gesture: ReturnType<typeof createRoomTransformGestureAdapter>) =>
        gesture.updateResize({
          kind: 'rect', x: 2 * U, y: 4 * U, width: 2 * U, height: 4 * U,
        }),
    ],
  ] as const)('%s preview visibly reroutes canonical path IDs and exactly matches commit', (
    mode,
    update,
  ) => {
    const store = createEditorStore()
    const base = createDirectRerouteFixture({ internalLockedPoint: true })
    const baseHash = normalizedDocumentHash(base)
    const locked = base.decks[0].routes[0].path.points.find(point => point.locked)!
    store.getState().bootstrapDocument(base)
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin({
      deckId: stableId('deck-main'), roomId: stableId('room-left'), mode,
    })

    expect(update(gesture)?.status).toBe('ready')
    const preview = store.getState().preview!
    const route = preview.candidate.decks[0].routes.find(value => value.id === 'route-direct')!
    const projected = projectCanonicalDocumentForCanvas(preview.candidate)
      .decks[0].corridors.find(value => value.id === 'route-direct')!
    const projectionScale = CANONICAL_CANVAS_GRID_SIZE / CANONICAL_UNITS_PER_CELL
    const projectedLocked = {
      x: locked.position.x * projectionScale,
      y: locked.position.y * projectionScale,
    }
    expect(route.path.points.length).toBeGreaterThan(2)
    expect(route.path.segmentIds).not.toEqual(['direct-segment-a', 'direct-segment-b'])
    expect(route.path.points.find(point => point.id === locked.id)).toEqual(locked)
    expect(projected.segments.some(segment =>
      (segment.start.x === projectedLocked.x && segment.start.y === projectedLocked.y)
        || (segment.end.x === projectedLocked.x && segment.end.y === projectedLocked.y),
    )).toBe(true)
    expect(store.getState().history).toEqual([])

    expect(gesture.commit()?.status).toBe('ready')
    expect(normalizedDocumentJson(store.getState().document!)).toBe(preview.candidateJson)
    expect(store.getState().history).toHaveLength(1)
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentHash(store.getState().document!)).toBe(baseHash)
  })

  it.each(['escape', 'pointercancel'] as const)(
    '%s cancellation restores exact committed JSON and hash',
    reason => {
      const store = createEditorStore()
      store.getState().bootstrapDocument(document())
      const beforeJson = normalizedDocumentJson(store.getState().document!)
      const beforeHash = normalizedDocumentHash(store.getState().document!)
      const gesture = createRoomTransformGestureAdapter(store)
      gesture.begin(begin('move'))
      gesture.updateMove({ x: 7, y: 0 })

      expect(gesture.cancel(reason)).toBe(true)
      expect(gesture.cancel(reason)).toBe(false)
      expect(store.getState().preview).toBeNull()
      expect(store.getState().history).toEqual([])
      expect(normalizedDocumentJson(store.getState().document!)).toBe(beforeJson)
      expect(normalizedDocumentHash(store.getState().document!)).toBe(beforeHash)
    }
  )

  it('does not cancel a preview that replaced the gesture-owned preview', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(document())
    const first = createRoomTransformGestureAdapter(store)
    first.begin(begin('move'))
    first.updateMove({ x: 2, y: 0 })
    store.getState().beginPreview({
      commands: [{
        type: 'MoveRoom', deckId: stableId('deck'), roomId: stableId('room-a'),
        delta: { x: 5, y: 0 },
      }],
    })
    const externalPreview = store.getState().preview

    expect(first.cancel('escape')).toBe(false)
    expect(store.getState().preview).toBe(externalPreview)
    expect(store.getState().commitPreview().status).toBe('ready')
    expect(store.getState().document!.decks[0].rooms[0].geometry).toMatchObject({ x: 5 })
  })

  it('leaves committed state unchanged when route reconciliation rejects an update', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(document())
    const beforeJson = normalizedDocumentJson(store.getState().document!)
    const beforeHash = normalizedDocumentHash(store.getState().document!)
    const history = store.getState().history
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin(begin('move'))

    expect(gesture.updateMove({ x: 0, y: 1 })).toMatchObject({
      status: 'rejected',
      code: 'route-reconciliation-required',
    })
    expect(gesture.commit()).toBeNull()
    expect(store.getState().history).toBe(history)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(beforeJson)
    expect(normalizedDocumentHash(store.getState().document!)).toBe(beforeHash)
  })

  it('clears owned preview on no-path while retaining full context and committed identity', () => {
    const store = createEditorStore()
    const base = createPinnedStructuralVoidRerouteFixture()
    const revision = (sourceVersion: string) => createMapDocumentV2({
      ...base,
      provenance: { ...base.provenance, sourceVersion },
    })
    store.getState().bootstrapDocument(base)
    expect(store.getState().executeTransaction({
      commands: [{ type: 'ApplyGeneratedMap', document: revision('2') }],
    }).status).toBe('ready')
    expect(store.getState().executeTransaction({
      commands: [{ type: 'ApplyGeneratedMap', document: revision('3') }],
    }).status).toBe('ready')
    expect(store.getState().undo()).toBe(true)
    expect(store.getState().history).toHaveLength(1)
    expect(store.getState().redoHistory).toHaveLength(1)
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin({
      deckId: stableId('deck-main'), roomId: stableId('room-moving'), mode: 'move',
    })
    expect(gesture.updateMove({ x: 0, y: U })?.status).toBe('ready')
    const before = store.getState()

    expect(gesture.updateMove({ x: 0, y: 4 * U })).toMatchObject({
      status: 'rejected',
      code: 'route-no-path',
    })

    expect(store.getState().preview).toBeNull()
    expect(store.getState().document).toBe(before.document)
    expect(store.getState().history).toBe(before.history)
    expect(store.getState().redoHistory).toBe(before.redoHistory)
    expect(store.getState().diagnostics[0]).toMatchObject({
      code: 'route-no-path',
      context: {
        deckId: 'deck-main',
        routeId: 'route-direct',
        reason: 'structural-void',
        blockerEntityIds: ['void-stub'],
        repairHints: ['cancel', 'move-room'],
      },
    })
    expect(gesture.commit()).toBeNull()
  })

  it('clears an owned no-path diagnostic when returning to the gesture origin', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createPinnedStructuralVoidRerouteFixture())
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin({
      deckId: stableId('deck-main'), roomId: stableId('room-moving'), mode: 'move',
    })
    expect(gesture.updateMove({ x: 0, y: 4 * U })).toMatchObject({
      status: 'rejected', code: 'route-no-path',
    })
    expect(store.getState().diagnostics[0]?.code).toBe('route-no-path')

    expect(gesture.updateMove({ x: 0, y: 0 })?.status).toBe('noop')
    expect(store.getState().diagnostics).toEqual([])
    expect(store.getState().preview).toBeNull()
    expect(gesture.commit()).toBeNull()
    expect(store.getState().history).toEqual([])
  })

  it('clears an owned no-path diagnostic on cancellation', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createPinnedStructuralVoidRerouteFixture())
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin({
      deckId: stableId('deck-main'), roomId: stableId('room-moving'), mode: 'move',
    })
    expect(gesture.updateMove({ x: 0, y: 4 * U })).toMatchObject({
      status: 'rejected', code: 'route-no-path',
    })

    expect(gesture.cancel('escape')).toBe(true)
    expect(store.getState().diagnostics).toEqual([])
    expect(store.getState().preview).toBeNull()
  })

  it('replaces an owned no-path diagnostic with a recovered ready preview', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createPinnedStructuralVoidRerouteFixture())
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin({
      deckId: stableId('deck-main'), roomId: stableId('room-moving'), mode: 'move',
    })
    expect(gesture.updateMove({ x: 0, y: 4 * U })).toMatchObject({
      status: 'rejected', code: 'route-no-path',
    })

    expect(gesture.updateMove({ x: 0, y: U })?.status).toBe('ready')
    expect(store.getState().diagnostics).toEqual([])
    expect(store.getState().preview).not.toBeNull()
    expect(gesture.commit()?.status).toBe('ready')
    expect(store.getState().history).toHaveLength(1)
  })

  it('preserves replacement diagnostics and preview when cancelling a rejected gesture', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createPinnedStructuralVoidRerouteFixture())
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin({
      deckId: stableId('deck-main'), roomId: stableId('room-moving'), mode: 'move',
    })
    expect(gesture.updateMove({ x: 0, y: 4 * U })).toMatchObject({
      status: 'rejected', code: 'route-no-path',
    })
    expect(store.getState().beginPreview({
      commands: [{
        type: 'MoveRoom',
        deckId: stableId('deck-main'),
        roomId: stableId('room-moving'),
        delta: { x: 0, y: U },
      }],
    }).status).toBe('ready')
    const externalPreview = store.getState().preview
    const externalDiagnostics = [{ code: 'preview-not-started' as const, message: 'external' }]
    store.setState({ diagnostics: externalDiagnostics })

    expect(gesture.cancel('escape')).toBe(false)
    expect(store.getState().preview).toBe(externalPreview)
    expect(store.getState().diagnostics).toBe(externalDiagnostics)
  })

  it('releases an owned diagnostic but preserves an external preview on mismatch', () => {
    const store = createEditorStore()
    const externalStore = createEditorStore()
    const base = createPinnedStructuralVoidRerouteFixture()
    store.getState().bootstrapDocument(base)
    externalStore.getState().bootstrapDocument(base)
    expect(externalStore.getState().beginPreview({
      commands: [{
        type: 'MoveRoom',
        deckId: stableId('deck-main'),
        roomId: stableId('room-moving'),
        delta: { x: 0, y: U },
      }],
    }).status).toBe('ready')
    const externalPreview = externalStore.getState().preview
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin({
      deckId: stableId('deck-main'), roomId: stableId('room-moving'), mode: 'move',
    })
    expect(gesture.updateMove({ x: 0, y: 4 * U })).toMatchObject({
      status: 'rejected', code: 'route-no-path',
    })
    store.setState({ preview: externalPreview })

    expect(gesture.cancel('escape')).toBe(false)
    expect(store.getState().preview).toBe(externalPreview)
    expect(store.getState().diagnostics).toEqual([])
  })

  it('rejects an update when committed document state changed after begin', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(document())
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin(begin('move'))
    store.getState().executeTransaction({
      commands: [
        {
          type: 'MoveRoom',
          deckId: stableId('deck'),
          roomId: stableId('room-b'),
          delta: { x: 2, y: 0 },
        },
      ],
    })
    const changedHash = normalizedDocumentHash(store.getState().document!)
    const history = store.getState().history

    expect(gesture.updateMove({ x: 5, y: 0 })).toMatchObject({
      status: 'rejected',
      code: 'stale-preview',
    })
    expect(normalizedDocumentHash(store.getState().document!)).toBe(changedHash)
    expect(store.getState().history).toBe(history)
    expect(store.getState().preview).toBeNull()
  })

  it('does not stale when only view state changes', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(document())
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin(begin('move'))
    store.getState().setViewport({ x: 20, y: 30, zoom: 2 })
    store.getState().setSelection({ kind: 'room', ids: [stableId('room-a')] })

    expect(gesture.updateMove({ x: 4, y: 0 })?.status).toBe('ready')
    expect(gesture.commit()?.status).toBe('ready')
    expect(store.getState().history).toHaveLength(1)
    expect(store.getState().viewport).toEqual({ x: 20, y: 30, zoom: 2 })
  })

  it('previews and atomically commits a full rectangular resize', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(document())
    const gesture = createRoomTransformGestureAdapter(store)
    gesture.begin(begin('resize'))
    const geometry = { kind: 'rect' as const, x: -2, y: 0, width: 12, height: 10 }

    expect(gesture.updateResize(geometry)?.status).toBe('ready')
    expect(store.getState().preview?.transaction.commands).toEqual([
      { type: 'ResizeRoom', deckId: 'deck', roomId: 'room-a', geometry },
    ])
    expect(store.getState().history).toEqual([])
    expect(gesture.commit()?.status).toBe('ready')
    expect(store.getState().document!.decks[0].rooms[0].geometry).toEqual(geometry)
    expect(store.getState().history).toHaveLength(1)
  })
})


describe('multiple-object room gestures', () => {
  it('previews corridor movement without a room and commits one reversible history entry', () => {
    const store = createEditorStore(); store.getState().loadDocumentBaseline(createDirectRerouteFixture())
    const before = normalizedDocumentJson(store.getState().document!)
    const gesture = createRoomTransformGestureAdapter(store)
    expect(gesture.begin({ deckId: stableId('deck-main'), mode: 'move', moveCommand: {
      type: 'MoveObjects', deckId: stableId('deck-main'), roomIds: [], annotationIds: [],
      connections: [{ kind: 'route', id: stableId('route-unrelated') }], delta: { x: 0, y: 0 },
    } })).not.toBe(null)
    expect(gesture.updateMove({ x: 0, y: 512 })?.status).toBe('ready')
    expect(gesture.updateMove({ x: 0, y: 1024 })?.status).toBe('ready')
    expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    expect(gesture.commit()?.status).toBe('ready')
    expect(store.getState().history).toHaveLength(1)
    expect(store.getState().document!.decks[0].routes[1].path.points[0].position).toEqual({ x: 1024, y: 5632 })
    store.getState().undo(); expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
  })
  it('cancels a connection preview and rejects a stale connection gesture', () => {
    const store = createEditorStore(); store.getState().loadDocumentBaseline(createDirectRerouteFixture())
    const before = normalizedDocumentJson(store.getState().document!)
    const gesture = createRoomTransformGestureAdapter(store)
    const input = { deckId: stableId('deck-main'), mode: 'move' as const, moveCommand: {
      type: 'MoveObjects' as const, deckId: stableId('deck-main'), roomIds: [], annotationIds: [],
      connections: [{ kind: 'route' as const, id: stableId('route-unrelated') }], delta: { x: 0, y: 0 },
    } }
    gesture.begin(input); gesture.updateMove({ x: 0, y: 512 })
    expect(gesture.cancel('escape')).toBe(true)
    expect(store.getState().preview).toBe(null); expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    gesture.begin(input)
    store.getState().executeTransaction({ commands: [{ type: 'MoveRoom', deckId: stableId('deck-main'), roomId: stableId('room-left'), delta: { x: 0, y: 512 } }] })
    expect(gesture.updateMove({ x: 0, y: 512 })).toMatchObject({ status: 'rejected', code: 'stale-preview' })
    expect(gesture.commit()).toBe(null); expect(store.getState().history).toHaveLength(1)
    expect(gesture.begin({ ...input, moveCommand: { ...input.moveCommand, connections: [{kind:'route',id:stableId('missing')}] } })).toBe(null)
  })
  it('captures the chosen objects once and commits joint movement with one Undo', () => {
    const store = createEditorStore(); store.getState().loadDocumentBaseline(createDirectRerouteFixture())
    const before = normalizedDocumentJson(store.getState().document!)
    const gesture = createRoomTransformGestureAdapter(store)
    const roomIds = [stableId('room-left'), stableId('room-right')]
    gesture.begin({ deckId: stableId('deck-main'), roomId: stableId('room-left'), mode: 'move',
      moveCommand: { type: 'MoveObjects', deckId: stableId('deck-main'), roomIds, annotationIds: [], delta: { x: 0, y: 0 } } })
    roomIds.pop()
    expect(gesture.updateMove({ x: 0, y: 512 })?.status).toBe('ready')
    expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    expect(gesture.commit()?.status).toBe('ready')
    expect(store.getState().document!.decks[0].rooms.map(room => room.geometry)).toEqual([
      { kind: 'rect', x: 1024, y: 2048, width: 1024, height: 2048 },
      { kind: 'rect', x: 6144, y: 2048, width: 1024, height: 2048 },
    ])
    expect(store.getState().history).toHaveLength(1)
    store.getState().undo()
    expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
  })
  it('cancels a joint preview at the origin and preserves an unrelated newer preview', () => {
    const store = createEditorStore(); store.getState().loadDocumentBaseline(createDirectRerouteFixture())
    const gesture = createRoomTransformGestureAdapter(store)
    const input = { deckId: stableId('deck-main'), roomId: stableId('room-left'), mode: 'move' as const,
      moveCommand: { type: 'MoveObjects' as const, deckId: stableId('deck-main'), roomIds: [stableId('room-left'), stableId('room-right')], annotationIds: [], delta: { x: 0, y: 0 } } }
    gesture.begin(input)
    gesture.updateMove({ x: 0, y: 512 })
    expect(gesture.updateMove({ x: 0, y: 0 })?.status).toBe('noop')
    expect(store.getState().preview).toBe(null)
    store.getState().beginPreview({ commands: [{ type: 'MoveRoom', deckId: input.deckId, roomId: input.roomId, delta: { x: 0, y: 512 } }] })
    const external = store.getState().preview
    expect(gesture.updateMove({ x: 0, y: 512 })?.status).toBe('rejected')
    expect(store.getState().preview).toBe(external)
    expect(gesture.commit()).toBe(null)
  })
})
