import { reconnectRouteEndpointToRoom } from '../../ui/canvas/routeEndpointEditing'
import {describe,expect,it} from 'vitest'
import {createBlankCanonicalDocument} from '../../store/editorDocumentController'
import {createEditorStore} from '../../store/editorStore'
import {prepareEditorTransaction,type EditorCommand} from '../editorCommands'
import {normalizeEditorDocument,type EditorDocument} from '../editorDocument'
import {getRoomPortPosition,stableId as id,type PolygonRoomGeometry,type Room,type RoomPort} from '../mapDocumentV2'
import {polygonRoomWall,roomWalls,roomPortWall} from '../roomPortGeometry'
import {rectangleHullGeometry as rect} from '../editorHullGeometry'
import {migrateMapDocumentV2ToV3} from '../mapDocumentMigration'
import {captureEditorPreset} from '../editorPresets'
import {parseEditorPresetJson,serializeEditorPreset} from '../../persistence/editorPresetPersistence'
import {parseEditorProjectJson,serializeEditorProject} from '../../persistence/editorProjectPersistence'
import {parseMapDocumentV2,serializeMapDocumentV2} from '../../persistence/mapDocumentV2Persistence'
import {projectCanonicalDocumentForCanvas} from '../../ui/canvas/canonicalCanvasProjection'
import {buildCanonicalScene} from '../../ui/export/canonicalScene'
import {nearestCanonicalDoorWall} from '../../ui/canvas/canonicalDoorEditing'
import {createRouteSegmentTraversabilityPredicate,createCanonicalRoutingGeometryCache} from '../canonicalRouteRouter'

const U=1024, point=(x:number,y:number)=>({x:x*U,y:y*U})
const polygon=(points:readonly {x:number;y:number}[]):PolygonRoomGeometry=>({kind:'polygon',geometry:{polygons:[{outer:points,holes:[]}]}})
function run(base:EditorDocument,command:EditorCommand):EditorDocument {
  const result=prepareEditorTransaction(base,{commands:[command]})
  if(result.status!=='ready')throw new Error(result.status==='rejected'?`${result.code}: ${result.message}`:'Unexpected no-op')
  return result.candidate
}
function connected() {
  let base:EditorDocument=createBlankCanonicalDocument('walls');const deckId=base.decks[0].id
  for(const [roomId,x] of [['a',4],['b',22]] as const)base=run(base,{type:'CreateRoom',deckId,roomId:id(roomId),geometry:{kind:'rect',x:x*U,y:4*U,width:8*U,height:8*U},name:roomId,roomType:'generic'})
  base=run(base,{type:'CreateRoute',deckId,routeId:id('route'),startRoomId:id('a'),endRoomId:id('b'),width:U})
  base=run(base,{type:'CreateDoor',deckId,doorId:id('door'),roomId:id('a'),side:'east',offset:.5,semantic:'standard'})
  return run(base,{type:'AttachRouteEndpoint',deckId,routeId:id('route'),endpoint:'start',anchor:{kind:'door',roomId:id('a'),doorId:id('door')}})
}
function shape(base:EditorDocument,points=rect(4*U,3*U,8*U,9*U).polygons[0].outer):EditorCommand {
  return {type:'UpdateRoomOutline',deckId:base.decks[0].id,roomId:id('a'),polygonIndex:0,points}
}
function converted() {return run(connected(),shape(connected()))}
function port(geometry:PolygonRoomGeometry,edgeIndex:number,offset=.5):RoomPort {
  const boundary={polygonIndex:0,edgeIndex},side=polygonRoomWall(geometry,boundary).side
  return {id:id('p'),side,offset,boundary,mode:'fixed',routeIds:[]}
}
describe('polygon boundary ports',()=>{
  it.each([false,true])('derives outward normals and positions independently of winding reverse=%s',reverse=>{
    const outer=rect(4*U,4*U,8*U,8*U).polygons[0].outer
    const geometry=polygon(reverse?[...outer].reverse():outer)
    expect(roomWalls(geometry).map(w=>w.side).sort()).toEqual(['east','north','south','west'])
    for(const wall of roomWalls(geometry)) {
      const p=port(geometry,wall.boundary!.edgeIndex)
      const position=getRoomPortPosition(geometry,p)
      expect(position).toEqual({x:(wall.a.x+wall.b.x)/2,y:(wall.a.y+wall.b.y)/2})
    }
  })
  it.each([false,true])('courtyard normals point into empty space reverse=%s',reverse=>{
    const outer=rect(2*U,2*U,16*U,16*U).polygons[0].outer,hole=rect(6*U,6*U,8*U,8*U).polygons[0].outer
    const geometry:PolygonRoomGeometry={kind:'polygon',geometry:{polygons:[{outer,holes:[reverse?[...hole].reverse():hole]}]}}
    const wall=roomWalls(geometry).find(w=>w.boundary?.holeIndex===0&&w.a.y===6*U&&w.b.y===6*U)!
    expect(wall.side).toBe('south')
    expect(getRoomPortPosition(geometry,{id:id('hole-port'),side:wall.side,offset:.5,boundary:wall.boundary,mode:'fixed',routeIds:[]})).toEqual(point(10,6))
  })
  it.each(['missing','wrong-index','wrong-side','corner','diagonal'] as const)('rejects %s wall placement',mode=>{
    const geometry=mode==='diagonal'?polygon([point(4,4),point(12,6),point(12,12),point(4,12)]):polygon(rect(4*U,4*U,8*U,8*U).polygons[0].outer)
    const p:RoomPort={id:id('p'),side:mode==='wrong-side'?'south':'north',offset:mode==='corner'?0:.5,mode:'fixed',routeIds:[],...(mode==='missing'?{}:{boundary:{polygonIndex:0,edgeIndex:mode==='wrong-index'?99:0}})}
    expect(()=>getRoomPortPosition(geometry,p)).toThrow()
  })
  it('converts connected rectangles, preserves exact unmoved door and validates route endpoints',()=>{
    const base=connected(),next=run(base,shape(base)),room=next.decks[0].rooms[0],p=room.ports.find(p=>p.doorId)!
    expect(p.boundary).toEqual({polygonIndex:0,edgeIndex:1})
    expect(getRoomPortPosition(room.geometry,p)).toEqual(point(12,8))
    const saved=JSON.parse(serializeEditorProject(next));saved.map.decks[0].routes[0].path.points[0].position.x+=1
    expect(parseEditorProjectJson(JSON.stringify(saved)).ok).toBe(false)
  })
  it('moves a door-bearing wall and rebuilds its approach; history restores exact bytes',()=>{
    const base=converted(),store=createEditorStore();store.getState().loadDocumentBaseline(base)
    const before=serializeEditorProject(base),result=store.getState().executeTransaction({commands:[shape(base,rect(4*U,3*U,10*U,9*U).polygons[0].outer)]})
    expect(result.status,result.status==='rejected'?result.message:undefined).toBe('ready')
    const next=store.getState().document!,room=next.decks[0].rooms[0],p=room.ports.find(p=>p.doorId)!,position=getRoomPortPosition(room.geometry,p)
    expect(position.x).toBe(14*U);expect(next.decks[0].routes[0].path.points[0].position).toEqual(position)
    const after=serializeEditorProject(next);store.getState().undo();expect(serializeEditorProject(store.getState().document!)).toBe(before)
    store.getState().redo();expect(serializeEditorProject(store.getState().document!)).toBe(after)
  })
  it('remaps south/west offsets when the rectangle edge order reverses',()=>{
    let base:EditorDocument=createBlankCanonicalDocument('reverse');const deckId=base.decks[0].id
    base=run(base,{type:'CreateRoom',deckId,roomId:id('a'),geometry:{kind:'rect',x:4*U,y:4*U,width:8*U,height:8*U},name:'a',roomType:'generic'})
    for(const side of ['south','west'] as const)base=run(base,{type:'CreateDoor',deckId,doorId:id(side),roomId:id('a'),side,offset:.25,semantic:'standard'})
    const before=base.decks[0].rooms[0].ports.map(p=>getRoomPortPosition(base.decks[0].rooms[0].geometry,p))
    const next=run(base,shape(base));const room=next.decks[0].rooms[0]
    expect(room.ports.map(p=>getRoomPortPosition(room.geometry,p))).toEqual(before)
  })
  it('splits an unrelated wall and remaps edge indices without moving the door',()=>{
    const base=converted(),geometry=base.decks[0].rooms[0].geometry as PolygonRoomGeometry,ring=geometry.geometry.polygons[0].outer
    const next=run(base,shape(base,[ring[0],point(8,3),...ring.slice(1)])),room=next.decks[0].rooms[0]
    expect(room.ports.find(p=>p.doorId)!.boundary?.edgeIndex).toBe(2)
    expect(getRoomPortPosition(room.geometry,room.ports.find(p=>p.doorId)!)).toEqual(point(12,8))
  })
  it.each(['removed-wall','door-corner','port-lock','door-lock','room-connection-lock','route-connection-lock'] as const)('rejects %s atomically',mode=>{
    let base=converted(),points=rect(4*U,3*U,10*U,9*U).polygons[0].outer
    if(mode==='removed-wall')points=[point(4,3),point(4,12),point(12,12)]
    if(mode==='door-corner')points=[point(4,3),point(12,3),point(12,8),point(12,12),point(4,12)]
    if(mode.endsWith('lock'))base=normalizeEditorDocument({...base,locks:[{id:id('lock'),scope:mode.includes('connection-lock')?'connections':'geometry',target:{kind:'entity',deckId:base.decks[0].id,entityKind:mode==='route-connection-lock'?'route':mode==='room-connection-lock'?'room':mode==='port-lock'?'port':'door',entityId:mode==='route-connection-lock'?id('route'):mode==='room-connection-lock'?id('a'):mode==='port-lock'?base.decks[0].rooms[0].ports.find(p=>p.doorId)!.id:id('door')}}]})
    expect(prepareEditorTransaction(base,{commands:[shape(base,points)]})).toMatchObject({status:'rejected',candidate:base})
  })
  it('strict v5 round-trips, keeps raw/old readers strict, and rejects lossy V3 migration',()=>{
    const base=converted(),text=serializeEditorProject(base),saved=JSON.parse(text)
    expect(saved.schemaVersion).toBe(5);expect(parseMapDocumentV2(saved.map).ok).toBe(false)
    expect(()=>serializeMapDocumentV2(base)).toThrow();expect(()=>migrateMapDocumentV2ToV3(base)).toThrow(/polygon wall/)
    const opened=parseEditorProjectJson(text);expect(opened.ok).toBe(true)
    if(opened.ok)expect(serializeEditorProject(opened.document)).toBe(text)
    for(const mutate of [(s:any)=>{s.schemaVersion=4},(s:any)=>{s.map.decks[0].rooms[0].ports[0].boundary.extra=true},(s:any)=>{s.map.decks[0].rooms[0].ports[0].boundary.edgeIndex=-1}]) {
      const value=JSON.parse(text);mutate(value);expect(parseEditorProjectJson(JSON.stringify(value)).ok).toBe(false)
    }
    const legacy=createBlankCanonicalDocument('legacy');expect(serializeEditorProject(legacy)).toBe(serializeMapDocumentV2(legacy))
  })
  it('moves and duplicates polygon door rooms while keeping wall identities and file/preset cycles',()=>{
    const base=converted(),deckId=base.decks[0].id,moved=run(base,{type:'MoveRoom',deckId,roomId:id('a'),delta:point(0,5)})
    const room=moved.decks[0].rooms[0],p=room.ports.find(p=>p.doorId)!
    expect(getRoomPortPosition(room.geometry,p)).toEqual(point(12,13))
    const duplicate=run(base,{type:'DuplicateObjects',deckId,entities:[{kind:'room',id:id('a')}],idPrefix:id('copy'),delta:point(0,12)})
    expect(duplicate.decks[0].rooms).toHaveLength(3)
    expect(duplicate.decks[0].rooms[2].ports.some(p=>p.boundary)).toBe(true)
    const preset=captureEditorPreset(base,deckId,[{kind:'room',id:id('a')}],id('preset'),'Engineering')
    const opened=parseEditorPresetJson(serializeEditorPreset(preset));expect(serializeEditorPreset(opened)).toBe(serializeEditorPreset(preset))
  })
  it('canvas and shared scene project the actual door wall, and pointer picking follows the concave contour',()=>{
    const base=converted(),project=projectCanonicalDocumentForCanvas(base)
    expect(project.decks[0].rooms[0].doors[0].position).toEqual({x:12*40,y:8*40})
    const scene=buildCanonicalScene(base);expect(scene.primitives.find(p=>p.style.role==='door')).toMatchObject({kind:'line',start:{x:12*40,y:8*40-12},end:{x:12*40,y:8*40+12}})
    const room:Room={...base.decks[0].rooms[0],ports:[],geometry:polygon([point(4,4),point(12,4),point(12,8),point(8,8),point(8,12),point(4,12)])}
    const picked=nearestCanonicalDoorWall(room,point(8,10),U/2)
    expect(picked).toMatchObject({side:'east',boundary:{polygonIndex:0,edgeIndex:3},offset:.5})
    expect(nearestCanonicalDoorWall(room,point(12,10),U/2)).toBeNull()
  })
  it('creates/repositions courtyard doors and rejects a chair blocking the real inward approach',()=>{
    let base:EditorDocument=createBlankCanonicalDocument('courtyard');const deckId=base.decks[0].id
    const geometry:PolygonRoomGeometry={kind:'polygon',geometry:{polygons:[{outer:rect(4*U,4*U,16*U,16*U).polygons[0].outer,holes:[rect(8*U,8*U,8*U,8*U).polygons[0].outer]}]}}
    base=run(base,{type:'CreateRoom',deckId,roomId:id('a'),geometry:{kind:'rect',x:4*U,y:4*U,width:16*U,height:16*U},name:'Courtyard',roomType:'generic'})
    base=run(base,{type:'UpdateRoomOutline',deckId,roomId:id('a'),polygonIndex:0,holeIndex:0,points:geometry.geometry.polygons[0].holes![0]})
    const wall=roomWalls(geometry).find(w=>w.boundary?.holeIndex===0&&w.side==='south')!
    base=run(base,{type:'CreateDoor',deckId,roomId:id('a'),doorId:id('door'),side:wall.side,boundary:wall.boundary,offset:.5,semantic:'standard'})
    const next=run(base,{type:'UpdateDoor',deckId,doorId:id('door'),side:wall.side,boundary:wall.boundary,offset:.25,semantic:'secure'})
    const room=next.decks[0].rooms[0],p=room.ports[0];expect(getRoomPortPosition(room.geometry,p)).toEqual(point(10,8))
    expect(prepareEditorTransaction(next,{commands:[{type:'UpdateDoor',deckId,doorId:id('door'),side:wall.side,boundary:wall.boundary,offset:.25,semantic:'secure'}]}).status).toBe('noop')
    expect(parseEditorProjectJson(serializeEditorProject(next)).ok).toBe(true)
    const blocked=prepareEditorTransaction(next,{commands:[{type:'CreateProp',deckId,prop:{id:id('chair'),templateId:'chair',name:'Chair',roomId:id('a'),position:point(6,3.5),width:U/2,height:U/2,rotation:0,visibility:'player'}}]})
    expect(blocked).toMatchObject({status:'rejected',candidate:next,message:expect.stringMatching(/blocks door .* approach/)})
  })
  it('creates a corridor to a shaped room using a real wall, with no bounding-box port',()=>{
    const base=converted(),deckId=base.decks[0].id
    const next=run(base,{type:'CreateRoute',deckId,routeId:id('new-route'),startRoomId:id('b'),endRoomId:id('a'),width:U/2})
    const route=next.decks[0].routes.find(r=>r.id===id('new-route'))!,room=next.decks[0].rooms[0]
    expect(route.endAnchor.kind).toBe('roomPort')
    if(route.endAnchor.kind==='roomPort')expect(room.ports.find(p=>p.id===route.endAnchor.portId)?.boundary).toBeDefined()
  })
  it('reconnects a route through an explicitly selected polygon wall atomically',()=>{
    const base=converted(),deck=base.decks[0],wall=roomWalls(deck.rooms[0].geometry).find(w=>w.side==='east')!
    const transaction=reconnectRouteEndpointToRoom(deck,deck.routes[0],'start',id('a'),wall.side,id('new-door'),wall.boundary)
    const result=prepareEditorTransaction(base,transaction)
    expect(result.status,result.status==='rejected'?result.message:undefined).toBe('ready')
    if(result.status==='ready') {
      const room=result.candidate.decks[0].rooms[0],p=room.ports.find(p=>p.doorId===id('new-door'))!
      expect(p.boundary).toEqual(wall.boundary)
      expect(result.candidate.decks[0].routes[0].path.points[0].position).toEqual(getRoomPortPosition(room.geometry,p))
    }
  })
  it('rejects a file that would renumber a boundary through duplicate vertices',()=>{
    const saved=JSON.parse(serializeEditorProject(converted()))
    const outer=saved.map.decks[0].rooms[0].geometry.geometry.polygons[0].outer
    outer.splice(0,0,outer[0]);expect(parseEditorProjectJson(JSON.stringify(saved)).ok).toBe(false)
  })
  it('allows a polygon opening, but does not tunnel through a second concave arm',()=>{
    const base=converted(),deck=base.decks[0],geometry=polygon([point(4,4),point(12,4),point(12,14),point(4,14),point(4,11),point(9,11),point(9,7),point(4,7)])
    const room:Room={...deck.rooms[0],geometry,ports:[]},wall=roomWalls(geometry).find(w=>w.a.y===11*U&&w.b.y===11*U)!
    const p:RoomPort={id:id('p'),side:wall.side,boundary:wall.boundary,offset:.5,mode:'fixed',routeIds:[]},terminal=getRoomPortPosition(geometry,p)
    const fakeDeck={...deck,rooms:[room]},cache=createCanonicalRoutingGeometryCache(),route={...deck.routes[0],width:U/2}
    const predicate=createRouteSegmentTraversabilityPredicate({geometry:cache.get('fixture',fakeDeck),route,deckRoutes:[],deckLayers:deck.layers,portal:{roomId:room.id,terminal,wallSide:p.side,wall:roomPortWall(geometry,p)}})
    expect(predicate(terminal,{x:terminal.x,y:10*U})).toBe(true)
    expect(predicate(terminal,{x:terminal.x,y:5*U})).toBe(false)
  })
})
