import {describe,expect,it} from 'vitest'
import {createBlankCanonicalDocument} from '../../store/editorDocumentController'
import {createEditorStore} from '../../store/editorStore'
import {captureEditorPreset,editorDocumentIds,normalizeEditorPreset,presetAnchorDeck} from '../editorPresets'
import {normalizeEditorDocument,type EditorDocument} from '../editorDocument'
import {prepareEditorTransaction,type EditorCommand} from '../editorCommands'
import {stableId as id} from '../mapDocumentV2'
import {emptyRoomNotes} from '../editorNotes'
import {parseEditorPresetJson,serializeEditorPreset} from '../../persistence/editorPresetPersistence'
import {parseEditorProjectJson,serializeEditorProject} from '../../persistence/editorProjectPersistence'
import {getEntityLayerState,getRoomLabelLayerState,isEntityEditLocked,organizeDeckLayers} from '../editorLayers'
import {buildCanonicalScene,SCENE_CELL_SIZE} from '../../ui/export/canonicalScene'

const U=1024
function empty(name:string):EditorDocument {
  const base=createBlankCanonicalDocument(name)
  return ready(base,{type:'UpdateDeckDetails',deckId:base.decks[0].id,name:base.decks[0].name,level:0})
}
function ready(base:EditorDocument,...commands:EditorCommand[]):EditorDocument {
  const result=prepareEditorTransaction(base,{commands})
  expect(result.status,result.status==='rejected'?result.message:'').toBe('ready')
  return result.candidate
}
function loaded(document:EditorDocument) {const store=createEditorStore();store.getState().loadDocumentBaseline(document);return store}
function fixture():EditorDocument {
  let base=empty('assembly-source')
  const first=base.decks[0].id
  base=ready(base,{type:'CreateDeck',deckId:first,newDeckId:id('middle'),name:'Habitation',level:1},
    {type:'CreateDeck',deckId:first,newDeckId:id('upper'),name:'Command',level:2},
    {type:'CreateVerticalConnection',deckId:first,toDeckId:id('middle'),connectionId:id('lift'),name:'Lift',kind:'lift',access:'restricted',visibility:'gm',geometry:{kind:'rect',x:8*U,y:8*U,width:5*U,height:5*U},side:'east'},
    {type:'ExtendVerticalConnection',deckId:first,toDeckId:id('upper'),connectionId:id('lift'),side:'east'})
  for(const [index,stop] of base.verticalConnections![0].stops.entries()) base=ready(base,{type:'FurnishRooms',deckId:stop.deckId,roomIds:[stop.roomId],seed:17,mode:'fill',idPrefix:id(`furniture-${index}`)})
  const stops=base.verticalConnections![0].stops
  return normalizeEditorDocument({...base,
    annotations:stops.map((stop,index)=>({id:id(`note-${index}`),deckId:stop.deckId,roomId:stop.roomId,layerId:base.decks.find(deck=>deck.id===stop.deckId)!.layers.find(layer=>layer.role==='notes')!.id,
      text:`Secret ${index}`,position:{x:512,y:512},width:2048,fontSize:256,visibility:'gm' as const})),
    groups:stops.map((stop,index)=>({id:id(`group-${index}`),deckId:stop.deckId,name:`Landing ${index}`,members:[{kind:'room' as const,id:stop.roomId},{kind:'annotation' as const,id:id(`note-${index}`)}]})),
    roomNotes:stops.map((stop,index)=>({...emptyRoomNotes(),deckId:stop.deckId,roomId:stop.roomId,purpose:`Private ${index}`,notes:{type:'doc',content:[{type:'paragraph',content:[{type:'roomReference',attrs:{deckId:stops[(index+1)%3].deckId,roomId:stops[(index+1)%3].roomId}}]}]}})),
  })
}
function capture(base=fixture(),anchor=1) {
  const stop=base.verticalConnections![0].stops[anchor]
  return captureEditorPreset(base,stop.deckId,[{kind:'room',id:stop.roomId}],id('shaft-preset'),'Entire shaft')
}
const insertion=(base:EditorDocument,preset=capture()):EditorCommand=>({type:'InsertPreset',deckId:base.decks[0].id,preset,idPrefix:id('insert'),position:{x:20*U,y:20*U}})

describe('multi-deck portable assemblies',()=>{
  it('captures every landing and contents with a common origin, privacy and cross-floor references',()=>{
    const source=fixture(),before=serializeEditorProject(source),preset=capture(source)
    expect(preset.schemaVersion).toBe(2)
    expect(presetAnchorDeck(preset).id).toBe('middle')
    expect(preset.document.decks).toHaveLength(3)
    expect(preset.document.decks.every(deck=>JSON.stringify(deck.rooms[0].geometry)===JSON.stringify({kind:'rect',x:0,y:0,width:5*U,height:5*U}))).toBe(true)
    expect(preset.document.props).toHaveLength(source.props!.length)
    expect(preset.document.groups).toHaveLength(3)
    expect(preset.document.annotations!.every(note=>note.visibility==='gm')).toBe(true)
    expect(preset.document.verticalConnections![0]).toMatchObject({kind:'lift',access:'restricted',visibility:'gm'})
    for(const note of preset.document.roomNotes!) {
      const attrs=(note.notes as {content:{content:{attrs:{deckId:string;roomId:string}}[]}[]} ).content[0].content[0].attrs
      expect(preset.document.decks.find(deck=>deck.id===attrs.deckId)!.rooms.some(room=>room.id===attrs.roomId)).toBe(true)
    }
    expect(serializeEditorProject(source)).toBe(before)
    expect(parseEditorPresetJson(serializeEditorPreset(preset))).toEqual(preset)
  })
  it('uses the middle anchor to create missing floors atomically and remaps all identities/references',()=>{
    const target=empty('assembly-target'),preset=capture(),store=loaded(target),before=serializeEditorProject(target)
    expect(store.getState().executeTransaction({commands:[insertion(target,preset)]}).status).toBe('ready')
    const next=store.getState().document!,after=serializeEditorProject(next)
    expect(next.decks.map(deck=>deck.level).sort((a,b)=>a-b)).toEqual([-1,0,1])
    expect(next.decks[0].rooms).toHaveLength(1)
    expect(next.verticalConnections![0].stops).toHaveLength(3)
    const ids=editorDocumentIds(next)
    expect(new Set(ids).size).toBe(ids.length)
    const sourceIds=new Set(editorDocumentIds(preset.document))
    expect(ids.some(value=>sourceIds.has(value))).toBe(false)
    for(const note of next.roomNotes!) {
      const attrs=(note.notes as {content:{content:{attrs:{deckId:string;roomId:string}}[]}[]} ).content[0].content[0].attrs
      expect(next.decks.find(deck=>deck.id===attrs.deckId)!.rooms.some(room=>room.id===attrs.roomId)).toBe(true)
      expect(sourceIds.has(attrs.roomId as never)).toBe(false)
    }
    expect(store.getState().history).toHaveLength(1)
    store.getState().undo();expect(serializeEditorProject(store.getState().document!)).toBe(before)
    store.getState().redo();expect(serializeEditorProject(store.getState().document!)).toBe(after)
    const opened=parseEditorProjectJson(after);expect(opened.ok).toBe(true)
    if(opened.ok) expect(serializeEditorProject(opened.document)).toBe(after)
  })
  it('maps an upper anchor to existing lower floors without creating or renaming decks',()=>{
    let target=empty('upper-target')
    const first=target.decks[0].id
    target=ready(target,{type:'CreateDeck',deckId:first,newDeckId:id('target-low'),name:'Existing low',level:-2},
      {type:'CreateDeck',deckId:first,newDeckId:id('target-middle'),name:'Existing middle',level:-1})
    const names=target.decks.map(deck=>[deck.id,deck.name]),next=ready(target,insertion(target,capture(fixture(),2)))
    expect(next.decks.map(deck=>[deck.id,deck.name])).toEqual(names)
    expect(next.decks.every(deck=>deck.rooms.length===1)).toBe(true)
  })
  it.each(['deck','layer','document-hull'] as const)('rejects an unseen %s authoring lock without partial floors',kind=>{
    let target=empty('protected-target')
    if(kind!=='document-hull') target=ready(target,{type:'CreateDeck',deckId:target.decks[0].id,newDeckId:id('protected-upper'),name:'Protected upper',level:1})
    const upper=target.decks.find(deck=>deck.level===1)
    target=normalizeEditorDocument({...target,locks:[{id:id('protect'),scope:kind==='document-hull'?'hull':'geometry',target:kind==='document-hull'?{kind:'document'}:kind==='deck'?{kind:'deck',deckId:upper!.id}:{kind:'entity',deckId:upper!.id,entityKind:'layer',entityId:upper!.layers.find(layer=>layer.role==='rooms')!.id}}]})
    const store=loaded(target),before=serializeEditorProject(target)
    expect(store.getState().executeTransaction({commands:[insertion(target)]}).status).toBe('rejected')
    expect(serializeEditorProject(store.getState().document!)).toBe(before)
    expect(store.getState().history).toHaveLength(0)
  })
  it('rejects a hidden-floor collision even when another missing floor could be created',()=>{
    let target=empty('obstructed-target')
    target=ready(target,{type:'CreateDeck',deckId:target.decks[0].id,newDeckId:id('blocked'),name:'Blocked',level:1},
      {type:'CreateRoom',deckId:id('blocked'),roomId:id('obstacle'),name:'Obstacle',roomType:'storage',geometry:{kind:'rect',x:20*U,y:20*U,width:5*U,height:5*U}})
    const store=loaded(target),before=serializeEditorProject(target)
    expect(store.getState().executeTransaction({commands:[insertion(target)]}).status).toBe('rejected')
    expect(serializeEditorProject(store.getState().document!)).toBe(before)
    expect(store.getState().history).toHaveLength(0)
  })
  it('rejects ambiguous physical levels and strict unknown/damaged v2 records',()=>{
    const preset=capture(),raw=JSON.parse(serializeEditorPreset(preset))
    for(const patch of [{anchorDeckId:'missing'},{schemaVersion:1},{extra:true},{schemaVersion:99}]) expect(()=>parseEditorPresetJson(JSON.stringify({...raw,...patch}))).toThrow()
    expect(()=>normalizeEditorPreset({...preset,document:{...preset.document,decks:preset.document.decks.map((deck,index)=>({...deck,level:index===1?0:deck.level}))}})).toThrow()
    let target=empty('ambiguous')
    target=ready(target,{type:'CreateDeck',deckId:target.decks[0].id,newDeckId:id('one'),name:'One',level:1})
    target=normalizeEditorDocument({...target,decks:[...target.decks,{...target.decks[1],id:id('duplicate-one')}]})
    expect(prepareEditorTransaction(target,{commands:[insertion(target,preset)]}).status).toBe('rejected')
  })
  it('keeps whole-shaft Duplicate atomic, with independent new connections and movement',()=>{
    const source=fixture(),stop=source.verticalConnections![0].stops[1],store=loaded(source),before=serializeEditorProject(source)
    expect(store.getState().executeTransaction({commands:[{type:'DuplicateObjects',deckId:stop.deckId,entities:[{kind:'room',id:stop.roomId}],idPrefix:id('duplicate'),delta:{x:10*U,y:0}}]}).status).toBe('ready')
    const copied=store.getState().document!
    expect(copied.verticalConnections).toHaveLength(2)
    expect(copied.decks.every(deck=>deck.rooms.length===2)).toBe(true)
    const original=copied.verticalConnections!.find(link=>link.id==='lift')!,clone=copied.verticalConnections!.find(link=>link.id!=='lift')!
    expect(clone.stops.every(stop=>original.stops.every(old=>old.roomId!==stop.roomId))).toBe(true)
    const next=ready(copied,{type:'MoveRoom',deckId:clone.stops[0].deckId,roomId:clone.stops[0].roomId,delta:{x:U,y:U}})
    expect(next.decks.every(deck=>JSON.stringify(deck.rooms[0].geometry)===JSON.stringify(source.decks.find(old=>old.id===deck.id)!.rooms[0].geometry))).toBe(true)
    store.getState().undo();expect(serializeEditorProject(store.getState().document!)).toBe(before)
  })
  it('retains empty hidden/locked Labels for every landing without changing existing target captions',()=>{
    const original=fixture(),source=normalizeEditorDocument({...original,decks:original.decks.map(deck=>({...deck,layers:deck.layers.map(layer=>layer.role==='labels'?{...layer,visible:false,locked:true,elements:[]}:layer)}))})
    let target=empty('caption-target')
    target=ready(target,{type:'CreateRoom',deckId:target.decks[0].id,roomId:id('old-room'),name:'Existing room',roomType:'storage',geometry:{kind:'rect',x:4*U,y:4*U,width:3*U,height:3*U}})
    // Legacy room membership is optional; the target master must remain global.
    target=normalizeEditorDocument({...target,decks:target.decks.map(deck=>({...deck,layers:deck.layers.map(layer=>({...layer,elements:layer.elements.filter(ref=>ref.id!=='old-room')}))}))})
    const next=ready(target,insertion(target,capture(source)))
    expect(getRoomLabelLayerState(next.decks[0],'old-room')).toMatchObject({visible:true,locked:false})
    expect(isEntityEditLocked(next,next.decks[0],'room','old-room')).toBe(false)
    for(const stop of next.verticalConnections![0].stops) {
      const deck=next.decks.find(value=>value.id===stop.deckId)!
      expect(getRoomLabelLayerState(deck,stop.roomId)).toMatchObject({visible:false,locked:true})
      expect(getEntityLayerState(deck,'room',stop.roomId).visible).toBe(true)
      expect(isEntityEditLocked(next,deck,'room',stop.roomId)).toBe(true)
      expect(prepareEditorTransaction(next,{commands:[{type:'MoveRoom',deckId:stop.deckId,roomId:stop.roomId,delta:{x:U,y:0}}]}).status).toBe('rejected')
      const scene=buildCanonicalScene(next,deck.id,{audience:'gm'})
      const geometry=deck.rooms.find(room=>room.id===stop.roomId)!.geometry as {x:number;y:number}
      expect(scene.primitives.some(primitive=>primitive.kind==='rect' && primitive.style.role==='room' && primitive.rect.x===geometry.x/U*SCENE_CELL_SIZE && primitive.rect.y===geometry.y/U*SCENE_CELL_SIZE)).toBe(true)
      expect(scene.primitives.some(primitive=>primitive.id===next.verticalConnections![0].id && primitive.style.role==='label')).toBe(false)
      const scope=deck.layers.find(layer=>layer.role==='label' && layer.elements.some(ref=>ref.id===stop.roomId))!
      expect(buildCanonicalScene(next,deck.id,{audience:'gm',layerIds:[scope.id]}).primitives.some(primitive=>primitive.id===next.verticalConnections![0].id && primitive.style.role==='label')).toBe(true)
    }
  })
  it('preserves scoped hidden captions through room reassignment and repeated whole-shaft copying',()=>{
    const original=fixture(),source=normalizeEditorDocument({...original,decks:original.decks.map(deck=>({...deck,layers:deck.layers.map(layer=>layer.role==='labels'?{...layer,visible:false,elements:[]}:layer)}))})
    let target=empty('repeat-target')
    target=ready(target,insertion(target,capture(source)))
    const anchor=target.verticalConnections![0].stops.find(stop=>stop.deckId===target.decks[0].id)!
    target=ready(target,{type:'CreateLayer',deckId:anchor.deckId,layerId:id('new-geometry'),name:'New geometry',role:'vector'},
      {type:'AssignToLayer',deckId:anchor.deckId,layerId:id('new-geometry'),entities:[{kind:'room',id:anchor.roomId}]})
    expect(getEntityLayerState(target.decks[0],'room',anchor.roomId).layerId).toBe('new-geometry')
    expect(getRoomLabelLayerState(target.decks[0],anchor.roomId).visible).toBe(false)
    const preset=captureEditorPreset(target,anchor.deckId,[{kind:'room',id:anchor.roomId}],id('recaptured'),'Recaptured shaft')
    const destination=empty('repeat-destination'),next=ready(destination,insertion(destination,preset))
    for(const stop of next.verticalConnections![0].stops) expect(getRoomLabelLayerState(next.decks.find(deck=>deck.id===stop.deckId)!,stop.roomId).visible).toBe(false)
  })
  it('never uses a scoped caption as legacy structural fallback, and organizes caption-only rooms',()=>{
    let target=empty('fallback-target')
    target=ready(target,{type:'CreateRoom',deckId:target.decks[0].id,roomId:id('old-room'),name:'Existing',roomType:'storage',geometry:{kind:'rect',x:4*U,y:4*U,width:3*U,height:3*U}},insertion(target))
    const stop=target.verticalConnections![0].stops.find(stop=>stop.deckId===target.decks[0].id)!,deck=target.decks[0]
    const scoped={...deck.layers.find(layer=>layer.role==='labels')!,id:id('first-caption'),role:'label',visible:false,locked:true,order:-1,elements:[{kind:'room' as const,id:stop.roomId}]}
    target=normalizeEditorDocument({...target,decks:[{...deck,layers:[scoped,...deck.layers.map(layer=>({...layer,elements:layer.elements.filter(ref=>ref.id!=='old-room' && ref.id!==stop.roomId)}))]},...target.decks.slice(1)]})
    expect(getEntityLayerState(target.decks[0],'room','old-room').visible).toBe(true)
    expect(isEntityEditLocked(target,target.decks[0],'room','old-room')).toBe(false)
    const organized=structuredClone(target)
    organizeDeckLayers(organized,organized.decks[0])
    expect(organized.decks[0].layers.find(layer=>layer.role==='rooms')!.elements.some(ref=>ref.kind==='room' && ref.id===stop.roomId)).toBe(true)
    expect(getRoomLabelLayerState(organized.decks[0],stop.roomId).visible).toBe(false)
    const captionOnly=normalizeEditorDocument({...target,decks:target.decks.map(value=>value.id===deck.id?{...value,layers:[
      {...scoped,locked:false},
      {id:id('locked-architecture'),name:'Legacy architecture',role:'architecture',visible:true,locked:true,opacity:1,order:0,elements:[]},
      ...value.layers.filter(layer=>layer.id!==scoped.id),
    ]}:value)})
    expect(getEntityLayerState(captionOnly.decks[0],'room',stop.roomId).locked).toBe(true)
    expect(isEntityEditLocked(captionOnly,captionOnly.decks[0],'room',stop.roomId)).toBe(true)
    expect(prepareEditorTransaction(captionOnly,{commands:[{type:'UpdateRoomDetails',deckId:deck.id,roomId:stop.roomId,name:'Must reject',roomType:'bridge'}]}).status).toBe('rejected')
  })
})
