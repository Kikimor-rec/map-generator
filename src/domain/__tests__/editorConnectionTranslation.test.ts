import { describe, expect, it } from 'vitest'
import { createMapDocumentV2, stableId as id, type Route, type RouteAnchor } from '../mapDocumentV2'
import { normalizeEditorDocument } from '../editorDocument'
import { rectangleHullGeometry } from '../editorHullGeometry'
import { prepareEditorTransaction, type EditorCommand } from '../editorCommands'
import { createBlankCanonicalDocument } from '../../store/editorDocumentController'
import { createEditorStore } from '../../store/editorStore'
import { serializeEditorProject, parseEditorProjectJson } from '../../persistence/editorProjectPersistence'
import { createDirectRerouteFixture } from '../../testing/canonicalRoutingFixtures'

const U = 1024
function fixture() {
  const source = createBlankCanonicalDocument('connection-move'), deck = source.decks[0]
  const layerId = deck.layers.find(layer => layer.role === 'routes')!.id
  const free = (x:number,y:number):RouteAnchor => ({kind:'free',position:{x:x*U,y:y*U}})
  const route = (name:string,positions:number[][],startAnchor:RouteAnchor,endAnchor:RouteAnchor):Route => ({
    id:id(name),kind:'corridor',width:U/2,clearance:0,layerId,startAnchor,endAnchor,linkedRouteIds:[],
    path:{kind:'orthogonal',points:positions.map(([x,y],index)=>({id:id(`${name}-p${index}`),position:{x:x*U,y:y*U},locked:false})),segmentIds:positions.slice(1).map((_,index)=>id(`${name}-s${index}`))},
  })
  const routes = [route('source',[[4,18],[16,18]],free(4,18),free(16,18)),
    route('branch',[[10,18],[10,26]],{kind:'corridorPoint',corridorId:id('source'),segmentId:id('source-s0'),offset:.5},free(10,26)),
    route('attached',[[20,18],[20,7],[26,7]],{kind:'junction',junctionId:id('hub')},{kind:'roomPort',roomId:id('right'),portId:id('right-port')})]
  return normalizeEditorDocument(createMapDocumentV2({...source,decks:[{...deck,rooms:[
    {id:id('left'),name:'Lab',type:'lab',ports:[],geometry:{kind:'rect',x:4*U,y:4*U,width:6*U,height:6*U}},
    {id:id('right'),name:'Crew',type:'crew_quarters',ports:[{id:id('right-port'),side:'west',offset:.5,mode:'fixed',routeIds:[id('attached')]}],geometry:{kind:'rect',x:26*U,y:4*U,width:6*U,height:6*U}}],routes:routes.map((value,index)=>index===0?{...value,linkedRouteIds:[id('branch')]}:index===1?{...value,linkedRouteIds:[id('source')]}:value),
    junctions:[{id:id('hub'),kind:'hub',position:{x:20*U,y:18*U},routeIds:[id('attached')]}],
    layers:deck.layers.map(layer=>({...layer,elements:layer.role==='routes'?routes.map(value=>({kind:'route' as const,id:value.id})):layer.elements}))}]}))
}
function move(connections:Extract<EditorCommand,{type:'MoveObjects'}>['connections'],delta={x:0,y:-4*U},roomIds:ReturnType<typeof id>[]=[]):EditorCommand {
  return {type:'MoveObjects',deckId:fixture().decks[0].id,roomIds,annotationIds:[],connections,delta}
}
function ready(base:ReturnType<typeof fixture>,command:EditorCommand) {
  const result=prepareEditorTransaction(base,{commands:[command]})
  expect(result.status,result.status==='rejected'?result.message:undefined).toBe('ready')
  if(result.status!=='ready')throw new Error('Expected ready transaction')
  return result.candidate
}
describe('connection translation',()=>{
  it('displaces a straight corridor core while both room ports remain fixed',()=>{
    const base=normalizeEditorDocument(createDirectRerouteFixture()),deck=base.decks[0],route=deck.routes[0]
    const next=ready(base,{type:'MoveObjects',deckId:deck.id,roomIds:[],annotationIds:[],connections:[{kind:'route',id:route.id}],delta:{x:0,y:U}})
    const moved=next.decks[0].routes[0]
    expect(moved.startAnchor).toEqual(route.startAnchor);expect(moved.endAnchor).toEqual(route.endAnchor)
    expect(moved.path.points[0].position).toEqual(route.path.points[0].position)
    expect(moved.path.points.at(-1)!.position).toEqual(route.path.points.at(-1)!.position)
    expect(moved.path.points.slice(1,-1).some(point=>point.position.y===route.path.points[0].position.y+U)).toBe(true)
    expect(moved.path.points.every(point=>!point.locked)).toBe(true)
    expect(next.decks[0].rooms).toEqual(deck.rooms)
  })
  it.each([512,2048,3072])('moves transitive corridorPoint attachments by %s without detaching their types',deltaY=>{
    const base=normalizeEditorDocument(createDirectRerouteFixture({corridorPointTopology:'transitive'})),deck=base.decks[0]
    const next=ready(base,{type:'MoveObjects',deckId:deck.id,roomIds:[],annotationIds:[],connections:[{kind:'route',id:id('route-direct')}],delta:{x:0,y:deltaY}})
    if(deltaY===3072)expect(next.decks[0].routes.find(value=>value.id==='route-topology-leaf')!.path.points[0].position).toEqual({x:4096,y:4608})
    for(const route of next.decks[0].routes.filter(value=>value.startAnchor.kind==='corridorPoint')) {
      expect(route.startAnchor.kind).toBe('corridorPoint')
      if(route.startAnchor.kind!=='corridorPoint')continue
      const anchor=route.startAnchor,parent=next.decks[0].routes.find(value=>value.id===anchor.corridorId)!,index=parent.path.segmentIds.indexOf(anchor.segmentId)
      const a=parent.path.points[index].position,b=parent.path.points[index+1].position
      expect(route.path.points[0].position).toEqual({x:Math.round(a.x+(b.x-a.x)*anchor.offset),y:Math.round(a.y+(b.y-a.y)*anchor.offset)})
    }
  })
  it('propagates rebuilt interior terminals to shared-endpoint followers and their locks',()=>{
    const base=normalizeEditorDocument(createDirectRerouteFixture({corridorPointTopology:'transitive'})),deck=base.decks[0]
    const leaf=deck.routes.find(route=>route.id==='route-topology-leaf')!
    const follower:Route={...leaf,id:id('route-topology-follower'),startAnchor:{kind:'corridorPoint',corridorId:leaf.id,segmentId:leaf.path.segmentIds[0],offset:0},endAnchor:{kind:'free',position:{x:4096,y:5120}},linkedRouteIds:[leaf.id],path:{kind:'orthogonal',points:[{id:id('follower-start'),position:leaf.path.points[0].position,locked:false},{id:id('follower-end'),position:{x:4096,y:5120},locked:false}],segmentIds:[id('follower-segment')]}}
    const document=normalizeEditorDocument({...base,decks:[{...deck,routes:[...deck.routes.map(route=>route.id===leaf.id?{...route,linkedRouteIds:[...route.linkedRouteIds,follower.id]}:route),follower],layers:deck.layers.map(layer=>layer.id===follower.layerId?{...layer,elements:[...layer.elements,{kind:'route' as const,id:follower.id}]}:layer)}]})
    const command:EditorCommand={type:'MoveObjects',deckId:deck.id,roomIds:[],annotationIds:[],connections:[{kind:'route',id:id('route-direct')}],delta:{x:0,y:3072}}
    const next=ready(document,command),moved=next.decks[0].routes.find(route=>route.id===follower.id)!
    expect(moved.path.points[0].position).toEqual({x:4096,y:4608});expect(moved.startAnchor).toMatchObject({kind:'corridorPoint',offset:0})
    const locked=normalizeEditorDocument({...document,decks:[{...document.decks[0],routes:document.decks[0].routes.map(route=>route.id===follower.id?{...route,path:{...route.path,points:route.path.points.map((point,index)=>({...point,locked:index===0}))}}:route)}]})
    expect(prepareEditorTransaction(locked,{commands:[command]})).toMatchObject({status:'rejected',code:'path-point-locked',candidate:locked})
  })
  it.each(['follower','z-follower'])('propagates an interior-fed endpoint route cycle regardless of ID %s',name=>{
    const base=normalizeEditorDocument(createDirectRerouteFixture({corridorPointTopology:'transitive'})),deck=base.decks[0],leaf=deck.routes.find(route=>route.id==='route-topology-leaf')!
    const follower:Route={...leaf,id:id(name),startAnchor:{kind:'free',position:{x:5120,y:3584}},endAnchor:{kind:'corridorPoint',corridorId:leaf.id,segmentId:leaf.path.segmentIds[0],offset:0},linkedRouteIds:[leaf.id],path:{kind:'orthogonal',points:[[5120,3584],[5632,3584],[5632,4096],[4096,4096],[4096,3584]].map(([x,y],index)=>({id:id(`${name}-p${index}`),position:{x,y},locked:false})),segmentIds:[0,1,2,3].map(index=>id(`${name}-s${index}`))}}
    const document=normalizeEditorDocument({...base,decks:[{...deck,routes:[...deck.routes.map(route=>route.id===leaf.id?{...route,endAnchor:{kind:'corridorPoint' as const,corridorId:follower.id,segmentId:follower.path.segmentIds[0],offset:0},linkedRouteIds:[...route.linkedRouteIds,follower.id]}:route),follower],layers:deck.layers.map(layer=>layer.id===follower.layerId?{...layer,elements:[...layer.elements,{kind:'route' as const,id:follower.id}]}:layer)}]})
    const next=ready(document,{type:'MoveObjects',deckId:deck.id,roomIds:[],annotationIds:[],connections:[{kind:'route',id:id('route-direct')}],delta:{x:0,y:3072}})
    const a=next.decks[0].routes.find(route=>route.id===leaf.id)!,b=next.decks[0].routes.find(route=>route.id===follower.id)!
    expect(a.path.points[0].position).toEqual({x:4096,y:4608});expect(b.path.points.at(-1)!.position).toEqual(a.path.points[0].position)
    expect(a.path.points.at(-1)!.position).toEqual(b.path.points[0].position);expect(b.endAnchor).toMatchObject({kind:'corridorPoint',offset:0})
  })
  it.each([['a','z'],['z','a']])('moves an endpoint cycle from explicit intent regardless of IDs %s/%s',(firstId,secondId)=>{
    const base=fixture(),deck=base.decks[0],template=deck.routes[0]
    const a:Route={...template,id:id(firstId),startAnchor:{kind:'corridorPoint',corridorId:id(secondId),segmentId:id(`${secondId}-segment`),offset:0},endAnchor:{kind:'free',position:{x:6*U,y:18*U}},linkedRouteIds:[id(secondId)],path:{kind:'orthogonal',points:[{id:id(`${firstId}-start`),position:{x:4*U,y:18*U},locked:false},{id:id(`${firstId}-end`),position:{x:6*U,y:18*U},locked:false}],segmentIds:[id(`${firstId}-segment`)]}}
    const b:Route={...template,id:id(secondId),startAnchor:{kind:'corridorPoint',corridorId:id(firstId),segmentId:id(`${firstId}-segment`),offset:0},endAnchor:{kind:'free',position:{x:4*U,y:24*U}},linkedRouteIds:[id(firstId)],path:{kind:'orthogonal',points:[{id:id(`${secondId}-start`),position:{x:4*U,y:18*U},locked:false},{id:id(`${secondId}-end`),position:{x:4*U,y:24*U},locked:false}],segmentIds:[id(`${secondId}-segment`)]}}
    const cycle=normalizeEditorDocument({...base,decks:[{...deck,rooms:[],junctions:[],routes:[a,b],layers:deck.layers.map(layer=>({...layer,elements:layer.role==='routes'?[{kind:'route' as const,id:a.id},{kind:'route' as const,id:b.id}]:[]}))}]})
    const next=ready(cycle,move([{kind:'route',id:a.id}],{x:0,y:512}))
    expect(next.decks[0].routes.map(route=>route.path.points[0].position)).toEqual([{x:4*U,y:18*U+512},{x:4*U,y:18*U+512}])
  })
  it('does not double translate a selected junction and its route',()=>{
    const base=fixture(),next=ready(base,move([{kind:'junction',id:id('hub')},{kind:'route',id:id('attached')}]))
    expect(next.decks[0].junctions[0].position).toEqual({x:20*U,y:14*U})
    expect(next.decks[0].routes[2].path.points[0].position).toEqual({x:20*U,y:14*U})
    expect(next.decks[0].routes[2].path.points.some(point=>point.position.x===20*U&&point.position.y===3*U)).toBe(true)
  })
  it('translates a rigid interior attachment cycle together and rejects a deforming cycle atomically',()=>{
    const base=fixture(),deck=base.decks[0],template=deck.routes[0]
    const make=(name:string,points:number[][],startAnchor:RouteAnchor,end:ReturnType<typeof id>):Route=>({...template,id:id(name),startAnchor,endAnchor:{kind:'free',position:{x:points.at(-1)![0],y:points.at(-1)![1]}},linkedRouteIds:[end],path:{kind:'orthogonal',points:points.map(([x,y],index)=>({id:id(`${name}-p${index}`),position:{x,y},locked:false})),segmentIds:points.slice(1).map((_,index)=>id(`${name}-s${index}`))}})
    const a=make('a',[[4096,3072],[6144,3072],[6144,5120]],{kind:'corridorPoint',corridorId:id('b'),segmentId:id('b-s2'),offset:1/3},id('b'))
    const b=make('b',[[5120,3072],[5120,2560],[4096,2560],[4096,4096]],{kind:'corridorPoint',corridorId:id('a'),segmentId:id('a-s0'),offset:.5},id('a'))
    const cycle=normalizeEditorDocument({...base,decks:[{...deck,rooms:[],junctions:[],routes:[a,b],layers:deck.layers.map(layer=>({...layer,elements:layer.role==='routes'?[{kind:'route' as const,id:a.id},{kind:'route' as const,id:b.id}]:[]}))}]})
    const next=ready(cycle,move([{kind:'route',id:a.id},{kind:'route',id:b.id}],{x:0,y:512}))
    for(let index=0;index<2;index++) {
      expect(next.decks[0].routes[index].path.points.map(point=>point.position)).toEqual(cycle.decks[0].routes[index].path.points.map(point=>({x:point.position.x,y:point.position.y+512})))
      expect(next.decks[0].routes[index].path.segmentIds).toEqual(cycle.decks[0].routes[index].path.segmentIds)
      expect(next.decks[0].routes[index].startAnchor).toEqual(cycle.decks[0].routes[index].startAnchor)
    }
    expect(prepareEditorTransaction(cycle,{commands:[move([{kind:'route',id:a.id}],{x:0,y:512})]})).toMatchObject({status:'rejected',candidate:cycle})
  })
  it('respects connection locks when rebuilding requires a corridorPoint segment remap',()=>{
    const source=normalizeEditorDocument(createDirectRerouteFixture({corridorPointTopology:'outgoing'})),deck=source.decks[0]
    const base=normalizeEditorDocument({...source,locks:[{id:id('connections-lock'),scope:'connections',target:{kind:'entity',deckId:deck.id,entityKind:'route',entityId:id('route-direct')}}]})
    expect(prepareEditorTransaction(base,{commands:[{type:'MoveObjects',deckId:deck.id,roomIds:[],annotationIds:[],connections:[{kind:'route',id:id('route-direct')}],delta:{x:0,y:512}}]})).toMatchObject({status:'rejected',candidate:base})
  })
  it('translates a free corridor exactly with IDs and follows an unselected branch',()=>{
    const base=fixture(),next=ready(base,move([{kind:'route',id:id('source')}]))
    const source=next.decks[0].routes[0],branch=next.decks[0].routes[1]
    expect(source.path.points.map(point=>point.position)).toEqual([{x:4*U,y:14*U},{x:16*U,y:14*U}])
    expect(source.path.points.map(point=>point.id)).toEqual(base.decks[0].routes[0].path.points.map(point=>point.id))
    expect(source.path.segmentIds).toEqual(base.decks[0].routes[0].path.segmentIds)
    expect(source.startAnchor).toEqual({kind:'free',position:{x:4*U,y:14*U}})
    expect(branch.path.points[0].position).toEqual({x:10*U,y:14*U})
    expect(branch.startAnchor).toEqual(base.decks[0].routes[1].startAnchor)
    expect(next.decks[0].routes[2]).toEqual(base.decks[0].routes[2])
  })
  it('moves a junction and stretches connected paths while preserving room ports',()=>{
    const base=fixture(),next=ready(base,move([{kind:'junction',id:id('hub')}]))
    expect(next.decks[0].junctions[0].position).toEqual({x:20*U,y:14*U})
    expect(next.decks[0].routes[2].path.points[0].position).toEqual({x:20*U,y:14*U})
    expect(next.decks[0].routes[2].path.points.at(-1)!.position).toEqual({x:26*U,y:7*U})
    expect(next.decks[0].rooms).toEqual(base.decks[0].rooms)
    expect(next.decks[0].junctions[0].routeIds).toEqual(base.decks[0].junctions[0].routeIds)
  })
  it('moves mixed rooms and independent paths together with one exact history/file cycle',()=>{
    const base=fixture(),store=createEditorStore(),before=serializeEditorProject(base)
    store.getState().loadDocumentBaseline(base)
    const result=store.getState().executeTransaction({commands:[move([{kind:'route',id:id('source')}],{x:4*U,y:0},[id('left')])]})
    expect(result.status,result.status==='rejected'?result.message:undefined).toBe('ready')
    const after=serializeEditorProject(store.getState().document!)
    expect(store.getState().history).toHaveLength(1);expect(parseEditorProjectJson(after).ok).toBe(true)
    store.getState().undo();expect(serializeEditorProject(store.getState().document!)).toBe(before)
    store.getState().redo();expect(serializeEditorProject(store.getState().document!)).toBe(after)
  })
  it('rejects locks, locked path points, solid voids, envelope crossings and overflow without mutation',()=>{
    const source=fixture(),deck=source.decks[0]
    const locked=normalizeEditorDocument({...source,locks:[{id:id('lock'),scope:'geometry',target:{kind:'entity',deckId:deck.id,entityKind:'route',entityId:id('branch')}}]})
    const pinned=normalizeEditorDocument({...source,decks:[{...deck,routes:deck.routes.map(route=>route.id==='source'?{...route,path:{...route.path,points:route.path.points.map((point,index)=>({...point,locked:index===0}))}}:route)}]})
    const voided=normalizeEditorDocument({...source,decks:[{...deck,structuralVoids:[{id:id('shaft'),kind:'shaft',traversable:false,visibleToPlayer:true,geometry:rectangleHullGeometry(9*U,13*U,2*U,2*U)}]}]})
    for(const base of [locked,pinned,voided])expect(prepareEditorTransaction(base,{commands:[move([{kind:'route',id:id('source')}])]})).toMatchObject({status:'rejected',candidate:base})
    for(const delta of [{x:0,y:-30*U},{x:Number.MAX_SAFE_INTEGER,y:0}])expect(prepareEditorTransaction(source,{commands:[move([{kind:'route',id:id('source')}],delta)]})).toMatchObject({status:'rejected',candidate:source})
  })
  it.each(['document','deck','layer','route-direct'] as const)('respects %s geometry locks on attached translation',target=>{
    const base=normalizeEditorDocument(createDirectRerouteFixture({mutationLockTarget:target,mutationLockScope:'geometry'}))
    expect(prepareEditorTransaction(base,{commands:[{type:'MoveObjects',deckId:base.decks[0].id,roomIds:[],annotationIds:[],connections:[{kind:'route',id:id('route-direct')}],delta:{x:0,y:512}}]})).toMatchObject({status:'rejected',candidate:base})
  })
  it('rejects fixed interior path points on a selected corridor',()=>{
    const base=normalizeEditorDocument(createDirectRerouteFixture({internalLockedPoint:true}))
    expect(prepareEditorTransaction(base,{commands:[{type:'MoveObjects',deckId:base.decks[0].id,roomIds:[],annotationIds:[],connections:[{kind:'route',id:id('route-direct')}],delta:{x:0,y:512}}]})).toMatchObject({status:'rejected',code:'path-point-locked',candidate:base})
  })
})
