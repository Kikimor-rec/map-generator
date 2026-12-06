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
import shipCourierFixture from '../../testing/fixtures/generated-editor/ship-courier-xs.mapjson-v2.json'
import stationResearchFixture from '../../testing/fixtures/generated-editor/station-research-xs.mapjson-v2.json'
import outpostMiningFixture from '../../testing/fixtures/generated-editor/outpost-mining-xs.mapjson-v2.json'
import {
  parseMapDocumentV2Json,
} from '../../persistence'
import { acceptGeneratedMapV2 } from '../../persistence/generatedMapV2Acceptance'
import { projectEnvelopeAuthoredV3ToV2 } from '../../domain/mapDocumentProjection'
import type { MapJSONV2 } from '../../generators/mapJsonV2'
import {
  applyGeneratedMapToEditor,
  preserveRejectedCanonicalAutosave,
  serializeCanonicalAutosaveRecovery,
  createBlankCanonicalDocument,
  openCanonicalDocumentJson,
  restoreCanonicalAutosave,
  saveCanonicalDocument,
} from '../editorDocumentController'
import { createEditorStore } from '../editorStore'

const FROZEN_GENERATED_EDITOR_FIXTURES = [
  { id: 'ship-courier-xs', map: shipCourierFixture as MapJSONV2 },
  { id: 'station-research-xs', map: stationResearchFixture as MapJSONV2 },
  { id: 'outpost-mining-xs', map: outpostMiningFixture as MapJSONV2 },
] as const

function generateDocument(index = 0) {
  const fixture = FROZEN_GENERATED_EDITOR_FIXTURES[index]
  if (!fixture) throw new Error(`Unknown frozen editor fixture at index ${index}`)
  return { document: projectGenerated(fixture.map) }
}

function projectGenerated(map: MapJSONV2): MapDocumentV2 {
  const accepted = acceptGeneratedMapV2(map)
  if (!accepted.success) throw new Error(JSON.stringify(accepted.diagnostics))
  return projectEnvelopeAuthoredV3ToV2(accepted.accepted.document)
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

describe.each(FROZEN_GENERATED_EDITOR_FIXTURES)('editor production boundary: $id', fixture => {
  it('imports, applies and exactly restores the imported document after an aligned move', () => {
    const imported = { document: projectGenerated(fixture.map) }
    const store = createEditorStore()
    store.getState().bootstrapDocument(bootstrapVariant(imported.document))

    expect(applyGeneratedMapToEditor(store, imported.document)).toMatchObject({ status: 'ready' })
    expect(store.getState().history).toHaveLength(1)
    const applied = store.getState().document!
    const importedJson = normalizedDocumentJson(applied)
    const importedHash = normalizedDocumentHash(applied)
    expect(applied.decks[0].layers.map(layer => layer.role)).toEqual(expect.arrayContaining(['rooms', 'routes', 'labels', 'notes']))
    expect(applied.decks[0].rooms).toEqual(imported.document.decks[0].rooms)
    expect(applied.decks[0].facilityEnvelope).toEqual(imported.document.decks[0].facilityEnvelope)
    expect(applied.decks[0].routes.map(route => ({ ...route, layerId: undefined }))).toEqual(imported.document.decks[0].routes.map(route => ({ ...route, layerId: undefined })))
    expect(projectGenerated(fixture.map)).toEqual(imported.document)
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

/* V1-specific identity pins below are retained only as historical source context.
const pinnedMoveJourneys = [
  {
    fixtureId: 'ship-courier-xs',
    deckId: stableId('mapjson-deck-223bbbcb'),
    roomId: stableId('room-83fa7d9b'),
    delta: { x: 0, y: -512 },
    dirtyRouteIds: [stableId('corridor-edge-12')],
  },
  {
    fixtureId: 'station-research-xs',
    deckId: stableId('mapjson-deck-496125f7'),
    roomId: stableId('room-1189384'),
    delta: { x: 512, y: 0 },
    dirtyRouteIds: [stableId('corridor-edge-0')],
  },
  {
    fixtureId: 'outpost-mining-xs',
    deckId: stableId('mapjson-deck-2e8a8adc'),
    roomId: stableId('room-eecb6a29'),
    delta: { x: 0, y: -512 },
    dirtyRouteIds: [stableId('corridor-edge-40')],
  },
] as const

const pinnedResizeJourney = {
  fixtureId: 'station-research-xs',
  deckId: stableId('mapjson-deck-496125f7'),
  roomId: stableId('room-1189384'),
  geometry: { kind: 'rect', x: 11264, y: 3072, width: 2048, height: 3072 },
  dirtyRouteIds: [stableId('corridor-edge-0')],
} as const

const pinnedLockedMoveJourneys = [
  {
    fixtureId: 'ship-freighter-md',
    request: {
      seed: 'QWHJGV9K',
      archetype: 'ship',
      subtype: 'freighter',
      styleProfile: 'utilitarian',
      sizeTier: 'md',
      loopiness: 0.5,
      danger: 0.3,
      qualityProfile: 'draft',
    },
    deckId: stableId('mapjson-deck-bcb913c7'),
    routeId: stableId('corridor-edge-0'),
    roomId: stableId('room-629f5c0b'),
    delta: { x: -1024, y: 0 },
    dirtyRouteIds: [stableId('corridor-edge-0')],
    lockedPoint: {
      id: stableId('path-point-corridor-edge-0-2'),
      position: { x: 5632, y: 5632 },
      locked: false,
    },
    expectedAutomaticInternalPositions: [
      { x: 5120, y: 3584 },
      { x: 5120, y: 5632 },
      { x: 5632, y: 6144 },
      { x: 11776, y: 6144 },
    ],
  },
  {
    fixtureId: 'station-research-xs-locked-waypoint-scan-01',
    request: {
      seed: 'locked-waypoint-scan-station-01',
      archetype: 'station',
      subtype: 'research',
      sizeTier: 'xs',
      loopiness: 0.55,
      danger: 0.35,
      qualityProfile: 'draft',
    },
    deckId: stableId('mapjson-deck-0412fe56'),
    routeId: stableId('corridor-edge-23'),
    roomId: stableId('room-eae47cf1'),
    delta: { x: 0, y: 2048 },
    dirtyRouteIds: [
      stableId('corridor-edge-20'),
      stableId('corridor-edge-23'),
      stableId('corridor-edge-24'),
    ],
    lockedPoint: {
      id: stableId('path-point-corridor-edge-23-1'),
      position: { x: 22016, y: 20992 },
      locked: false,
    },
    expectedAutomaticInternalPositions: [
      { x: 21504, y: 20992 },
      { x: 21504, y: 23040 },
    ],
  },
  {
    fixtureId: 'outpost-mining-xs',
    request: {
      seed: 'corpus-outpost-mining-v1',
      archetype: 'outpost',
      subtype: 'mining',
      sizeTier: 'xs',
      loopiness: 0.4,
      danger: 0.4,
      qualityProfile: 'standard',
    },
    deckId: stableId('mapjson-deck-2e8a8adc'),
    routeId: stableId('corridor-edge-40'),
    roomId: stableId('room-eecb6a29'),
    delta: { x: 0, y: -512 },
    dirtyRouteIds: [stableId('corridor-edge-40')],
    lockedPoint: {
      id: stableId('path-point-corridor-edge-40-1'),
      position: { x: 11776, y: 13824 },
      locked: false,
    },
    expectedAutomaticInternalPositions: [
      { x: 10752, y: 13824 },
      { x: 10752, y: 16896 },
      { x: 8704, y: 16896 },
    ],
  },
] as const

const pinnedBlockedLockedJourney = {
  fixtureId: 'ship-courier-xs-blocked-locked-span',
  request: {
    seed: 'corpus-ship-courier-v1',
    archetype: 'ship',
    subtype: 'courier',
    sizeTier: 'xs',
    loopiness: 0.45,
    danger: 0.3,
    qualityProfile: 'standard',
  },
  deckId: stableId('mapjson-deck-223bbbcb'),
  routeId: stableId('corridor-edge-11'),
  roomId: stableId('room-83fa7d9d'),
  delta: { x: 0, y: 2048 },
  dirtyRouteIds: [stableId('corridor-edge-11')],
  lockedPoint: {
    id: stableId('path-point-corridor-edge-11-1'),
    position: { x: 8704, y: 29184 },
    locked: false,
  },
} as const

function appliedCorpusStore(fixtureId: string) {
  const fixture = GENERATION_CORPUS.find(candidate => candidate.id === fixtureId)
  if (!fixture) throw new Error(`Unknown generation fixture ${fixtureId}`)
  const generated = generateMap(fixture.request, dependencies)
  if (!generated.success || !generated.map) throw new Error(`Generation fixture ${fixtureId} failed`)
  const imported = { document: projectGenerated(generated.map) }
  const store = createEditorStore()
  store.getState().bootstrapDocument(createBlankCanonicalDocument())
  expect(applyGeneratedMapToEditor(store, imported.document)).toMatchObject({ status: 'ready' })
  expect(normalizedDocumentJson(store.getState().document!))
    .toBe(normalizedDocumentJson(imported.document))
  return store
}

interface LockedCorpusPin {
  readonly fixtureId: string
  readonly request: Parameters<typeof generateMap>[0]
  readonly deckId: ReturnType<typeof stableId>
  readonly routeId: ReturnType<typeof stableId>
  readonly lockedPoint: {
    readonly id: ReturnType<typeof stableId>
    readonly position: { readonly x: number; readonly y: number }
    readonly locked: false
  }
}

function appliedLockedCorpusStore(pin: LockedCorpusPin) {
  const generated = generateMap(pin.request, dependencies)
  if (!generated.success || !generated.map) throw new Error(`Generation fixture ${pin.fixtureId} failed`)
  const imported = { document: projectGenerated(generated.map) }
  const importedDeck = imported.document.decks.find(deck => deck.id === pin.deckId)
  const importedRoute = importedDeck?.routes.find(route => route.id === pin.routeId)
  if (!importedDeck || !importedRoute) throw new Error(`Missing pinned route ${pin.routeId}`)
  const pointIndex = importedRoute.path.points.findIndex(point => point.id === pin.lockedPoint.id)
  if (pointIndex <= 0 || pointIndex >= importedRoute.path.points.length - 1) {
    throw new Error(`Pinned locked point ${pin.lockedPoint.id} is not an imported internal point`)
  }
  if (JSON.stringify(importedRoute.path.points[pointIndex]) !== JSON.stringify(pin.lockedPoint)) {
    throw new Error(`Pinned locked point ${pin.lockedPoint.id} changed shape`)
  }
  const lockedPoint = { ...importedRoute.path.points[pointIndex], locked: true }
  const lockedDocument = createMapDocumentV2({
    ...imported.document,
    decks: imported.document.decks.map(deck => deck.id !== pin.deckId ? deck : {
      ...deck,
      routes: deck.routes.map(route => {
        if (route.id !== pin.routeId) return route
        return {
          ...route,
          path: {
            ...route.path,
            points: route.path.points.map(point => point.id === lockedPoint.id ? lockedPoint : point),
          },
        }
      }),
    }),
  })
  const store = createEditorStore()
  store.getState().bootstrapDocument(createBlankCanonicalDocument())
  expect(applyGeneratedMapToEditor(store, imported.document)).toMatchObject({ status: 'ready' })
  expect(normalizedDocumentJson(store.getState().document!))
    .toBe(normalizedDocumentJson(imported.document))
  const generatedHistoryLength = store.getState().history.length
  expect(restoreCanonicalAutosave(store, serializeMapDocumentV2(lockedDocument)))
    .toMatchObject({ status: 'ready' })
  expect(store.getState().history).toHaveLength(generatedHistoryLength + 1)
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
  it.each(pinnedLockedMoveJourneys)(
    '$fixtureId preserves its internal locked point through preview, commit, and undo',
    pin => {
      const { store, lockedPoint } = appliedLockedCorpusStore(pin)
      const initialDocument = store.getState().document!
      const initialHash = normalizedDocumentHash(initialDocument)
      const initialHistoryLength = store.getState().history.length
      const initialDeck = initialDocument.decks.find(deck => deck.id === pin.deckId)!
      const initialRouteJson = new Map(initialDeck.routes.map(route => [route.id, JSON.stringify(route)]))
      const initialDirtyRoute = initialDeck.routes.find(route => route.id === pin.routeId)!
      const lockedPointJson = JSON.stringify(lockedPoint)
      const initialAutomaticPositions = initialDirtyRoute.path.points
        .slice(1, -1)
        .filter(point => !point.locked)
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
      const changedRouteIds = previewDeck.routes
        .filter(route => initialRouteJson.get(route.id) !== JSON.stringify(route))
        .map(route => route.id)
        .sort()
      expect(changedRouteIds).toEqual([...pin.dirtyRouteIds].sort())
      const previewRoute = previewDeck.routes.find(route => route.id === pin.routeId)!
      const previewAutomaticInternalPositions = previewRoute.path.points
        .slice(1, -1)
        .filter(point => !point.locked)
        .map(point => point.position)
      expect(previewAutomaticInternalPositions).not.toEqual(initialAutomaticPositions)
      expect(previewAutomaticInternalPositions).toEqual(pin.expectedAutomaticInternalPositions)
      expect(JSON.stringify(previewRoute.path.points.find(point => point.id === lockedPoint.id)))
        .toBe(lockedPointJson)

      const previewDirtyRouteJson = new Map(pin.dirtyRouteIds.map(routeId => [
        routeId,
        JSON.stringify(previewDeck.routes.find(route => route.id === routeId)),
      ]))
      expect(store.getState().commitPreview()).toMatchObject({ status: 'ready' })
      const committed = store.getState().document!
      const committedDeck = committed.decks.find(deck => deck.id === pin.deckId)!
      for (const route of committedDeck.routes) {
        if (pin.dirtyRouteIds.includes(route.id)) {
          expect(JSON.stringify(route)).toBe(previewDirtyRouteJson.get(route.id))
        } else {
          expect(JSON.stringify(route)).toBe(initialRouteJson.get(route.id))
        }
      }
      expect(store.getState().history).toHaveLength(initialHistoryLength + 1)
      expect(store.getState().undo()).toBe(true)
      expect(normalizedDocumentHash(store.getState().document!)).toBe(initialHash)
    },
  )

  it('reports the exact genuine blocked ship locked span without committing document or history', () => {
    const pin = pinnedBlockedLockedJourney
    const { store, lockedPoint } = appliedLockedCorpusStore(pin)
    const before = store.getState()

    expect(store.getState().beginPreview({ commands: [{
      type: 'MoveRoom',
      deckId: pin.deckId,
      roomId: pin.roomId,
      delta: pin.delta,
    }] })).toMatchObject({
      status: 'rejected',
      code: 'route-no-path',
      context: {
        deckId: pin.deckId,
        routeId: pin.routeId,
        span: { start: lockedPoint.position, end: { x: 9216, y: 31232 } },
        reason: 'blocked-stub',
        blockerEntityIds: [stableId('room-83fa7d9a')],
        repairHints: ['cancel', 'move-room'],
      },
    })
    const after = store.getState()
    expect(after.document).toBe(before.document)
    expect(after.history).toBe(before.history)
    expect(after.preview).toBeNull()
  })
})

*/
describe('canonical document controller failures and persistence', () => {
  it('creates a serializable ample blank editor baseline with a human-readable subtype', () => {
    const blank = createBlankCanonicalDocument('new-editor-map')

    expect(blank.provenance.subtype).toBe('New map')
    expect(blank.decks[0].facilityEnvelope.geometry.polygons[0].outer).toContainEqual({ x: 40 * 1024, y: 30 * 1024 })
    expect(parseMapDocumentV2Json(JSON.stringify(blank))).toMatchObject({ ok: true })
  })

  it('creates a valid blank baseline so the first generated apply is undoable', () => {
    const { document } = generateDocument()
    const store = createEditorStore()
    const blank = createBlankCanonicalDocument()
    expect(store.getState().bootstrapDocument(blank)).toBe(true)

    expect(applyGeneratedMapToEditor(store, document)).toMatchObject({ status: 'ready' })
    expect(store.getState().history).toHaveLength(1)
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(normalizedDocumentJson(blank))
  })

  it('leaves document fingerprints and both histories untouched after invalid boundaries', () => {
    const { document } = generateDocument()
    const store = createEditorStore()
    store.getState().bootstrapDocument(bootstrapVariant(document))
    applyGeneratedMapToEditor(store, document)
    store.getState().executeTransaction(alignedMove(document))
    store.getState().undo()
    const before = store.getState()
    const fingerprint = [normalizedDocumentJson(before.document!), normalizedDocumentHash(before.document!)]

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

it('new maps are immediately editable and the first room is undoable', () => {
  const store = createEditorStore()
  store.getState().bootstrapDocument(createBlankCanonicalDocument('blank-editable'))
  const deckId = store.getState().document!.decks[0].id
  const result = store.getState().executeTransaction({ commands: [{ type: 'CreateRoom', deckId,
    roomId: stableId('first-room'), name: 'Bridge', roomType: 'bridge',
    geometry: { kind: 'rect', x: 2048, y: 2048, width: 4096, height: 4096 },
  }] })
  expect(result.status).toBe('ready')
  expect(store.getState().document!.decks[0].rooms).toHaveLength(1)
  expect(store.getState().undo()).toBe(true)
  expect(store.getState().document!.decks[0].rooms).toHaveLength(0)
})


it('preserves unreadable autosaves without overwriting earlier recovery copies', () => {
  const values = new Map<string, string>()
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value) } }
  const first = preserveRejectedCanonicalAutosave(storage, '{broken original')
  expect(preserveRejectedCanonicalAutosave(storage, '{broken original')).not.toBe(first)
  const second = preserveRejectedCanonicalAutosave(storage, '{another original')
  expect(second).not.toBe(first)
  expect(values.get(first)).toBe('{broken original')
  expect(values.get(second)).toBe('{another original')
})

it('does not report a recovery backup when storage refuses the write', () => {
  expect(() => preserveRejectedCanonicalAutosave({ setItem: () => { throw new Error('Quota exceeded') } }, 'original'))
    .toThrow('Quota exceeded')
})


it('preserves invalid UTF-16 in a downloadable recovery envelope', () => {
  const original = 'invalid \uD800 autosave'
  const encoded = encodeURIComponent(serializeCanonicalAutosaveRecovery(original))
  expect(JSON.parse(decodeURIComponent(encoded)).source).toBe(original)
})
