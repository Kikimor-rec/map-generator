import { describe, expect, it } from 'vitest'
import { createMapDocumentV2, mapDeckStableIds, stableId } from '../mapDocumentV2'
import { normalizedDocumentJson } from '../documentFingerprint'
import { prepareEditorTransaction, type EditorCommand } from '../editorCommands'
import { annotationPosition, normalizeEditorDocument, type EditorDocument } from '../editorDocument'
import { appendObjectCopy, createObjectCopyPlan, type CopyObjectRef } from '../editorObjectCopy'
import { duplicatePlacementOffsets, MAX_DUPLICATE_PLACEMENTS } from '../duplicatePlacement'
import { createDirectRerouteFixture, canonicalRectangle } from '../../testing/canonicalRoutingFixtures'
import { createEditorStore } from '../../store/editorStore'
import { parseEditorProjectJson, serializeEditorProject } from '../../persistence/editorProjectPersistence'
import { emptyRoomNotes } from '../editorNotes'

const id = stableId, deckId = id('deck-main')
function fixture(topology: 'none' | 'incoming' | 'outgoing' | 'transitive' = 'none'): EditorDocument {
  const source = createDirectRerouteFixture({ corridorPointTopology: topology })
  const map = createMapDocumentV2({ ...source, decks: [{ ...source.decks[0],
    facilityEnvelope: { ...source.decks[0].facilityEnvelope, geometry: canonicalRectangle(0, 0, 16384, 16384) },
    layers: [...source.decks[0].layers, { id: 'labels', role: 'labels', name: 'Labels', visible: true, locked: false, opacity: .45, order: 2, elements: [] }],
  }] })
  return normalizeEditorDocument({ ...map, annotations: [
    { id: id('pin'), deckId, layerId: id('labels'), roomId: id('room-left'), text: 'Метка', position: { x: 128, y: -1024 }, width: 2048, fontSize: 384, visibility: 'player' },
    { id: id('gm-pin'), deckId, layerId: id('labels'), roomId: id('room-left'), text: 'Секрет', position: { x: 256, y: 512 }, width: 2048, fontSize: 384, visibility: 'gm' },
    { id: id('free-note'), deckId, layerId: id('labels'), text: 'Free', position: { x: 512, y: 4096 }, width: 2048, fontSize: 384, visibility: 'gm' },
  ], roomNotes: [{ ...emptyRoomNotes(), deckId, roomId: id('room-left'), purpose: 'Secret purpose', notes: { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'roomReference', attrs: { deckId, roomId: id('room-right') } },
  ] }] } }] })
}
const refs = (...names: string[]): CopyObjectRef[] => names.map(name => ({ kind: 'room', id: id(name) }))
function copy(entities = refs('room-left','room-right'), delta: { x: number; y: number } | null = { x: 0, y: 4096 }): EditorCommand {
  return { type: 'DuplicateObjects', deckId, idPrefix: id('copy'), entities, ...(delta === null ? {} : { delta }) }
}
function ready(base: EditorDocument, command = copy()) {
  const result = prepareEditorTransaction(base, { commands: [command] })
  expect(result.status).toBe('ready')
  if (result.status !== 'ready') throw new Error(result.status === 'rejected' ? result.message : 'unexpected noop')
  return result.candidate
}
function airlockFixture(): EditorDocument {
  const source = fixture(), deck = source.decks[0]
  return normalizeEditorDocument({ ...source, decks: [{ ...deck,
    rooms: deck.rooms.map((room, index) => index === 0 ? { ...room, exterior: true, pressureCompartmentId: id('chamber'), geometry: { ...room.geometry, kind: 'rect', x: 0, y: 1536, width: 1024, height: 2048 }, ports: [
      { ...room.ports[0], doorId: id('inner') }, { id: id('outer-port'), side: 'west', offset: .5, mode: 'fixed', routeIds: [], doorId: id('outer') },
    ] } : { ...room, pressureCompartmentId: id('inside') }),
    routes: deck.routes.map((route, index) => index === 0 ? { ...route, startAnchor: { kind: 'door', roomId: id('room-left'), doorId: id('inner') },
      path: { ...route.path, points: route.path.points.map((point, i) => i === 0 ? { ...point, position: { x: 1024, y: 2560 } } : point) } } : route),
    doors: [
      { id: id('inner'), roomId: id('room-left'), portId: id('port-left-east'), semantic: 'Inner', routeIds: [id('route-direct')], pressureBoundary: true, pressureRole: 'inner-hatch', interlockGroupId: id('interlock'), fromCompartmentId: id('chamber'), toCompartmentId: id('inside'), exterior: false },
      { id: id('outer'), roomId: id('room-left'), portId: id('outer-port'), semantic: 'Outer', routeIds: [], pressureBoundary: true, pressureRole: 'outer-hatch', interlockGroupId: id('interlock'), fromCompartmentId: id('chamber'), toCompartmentId: id('outside'), exterior: true },
    ],
    pressure: { version: 1, outsideCompartmentId: id('outside'), externalEnvironment: 'vacuum', compartments: [
      { id: id('outside'), label: 'Outside', kind: 'exterior', nominalState: 'vacuum', roomIds: [] },
      { id: id('chamber'), label: 'Chamber', kind: 'airlock', nominalState: 'pressurized', roomIds: [id('room-left')] },
      { id: id('inside'), label: 'Inside', kind: 'pressurized', nominalState: 'pressurized', roomIds: [id('room-right')] },
    ], exteriorHatchDoorIds: [id('outer')], interlockGroups: [{ id: id('interlock'), chamberRoomId: id('room-left'), innerDoorIds: [id('inner')], outerDoorId: id('outer') }] },
    layers: deck.layers.map(layer => layer.id === 'layer-routes' ? { ...layer, elements: [...layer.elements, { kind: 'port', id: id('outer-port') }, { kind: 'door', id: id('inner') }, { kind: 'door', id: id('outer') }] } : layer),
  }] })
}

describe('canonical object duplication', () => {
  it('copies internal links, fresh reciprocal IDs, room metadata and public/private pins once', () => {
    const base = fixture(), before = normalizedDocumentJson(base)
    const next = ready(base), deck = next.decks[0]
    expect(deck.rooms).toHaveLength(4)
    expect(deck.routes).toHaveLength(3) // Unrelated free route stays only in the original.
    expect(next.annotations).toHaveLength(5)
    expect(deck.rooms.slice(0,2)).toEqual(base.decks[0].rooms)
    expect(deck.routes.slice(0,2)).toEqual(base.decks[0].routes)
    const copiedRoute = deck.routes[2]
    expect(copiedRoute.startAnchor).toMatchObject({ kind: 'roomPort', roomId: deck.rooms[2].id })
    expect(copiedRoute.endAnchor).toMatchObject({ kind: 'roomPort', roomId: deck.rooms[3].id })
    expect(copiedRoute.path.points.map(point => point.position)).toEqual([{ x: 2048, y: 6656 }, { x: 6144, y: 6656 }])
    const allIds = mapDeckStableIds(deck)
    expect(new Set(allIds).size).toBe(allIds.length)
    expect(next.annotations![3]).toMatchObject({ roomId: deck.rooms[2].id, position: { x: 128, y: -1024 }, visibility: 'player', layerId: 'labels' })
    expect(next.annotations![4].visibility).toBe('gm')
    expect(annotationPosition(next,next.annotations![3])).toEqual({ x: 1152, y: 4608 })
    expect(next.roomNotes![1].roomId).toBe(deck.rooms[2].id)
    expect(next.roomNotes![1].notes.content[0].content).toEqual([{ type: 'roomReference', attrs: { deckId, roomId: deck.rooms[3].id } }])
    expect(normalizedDocumentJson(base)).toBe(before)
  })
  it('does not copy outgoing external routes when only one owner room is selected', () => {
    const next = ready(fixture(),copy(refs('room-left')))
    expect(next.decks[0].rooms).toHaveLength(3)
    expect(next.decks[0].routes).toHaveLength(2)
    expect(next.decks[0].rooms[2].ports).toEqual([])
  })
  it.each(['incoming','outgoing','transitive'] as const)('preserves copied %s corridor-point branches without old graph links', topology => {
    const base=fixture(topology)
    const plan=createObjectCopyPlan(base,base.decks[0],refs('room-left','room-right'),id('copy'))
    const next=ready(base)
    expect(plan.routes.length).toBe(base.decks[0].routes.length-1)
    const newIds=new Set(plan.routes.map(route=>route.id))
    for(const route of next.decks[0].routes.slice(base.decks[0].routes.length)) {
      expect(route.linkedRouteIds.every(value=>newIds.has(value))).toBe(true)
      for(const anchor of [route.startAnchor,route.endAnchor]) if(anchor.kind==='corridorPoint') expect(newIds.has(anchor.corridorId)).toBe(true)
    }
  })
  it('copies explicitly selected standalone routes with detached external anchors and locked points', () => {
    const base=fixture(), deck=base.decks[0]
    const source=normalizeEditorDocument({...base,decks:[{...deck,routes:deck.routes.map((route,index)=>index===0?{...route,path:{...route.path,points:route.path.points.map(point=>({...point,locked:true}))}}:route)}]})
    const next=ready(source,copy([{kind:'route',id:id('route-direct')}]))
    const route=next.decks[0].routes[2]
    expect(route.startAnchor).toEqual({kind:'free',position:{x:2048,y:6656}})
    expect(route.endAnchor).toEqual({kind:'free',position:{x:6144,y:6656}})
    expect(route.path.points.every(point=>point.locked)).toBe(true)
    expect(next.decks[0].rooms).toHaveLength(2)
  })
  it('copies only explicitly selected standalone branches, detaching uncopied corridor anchors', () => {
    const base = fixture('transitive')
    const locked = normalizeEditorDocument({ ...base, locks: [{ id: id('branch-lock'), scope: 'geometry',
      target: { kind: 'entity', deckId, entityKind: 'route', entityId: id('route-topology-dependent') } }] })
    const direct = ready(locked, copy([{ kind: 'route', id: id('route-direct') }]))
    expect(direct.decks[0].routes).toHaveLength(base.decks[0].routes.length + 1)
    expect(direct.decks[0].routes.at(-1)!.linkedRouteIds).toEqual([])
    const leaf = base.decks[0].routes.find(route => route.id.includes('leaf'))!
    const detached = ready(base, copy([{ kind: 'route', id: leaf.id }]))
    expect(detached.decks[0].routes).toHaveLength(base.decks[0].routes.length + 1)
    expect(detached.decks[0].routes.at(-1)!.startAnchor.kind).toBe('free')
    expect(detached.decks[0].routes.at(-1)!.endAnchor.kind).toBe('free')
  })
  it('detaches an independently copied pinned label, but preserves its audience and layer',()=>{
    const base=fixture()
    const next=ready(base,copy([{kind:'annotation',id:id('gm-pin')}],{x:1024,y:1024}))
    expect(next.annotations![3]).toMatchObject({text:'Секрет',visibility:'gm',layerId:'labels',position:{x:2304,y:3072}})
    expect(next.annotations![3].roomId).toBeUndefined()
  })
  it('clones a complete pressure interlock when selected through an owning door, keeping outside global',()=>{
    const base=airlockFixture()
    const next=ready(base,copy([{kind:'door',id:id('outer')}]))
    const deck=next.decks[0], room=deck.rooms[2], group=deck.pressure!.interlockGroups[1]
    expect(deck.doors).toHaveLength(4)
    expect(group.chamberRoomId).toBe(room.id)
    expect(group.innerDoorIds[0]).not.toBe('inner')
    expect(group.outerDoorId).not.toBe('outer')
    expect(deck.doors[3].toCompartmentId).toBe('outside')
    expect(deck.pressure!.compartments.filter(value=>value.kind==='exterior')).toHaveLength(1)
    expect(deck.pressure!.compartments.slice(0,3)).toEqual(base.decks[0].pressure!.compartments)
    expect(deck.pressure!.compartments[3].roomIds).toEqual([room.id])
    expect(deck.pressure!.compartments[4].roomIds).toEqual([])
    expect(prepareEditorTransaction(base,{commands:[copy([{kind:'door',id:id('outer')}],{x:1024,y:4096})]})).toMatchObject({status:'rejected',candidate:base})
  })
  it('includes both door owners when an airlock interlock spans two rooms', () => {
    const base = airlockFixture(), deck = base.decks[0]
    const source = normalizeEditorDocument({ ...base, decks: [{ ...deck,
      rooms: deck.rooms.map((room, index) => ({ ...room, ports: room.ports.map(port => index === 0 && port.id === 'port-left-east'
        ? { ...port, doorId: undefined } : index === 1 && port.id === 'port-right-west' ? { ...port, doorId: id('inner') } : port) })),
      doors: deck.doors.map(door => door.id === 'inner' ? { ...door, roomId: id('room-right'), portId: id('port-right-west') } : door),
      routes: deck.routes.map((route, index) => index === 0 ? { ...route,
        startAnchor: { kind: 'roomPort', roomId: id('room-left'), portId: id('port-left-east') },
        endAnchor: { kind: 'door', roomId: id('room-right'), doorId: id('inner') },
      } : route),
    }] })
    const next = ready(source, copy([{ kind: 'door', id: id('outer') }]))
    const copies = next.decks[0].rooms.slice(2), group = next.decks[0].pressure!.interlockGroups[1]
    expect(copies).toHaveLength(2)
    expect(next.decks[0].routes).toHaveLength(3)
    expect(next.decks[0].doors.find(door => door.id === group.innerDoorIds[0])!.roomId).toBe(copies[1].id)
    expect(next.decks[0].doors.find(door => door.id === group.outerDoorId)!.roomId).toBe(copies[0].id)
    expect(group.chamberRoomId).toBe(copies[0].id)
  })
  it('rejects exhausted automatic placement without changing the original', () => {
    const base = fixture(), deck = base.decks[0]
    const source = normalizeEditorDocument({ ...base, annotations: [], roomNotes: [], decks: [{ ...deck,
      rooms: [{ ...deck.rooms[0], geometry: { kind: 'rect', x: 0, y: 0, width: 16384, height: 16384 }, ports: [] }],
      routes: [], doors: [], junctions: [], layers: deck.layers.map(layer => ({ ...layer, elements: layer.elements.filter(value => value.kind === 'room' && value.id === 'room-left') })),
    }] })
    const before = normalizedDocumentJson(source)
    const result = prepareEditorTransaction(source, { commands: [copy(refs('room-left'), null)] })
    expect(result).toMatchObject({ status: 'rejected', candidate: source, code: 'invalid-geometry' })
    if (result.status === 'rejected') expect(result.message).toContain('explicit duplicate offset')
    expect(normalizedDocumentJson(source)).toBe(before)
  })
  it.each(['document','room','layer','pin-layer','style'])('rejects %s locks atomically including implicit copied objects', target=>{
    const base=fixture()
    const locked=normalizeEditorDocument(target==='pin-layer'?{...base,decks:[{...base.decks[0],layers:base.decks[0].layers.map(layer=>layer.id==='labels'?{...layer,locked:true}:layer)}]}:{...base,locks:[{
      id:id('lock'),scope:target==='style'?'style':'geometry',target:target==='document'?{kind:'document'}:{kind:'entity',deckId,entityKind:target==='layer'?'layer':'room',entityId:id(target==='layer'?'layer-routes':'room-left')},
    }]})
    expect(prepareEditorTransaction(locked,{commands:[copy()]})).toMatchObject({status:'rejected',candidate:locked})
  })
  it('rejects collisions, original corridor obstruction, zero/unsafe deltas and stale members without changing history',()=>{
    const base=fixture()
    for(const command of [copy(undefined,{x:0,y:0}),copy(undefined,{x:0,y:512}),copy(undefined,{x:Number.MAX_SAFE_INTEGER,y:0}),copy(refs('missing'))]) {
      expect(prepareEditorTransaction(base,{commands:[command]})).toMatchObject({status:'rejected',candidate:base})
    }
    // Rooms at this offset overlap the unrelated original corridor, but not original rooms.
    expect(prepareEditorTransaction(base,{commands:[copy(refs('room-left'),{x:0,y:3072})]})).toMatchObject({status:'rejected',candidate:base})
  })
  it('chooses a deterministic bounded placement, and repeated copies skip occupied IDs',()=>{
    const base=fixture(), plan=createObjectCopyPlan(base,base.decks[0],refs('room-left'),id('copy'))
    expect(duplicatePlacementOffsets(base.decks[0],plan).length).toBeLessThanOrEqual(MAX_DUPLICATE_PLACEMENTS)
    const command=copy(refs('room-left'),null)
    const first=ready(base,command)
    expect(normalizedDocumentJson(ready(base,command))).toBe(normalizedDocumentJson(first))
    const second=ready(first,command)
    const ids=mapDeckStableIds(second.decks[0])
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('keeps preview detached, one Undo/Redo exact, Save/Open metadata and audience unchanged',()=>{
    const store=createEditorStore();store.getState().loadDocumentBaseline(fixture())
    const before=normalizedDocumentJson(store.getState().document!)
    expect(store.getState().beginPreview({commands:[copy()]}).status).toBe('ready')
    expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    store.getState().commitPreview()
    expect(store.getState().history).toHaveLength(1)
    const after=normalizedDocumentJson(store.getState().document!)
    store.getState().undo();expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    store.getState().redo();expect(normalizedDocumentJson(store.getState().document!)).toBe(after)
    const saved=serializeEditorProject(store.getState().document!),parsed=parseEditorProjectJson(saved)
    expect(parsed.ok).toBe(true)
    if(parsed.ok)expect(serializeEditorProject(parsed.document)).toBe(saved)
  })
  it('copies junction-owned route memberships independently and rejects hull/void placement',()=>{
    const base=fixture(), deck=base.decks[0]
    const source=normalizeEditorDocument({...base,decks:[{...deck,junctions:[{id:id('hub'),kind:'hub',position:{x:4096,y:12288},routeIds:[]}],layers:deck.layers.map(layer=>layer.id==='layer-routes'?{...layer,elements:[...layer.elements,{kind:'junction',id:id('hub')}]}:layer)}]})
    const next=ready(source,copy([{kind:'junction',id:id('hub')}],{x:1024,y:0}))
    expect(next.decks[0].junctions[1]).toMatchObject({position:{x:5120,y:12288},routeIds:[]})
    expect(prepareEditorTransaction(source,{commands:[copy([{kind:'junction',id:id('hub')}],{x:65536,y:0})]})).toMatchObject({status:'rejected',candidate:source})
  })
  it('builds pure fresh copies without aliasing original paths or geometry',()=>{
    const base=fixture(), plan=createObjectCopyPlan(base,base.decks[0],refs('room-left','room-right'),id('copy'))
    const next=appendObjectCopy(base,base.decks[0],plan,{x:0,y:4096})
    expect(plan.rooms[0].geometry).not.toBe(base.decks[0].rooms[0].geometry)
    expect(next.decks[0].routes[2].path.points[0].position).not.toBe(base.decks[0].routes[0].path.points[0].position)
  })
})
