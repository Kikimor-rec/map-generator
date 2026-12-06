import { describe, expect, it } from 'vitest'
import type { DeckGeometry } from '@core/types'
import { GEOMETRY_UNITS_PER_CELL } from '../../../domain/geometryUnits'
import { generateGridMap as generateGridMapProduction } from '../../../generators/gridGenerator'
import { createStrictTestProductionGenerationDependencies } from '../../../testing/productionGenerationDependencies'
import { acceptGeneratedMapV2 } from '../../../persistence/generatedMapV2Acceptance'
import { projectEnvelopeAuthoredV3ToV2 } from '../../../domain/mapDocumentProjection'
import { projectCanonicalDocumentForCanvas } from '../canonicalCanvasProjection'
import {
  buildBlueprintSectionLines,
  buildDeckGeometryRenderPaths,
} from '../deckGeometry'

const dependencies = createStrictTestProductionGenerationDependencies('2026-08-03T00:00:00.000Z')
const generateGridMap = (options: Parameters<typeof generateGridMapProduction>[0]) =>
  generateGridMapProduction(options, dependencies)

const square = (left: number, top: number, right: number, bottom: number) => ({
  polygons: [{
    outer: [
      { x: left, y: top },
      { x: right, y: top },
      { x: right, y: bottom },
      { x: left, y: bottom },
    ],
  }],
})

describe('buildDeckGeometryRenderPaths', () => {
  it('returns empty paths for legacy decks without geometry', () => {
    expect(buildDeckGeometryRenderPaths(undefined, 40)).toEqual({
      envelope: [],
      structuralVoids: [],
    })
  })

  it('projects canonical geometry units into editor pixels', () => {
    const geometry: DeckGeometry = {
      unitsPerCell: GEOMETRY_UNITS_PER_CELL,
      facilityEnvelope: square(
        0,
        0,
        GEOMETRY_UNITS_PER_CELL * 2,
        GEOMETRY_UNITS_PER_CELL
      ),
      structuralVoids: [],
    }

    const paths = buildDeckGeometryRenderPaths(geometry, 40)

    expect(paths.envelope[0].outer).toEqual([
      { x: 0, y: 0 },
      { x: 80, y: 0 },
      { x: 80, y: 40 },
      { x: 0, y: 40 },
    ])
  })

  it('preserves envelope holes and structural void polygons', () => {
    const geometry: DeckGeometry = {
      unitsPerCell: GEOMETRY_UNITS_PER_CELL,
      facilityEnvelope: {
        polygons: [{
          outer: square(0, 0, 4096, 4096).polygons[0].outer,
          holes: [square(1024, 1024, 2048, 2048).polygons[0].outer],
        }],
      },
      structuralVoids: [square(2048, 2048, 3072, 3072)],
    }

    const paths = buildDeckGeometryRenderPaths(geometry, 32)

    expect(paths.envelope[0].holes[0]).toEqual([
      { x: 32, y: 32 },
      { x: 64, y: 32 },
      { x: 64, y: 64 },
      { x: 32, y: 64 },
    ])
    expect(paths.structuralVoids[0].outer).toEqual([
      { x: 64, y: 64 },
      { x: 96, y: 64 },
      { x: 96, y: 96 },
      { x: 64, y: 96 },
    ])
  })

  it('builds clipped blueprint section guides at the large-grid cadence', () => {
    const paths = buildDeckGeometryRenderPaths({
      unitsPerCell: GEOMETRY_UNITS_PER_CELL,
      facilityEnvelope: square(0, 0, GEOMETRY_UNITS_PER_CELL * 10, GEOMETRY_UNITS_PER_CELL * 6),
      structuralVoids: [],
    }, 40)

    const lines = buildBlueprintSectionLines(paths, 40)

    expect(lines).toEqual(expect.arrayContaining([
      { start: { x: 160, y: 0 }, end: { x: 160, y: 240 }, major: true },
      { start: { x: 0, y: 160 }, end: { x: 400, y: 160 }, major: true },
    ]))
    expect(lines.some(line => line.major)).toBe(true)
  })

  it('rejects invalid display scale without throwing', () => {
    const geometry: DeckGeometry = {
      unitsPerCell: 0,
      facilityEnvelope: square(0, 0, 1024, 1024),
      structuralVoids: [],
    }

    const paths = buildDeckGeometryRenderPaths(geometry, 40)
    expect(paths.envelope).toEqual([])
  })

  it('preserves generated geometry through the editor adapter', () => {
    const result = generateGridMap({
      seed: 'deck-geometry-editor-adapter',
      archetype: 'ship',
      sizeTier: 'sm',
    })

    expect(result.success).toBe(true)
    const accepted = acceptGeneratedMapV2(result.map)
    if (!accepted.success) throw new Error(JSON.stringify(accepted.diagnostics))
    const canonicalDocument = projectEnvelopeAuthoredV3ToV2(accepted.accepted.document)
    const editorData = projectCanonicalDocumentForCanvas(
      canonicalDocument,
    ).decks[0]
    expect(editorData.geometry?.unitsPerCell).toBe(1024)
    expect(editorData.geometry?.facilityEnvelope)
      .toEqual(canonicalDocument.decks[0].facilityEnvelope.geometry)
    expect(editorData.geometry?.structuralVoids)
      .toEqual(canonicalDocument.decks[0].structuralVoids.map(value => value.geometry))
  })
})
