import { describe, expect, it } from 'vitest'

import {
  aggregateGalleryAttempts,
  buildGalleryProject,
  buildGenerationWorkerRequest,
  formatGallerySelectionSummary,
  fitViewportForEditorData,
  getGenerationProfileOptions,
  getGenerationProfilePresentation,
} from '../generationPanelModel'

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
