import { describe, expect, it } from 'vitest'

import {
  createMapDocumentV2,
  normalizedDocumentHash,
  normalizedDocumentJson,
  prepareEditorTransaction,
  stableId,
  type EditorTransaction,
  type MapDocumentV2,
} from '../../domain'
import { generateMap } from '../../generators'
import { importGeneratedMap, parseMapDocumentV2Json } from '../../persistence'
import { GENERATION_CORPUS } from '../../testing/generationCorpus'
import {
  applyGeneratedMapToEditor,
  createBlankCanonicalDocument,
  openCanonicalDocumentJson,
  restoreCanonicalAutosave,
  saveCanonicalDocument,
} from '../editorDocumentController'
import { createEditorStore } from '../editorStore'

function generateDocument(index = 0) {
  const generated = generateMap(GENERATION_CORPUS[index].request)
  if (!generated.success || !generated.map) throw new Error('Generation fixture failed')
  const imported = importGeneratedMap({ format: 'map-json-v1', map: generated.map })
  if (!imported.success) throw new Error(JSON.stringify(imported.diagnostics))
  return { map: generated.map, document: imported.document }
}

function alignedMove(document: MapDocumentV2): EditorTransaction {
  const deck = document.decks[0]
  for (const room of deck.rooms.filter(candidate =>
    candidate.ports.some(port => port.routeIds.length > 0)
  )) {
    for (const delta of [{ x: 1024, y: 0 }, { x: -1024, y: 0 }, { x: 0, y: 1024 }, { x: 0, y: -1024 }]) {
      const transaction: EditorTransaction = {
        commands: [{ type: 'MoveRoom', deckId: deck.id, roomId: room.id, delta }],
      }
      if (prepareEditorTransaction(document, transaction).status === 'ready') return transaction
    }
  }
  throw new Error('Generated fixture has no attached room supporting an aligned move')
}

function bootstrapVariant(document: MapDocumentV2): MapDocumentV2 {
  return createMapDocumentV2({
    ...document,
    id: stableId(`${document.id}-bootstrap`),
    provenance: { ...document.provenance, source: 'controller-test-bootstrap' },
  })
}

describe.each(GENERATION_CORPUS)('editor production boundary: $id', fixture => {
  it('imports, applies and exactly restores the imported document after an aligned move', () => {
    const generated = generateMap(fixture.request)
    if (!generated.success || !generated.map) throw new Error('Generation fixture failed')
    const imported = importGeneratedMap({ format: 'map-json-v1', map: generated.map })
    if (!imported.success) throw new Error(JSON.stringify(imported.diagnostics))
    const store = createEditorStore()
    store.getState().bootstrapDocument(bootstrapVariant(imported.document))

    expect(applyGeneratedMapToEditor(store, generated.map)).toMatchObject({ status: 'ready' })
    expect(store.getState().history).toHaveLength(1)
    const importedJson = normalizedDocumentJson(imported.document)
    const importedHash = normalizedDocumentHash(imported.document)
    const pressure = structuredClone(imported.document.decks[0].pressure)
    const stableIds = imported.document.decks[0].rooms.map(room => room.id)

    expect(store.getState().executeTransaction(alignedMove(imported.document))).toMatchObject({ status: 'ready' })
    expect(store.getState().document!.decks[0].pressure).toEqual(pressure)
    expect(store.getState().document!.decks[0].rooms.map(room => room.id)).toEqual(stableIds)
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(importedJson)
    expect(normalizedDocumentHash(store.getState().document!)).toBe(importedHash)
  })
})

const pinnedMoveJourneys = [
  {
    fixtureId: 'ship-courier-xs',
    deckId: stableId('mapjson-deck-223bbbcb'),
    roomId: stableId('room-83fa7d9b'),
    delta: { x: 0, y: -512 },
    dirtyRouteIds: [stableId('corridor-edge-12')],
    lockedPoint: {
      id: stableId('task4-ship-courier-locked-point'),
      position: { x: 8192, y: 29184 },
      locked: false,
    },
    insertedSegmentId: stableId('task4-ship-courier-segment'),
  },
  {
    fixtureId: 'station-research-xs',
    deckId: stableId('mapjson-deck-496125f7'),
    roomId: stableId('room-1189384'),
    delta: { x: 512, y: 0 },
    dirtyRouteIds: [stableId('corridor-edge-0')],
    lockedPoint: {
      id: stableId('task4-station-research-locked-point'),
      position: { x: 12800, y: 7168 },
      locked: false,
    },
    insertedSegmentId: stableId('task4-station-research-segment'),
  },
  {
    fixtureId: 'outpost-mining-xs',
    deckId: stableId('mapjson-deck-2e8a8adc'),
    roomId: stableId('room-eecb6a29'),
    delta: { x: 0, y: -512 },
    dirtyRouteIds: [stableId('corridor-edge-40')],
    lockedPoint: {
      id: stableId('path-point-corridor-edge-40-1'),
      position: { x: 11776, y: 13824 },
      locked: false,
    },
  },
] as const

const pinnedResizeJourney = {
  fixtureId: 'station-research-xs',
  deckId: stableId('mapjson-deck-496125f7'),
  roomId: stableId('room-1189384'),
  geometry: { kind: 'rect', x: 11264, y: 3072, width: 2048, height: 3072 },
  dirtyRouteIds: [stableId('corridor-edge-0')],
} as const

function appliedCorpusStore(fixtureId: string) {
  const fixture = GENERATION_CORPUS.find(candidate => candidate.id === fixtureId)
  if (!fixture) throw new Error(`Unknown generation fixture ${fixtureId}`)
  const generated = generateMap(fixture.request)
  if (!generated.success || !generated.map) throw new Error(`Generation fixture ${fixtureId} failed`)
  const imported = importGeneratedMap({ format: 'map-json-v1', map: generated.map })
  if (!imported.success) throw new Error(JSON.stringify(imported.diagnostics))
  const store = createEditorStore()
  store.getState().bootstrapDocument(createBlankCanonicalDocument())
  expect(applyGeneratedMapToEditor(store, generated.map)).toMatchObject({ status: 'ready' })
  expect(normalizedDocumentJson(store.getState().document!))
    .toBe(normalizedDocumentJson(imported.document))
  return store
}

function appliedLockedCorpusStore(pin: (typeof pinnedMoveJourneys)[number]) {
  const fixture = GENERATION_CORPUS.find(candidate => candidate.id === pin.fixtureId)
  if (!fixture) throw new Error(`Unknown generation fixture ${pin.fixtureId}`)
  const generated = generateMap(fixture.request)
  if (!generated.success || !generated.map) throw new Error(`Generation fixture ${pin.fixtureId} failed`)
  const imported = importGeneratedMap({ format: 'map-json-v1', map: generated.map })
  if (!imported.success) throw new Error(JSON.stringify(imported.diagnostics))
  const lockedPoint = { ...pin.lockedPoint, locked: true }
  const lockedDocument = createMapDocumentV2({
    ...imported.document,
    decks: imported.document.decks.map(deck => deck.id !== pin.deckId ? deck : {
      ...deck,
      routes: deck.routes.map(route => {
        if (route.id !== pin.dirtyRouteIds[0]) return route
        const pointIndex = route.path.points.findIndex(point => point.id === lockedPoint.id)
        return {
          ...route,
          path: pointIndex >= 0 ? {
            ...route.path,
            points: route.path.points.map(point => point.id === lockedPoint.id ? lockedPoint : point),
          } : {
            ...route.path,
            points: [route.path.points[0], lockedPoint, ...route.path.points.slice(1)],
            segmentIds: [route.path.segmentIds[0], pin.insertedSegmentId, ...route.path.segmentIds.slice(1)],
          },
        }
      }),
    }),
  })
  const store = createEditorStore()
  store.getState().bootstrapDocument(createBlankCanonicalDocument())
  expect(applyGeneratedMapToEditor(store, generated.map)).toMatchObject({ status: 'ready' })
  store.getState().loadDocumentBaseline(lockedDocument)
  expect(normalizedDocumentJson(store.getState().document!)).toBe(normalizedDocumentJson(lockedDocument))
  return { store, lockedPoint }
}

function assertPinnedPreviewCommitUndo(
  fixtureId: string,
  deckId: ReturnType<typeof stableId>,
  dirtyRouteIds: readonly ReturnType<typeof stableId>[],
  transaction: EditorTransaction,
) {
  const store = appliedCorpusStore(fixtureId)
  const initialDocument = store.getState().document!
  const initialHash = normalizedDocumentHash(initialDocument)
  const initialHistoryLength = store.getState().history.length
  const initialDeck = initialDocument.decks.find(deck => deck.id === deckId)
  if (!initialDeck) throw new Error(`Missing pinned deck ${deckId}`)
  const initialRouteJson = new Map(initialDeck.routes.map(route => [route.id, JSON.stringify(route)]))

  const previewResult = store.getState().beginPreview(transaction)
  if (previewResult.status === 'rejected') throw new Error(JSON.stringify(previewResult))
  expect(previewResult).toMatchObject({ status: 'ready' })
  expect(store.getState().history).toHaveLength(initialHistoryLength)
  const preview = store.getState().preview
  if (!preview) throw new Error('Pinned journey did not create a preview')
  const previewDeck = preview.candidate.decks.find(deck => deck.id === deckId)!
  const changedRouteIds = previewDeck.routes
    .filter(route => initialRouteJson.get(route.id) !== JSON.stringify(route))
    .map(route => route.id)
    .sort()
  expect(changedRouteIds).toEqual([...dirtyRouteIds].sort())

  const previewJson = preview.candidateJson
  const previewDirtyRouteJson = new Map(dirtyRouteIds.map(routeId => [
    routeId,
    JSON.stringify(previewDeck.routes.find(route => route.id === routeId)),
  ]))
  expect(store.getState().commitPreview()).toMatchObject({ status: 'ready' })
  const committed = store.getState().document!
  const committedDeck = committed.decks.find(deck => deck.id === deckId)!

  expect(normalizedDocumentJson(committed)).toBe(previewJson)
  expect(store.getState().history).toHaveLength(initialHistoryLength + 1)
  expect(store.getState().history.at(-1)?.transaction).toEqual(transaction)
  for (const route of committedDeck.routes) {
    if (dirtyRouteIds.includes(route.id)) {
      expect(JSON.stringify(route)).toBe(previewDirtyRouteJson.get(route.id))
    } else {
      expect(JSON.stringify(route)).toBe(initialRouteJson.get(route.id))
    }
  }

  expect(store.getState().undo()).toBe(true)
  expect(normalizedDocumentHash(store.getState().document!)).toBe(initialHash)
}

describe('pinned generated direct room rerouting journeys', () => {
  it.each(pinnedMoveJourneys)(
    '$fixtureId previews, commits only the pinned dirty route, and undoes exactly',
    pin => {
      assertPinnedPreviewCommitUndo(pin.fixtureId, pin.deckId, pin.dirtyRouteIds, {
        commands: [{
          type: 'MoveRoom',
          deckId: pin.deckId,
          roomId: pin.roomId,
          delta: pin.delta,
        }],
      })
    },
  )

  it('previews, commits and undoes the pinned station resize', () => {
    assertPinnedPreviewCommitUndo(
      pinnedResizeJourney.fixtureId,
      pinnedResizeJourney.deckId,
      pinnedResizeJourney.dirtyRouteIds,
      {
        commands: [{
          type: 'ResizeRoom',
          deckId: pinnedResizeJourney.deckId,
          roomId: pinnedResizeJourney.roomId,
          geometry: pinnedResizeJourney.geometry,
        }],
      },
    )
  })
})

describe('pinned generated locked-waypoint rerouting journeys', () => {
  it.each(pinnedMoveJourneys)(
    '$fixtureId preserves its internal locked point through preview, commit, and undo',
    pin => {
      const { store, lockedPoint } = appliedLockedCorpusStore(pin)
      const initialDocument = store.getState().document!
      const initialHash = normalizedDocumentHash(initialDocument)
      const initialHistoryLength = store.getState().history.length
      const initialDeck = initialDocument.decks.find(deck => deck.id === pin.deckId)!
      const initialRouteJson = new Map(initialDeck.routes.map(route => [route.id, JSON.stringify(route)]))
      const initialDirtyRoute = initialDeck.routes.find(route => route.id === pin.dirtyRouteIds[0])!
      const lockedPointJson = JSON.stringify(lockedPoint)
      const initialAutomaticPositions = initialDirtyRoute.path.points
        .filter(point => point.id !== lockedPoint.id)
        .map(point => point.position)
      const transaction: EditorTransaction = { commands: [{
        type: 'MoveRoom',
        deckId: pin.deckId,
        roomId: pin.roomId,
        delta: pin.delta,
      }] }

      const previewResult = store.getState().beginPreview(transaction)
      if (previewResult.status === 'rejected') throw new Error(JSON.stringify(previewResult))
      expect(previewResult).toMatchObject({ status: 'ready' })
      expect(store.getState().history).toHaveLength(initialHistoryLength)
      const preview = store.getState().preview!
      const previewDeck = preview.candidate.decks.find(deck => deck.id === pin.deckId)!
      const previewRoute = previewDeck.routes.find(route => route.id === pin.dirtyRouteIds[0])!
      expect(previewRoute.path.points
        .filter(point => point.id !== lockedPoint.id)
        .map(point => point.position)).not.toEqual(initialAutomaticPositions)
      expect(JSON.stringify(previewRoute.path.points.find(point => point.id === lockedPoint.id)))
        .toBe(lockedPointJson)

      const previewPathJson = JSON.stringify(previewRoute.path)
      expect(store.getState().commitPreview()).toMatchObject({ status: 'ready' })
      const committed = store.getState().document!
      const committedDeck = committed.decks.find(deck => deck.id === pin.deckId)!
      expect(JSON.stringify(committedDeck.routes.find(route => route.id === pin.dirtyRouteIds[0])!.path))
        .toBe(previewPathJson)
      for (const route of committedDeck.routes) {
        if (!pin.dirtyRouteIds.includes(route.id)) {
          expect(JSON.stringify(route)).toBe(initialRouteJson.get(route.id))
        }
      }
      expect(store.getState().history).toHaveLength(initialHistoryLength + 1)
      expect(store.getState().undo()).toBe(true)
      expect(normalizedDocumentHash(store.getState().document!)).toBe(initialHash)
    },
  )

  it('reports the exact blocked station locked span without committing document or history', () => {
    const pin = pinnedMoveJourneys[1]
    const { store, lockedPoint } = appliedLockedCorpusStore(pin)
    const before = store.getState()

    expect(store.getState().beginPreview({ commands: [{
      type: 'MoveRoom',
      deckId: pin.deckId,
      roomId: pin.roomId,
      delta: { x: 2048, y: 0 },
    }] })).toMatchObject({
      status: 'rejected',
      code: 'route-no-path',
      context: {
        deckId: pin.deckId,
        routeId: pin.dirtyRouteIds[0],
        span: { start: { x: 14848, y: 6144 }, end: lockedPoint.position },
        reason: 'blocked-stub',
        blockerEntityIds: [stableId('room-1189385')],
        repairHints: ['cancel', 'move-room'],
      },
    })
    const after = store.getState()
    expect(after.document).toBe(before.document)
    expect(after.history).toBe(before.history)
    expect(after.preview).toBeNull()
  })
})

describe('canonical document controller failures and persistence', () => {
  it('creates a valid blank baseline so the first generated apply is undoable', () => {
    const { map } = generateDocument()
    const store = createEditorStore()
    const blank = createBlankCanonicalDocument()
    expect(store.getState().bootstrapDocument(blank)).toBe(true)

    expect(applyGeneratedMapToEditor(store, map)).toMatchObject({ status: 'ready' })
    expect(store.getState().history).toHaveLength(1)
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(normalizedDocumentJson(blank))
  })

  it('leaves document fingerprints and both histories untouched after invalid boundaries', () => {
    const { map, document } = generateDocument()
    const store = createEditorStore()
    store.getState().bootstrapDocument(bootstrapVariant(document))
    applyGeneratedMapToEditor(store, map)
    store.getState().executeTransaction(alignedMove(document))
    store.getState().undo()
    const before = store.getState()
    const fingerprint = [normalizedDocumentJson(before.document!), normalizedDocumentHash(before.document!)]

    expect(applyGeneratedMapToEditor(store, { invalid: true })).toMatchObject({ success: false })
    expect(openCanonicalDocumentJson(store, '{')).toMatchObject({ ok: false })
    expect(restoreCanonicalAutosave(store, '{}')).toMatchObject({ ok: false })

    const after = store.getState()
    expect([normalizedDocumentJson(after.document!), normalizedDocumentHash(after.document!)]).toEqual(fingerprint)
    expect(after.history).toBe(before.history)
    expect(after.redoHistory).toBe(before.redoHistory)
  })

  it('serializes without marking the document saved before the caller persists it', () => {
    const { document } = generateDocument()
    const store = createEditorStore()
    store.getState().bootstrapDocument(bootstrapVariant(document))
    openCanonicalDocumentJson(store, JSON.stringify(document))
    expect(store.getState().isDirty).toBe(false)
    expect(store.getState().history).toEqual([])
    store.getState().executeTransaction(alignedMove(document))
    expect(store.getState().isDirty).toBe(true)

    const text = saveCanonicalDocument(store)
    expect(parseMapDocumentV2Json(text)).toMatchObject({ ok: true })
    expect(store.getState().isDirty).toBe(true)
    store.getState().markSaved()
    expect(store.getState().isDirty).toBe(false)

    store.getState().undo()
    expect(store.getState().isDirty).toBe(true)
    store.getState().redo()
    expect(store.getState().isDirty).toBe(false)
  })

  it('bootstraps a valid autosave only when empty and applies it when loaded', () => {
    const { document } = generateDocument()
    const text = JSON.stringify(document)
    const emptyStore = createEditorStore()
    expect(restoreCanonicalAutosave(emptyStore, text)).toBe(true)
    expect(emptyStore.getState().history).toEqual([])

    const loadedStore = createEditorStore()
    loadedStore.getState().bootstrapDocument(bootstrapVariant(document))
    expect(restoreCanonicalAutosave(loadedStore, text)).toMatchObject({ status: 'ready' })
    expect(loadedStore.getState().history).toHaveLength(1)
  })
})
