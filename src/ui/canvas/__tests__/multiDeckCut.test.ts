import { afterEach, describe, expect, it, vi } from 'vitest'
import { prepareEditorTransaction, type EditorCommand } from '../../../domain/editorCommands'
import { normalizeEditorDocument, type EditorDocument } from '../../../domain/editorDocument'
import { emptyRoomNotes } from '../../../domain/editorNotes'
import { editorDocumentIds } from '../../../domain/editorPresets'
import { stableId as id } from '../../../domain/mapDocumentV2'
import { parseEditorProjectJson, serializeEditorProject } from '../../../persistence/editorProjectPersistence'
import { createBlankCanonicalDocument } from '../../../store/editorDocumentController'
import { createDirectRerouteFixture } from '../../../testing/canonicalRoutingFixtures'
import { useEditorStore } from '../../../store/editorStore'
import { captureCanonicalClipboard, readCanonicalClipboard, writeCanonicalClipboard } from '../canonicalClipboard'
import { insertCanonicalPreset } from '../canonicalPresetActions'

const U=1024
function ready(base:EditorDocument,...commands:EditorCommand[]):EditorDocument {
  const result=prepareEditorTransaction(base,{commands})
  if(result.status!=='ready') throw new Error(result.status==='rejected'?result.message:'Fixture did not change')
  return result.candidate
}
function source():EditorDocument {
  let document=createBlankCanonicalDocument('shaft-cut-source')
  const first=document.decks[0].id
  document=ready(document,{type:'CreateDeck',deckId:first,newDeckId:id('middle'),name:'Middle',level:2},
    {type:'CreateDeck',deckId:first,newDeckId:id('upper'),name:'Upper',level:3},
    {type:'CreateVerticalConnection',deckId:first,toDeckId:id('middle'),connectionId:id('lift'),name:'Lift',kind:'lift',access:'restricted',visibility:'gm',geometry:{kind:'rect',x:8*U,y:8*U,width:4*U,height:4*U},side:'east'},
    {type:'ExtendVerticalConnection',deckId:first,toDeckId:id('upper'),connectionId:id('lift'),side:'east'})
  const stops=document.verticalConnections![0].stops
  for(const [index,stop] of stops.entries()) document=ready(document,
    {type:'FurnishRooms',deckId:stop.deckId,roomIds:[stop.roomId],seed:17,mode:'fill',idPrefix:id(`furnish-${index}`)},
    {type:'CreateRoom',deckId:stop.deckId,roomId:id(`outside-${index}`),name:`Outside ${index}`,roomType:'storage',geometry:{kind:'rect',x:20*U,y:8*U,width:4*U,height:4*U}},
    {type:'CreateRoute',deckId:stop.deckId,routeId:id(`approach-${index}`),startRoomId:stop.roomId,endRoomId:id(`outside-${index}`),width:U})
  return normalizeEditorDocument({...document,
    annotations:stops.map((stop,index)=>({id:id(`annotation-${index}`),deckId:stop.deckId,roomId:stop.roomId,layerId:document.decks.find(deck=>deck.id===stop.deckId)!.layers.find(layer=>layer.role==='notes')!.id,
      text:`GM ${index}`,position:{x:512,y:512},width:2048,fontSize:256,visibility:'gm' as const})),
    groups:stops.map((stop,index)=>({id:id(`group-${index}`),deckId:stop.deckId,name:`Landing ${index}`,members:[{kind:'room' as const,id:stop.roomId},{kind:'annotation' as const,id:id(`annotation-${index}`)}]})),
    roomNotes:stops.map((stop,index)=>({...emptyRoomNotes(),deckId:stop.deckId,roomId:stop.roomId,purpose:`Private ${index}`,notes:{type:'doc',content:[{type:'paragraph',content:[{type:'roomReference',attrs:{deckId:stops[(index+1)%3].deckId,roomId:stops[(index+1)%3].roomId}}]}]}})),
  })
}
function load(document=source()):EditorDocument {
  useEditorStore.getState().loadDocumentBaseline(document)
  const stop=document.verticalConnections![0].stops[1]
  useEditorStore.getState().setActiveDeckId(stop.deckId)
  useEditorStore.getState().setSelection({kind:'room',ids:[stop.roomId]})
  vi.stubGlobal('crypto',{randomUUID:()=> 'multi-cut-test'})
  return useEditorStore.getState().document!
}
function junctionSource():EditorDocument {
  const base=createDirectRerouteFixture(),deck=base.decks[0],route=deck.routes[0],position={x:8*512,y:5*512}
  const first={...route,id:id('route-a'),endAnchor:{kind:'junction' as const,junctionId:id('join')},path:{...route.path,points:[route.path.points[0],{id:id('a-end'),position,locked:false}],segmentIds:[id('a-segment')]}}
  const second={...route,id:id('route-b'),startAnchor:{kind:'junction' as const,junctionId:id('join')},path:{...route.path,points:[{id:id('b-start'),position,locked:false},route.path.points[1]],segmentIds:[id('b-segment')]}}
  const external={...deck.routes[1],startAnchor:{kind:'junction' as const,junctionId:id('join')},endAnchor:{kind:'free' as const,position:{x:8*512,y:9*512}},
    path:{...deck.routes[1].path,points:[{...deck.routes[1].path.points[0],position},{...deck.routes[1].path.points[1],position:{x:8*512,y:9*512}}]}}
  const floor={...deck,rooms:deck.rooms.map((room,index)=>({...room,ports:room.ports.map(port=>({...port,routeIds:[index===0?first.id:second.id]}))})),routes:[first,second,external],
    junctions:[{id:id('join'),kind:'T' as const,position,routeIds:[first.id,second.id,external.id]}],
    layers:deck.layers.map(layer=>({...layer,elements:layer.elements.flatMap(element=>element.id===route.id?[{kind:'route' as const,id:first.id},{kind:'route' as const,id:second.id},{kind:'junction' as const,id:id('join')}]:[element])}))}
  return normalizeEditorDocument({...base,decks:[floor,{...floor,id:id('second'),name:'Second',level:1}],verticalConnections:[{id:id('shaft'),name:'Lift',kind:'lift',access:'public',visibility:'player',stops:[
    {id:id('s0'),deckId:floor.id,roomId:floor.rooms[0].id},{id:id('s1'),deckId:id('second'),roomId:floor.rooms[0].id}]}]})
}
afterEach(()=>vi.unstubAllGlobals())

describe('whole-shaft Cut',()=>{
  it('cuts three floors while retaining outside corridors and exactly restores Undo/Redo/Save/Open',async()=>{
    const original=load(),before=serializeEditorProject(original)
    let text=''
    await writeCanonicalClipboard(true,async value=>{text=value;expect(useEditorStore.getState().document).toBe(original)})
    const next=useEditorStore.getState().document!,after=serializeEditorProject(next),copy=readCanonicalClipboard(text)
    expect(next.decks.map(deck=>[deck.id,deck.name,deck.level])).toEqual(original.decks.map(deck=>[deck.id,deck.name,deck.level]))
    expect(next.decks.every(deck=>deck.rooms.length===1 && deck.routes.length===1)).toBe(true)
    expect(next.verticalConnections).toBeUndefined()
    expect(next.props).toBeUndefined();expect(next.annotations).toBeUndefined();expect(next.roomNotes).toBeUndefined();expect(next.groups).toBeUndefined()
    for(const [index,deck] of next.decks.entries()) {
      expect(deck.rooms[0]).toEqual(original.decks[index].rooms.find(room=>room.id===deck.rooms[0].id))
      expect(deck.routes[0].path).toEqual(original.decks[index].routes[0].path)
      expect(deck.routes[0].startAnchor).toEqual({kind:'free',position:original.decks[index].routes[0].path.points[0].position})
      expect(deck.routes[0].endAnchor).toEqual(original.decks[index].routes[0].endAnchor)
    }
    expect(copy.schemaVersion).toBe(2);expect(copy.document.decks).toHaveLength(3)
    expect(copy.document.props).toHaveLength(original.props!.length);expect(copy.document.annotations).toHaveLength(3)
    expect(copy.document.roomNotes).toHaveLength(3);expect(copy.document.groups).toHaveLength(3)
    expect(copy.document.verticalConnections![0]).toMatchObject({access:'restricted',visibility:'gm',stops:expect.any(Array)})
    expect(useEditorStore.getState().history).toHaveLength(1)
    useEditorStore.getState().undo();expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(before)
    useEditorStore.getState().redo();expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(after)
    const opened=parseEditorProjectJson(after);expect(opened.ok).toBe(true)
    if(opened.ok) expect(serializeEditorProject(opened.document)).toBe(after)
    const target=createBlankCanonicalDocument('cut-paste-target')
    useEditorStore.getState().loadDocumentBaseline(target)
    expect(insertCanonicalPreset(copy,{x:4*U,y:4*U})?.status).toBe('ready')
    const pasted=useEditorStore.getState().document!
    expect(pasted.verticalConnections![0].stops).toHaveLength(3)
    expect(pasted.props).toHaveLength(original.props!.length)
    expect(editorDocumentIds(pasted).some(value=>editorDocumentIds(original).includes(value))).toBe(false)
    for(const note of pasted.roomNotes!) {
      const attrs=(note.notes as {content:{content:{attrs:{deckId:string;roomId:string}}[]}[]}).content[0].content[0].attrs
      expect(pasted.decks.find(deck=>deck.id===attrs.deckId)!.rooms.some(room=>room.id===attrs.roomId)).toBe(true)
    }
  })
  it.each(['room','route','prop','annotation','layer'] as const)('rejects a hidden-floor %s lock before clipboard write',async kind=>{
    const base=source(),stop=base.verticalConnections![0].stops[2],deck=base.decks.find(deck=>deck.id===stop.deckId)!
    const entityId=kind==='room'?stop.roomId:kind==='route'?deck.routes[0].id:kind==='annotation'?base.annotations!.find(note=>note.deckId===deck.id)!.layerId:deck.layers.find(layer=>layer.role==='routes')!.id
    const original=load(normalizeEditorDocument(kind==='prop'?{...base,props:base.props!.map(prop=>prop.deckId===deck.id?{...prop,locked:true}:prop)}
      :{...base,locks:[{id:id('protect'),scope:kind==='annotation'?'content':'geometry',target:{kind:'entity',deckId:deck.id,entityKind:kind==='annotation'?'layer':kind,entityId}}]}))
    const write=vi.fn(async()=>{})
    await expect(writeCanonicalClipboard(true,write)).rejects.toThrow()
    expect(write).not.toHaveBeenCalled()
    expect(useEditorStore.getState().document).toBe(original)
    expect(useEditorStore.getState().history).toHaveLength(0)
    expect(()=>captureCanonicalClipboard()).not.toThrow()
  })
  it('preserves all floors after clipboard failure or a concurrent edit on another floor',async()=>{
    const original=load(),before=serializeEditorProject(original)
    await expect(writeCanonicalClipboard(true,async()=>{throw new Error('denied')})).rejects.toThrow('denied')
    expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(before)
    await expect(writeCanonicalClipboard(true,async()=>{
      const stop=original.verticalConnections![0].stops[2]
      useEditorStore.getState().executeTransaction({commands:[{type:'UpdateRoomDetails',deckId:stop.deckId,roomId:stop.roomId,name:'Concurrent',roomType:'liftLanding'}]})
    })).rejects.toThrow('source was not cut')
    expect(useEditorStore.getState().document!.decks.every(deck=>deck.rooms.length===2)).toBe(true)
    expect(useEditorStore.getState().history).toHaveLength(1)
  })
  it('preserves external corridorPoint dependents and same-ID routes on another floor',async()=>{
    const base=createDirectRerouteFixture({corridorPointTopology:'outgoing'}),first=base.decks[0],second={...first,id:id('repeated-deck'),name:'Second',level:first.level+1}
    const original=normalizeEditorDocument({...base,decks:[first,second],verticalConnections:[{id:id('fixture-lift'),name:'Lift',kind:'lift',access:'public',visibility:'player',stops:[
      {id:id('stop-a'),deckId:first.id,roomId:first.rooms[0].id},{id:id('stop-b'),deckId:second.id,roomId:second.rooms[0].id}]}]})
    useEditorStore.getState().loadDocumentBaseline(original)
    useEditorStore.getState().setSelection({kind:'room',ids:first.rooms.slice(0,2).map(room=>room.id)})
    vi.stubGlobal('crypto',{randomUUID:()=> 'dependent-cut'})
    let text=''
    await writeCanonicalClipboard(true,async value=>{text=value})
    const next=useEditorStore.getState().document!,dependent=first.routes.find(route=>[route.startAnchor,route.endAnchor].some(anchor=>anchor.kind==='corridorPoint'))!
    const kept=next.decks[0].routes.find(route=>route.id===dependent.id)!
    expect(kept.path).toEqual(dependent.path)
    expect([kept.startAnchor,kept.endAnchor].some(anchor=>anchor.kind==='corridorPoint')).toBe(false)
    expect(next.decks[1].routes.map(route=>route.id)).toEqual(second.routes.map(route=>route.id))
    expect(readCanonicalClipboard(text).document.decks[0].routes.some(route=>route.id)).toBe(true)
    expect(useEditorStore.getState().history).toHaveLength(1)
    useEditorStore.getState().undo();expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(serializeEditorProject(original))
  })
  it('does not treat a selected door plus an unrelated room as authorization to cut its shaft',async()=>{
    const original=load(),stop=original.verticalConnections![0].stops[1],deck=original.decks.find(deck=>deck.id===stop.deckId)!
    useEditorStore.getState().setSelection({kind:'mixed',ids:[id('outside-1'),deck.doors.find(door=>door.roomId===stop.roomId)!.id]})
    const write=vi.fn(async()=>{})
    await expect(writeCanonicalClipboard(true,write)).rejects.toThrow('Select the owning rooms')
    expect(write).not.toHaveBeenCalled();expect(useEditorStore.getState().document).toBe(original)
  })
  it('cuts an internal junction network and pastes reciprocal links while retaining its outside branch',async()=>{
    const base=junctionSource(),deck=base.decks[0]
    useEditorStore.getState().loadDocumentBaseline(base)
    useEditorStore.getState().setSelection({kind:'room',ids:deck.rooms.map(room=>room.id)})
    vi.stubGlobal('crypto',{randomUUID:()=> 'junction-cut'})
    const before=serializeEditorProject(useEditorStore.getState().document!)
    let text=''
    await writeCanonicalClipboard(true,async value=>{text=value})
    const next=useEditorStore.getState().document!,external=deck.routes[2],copy=readCanonicalClipboard(text)
    expect(next.decks[0].junctions).toHaveLength(0)
    expect(next.decks[0].routes).toEqual([{...external,startAnchor:{kind:'free',position:deck.junctions[0].position}}])
    expect(next.decks[1].junctions).toEqual(base.decks[1].junctions)
    expect(next.decks[1].routes.map(route=>route.path)).toEqual(base.decks[1].routes.map(route=>route.path))
    expect(copy.document.decks[0].junctions).toHaveLength(1)
    expect(copy.document.decks[0].routes).toHaveLength(2)
    useEditorStore.getState().undo();expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(before)
    useEditorStore.getState().loadDocumentBaseline(createBlankCanonicalDocument('junction-target'))
    expect(insertCanonicalPreset(copy,{x:4*U,y:4*U})?.status).toBe('ready')
    const pasted=useEditorStore.getState().document!.decks.find(floor=>floor.junctions.length)!,junction=pasted.junctions[0]
    expect(junction.routeIds).toHaveLength(2)
    expect(pasted.routes.every(route=>[route.startAnchor,route.endAnchor].some(anchor=>anchor.kind==='junction' && anchor.junctionId===junction.id))).toBe(true)
    expect(pasted.routes.map(route=>route.id).sort()).toEqual([...junction.routeIds].sort())
  })
  it.each(['entity','layer'] as const)('rejects a captured junction %s lock before clipboard write',async kind=>{
    const base=junctionSource(),deck=base.decks[0],junction=deck.junctions[0]
    const original=normalizeEditorDocument({...base,locks:[{id:id('junction-lock'),scope:'geometry',target:{kind:'entity',deckId:deck.id,entityKind:kind==='entity'?'junction':'layer',entityId:kind==='entity'?junction.id:deck.layers.find(layer=>layer.elements.some(element=>element.id===junction.id))!.id}}]})
    useEditorStore.getState().loadDocumentBaseline(original)
    useEditorStore.getState().setSelection({kind:'room',ids:deck.rooms.map(room=>room.id)})
    vi.stubGlobal('crypto',{randomUUID:()=> 'junction-cut-lock'})
    const write=vi.fn(async()=>{})
    await expect(writeCanonicalClipboard(true,write)).rejects.toThrow()
    expect(write).not.toHaveBeenCalled();expect(useEditorStore.getState().history).toHaveLength(0)
    expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(serializeEditorProject(original))
  })
  it('allows explicit deletion only after every junction endpoint has been detached',()=>{
    const base=junctionSource(),deck=base.decks[0],junction=deck.junctions[0],deletion:EditorCommand={type:'DeleteJunction',deckId:deck.id,junctionId:junction.id}
    expect(prepareEditorTransaction(base,{commands:[deletion]})).toMatchObject({status:'rejected',candidate:base})
    const detached=ready(base,...deck.routes.flatMap(route=>(['start','end'] as const).flatMap(endpoint=>{
      const anchor=endpoint==='start'?route.startAnchor:route.endAnchor
      return anchor.kind==='junction'?[{type:'DetachRouteEndpoint' as const,deckId:deck.id,routeId:route.id,endpoint}]:[]
    })))
    const next=ready(detached,deletion)
    expect(next.decks[0].junctions).toHaveLength(0)
    expect(next.decks[0].routes).toEqual(detached.decks[0].routes)
    expect(next.decks[0].layers.every(layer=>layer.elements.every(element=>element.id!==junction.id))).toBe(true)
  })
})
