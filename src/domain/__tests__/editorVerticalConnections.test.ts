import { describe, expect, it } from 'vitest'
import { createBlankCanonicalDocument } from '../../store/editorDocumentController'
import { createEditorStore } from '../../store/editorStore'
import { parseEditorProjectJson, serializeEditorProject } from '../../persistence/editorProjectPersistence'
import { serializeMapDocumentV2 } from '../../persistence/mapDocumentV2Persistence'
import { migrateMapDocumentV2ToV3 } from '../mapDocumentMigration'
import { normalizeEditorDocument, type EditorDocument } from '../editorDocument'
import { prepareEditorTransaction, type EditorCommand } from '../editorCommands'
import { stableId, getRoomPortPosition, type LockScope } from '../mapDocumentV2'
import { createObjectCopyPlan } from '../editorObjectCopy'
import { buildCanonicalScene } from '../../ui/export/canonicalScene'

const id=stableId,U=1024
function ready(base:EditorDocument,...commands:EditorCommand[]):EditorDocument {
  const result=prepareEditorTransaction(base,{commands})
  expect(result.status,result.status==='rejected'?result.message:'').toBe('ready')
  return result.candidate
}
function blank():EditorDocument {
  const base=createBlankCanonicalDocument('vertical-test')
  return ready(base,{type:'CreateDeck',deckId:base.decks[0].id,newDeckId:id('lower'),name:'Engineering',level:0})
}
const geometry={kind:'rect' as const,x:8*U,y:8*U,width:3*U,height:3*U}
function creation(base:EditorDocument,kind:'lift'|'stairs'|'service-shaft'='lift'):EditorCommand {
  return {type:'CreateVerticalConnection',deckId:base.decks[0].id,toDeckId:base.decks[1].id,
    connectionId:id('shaft-link'),name:'Main lift',kind,access:'public',visibility:'player',geometry,side:'east'}
}
function linked(kind:'lift'|'stairs'|'service-shaft'='lift'):EditorDocument {const base=blank();return ready(base,creation(base,kind))}
function stop(base:EditorDocument,index=0) {return base.verticalConnections![0].stops[index]}
function move(base:EditorDocument):EditorCommand {const s=stop(base);return {type:'MoveRoom',deckId:s.deckId,roomId:s.roomId,delta:{x:U,y:U}}}
function connected():EditorDocument {
  let base=linked()
  for(const s of base.verticalConnections![0].stops) base=ready(base,
    {type:'CreateRoom',deckId:s.deckId,roomId:id(`${s.deckId}:cargo`),name:'Cargo',roomType:'storage',geometry:{kind:'rect',x:18*U,y:8*U,width:4*U,height:4*U}},
    {type:'CreateRoute',deckId:s.deckId,routeId:id(`${s.deckId}:route`),startRoomId:s.roomId,endRoomId:id(`${s.deckId}:cargo`),width:U,clearance:0})
  return base
}

describe('vertical landing connections',()=>{
  it('connects an existing landing without changing its contents, shape or entrance',()=>{
    let base=blank()
    const deckId=base.decks[0].id
    base=ready(base,{type:'CreateRoom',deckId,roomId:id('existing'),name:'Lift foyer',roomType:'maintenance',geometry},
      {type:'CreateDoor',deckId,roomId:id('existing'),doorId:id('existing-door'),side:'west',offset:0.5,semantic:'secure'})
    const original=base.decks[0],next=ready(base,{...creation(base),sourceRoomId:id('existing')} as EditorCommand)
    expect(next.decks[0]).toEqual(original)
    expect(next.verticalConnections![0].stops[0].roomId).toBe('existing')
    expect(next.decks[1].rooms[0].geometry).toEqual(geometry)
  })
  it.each(['lift','stairs','service-shaft'] as const)('creates two aligned %s landings with explicit vertical stops and entrance doors',kind=>{
    const base=blank(),before=serializeEditorProject(base),next=ready(base,creation(base,kind)),link=next.verticalConnections![0]
    expect(link).toMatchObject({id:'shaft-link',kind,name:'Main lift',access:'public',visibility:'player'})
    expect(link.stops).toHaveLength(2)
    expect(new Set(link.stops.map(s=>s.id)).size).toBe(2)
    for(const s of link.stops) {
      const deck=next.decks.find(d=>d.id===s.deckId)!,room=deck.rooms.find(r=>r.id===s.roomId)!
      expect(room.geometry).toEqual(geometry)
      expect(room.ports).toHaveLength(1)
      expect(deck.doors).toHaveLength(1)
      expect(getRoomPortPosition(room.geometry,room.ports[0])).toEqual({x:11*U,y:9.5*U})
    }
    expect(serializeEditorProject(base)).toBe(before)
  })
  it('saves only new metadata in strict v6 and preserves exact previous files after unlinking',()=>{
    const base=linked(),json=serializeEditorProject(base),raw=JSON.parse(json),parsed=parseEditorProjectJson(json)
    expect(raw.schemaVersion).toBe(6)
    expect(raw.map.verticalConnections).toBeUndefined()
    expect(parsed.ok).toBe(true)
    if(parsed.ok) expect(serializeEditorProject(parsed.document)).toBe(json)
    for(const patch of [{schemaVersion:5},{verticalConnections:[{...raw.verticalConnections[0],extra:true}]},
      {verticalConnections:[{...raw.verticalConnections[0],stops:[{...raw.verticalConnections[0].stops[0],extra:true},raw.verticalConnections[0].stops[1]]}]}])
      expect(parseEditorProjectJson(JSON.stringify({...raw,...patch})).ok).toBe(false)
    expect(()=>serializeMapDocumentV2(base)).toThrow()
    expect(()=>migrateMapDocumentV2ToV3(base)).toThrow(/vertical/i)
    const unlinked=ready(base,{type:'DeleteVerticalConnection',deckId:stop(base).deckId,connectionId:id('shaft-link')})
    expect(unlinked.decks).toEqual(base.decks)
    expect(unlinked.verticalConnections).toBeUndefined()
    expect(serializeEditorProject(unlinked)).toBe(serializeMapDocumentV2(unlinked))
  })
  it('rejects missing/reused stops, unequal footprints, equal levels, duplicate IDs and malformed budgets',()=>{
    const base=linked(),link=base.verticalConnections![0]
    for(const patch of [{stops:[link.stops[0]]},{stops:[link.stops[0],link.stops[0]]},
      {stops:[link.stops[0],{...link.stops[1],roomId:id('missing')}]},{id:base.id},
      {stops:[link.stops[0],{...link.stops[1],id:link.stops[0].roomId}]},{name:' '},{kind:'teleport'}])
      expect(()=>normalizeEditorDocument({...base,verticalConnections:[{...link,...patch}]} as EditorDocument)).toThrow()
    expect(()=>normalizeEditorDocument({...base,verticalConnections:Array(129).fill(link)})).toThrow()
    expect(()=>normalizeEditorDocument({...base,decks:base.decks.map((d,i)=>i?{...d,level:base.decks[0].level}:d)})).toThrow()
    expect(()=>normalizeEditorDocument({...base,decks:base.decks.map((d,i)=>i?{...d,rooms:d.rooms.map(r=>({...r,geometry:{...geometry,x:9*U}}))}:d)})).toThrow()
  })
  it('moves all landings/doors and reroutes horizontal connections on both decks in a single history entry',()=>{
    const base=connected(),store=createEditorStore(),before=serializeEditorProject(base)
    store.getState().loadDocumentBaseline(base)
    expect(store.getState().executeTransaction({commands:[move(base)]}).status).toBe('ready')
    const next=store.getState().document!
    for(const s of next.verticalConnections![0].stops){
      const deck=next.decks.find(d=>d.id===s.deckId)!,room=deck.rooms.find(r=>r.id===s.roomId)!
      expect(room.geometry).toMatchObject({x:9*U,y:9*U})
      expect(getRoomPortPosition(room.geometry,room.ports[0])).toEqual({x:12*U,y:10.5*U})
      expect(deck.routes[0].path).not.toEqual(base.decks.find(d=>d.id===s.deckId)!.routes[0].path)
    }
    expect(store.getState().history).toHaveLength(1)
    expect(store.getState().undo()).toBe(true);expect(serializeEditorProject(store.getState().document!)).toBe(before)
    expect(store.getState().redo()).toBe(true);expect(store.getState().document).toEqual(next)
  })
  it.each(['geometry','connections','routes'] as LockScope[])('rejects a %s lock on an unseen deck atomically',scope=>{
    const base=connected(),other=stop(base,1),locked=normalizeEditorDocument({...base,
      locks:[{id:id('lock'),scope,target:{kind:'entity',deckId:other.deckId,entityKind:'room',entityId:other.roomId}}]})
    expect(prepareEditorTransaction(locked,{commands:[move(locked)]})).toMatchObject({status:'rejected',candidate:locked})
  })
  it('rejects obstruction on an unseen floor and validates its pinned furniture during a synchronized resize',()=>{
    let base=linked(),other=stop(base,1)
    base=ready(base,{type:'CreateRoom',deckId:other.deckId,roomId:id('obstruction'),roomType:'storage',name:'Blocked',geometry:{kind:'rect',x:11*U,y:8*U,width:3*U,height:3*U}})
    expect(prepareEditorTransaction(base,{commands:[move(base)]})).toMatchObject({status:'rejected',candidate:base})
    base=linked();other=stop(base,1)
    base=ready(base,{type:'CreateProp',deckId:other.deckId,prop:{id:id('chair'),roomId:other.roomId,templateId:'chair',name:'Chair',position:{x:2.5*U,y:2.5*U},width:512,height:512,rotation:0,visibility:'gm'}})
    expect(prepareEditorTransaction(base,{commands:[{type:'ResizeRoom',deckId:stop(base).deckId,roomId:stop(base).roomId,geometry:{...geometry,width:2*U}}]})).toMatchObject({status:'rejected',candidate:base})
  })
  it('moves shafts within a mixed selection without double movement and synchronizes size edits',()=>{
    const base=connected(),s=stop(base),next=ready(base,{type:'MoveObjects',deckId:s.deckId,roomIds:[s.roomId,id(`${s.deckId}:cargo`)],annotationIds:[],delta:{x:U,y:U}})
    for(const value of next.verticalConnections![0].stops) expect(next.decks.find(d=>d.id===value.deckId)!.rooms.find(r=>r.id===value.roomId)!.geometry).toMatchObject({x:9*U,y:9*U})
    expect(next.decks[0].rooms.find(r=>r.id===`${s.deckId}:cargo`)!.geometry).toMatchObject({x:19*U,y:9*U})
    const sized=ready(next,{type:'ResizeRoom',deckId:s.deckId,roomId:s.roomId,geometry:{...geometry,x:9*U,y:9*U,width:4*U,height:4*U}})
    for(const value of sized.verticalConnections![0].stops) expect(sized.decks.find(d=>d.id===value.deckId)!.rooms.find(r=>r.id===value.roomId)!.geometry).toMatchObject({width:4*U,height:4*U})
  })
  it('extends a shaft to a third deck; deletion prunes stops without deleting other-floor contents',()=>{
    let base=linked();base=ready(base,{type:'CreateDeck',deckId:base.decks[0].id,newDeckId:id('third'),name:'Top',level:3})
    base=ready(base,{type:'ExtendVerticalConnection',deckId:stop(base).deckId,connectionId:id('shaft-link'),toDeckId:id('third'),side:'west'})
    expect(base.verticalConnections![0].stops).toHaveLength(3)
    const removed=ready(base,{type:'DeleteDeck',deckId:id('third')})
    expect(removed.verticalConnections![0].stops).toHaveLength(2)
    expect(removed.decks).toEqual(base.decks.slice(0,2))
    const first=stop(removed),unlinked=ready(removed,{type:'DeleteRoom',deckId:first.deckId,roomId:first.roomId})
    expect(unlinked.verticalConnections).toBeUndefined()
    expect(unlinked.decks[1]).toEqual(removed.decks[1])
  })
  it('protects other-floor connection locks during unlink, stop deletion and deck deletion',()=>{
    const base=linked(),first=stop(base),other=stop(base,1),locked=normalizeEditorDocument({...base,
      locks:[{id:id('lock'),scope:'connections',target:{kind:'entity',deckId:other.deckId,entityKind:'room',entityId:other.roomId}}]})
    for(const command of [{type:'DeleteVerticalConnection',deckId:first.deckId,connectionId:id('shaft-link')},
      {type:'DeleteRoom',deckId:first.deckId,roomId:first.roomId},{type:'DeleteDeck',deckId:first.deckId}] as EditorCommand[])
      expect(prepareEditorTransaction(locked,{commands:[command]})).toMatchObject({status:'rejected',candidate:locked})
  })
  it('renders main-layer symbols in shared scenes and filters GM connections without removing landing rooms',()=>{
    const base=linked('stairs'),s=stop(base),scene=buildCanonicalScene(base,s.deckId)
    expect(scene.primitives.some(p=>p.id===base.verticalConnections![0].id && p.kind==='polyline')).toBe(true)
    expect(scene.primitives.some(p=>p.kind==='text' && /Stairs.*L0/.test(p.text))).toBe(true)
    const secret=ready(base,{type:'UpdateVerticalConnection',deckId:s.deckId,connectionId:id('shaft-link'),name:'Service',kind:'stairs',access:'restricted',visibility:'gm'})
    expect(buildCanonicalScene(secret,s.deckId,{audience:'player'}).primitives.some(p=>p.id==='shaft-link')).toBe(false)
    expect(buildCanonicalScene(secret,s.deckId,{audience:'gm'}).primitives.some(p=>p.id==='shaft-link')).toBe(true)
    expect(buildCanonicalScene(secret,s.deckId,{audience:'player'}).rooms).toHaveLength(1)
  })
  it('keeps the main shaft symbol while hiding/excluding its Labels captions',()=>{
    const base=linked(),s=stop(base),deck=base.decks[0]
    const hidden=normalizeEditorDocument({...base,decks:base.decks.map(d=>d.id!==s.deckId?d:{...d,layers:d.layers.map(layer=>layer.role==='labels'?{...layer,visible:false}:layer)})})
    for(const scene of [buildCanonicalScene(hidden,s.deckId),buildCanonicalScene(base,s.deckId,{layerIds:deck.layers.filter(layer=>layer.role!=='labels').map(layer=>layer.id)})]) {
      expect(scene.primitives.some(p=>p.id==='shaft-link' && p.kind==='polyline')).toBe(true)
      expect(scene.primitives.some(p=>p.kind==='text')).toBe(false)
    }
  })
  it('rejects partial single-floor copies rather than dropping a vertical connection',()=>{
    const base=linked(),s=stop(base),deck=base.decks.find(d=>d.id===s.deckId)!
    expect(()=>createObjectCopyPlan(base,deck,[{kind:'room',id:s.roomId}],id('copy'))).toThrow(/multi-deck/i)
  })
})
