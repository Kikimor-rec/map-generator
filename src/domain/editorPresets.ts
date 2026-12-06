import { supportsRoomPorts } from './roomPortGeometry'
import { verticalConnectionForRoom, verticalConnectionIds, MAX_VERTICAL_STOPS } from './editorVerticalConnections'
import { annotationPosition, normalizeEditorDocument, type EditorDocument } from './editorDocument'
import { MAX_EDITOR_LAYERS, STANDARD_EDITOR_LAYERS } from './editorLayers'
import { appendObjectCopy, createObjectCopyPlan, type CopyObjectRef, type ObjectCopyPlan } from './editorObjectCopy'
import { propBounds, validateEditorPropPlacements } from './editorProps'
import { mapDeckStableIds, stableId, type MapDeck, type StableId } from './mapDocumentV2'
import type { IntPoint } from '../geometry/types'

export const EDITOR_PRESET_FORMAT = 'sci-fi-map-preset' as const
export const MAX_PRESET_CHARACTERS = 2 * 1024 * 1024
export const MAX_USER_PRESETS = 100
export const MAX_PRESET_LIBRARY_CHARACTERS = 8 * 1024 * 1024
interface EditorPresetBase {
  readonly format: typeof EDITOR_PRESET_FORMAT
  readonly id: StableId
  readonly name: string
  readonly document: EditorDocument
}
export type EditorPreset = EditorPresetBase & ({readonly schemaVersion:1} | {readonly schemaVersion:2;readonly anchorDeckId:StableId})
export const presetAnchorDeck = (preset:EditorPreset):MapDeck => preset.document.decks.find(deck=>deck.id===(preset.schemaVersion===2?preset.anchorDeckId:preset.document.decks[0].id))!

export function editorDocumentIds(document: EditorDocument): StableId[] {
  return [document.id, ...document.decks.flatMap(deck => [deck.id, ...mapDeckStableIds(deck)]), ...document.locks.map(lock => lock.id),
    ...(document.annotations ?? []).map(note => note.id), ...(document.props ?? []).map(prop => prop.id), ...(document.groups ?? []).map(group => group.id), ...verticalConnectionIds(document)]
}
export function presetObjects(document: EditorDocument,deckId:StableId=document.decks[0].id): CopyObjectRef[] {
  const deck = document.decks.find(value=>value.id===deckId)!
  return [...deck.rooms.map(room => ({kind:'room' as const,id:room.id})), ...deck.routes.map(route => ({kind:'route' as const,id:route.id})),
    ...deck.junctions.map(node => ({kind:'junction' as const,id:node.id})), ...(document.annotations ?? []).filter(note=>note.deckId===deckId).map(note => ({kind:'annotation' as const,id:note.id})),
    ...(document.props ?? []).filter(prop=>prop.deckId===deckId).map(prop => ({kind:'prop' as const,id:prop.id}))]
}
export function normalizeEditorPreset(preset: EditorPreset): EditorPreset {
  if (preset.format !== EDITOR_PRESET_FORMAT || ![1,2].includes(preset.schemaVersion) || typeof preset.id !== 'string' || preset.id.length > 128) throw new TypeError('Unsupported preset format or ID')
  const name = typeof preset.name === 'string' ? preset.name.trim() : ''
  if (!name || name.length > 128) throw new TypeError('Preset name must contain 1–128 characters')
  const document = normalizeEditorDocument(preset.document)
  if (document.notebook) throw new TypeError('A preset cannot contain a project notebook')
  if (preset.schemaVersion===1 && (document.decks.length!==1 || preset.document.verticalConnections?.length)) throw new TypeError('A v1 preset must contain one deck without vertical connections')
  if (preset.schemaVersion===2 && (document.decks.length<2 || document.decks.length>MAX_VERTICAL_STOPS || !document.decks.some(deck=>deck.id===preset.anchorDeckId)
    || new Set(document.decks.map(deck=>deck.level)).size!==document.decks.length || !document.verticalConnections?.length
    || document.verticalConnections.length!==preset.document.verticalConnections?.length)) throw new TypeError('A v2 assembly requires an anchor and complete vertical connections on 2–16 different levels')
  if (document.decks.some(deck=>deck.structuralVoids.length || deck.zonePolygons.length || deck.rooms.some(room=>room.zoneId))) throw new TypeError('Presets cannot contain hull voids or planning zones')
  if (!document.decks.some(deck=>presetObjects(document,deck.id).length)) throw new TypeError('Select at least one object to save a preset')
  if (document.decks.reduce((sum,deck)=>sum+deck.rooms.length,0)>100 || document.decks.reduce((sum,deck)=>sum+deck.routes.length,0)>256
    || document.decks.reduce((sum,deck)=>sum+deck.junctions.length,0)>128 || document.decks.some(deck=>deck.layers.length>MAX_EDITOR_LAYERS)) throw new RangeError('Preset exceeds the geometry budget')
  if (document.decks.some(deck=>deck.rooms.some(room=>!supportsRoomPorts(room)))) throw new TypeError('Polygon room ports require explicit wall placement support')
  if (document.locks.some(lock => lock.target.kind !== 'entity')) throw new TypeError('A preset cannot lock a whole project or deck')
  const bounds=presetBounds(document)
  if(Math.floor(bounds.x/1024)!==0 || Math.floor(bounds.y/1024)!==0) throw new TypeError('Preset geometry must be relative to its grid origin')
  for (const note of document.roomNotes ?? []) visitRoomReferences(note.notes, attrs => {
    if (!document.decks.some(deck=>deck.id===attrs.deckId && deck.rooms.some(room=>room.id===attrs.roomId))) throw new TypeError('Preset room notes must refer only to rooms in the preset')
    return {type:'roomReference',attrs}
  })
  for(const deck of document.decks) validateEditorPropPlacements(document, deck.id)
  if (JSON.stringify(document).length > MAX_PRESET_CHARACTERS) throw new RangeError('Preset exceeds the 2 MiB character limit')
  return Object.freeze({format:EDITOR_PRESET_FORMAT,id:stableId(preset.id),name,document,...(preset.schemaVersion===2?{schemaVersion:2 as const,anchorDeckId:stableId(preset.anchorDeckId)}:{schemaVersion:1 as const})})
}
function visitRoomReferences<T>(value: T, reference: (attrs: {deckId:StableId;roomId:StableId}) => unknown): T {
  if (Array.isArray(value)) return value.map(item => visitRoomReferences(item,reference)) as T
  if (!value || typeof value !== 'object') return value
  const node = value as {type?:string;attrs?:{deckId:StableId;roomId:StableId}}
  if (node.type === 'roomReference' && node.attrs) return reference(node.attrs) as T
  return Object.fromEntries(Object.entries(value).map(([key,item]) => [key,visitRoomReferences(item,reference)])) as T
}
function sourceScopedCaptionRooms(document:EditorDocument,deckId:StableId):StableId[] {
  return document.decks.find(deck=>deck.id===deckId)!.layers.filter(layer=>layer.role==='label').flatMap(layer=>layer.elements.filter(ref=>ref.kind==='room').map(ref=>ref.id))
}
/** Follow the whole vertical graph; a single-floor planner remains protected by default. */
export function captureEditorPresetFragment(document:EditorDocument,deckId:StableId,entities:readonly CopyObjectRef[],id:StableId,name:string) {
  if(!document.decks.some(deck=>deck.id===deckId)) throw new TypeError('Preset source deck does not exist')
  const selections=new Map<StableId,CopyObjectRef[]>([[deckId,[...entities]]])
  const stem=id.slice(0,72)
  let sourcePlans:{source:MapDeck;plan:ObjectCopyPlan}[]=[]
  for(let pass=0;pass<=(document.verticalConnections?.length??0)+1;pass++) {
    if(selections.size>MAX_VERTICAL_STOPS) throw new RangeError('Assembly exceeds 16 decks')
    sourcePlans=document.decks.filter(deck=>selections.has(deck.id)).map((source,index)=>({source,
      plan:createObjectCopyPlan(document,source,selections.get(source.id)!,stableId(`${stem}-d${index}`),[],{retainRoomPorts:true,internalConnectionsOnly:true,verticalAssembly:true})}))
    if(sourcePlans.reduce((sum,row)=>sum+row.plan.rooms.length,0)>100) throw new RangeError('Assembly exceeds 100 rooms')
    let expanded=false
    for(const {source,plan} of sourcePlans) for(const entity of plan.sourceEntities.filter(value=>value.kind==='room')) {
      const link=verticalConnectionForRoom(document,source.id,entity.id)
      for(const stop of link?.stops??[]) {
        const refs=selections.get(stop.deckId)??[]
        if(!refs.some(ref=>ref.kind==='room' && ref.id===stop.roomId)) {
          selections.set(stop.deckId,[...refs,{kind:'room',id:stop.roomId}]);expanded=true
        }
      }
    }
    if(!expanded) break
    if(pass===(document.verticalConnections?.length??0)+1) throw new RangeError('Assembly expansion exceeded its budget')
  }
  const plans=sourcePlans.map(({source,plan})=>({source,plan:{...plan,
    rooms:plan.rooms.map(room=>{const {zoneId:_zoneId,...rest}=room;return {...rest,name:source.rooms.find(value=>plan.idMap.get(value.id)===room.id)!.name}}),
    groups:plan.groups.map(group=>({...group,name:document.groups!.find(value=>plan.idMap.get(value.id)===group.id)!.name})),
  } as ObjectCopyPlan}))
  const shells=plans.map(({source})=>({...source,structuralVoids:[],zonePolygons:[],rooms:[],routes:[],doors:[],junctions:[],layers:source.layers.map(layer=>({...layer,elements:[]})),
    ...(source.pressure?{pressure:{...source.pressure,compartments:source.pressure.compartments.filter(value=>value.id===source.pressure!.outsideCompartmentId).map(value=>({...value,roomIds:[]})),interlockGroups:[],exteriorHatchDoorIds:[]}}:{}),
  } as MapDeck))
  const used=new Set(editorDocumentIds(document));let counter=0
  const fresh=()=>{let next:StableId;do{next=stableId(`${stem}-assembly-${++counter}`)}while(used.has(next));used.add(next);return next}
  const shell:EditorDocument={...document,id:fresh(),decks:shells,locks:[],annotations:undefined,props:undefined,groups:undefined,roomNotes:undefined,notebook:undefined,verticalConnections:undefined,
    facilityCompositions:undefined,
    provenance:{source:'preset',sourceVersion:plans.length>1?'2':'1',stages:[]}}
  let absolute=shell
  for(const {source,plan} of plans) absolute=appendObjectCopy(absolute,absolute.decks.find(deck=>deck.id===source.id)!,plan,{x:0,y:0},source.layers)
  for(const value of editorDocumentIds(absolute)) used.add(value)
  const bounds=presetBounds(absolute),origin={x:Math.floor(bounds.x/1024)*1024,y:Math.floor(bounds.y/1024)*1024}
  const width=Math.max(1024,Math.ceil((bounds.x+bounds.width-origin.x)/1024)*1024),height=Math.max(1024,Math.ceil((bounds.y+bounds.height-origin.y)/1024)*1024)
  const relativeShells=shells.map(deck=>{
    const populated=absolute.decks.find(value=>value.id===deck.id)!
    const scopedRooms=new Set(sourceScopedCaptionRooms(document,deck.id))
    const plan=plans.find(row=>row.source.id===deck.id)!.plan
    const needsMaster=plan.sourceEntities.some(entity=>entity.kind==='room' && !scopedRooms.has(entity.id))
    const usedLayers=new Set(populated.layers.filter(layer=>layer.elements.length || layer.role==='labels' && needsMaster).map(layer=>layer.id))
    for(const object of [...absolute.props??[],...absolute.annotations??[]].filter(value=>value.deckId===deck.id)) usedLayers.add(object.layerId)
    return {...deck,layers:deck.layers.filter(layer=>usedLayers.has(layer.id)),facilityEnvelope:{...deck.facilityEnvelope,
      geometry:{polygons:[{outer:[{x:0,y:0},{x:width,y:0},{x:width,y:height},{x:0,y:height}],holes:[]}]}}}
  })
  let relative:EditorDocument={...shell,decks:relativeShells}
  for(const {source,plan} of plans) {
    const target=relative.decks.find(deck=>deck.id===source.id)!
    const layerLocks=document.locks.filter(lock=>lock.target.kind==='entity' && lock.target.deckId===source.id && lock.target.entityKind==='layer' && target.layers.some(layer=>lock.target.kind==='entity' && layer.id===lock.target.entityId))
      .map(lock=>({...lock,id:fresh()}))
    const scopedRooms=new Set(sourceScopedCaptionRooms(document,source.id))
    const sourceLayers=source.layers.map(layer=> {
      if(layer.role!=='labels') return layer
      const elements=layer.elements.filter(ref=>ref.kind!=='room' || !scopedRooms.has(ref.id))
      for(const ref of plan.sourceEntities.filter(ref=>ref.kind==='room' && !scopedRooms.has(ref.id))) {
        if(!elements.some(existing=>existing.kind===ref.kind && existing.id===ref.id)) elements.push(ref)
      }
      return {...layer,elements}
    })
    relative=appendObjectCopy(relative,target,{...plan,locks:[...plan.locks,...layerLocks]},{x:-origin.x,y:-origin.y},sourceLayers)
  }
  relative={...relative,...(relative.roomNotes?{roomNotes:relative.roomNotes.map(note=>({...note,notes:visitRoomReferences(note.notes,attrs=>{
    const row=plans.find(value=>value.source.id===attrs.deckId)
    const roomId=row?.plan.rooms.some(room=>room.id===attrs.roomId)?attrs.roomId:row?.plan.idMap.get(attrs.roomId)
    if(roomId && row?.plan.rooms.some(room=>room.id===roomId)) return {type:'roomReference',attrs:{...attrs,roomId}}
    const label=document.decks.find(deck=>deck.id===attrs.deckId)?.rooms.find(room=>room.id===attrs.roomId)?.name??'Missing room'
    return {type:'text',text:`[${label}]`}
  })}))}:{}),verticalConnections:document.verticalConnections?.filter(link=>link.stops.every(stop=>plans.some(row=>row.source.id===stop.deckId && row.plan.sourceEntities.some(entity=>entity.kind==='room' && entity.id===stop.roomId))))
    .map(link=>({...link,id:fresh(),stops:link.stops.map(stop=>({...stop,id:fresh(),roomId:plans.find(row=>row.source.id===stop.deckId)!.plan.idMap.get(stop.roomId)!}))}))}
  const preset=normalizeEditorPreset({format:EDITOR_PRESET_FORMAT,id,name,document:relative,...(plans.length>1?{schemaVersion:2 as const,anchorDeckId:deckId}:{schemaVersion:1 as const})})
  return {preset,origin,sourcePlans}
}
export function captureEditorPreset(document:EditorDocument,deckId:StableId,entities:readonly CopyObjectRef[],id:StableId,name:string):EditorPreset {
  return captureEditorPresetFragment(document,deckId,entities,id,name).preset
}
export function presetBounds(document: EditorDocument): {x:number;y:number;width:number;height:number} {
  const decks=document.decks
  const points = [
    ...decks.flatMap(deck=>deck.rooms).flatMap(room => room.geometry.kind === 'rect' ? [room.geometry,{x:room.geometry.x+room.geometry.width,y:room.geometry.y+room.geometry.height}] : room.geometry.geometry.polygons.flatMap(polygon => polygon.outer)),
    ...decks.flatMap(deck=>deck.routes).flatMap(route => route.path.points.flatMap(point => [{x:point.position.x-route.width,y:point.position.y-route.width},{x:point.position.x+route.width,y:point.position.y+route.width}])),
    ...decks.flatMap(deck=>deck.junctions).map(node => node.position),
    ...(document.annotations ?? []).flatMap(note => {const p=annotationPosition(document,note);return [p,{x:p.x+note.width,y:p.y+note.fontSize}] }),
    ...(document.props ?? []).flatMap(prop => {const b=propBounds(document,prop);return [b,{x:b.x+b.width,y:b.y+b.height}] }),
  ]
  if (!points.length) throw new TypeError('Empty preset')
  let x=Infinity,y=Infinity,maxX=-Infinity,maxY=-Infinity
  for(const p of points) {x=Math.min(x,p.x);y=Math.min(y,p.y);maxX=Math.max(maxX,p.x);maxY=Math.max(maxY,p.y)}
  if (![x,y,maxX,maxY,maxX-x,maxY-y].every(Number.isSafeInteger)) throw new RangeError('Preset bounds exceed safe geometry units')
  return {x,y,width:maxX-x,height:maxY-y}
}

/** Transfers a detached graph; target identities and existing layer settings never change. */
function preparePresetDeckInsertion(document:EditorDocument,deck:MapDeck,sourceDocument:EditorDocument,source:MapDeck,prefix:StableId,position:IntPoint) {
  const normalized={document:sourceDocument}
  const used=new Set(editorDocumentIds(document))
  let counter=0
  const fresh=()=>{let id:StableId;do{id=stableId(`${prefix}-meta-${++counter}`)}while(used.has(id));used.add(id);return id}
  const layerMap=new Map<StableId,StableId>(),layers=[...deck.layers]
  for(const sourceLayer of source.layers) {
    // Standard layers reuse a matching target only when display/lock settings match.
    const standard=STANDARD_EDITOR_LAYERS.some(layer=>layer.role===sourceLayer.role && layer.name===sourceLayer.name)
    const scopedLock=normalized.document.locks.some(lock=>lock.target.kind==='entity' && lock.target.entityKind==='layer' && lock.target.deckId===source.id && lock.target.entityId===sourceLayer.id)
    // A copied layer lock must never extend to pre-existing target objects.
    const existing=scopedLock?undefined:layers.find(layer=>layer.role===sourceLayer.role && layer.name===sourceLayer.name && layer.visible===sourceLayer.visible && layer.locked===sourceLayer.locked && layer.opacity===sourceLayer.opacity)
    const target=existing ?? {...sourceLayer,id:fresh(),role:sourceLayer.role==='labels'?'label':sourceLayer.role,
      name:sourceLayer.role==='labels' && layers.some(layer=>layer.name===sourceLayer.name)?`${sourceLayer.name.slice(0,110)} (copied)`:sourceLayer.name,
      order:Math.max(-1,...layers.map(layer=>layer.order))+1,elements:[]}
    if(!existing) layers.push(target)
    layerMap.set(sourceLayer.id,target.id)
    if(standard && deck.layers.some(layer=>layer.role===sourceLayer.role && layer.locked)) throw new TypeError(`Target ${sourceLayer.name} layer is locked`)
  }
  if(layers.length>MAX_EDITOR_LAYERS) throw new RangeError('Preset insertion exceeds the layer limit')
  let targetDeck:MapDeck={...deck,layers}
  let outside:StableId|undefined=deck.pressure?.outsideCompartmentId
  if(source.pressure && !outside) {
    outside=fresh()
    const sourceOutside=source.pressure.compartments.find(compartment=>compartment.id===source.pressure!.outsideCompartmentId)!
    targetDeck={...targetDeck,pressure:{...source.pressure,outsideCompartmentId:outside,compartments:[{...sourceOutside,id:outside,roomIds:[]}],interlockGroups:[],exteriorHatchDoorIds:[]}}
  }
  const plan=createObjectCopyPlan(normalized.document,source,presetObjects(normalized.document,source.id),prefix,[...used],{verticalAssembly:true})
  const sourceRoomNames=new Map(source.rooms.map(room=>[plan.idMap.get(room.id)!,room.name]))
  const sourceGroupNames=new Map((normalized.document.groups ?? []).map(group=>[plan.idMap.get(group.id)!,group.name]))
  const compartment=(id:StableId|undefined)=>id===source.pressure?.outsideCompartmentId?outside:id
  const transferred:ObjectCopyPlan={...plan,
    rooms:plan.rooms.map(room=>({...room,name:sourceRoomNames.get(room.id)!,...(room.pressureCompartmentId?{pressureCompartmentId:compartment(room.pressureCompartmentId)}:{})})),
    routes:plan.routes.map(route=>({...route,layerId:layerMap.get(route.layerId)!})),
    doors:plan.doors.map(door=>({...door,...(door.fromCompartmentId?{fromCompartmentId:compartment(door.fromCompartmentId)}:{}),...(door.toCompartmentId?{toCompartmentId:compartment(door.toCompartmentId)}:{})})),
    annotations:plan.annotations.map(note=>({...note,deckId:deck.id,layerId:layerMap.get(note.layerId)!})),
    props:plan.props.map(prop=>({...prop,deckId:deck.id,layerId:layerMap.get(prop.layerId)!})),
    groups:plan.groups.map(group=>({...group,deckId:deck.id,name:sourceGroupNames.get(group.id)!})),
    roomNotes:plan.roomNotes.map(note=>({...note,deckId:deck.id})),
    locks:[...plan.locks.map(lock=>({...lock,target:lock.target.kind==='entity'?{...lock.target,deckId:deck.id}:lock.target})),
      ...normalized.document.locks.filter(lock=>lock.target.kind==='entity' && lock.target.deckId===source.id && lock.target.entityKind==='layer').map(lock=>({...lock,id:fresh(),target:lock.target.kind==='entity'?{...lock.target,deckId:deck.id,entityId:layerMap.get(lock.target.entityId)!}:lock.target}))],
  }
  const sourceLayers=source.layers.map(layer=>({...layer,id:layerMap.get(layer.id)!}))
  const base={...document,decks:document.decks.map(value=>value.id===deck.id?targetDeck:value)}
  return {candidate:appendObjectCopy(base,targetDeck,transferred,position,sourceLayers),plan:transferred,targetLayerIds:[...layerMap.values()]}
}

/** Every floor is prepared before callers validate/commit the resulting atomic insertion. */
export function preparePresetInsertion(document:EditorDocument,deck:MapDeck,preset:EditorPreset,prefix:StableId,position:IntPoint) {
  const normalized=normalizeEditorPreset(preset),anchor=presetAnchorDeck(normalized)
  const used=new Set(editorDocumentIds(document));let counter=0
  const stem=prefix.slice(0,72)
  const fresh=()=>{let next:StableId;do{next=stableId(`${stem}-assembly-${++counter}`)}while(used.has(next));used.add(next);return next}
  const targets=new Map<StableId,StableId>(),createdDeckIds:StableId[]=[]
  let candidate=document
  for(const source of normalized.document.decks) {
    const offset=source.level-anchor.level
    if(!Number.isSafeInteger(offset)) throw new RangeError('Assembly level offsets exceed safe integer units')
    const level=deck.level+offset
    if(!Number.isSafeInteger(level)) throw new RangeError('Assembly levels exceed safe integer units')
    const matches=candidate.decks.filter(value=>value.level===level)
    if(source.id!==anchor.id && matches.length>1) throw new TypeError(`Several target decks use level ${level}; choose distinct physical levels`)
    let target=source.id===anchor.id?deck:matches[0]
    if(!target) {
      if(candidate.decks.length>=MAX_VERTICAL_STOPS) throw new RangeError('Assembly insertion would exceed 16 decks')
      const deckId=fresh(),envelope={...deck.facilityEnvelope,id:fresh()},voids=deck.structuralVoids.map(value=>({...value,id:fresh()}))
      const layers=STANDARD_EDITOR_LAYERS.map((layer,order)=>({name:layer.name,role:layer.role,id:fresh(),order,visible:true,locked:false,opacity:1,
        elements:layer.role==='background'?[{kind:'envelope' as const,id:envelope.id},...voids.map(value=>({kind:'structuralVoid' as const,id:value.id}))]:[]}))
      target={id:deckId,name:source.name.trim().slice(0,120)||`Level ${level}`,level,facilityEnvelope:envelope,structuralVoids:voids,zonePolygons:[],rooms:[],routes:[],doors:[],junctions:[],layers}
      candidate={...candidate,decks:[...candidate.decks,target]};createdDeckIds.push(deckId)
    }
    targets.set(source.id,target.id)
  }
  const deckInsertions:(ReturnType<typeof preparePresetDeckInsertion> & {deckId:StableId;sourceDeckId:StableId;before:MapDeck})[]=[]
  for(const [index,source] of normalized.document.decks.entries()) {
    const target=candidate.decks.find(value=>value.id===targets.get(source.id))!
    const insertion=preparePresetDeckInsertion(candidate,target,normalized.document,source,stableId(`${stem}-d${index}`),position)
    candidate=insertion.candidate
    for(const value of editorDocumentIds(candidate)) used.add(value)
    deckInsertions.push({...insertion,deckId:target.id,sourceDeckId:source.id,before:target})
  }
  const insertedNotes=new Set(deckInsertions.flatMap(row=>row.plan.roomNotes.map(note=>`${note.deckId}/${note.roomId}`)))
  candidate={...candidate,...(candidate.roomNotes?{roomNotes:candidate.roomNotes.map(note=>insertedNotes.has(`${note.deckId}/${note.roomId}`)?{...note,notes:visitRoomReferences(note.notes,attrs=>{
    const row=deckInsertions.find(value=>value.sourceDeckId===attrs.deckId)
    if(!row) throw new TypeError('Assembly room reference is missing its target floor')
    const roomId=row.plan.idMap.get(attrs.roomId)??attrs.roomId
    if(!row.plan.rooms.some(room=>room.id===roomId)) throw new TypeError('Assembly room reference is missing its target room')
    return {type:'roomReference',attrs:{deckId:row.deckId,roomId}}
  })}:note)}:{})}
  if(normalized.document.verticalConnections?.length) candidate={...candidate,verticalConnections:[...candidate.verticalConnections??[],...normalized.document.verticalConnections.map(link=>({...link,id:fresh(),stops:link.stops.map(stop=>{
    const row=deckInsertions.find(value=>value.sourceDeckId===stop.deckId)!
    return {...stop,id:fresh(),deckId:row.deckId,roomId:row.plan.idMap.get(stop.roomId)!}
  })}))]}
  const active=deckInsertions.find(row=>row.sourceDeckId===anchor.id)!
  return {candidate,plan:active.plan,targetLayerIds:active.targetLayerIds,deckInsertions,createdDeckIds}
}
