import { describe, expect, it } from 'vitest'

import { createMapDocumentV2, type MapDocumentV2 } from '../../../domain/mapDocumentV2'
import { normalizeEditorDocument } from '../../../domain/editorDocument'
import { roomLabelBox } from '../../../domain/editorRoomGeometry'
import { closedHullPoint, rectangleHullGeometry } from '../../../domain/editorHullGeometry'
import { layoutAnnotation } from '../../../domain/annotationTextLayout'
import { CANONICAL_UNITS_PER_CELL } from '../../canvas/canonicalCanvasProjection'
import { organizeDeckLayers } from '../../../domain/editorLayers'
import { buildCanonicalScene, canonicalDeckFitBounds } from '../canonicalScene'
import { prepareMapFileImport } from '../../panels/mapFileImport'
import { serializeEditorProject } from '../../../persistence/editorProjectPersistence'
import { exportCanonicalDeckSvg, fitCanonicalSceneBounds } from '../canonicalSceneExport'

const U = CANONICAL_UNITS_PER_CELL

function documentWithNegativeGeometry(): MapDocumentV2 {
  return createMapDocumentV2({
    id: 'export-fixture',
    archetype: 'ship',
    generatorVersion: 'test',
    provenance: { source: 'test', sourceVersion: '1', stages: [] },
    decks: [{
      id: 'deck-1', name: 'Deck <One>', level: 1,
      facilityEnvelope: { id: 'hull', archetype: 'ship', geometry: { polygons: [{
        outer: [{ x: -2 * U, y: -U }, { x: 4 * U, y: -U }, { x: 4 * U, y: 3 * U }, { x: -2 * U, y: 3 * U }],
      }] } },
      structuralVoids: [{
        id: 'void-1', kind: 'reactor', traversable: false, visibleToPlayer: true,
        geometry: { polygons: [{ outer: [{ x: 2 * U, y: 0 }, { x: 3 * U, y: 0 }, { x: 3 * U, y: U }, { x: 2 * U, y: U }] }] },
      }],
      zonePolygons: [], junctions: [],
      rooms: [{
        id: 'room-1', type: 'lab', name: 'Lab <A & B> with a deliberately long unknown Ω label',
        geometry: { kind: 'rect', x: -U, y: 0, width: 2 * U, height: U },
        ports: [{ id: 'port-1', side: 'east', offset: 0.5, mode: 'fixed', routeIds: ['route-1'], doorId: 'door-1' }],
        exterior: false, tags: [],
      }],
      doors: [{
        id: 'door-1', roomId: 'room-1', portId: 'port-1', semantic: 'secure', routeIds: ['route-1'],
        pressureBoundary: false, exterior: false,
      }],
      routes: [{
        id: 'route-1', kind: 'corridor', layerId: 'layer-1', width: U / 2, clearance: 0,
        startAnchor: { kind: 'roomPort', roomId: 'room-1', portId: 'port-1' },
        endAnchor: { kind: 'free', position: { x: 3 * U, y: U / 2 } },
        path: { kind: 'orthogonal', points: [
          { id: 'route-1-a', position: { x: U, y: U / 2 }, locked: false },
          { id: 'route-1-b', position: { x: 3 * U, y: U / 2 }, locked: false },
        ], segmentIds: ['route-1-segment'] }, linkedRouteIds: [],
      }],
      layers: [{
        id: 'layer-1', role: 'architecture', name: 'Architecture', visible: true, locked: false, opacity: 1, order: 0,
        elements: [{ kind: 'envelope', id: 'hull' }, { kind: 'structuralVoid', id: 'void-1' }, { kind: 'room', id: 'room-1' }, { kind: 'port', id: 'port-1' }, { kind: 'door', id: 'door-1' }, { kind: 'route', id: 'route-1' }],
      }],
    }],
  })
}

describe('exportCanonicalDeckSvg', () => {
  it('keeps polygon labels inside filled space and exports exact holes', () => {
    const source = documentWithNegativeGeometry(), deck = source.decks[0]
    const geometry = { polygons: [{ outer: rectangleHullGeometry(0,0,20*U,20*U).polygons[0].outer, holes: [rectangleHullGeometry(6*U,6*U,8*U,8*U).polygons[0].outer] }] }
    const room = { ...deck.rooms[0], ports: [], geometry: { kind: 'polygon' as const, geometry } }
    const document = normalizeEditorDocument({ ...source, decks: [{ ...deck, rooms: [room], doors: [], routes: [], structuralVoids: [], layers: deck.layers.map(layer => ({ ...layer, elements: [{ kind: 'room' as const, id: room.id }] })) }] })
    const box = roomLabelBox(room.geometry)
    expect(box.width).toBeGreaterThan(0)
    const scene = buildCanonicalScene(document, deck.id)
    const label = scene.primitives.find(value => value.kind === 'text' && value.title === room.name)
    expect(label).toBeDefined()
    if (label?.kind === 'text') expect(closedHullPoint({ x: Math.round(label.x*U/40), y: Math.round(label.y*U/40) }, geometry)).toBe(true)
    expect(scene.primitives.find(value => value.kind === 'path' && value.style.role === 'room')).toMatchObject({ rings: [expect.any(Array), expect.any(Array)] })
    expect(exportCanonicalDeckSvg(document, deck.id).svg).toContain('fill-rule="evenodd"')
  })

  it('exports escaped shared note layout and removes GM content and bounds from player exports', () => {
    const map = documentWithNegativeGeometry()
    const note = { id: 'note', deckId: 'deck-1', layerId: 'layer-1', text: 'Сигнал <A & B>\nВторая строка',
      position: { x: 8 * U, y: -4 * U }, width: 8 * U, fontSize: 384, visibility: 'player' as const }
    const document = normalizeEditorDocument({ ...map, annotations: [note, { ...note, id: 'secret',
      text: 'SECRET-GM', position: { x: -50 * U, y: -50 * U }, visibility: 'gm' }] } as Parameters<typeof normalizeEditorDocument>[0])
    const player = exportCanonicalDeckSvg(document, undefined, { audience: 'player', includeRoomKey: false })
    const gm = exportCanonicalDeckSvg(document, undefined, { audience: 'gm', includeRoomKey: false })
    expect(player.svg).toContain('Сигнал &lt;A &amp; B&gt;')
    expect(player.svg).toContain('Вторая строка')
    expect(player.svg).not.toContain('SECRET-GM')
    expect(player.svg).not.toContain('data-annotation-id="secret"')
    expect(gm.svg).toContain('SECRET-GM')
    expect(player.bounds.x).toBeGreaterThan(gm.bounds.x)
    expect(player.bounds.width).toBeGreaterThan(exportCanonicalDeckSvg(map).mapBounds.width)
    expect(exportCanonicalDeckSvg({ ...map, annotations: [] }).svg).toBe(exportCanonicalDeckSvg(map).svg)
  })

  it('omits notes on invisible layers and hidden structural voids from player exports', () => {
    const map = documentWithNegativeGeometry()
    const document = { ...map, decks: map.decks.map(deck => ({ ...deck,
      structuralVoids: deck.structuralVoids.map(value => ({ ...value, visibleToPlayer: false })),
      layers: [...deck.layers, { ...deck.layers[0], id: 'hidden-notes', elements: [], visible: false }],
    })), annotations: [{ id: map.id, deckId: map.decks[0].id, layerId: 'hidden-notes',
      text: 'Hidden note', position: { x: 0, y: 0 }, width: 8 * U, fontSize: 384, visibility: 'player' as const }] }
    expect(exportCanonicalDeckSvg(document, undefined, { audience: 'player' }).svg).not.toContain('Hidden note')
    expect(exportCanonicalDeckSvg(document, undefined, { audience: 'player' }).svg).not.toContain('<path class="void"')
    expect(exportCanonicalDeckSvg(document, undefined, { audience: 'gm' }).svg).toContain('<path class="void"')
  })

  it('wraps long Unicode notes and preserves line breaks without overflowing the text box', () => {
    const note = { text: 'А'.repeat(90) + '\r\n\r\nПодсказка\t😀', width: 2048, fontSize: 1024 }
    const layout = layoutAnnotation(note)
    expect(layout.lines.join('')).toContain('😀')
    expect(layout.lines).toContain('')
    expect(layout.lines.join('')).not.toContain('…')
    for (const line of layout.lines) expect(Array.from(line).length * 0.6 * note.fontSize + 2 * layout.padding).toBeLessThanOrEqual(note.width)
  })

  it('makes imported control characters XML-safe without changing the project text or valid emoji', () => {
    const map = documentWithNegativeGeometry()
    const text = 'clue\u0000\u0001\uD800\uFFFE😀\ntext'
    const document = { ...map, annotations: [{ id: map.id, deckId: map.decks[0].id, layerId: map.decks[0].layers[0].id,
      text, position: { x: 0, y: 0 }, width: 8 * U, fontSize: 384, visibility: 'player' as const }] }
    const exported = exportCanonicalDeckSvg(document, undefined, { audience: 'player' })
    for (const invalid of ['\u0000', '\u0001', '\uD800', '\uFFFE']) expect(exported.svg).not.toContain(invalid)
    expect(exported.svg).toContain('clue����😀')
    expect(document.annotations[0].text).toBe(text)
  })

  it('exports a whole negative-coordinate deck with hull, room, route, door, and escaped labels', () => {
    const exported = exportCanonicalDeckSvg(documentWithNegativeGeometry(), 'deck-1')

    expect(exported.bounds.x).toBeLessThan(-40)
    expect(exported.bounds.y).toBeLessThan(0)
    expect(exported.svg).toContain('<path class="hull"')
    expect(exported.svg).toContain('<rect class="room"')
    expect(exported.svg).toContain('<polyline class="route"')
    expect(exported.svg).toContain('stroke-width="20"')
    expect(exported.svg).toContain('<path class="void"')
    expect(exported.svg).toContain('<line class="door"')
    expect(exported.svg).toContain('Lab &lt;A &amp; B&gt;')
    expect(exported.svg).toContain('<tspan')
    expect(exported.svg).toContain('Ω')
    expect(exported.svg).not.toContain('Lab <A & B>')
    expect(exported.svg).not.toContain('selection')
  })

  it('keeps long room names in an external numbered key without changing map fit bounds', () => {
    const document = documentWithNegativeGeometry()
    const before = JSON.stringify(document)
    const exported = exportCanonicalDeckSvg(document)
    expect(exported.svg).toContain('class="room-key"')
    expect(exported.svg).toContain('data-room-number="01"')
    const roomLabel = exported.svg.match(/<text class="label"[^>]*>(.*?)<\/text>/)?.[1]
    expect(roomLabel).toMatch(/>01<\/tspan>/)
    expect(roomLabel?.replace(/<title>.*?<\/title>/, '')).not.toContain('Lab')
    expect(exported.bounds.width).toBeGreaterThan(exported.mapBounds.width)
    expect(exported.mapBounds.width).toBeLessThan(300)
    const preview = exportCanonicalDeckSvg(document, undefined, { includeRoomKey: false })
    expect(preview.svg).not.toContain('class="room-key"')
    expect(preview.bounds).toEqual(exported.mapBounds)
    expect(JSON.stringify(document)).toBe(before)
  })

  it('rejects non-finite geometry instead of creating an invalid SVG', () => {
    const document = documentWithNegativeGeometry()
    const room = document.decks[0].rooms[0]
    const invalid = { ...document, decks: [{ ...document.decks[0], rooms: [{
      ...room, geometry: { ...room.geometry, x: Number.NaN },
    }] }] } as MapDocumentV2

    expect(() => exportCanonicalDeckSvg(invalid, 'deck-1')).toThrow(/finite/i)
  })
})


describe('fitCanonicalSceneBounds', () => {
  it('uses the smaller scale so a wide full-map scene stays inside the CSS canvas', () => {
    expect(fitCanonicalSceneBounds({ x: 0, y: 0, width: 400, height: 50 }, { width: 200, height: 200 })).toEqual({
      x: 48,
      y: 93.5,
      zoom: 0.26,
    })
  })
})

describe('shared export scene layer and print contracts', () => {
  it('exports only visible player props and includes their schematic strokes in bounds', () => {
    const editable = structuredClone(documentWithNegativeGeometry())
    const deck = editable.decks[0]
    organizeDeckLayers(editable, deck)
    const propsLayer = deck.layers.find(layer => layer.role === 'props')!
    const document = normalizeEditorDocument({ ...editable, props: [
      { id: 'player-prop', deckId: deck.id, layerId: propsLayer.id, templateId: 'bed', name: 'Player bed',
        position: { x: 20 * U, y: 0 }, width: U, height: U, rotation: 90, visibility: 'player' as const },
      { id: 'gm-prop', deckId: deck.id, layerId: propsLayer.id, templateId: 'terminal', name: 'GM terminal',
        position: { x: -30 * U, y: 0 }, width: U, height: U, rotation: 0, visibility: 'gm' as const },
    ] } as Parameters<typeof normalizeEditorDocument>[0])

    const player = buildCanonicalScene(document, undefined, { audience: 'player' })
    const gm = buildCanonicalScene(document, undefined, { audience: 'gm' })
    expect(player.primitives.filter(primitive => primitive.style.role === 'prop')).toHaveLength(2)
    expect(gm.primitives.filter(primitive => primitive.style.role === 'prop')).toHaveLength(6)
    expect(player.bounds.x).toBeGreaterThan(gm.bounds.x)
    expect(player.bounds.width).toBeGreaterThan(exportCanonicalDeckSvg(editable, undefined, { includeRoomKey: false }).mapBounds.width)

    const hidden = { ...document, decks: document.decks.map(candidate => candidate.id !== deck.id ? candidate : {
      ...candidate, layers: candidate.layers.map(layer => layer.id === propsLayer.id ? { ...layer, visible: false } : layer),
    }) }
    expect(buildCanonicalScene(hidden, undefined, { audience: 'gm' }).primitives.some(primitive => primitive.style.role === 'prop')).toBe(false)
    expect(buildCanonicalScene(hidden, undefined, { audience: 'gm', layerIds: [propsLayer.id] }).primitives.filter(primitive => primitive.style.role === 'prop')).toHaveLength(6)
  })

  it('omits hidden architecture and can explicitly include it without mutating the document', () => {
    const map = documentWithNegativeGeometry()
    const hidden = { ...map, decks: [{ ...map.decks[0], layers: map.decks[0].layers.map(layer => ({ ...layer, visible: false, opacity: .4 })) }] }
    const before = JSON.stringify(hidden)
    expect(() => exportCanonicalDeckSvg(hidden)).toThrow(/no exportable geometry/i)
    const explicit = exportCanonicalDeckSvg(hidden, 'deck-1', { layerIds: ['layer-1'], theme: 'print', includeGrid: true })
    expect(explicit.svg).toContain('opacity="0.4"')
    expect(explicit.svg).toContain('id="map-grid"')
    expect(explicit.svg).toContain('#ffffff')
    expect(JSON.stringify(hidden)).toBe(before)
    expect(() => exportCanonicalDeckSvg(hidden, undefined, { layerIds: [] })).toThrow()
    expect(() => exportCanonicalDeckSvg(hidden, undefined, { layerIds: ['missing'] })).toThrow(/Unknown/)
  })
  it('retains document room numbering when only a later room layer is selected', () => {
    const map = documentWithNegativeGeometry(), deck = map.decks[0], room = deck.rooms[0]
    const changed = { ...map, decks: [{ ...deck, rooms: [room, { ...room, id: 'room-2', ports: [], name: 'Visible second room' }],
      layers: [...deck.layers, { ...deck.layers[0], id: 'second', elements: [{ kind: 'room' as const, id: 'room-2' }] }],
    }] }
    const svg = exportCanonicalDeckSvg(changed, undefined, { layerIds: ['second'] }).svg
    expect(svg).toContain('data-room-number="02"')
    expect(svg).not.toContain('Lab &lt;A')
    expect(svg).not.toContain('class="route"')
  })
})

it('opens and fits a valid saved map with every layer hidden and fully transparent', () => {
  const map = documentWithNegativeGeometry()
  const hidden = { ...map, decks: map.decks.map(deck => ({ ...deck, layers: deck.layers.map(layer => ({ ...layer, visible: false, opacity: 0 })) })) }
  const result = prepareMapFileImport(serializeEditorProject(hidden))
  expect(result.ok).toBe(true)
  expect(canonicalDeckFitBounds(hidden).width).toBeGreaterThan(0)
  if (result.ok) expect(result.document.decks[0].layers[0].opacity).toBe(0)
  expect(hidden.decks[0].layers[0].visible).toBe(false)
})


describe('canonical layer export parity', () => {
  it('renders room labels independently, composites in layer order, and obeys overlay grid opacity', () => {
    const document=structuredClone(documentWithNegativeGeometry()), deck=document.decks[0]
    organizeDeckLayers(document,deck)
    const rooms=deck.layers.find(layer=>layer.role==='rooms')!, labels=deck.layers.find(layer=>layer.role==='labels')!, overlays=deck.layers.find(layer=>layer.role==='overlays')!
    Object.assign(rooms,{visible:false});Object.assign(labels,{opacity:.4});Object.assign(overlays,{opacity:.2})
    const first=exportCanonicalDeckSvg(document,undefined,{includeRoomKey:false,includeGrid:true}).svg
    expect(first).not.toContain('class="room"')
    expect(first).toContain('data-room-number="01"')
    expect(first).toContain('opacity="0.4"')
    expect(first.indexOf('class="label"')).toBeLessThan(first.indexOf('fill="url(#map-grid)"'))
    Object.assign(overlays,{order:-1})
    const reordered=exportCanonicalDeckSvg(document,undefined,{includeRoomKey:false,includeGrid:true}).svg
    expect(reordered.indexOf('fill="url(#map-grid)"')).toBeLessThan(reordered.indexOf('class="hull"'))
    Object.assign(overlays,{visible:false});Object.assign(labels,{visible:false})
    const hidden=exportCanonicalDeckSvg(document,undefined,{includeRoomKey:false,includeGrid:true}).svg
    expect(hidden).not.toContain('map-grid');expect(hidden).not.toContain('class="label"')
    const explicit=exportCanonicalDeckSvg(document,undefined,{includeRoomKey:false,layerIds:[labels.id]}).svg
    expect(explicit).toContain('class="label"');expect(explicit).not.toContain('class="hull"')
    Object.assign(labels,{opacity:0})
    expect(()=>exportCanonicalDeckSvg(document,undefined,{layerIds:[labels.id]})).toThrow(/exportable/)
  })
  it('can fit and export a legacy document with no layers without silently changing it', () => {
    const base=documentWithNegativeGeometry(), document={...base,decks:base.decks.map(deck=>({...deck,layers:[],routes:[],doors:[],rooms:[]}))}
    const before=JSON.stringify(document)
    expect(exportCanonicalDeckSvg(document).svg).toContain('class="hull"')
    expect(canonicalDeckFitBounds(document).width).toBeGreaterThan(0)
    expect(JSON.stringify(document)).toBe(before)
  })
})
