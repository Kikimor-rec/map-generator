import { describe, expect, it } from 'vitest'
import { createBlankCanonicalDocument } from '../../store/editorDocumentController'
import { createEditorStore } from '../../store/editorStore'
import { prepareEditorTransaction, type EditorCommand } from '../editorCommands'
import { normalizeEditorDocument, annotationPosition } from '../editorDocument'
import { stableId as id } from '../mapDocumentV2'
import { propPosition } from '../editorProps'
import { rectangleHullGeometry as rect } from '../editorHullGeometry'
import { serializeEditorProject, parseEditorProjectJson } from '../../persistence/editorProjectPersistence'

const U=1024
function setup() {
  const blank=createBlankCanonicalDocument('room-outline'), deck=blank.decks[0]
  const result=prepareEditorTransaction(blank,{commands:[{type:'CreateRoom',deckId:deck.id,roomId:id('room'),name:'Engineering',roomType:'engineering',geometry:{kind:'rect',x:4*U,y:4*U,width:8*U,height:8*U}}]})
  if(result.status!=='ready')throw new Error('Fixture failed')
  return normalizeEditorDocument({...result.candidate,
    annotations:[{id:id('note'),deckId:deck.id,layerId:deck.layers.find(l=>l.role==='notes')!.id,roomId:id('room'),position:{x:U,y:U},text:'Private clue',width:U,fontSize:U/4,visibility:'gm'}],
    props:[{id:id('chair'),deckId:deck.id,layerId:deck.layers.find(l=>l.role==='props')!.id,roomId:id('room'),templateId:'chair',name:'Chair',position:{x:U,y:U},width:U/2,height:U/2,rotation:0,visibility:'player'}],
    groups:[{id:id('group'),deckId:deck.id,name:'Engineering',members:[{kind:'room',id:id('room')},{kind:'prop',id:id('chair')}]}]})
}
function command(base:ReturnType<typeof setup>, points=rect(2*U,2*U,10*U,10*U).polygons[0].outer):Extract<EditorCommand,{type:'UpdateRoomOutline'}> {
  return {type:'UpdateRoomOutline',deckId:base.decks[0].id,roomId:id('room'),polygonIndex:0,points}
}
describe('room contour authoring',()=>{
  it('leaves an unchanged rectangular outline rectangular with no history',()=>{
    const base=setup(),store=createEditorStore();store.getState().loadDocumentBaseline(base)
    const before=store.getState().document
    expect(store.getState().executeTransaction({commands:[command(base,rect(4*U,4*U,8*U,8*U).polygons[0].outer)]}).status).toBe('noop')
    expect(store.getState().history).toHaveLength(0);expect(store.getState().document).toBe(before)
  })
  it('converts a rectangle only on edit, preserves pinned world contents and exact history/file bytes',()=>{
    const base=setup(),store=createEditorStore(),before=serializeEditorProject(base)
    store.getState().loadDocumentBaseline(base)
    const result=store.getState().executeTransaction({commands:[command(base)]})
    expect(result.status,result.status==='rejected'?result.message:undefined).toBe('ready')
    const after=store.getState().document!,saved=serializeEditorProject(after)
    expect(after.decks[0].rooms[0].geometry.kind).toBe('polygon')
    expect(annotationPosition(after,after.annotations![0])).toEqual(annotationPosition(base,base.annotations![0]))
    expect(propPosition(after,after.props![0])).toEqual(propPosition(base,base.props![0]))
    expect(after.groups).toEqual(base.groups)
    expect(store.getState().history).toHaveLength(1)
    expect(parseEditorProjectJson(saved).ok).toBe(true)
    store.getState().undo();expect(serializeEditorProject(store.getState().document!)).toBe(before)
    store.getState().redo();expect(serializeEditorProject(store.getState().document!)).toBe(saved)
  })
  it('adds, edits and removes courtyards and keeps other rings unchanged',()=>{
    const base=setup(),outer=prepareEditorTransaction(base,{commands:[command(base)]})
    if(outer.status!=='ready')throw new Error('Contour failed')
    const hole=rect(8*U,8*U,2*U,2*U).polygons[0].outer
    const added=prepareEditorTransaction(outer.candidate,{commands:[{...command(base,hole),holeIndex:0}]})
    expect(added.status).toBe('ready');if(added.status!=='ready')return
    expect(added.candidate.decks[0].rooms[0].geometry).toMatchObject({geometry:{polygons:[{holes:[hole]}]}})
    const removed=prepareEditorTransaction(added.candidate,{commands:[{...command(base),holeIndex:0,points:null}]})
    expect(removed.status).toBe('ready');if(removed.status==='ready')expect(removed.candidate.decks[0].rooms[0].geometry).toEqual(outer.candidate.decks[0].rooms[0].geometry)
  })
  it.each(['self-cross','hull','void','overlap','furniture','unsafe','hole-outside','missing-ring','budget'])('rejects %s atomically',mode=>{
    let base=setup(),cmd=command(base)
    if(mode==='self-cross')cmd={...cmd,points:[{x:4*U,y:4*U},{x:12*U,y:12*U},{x:12*U,y:4*U},{x:4*U,y:12*U}]}
    if(mode==='hull')cmd=command(base,rect(-U,2*U,10*U,10*U).polygons[0].outer)
    if(mode==='void')base=normalizeEditorDocument({...base,decks:[{...base.decks[0],structuralVoids:[{id:id('shaft'),kind:'shaft',traversable:false,visibleToPlayer:true,geometry:rect(2*U,2*U,U,U)}]}]})
    if(mode==='overlap')base=normalizeEditorDocument({...base,decks:[{...base.decks[0],rooms:[...base.decks[0].rooms,{...base.decks[0].rooms[0],id:id('other'),geometry:{kind:'rect',x:2*U,y:2*U,width:U,height:U}}]}]})
    if(mode==='furniture')cmd=command(base,rect(6*U,6*U,6*U,6*U).polygons[0].outer)
    if(mode==='unsafe')cmd={...cmd,points:[{x:Number.MAX_SAFE_INTEGER+1,y:0},{x:2,y:2},{x:0,y:2}]}
    if(mode==='hole-outside')cmd={...cmd,holeIndex:0,points:rect(14*U,14*U,U,U).polygons[0].outer}
    if(mode==='missing-ring')cmd={...cmd,polygonIndex:20}
    if(mode==='budget')cmd={...cmd,points:Array.from({length:2049},(_,i)=>({x:i,y:i%2}))}
    expect(prepareEditorTransaction(base,{commands:[cmd]})).toMatchObject({status:'rejected',candidate:base})
  })
  it.each(['room','layer','document','pin','ported'])('respects %s protection',mode=>{
    let base=setup();const deck=base.decks[0]
    if(mode==='room'||mode==='document')base={...base,locks:[{id:id('lock'),scope:'geometry',target:mode==='document'?{kind:'document'}:{kind:'entity',deckId:deck.id,entityKind:'room',entityId:id('room')}}]}
    if(mode==='layer')base=normalizeEditorDocument({...base,decks:[{...deck,layers:deck.layers.map(l=>l.role==='rooms'?{...l,locked:true}:l)}]})
    if(mode==='pin')base=normalizeEditorDocument({...base,props:base.props!.map(p=>({...p,locked:true}))})
    if(mode==='ported')base=normalizeEditorDocument({...base,decks:[{...deck,rooms:deck.rooms.map(r=>({...r,geometry:{kind:'polygon',geometry:rect(4*U,4*U,8*U,8*U)},ports:[{id:id('port'),side:'north',offset:.5,mode:'fixed',routeIds:[]}]}))}]})
    expect(prepareEditorTransaction(base,{commands:[command(base)]})).toMatchObject({status:'rejected',candidate:base})
  })
  it.each([false,true])('reroutes an obstructed unrelated corridor or respects its layer lock=%s',locked=>{
    const source=setup(),deck=source.decks[0],layer=deck.layers.find(l=>l.role==='routes')!
    const route={id:id('route'),kind:'corridor',layerId:layer.id,width:U/2,clearance:0,startAnchor:{kind:'free' as const,position:{x:U,y:14*U}},endAnchor:{kind:'free' as const,position:{x:24*U,y:14*U}},linkedRouteIds:[],path:{kind:'orthogonal' as const,points:[{id:id('start'),position:{x:U,y:14*U},locked:false},{id:id('end'),position:{x:24*U,y:14*U},locked:false}],segmentIds:[id('segment')]}}
    const base=normalizeEditorDocument({...source,decks:[{...deck,routes:[route],layers:deck.layers.map(l=>l.id===layer.id?{...l,locked,elements:[{kind:'route',id:route.id}]}:l)}]})
    const result=prepareEditorTransaction(base,{commands:[command(base,rect(2*U,2*U,14*U,14*U).polygons[0].outer)]})
    if(locked)expect(result).toMatchObject({status:'rejected',code:'layer-locked',candidate:base})
    else {expect(result.status,result.status==='rejected'?result.message:undefined).toBe('ready');if(result.status==='ready')expect(result.candidate.decks[0].routes[0].path.points.length).toBeGreaterThan(2)}
  })
  it.each([false,true])('charges both source and target contour scans against route work (complex source=%s)',complexSource=>{
    const source=setup(),deck=source.decks[0],layer=deck.layers.find(l=>l.role==='routes')!
    const ring=Array.from({length:512},(_,i)=>{const edge=Math.floor(i/128),n=i%128*80;return edge===0?{x:2*U+n,y:2*U}:edge===1?{x:12*U,y:2*U+n}:edge===2?{x:12*U-n,y:12*U}:{x:2*U,y:12*U-n}})
    const routes=Array.from({length:500},(_,i)=>({id:id(`r${i}`),kind:'corridor',layerId:layer.id,width:U/2,clearance:0,startAnchor:{kind:'free' as const,position:{x:20*U,y:20*U}},endAnchor:{kind:'free' as const,position:{x:22*U,y:20*U}},linkedRouteIds:[],path:{kind:'orthogonal' as const,points:[{id:id(`r${i}a`),position:{x:20*U,y:20*U},locked:false},{id:id(`r${i}b`),position:{x:22*U,y:20*U},locked:false}],segmentIds:[id(`r${i}s`)]}}))
    const base=normalizeEditorDocument({...source,decks:[{...deck,rooms:complexSource?deck.rooms.map(r=>({...r,geometry:{kind:'polygon',geometry:{polygons:[{outer:ring,holes:[]}]}}})):deck.rooms,routes,layers:deck.layers.map(l=>l.id===layer.id?{...l,elements:routes.map(r=>({kind:'route',id:r.id}))}:l)}]})
    expect(prepareEditorTransaction(base,{commands:[command(base,complexSource?rect(4*U,4*U,8*U,8*U).polygons[0].outer:ring)]})).toMatchObject({status:'rejected',code:'invalid-geometry',candidate:base})
  })
})
