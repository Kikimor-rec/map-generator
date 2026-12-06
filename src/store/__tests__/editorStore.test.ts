import { describe, expect, it } from 'vitest'
import type { Patch } from 'immer'
import {
  createMapDocumentV2,
  normalizedDocumentHash,
  normalizedDocumentJson,
  stableId,
  type EditorTransaction,
  type MapDocumentV2,
} from '../../domain'
import {
  createDirectRerouteFixture,
  createPinnedStructuralVoidRerouteFixture,
} from '../../testing/canonicalRoutingFixtures'
import { createEditorStore } from '../editorStore'

const U = 512

function document(source = 'base'): MapDocumentV2 {
  return createMapDocumentV2({
    id: 'document',
    archetype: 'ship',
    provenance: { source, sourceVersion: '1', stages: [] },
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

const move = (roomId: string, x: number, y = 0): EditorTransaction => ({
  commands: [
    {
      type: 'MoveRoom',
      deckId: stableId('deck'),
      roomId: stableId(roomId),
      delta: { x, y },
    },
  ],
})

const canonicalMove = (roomId: string, x: number, y = 0): EditorTransaction => ({
  commands: [{
    type: 'MoveRoom',
    deckId: stableId('deck-main'),
    roomId: stableId(roomId),
    delta: { x, y },
  }],
})

describe('canonical editor store', () => {
  it('loads a saved baseline without retaining cross-document history', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(document())
    store.getState().executeTransaction(move('room-a', 5))
    const loaded = document('loaded')

    store.getState().loadDocumentBaseline(loaded)

    expect(normalizedDocumentJson(store.getState().document!)).toBe(normalizedDocumentJson(loaded))
    expect(store.getState().history).toEqual([])
    expect(store.getState().redoHistory).toEqual([])
    expect(store.getState().isDirty).toBe(false)
  })

  it('bootstraps only from null and applies generated maps through one undoable command', () => {
    const store = createEditorStore()
    const base = document()
    const generated = document('generated')

    expect(store.getState().bootstrapDocument(base)).toBe(true)
    expect(store.getState().bootstrapDocument(generated)).toBe(false)
    const result = store.getState().executeTransaction({
      commands: [{ type: 'ApplyGeneratedMap', document: generated }],
    })

    expect(result.status).toBe('ready')
    expect(store.getState().history).toHaveLength(1)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(
      normalizedDocumentJson(generated)
    )
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(normalizedDocumentJson(base))
  })

  it('restores exact JSON/hash using the accepted root-replacement patch limitation', () => {
    const store = createEditorStore()
    const base = document()
    store.getState().bootstrapDocument(base)
    const beforeJson = normalizedDocumentJson(base)
    const beforeHash = normalizedDocumentHash(base)

    expect(store.getState().executeTransaction(move('room-a', 5)).status).toBe('ready')
    const moved = store.getState().document!
    const afterJson = normalizedDocumentJson(moved)
    const afterHash = normalizedDocumentHash(moved)
    const entry = store.getState().history[0]
    expect(entry).toMatchObject({ beforeJson, beforeHash, afterJson, afterHash })
    expect(entry.patches.length).toBeGreaterThan(0)
    expect(entry.inversePatches.length).toBeGreaterThan(0)
    expect(entry.patches[0]).toMatchObject({ op: 'replace', path: [] })

    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(beforeJson)
    expect(normalizedDocumentHash(store.getState().document!)).toBe(beforeHash)
    expect(store.getState().isDirty).toBe(false)
    expect(store.getState().redo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(afterJson)
    expect(normalizedDocumentHash(store.getState().document!)).toBe(afterHash)
  })

  it('commits a multi-command transaction atomically as one history entry', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(document())
    const transaction: EditorTransaction = {
      commands: [...move('room-a', 5).commands, ...move('room-b', -5).commands],
    }

    expect(store.getState().executeTransaction(transaction).status).toBe('ready')
    expect(store.getState().history).toHaveLength(1)
    expect(store.getState().document!.decks[0].rooms[0].geometry).toMatchObject({ x: 5 })
    expect(store.getState().document!.decks[0].rooms[1].geometry).toMatchObject({ x: 35 })
    store.getState().undo()
    expect(store.getState().document!.decks[0].rooms[0].geometry).toMatchObject({ x: 0 })
    expect(store.getState().document!.decks[0].rooms[1].geometry).toMatchObject({ x: 40 })
  })

  it('publishes none of a multi-command transaction when a later command rejects', () => {
    const store = createEditorStore()
    const base = document()
    store.getState().bootstrapDocument(base)
    const result = store.getState().executeTransaction({
      commands: [
        ...move('room-b', 5).commands,
        ...move('room-a', 0, 1).commands,
      ],
    })

    expect(result).toMatchObject({ status: 'rejected', commandIndex: 1 })
    expect(normalizedDocumentJson(store.getState().document!)).toBe(normalizedDocumentJson(base))
    expect(store.getState().history).toEqual([])
  })

  it('preserves redo for no-op and rejected execution, then clears it on a commit', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(document())
    store.getState().executeTransaction(move('room-a', 5))
    store.getState().undo()
    const redo = store.getState().redoHistory

    expect(store.getState().executeTransaction(move('room-a', 0)).status).toBe('noop')
    expect(store.getState().redoHistory).toBe(redo)
    expect(store.getState().executeTransaction(move('room-a', 0, 1))).toMatchObject({
      status: 'rejected',
      code: 'route-reconciliation-required',
    })
    expect(store.getState().redoHistory).toBe(redo)

    expect(store.getState().executeTransaction(move('room-b', 2)).status).toBe('ready')
    expect(store.getState().redoHistory).toEqual([])
  })

  it('keeps view updates outside document history', () => {
    const store = createEditorStore()
    const base = document()
    store.getState().bootstrapDocument(base)
    const hash = normalizedDocumentHash(base)

    store.getState().setActiveDeckId(stableId('deck'))
    store.getState().setViewport({ x: 12, zoom: 2 })
    store.getState().setSelection({ kind: 'room', ids: [stableId('room-a')] })
    store.getState().setHover({ kind: 'room', id: stableId('room-b') })

    expect(store.getState().viewport).toEqual({ x: 12, y: 0, zoom: 2 })
    expect(store.getState().history).toEqual([])
    expect(normalizedDocumentHash(store.getState().document!)).toBe(hash)
  })

  it('reconciles transient entity references and clears previews on every publish', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(document())
    store.getState().setActiveDeckId(stableId('missing-deck'))
    store.getState().setSelection({ kind: 'room', ids: [stableId('missing-room')] })
    store.getState().setHover({ kind: 'route', id: stableId('missing-route') })
    store.getState().beginPreview(move('room-a', 5))

    store.getState().executeTransaction(move('room-b', 2))
    expect(store.getState().activeDeckId).toBe('deck')
    expect(store.getState().selection).toBeNull()
    expect(store.getState().hover).toBeNull()
    expect(store.getState().preview).toBeNull()

    store.getState().beginPreview(move('room-a', 5))
    store.getState().undo()
    expect(store.getState().preview).toBeNull()
    store.getState().beginPreview(move('room-a', 5))
    store.getState().redo()
    expect(store.getState().preview).toBeNull()
  })

  it('computes dirty state from the saved normalized JSON baseline', () => {
    const store = createEditorStore()
    const base = document()
    store.getState().bootstrapDocument(base)
    expect(store.getState().savedDocumentJson).toBe(normalizedDocumentJson(base))
    expect(store.getState().isDirty).toBe(false)

    store.getState().executeTransaction(move('room-b', 2))
    expect(store.getState().isDirty).toBe(true)
    store.getState().markSaved()
    const saved = normalizedDocumentJson(store.getState().document!)
    expect(store.getState().savedDocumentJson).toBe(saved)
    expect(store.getState().isDirty).toBe(false)

    store.getState().undo()
    expect(store.getState().isDirty).toBe(true)
    store.getState().redo()
    expect(store.getState().isDirty).toBe(false)
  })

  it('previews detached candidates and cancels without changing the document', () => {
    const store = createEditorStore()
    const base = document()
    store.getState().bootstrapDocument(base)
    const hash = normalizedDocumentHash(base)

    expect(store.getState().beginPreview(move('room-a', 5)).status).toBe('ready')
    expect(store.getState().preview?.candidateHash).not.toBe(hash)
    expect(normalizedDocumentHash(store.getState().document!)).toBe(hash)
    expect(store.getState().history).toEqual([])
    store.getState().cancelPreview()
    expect(store.getState().preview).toBeNull()
    expect(normalizedDocumentHash(store.getState().document!)).toBe(hash)
  })

  it.each([
    ['move', canonicalMove('room-left', 0, U)],
    ['resize', {
      commands: [{
        type: 'ResizeRoom' as const,
        deckId: stableId('deck-main'),
        roomId: stableId('room-left'),
        geometry: { kind: 'rect' as const, x: 2 * U, y: 4 * U, width: 2 * U, height: 4 * U },
      }],
    }],
  ] as const)('commits an internal-lock %s preview once and undo restores the initial fingerprint', (_, transaction) => {
    const store = createEditorStore()
    const base = createDirectRerouteFixture({ internalLockedPoint: true })
    const beforeJson = normalizedDocumentJson(base)
    const beforeHash = normalizedDocumentHash(base)
    const lockedBefore = base.decks[0].routes[0].path.points.find(point => point.locked)!
    store.getState().bootstrapDocument(base)

    expect(store.getState().beginPreview(transaction).status).toBe('ready')
    const preview = store.getState().preview!
    const rerouted = preview.candidate.decks[0].routes.find(route => route.id === 'route-direct')!
    const lockedAfter = rerouted.path.points.find(point => point.id === lockedBefore.id)!
    expect(rerouted.path.points.length).toBeGreaterThan(2)
    expect(rerouted.path.segmentIds).not.toEqual(['direct-segment-a', 'direct-segment-b'])
    expect(JSON.stringify(lockedAfter)).toBe(JSON.stringify(lockedBefore))
    expect(store.getState().history).toEqual([])

    expect(store.getState().commitPreview().status).toBe('ready')
    expect(normalizedDocumentJson(store.getState().document!)).toBe(preview.candidateJson)
    expect(store.getState().history).toHaveLength(1)
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(beforeJson)
    expect(normalizedDocumentHash(store.getState().document!)).toBe(beforeHash)
  })

  it('keeps committed state references and full span context when a locked span preview fails', () => {
    const store = createEditorStore()
    const base = createDirectRerouteFixture({
      internalLockedPoint: true,
      collisionOnlyRoute: true,
    })
    store.getState().bootstrapDocument(base)
    const before = store.getState()

    const result = store.getState().beginPreview(canonicalMove('room-left', 4 * U))

    expect(result).toMatchObject({
      status: 'rejected',
      code: 'route-no-path',
      context: {
        deckId: 'deck-main',
        routeId: 'route-direct',
        span: { start: { x: 8 * U, y: 5 * U }, end: { x: 8 * U, y: 5 * U } },
        reason: 'obstacle',
        blockerEntityIds: [],
        repairHints: ['cancel', 'move-room'],
      },
    })
    expect(store.getState().preview).toBeNull()
    expect(store.getState().document).toBe(before.document)
    expect(store.getState().history).toBe(before.history)
    expect(store.getState().redoHistory).toBe(before.redoHistory)
    expect(store.getState().diagnostics[0]).toMatchObject({
      code: 'route-no-path',
      context: result.status === 'rejected' ? result.context : undefined,
    })
  })

  it('preserves an existing preview object when a prepared preview update is a no-op', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createDirectRerouteFixture())
    expect(store.getState().beginPreview(canonicalMove('room-left', 0, U)).status).toBe('ready')
    const preview = store.getState().preview

    expect(store.getState().beginPreview(canonicalMove('room-left', 0, 0)).status).toBe('noop')
    expect(store.getState().preview).toBe(preview)
    expect(store.getState().history).toEqual([])
  })

  it('clears a rejected reroute preview without changing committed or history references', () => {
    const store = createEditorStore()
    const base = createPinnedStructuralVoidRerouteFixture()
    store.getState().bootstrapDocument(base)
    expect(store.getState().beginPreview(canonicalMove('room-moving', 0, U)).status).toBe('ready')
    const before = store.getState()

    const result = store.getState().beginPreview(canonicalMove('room-moving', 0, 4 * U))

    expect(result).toMatchObject({
      status: 'rejected',
      code: 'route-no-path',
      context: {
        deckId: 'deck-main',
        routeId: 'route-direct',
        span: { start: { x: 3072, y: 5120 }, end: { x: 5120, y: 3072 } },
        reason: 'structural-void',
        blockerEntityIds: ['void-stub'],
        repairHints: ['cancel', 'move-room'],
      },
    })
    expect(store.getState().preview).toBeNull()
    expect(store.getState().document).toBe(before.document)
    expect(store.getState().history).toBe(before.history)
    expect(store.getState().redoHistory).toBe(before.redoHistory)
    expect(store.getState().diagnostics[0]).toMatchObject({
      code: 'route-no-path',
      context: result.status === 'rejected' ? result.context : undefined,
    })
  })

  it('does not fabricate structured context for non-route failures', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createDirectRerouteFixture())

    const result = store.getState().beginPreview({ commands: [] })

    expect(result).toMatchObject({ status: 'rejected', code: 'empty-transaction' })
    expect(result).not.toHaveProperty('context')
    expect(store.getState().diagnostics[0]).not.toHaveProperty('context')
  })

  it('copies structured no-path context through rejected execution diagnostics', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(createPinnedStructuralVoidRerouteFixture())

    const result = store.getState().executeTransaction(canonicalMove('room-moving', 0, 4 * U))

    expect(result).toMatchObject({
      status: 'rejected',
      code: 'route-no-path',
      context: { routeId: 'route-direct', reason: 'structural-void' },
    })
    expect(store.getState().diagnostics[0]).toMatchObject({
      code: 'route-no-path',
      context: { routeId: 'route-direct', reason: 'structural-void' },
    })
  })

  it('commits a preview once and rejects stale or route-reconciliation previews safely', () => {
    const committed = createEditorStore()
    committed.getState().bootstrapDocument(document())
    committed.getState().beginPreview(move('room-a', 5))
    expect(committed.getState().commitPreview().status).toBe('ready')
    expect(committed.getState().history).toHaveLength(1)
    expect(committed.getState().preview).toBeNull()

    const stale = createEditorStore()
    stale.getState().bootstrapDocument(document())
    stale.getState().beginPreview(move('room-a', 5))
    const changed = createEditorStore()
    changed.getState().bootstrapDocument(document())
    changed.getState().executeTransaction(move('room-b', 2))
    stale.setState({
      document: changed.getState().document,
      dependencyIndex: changed.getState().dependencyIndex,
    })
    const staleHash = normalizedDocumentHash(stale.getState().document!)
    const staleHistory = stale.getState().history
    expect(stale.getState().commitPreview()).toMatchObject({
      status: 'rejected',
      code: 'stale-preview',
    })
    expect(normalizedDocumentHash(stale.getState().document!)).toBe(staleHash)
    expect(stale.getState().history).toBe(staleHistory)

    const rejected = createEditorStore()
    rejected.getState().bootstrapDocument(document())
    const rejectedHash = normalizedDocumentHash(rejected.getState().document!)
    expect(rejected.getState().beginPreview(move('room-a', 0, 1))).toMatchObject({
      status: 'rejected',
      code: 'route-reconciliation-required',
    })
    expect(rejected.getState().diagnostics[0]?.code).toBe('route-reconciliation-required')
    expect(normalizedDocumentHash(rejected.getState().document!)).toBe(rejectedHash)
    expect(rejected.getState().history).toEqual([])
  })

  it('discards an active preview when a command is rejected', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(document())
    expect(store.getState().beginPreview(move('room-a', 5)).status).toBe('ready')

    expect(store.getState().executeTransaction(move('room-a', 0, 1))).toMatchObject({
      status: 'rejected',
      code: 'route-reconciliation-required',
    })
    expect(store.getState().preview).toBeNull()
    expect(store.getState().commitPreview()).toMatchObject({
      status: 'rejected',
      code: 'preview-not-started',
    })
    expect(store.getState().history).toEqual([])
  })

  it('rebuilds the dependency index after each document change', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(document())
    const initial = store.getState().dependencyIndex!
    expect(initial.routesAffectedByRoom(stableId('deck'), stableId('room-a'))).toEqual(['route'])

    store.getState().executeTransaction(move('room-a', 5))
    const moved = store.getState().dependencyIndex!
    expect(moved).not.toBe(initial)
    expect(moved.routesAffectedByRoom(stableId('deck'), stableId('room-a'))).toEqual(['route'])

    store.getState().undo()
    const undone = store.getState().dependencyIndex!
    expect(undone).not.toBe(moved)
    store.getState().redo()
    expect(store.getState().dependencyIndex).not.toBe(undone)
  })

  it('caps committed history at 50 entries', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(document())
    for (let index = 0; index < 51; index++) {
      const delta = index % 2 === 0 ? 1 : -1
      expect(store.getState().executeTransaction(move('room-b', delta)).status).toBe('ready')
    }

    expect(store.getState().history).toHaveLength(50)
    expect(store.getState().history[0].beforeJson).not.toBe(normalizedDocumentJson(document()))
  })

  it('undoes newest-first and redoes oldest-undone-first across multiple entries', () => {
    const store = createEditorStore()
    store.getState().bootstrapDocument(document())
    const roomX = () => {
      const geometry = store.getState().document!.decks[0].rooms[1].geometry
      expect(geometry.kind).toBe('rect')
      return geometry.kind === 'rect' ? geometry.x : -1
    }
    store.getState().executeTransaction(move('room-b', 1))
    store.getState().executeTransaction(move('room-b', 2))
    store.getState().executeTransaction(move('room-b', 3))
    expect(roomX()).toBe(46)

    expect(store.getState().undo()).toBe(true)
    expect(roomX()).toBe(43)
    expect(store.getState().undo()).toBe(true)
    expect(roomX()).toBe(41)
    expect(store.getState().undo()).toBe(true)
    expect(roomX()).toBe(40)

    expect(store.getState().redo()).toBe(true)
    expect(roomX()).toBe(41)
    expect(store.getState().redo()).toBe(true)
    expect(roomX()).toBe(43)
    expect(store.getState().redo()).toBe(true)
    expect(roomX()).toBe(46)
  })

  it('changes only diagnostics when history fingerprints or patches do not verify', () => {
    const undoStore = createEditorStore()
    undoStore.getState().bootstrapDocument(document())
    undoStore.getState().executeTransaction(move('room-a', 5))
    const entry = undoStore.getState().history[0]
    undoStore.setState({ history: [{ ...entry, afterHash: '00000000' }] })
    const beforeBadFingerprint = undoStore.getState()
    expect(undoStore.getState().undo()).toBe(false)
    expect(undoStore.getState().document).toBe(beforeBadFingerprint.document)
    expect(undoStore.getState().history).toBe(beforeBadFingerprint.history)
    expect(undoStore.getState().redoHistory).toBe(beforeBadFingerprint.redoHistory)
    expect(undoStore.getState().diagnostics[0]?.code).toBe('undo-fingerprint-mismatch')

    undoStore.setState({ history: [{ ...entry, inversePatches: [] }] })
    const beforeBadPatch = undoStore.getState()
    expect(undoStore.getState().undo()).toBe(false)
    expect(undoStore.getState().document).toBe(beforeBadPatch.document)
    expect(undoStore.getState().history).toBe(beforeBadPatch.history)
    expect(undoStore.getState().redoHistory).toBe(beforeBadPatch.redoHistory)
    expect(undoStore.getState().diagnostics[0]?.code).toBe('undo-fingerprint-mismatch')

    const invalidRootPatch: Patch = { op: 'replace', path: [], value: null }
    undoStore.setState({ history: [{ ...entry, inversePatches: [invalidRootPatch] }] })
    const beforeInvalidUndoPatch = undoStore.getState()
    expect(undoStore.getState().undo()).toBe(false)
    expect(undoStore.getState().document).toBe(beforeInvalidUndoPatch.document)
    expect(undoStore.getState().history).toBe(beforeInvalidUndoPatch.history)
    expect(undoStore.getState().diagnostics[0]?.code).toBe('undo-patch-failed')

    const redoStore = createEditorStore()
    redoStore.getState().bootstrapDocument(document())
    redoStore.getState().executeTransaction(move('room-a', 5))
    redoStore.getState().undo()
    const redoEntry = redoStore.getState().redoHistory[0]
    redoStore.setState({ redoHistory: [{ ...redoEntry, beforeJson: '{}' }] })
    const beforeBadRedo = redoStore.getState()
    expect(redoStore.getState().redo()).toBe(false)
    expect(redoStore.getState().document).toBe(beforeBadRedo.document)
    expect(redoStore.getState().history).toBe(beforeBadRedo.history)
    expect(redoStore.getState().redoHistory).toBe(beforeBadRedo.redoHistory)
    expect(redoStore.getState().diagnostics[0]?.code).toBe('redo-fingerprint-mismatch')

    redoStore.setState({ redoHistory: [{ ...redoEntry, patches: [invalidRootPatch] }] })
    const beforeInvalidRedoPatch = redoStore.getState()
    expect(redoStore.getState().redo()).toBe(false)
    expect(redoStore.getState().document).toBe(beforeInvalidRedoPatch.document)
    expect(redoStore.getState().redoHistory).toBe(beforeInvalidRedoPatch.redoHistory)
    expect(redoStore.getState().diagnostics[0]?.code).toBe('redo-patch-failed')
  })
})
