import { describe, expect, it } from 'vitest'

import { OBJECT_TEMPLATES } from '../../../generators/objectTemplates'
import type { EditorDocument } from '../../../domain/editorDocument'
import type { EditorProp } from '../../../domain/editorProps'
import { propDrawing, propSymbol } from '../propSymbols'

const MAX_STROKES = 5
const MAX_POINTS_PER_STROKE = 8

describe('propSymbol', () => {
  it('provides bounded, compact vector glyphs for every catalog template', () => {
    for (const templateId of Object.keys(OBJECT_TEMPLATES)) {
      const symbol = propSymbol(templateId)
      expect(symbol, templateId).not.toHaveLength(0)
      expect(symbol.length, templateId).toBeLessThanOrEqual(MAX_STROKES)
      for (const stroke of symbol) {
        expect(stroke.points.length, templateId).toBeGreaterThanOrEqual(2)
        expect(stroke.points.length, templateId).toBeLessThanOrEqual(MAX_POINTS_PER_STROKE)
        for (const point of stroke.points) {
          expect(point.x, templateId).toBeGreaterThanOrEqual(-.5)
          expect(point.x, templateId).toBeLessThanOrEqual(.5)
          expect(point.y, templateId).toBeGreaterThanOrEqual(-.5)
          expect(point.y, templateId).toBeLessThanOrEqual(.5)
        }
      }
    }
  })

  it('is deterministic, has semantic distinctions, and falls back to generic', () => {
    expect(propSymbol('bed')).toEqual(propSymbol('bed'))
    expect(propSymbol('bed')).not.toEqual(propSymbol('med_bed'))
    expect(propSymbol('chair')).not.toEqual(propSymbol('sofa'))
    expect(propSymbol('terminal')).not.toEqual(propSymbol('server_rack'))
    expect(propSymbol('not-a-catalog-template')).toEqual(propSymbol('generic'))
  })

  it('rotates local glyph coordinates before exact safe translation to the prop centre', () => {
    const document = { decks: [{ id: 'deck', rooms: [] }] } as unknown as EditorDocument
    const prop = (position: { x: number; y: number }): EditorProp => ({
      id: 'prop', deckId: 'deck', layerId: 'props', templateId: 'bed', name: 'Bed', position,
      width: 1024, height: 2048, rotation: 37, visibility: 'player',
    })
    const base = propDrawing(document, prop({ x: 2048, y: 4096 }))
    const shifted = propDrawing(document, prop({ x: 1_002_048, y: -1_995_904 }))
    expect(shifted).toEqual(base.map(stroke => ({ ...stroke, points: stroke.points.map(point => ({
      x: point.x + 1_000_000, y: point.y - 2_000_000,
    })) })))
    expect(() => propDrawing(document, prop({ x: Number.MAX_SAFE_INTEGER, y: 0 }))).toThrow(/safe geometry units/)
  })
})
