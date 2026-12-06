import { describe, expect, it } from 'vitest'
import { createBlankCanonicalDocument } from '../../store/editorDocumentController'
import { createEditorStore } from '../../store/editorStore'
import { parseEditorProjectJson, serializeEditorProject } from '../../persistence/editorProjectPersistence'
import { prepareEditorTransaction, type EditorCommand } from '../editorCommands'
import { normalizeEditorDocument, type EditorDocument } from '../editorDocument'
import { emptyRichText, emptyRoomNotes } from '../editorNotes'
import { mapDeckStableIds, stableId, type MapLock, type LockScope } from '../mapDocumentV2'

const id = stableId
const create = (deckId: string, newDeckId = 'second', level = 2): EditorCommand => ({
  type: 'CreateDeck', deckId: id(deckId), newDeckId: id(newDeckId), name: 'Engineering', level,
})
function ready(base: EditorDocument, ...commands: EditorCommand[]): EditorDocument {
  const result = prepareEditorTransaction(base, { commands })
  expect(result.status, result.status === 'rejected' ? result.message : '').toBe('ready')
  return result.candidate
}
function fixture(): EditorDocument {
  const base = createBlankCanonicalDocument('deck-test'), deck = base.decks[0]
  const room = { id: id('room'), type: 'storage', name: 'Cargo', ports: [],
    geometry: { kind: 'rect' as const, x: 4096, y: 4096, width: 8192, height: 8192 } }
  return normalizeEditorDocument({ ...base, decks: [{ ...deck, rooms: [room], layers: deck.layers.map(layer =>
    layer.role === 'rooms' ? { ...layer, elements: [{ kind: 'room' as const, id: room.id }] } : layer),
    structuralVoids: [{ id: id('shaft'), kind: 'shaft', traversable: false, visibleToPlayer: true,
      geometry: { polygons: [{ outer: [{x:20480,y:20480},{x:22528,y:20480},{x:22528,y:22528},{x:20480,y:22528}], holes: [] }] } }],
  }], annotations: [{ id: id('label'), deckId: deck.id, layerId: deck.layers.find(l => l.role === 'labels')!.id,
    text: 'Cargo', position: {x:1024,y:1024}, width:4096,fontSize:512,visibility:'player',roomId:room.id }],
  props: [{ id:id('chair'),deckId:deck.id,layerId:deck.layers.find(l=>l.role==='props')!.id,
    templateId:'chair',name:'Chair',position:{x:2048,y:2048},width:512,height:512,rotation:0,visibility:'gm',roomId:room.id }],
  groups: [{id:id('cargo-group'),deckId:deck.id,name:'Cargo',members:[{kind:'room',id:room.id},{kind:'prop',id:id('chair')}]}],
  roomNotes:[{...emptyRoomNotes(),deckId:deck.id,roomId:room.id,purpose:'Cargo bay'}],
  notebook:{gm:{type:'doc',content:[{type:'paragraph',content:[{type:'roomReference',attrs:{deckId:deck.id,roomId:room.id}}]}]},player:emptyRichText()},
  })
}

describe('canonical deck authoring', () => {
  it('creates an empty deck with independent footprint IDs and standard layers, preserving all source data', () => {
    const base=fixture(),before=serializeEditorProject(base),next=ready(base,create(base.decks[0].id))
    expect(next.decks[0]).toEqual(base.decks[0])
    const deck=next.decks[1]
    expect(deck).toMatchObject({id:'second',name:'Engineering',level:2,rooms:[],routes:[],doors:[],junctions:[],zonePolygons:[]})
    expect(deck.pressure).toBeUndefined()
    expect(deck.facilityEnvelope.geometry).toEqual(base.decks[0].facilityEnvelope.geometry)
    expect(deck.structuralVoids[0]).toMatchObject({...base.decks[0].structuralVoids[0],id:expect.any(String)})
    const old=new Set([base.id,...base.decks.map(d=>d.id),...base.decks.flatMap(mapDeckStableIds),...(base.groups??[]).map(g=>g.id)])
    expect([deck.id,...mapDeckStableIds(deck)].some(value=>old.has(value))).toBe(false)
    expect(deck.layers.map(l=>l.role)).toEqual(['background','routes','rooms','props','labels','notes','networks','overlays'])
    expect(deck.layers.find(l=>l.role==='background')?.elements).toEqual([{kind:'envelope',id:deck.facilityEnvelope.id},{kind:'structuralVoid',id:deck.structuralVoids[0].id}])
    expect(next.annotations).toEqual(base.annotations)
    expect(next.props).toEqual(base.props)
    expect(serializeEditorProject(base)).toBe(before)
  })
  it('avoids all existing IDs, including metadata names matching generated IDs', () => {
    const base=fixture(),collision=normalizeEditorDocument({...base,groups:[{...base.groups![0],id:id('second:layer:rooms')}]})
    const next=ready(collision,create(collision.decks[0].id))
    expect(next.decks[1].layers.find(l=>l.role==='rooms')!.id).not.toBe('second:layer:rooms')
    for(const newDeckId of [base.id,base.decks[0].id,'room','label','chair','cargo-group','shaft'])
      expect(prepareEditorTransaction(base,{commands:[create(base.decks[0].id,newDeckId)]})).toMatchObject({status:'rejected',candidate:base})
  })
  it('validates names, safe integer levels, duplicates and the new-deck limit without breaking legacy imports', () => {
    const base=fixture(),command=create(base.decks[0].id)
    for(const patch of [{name:' '},{name:'x'.repeat(121)},{level:1},{level:1.5},{level:Number.MAX_SAFE_INTEGER+1}])
      expect(prepareEditorTransaction(base,{commands:[{...command,...patch} as EditorCommand]})).toMatchObject({status:'rejected',candidate:base})
    let many=base
    for(let n=2;n<=16;n++) many=ready(many,create(base.decks[0].id,`deck-${n}`,n))
    expect(prepareEditorTransaction(many,{commands:[create(base.decks[0].id,'deck-17',17)]}).status).toBe('rejected')
    const imported=normalizeEditorDocument({...many,decks:[...many.decks,{...many.decks[1],id:id('legacy-extra'),level:2}]})
    expect(parseEditorProjectJson(serializeEditorProject(imported)).ok).toBe(true)
  })
  it('renames/changes levels and reorders tabs independently, with genuine no-ops', () => {
    const base=fixture(),two=ready(base,create(base.decks[0].id))
    const details:EditorCommand={type:'UpdateDeckDetails',deckId:id('second'),name:' Lower engineering ',level:-1}
    const named=ready(two,details)
    expect(named.decks[1]).toMatchObject({name:'Lower engineering',level:-1})
    expect(prepareEditorTransaction(named,{commands:[details]}).status).toBe('noop')
    expect(prepareEditorTransaction(named,{commands:[{...details,level:1}]}).status).toBe('rejected')
    const ordered=ready(named,{type:'ReorderDeck',deckId:id('second'),direction:'earlier'})
    expect(ordered.decks.map(d=>[d.id,d.level])).toEqual([['second',-1],[base.decks[0].id,1]])
    expect(prepareEditorTransaction(ordered,{commands:[{type:'ReorderDeck',deckId:id('second'),direction:'earlier'}]}).status).toBe('noop')
    expect(ready(ordered,{type:'ReorderDeck',deckId:id('second'),direction:'later'})).toEqual(named)
  })
  it('deletes one complete deck and its metadata; preserves notebook references and exact Undo/Redo', () => {
    const base=fixture(),two=ready(base,create(base.decks[0].id)),store=createEditorStore()
    store.getState().loadDocumentBaseline(two)
    const before=serializeEditorProject(two)
    expect(store.getState().executeTransaction({commands:[{type:'DeleteDeck',deckId:base.decks[0].id}]}).status).toBe('ready')
    const next=store.getState().document!
    expect(next.decks.map(d=>d.id)).toEqual(['second'])
    for(const key of ['annotations','roomNotes','props','groups'] as const) expect(next[key]).toBeUndefined()
    expect(next.notebook).toEqual(two.notebook)
    expect(store.getState().undo()).toBe(true)
    expect(serializeEditorProject(store.getState().document!)).toBe(before)
    expect(store.getState().redo()).toBe(true)
    expect(store.getState().document).toEqual(next)
    expect(prepareEditorTransaction(next,{commands:[{type:'DeleteDeck',deckId:id('second')}]}).status).toBe('rejected')
  })
  it.each(['geometry','content','connections','routes','hull','style'] as LockScope[])('protects deck deletion under %s locks at every target scope', scope => {
    const base=fixture(),two=ready(base,create(base.decks[0].id)),deck=base.decks[0]
    for(const target of [{kind:'document' as const},{kind:'deck' as const,deckId:deck.id},
      {kind:'entity' as const,deckId:deck.id,entityKind:'room' as const,entityId:id('room')},
      {kind:'entity' as const,deckId:deck.id,entityKind:'structuralVoid' as const,entityId:id('shaft')}]) {
      const lock:MapLock={id:id('lock'),scope,target},locked=normalizeEditorDocument({...two,locks:[lock]})
      expect(prepareEditorTransaction(locked,{commands:[{type:'DeleteDeck',deckId:deck.id}]})).toMatchObject({status:'rejected',candidate:locked})
    }
  })
  it('rejects deletion of locked furniture or any locked layer, including empty layers', () => {
    const base=fixture(),two=ready(base,create(base.decks[0].id))
    const own=normalizeEditorDocument({...two,props:two.props!.map(p=>({...p,locked:true}))})
    const layer=normalizeEditorDocument({...two,decks:two.decks.map((d,i)=>i?d:{...d,layers:d.layers.map(l=>l.role==='networks'?{...l,locked:true}:l)})})
    for(const locked of [own,layer]) expect(prepareEditorTransaction(locked,{commands:[{type:'DeleteDeck',deckId:base.decks[0].id}]})).toMatchObject({status:'rejected',candidate:locked})
  })
  it('allows copying a protected source footprint but protects document authoring locks', () => {
    const base=fixture(),deck=base.decks[0]
    const locked=normalizeEditorDocument({...base,locks:[{id:id('lock'),scope:'geometry',target:{kind:'deck',deckId:deck.id}}]})
    expect(ready(locked,create(deck.id)).locks).toEqual(locked.locks)
    const global=normalizeEditorDocument({...base,locks:[{id:id('lock'),scope:'content',target:{kind:'document'}}]})
    expect(prepareEditorTransaction(global,{commands:[create(deck.id)]}).status).toBe('rejected')
  })
  it('clears selection/hover after deletion instead of retargeting repeated imported entity IDs', () => {
    const base=fixture(),two=ready(base,create(base.decks[0].id))
    const repeated=normalizeEditorDocument({...two,decks:two.decks.map((d,i)=>i?{...d,rooms:base.decks[0].rooms}:d)})
    const store=createEditorStore();store.getState().loadDocumentBaseline(repeated)
    store.getState().setSelection({kind:'room',ids:[id('room')]});store.getState().setHover({kind:'room',id:id('room')})
    expect(store.getState().executeTransaction({commands:[{type:'DeleteDeck',deckId:base.decks[0].id}]}).status).toBe('ready')
    expect(store.getState()).toMatchObject({activeDeckId:'second',selection:null,hover:null})
  })
  it('cancels unfinished previews when switching decks and round-trips authored decks without a new schema', () => {
    const base=fixture(),two=ready(base,create(base.decks[0].id)),store=createEditorStore()
    store.getState().loadDocumentBaseline(two)
    store.getState().beginPreview({commands:[{type:'MoveRoom',deckId:base.decks[0].id,roomId:id('room'),delta:{x:1024,y:0}}]})
    expect(store.getState().preview).not.toBeNull()
    store.getState().setActiveDeckId(id('second'))
    expect(store.getState().preview).toBeNull()
    expect(store.getState().document).toEqual(two)
    const json=serializeEditorProject(two),parsed=parseEditorProjectJson(json)
    expect(parsed.ok).toBe(true)
    if(parsed.ok) expect(serializeEditorProject(parsed.document)).toBe(json)
  })
})
