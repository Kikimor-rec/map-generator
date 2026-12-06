import { describe, expect, it } from 'vitest'

import { createMapDocumentV2, migrateMapDocumentV2ToV3 } from '../../../domain'
import type { AcceptedGeneratedMapV2 } from '../../../persistence/generatedMapV2Acceptance'
import { createBlankCanonicalDocument } from '../../../store/editorDocumentController'
import { prepareEditorTransaction } from '../../../domain/editorCommands'
import { formatGeneratedVerticalTag, GENERATED_VERTICAL_FEATURE } from '../../../generators/generatedVerticalTags'

import {
  aggregateGalleryAttempts,
  buildAcceptedGenerationPreview,
  buildGalleryProject,
  buildGenerationWorkerRequest,
  formatGallerySelectionSummary,
  fitViewportForEditorData,
  getGenerationProfileOptions,
  getGenerationProfilePresentation,
  createGenerationRunStateMachine,
  runAuthorizedGenerationApply,
  dispatchGenerationPanelEvent,
  parseCurrentGenerationWorkerResponse,
  type AcceptedGenerationPreview,
  type GenerationRunEvent,
} from '../generationPanelModel'

function makePreview(label: string): AcceptedGenerationPreview {
  return Object.freeze({
    payload: Object.freeze({ label }) as never,
    document: Object.freeze({ label }) as never,
    applyDocument: Object.freeze({ label }) as never,
  })
}

function minimalAcceptedMap(): AcceptedGeneratedMapV2 {
  const applyDocument = createMapDocumentV2({
    id: 'accepted-document',
    archetype: 'ship',
    provenance: { source: 'test', sourceVersion: '2', stages: [] },
    decks: [{
      id: 'accepted-deck',
      name: 'Accepted Deck',
      level: 0,
      facilityEnvelope: {
        id: 'accepted-envelope',
        archetype: 'ship',
        geometry: {
          polygons: [{
            outer: [{ x: 0, y: 0 }, { x: 256, y: 0 }, { x: 256, y: 256 }, { x: 0, y: 256 }],
          }],
        },
      },
      rooms: [],
      layers: [{
        id: 'accepted-layer',
        role: 'architecture',
        name: 'Architecture',
        visible: true,
        locked: false,
        opacity: 1,
        order: 0,
        elements: [{ kind: 'envelope', id: 'accepted-envelope' }],
      }],
    }],
  })
  return {
    payload: Object.freeze({ version: '2.0.0', meta: { tags: [] }, decks: [] }) as never,
    document: migrateMapDocumentV2ToV3(applyDocument),
  }
}

function verticalAcceptedMap(): AcceptedGeneratedMapV2 {
  let document = createBlankCanonicalDocument('vertical-accepted')
  const addDeck = prepareEditorTransaction(document, { commands: [{ type: 'CreateDeck', deckId: document.decks[0].id, newDeckId: 'vertical-deck-1', name: 'Upper', level: -1 }] })
  if (addDeck.status !== 'ready') throw new Error(addDeck.message)
  document = addDeck.candidate
  for (const deck of document.decks) {
    const added = prepareEditorTransaction(document, { commands: [{ type: 'CreateRoom', deckId: deck.id, roomId: `vertical-landing-${deck.id}`, name: 'Landing', roomType: 'generic', geometry: { kind: 'rect', x: 1024, y: 1024, width: 4096, height: 4096 } }] })
    if (added.status !== 'ready') throw new Error(added.message)
    document = added.candidate
  }
  const tag = formatGeneratedVerticalTag({ shaftId: 'main', kind: 'lift', access: 'public', visibility: 'player' })
  return {
    payload: {
      meta: { tags: [GENERATED_VERTICAL_FEATURE] },
      decks: document.decks.map(deck => ({
        id: deck.id,
        rooms: deck.rooms.map(room => ({ id: room.id, geometry: room.geometry, tags: room.id.startsWith('vertical-landing-') ? [tag] : [] })),
      })),
    } as never,
    document: migrateMapDocumentV2ToV3(document),
  }
}

function expectDeepFrozen(value: unknown): void {
  if (value === null || typeof value !== 'object') return
  expect(Object.isFrozen(value)).toBe(true)
  for (const child of Object.values(value)) expectDeepFrozen(child)
}

describe('accepted generation preview', () => {
  it('retains the accepted pair and constructs one deeply frozen apply document', () => {
    const accepted = minimalAcceptedMap()
    const preview = buildAcceptedGenerationPreview(accepted)

    expect(preview.payload).toBe(accepted.payload)
    expect(preview.document).toBe(accepted.document)
    expect(preview.applyDocument.schemaVersion).toBe(2)
    expect(preview.applyDocument.id).toBe(accepted.document.id)
    expectDeepFrozen(preview.applyDocument)
  })

  it('reifies marked generated vertical landings before Apply', () => {
    const preview = buildAcceptedGenerationPreview(verticalAcceptedMap())
    expect(preview.applyDocument.verticalConnections).toHaveLength(1)
    expect(preview.applyDocument.verticalConnections![0].stops).toHaveLength(2)
  })
})

describe('generation run state machine', () => {
  it('starts from one immutable idle snapshot', () => {
    const machine = createGenerationRunStateMachine()
    expect(machine.snapshot()).toEqual({
      epoch: 0,
      active: null,
      phase: 'idle',
      preview: null,
      gallery: [],
      error: null,
      progress: 0,
    })
    expectDeepFrozen(machine.snapshot())
    expect(machine.isCurrent(0)).toBe(true)
  })

  it.each([
    [{ type: 'PROGRESS', epoch: 0, value: 30 }, 'idle'],
    [{ type: 'BEGIN_ACCEPTANCE', epoch: 0 }, 'idle'],
    [{ type: 'ACCEPTED_PREVIEW', epoch: 0, preview: makePreview('ignored') }, 'idle'],
    [{ type: 'ACCEPTED_GALLERY', epoch: 0, previews: [makePreview('ignored')] }, 'idle'],
    [{ type: 'RUN_FAILED', epoch: 0, message: 'ignored' }, 'idle'],
    [{ type: 'BEGIN_APPLY', accepted: makePreview('ignored') }, 'idle'],
    [{ type: 'APPLY_FAILED', message: 'ignored' }, 'idle'],
    [{ type: 'APPLY_SUCCEEDED' }, 'idle'],
  ] as const)('treats invalid initial %s as a no-op', (event, phase) => {
    const machine = createGenerationRunStateMachine()
    const before = machine.snapshot()
    expect(machine.dispatch(event as GenerationRunEvent)).toEqual([])
    expect(machine.snapshot()).toBe(before)
    expect(machine.snapshot().phase).toBe(phase)
  })

  it('tables worker progress, acceptance, preview commit, apply failure, and apply success', () => {
    const machine = createGenerationRunStateMachine()
    const preview = makePreview('worker')

    expect(machine.dispatch({ type: 'START_WORKER', requestId: 'worker-1' })).toEqual([
      { type: 'TERMINATE_WORKER' },
      { type: 'CLEAR_INCOMPATIBLE_STATE' },
    ])
    expect(machine.snapshot()).toMatchObject({
      epoch: 1,
      active: { mode: 'worker', requestId: 'worker-1' },
      phase: 'generating',
      progress: 0,
    })
    expect(machine.dispatch({ type: 'PROGRESS', epoch: 1, value: 45 })).toEqual([])
    expect(machine.snapshot().progress).toBe(45)
    expect(machine.dispatch({ type: 'BEGIN_ACCEPTANCE', epoch: 1 })).toEqual([])
    expect(machine.snapshot().phase).toBe('accepting')
    expect(machine.dispatch({ type: 'ACCEPTED_PREVIEW', epoch: 1, preview })).toEqual([
      { type: 'COMMIT_PREVIEW' },
    ])
    expect(machine.snapshot()).toMatchObject({ active: null, phase: 'ready', preview, error: null })
    expect(machine.dispatch({ type: 'BEGIN_APPLY', accepted: preview })).toEqual([
      { type: 'AUTHORIZE_APPLY' },
    ])
    expect(machine.snapshot().phase).toBe('applying')
    expect(machine.dispatch({ type: 'APPLY_FAILED', message: 'locked' })).toEqual([])
    expect(machine.snapshot()).toMatchObject({ phase: 'error', preview, error: 'locked' })
    expect(machine.dispatch({ type: 'BEGIN_APPLY', accepted: preview })).toEqual([
      { type: 'AUTHORIZE_APPLY' },
    ])
    expect(machine.dispatch({ type: 'APPLY_SUCCEEDED' })).toEqual([{ type: 'COMMIT_APPLY' }])
    expect(machine.snapshot()).toMatchObject({ phase: 'ready', preview: null, gallery: [], error: null })
  })

  it('commits gallery acceptance and clears it before a same-mode rerun failure', () => {
    const machine = createGenerationRunStateMachine()
    const gallery = [makePreview('one'), makePreview('two')]
    machine.dispatch({ type: 'START_GALLERY' })
    machine.dispatch({ type: 'BEGIN_ACCEPTANCE', epoch: 1 })
    expect(machine.dispatch({ type: 'ACCEPTED_GALLERY', epoch: 1, previews: gallery })).toEqual([
      { type: 'COMMIT_GALLERY' },
    ])
    expect(machine.snapshot()).toMatchObject({ phase: 'ready', gallery })

    machine.dispatch({ type: 'START_GALLERY' })
    expect(machine.snapshot().gallery).toEqual([])
    machine.dispatch({ type: 'RUN_FAILED', epoch: 2, message: 'current failure' })
    expect(machine.snapshot()).toMatchObject({ phase: 'error', gallery: [], error: 'current failure' })
  })

  it('increments the shared epoch and clears incompatible state on cross-mode starts', () => {
    const machine = createGenerationRunStateMachine()
    const preview = makePreview('worker')
    machine.dispatch({ type: 'START_WORKER', requestId: 'worker-1' })
    machine.dispatch({ type: 'BEGIN_ACCEPTANCE', epoch: 1 })
    machine.dispatch({ type: 'ACCEPTED_PREVIEW', epoch: 1, preview })

    expect(machine.dispatch({ type: 'START_GALLERY' })).toEqual([
      { type: 'TERMINATE_WORKER' },
      { type: 'CLEAR_INCOMPATIBLE_STATE' },
    ])
    expect(machine.snapshot()).toMatchObject({ epoch: 2, active: { mode: 'gallery' }, preview: null })

    expect(machine.dispatch({ type: 'START_WORKER', requestId: 'worker-2' })).toEqual([
      { type: 'TERMINATE_WORKER' },
      { type: 'CLEAR_INCOMPATIBLE_STATE' },
    ])
    expect(machine.snapshot()).toMatchObject({
      epoch: 3,
      active: { mode: 'worker', requestId: 'worker-2' },
      gallery: [],
    })
  })

  it('ignores stale parse-to-accept and accept-to-commit events', () => {
    const machine = createGenerationRunStateMachine()
    machine.dispatch({ type: 'START_WORKER', requestId: 'old' })
    const oldEpoch = machine.snapshot().epoch
    machine.dispatch({ type: 'BEGIN_ACCEPTANCE', epoch: oldEpoch })
    machine.dispatch({ type: 'START_GALLERY' })
    const current = machine.snapshot()

    for (const event of [
      { type: 'PROGRESS', epoch: oldEpoch, value: 99 },
      { type: 'BEGIN_ACCEPTANCE', epoch: oldEpoch },
      { type: 'ACCEPTED_PREVIEW', epoch: oldEpoch, preview: makePreview('stale') },
      { type: 'ACCEPTED_GALLERY', epoch: oldEpoch, previews: [makePreview('stale')] },
      { type: 'RUN_FAILED', epoch: oldEpoch, message: 'stale' },
    ] as const) {
      expect(machine.dispatch(event)).toEqual([])
      expect(machine.snapshot()).toBe(current)
    }
    expect(machine.isCurrent(oldEpoch)).toBe(false)
    expect(machine.isCurrent(current.epoch)).toBe(true)
  })

  it('rejects accepted results from the wrong run mode', () => {
    const machine = createGenerationRunStateMachine()
    machine.dispatch({ type: 'START_WORKER', requestId: 'worker' })
    machine.dispatch({ type: 'BEGIN_ACCEPTANCE', epoch: 1 })
    const workerAccepting = machine.snapshot()
    expect(machine.dispatch({
      type: 'ACCEPTED_GALLERY',
      epoch: 1,
      previews: [makePreview('wrong-gallery')],
    })).toEqual([])
    expect(machine.snapshot()).toBe(workerAccepting)

    machine.dispatch({ type: 'START_GALLERY' })
    machine.dispatch({ type: 'BEGIN_ACCEPTANCE', epoch: 2 })
    const galleryAccepting = machine.snapshot()
    expect(machine.dispatch({
      type: 'ACCEPTED_PREVIEW',
      epoch: 2,
      preview: makePreview('wrong-worker'),
    })).toEqual([])
    expect(machine.snapshot()).toBe(galleryAccepting)
  })

  it.each([
    ['CANCEL', 'idle'],
    ['CLOSE', 'closed'],
    ['UNMOUNT', 'closed'],
  ] as const)('%s invalidates, cancels the worker, and clears only local state', (type, phase) => {
    const machine = createGenerationRunStateMachine()
    machine.dispatch({ type: 'START_WORKER', requestId: 'worker-1' })

    expect(machine.dispatch({ type })).toEqual([
      { type: 'POST_CANCEL', requestId: 'worker-1' },
      { type: 'TERMINATE_WORKER' },
      { type: 'CLEAR_INCOMPATIBLE_STATE' },
    ])
    expect(machine.snapshot()).toEqual({
      epoch: 2,
      active: null,
      phase,
      preview: null,
      gallery: [],
      error: null,
      progress: 0,
    })
    expect(machine.dispatch({ type: 'APPLY_SUCCEEDED' })).toEqual([])
  })
})

const generatedGeometry = {
  rooms: [{ bounds: { x: 100, y: 200, width: 2800, height: 1600 } }],
  corridors: [{
    width: 100,
    segments: [{
      start: { x: 0, y: 1000 },
      end: { x: 3200, y: 1000 },
    }],
  }],
}

const generatedGeometryPoints = [
  { x: -18, y: 198.75 },
  { x: 3225, y: 1807 },
]

function expectWorldPointsInsideCanvas(
  points: readonly { x: number; y: number }[],
  viewport: { x: number; y: number; zoom: number },
  canvas: { width: number; height: number },
) {
  const screenPoints = points.map(point => ({
    x: point.x * viewport.zoom + viewport.x,
    y: point.y * viewport.zoom + viewport.y,
  }))
  const tolerance = 1e-9

  expect(Math.min(...screenPoints.map(point => point.x))).toBeGreaterThanOrEqual(48 - tolerance)
  expect(Math.max(...screenPoints.map(point => point.x))).toBeLessThanOrEqual(canvas.width - 48 + tolerance)
  expect(Math.min(...screenPoints.map(point => point.y))).toBeGreaterThanOrEqual(48 - tolerance)
  expect(Math.max(...screenPoints.map(point => point.y))).toBeLessThanOrEqual(canvas.height - 48 + tolerance)

  return screenPoints
}

function expectFiniteCenteredProjection(
  points: readonly { x: number; y: number }[],
  viewport: { x: number; y: number; zoom: number },
  canvas: { width: number; height: number },
) {
  const screenPoints = points.map(point => ({
    x: point.x * viewport.zoom + viewport.x,
    y: point.y * viewport.zoom + viewport.y,
  }))
  const minX = Math.min(...screenPoints.map(point => point.x))
  const minY = Math.min(...screenPoints.map(point => point.y))
  const maxX = Math.max(...screenPoints.map(point => point.x))
  const maxY = Math.max(...screenPoints.map(point => point.y))
  const tolerance = 1e-9

  expect(Number.isFinite(viewport.zoom)).toBe(true)
  expect(viewport.zoom).toBeGreaterThan(0)
  expect(viewport.zoom).toBeLessThanOrEqual(1)
  expect(screenPoints.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true)
  expect(minX).toBeGreaterThanOrEqual(-tolerance)
  expect(minY).toBeGreaterThanOrEqual(-tolerance)
  expect(maxX).toBeLessThanOrEqual(canvas.width + tolerance)
  expect(maxY).toBeLessThanOrEqual(canvas.height + tolerance)
  expect((minX + maxX) / 2).toBeCloseTo(canvas.width / 2)
  expect((minY + maxY) / 2).toBeCloseTo(canvas.height / 2)

  return { minX, minY, maxX, maxY }
}

describe('generation panel viewport fit', () => {
  it.each([
    ['desktop', { width: 980, height: 720 }],
    ['mobile', { width: 333, height: 607 }],
  ] as const)('fits and centers generated geometry in the %s canvas', (_name, canvas) => {
    const viewport = fitViewportForEditorData(generatedGeometry, canvas)
    const screenPoints = expectWorldPointsInsideCanvas(
      generatedGeometryPoints,
      viewport,
      canvas,
    )

    expect((Math.min(...screenPoints.map(point => point.x)) + Math.max(...screenPoints.map(point => point.x))) / 2)
      .toBeCloseTo(canvas.width / 2)
    expect((Math.min(...screenPoints.map(point => point.y)) + Math.max(...screenPoints.map(point => point.y))) / 2)
      .toBeCloseTo(canvas.height / 2)
  })

  it('fits a safe large extent below the former mobile zoom floor', () => {
    const canvas = { width: 333, height: 607 }
    const viewport = fitViewportForEditorData({
      rooms: [{ bounds: { x: 0, y: 0, width: 10000, height: 100 } }],
      corridors: [],
    }, canvas)

    expect(viewport.zoom).toBeLessThan(0.05)
    expectWorldPointsInsideCanvas([
      { x: -1.25, y: -1.25 },
      { x: 10005, y: 107 },
    ], viewport, canvas)
  })

  it.each([26, 96])('degrades padding to a centered one-pixel fit on a %spx canvas', size => {
    const canvas = { width: size, height: size }
    const viewport = fitViewportForEditorData({
      rooms: [{ bounds: { x: 0, y: 0, width: 100, height: 100 } }],
      corridors: [],
    }, canvas)
    const projected = expectFiniteCenteredProjection([
      { x: -1.25, y: -1.25 },
      { x: 105, y: 107 },
    ], viewport, canvas)

    expect(projected.maxX - projected.minX).toBeLessThanOrEqual(1 + 1e-9)
    expect(projected.maxY - projected.minY).toBeLessThanOrEqual(1 + 1e-9)
  })

  it('keeps huge safe-coordinate geometry finite on a constrained canvas', () => {
    const canvas = { width: 26, height: 26 }
    const viewport = fitViewportForEditorData({
      rooms: [{ bounds: { x: 0, y: 0, width: 1e300, height: 1e300 } }],
      corridors: [],
    }, canvas)

    expectFiniteCenteredProjection([
      { x: -1.25, y: -1.25 },
      { x: 1e300, y: 1e300 },
    ], viewport, canvas)
  })

  it('uses deterministic dimensions when supplied canvas dimensions are invalid', () => {
    expect(fitViewportForEditorData(
      { rooms: [], corridors: [] },
      { width: 333, height: 0 },
    )).toEqual({ x: 490, y: 360, zoom: 1 })
  })

  it('keeps the normal room border and positive shadow inside padding', () => {
    const canvas = { width: 333, height: 607 }
    const viewport = fitViewportForEditorData({
      rooms: [{ bounds: { x: 0, y: 0, width: 237, height: 511 } }],
      corridors: [],
    }, canvas)

    expectWorldPointsInsideCanvas([
      { x: -1.25, y: -1.25 },
      { x: 242, y: 518 },
    ], viewport, canvas)
  })

  it('keeps the clamped corridor wall and offset shadow inside padding', () => {
    const canvas = { width: 333, height: 607 }
    const viewport = fitViewportForEditorData({
      rooms: [],
      corridors: [{
        width: 1,
        segments: [{ start: { x: 0, y: 0 }, end: { x: 237, y: 0 } }],
      }],
    }, canvas)

    expectWorldPointsInsideCanvas([
      { x: -11, y: -11 },
      { x: 255, y: 20 },
    ], viewport, canvas)
  })

  it('centers empty geometry in the supplied canvas', () => {
    expect(fitViewportForEditorData(
      { rooms: [], corridors: [] },
      { width: 333, height: 607 },
    )).toEqual({ x: 166.5, y: 303.5, zoom: 1 })
  })
})

describe('generation panel profile options', () => {
  it.each([
    ['xs', [1, 4, 8]],
    ['sm', [1, 4, 8]],
    ['md', [1, 3, 6]],
    ['lg', [1, 2, 4]],
    ['xl', [1, 2, 4]],
  ] as const)('shows the exact profiles and candidate counts for %s maps', (size, counts) => {
    const options = getGenerationProfileOptions(size)

    expect(options.map(option => option.id)).toEqual(['draft', 'standard', 'polish'])
    expect(options.map(option => option.label)).toEqual(['Draft', 'Standard', 'Polish'])
    expect(options.map(option => option.candidateCount)).toEqual(counts)
    expect(options.map(option => option.description)).toEqual([
      'Hard-gate selection from 1 candidate.',
      `Hard-gate selection from ${counts[1]} candidates.`,
      `Hard-gate selection from ${counts[2]} candidates.`,
    ])
  })

  it('presents Draft as fixed in gallery while retaining the single-map profile', () => {
    const gallery = getGenerationProfilePresentation('md', 'polish', true)

    expect(gallery.options.map(option => ({
      id: option.id,
      active: option.active,
      disabled: option.disabled,
    }))).toEqual([
      { id: 'draft', active: true, disabled: true },
      { id: 'standard', active: false, disabled: true },
      { id: 'polish', active: false, disabled: true },
    ])
    expect(gallery.description).toBe(
      'Gallery generates multiple Draft seeded variants, then ranks them.',
    )

    const singleMap = getGenerationProfilePresentation('md', 'polish', false)

    expect(singleMap.options.find(option => option.active)?.id).toBe('polish')
    expect(singleMap.options.every(option => !option.disabled)).toBe(true)
    expect(singleMap.description).toBe(
      'Hard-gate selection from 6 candidates.',
    )
  })

  it('describes gallery ranking with a neutral selection score label', () => {
    expect(formatGallerySelectionSummary(0.876, 1)).toBe(
      'Selection score: 88% · Pareto 2',
    )
  })
})
describe('gallery result model', () => {
  it('keeps successful variants and summarizes partial failures by reason', () => {
    const first = { seed: 'gallery-ok-1' }
    const second = { seed: 'gallery-ok-2' }

    const result = aggregateGalleryAttempts([
      { status: 'failure', reason: 'Pressure hard gate' },
      { status: 'success', value: first },
      { status: 'failure', reason: 'No valid candidate' },
      { status: 'failure', reason: 'Pressure hard gate' },
      { status: 'success', value: second },
    ])

    expect(result.successes).toEqual([first, second])
    expect(result.failure).toEqual({
      failedCount: 3,
      totalCount: 5,
      allFailed: false,
      reasonSummary: 'No valid candidate (1); Pressure hard gate (2)',
    })
  })

  it('reports an all-failed gallery without exposing rejected values', () => {
    const result = aggregateGalleryAttempts([
      { status: 'failure', reason: 'No valid candidate' },
      { status: 'failure', reason: 'No valid candidate' },
      { status: 'failure', reason: 'Pressure hard gate' },
    ])

    expect(result.successes).toEqual([])
    expect(result.failure).toEqual({
      failedCount: 3,
      totalCount: 3,
      allFailed: true,
      reasonSummary: 'No valid candidate (2); Pressure hard gate (1)',
    })
  })

  it('preserves generated geometry and pressure in a gallery project', () => {
    const geometry = {
      unitsPerCell: 40,
      facilityEnvelope: { polygons: [] },
      structuralVoids: [],
    }
    const pressure = {
      version: 1 as const,
      outsideCompartmentId: 'pressure:vacuum',
      externalEnvironment: 'vacuum' as const,
      compartments: [],
      exteriorHatches: [],
      interlockGroups: [],
    }

    const project = buildGalleryProject({
      projectId: 'gallery-project',
      deckId: 'gallery-deck',
      name: 'Gallery ship',
      description: 'Generated ship - Variant 2',
      timestamp: '2026-07-30T00:00:00.000Z',
      seed: 'gallery-pressure',
      score: 0.75,
      editorData: {
        rooms: [],
        corridors: [],
        doors: [],
        junctions: [],
        geometry,
        pressure,
      },
    })

    expect(project.decks).toHaveLength(1)
    expect(project.decks[0]).toMatchObject({
      id: 'gallery-deck',
      geometry,
      pressure,
    })
  })
})


describe('generation panel worker request', () => {
  it('builds the strict single-map worker request without legacy transport fields', () => {
    const request = buildGenerationWorkerRequest('generation-run-1', {
      seed: 'PANEL-TRANSPORT',
      archetype: 'ship',
      subtype: 'courier',
      sizeTier: 'md',
      styleProfile: 'utilitarian',
      loopiness: 0.5,
      danger: 0.3,
      decks: 3,
      qualityProfile: 'standard',
    })

    expect(request).toEqual({
      type: 'GENERATE',
      requestId: 'generation-run-1',
      options: {
        seed: 'PANEL-TRANSPORT',
        archetype: 'ship',
        subtype: 'courier',
        sizeTier: 'md',
        styleProfile: 'utilitarian',
        loopiness: 0.5,
        danger: 0.3,
        decks: 3,
        qualityProfile: 'standard',
      },
    })

    const serialized = JSON.stringify(request)
    expect(Object.keys(request)).toEqual(['type', 'requestId', 'options'])
    expect(Object.keys(request.options)).toEqual([
      'seed',
      'archetype',
      'subtype',
      'sizeTier',
      'styleProfile',
      'loopiness',
      'danger',
      'decks',
      'qualityProfile',
    ])
    expect(serialized).not.toContain('START_GENERATION')
    expect(serialized).not.toContain('"payload"')
    expect(serialized).not.toContain('"engine"')
    expect(serialized).not.toContain('"useQuality"')
    expect(serialized).not.toContain('"qualityMode"')
    expect(serialized).not.toContain('"routing"')
    expect(serialized).not.toContain('"gridCandidateCount"')
  })
})

describe('generation panel commit authorization', () => {
  it('authorizes only the current accepted preview commit', () => {
    const machine = createGenerationRunStateMachine()
    machine.dispatch({ type: 'START_WORKER', requestId: 'old' })
    const oldEpoch = machine.snapshot().epoch
    machine.dispatch({ type: 'BEGIN_ACCEPTANCE', epoch: oldEpoch })
    machine.dispatch({ type: 'START_GALLERY' })

    expect(machine.dispatch({
      type: 'ACCEPTED_PREVIEW',
      epoch: oldEpoch,
      preview: makePreview('stale'),
    })).toEqual([])

    machine.dispatch({ type: 'START_WORKER', requestId: 'current' })
    const currentEpoch = machine.snapshot().epoch
    machine.dispatch({ type: 'BEGIN_ACCEPTANCE', epoch: currentEpoch })
    expect(machine.dispatch({
      type: 'ACCEPTED_PREVIEW',
      epoch: currentEpoch,
      preview: makePreview('current'),
    })).toEqual([{ type: 'COMMIT_PREVIEW' }])
  })

  it('authorizes Apply after an accepted gallery commit', () => {
    const machine = createGenerationRunStateMachine()
    machine.dispatch({ type: 'START_GALLERY' })
    const epoch = machine.snapshot().epoch
    machine.dispatch({ type: 'BEGIN_ACCEPTANCE', epoch })
    const gallery = makePreview('gallery')
    machine.dispatch({ type: 'ACCEPTED_GALLERY', epoch, previews: [gallery] })

    expect(machine.dispatch({ type: 'BEGIN_APPLY', accepted: gallery })).toEqual([
      { type: 'AUTHORIZE_APPLY' },
    ])
    expect(machine.snapshot().phase).toBe('applying')
  })

  it('never mutates the editor for stale preview, stale gallery, or a newer run', () => {
    const machine = createGenerationRunStateMachine()
    const preview = makePreview('preview')
    const gallery = makePreview('gallery')
    let editorMutations = 0
    const mutate = () => {
      editorMutations += 1
      return { status: 'ready' as const }
    }

    expect(runAuthorizedGenerationApply(machine, preview, mutate, () => null).status)
      .toBe('unauthorized')

    machine.dispatch({ type: 'START_WORKER', requestId: 'preview' })
    machine.dispatch({ type: 'BEGIN_ACCEPTANCE', epoch: 1 })
    machine.dispatch({ type: 'ACCEPTED_PREVIEW', epoch: 1, preview })
    machine.dispatch({ type: 'START_GALLERY' })
    expect(runAuthorizedGenerationApply(machine, preview, mutate, () => null).status)
      .toBe('unauthorized')

    machine.dispatch({ type: 'BEGIN_ACCEPTANCE', epoch: 2 })
    machine.dispatch({ type: 'ACCEPTED_GALLERY', epoch: 2, previews: [gallery] })
    machine.dispatch({ type: 'START_WORKER', requestId: 'newer' })
    expect(runAuthorizedGenerationApply(machine, gallery, mutate, () => null).status)
      .toBe('unauthorized')
    expect(editorMutations).toBe(0)
  })

  it.each([
    {
      name: 'worker rerun',
      accept: (machine: ReturnType<typeof createGenerationRunStateMachine>, accepted: AcceptedGenerationPreview) => {
        machine.dispatch({ type: 'START_WORKER', requestId: 'first' })
        machine.dispatch({ type: 'BEGIN_ACCEPTANCE', epoch: 1 })
        machine.dispatch({ type: 'ACCEPTED_PREVIEW', epoch: 1, preview: accepted })
      },
      restart: (machine: ReturnType<typeof createGenerationRunStateMachine>, handlers: Parameters<typeof dispatchGenerationPanelEvent>[2]) =>
        dispatchGenerationPanelEvent(machine, { type: 'START_WORKER', requestId: 'rerun' }, handlers),
    },
    {
      name: 'gallery rerun',
      accept: (machine: ReturnType<typeof createGenerationRunStateMachine>, accepted: AcceptedGenerationPreview) => {
        machine.dispatch({ type: 'START_GALLERY' })
        machine.dispatch({ type: 'BEGIN_ACCEPTANCE', epoch: 1 })
        machine.dispatch({ type: 'ACCEPTED_GALLERY', epoch: 1, previews: [accepted] })
      },
      restart: (machine: ReturnType<typeof createGenerationRunStateMachine>, handlers: Parameters<typeof dispatchGenerationPanelEvent>[2]) =>
        dispatchGenerationPanelEvent(machine, { type: 'START_GALLERY' }, handlers),
    },
  ])('does not authorize accepted state after a failed $name', ({ accept, restart }) => {
    const machine = createGenerationRunStateMachine()
    const accepted = makePreview('stale')
    let panelClears = 0
    let editorMutations = 0
    const handlers = {
      terminateWorker: () => undefined,
      postCancel: () => undefined,
      clearIncompatibleState: () => { panelClears += 1 },
    }
    accept(machine, accepted)

    restart(machine, handlers)
    const rerunEpoch = machine.snapshot().epoch
    machine.dispatch({ type: 'RUN_FAILED', epoch: rerunEpoch, message: 'current failure' })
    expect(machine.snapshot()).toMatchObject({
      phase: 'error',
      preview: null,
      gallery: [],
      error: 'current failure',
    })
    const result = runAuthorizedGenerationApply(machine, accepted, () => {
      editorMutations += 1
      return { status: 'ready' as const }
    }, () => null)

    expect(panelClears).toBe(1)
    expect(result.status).toBe('unauthorized')
    expect(editorMutations).toBe(0)
  })

  it('authorizes one current Apply mutation and commits exactly once', () => {
    const machine = createGenerationRunStateMachine()
    const preview = makePreview('current')
    machine.dispatch({ type: 'START_WORKER', requestId: 'current' })
    machine.dispatch({ type: 'BEGIN_ACCEPTANCE', epoch: 1 })
    machine.dispatch({ type: 'ACCEPTED_PREVIEW', epoch: 1, preview })
    let editorMutations = 0

    const result = runAuthorizedGenerationApply(
      machine,
      preview,
      () => {
        editorMutations += 1
        return { status: 'ready' as const }
      },
      () => null,
    )

    expect(result.status).toBe('applied')
    expect(editorMutations).toBe(1)
    expect(machine.snapshot().phase).toBe('ready')
    expect(runAuthorizedGenerationApply(machine, preview, () => {
      editorMutations += 1
      return { status: 'ready' as const }
    }, () => null).status).toBe('unauthorized')
    expect(editorMutations).toBe(1)
  })

  it('correlates stale malformed worker callbacks before trust parsing', () => {
    const machine = createGenerationRunStateMachine()
    machine.dispatch({ type: 'START_WORKER', requestId: 'old' })
    const oldEpoch = machine.snapshot().epoch
    machine.dispatch({ type: 'START_WORKER', requestId: 'current' })
    let parseCalls = 0

    const parsed = parseCurrentGenerationWorkerResponse({
      machine,
      epoch: oldEpoch,
      requestId: 'old',
      activeRequestId: 'current',
      value: { malformed: true },
      parse: () => {
        parseCalls += 1
        throw new Error('must not parse stale callback')
      },
    })

    expect(parsed).toBeNull()
    expect(parseCalls).toBe(0)
  })

  it('fails and deactivates the current run when worker response parsing throws', () => {
    const machine = createGenerationRunStateMachine()
    machine.dispatch({ type: 'START_WORKER', requestId: 'current' })
    const epoch = machine.snapshot().epoch

    expect(() => parseCurrentGenerationWorkerResponse({
      machine,
      epoch,
      requestId: 'current',
      activeRequestId: 'current',
      value: { malformed: true },
      parse: () => { throw new Error('invalid worker response') },
    })).toThrow('invalid worker response')

    expect(machine.snapshot()).toMatchObject({
      active: null,
      phase: 'error',
      error: 'invalid worker response',
    })
  })

  it('drives cleanup effects into panel state and worker lifecycle', () => {
    const machine = createGenerationRunStateMachine()
    const calls: string[] = []
    const handlers = {
      terminateWorker: () => calls.push('terminate'),
      postCancel: (requestId: string) => calls.push(`cancel:${requestId}`),
      clearIncompatibleState: () => calls.push('clear'),
    }

    dispatchGenerationPanelEvent(machine, { type: 'START_WORKER', requestId: 'run' }, handlers)
    dispatchGenerationPanelEvent(machine, { type: 'CANCEL' }, handlers)

    expect(calls).toEqual([
      'terminate', 'clear',
      'cancel:run', 'terminate', 'clear',
    ])
    expect(machine.snapshot()).toMatchObject({ phase: 'idle', preview: null, gallery: [] })
  })
})
