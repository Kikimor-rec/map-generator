import { describe, expect, it } from 'vitest'
import { builtinEditorPresets } from '../builtinEditorPresets'
import { prepareEditorTransaction, type EditorCommand } from '../editorCommands'
import { normalizeEditorDocument, type EditorDocument } from '../editorDocument'
import { normalizeEditorPreset } from '../editorPresets'
import { findPresetDockingCandidate, resolvePresetDockingGeometry, type PresetDocking } from '../editorPresetDocking'
import { stableId as id } from '../mapDocumentV2'
import { createBlankCanonicalDocument } from '../../store/editorDocumentController'
import { createEditorStore } from '../../store/editorStore'
import { parseEditorProjectJson, serializeEditorProject } from '../../persistence/editorProjectPersistence'

const U=1024
const path=(prefix:string,positions:readonly {x:number;y:number}[])=>({kind:'orthogonal' as const,points:positions.map((position,index)=>({id:id(`${prefix}:point:${index}`),position,locked:false})),segmentIds:positions.slice(1).map((_,index)=>id(`${prefix}:segment:${index}`))})
const bridge=()=>builtinEditorPresets().find(preset=>preset.id==='builtin-bridge')!
function ready(document:EditorDocument,...commands:EditorCommand[]) {
  const prepared=prepareEditorTransaction(document,{commands})
  if(prepared.status!=='ready') throw new Error(prepared.status==='rejected'?prepared.message:'Unexpected noop')
  return prepared.candidate
}
function target():EditorDocument {
  const base=createBlankCanonicalDocument('dock-target'),deckId=base.decks[0].id
  return ready(base,{type:'CreateRoom',deckId,roomId:id('target-room'),name:'Target',roomType:'storage',geometry:{kind:'rect',x:8*U,y:4*U,width:8*U,height:8*U}},
    {type:'CreateDoor',deckId,roomId:id('target-room'),doorId:id('target-door'),side:'south',offset:.5,semantic:'standard'})
}
function docking(preset=bridge()):PresetDocking {
  const source=preset.document.decks.find(deck=>deck.id===(preset.schemaVersion===2?preset.anchorDeckId:preset.document.decks[0].id))!.rooms[0]
  return {sourceRoomId:source.id,sourcePortId:source.ports[0].id,target:{kind:'roomPort',roomId:id('target-room'),portId:id('target-door:port')}}
}
function command(base:EditorDocument,preset=bridge(),dock=docking(preset)):EditorCommand {
  return {type:'InsertPreset',deckId:base.decks[0].id,preset,docking:dock,idPrefix:id('docked'),position:resolvePresetDockingGeometry(preset,base.decks[0],dock).position}
}
function freeApproach() {
  const base=target(),deckId=base.decks[0].id
  return ready(base,{type:'CreateRoom',deckId,roomId:id('temporary-end'),name:'End',roomType:'storage',geometry:{kind:'rect',x:8*U,y:22*U,width:8*U,height:4*U}},
    {type:'CreateRoute',deckId,routeId:id('approach'),startRoomId:id('target-room'),endRoomId:id('temporary-end'),width:U},
    {type:'DetachRouteEndpoint',deckId,routeId:id('approach'),endpoint:'end'},
    {type:'DeleteRoom',deckId,roomId:id('temporary-end')})
}
describe('magnetic preset docking',()=>{
  it('chooses a nearby opposite-facing unused port with deterministic geometry and ignores hidden targets',()=>{
    const base=target(),deck=base.decks[0],preset=bridge()
    const found=findPresetDockingCandidate(preset,deck,{x:8*U+100,y:14*U},200)!
    expect(found.position).toEqual({x:8*U,y:14*U});expect(found.distance).toBe(100)
    expect(found.docking).toEqual(docking());expect(found.sourcePosition).toEqual({x:12*U,y:14*U})
    expect(found.targetPosition).toEqual({x:12*U,y:12*U})
    expect(findPresetDockingCandidate(preset,deck,{x:8*U+201,y:14*U},200)).toBeNull()
    const hidden={...deck,layers:deck.layers.map(layer=>layer.role==='routes'?{...layer,visible:false}:layer)}
    expect(findPresetDockingCandidate(preset,hidden,{x:8*U,y:14*U},U)).toBeNull()
    const wrong=normalizeEditorDocument({...base,decks:[{...deck,rooms:deck.rooms.map(room=>({...room,ports:room.ports.map(port=>({...port,side:'north' as const}))}))}]})
    expect(findPresetDockingCandidate(preset,wrong.decks[0],{x:8*U,y:14*U},100*U)).toBeNull()
  })
  it('inserts contents and a reciprocal door connector in one exact history/file cycle',()=>{
    const base=target(),before=serializeEditorProject(base),store=createEditorStore()
    store.getState().loadDocumentBaseline(base)
    const result=store.getState().executeTransaction({commands:[command(base)]})
    expect(result.status).toBe('ready')
    const next=store.getState().document!,deck=next.decks[0],route=deck.routes[0]
    expect(deck.rooms).toHaveLength(2);expect(next.props).toHaveLength(bridge().document.props!.length)
    expect(route.path.points.map(point=>point.position)).toEqual([{x:12*U,y:12*U},{x:12*U,y:14*U}])
    expect(route.startAnchor).toEqual({kind:'door',roomId:id('target-room'),doorId:id('target-door')})
    for(const room of deck.rooms) expect(room.ports[0].routeIds).toEqual([route.id])
    expect(deck.doors.every(door=>door.routeIds.includes(route.id))).toBe(true)
    expect(store.getState().history).toHaveLength(1)
    const after=serializeEditorProject(next),opened=parseEditorProjectJson(after)
    expect(opened.ok).toBe(true);if(opened.ok) expect(serializeEditorProject(opened.document)).toBe(after)
    store.getState().undo();expect(serializeEditorProject(store.getState().document!)).toBe(before)
    store.getState().redo();expect(serializeEditorProject(store.getState().document!)).toBe(after)
  })
  it('attaches an existing free corridor endpoint without adding a corridor or changing its path',()=>{
    const base=freeApproach()
    const route=base.decks[0].routes[0],dock:PresetDocking={...docking(),target:{kind:'routeEndpoint',routeId:route.id,endpoint:'end'}}
    const found=findPresetDockingCandidate(bridge(),base.decks[0],{x:8*U,y:22*U},200)!
    expect(found.docking).toEqual(dock)
    const next=ready(base,command(base,bridge(),dock)),inserted=next.decks[0].rooms.find(room=>room.id!==id('target-room'))!
    expect(next.decks[0].routes).toHaveLength(1)
    expect(next.decks[0].routes[0].path).toEqual(route.path)
    expect(next.decks[0].routes[0].endAnchor).toEqual({kind:'door',roomId:inserted.id,doorId:inserted.ports[0].doorId})
    expect(inserted.ports[0].routeIds).toEqual([route.id])
  })
  it('preserves corridor-point branches and refuses a protected free-end route',()=>{
    const original=freeApproach(),deck=original.decks[0],route=deck.routes[0],branchId=id('branch')
    const base=normalizeEditorDocument({...original,decks:[{...deck,layers:deck.layers.map(layer=>layer.id===route.layerId?{...layer,elements:[...layer.elements,{kind:'route',id:branchId}]}:layer),routes:[{...route,linkedRouteIds:[branchId]},
      {id:branchId,kind:'corridor',layerId:route.layerId,width:U,clearance:0,
        startAnchor:{kind:'corridorPoint',corridorId:route.id,segmentId:route.path.segmentIds[0],offset:.5},endAnchor:{kind:'free',position:{x:20*U,y:17*U}},
        path:path(branchId,[{x:12*U,y:17*U},{x:20*U,y:17*U}]),linkedRouteIds:[route.id]}]}]})
    const dock:PresetDocking={...docking(),target:{kind:'routeEndpoint',routeId:route.id,endpoint:'end'}}
    const next=ready(base,command(base,bridge(),dock))
    expect(next.decks[0].routes[0].path).toEqual(route.path)
    expect(next.decks[0].routes[1]).toEqual(base.decks[0].routes[1])
    expect(next.decks[0].routes[0].linkedRouteIds).toEqual([branchId])
    const locked=normalizeEditorDocument({...base,locks:[{id:id('route-lock'),scope:'connections',target:{kind:'entity',deckId:deck.id,entityKind:'route',entityId:route.id}}]})
    expect(prepareEditorTransaction(locked,{commands:[command(locked,bridge(),dock)]})).toMatchObject({status:'rejected',candidate:locked})
  })
  it('does not exempt an unrelated corridor crossing the new module',()=>{
    const original=target(),deck=original.decks[0],routeId=id('crossing')
    const base=normalizeEditorDocument({...original,decks:[{...deck,layers:deck.layers.map(layer=>layer.role==='routes'?{...layer,elements:[...layer.elements,{kind:'route',id:routeId}]}:layer),routes:[{id:routeId,kind:'corridor',width:U,clearance:0,layerId:deck.layers.find(layer=>layer.role==='routes')!.id,
      startAnchor:{kind:'free',position:{x:6*U,y:18*U}},endAnchor:{kind:'free',position:{x:20*U,y:18*U}},
      path:path(routeId,[{x:6*U,y:18*U},{x:20*U,y:18*U}]),linkedRouteIds:[]}]}]})
    expect(prepareEditorTransaction(base,{commands:[command(base)]})).toMatchObject({status:'rejected',candidate:base,message:expect.stringContaining('existing corridor')})
  })
  it('keeps a manual detour and a protected dependent on its side segment exactly',()=>{
    const original=freeApproach(),deck=original.decks[0],route=deck.routes[0],branchId=id('detour-branch')
    const detour=path('detour',[{x:12*U,y:12*U},{x:12*U,y:15*U},{x:20*U,y:15*U},{x:20*U,y:19*U},{x:12*U,y:19*U},{x:12*U,y:22*U}])
    const base=normalizeEditorDocument({...original,locks:[{id:id('dependent-lock'),scope:'connections',target:{kind:'entity',deckId:deck.id,entityKind:'route',entityId:branchId}}],
      decks:[{...deck,layers:deck.layers.map(layer=>layer.id===route.layerId?{...layer,elements:[...layer.elements,{kind:'route',id:branchId}]}:layer),routes:[{...route,path:detour,linkedRouteIds:[branchId]},
        {id:branchId,kind:'corridor',layerId:route.layerId,width:U,clearance:0,
          startAnchor:{kind:'corridorPoint',corridorId:route.id,segmentId:detour.segmentIds[1],offset:.5},endAnchor:{kind:'free',position:{x:16*U,y:17*U}},
          path:path(branchId,[{x:16*U,y:15*U},{x:16*U,y:17*U}]),linkedRouteIds:[route.id]}]}]})
    const dock:PresetDocking={...docking(),target:{kind:'routeEndpoint',routeId:route.id,endpoint:'end'}}
    const next=ready(base,command(base,bridge(),dock))
    expect(next.decks[0].routes[0].path).toEqual(base.decks[0].routes[0].path)
    expect(next.decks[0].routes[1]).toEqual(base.decks[0].routes[1])
    expect(parseEditorProjectJson(serializeEditorProject(next)).ok).toBe(true)
  })
  it('refuses a free-end path crossing a concave arm of its new anchor room',()=>{
    const base=freeApproach(),original=bridge(),room=original.document.decks[0].rooms[0]
    const preset=normalizeEditorPreset({...original,document:{...original.document,props:[],decks:original.document.decks.map(deck=>({...deck,rooms:[{...room,
      geometry:{kind:'polygon',geometry:{polygons:[{outer:[{x:0,y:0},{x:8*U,y:0},{x:8*U,y:8*U},{x:0,y:8*U},{x:0,y:4*U},{x:6*U,y:4*U},{x:6*U,y:2*U},{x:0,y:2*U}],holes:[]}]}},
      ports:room.ports.map(port=>({...port,boundary:{polygonIndex:0,edgeIndex:4},offset:.5}))}]}))}})
    const dock:PresetDocking={...docking(preset),target:{kind:'routeEndpoint',routeId:id('approach'),endpoint:'end'}}
    expect(prepareEditorTransaction(base,{commands:[command(base,preset,dock)]})).toMatchObject({status:'rejected',candidate:base,message:expect.stringContaining('outside the doorway')})
  })
  it('docks both lift floors atomically and checks the unseen reused floor',()=>{
    let base=target()
    const deckId=base.decks[0].id
    base=ready(base,{type:'CreateDoor',deckId,roomId:id('target-room'),doorId:id('target-west'),side:'west',offset:.5,semantic:'standard'},
      {type:'CreateDeck',deckId,newDeckId:id('lower'),name:'Lower',level:base.decks[0].level-1})
    const preset=builtinEditorPresets().find(value=>value.id==='builtin-turbolift')!,source=preset.document.decks[0].rooms[0]
    const dock:PresetDocking={sourceRoomId:source.id,sourcePortId:source.ports[0].id,target:{kind:'roomPort',roomId:id('target-room'),portId:id('target-west:port')}}
    const next=ready(base,command(base,preset,dock))
    expect(next.decks).toHaveLength(2)
    expect(next.decks[0].rooms[1].geometry).toMatchObject({x:U,y:5*U+512})
    expect(next.decks[1].rooms[0].geometry).toEqual(next.decks[0].rooms[1].geometry)
    expect(next.decks.map(deck=>deck.routes.length)).toEqual([1,0])
    expect(next.verticalConnections![0].stops).toHaveLength(2)
    expect(next.verticalConnections![0].stops.every(stop=>next.decks.find(deck=>deck.id===stop.deckId)!.rooms.some(room=>room.id===stop.roomId))).toBe(true)
    const locked=normalizeEditorDocument({...base,decks:base.decks.map(deck=>deck.id===id('lower')?{...deck,layers:deck.layers.map(layer=>layer.role==='rooms'?{...layer,locked:true}:layer)}:deck)})
    expect(prepareEditorTransaction(locked,{commands:[command(locked,preset,dock)]})).toMatchObject({status:'rejected',candidate:locked})
    const blocked=ready(base,{type:'CreateRoom',deckId:id('lower'),roomId:id('obstacle'),name:'Obstacle',roomType:'storage',geometry:{kind:'rect',x:U,y:6*U,width:5*U,height:5*U}})
    expect(prepareEditorTransaction(blocked,{commands:[command(blocked,preset,dock)]})).toMatchObject({status:'rejected',candidate:blocked})
  })
  it('breaks equally close candidate ties independently of target order',()=>{
    const base=target(),deckId=base.decks[0].id
    const expanded=ready(base,{type:'CreateRoom',deckId,roomId:id('second-room'),name:'Second',roomType:'storage',geometry:{kind:'rect',x:20*U,y:4*U,width:8*U,height:8*U}},
      {type:'CreateDoor',deckId,roomId:id('second-room'),doorId:id('second-door'),side:'south',offset:.5,semantic:'standard'})
    const deck=expanded.decks[0],pointer={x:14*U,y:14*U}
    const first=findPresetDockingCandidate(bridge(),deck,pointer,6*U)
    expect(first).not.toBeNull()
    expect(findPresetDockingCandidate(bridge(),{...deck,rooms:[...deck.rooms].reverse()},pointer,6*U)).toEqual(first)
  })
  it.each(['document','room','port','door','layer'] as const)('rejects %s protection atomically',kind=>{
    const base=target(),deck=base.decks[0]
    const locked=normalizeEditorDocument({...base,locks:[{id:id('protect'),scope:'connections',target:kind==='document'?{kind:'document'}:{kind:'entity',deckId:deck.id,entityKind:kind,entityId:kind==='room'?id('target-room'):kind==='port'?id('target-door:port'):kind==='door'?id('target-door'):deck.layers.find(layer=>layer.role==='routes')!.id}}]})
    expect(prepareEditorTransaction(locked,{commands:[command(locked)]})).toMatchObject({status:'rejected',candidate:locked})
  })
  it('rejects spoofed alignment and source-port protection without altering the source',()=>{
    const base=target(),valid=command(base)
    expect(prepareEditorTransaction(base,{commands:[{...valid,position:{x:9*U,y:14*U}} as EditorCommand]})).toMatchObject({status:'rejected',candidate:base})
    const preset=bridge(),source=preset.document.decks[0],port=source.rooms[0].ports[0]
    const locked=normalizeEditorPreset({...preset,document:{...preset.document,locks:[{id:id('source-lock'),scope:'connections',target:{kind:'entity',deckId:source.id,entityKind:'port',entityId:port.id}}]}})
    expect(prepareEditorTransaction(base,{commands:[command(base,locked)]})).toMatchObject({status:'rejected',candidate:base})
  })
  it('keeps ordinary insertion on whole cells but aligns docked odd modules on the half-cell lattice',()=>{
    const base=target(),preset=normalizeEditorPreset({...bridge(),document:{...bridge().document,decks:bridge().document.decks.map(deck=>({...deck,rooms:deck.rooms.map(room=>({...room,geometry:{kind:'rect' as const,x:0,y:0,width:7*U,height:8*U}}))})),props:[]}})
    const dock=command(base,preset),next=ready(base,dock)
    expect(next.decks[0].rooms[1].geometry).toMatchObject({x:8*U+512,y:14*U})
    expect(prepareEditorTransaction(base,{commands:[{...dock,docking:undefined} as EditorCommand]}).status).toBe('rejected')
  })
  it('preserves pressure hatch metadata by refusing implicit pressure docking',()=>{
    const base=target(),airlock=builtinEditorPresets().find(preset=>preset.id==='builtin-airlock')!,before=serializeEditorProject(base)
    const source=airlock.document.decks[0].rooms[0],dock:PresetDocking={...docking(),sourceRoomId:source.id,sourcePortId:source.ports[0].id}
    const result=prepareEditorTransaction(base,{commands:[{type:'InsertPreset',deckId:base.decks[0].id,preset:airlock,idPrefix:id('pressure'),position:{x:9*U+512,y:14*U},docking:dock}]})
    expect(result).toMatchObject({status:'rejected',candidate:base,message:expect.stringContaining('pressure connection')})
    expect(serializeEditorProject(base)).toBe(before)
  })
})
