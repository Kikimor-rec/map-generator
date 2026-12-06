import { nudgeCanonicalFocusedObject } from '../../ui/canvas/canonicalSelectionActions'
import { createBlankCanonicalDocument } from '../../store/editorDocumentController'
import { describe, expect, it } from 'vitest'
import { stableId, type MapDocumentV2 } from '../mapDocumentV2'
import { normalizedDocumentJson } from '../documentFingerprint'
import { normalizeEditorDocument, type EditorDocument } from '../editorDocument'
import { prepareEditorTransaction, type EditorCommand } from '../editorCommands'
import { createDirectRerouteFixture, canonicalRectangle } from '../../testing/canonicalRoutingFixtures'
import { parseEditorProjectJson, serializeEditorProject } from '../../persistence/editorProjectPersistence'
import { createEditorStore, useEditorStore } from '../../store/editorStore'
import { objectsSelection, toggleObjectSelection } from '../../store/editorSelection'

const id=stableId, deckId=id('deck-main')
function fixture(): EditorDocument {
  const map=createDirectRerouteFixture()
  return normalizeEditorDocument({...map,decks:[{...map.decks[0],facilityEnvelope:{...map.decks[0].facilityEnvelope,geometry:canonicalRectangle(0,0,16384,16384)},layers:[...map.decks[0].layers,{id:id('labels'),role:'labels',name:'Labels',order:3,visible:true,locked:false,opacity:1,elements:[]}]}],annotations:[{id:id('note'),deckId,layerId:id('labels'),text:'Public label',position:{x:512,y:4096},width:1024,fontSize:256,visibility:'player'}]})
}
const refs=(...names:string[])=>names.map(name=>({kind:'room' as const,id:id(name)}))
const group=(members=refs('room-left','room-right')):EditorCommand=>({type:'CreateGroup',deckId,groupId:id('crew-group'),name:' Crew module ',members})
function ready(document:EditorDocument,command:EditorCommand):EditorDocument {
  const result=prepareEditorTransaction(document,{commands:[command]})
  if(result.status!=='ready') throw new Error(result.status==='rejected'?result.message:'Unexpected noop')
  return result.candidate
}

describe('persistent canonical user groups',()=>{
  it('creates/renames/ungroups as metadata without changing generator geometry',()=>{
    const base=fixture(),before=normalizedDocumentJson(base)
    const grouped=ready(base,group())
    expect(grouped.groups).toEqual([{id:'crew-group',deckId,name:'Crew module',members:refs('room-left','room-right')}])
    expect(grouped.decks).toEqual(base.decks)
    expect(normalizedDocumentJson(base)).toBe(before)
    const renamed=ready(grouped,{type:'RenameGroup',deckId,groupId:id('crew-group'),name:'Navigation'})
    expect(renamed.groups?.[0].name).toBe('Navigation')
    expect(prepareEditorTransaction(renamed,{commands:[{type:'RenameGroup',deckId,groupId:id('crew-group'),name:' Navigation '}]}).status).toBe('noop')
    const ungrouped=ready(renamed,{type:'Ungroup',deckId,groupIds:[id('crew-group')]})
    expect(ungrouped.groups).toBeUndefined()
    expect(normalizedDocumentJson(ungrouped)).toBe(before)
  })
  it('validates references, IDs, bounds, non-nesting and disjoint membership',()=>{
    const base=fixture()
    for(const command of [group(refs('missing','room-right')),group(refs('room-left','room-left')),
      {...group(),groupId:id('note')},{...group(),name:' '.repeat(5)},{...group(),name:'x'.repeat(129)}] as EditorCommand[])
      expect(prepareEditorTransaction(base,{commands:[command]})).toMatchObject({status:'rejected',candidate:base})
    const grouped=ready(base,group())
    for(const groups of [
      [{...grouped.groups![0],members:[{kind:'room',id:'route-direct'}]}],
      [{...grouped.groups![0],deckId:'other-deck'}],
      [{...grouped.groups![0],members:[...refs('room-left'),{kind:'group',id:'crew-group'}]}],
      [grouped.groups![0],{...grouped.groups![0],id:'overlap'}],
      Array.from({length:257},(_,i)=>({...grouped.groups![0],id:'group-'+i})),
      [{...grouped.groups![0],members:Array(4097).fill(refs('room-left')[0])}],
    ]) expect(()=>normalizeEditorDocument({...base,groups} as unknown as EditorDocument)).toThrow()
  })
  it('merges complete groups but rejects partial regrouping without data loss',()=>{
    const base=ready(fixture(),group())
    const merged=ready(base,{type:'CreateGroup',deckId,groupId:id('merged'),name:'Merged',members:[...refs('room-left','room-right'),{kind:'annotation',id:id('note')}]})
    expect(merged.groups).toHaveLength(1)
    expect(merged.groups?.[0].id).toBe('merged')
    expect(prepareEditorTransaction(base,{commands:[{type:'CreateGroup',deckId,groupId:id('partial'),name:'Partial',members:[...refs('room-left'),{kind:'annotation',id:id('note')}]}]})).toMatchObject({status:'rejected',candidate:base})
  })
  it('prunes deleted members and empty groups; Undo/Redo recover exact membership',()=>{
    const store=createEditorStore(),base=ready(fixture(),group())
    store.getState().loadDocumentBaseline(base)
    expect(store.getState().executeTransaction({commands:[{type:'DeleteRoom',deckId,roomId:id('room-left')}]}).status).toBe('ready')
    expect(store.getState().document?.groups?.[0].members).toEqual(refs('room-right'))
    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(normalizedDocumentJson(base))
    expect(store.getState().redo()).toBe(true)
    expect(store.getState().executeTransaction({commands:[{type:'DeleteRoom',deckId,roomId:id('room-right')}]}).status).toBe('ready')
    expect(store.getState().document?.groups).toBeUndefined()
  })
  it('duplicates complete groups with fresh remapped members; partial copies stay independent',()=>{
    const base=ready(fixture(),group())
    const copy=(members=refs('room-left','room-right')):EditorCommand=>({type:'DuplicateObjects',deckId,entities:members,idPrefix:id('copy'),delta:{x:0,y:4096}})
    const next=ready(base,copy())
    expect(next.groups).toHaveLength(2)
    expect(next.groups?.[0]).toEqual(base.groups?.[0])
    expect(next.groups?.[1].id).not.toBe(base.groups?.[0].id)
    expect(next.groups?.[1].members.map(member=>member.id)).toEqual(next.decks[0].rooms.slice(2).map(room=>room.id))
    expect(ready(base,copy(refs('room-left'))).groups).toEqual(base.groups)
  })
  it('uses v4 only for groups and preserves legacy/v3 bytes and public generator contract',()=>{
    const base=fixture(),old=serializeEditorProject(base),grouped=ready(base,group())
    const json=serializeEditorProject(grouped),raw=JSON.parse(json)
    expect(raw.schemaVersion).toBe(4)
    expect(raw.props).toEqual([])
    expect(raw.map.groups).toBeUndefined()
    const parsed=parseEditorProjectJson(json)
    expect(parsed.ok).toBe(true)
    if(parsed.ok) expect(serializeEditorProject(parsed.document)).toBe(json)
    expect(serializeEditorProject(ready(grouped,{type:'Ungroup',deckId,groupIds:[id('crew-group')]}))).toBe(old)
    for(const patch of [{groups:[{...raw.groups[0],extra:true}]},{groups:[{...raw.groups[0],members:[{kind:'room',id:'missing'}]}]},{schemaVersion:3}])
      expect(parseEditorProjectJson(JSON.stringify({...raw,...patch})).ok).toBe(false)
    const {annotations:_annotations,...map}=base
    const rawMap=serializeEditorProject(map as MapDocumentV2)
    expect(JSON.parse(rawMap).format).toBe(base.format)
  })
  it('grouping generated objects makes them manual and preserves v3/v4 privacy and reroll identity',()=>{
    const blank=createBlankCanonicalDocument('group-props'),did=blank.decks[0].id
    const room=ready(blank,{type:'CreateRoom',deckId:did,roomId:id('room'),name:'Bridge',roomType:'bridge',geometry:{kind:'rect',x:4096,y:4096,width:8192,height:8192}})
    const fill:EditorCommand={type:'FurnishRooms',deckId:did,roomIds:[id('room')],seed:17,mode:'fill',idPrefix:id('interior')}
    const furnished=ready(room,fill),legacy=serializeEditorProject(furnished)
    expect(JSON.parse(legacy).schemaVersion).toBe(3)
    const refs=furnished.props!.slice(0,2).map(prop=>({kind:'prop' as const,id:prop.id}))
    const grouped=ready(furnished,{type:'CreateGroup',deckId:did,groupId:id('props-group'),name:'Workstation',members:refs})
    for(const ref of refs) expect(grouped.props!.find(prop=>prop.id===ref.id)?.origin).toBeUndefined()
    const rerolled=ready(grouped,{...fill,mode:'regenerate',idPrefix:id('reroll')})
    for(const ref of refs) expect(rerolled.props!.find(prop=>prop.id===ref.id)).toEqual(grouped.props!.find(prop=>prop.id===ref.id))
    expect(rerolled.groups).toEqual(grouped.groups)
    const parsed=parseEditorProjectJson(serializeEditorProject(grouped))
    expect(parsed.ok).toBe(true)
    if(parsed.ok) expect(parsed.document.props).toEqual(grouped.props)
    const legacyParsed=parseEditorProjectJson(legacy)
    expect(legacyParsed.ok).toBe(true)
    if(legacyParsed.ok) expect(serializeEditorProject(legacyParsed.document)).toBe(legacy)
  })
  it('group metadata respects project content locks; grouped movement respects member locks atomically',()=>{
    const base=fixture(),locked=normalizeEditorDocument({...base,locks:[{id:id('content-lock'),scope:'content',target:{kind:'document'}}]})
    expect(prepareEditorTransaction(locked,{commands:[group()]})).toMatchObject({status:'rejected',candidate:locked})
    const grouped=ready(base,group())
    const protectedMap=normalizeEditorDocument({...grouped,locks:[{id:id('member-lock'),scope:'geometry',target:{kind:'entity',deckId,entityKind:'room',entityId:id('room-right')}}]})
    expect(prepareEditorTransaction(protectedMap,{commands:[{type:'MoveObjects',deckId,roomIds:[id('room-left'),id('room-right')],annotationIds:[],delta:{x:0,y:512}}]})).toMatchObject({status:'rejected',candidate:protectedMap})
  })
  it('keyboard-focused unselected Props expand their group before movement',()=>{
    const blank=createBlankCanonicalDocument('focus-group'),did=blank.decks[0].id,layerId=blank.decks[0].layers.find(layer=>layer.role==='props')!.id
    const props=['p1','p2'].map((name,index)=>({id:id(name),deckId:did,layerId,templateId:'terminal',name,position:{x:4096+index*4096,y:4096},width:256,height:256,rotation:0,visibility:'player' as const}))
    const grouped=normalizeEditorDocument({...blank,props,groups:[{id:id('focus'),deckId:did,name:'Focus',members:props.map(prop=>({kind:'prop' as const,id:prop.id}))}]})
    useEditorStore.getState().loadDocumentBaseline(grouped)
    expect(useEditorStore.getState().selection).toBeNull()
    expect(nudgeCanonicalFocusedObject({kind:'prop',id:id('p1')},1024,0)?.status).toBe('ready')
    expect(useEditorStore.getState().document!.props!.map(prop=>prop.position.x)).toEqual([5120,9216])
    expect(useEditorStore.getState().history).toHaveLength(1)
    useEditorStore.getState().setEditGroupMembers(true)
    useEditorStore.getState().setSelection(null)
    expect(nudgeCanonicalFocusedObject({kind:'prop',id:id('p1')},1024,0)?.status).toBe('ready')
    expect(useEditorStore.getState().document!.props!.map(prop=>prop.position.x)).toEqual([6144,9216])
  })
  it('selects/toggles complete groups; individual mode and history preserve intended selection',()=>{
    const base=ready(fixture(),group()),store=createEditorStore()
    store.getState().loadDocumentBaseline(base)
    store.getState().setSelection(objectsSelection(refs('room-left')))
    expect(store.getState().selection?.ids).toEqual(['room-left','room-right'])
    expect(store.getState().history).toHaveLength(0)
    expect(toggleObjectSelection(base,deckId,store.getState().selection,{kind:'room',id:id('room-right')})).toBeNull()
    store.getState().setEditGroupMembers(true)
    store.getState().setSelection(objectsSelection(refs('room-left')))
    expect(store.getState().selection?.ids).toEqual(['room-left'])
    store.getState().setEditGroupMembers(false)
    expect(store.getState().selection?.ids).toEqual(['room-left','room-right'])
  })
})
