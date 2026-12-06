import { describe,expect,it } from 'vitest'
import { captureEditorPreset,normalizeEditorPreset,presetBounds,MAX_PRESET_CHARACTERS } from '../editorPresets'
import { builtinEditorPresets } from '../builtinEditorPresets'
import { normalizeEditorDocument,type EditorDocument } from '../editorDocument'
import { stableId as id,mapDeckStableIds } from '../mapDocumentV2'
import { prepareEditorTransaction,type EditorCommand } from '../editorCommands'
import { normalizedDocumentJson } from '../documentFingerprint'
import { emptyRoomNotes } from '../editorNotes'
import { createBlankCanonicalDocument } from '../../store/editorDocumentController'
import { createEditorStore } from '../../store/editorStore'
import { createDirectRerouteFixture,canonicalRectangle } from '../../testing/canonicalRoutingFixtures'
import { parseEditorPresetJson,serializeEditorPreset,validatePresetLibrary } from '../../persistence/editorPresetPersistence'
import { parseEditorProjectJson,serializeEditorProject } from '../../persistence/editorProjectPersistence'

function ready(document:EditorDocument,command:EditorCommand):EditorDocument {
  const result=prepareEditorTransaction(document,{commands:[command]})
  if(result.status!=='ready') throw new Error(result.status==='rejected'?result.message:'Unexpected noop')
  return result.candidate
}
function fixture():EditorDocument {
  const base=createBlankCanonicalDocument('preset-source'),deckId=base.decks[0].id
  const room=ready(base,{type:'CreateRoom',deckId,roomId:id('source-room'),geometry:{kind:'rect',x:4096,y:4096,width:8192,height:8192},name:'Command',roomType:'bridge'})
  const filled=ready(room,{type:'FurnishRooms',deckId,roomIds:[id('source-room')],seed:17,mode:'fill',idPrefix:id('source-prop')})
  return normalizeEditorDocument({...filled,
    annotations:[{id:id('secret-label'),deckId,layerId:base.decks[0].layers.find(layer=>layer.role==='notes')!.id,roomId:id('source-room'),text:'GM only',position:{x:512,y:512},width:2048,fontSize:256,visibility:'gm'}],
    roomNotes:[{...emptyRoomNotes(),deckId,roomId:id('source-room'),purpose:'Private purpose',notes:{type:'doc',content:[{type:'paragraph',content:[{type:'roomReference',attrs:{deckId,roomId:id('source-room')}}]}]}}],
    groups:[{id:id('source-group'),deckId,name:'Bridge crew',members:[{kind:'room',id:id('source-room')},{kind:'annotation',id:id('secret-label')}]}],
  })
}
function capture(source=fixture()) {return captureEditorPreset(source,source.decks[0].id,[{kind:'room',id:source.decks[0].rooms[0].id}],id('my-preset'),'My bridge')}
function insert(target:EditorDocument,preset=capture(),position={x:4096,y:4096}):EditorCommand {return {type:'InsertPreset',deckId:target.decks[0].id,preset,idPrefix:id('paste'),position}}

describe('portable canonical presets',()=>{
  it('captures relative geometry, furniture, GM labels/notes and whole groups without changing the source',()=>{
    const source=fixture(),before=serializeEditorProject(source),preset=capture(source),deck=preset.document.decks[0]
    expect(deck.rooms[0]).toMatchObject({name:'Command',geometry:{x:0,y:0,width:8192,height:8192}})
    expect(preset.document.props).toHaveLength(source.props!.length)
    expect(preset.document.annotations?.[0]).toMatchObject({text:'GM only',visibility:'gm',position:{x:512,y:512}})
    expect(preset.document.roomNotes?.[0].purpose).toBe('Private purpose')
    expect(preset.document.groups?.[0].name).toBe('Bridge crew')
    expect(preset.document.notebook).toBeUndefined()
    expect(serializeEditorProject(source)).toBe(before)
    expect(parseEditorPresetJson(serializeEditorPreset(preset))).toEqual(preset)
  })
  it('inserts across projects/decks with fresh identities, local pins, group and note reference remapping',()=>{
    const target=createBlankCanonicalDocument('other-project'),before=serializeEditorProject(target),preset=capture()
    const next=ready(target,insert(target,preset)),deck=next.decks[0],room=deck.rooms[0]
    expect(room).toMatchObject({name:'Command',geometry:{x:4096,y:4096,width:8192,height:8192}})
    expect(next.props!.every(prop=>prop.roomId===room.id && prop.deckId===deck.id)).toBe(true)
    expect(next.annotations?.[0]).toMatchObject({deckId:deck.id,roomId:room.id,visibility:'gm'})
    expect(next.roomNotes![0].notes.content[0].content).toEqual([{type:'roomReference',attrs:{deckId:deck.id,roomId:room.id}}])
    expect(next.groups![0]).toMatchObject({deckId:deck.id,name:'Bridge crew'})
    expect(preset.document.decks[0].rooms.some(value=>value.id===room.id)).toBe(false)
    expect(serializeEditorProject(target)).toBe(before)
    const second=ready(next,insert(next,preset,{x:20480,y:4096}))
    const ids=[second.id,...mapDeckStableIds(second.decks[0]),...second.props!.map(prop=>prop.id),...second.annotations!.map(note=>note.id),...second.groups!.map(group=>group.id)]
    expect(new Set(ids).size).toBe(ids.length)
    expect(second.decks[0].rooms).toHaveLength(2)
    const parsed=parseEditorProjectJson(serializeEditorProject(second))
    expect(parsed.ok).toBe(true)
    if(parsed.ok) expect(serializeEditorProject(parsed.document)).toBe(serializeEditorProject(second))
  })
  it('keeps internal ports/routes and detaches external connections from an isolated room',()=>{
    const base=createDirectRerouteFixture(),source=normalizeEditorDocument({...base,decks:[{...base.decks[0],facilityEnvelope:{...base.decks[0].facilityEnvelope,geometry:canonicalRectangle(0,0,40960,30720)}}]})
    const refs=source.decks[0].rooms.map(room=>({kind:'room' as const,id:room.id}))
    const module=captureEditorPreset(source,source.decks[0].id,refs,id('network'),'Network')
    const target=createBlankCanonicalDocument('network-target'),next=ready(target,insert(target,module))
    expect(next.decks[0].routes.length).toBeGreaterThan(0)
    for(const room of next.decks[0].rooms) for(const port of room.ports) for(const routeId of port.routeIds) expect(next.decks[0].routes.some(route=>route.id===routeId)).toBe(true)
    const single=capture(source)
    expect(single.document.decks[0].rooms).toHaveLength(1)
    expect(single.document.decks[0].routes).toHaveLength(0)
    expect(single.document.decks[0].rooms[0].ports).toHaveLength(source.decks[0].rooms[0].ports.length)
    expect(single.document.decks[0].rooms[0].ports.every(port=>port.routeIds.length===0)).toBe(true)
  })
  it('keeps externally connected port settings, memberships and protection while discarding external corridors',()=>{
    const base=createDirectRerouteFixture(),deck=base.decks[0],port=deck.rooms[0].ports[0]
    const source=normalizeEditorDocument({...base,decks:[{...deck,layers:deck.layers.map((layer,index)=>index===0?{...layer,elements:[...layer.elements,{kind:'port',id:port.id}]}:layer)}],locks:[{id:id('port-lock'),scope:'geometry',target:{kind:'entity',deckId:deck.id,entityKind:'port',entityId:port.id}}]})
    const preset=capture(source),portable=preset.document.decks[0],copyPort=portable.rooms[0].ports[0]
    expect(copyPort).toMatchObject({side:port.side,offset:port.offset,mode:port.mode,routeIds:[]})
    expect(copyPort.id).not.toBe(port.id)
    expect(portable.layers.some(layer=>layer.elements.some(ref=>ref.kind==='port' && ref.id===copyPort.id))).toBe(true)
    expect(preset.document.locks).toContainEqual(expect.objectContaining({target:{kind:'entity',deckId:portable.id,entityKind:'port',entityId:copyPort.id}}))
    expect(parseEditorPresetJson(serializeEditorPreset(preset))).toEqual(preset)
  })
  it.each(['incoming','outgoing','transitive'] as const)('retains connected rooms through %s corridor-point topology without external dead ends',topology=>{
    const source=normalizeEditorDocument(createDirectRerouteFixture({corridorPointTopology:topology})),deck=source.decks[0]
    const module=captureEditorPreset(source,deck.id,deck.rooms.map(room=>({kind:'room',id:room.id})),id('linked-module'),'Linked rooms')
    expect(module.document.decks[0].rooms.every(room=>room.ports.some(port=>port.routeIds.length>0))).toBe(true)
    const target=createBlankCanonicalDocument('linked-target'),next=ready(target,insert(target,module))
    expect(parseEditorProjectJson(serializeEditorProject(next)).ok).toBe(true)
    const single=capture(source)
    expect(single.document.decks[0].routes).toHaveLength(0)
    expect(single.document.decks[0].rooms[0].ports).toHaveLength(deck.rooms[0].ports.length)
  })
  it('turns note references outside the selection into readable text rather than dangling source IDs',()=>{
    const source=fixture(),did=source.decks[0].id
    const external=ready(source,{type:'CreateRoom',deckId:did,roomId:id('other-room'),geometry:{kind:'rect',x:20480,y:4096,width:4096,height:4096},name:'Archive',roomType:'storage'})
    const withRef=normalizeEditorDocument({...external,roomNotes:external.roomNotes!.map(note=>({...note,notes:{type:'doc',content:[{type:'paragraph',content:[{type:'roomReference',attrs:{deckId:did,roomId:id('other-room')}}]}]}}))})
    expect(capture(withRef).document.roomNotes![0].notes.content[0].content).toEqual([{type:'text',text:'[Archive]'}])
  })
  it('rejects collision, outside hull, fractional cells, project and layer locks atomically',()=>{
    const target=createBlankCanonicalDocument('locked-target'),next=ready(target,insert(target))
    for(const command of [insert(next),insert(next,undefined,{x:39936,y:0}),insert(next,undefined,{x:1,y:0})]) expect(prepareEditorTransaction(next,{commands:[command]})).toMatchObject({status:'rejected',candidate:next})
    const protectedMap=normalizeEditorDocument({...target,locks:[{id:id('lock'),scope:'content',target:{kind:'document'}}]})
    expect(prepareEditorTransaction(protectedMap,{commands:[insert(protectedMap)]})).toMatchObject({status:'rejected',candidate:protectedMap})
    const layerLocked=normalizeEditorDocument({...target,decks:[{...target.decks[0],layers:target.decks[0].layers.map(layer=>layer.role==='rooms'?{...layer,locked:true}:layer)}]})
    expect(prepareEditorTransaction(layerLocked,{commands:[insert(layerLocked)]})).toMatchObject({status:'rejected',candidate:layerLocked})
  })
  it('commits insertion in one history entry and Undo/Redo recover exact files',()=>{
    const store=createEditorStore(),target=createBlankCanonicalDocument('history-target'),before=normalizedDocumentJson(target)
    store.getState().loadDocumentBaseline(target)
    expect(store.getState().executeTransaction({commands:[insert(target)]}).status).toBe('ready')
    const after=normalizedDocumentJson(store.getState().document!)
    expect(store.getState().history).toHaveLength(1)
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    expect(store.getState().redo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(after)
  })
  it('preserves hidden/transparent and explicitly locked source layers without locking target contents',()=>{
    const source=fixture(),did=source.decks[0].id,layerId=source.decks[0].layers.find(layer=>layer.role==='rooms')!.id
    const hidden=normalizeEditorDocument({...source,decks:[{...source.decks[0],layers:source.decks[0].layers.map(layer=>layer.id===layerId?{...layer,visible:false,opacity:.3}:layer)}],
      locks:[{id:id('source-layer-lock'),scope:'geometry',target:{kind:'entity',deckId:did,entityKind:'layer',entityId:layerId}}]})
    const preset=capture(hidden),target=createBlankCanonicalDocument('layer-target'),next=ready(target,insert(target,preset)),deck=next.decks[0]
    const roomLayer=deck.layers.find(layer=>layer.role==='rooms' && layer.elements.some(ref=>ref.id===deck.rooms[0].id))!
    expect(roomLayer).toMatchObject({visible:false,opacity:.3})
    expect(roomLayer.id).not.toBe(target.decks[0].layers.find(layer=>layer.role==='rooms')!.id)
    expect(next.locks).toContainEqual(expect.objectContaining({target:{kind:'entity',deckId:deck.id,entityKind:'layer',entityId:roomLayer.id}}))
    expect(prepareEditorTransaction(next,{commands:[{type:'MoveRoom',deckId:deck.id,roomId:deck.rooms[0].id,delta:{x:1024,y:0}}]}).status).toBe('rejected')
    const parsed=parseEditorProjectJson(serializeEditorProject(next))
    expect(parsed.ok).toBe(true)
    if(parsed.ok) expect(serializeEditorProject(parsed.document)).toBe(serializeEditorProject(next))
  })
  it('rejects an insertion whose wall would intersect an existing loose object',()=>{
    const target=createBlankCanonicalDocument('loose-prop'),did=target.decks[0].id,layerId=target.decks[0].layers.find(layer=>layer.role==='props')!.id
    const withProp=normalizeEditorDocument({...target,props:[{id:id('existing-prop'),deckId:did,layerId,templateId:'terminal',name:'Existing',position:{x:4096,y:8192},width:256,height:256,rotation:0,visibility:'player'}]})
    expect(prepareEditorTransaction(withProp,{commands:[insert(withProp)]})).toMatchObject({status:'rejected',candidate:withProp})
  })
  it('transfers complete pressure interlocks and outside identity, rejecting displaced exterior hatches',()=>{
    const builtin=builtinEditorPresets()[0],doc=builtin.document,deck=doc.decks[0],pressure=deck.pressure!,outer=deck.doors[0],inner=deck.doors[1]
    const exterior=normalizeEditorDocument({...doc,decks:[{...deck,rooms:deck.rooms.map(room=>({...room,exterior:true})),doors:deck.doors.map(door=>door.id===outer.id?{...door,exterior:true,pressureRole:'outer-hatch',toCompartmentId:pressure.outsideCompartmentId}:door),
      pressure:{...pressure,exteriorHatchDoorIds:[outer.id],interlockGroups:[{...pressure.interlockGroups[0],innerDoorIds:[inner.id],outerDoorId:outer.id}]}}]})
    const preset=captureEditorPreset(exterior,deck.id,[{kind:'room',id:deck.rooms[0].id}],id('pressure-preset'),'Exterior airlock')
    const blank=createBlankCanonicalDocument('pressure-target'),target=normalizeEditorDocument({...blank,decks:[{...blank.decks[0],pressure:{version:1,outsideCompartmentId:id('target-outside'),externalEnvironment:'vacuum',compartments:[{id:id('target-outside'),label:'Target outside',kind:'exterior',nominalState:'vacuum',roomIds:[]}],interlockGroups:[],exteriorHatchDoorIds:[]}}]})
    const next=ready(target,insert(target,preset,{x:4096,y:0})),copy=next.decks[0]
    expect(copy.pressure!.outsideCompartmentId).toBe('target-outside')
    expect(copy.doors.find(door=>door.exterior)?.toCompartmentId).toBe('target-outside')
    expect(copy.pressure!.interlockGroups).toHaveLength(1)
    expect(copy.pressure!.interlockGroups[0].chamberRoomId).toBe(copy.rooms[0].id)
    expect(prepareEditorTransaction(target,{commands:[insert(target,preset)]})).toMatchObject({status:'rejected',candidate:target})
    expect(parseEditorProjectJson(serializeEditorProject(next)).ok).toBe(true)
  })
  it('validates schema, versions, limits and local identities without accepting whole projects as presets',()=>{
    const preset=capture(),json=serializeEditorPreset(preset),raw=JSON.parse(json)
    for(const patch of [{schemaVersion:2},{extra:true},{name:' '},{project:{}}]) expect(()=>parseEditorPresetJson(JSON.stringify({...raw,...patch}))).toThrow()
    expect(()=>parseEditorPresetJson(' '.repeat(MAX_PRESET_CHARACTERS+1))).toThrow()
    expect(()=>normalizeEditorPreset({...preset,document:{...preset.document,decks:[]}})).toThrow()
    const row={id:preset.id,json}
    expect(validatePresetLibrary([row])).toEqual([preset])
    expect(()=>validatePresetLibrary([row,row])).toThrow()
    expect(()=>validatePresetLibrary([{...row,id:'foreign'}])).toThrow()
    expect(()=>validatePresetLibrary(Array(101).fill(row))).toThrow()
    expect(presetBounds(preset.document).width).toBe(8192)
  })
  it('provides the five furnished modules and a two-floor turbolift with editable entrances',()=>{
    const presets=builtinEditorPresets()
    expect(presets).toHaveLength(6)
    for(const preset of presets) {
      expect(preset.document.decks[0].doors.length).toBeGreaterThan(0)
      expect(preset.document.props!.length).toBeGreaterThan(0)
      const target=createBlankCanonicalDocument('builtin-target')
      expect(ready(target,insert(target,preset)).decks[0].rooms[0].geometry).toMatchObject({x:4096,y:4096})
      expect(parseEditorPresetJson(serializeEditorPreset(preset))).toEqual(preset)
    }
    expect(presets[0].document.decks[0].rooms[0].geometry).toMatchObject({width:5120,height:5120})
  })
})
