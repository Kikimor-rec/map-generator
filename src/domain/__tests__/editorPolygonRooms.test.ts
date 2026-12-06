import { describe, expect, it } from 'vitest'
import { geometryInteriorsOverlap, createGeometryWorkBudget, rectangleHullGeometry as rect } from '../editorHullGeometry'
import { normalizeEditorDocument, type EditorDocument } from '../editorDocument'
import { stableId as id, createMapDocumentV2 } from '../mapDocumentV2'
import { prepareEditorTransaction, type EditorCommand } from '../editorCommands'
import { captureEditorPreset } from '../editorPresets'
import { createBlankCanonicalDocument } from '../../store/editorDocumentController'
import { createEditorStore } from '../../store/editorStore'
import { roomLabelBox } from '../editorRoomGeometry'
import { emptyRoomNotes } from '../editorNotes'
import { serializeEditorProject, parseEditorProjectJson } from '../../persistence/editorProjectPersistence'
import { parseEditorPresetJson, serializeEditorPreset } from '../../persistence/editorPresetPersistence'
import type { MultiPolygon } from '../../geometry/types'

const U = 1024
function polygon(): MultiPolygon {
  return { polygons: [{ outer: [{ x: 4*U, y: 4*U }, { x: 12*U, y: 4*U }, { x: 12*U, y: 7*U },
    { x: 8*U, y: 7*U }, { x: 8*U, y: 12*U }, { x: 4*U, y: 12*U }], holes: [] }] }
}
function fixture(): EditorDocument {
  const blank = createBlankCanonicalDocument('polygon-groups'), deck = blank.decks[0]
  const created = prepareEditorTransaction(blank, { commands: [{ type: 'CreateRoom', deckId: deck.id,
    roomId: id('outline'), name: 'Engineering wing', roomType: 'engineering', geometry: { kind: 'rect', x: 4*U, y: 4*U, width: 8*U, height: 8*U } },
  { type: 'CreateRoom', deckId: deck.id, roomId: id('cabin'), name: 'Crew cabin', roomType: 'crew_quarters', geometry: { kind: 'rect', x: 16*U, y: 4*U, width: 4*U, height: 4*U } }] })
  if (created.status !== 'ready') throw new Error('Fixture failed')
  const propsLayer = deck.layers.find(layer => layer.role === 'props')!.id
  const labelsLayer = deck.layers.find(layer => layer.role === 'notes')!.id
  return normalizeEditorDocument({ ...created.candidate, decks: [{ ...created.candidate.decks[0], rooms: created.candidate.decks[0].rooms.map(room => room.id === 'outline' ? { ...room, geometry: { kind: 'polygon', geometry: polygon() } } : room) }],
    props: [{ id: id('chair'), deckId: deck.id, layerId: propsLayer, templateId: 'chair', name: 'Repair chair', roomId: id('outline'), position: { x: U, y: U }, width: U/2, height: U/2, rotation: 0, visibility: 'player' }],
    annotations: [{ id: id('label'), deckId: deck.id, layerId: labelsLayer, roomId: id('outline'), position: { x: U, y: U }, text: 'GM clue', width: U, fontSize: U/4, visibility: 'gm' }],
    roomNotes: [{ ...emptyRoomNotes(), deckId: deck.id, roomId: id('outline'), purpose: 'Private wing notes' }],
    groups: [{ id: id('wing-group'), deckId: deck.id, name: 'Engineering and crew', members: [{ kind: 'room', id: id('outline') }, { kind: 'room', id: id('cabin') }] }],
  })
}
function ready(base: EditorDocument, command: EditorCommand) {
  const result = prepareEditorTransaction(base, { commands: [command] })
  if (result.status !== 'ready') throw new Error(result.status === 'rejected' ? result.message : 'Unexpected noop')
  return result.candidate
}

describe('exact polygon filled-interior overlap', () => {
  it.each([false, true])('distinguishes coincident walls from positive area with reversed winding=%s', reverse => {
    const a = rect(0, 0, 10, 10), b = rect(10, 0, 10, 10)
    if (reverse) for (const geometry of [a,b]) for (const p of geometry.polygons) (p.outer as {x:number;y:number}[]).reverse()
    expect(geometryInteriorsOverlap(a,b)).toBe(false)
    expect(geometryInteriorsOverlap(a,a)).toBe(true)
    expect(geometryInteriorsOverlap(a,rect(9,0,10,10))).toBe(true)
    expect(geometryInteriorsOverlap(a,rect(10,10,10,10))).toBe(false)
  })
  it('accepts rooms inside a hole or concave empty notch, and rejects containment across filled space', () => {
    const a = { polygons: [{ outer: rect(0,0,12,12).polygons[0].outer, holes: [rect(2,2,8,8).polygons[0].outer] }] }
    expect(geometryInteriorsOverlap(a,rect(2,2,8,8))).toBe(false)
    expect(geometryInteriorsOverlap(a,rect(3,3,2,2))).toBe(false)
    expect(geometryInteriorsOverlap(a,rect(1,1,2,2))).toBe(true)
    const l = polygon()
    expect(geometryInteriorsOverlap(l,rect(9*U,8*U,2*U,2*U))).toBe(false)
    expect(geometryInteriorsOverlap(l,rect(7*U,8*U,2*U,2*U))).toBe(true)
  })
  it('handles multiple components, diagonal crossing and near-safe-integer one-unit slivers exactly', () => {
    const components = { polygons: [...rect(0,0,2,2).polygons, ...rect(20,20,2,2).polygons] }
    expect(geometryInteriorsOverlap(components,rect(10,10,2,2))).toBe(false)
    expect(geometryInteriorsOverlap(components,rect(21,21,2,2))).toBe(true)
    const triangle = { polygons: [{ outer: [{x:0,y:0},{x:20,y:0},{x:0,y:20}], holes: [] }] }
    expect(geometryInteriorsOverlap(triangle,rect(10,10,5,5))).toBe(false)
    expect(geometryInteriorsOverlap(triangle,rect(9,9,5,5))).toBe(true)
    const max = Number.MAX_SAFE_INTEGER - 40
    expect(geometryInteriorsOverlap(rect(max,max,10,10),rect(max+9,max+9,10,10))).toBe(true)
    expect(geometryInteriorsOverlap(rect(max,max,10,10),rect(max+10,max,10,10))).toBe(false)
  })
})

describe('canonical polygon group translation and transfer', () => {
  it('moves mixed rooms together with pins/notes and preserves one exact history/file cycle', () => {
    const base = fixture(), deckId = base.decks[0].id, before = serializeEditorProject(base), store = createEditorStore()
    store.getState().loadDocumentBaseline(base)
    const command: EditorCommand = { type: 'MoveObjects', deckId, roomIds: [id('outline'),id('cabin')], annotationIds: [id('label')], propIds: [id('chair')], delta: { x: 0, y: 10*U } }
    const result = store.getState().executeTransaction({ commands: [command] })
    expect(result.status, result.status === 'rejected' ? result.message : undefined).toBe('ready')
    const moved = store.getState().document!, after = serializeEditorProject(moved)
    const geometry = moved.decks[0].rooms[0].geometry
    expect(geometry.kind === 'polygon' && geometry.geometry.polygons[0].outer[0]).toEqual({ x: 4*U, y: 14*U })
    expect(moved.props).toEqual(base.props)
    expect(moved.annotations).toEqual(base.annotations)
    expect(moved.roomNotes).toEqual(base.roomNotes)
    expect(moved.groups).toEqual(base.groups)
    expect(store.getState().history).toHaveLength(1)
    expect(parseEditorProjectJson(after).ok).toBe(true)
    store.getState().undo(); expect(serializeEditorProject(store.getState().document!)).toBe(before)
    store.getState().redo(); expect(serializeEditorProject(store.getState().document!)).toBe(after)
  })
  it('duplicates and exports/imports polygon groups with fresh IDs, exact shape/pins and notes', () => {
    const base = fixture(), deckId = base.decks[0].id, refs = base.decks[0].rooms.map(room => ({ kind: 'room' as const, id: room.id }))
    const copied = ready(base,{ type: 'DuplicateObjects', deckId, entities: refs, idPrefix: id('copy'), delta: { x: 0, y: 10*U } })
    expect(copied.decks[0].rooms).toHaveLength(4)
    expect(copied.decks[0].rooms[2].geometry.kind).toBe('polygon')
    expect(copied.props).toHaveLength(2)
    expect(copied.groups).toHaveLength(2)
    const captured = captureEditorPreset(base,deckId,refs,id('polygon-preset'),'Engineering module')
    const portable = parseEditorPresetJson(serializeEditorPreset(captured))
    const target = createBlankCanonicalDocument('target')
    const inserted = ready(target,{ type: 'InsertPreset', deckId: target.decks[0].id, preset: portable, idPrefix: id('paste'), position: { x: 4*U, y: 4*U } })
    expect(inserted.decks[0].rooms[0].geometry).toEqual(base.decks[0].rooms[0].geometry)
    expect(inserted.props?.[0].position).toEqual(base.props?.[0].position)
    expect(inserted.annotations?.[0].visibility).toBe('gm')
    expect(inserted.roomNotes?.[0].purpose).toBe('Private wing notes')
    expect(parseEditorProjectJson(serializeEditorProject(inserted)).ok).toBe(true)
  })
  it('checks polygon single-room movement against overlap/hull/voids and keeps rejected candidates unchanged', () => {
    const base = fixture(), deckId = base.decks[0].id
    for (const delta of [{x:10*U,y:0},{x:-5*U,y:0},{x:0,y:30*U}]) expect(prepareEditorTransaction(base,{commands:[{type:'MoveRoom',deckId,roomId:id('outline'),delta}]})).toMatchObject({status:'rejected',candidate:base})
    const voided = normalizeEditorDocument({...base,decks:[{...base.decks[0],structuralVoids:[{id:id('shaft'),kind:'shaft',traversable:false,visibleToPlayer:true,geometry:rect(4*U,16*U,4*U,4*U)}]}]})
    expect(prepareEditorTransaction(voided,{commands:[{type:'MoveRoom',deckId,roomId:id('outline'),delta:{x:0,y:10*U}}]})).toMatchObject({status:'rejected',candidate:voided})
  })
  it('checks all final group positions together and respects locks on pinned furniture', () => {
    const base = fixture(), deckId = base.decks[0].id
    const command: EditorCommand = { type: 'MoveObjects', deckId, roomIds: [id('outline'), id('cabin')], delta: { x: 8*U, y: 0 } }
    expect(prepareEditorTransaction(base, { commands: [command] }).status).toBe('ready')
    const locked = normalizeEditorDocument({ ...base, props: base.props!.map(prop => ({ ...prop, locked: true })) })
    expect(prepareEditorTransaction(locked, { commands: [command] })).toMatchObject({ status: 'rejected', candidate: locked })
    expect(prepareEditorTransaction(base, { commands: [{ ...command, delta: { x: Number.MAX_SAFE_INTEGER, y: 0 } }] })).toMatchObject({ status: 'rejected', candidate: base })
  })
  it('rejects moving a polygon through a locked unrelated corridor', () => {
    const source = fixture(), deck = source.decks[0], routeLayer = deck.layers.find(layer => layer.role === 'routes')!
    const base = normalizeEditorDocument({ ...source, decks: [{ ...deck, routes: [{ id: id('cross-route'), kind: 'corridor', layerId: routeLayer.id, width: U/2, clearance: 0,
      startAnchor: { kind: 'free', position: { x: 2*U, y: 15*U } }, endAnchor: { kind: 'free', position: { x: 28*U, y: 15*U } },
      path: { kind: 'orthogonal', points: [{ id: id('p1'), position: { x: 2*U, y: 15*U }, locked: false }, { id: id('p2'), position: { x: 28*U, y: 15*U }, locked: false }], segmentIds: [id('segment')] }, linkedRouteIds: [] }],
      layers: deck.layers.map(layer => layer.id === routeLayer.id ? { ...layer, locked: true, elements: [{ kind: 'route', id: id('cross-route') }] } : layer) }] })
    expect(prepareEditorTransaction(base, { commands: [{ type: 'MoveRoom', deckId: deck.id, roomId: id('outline'), delta: { x: 0, y: 10*U } }] })).toMatchObject({ status: 'rejected', code: 'layer-locked', candidate: base })
  })
  it('preserves holes in translation and rejects unsupported polygon ports', () => {
    const source = fixture(), deck = source.decks[0]
    const geometry = { polygons: [{ outer: rect(4*U,4*U,8*U,8*U).polygons[0].outer, holes: [rect(8*U,8*U,2*U,2*U).polygons[0].outer] }] }
    const base = normalizeEditorDocument({ ...source, decks: [{ ...deck, rooms: deck.rooms.map(room => room.id === 'outline' ? { ...room, geometry: { kind: 'polygon', geometry } } : room) }] })
    const moved = ready(base, { type: 'MoveRoom', deckId: deck.id, roomId: id('outline'), delta: { x: 0, y: 10*U } })
    expect(moved.decks[0].rooms[0].geometry).toMatchObject({ geometry: { polygons: [{ holes: [rect(8*U,18*U,2*U,2*U).polygons[0].outer] }] } })
    const ported = normalizeEditorDocument({ ...base, decks: [{ ...base.decks[0], rooms: base.decks[0].rooms.map(room => room.id === 'outline' ? { ...room, ports: [{ id: id('port'), side: 'north', offset: .5, mode: 'fixed', routeIds: [] }] } : room) }] })
    expect(prepareEditorTransaction(ported, { commands: [{ type: 'MoveRoom', deckId: deck.id, roomId: id('outline'), delta: { x: 0, y: U } }] })).toMatchObject({ status: 'rejected', code: 'unsupported-geometry', candidate: ported })
    expect(() => captureEditorPreset(ported, deck.id, [{ kind: 'room', id: id('outline') }], id('ported-preset'), 'Unsupported')).toThrow(/wall placement/)
  })
  it('caps geometry work before evaluating expensive pairs', () => {
    const budget = createGeometryWorkBudget(); budget.remaining = 1
    expect(() => geometryInteriorsOverlap(polygon(), rect(0,0,U,U), budget)).toThrow(/budget/)
    expect(budget.remaining).toBe(0)
  })

  it('hides labels for expensive courtyard geometry without failing the renderer', () => {
    const geometry = { kind: 'polygon' as const, geometry: { polygons: [{ outer: rect(0,0,1000,1000).polygons[0].outer, holes: Array.from({ length: 1000 }, (_, index) => rect(10+(index%40)*20,10+Math.floor(index/40)*20,2,2).polygons[0].outer) }] } }
    const budget = createGeometryWorkBudget()
    expect(roomLabelBox(geometry,budget)).toMatchObject({ width: 0, height: 0 })
    expect(budget.remaining).toBe(0)
    expect(roomLabelBox({kind:'polygon',geometry:polygon()},budget)).toMatchObject({width:0,height:0})
  })

  it('does not let legacy endpoint reconciliation bypass polygon corridor obstacles', () => {
    const source = createBlankCanonicalDocument('tiny'), deck = source.decks[0], layer = deck.layers.find(value => value.role === 'routes')!
    const base = normalizeEditorDocument(createMapDocumentV2({ ...source, decks: [{ ...deck, layers: deck.layers.map(value => value.id === layer.id ? {...value,elements:[{kind:'route',id:id('legacy')}]} : value), facilityEnvelope: { ...deck.facilityEnvelope, geometry: rect(0,0,40,30) },
      rooms: [{ id: id('poly'), name: 'Wing', type: 'generic', ports: [], geometry: {kind:'polygon',geometry:{polygons:[{outer:[{x:4,y:4},{x:12,y:4},{x:12,y:7},{x:8,y:7},{x:8,y:12},{x:4,y:12}],holes:[]}]}} },
        { id: id('rect'), name: 'Cabin', type: 'generic', ports: [{id:id('port'),side:'west',offset:.5,mode:'fixed',routeIds:[id('legacy')]}], geometry: {kind:'rect',x:16,y:4,width:4,height:4} }],
      routes: [{id:id('legacy'),kind:'corridor',layerId:layer.id,width:1,clearance:0,startAnchor:{kind:'roomPort',roomId:id('rect'),portId:id('port')},endAnchor:{kind:'free',position:{x:2,y:15}},linkedRouteIds:[],path:{kind:'orthogonal',points:[{x:16,y:6},{x:14,y:6},{x:14,y:15},{x:2,y:15}].map((position,index)=>({id:id(`p-${index}`),position,locked:false})),segmentIds:[id('s1'),id('s2'),id('s3')]}}] }] }))
    expect(prepareEditorTransaction(base,{commands:[{type:'MoveObjects',deckId:deck.id,roomIds:[id('poly'),id('rect')],delta:{x:0,y:10}}]})).toMatchObject({status:'rejected',code:'route-reconciliation-required',candidate:base})
  })

})
