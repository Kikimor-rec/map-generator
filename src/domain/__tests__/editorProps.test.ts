import { describe, expect, it } from 'vitest'

import { createMapDocumentV2, stableId, type MapDocumentV2, type MapDocumentV2Content } from '../mapDocumentV2'
import {
  MAX_EDITOR_PROPS,
  normalizeEditorProps,
  propBounds,
  propFootprint,
  propPosition,
  validatePropPlacement,
  type EditorProp,
} from '../editorProps'

const id = (value: string) => stableId(value)
const U = 1024

function document(options: { readonly hole?: boolean; readonly door?: boolean } = {}): MapDocumentV2 {
  const hole = options.hole ? [{ outer: [{ x: 4096, y: 4096 }, { x: 6144, y: 4096 }, { x: 6144, y: 6144 }, { x: 4096, y: 6144 }], holes: [] }] : []
  const content: MapDocumentV2Content = {
    id: 'map', archetype: 'station', provenance: { source: 'test', sourceVersion: '1', stages: [] }, decks: [{
      id: 'deck', name: 'Deck', level: 0,
      facilityEnvelope: { id: 'hull', archetype: 'station', geometry: { polygons: [{ outer: [{ x: 0, y: 0 }, { x: 10240, y: 0 }, { x: 10240, y: 10240 }, { x: 0, y: 10240 }], holes: hole.map(value => value.outer) }] } },
      rooms: [{ id: 'room', type: 'operations', name: 'Room', geometry: { kind: 'rect', x: 1024, y: 1024, width: 4096, height: 4096 }, ports: options.door ? [{ id: 'port', side: 'north', offset: 0.5, mode: 'fixed', routeIds: [], doorId: 'door' }] : [] }],
      doors: options.door ? [{ id: 'door', roomId: 'room', portId: 'port', semantic: 'standard', routeIds: [], pressureBoundary: false, exterior: false }] : [],
      routes: [], junctions: [], layers: [{ id: 'layer', role: 'objects', name: 'Objects', visible: true, locked: false, opacity: 1, order: 0, elements: [
        { kind: 'envelope', id: 'hull' }, { kind: 'room', id: 'room' }, ...(options.door ? [{ kind: 'door' as const, id: 'door' }] : []),
      ] }],
    }],
  }
  return createMapDocumentV2(content)
}

function prop(overrides: Partial<EditorProp> = {}): EditorProp {
  return {
    id: id('prop'), deckId: id('deck'), layerId: id('layer'), templateId: 'chair', name: 'Chair',
    position: { x: 3072, y: 3072 }, width: U, height: U, rotation: 0, visibility: 'player', ...overrides,
  }
}

describe('editor props', () => {
  it('rounds arbitrary rotations canonically and preserves right-angle dimensions', () => {
    const map = document()
    const rotated = prop({ width: 1000, height: 2000, rotation: 90, position: { x: 5000, y: 5000 } })
    expect(propFootprint(map, rotated).polygons[0].outer).toEqual([
      { x: 6000, y: 4500 }, { x: 6000, y: 5500 }, { x: 4000, y: 5500 }, { x: 4000, y: 4500 },
    ])
    expect(propBounds(map, rotated)).toEqual({ x: 4000, y: 4500, width: 2000, height: 1000 })
    expect(propFootprint(map, prop({ rotation: 37 })).polygons[0].outer).toEqual([
      { x: 2971, y: 2355 }, { x: 3789, y: 2971 }, { x: 3173, y: 3789 }, { x: 2355, y: 3173 },
    ])
    const origin = prop({ rotation: 37 })
    const translated = prop({ rotation: 37, position: { x: Number.MAX_SAFE_INTEGER - 4096, y: Number.MAX_SAFE_INTEGER - 4096 } })
    const local = propFootprint(map, origin).polygons[0].outer.map(point => ({ x: point.x - origin.position.x, y: point.y - origin.position.y }))
    const translatedLocal = propFootprint(map, translated).polygons[0].outer.map(point => ({ x: point.x - translated.position.x, y: point.y - translated.position.y }))
    expect(translatedLocal).toEqual(local)
  })

  it('resolves free centres and pinned local offsets from room bounds', () => {
    const map = document()
    expect(propPosition(map, prop())).toEqual({ x: 3072, y: 3072 })
    expect(propPosition(map, prop({ roomId: id('room'), position: { x: 2048, y: 3072 } }))).toEqual({ x: 3072, y: 4096 })
  })

  it('keeps props inside the hull and their pinned room, including hull holes', () => {
    const map = document({ hole: true })
    expect(() => validatePropPlacement(map, prop({ position: { x: 5120, y: 5120 }, width: 512, height: 512 }), [])).toThrow(/outside the facility envelope/)
    expect(() => validatePropPlacement(map, prop({ roomId: id('room'), position: { x: 3900, y: 2048 }, width: 512, height: 512 }), [])).toThrow(/outside pinned room/)
  })

  it('rejects area overlap but allows props to touch at an edge', () => {
    const map = document()
    const first = prop()
    expect(() => validatePropPlacement(map, prop({ id: id('overlap'), position: { x: 3500, y: 3072 } }), [first])).toThrow(/overlaps prop/)
    expect(() => validatePropPlacement(map, prop({ id: id('touch'), position: { x: 4096, y: 3072 } }), [first])).not.toThrow()
  })

  it('rejects a prop in a door approach', () => {
    const map = document({ door: true })
    expect(() => validatePropPlacement(map, prop({ position: { x: 3072, y: 1500 }, width: 512, height: 512 }), [])).toThrow(/blocks door door approach/)
  })

  it('normalizes bounded frozen props and rejects duplicate, dangling, unsafe, and excessive input', () => {
    const map = document()
    const used = new Set<string>(['map', 'deck', 'hull', 'room', 'layer'])
    const normalized = normalizeEditorProps(map, [prop()], used)
    expect(Object.isFrozen(normalized)).toBe(true)
    expect(Object.isFrozen(normalized[0])).toBe(true)
    expect(Object.isFrozen(normalized[0].position)).toBe(true)
    expect(normalized[0].locked).toBe(false)
    expect(used.has('prop')).toBe(true)
    expect(() => normalizeEditorProps(map, [prop()], new Set(['prop']))).toThrow(/Duplicate prop id/)
    expect(() => normalizeEditorProps(map, [prop({ roomId: id('missing') })], new Set())).toThrow(/missing room/)
    expect(() => normalizeEditorProps(map, [{ ...prop(), locked: 'yes' } as unknown as EditorProp], new Set())).toThrow(/lock must be a boolean/)
    expect(() => normalizeEditorProps(map, [prop({ position: { x: Number.MAX_SAFE_INTEGER, y: 0 }, roomId: id('room') })], new Set())).toThrow(/exceeds safe geometry/)
    expect(() => normalizeEditorProps(map, Array.from({ length: MAX_EDITOR_PROPS + 1 }, (_, index) => prop({ id: id(`prop-${index}`) })), new Set())).toThrow(/at most/)
  })
})
