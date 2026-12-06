import { describe,expect,it } from 'vitest'
import { stableId } from '../mapDocumentV2'
import { prepareEditorTransaction,type EditorCommand } from '../editorCommands'
import { normalizeEditorDocument,type EditorDocument } from '../editorDocument'
import { propPosition } from '../editorProps'
import { serializeEditorProject,parseEditorProjectJson } from '../../persistence/editorProjectPersistence'
import { createEditorStore } from '../../store/editorStore'
import { applyGeneratedMapToEditor,createBlankCanonicalDocument,openCanonicalDocumentJson } from '../../store/editorDocumentController'

const id=stableId,U=1024
function execute(document:EditorDocument,...commands:EditorCommand[]):EditorDocument {
  const result=prepareEditorTransaction(document,{commands})
  if(result.status==='rejected') throw new Error(result.message)
  return result.candidate
}
function fixture():EditorDocument {
  const blank=createBlankCanonicalDocument('interior-commands')
  return execute(blank,{type:'CreateRoom',deckId:blank.decks[0].id,roomId:id('room-a'),name:'Bridge',roomType:'bridge',geometry:{kind:'rect',x:4*U,y:4*U,width:8*U,height:8*U}},
    {type:'CreateRoom',deckId:blank.decks[0].id,roomId:id('room-b'),name:'Storage',roomType:'storage',geometry:{kind:'rect',x:16*U,y:4*U,width:8*U,height:8*U}})
}
function furnish(document:EditorDocument,mode:'fill'|'regenerate'='fill',rooms=[id('room-a')],prefix='run'):EditorCommand {
  return {type:'FurnishRooms',deckId:document.decks[0].id,roomIds:rooms,seed:17,variant:0,mode,idPrefix:id(prefix)}
}
describe('interior commands and ownership',()=>{
  it('fills one room, round-trips origin, and undoes/redoes one transaction exactly',()=>{
    const source=fixture(),store=createEditorStore(),before=serializeEditorProject(source)
    store.getState().loadDocumentBaseline(source)
    expect(store.getState().beginPreview({commands:[furnish(source)]}).status).toBe('ready')
    expect(serializeEditorProject(store.getState().document!)).toBe(before)
    expect(store.getState().commitPreview().status).toBe('ready')
    const next=store.getState().document!,after=serializeEditorProject(next)
    expect(next.props!.length).toBeGreaterThan(1)
    expect(next.props!.every(prop=>prop.roomId==='room-a' && prop.origin==='interior')).toBe(true)
    expect(next.decks).toEqual(source.decks)
    const parsed=parseEditorProjectJson(after)
    expect(parsed.ok).toBe(true)
    if(parsed.ok) expect(serializeEditorProject(parsed.document)).toBe(after)
    expect(store.getState().history).toHaveLength(1)
    expect(store.getState().undo()).toBe(true);expect(serializeEditorProject(store.getState().document!)).toBe(before)
    expect(store.getState().redo()).toBe(true);expect(serializeEditorProject(store.getState().document!)).toBe(after)
    expect(prepareEditorTransaction(next,{commands:[furnish(next)]}).status).toBe('noop')
  })
  it('keeps manual edits and other rooms when rerolling selected rooms',()=>{
    const source=fixture(),filled=execute(source,furnish(source,'fill',[id('room-a'),id('room-b')]))
    const first=filled.props!.find(prop=>prop.roomId==='room-a')!
    const manual=execute(filled,{type:'UpdateProp',deckId:first.deckId,propId:first.id,content:{...first,name:'My retained console',visibility:'gm'}})
    expect(manual.props!.find(prop=>prop.id===first.id)?.origin).toBeUndefined()
    const other=manual.props!.filter(prop=>prop.roomId==='room-b')
    const after=execute(manual,furnish(manual,'regenerate',[id('room-a')],'reroll'))
    expect(after.props!.find(prop=>prop.id===first.id)).toEqual(manual.props!.find(prop=>prop.id===first.id))
    expect(after.props!.filter(prop=>prop.roomId==='room-b')).toEqual(other)
    expect(after.props!.filter(prop=>prop.roomId==='room-a' && prop.origin==='interior').every(prop=>prop.id.startsWith('reroll'))).toBe(true)
  })
  it('preserves ownership on no-op edits and parent/mixed moves, but relinquishes direct edits',()=>{
    const source=fixture(),filled=execute(source,furnish(source)),prop=filled.props![0],deckId=prop.deckId
    const noop=prepareEditorTransaction(filled,{commands:[{type:'UpdateProp',deckId,propId:prop.id,content:{...prop}},{type:'MoveProp',deckId,propId:prop.id,delta:{x:0,y:0}}]})
    expect(noop.status).toBe('noop')
    const moved=execute(filled,{type:'MoveObjects',deckId,roomIds:[id('room-a')],propIds:[prop.id],annotationIds:[],delta:{x:U,y:0}})
    expect(moved.props).toEqual(filled.props)
    expect(propPosition(moved,moved.props![0]).x).toBe(propPosition(filled,prop).x+U)
    const renamed=execute(moved,{type:'UpdateProp',deckId,propId:prop.id,content:{...prop,name:'Custom'}})
    expect(renamed.props![0].origin).toBeUndefined()
    const relayered=execute(filled,{type:'CreateLayer',deckId,layerId:id('custom'),name:'Custom props',role:'vector'},
      {type:'AssignToLayer',deckId,layerId:id('custom'),entities:[{kind:'prop',id:prop.id}]})
    expect(relayered.props![0].origin).toBeUndefined()
  })
  it('copies ownership with rooms and makes independent copies manual',()=>{
    const source=fixture(),filled=execute(source,furnish(source)),prop=filled.props![0],deckId=prop.deckId
    const roomCopy=execute(filled,{type:'DuplicateObjects',deckId,idPrefix:id('room-copy'),entities:[{kind:'room',id:id('room-a')}],delta:{x:0,y:12*U}})
    const copied=roomCopy.props!.filter(value=>!filled.props!.some(old=>old.id===value.id))
    expect(copied.length).toBe(filled.props!.length)
    expect(copied.every(value=>value.origin==='interior' && value.roomId!=='room-a')).toBe(true)
    const pinCopy=execute(filled,{type:'DuplicateObjects',deckId,idPrefix:id('pin-copy'),entities:[{kind:'prop',id:prop.id}],delta:{x:0,y:12*U}})
    expect(pinCopy.props!.find(value=>!filled.props!.some(old=>old.id===value.id))?.origin).toBeUndefined()
  })
  it('rejects locked replacement, layer/room locks and an invalid target atomically',()=>{
    const source=fixture(),filled=execute(source,furnish(source,'fill',[id('room-a'),id('room-b')])),prop=filled.props![0],deckId=prop.deckId
    const locked=execute(filled,{type:'SetPropLocked',deckId,propId:prop.id,locked:true})
    const result=prepareEditorTransaction(locked,{commands:[furnish(locked,'regenerate',[id('room-b'),id('room-a')],'locked-reroll')]})
    expect(result).toMatchObject({status:'rejected',candidate:locked})
    const layerLocked=execute(source,{type:'UpdateLayer',deckId,layerId:prop.layerId,patch:{locked:true}})
    expect(prepareEditorTransaction(layerLocked,{commands:[furnish(layerLocked)]}).status).toBe('rejected')
    expect(prepareEditorTransaction(source,{commands:[furnish(source,'fill',[id('missing')])]})).toMatchObject({status:'rejected',candidate:source})
    const roomLocked={...source,locks:[{id:id('room-lock'),scope:'content' as const,target:{kind:'entity' as const,deckId,entityKind:'room' as const,entityId:id('room-a')}}]}
    expect(prepareEditorTransaction(roomLocked,{commands:[furnish(roomLocked)]}).status).toBe('rejected')
  })
  it('protects locks and manual ownership when organizing a legacy architecture layer',()=>{
    const source=fixture(),deck=source.decks[0]
    const legacy={...source,decks:[{...deck,layers:[{...deck.layers[0],role:'architecture',elements:deck.layers.flatMap(layer=>layer.elements)}]}]}
    const filled=execute(legacy,furnish(legacy)),prop=filled.props![0],deckId=deck.id
    const locked=execute(filled,{type:'SetPropLocked',deckId,propId:prop.id,locked:true})
    expect(prepareEditorTransaction(locked,{commands:[{type:'OrganizeLayers',deckId}]})).toMatchObject({status:'rejected',candidate:locked})
    const organized=execute(filled,{type:'OrganizeLayers',deckId})
    expect(organized.props!.every(value=>value.origin===undefined && value.layerId!==prop.layerId)).toBe(true)
    const rerolled=execute(organized,furnish(organized,'regenerate',[id('room-a')],'organized-reroll'))
    for (const retained of organized.props!) expect(rerolled.props!.find(value=>value.id===retained.id)).toEqual(retained)
  })
  it('avoids prefix collisions and retains previous generated contents when no new layout fits',()=>{
    const source=fixture(),deckId=source.decks[0].id
    const reserved=execute(source,{type:'CreateProp',deckId,prop:{id:id('reserved-0-interior-0'),templateId:'chair',name:'Manual',roomId:id('room-b'),position:{x:U,y:U},width:128,height:128,rotation:0,visibility:'player'}})
    const filled=execute(reserved,furnish(reserved,'fill',[id('room-a')],'reserved'))
    expect(new Set(filled.props!.map(prop=>prop.id)).size).toBe(filled.props!.length)
    expect(filled.props!.find(prop=>prop.id==='reserved-0-interior-0')).toEqual(reserved.props![0])
    const blank=createBlankCanonicalDocument('tiny-old')
    const tiny=execute(blank,{type:'CreateRoom',deckId:blank.decks[0].id,roomId:id('tiny'),name:'Old room',roomType:'generic',geometry:{kind:'rect',x:U,y:U,width:U,height:U}},
      {type:'CreateProp',deckId:blank.decks[0].id,prop:{id:id('old-prop'),templateId:'chair',name:'Old generated',roomId:id('tiny'),position:{x:U/2,y:U/2},width:128,height:128,rotation:0,visibility:'player'}})
    const old=normalizeEditorDocument({...tiny,props:tiny.props!.map(prop=>({...prop,origin:'interior' as const}))})
    const result=prepareEditorTransaction(old,{commands:[furnish(old,'regenerate',[id('tiny')])]})
    expect(result.status).toBe('noop')
    expect(serializeEditorProject(result.candidate)).toBe(serializeEditorProject(old))
  })
  it('keeps old serialization exact and rejects unsupported origins',()=>{
    const source=fixture(),original=serializeEditorProject(source),parsed=parseEditorProjectJson(original)
    expect(parsed.ok).toBe(true)
    if(parsed.ok) expect(serializeEditorProject(parsed.document)).toBe(original)
    const generated=JSON.parse(serializeEditorProject(execute(source,furnish(source))))
    generated.props[0].origin='manual-forged'
    expect(parseEditorProjectJson(JSON.stringify(generated)).ok).toBe(false)
  })
  it('opts in applied generation without furnishing files opened from disk',()=>{
    const source=fixture(),store=createEditorStore()
    store.getState().loadDocumentBaseline(createBlankCanonicalDocument('before'))
    expect(store.getState().autoFurnishNewRooms).toBe(false)
    store.getState().setAutoFurnishNewRooms(true)
    expect(applyGeneratedMapToEditor(store,source).status).toBe('ready')
    expect(store.getState().document!.props!.length).toBeGreaterThan(2)
    expect(store.getState().history).toHaveLength(1)
    store.getState().undo();expect(store.getState().document!.id).toBe('before')
    const opened=openCanonicalDocumentJson(store,serializeEditorProject(source))
    expect(opened.ok).toBe(true)
    expect(store.getState().document!.props).toBeUndefined()
    expect(store.getState().history).toHaveLength(0)
  })
})
