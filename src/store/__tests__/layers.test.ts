import { describe, expect, it } from 'vitest'
import { createEditorStore } from '../editorStore'
import { createBlankCanonicalDocument, saveCanonicalDocument, openCanonicalDocumentJson } from '../editorDocumentController'
import { createMapDocumentV2, stableId } from '../../domain/mapDocumentV2'
import { getEntityLayerState, getRoomLabelLayerState } from '../../domain/editorLayers'
import { normalizedDocumentJson } from '../../domain/documentFingerprint'
const id = stableId
function setup(legacy = false) {
  const store = createEditorStore()
  const blank = createBlankCanonicalDocument('layers', 'Layers')
  const document = legacy ? createMapDocumentV2({ ...blank, decks: blank.decks.map(deck => ({ ...deck, layers: [{
    id: 'legacy-layer', role: 'architecture', name: 'Architecture', visible: true, locked: false, opacity: 1, order: 0,
    elements: [{ kind: 'envelope', id: deck.facilityEnvelope.id }],
  }] })) }) : blank
  store.getState().loadDocumentBaseline(document)
  const deckId = store.getState().document!.decks[0].id
  return { store, deckId, run: (command: import('../../domain/editorCommands').EditorCommand) => store.getState().executeTransaction({ commands: [command] }) }
}
describe('canonical layer transactions', () => {
  it('creates, renames, hides and reorders layers through history; exact save/open preserves settings', () => {
    const { store, deckId, run } = setup()
    const before = normalizedDocumentJson(store.getState().document!)
    expect(run({ type: 'CreateLayer', deckId, layerId: id('custom'), name: 'Терминалы', role: 'label' }).status).toBe('ready')
    expect(run({ type: 'UpdateLayer', deckId, layerId: id('custom'), patch: { name: 'Связь', visible: false, opacity: .35, locked: true } }).status).toBe('ready')
    const saved = saveCanonicalDocument(store)
    const other = createEditorStore(); expect(openCanonicalDocumentJson(other, saved).ok).toBe(true)
    expect(saveCanonicalDocument(other)).toBe(saved)
    const ids = store.getState().document!.decks[0].layers.map(layer => layer.id).reverse()
    expect(run({ type: 'ReorderLayers', deckId, layerIds: ids }).status).toBe('ready')
    expect([...store.getState().document!.decks[0].layers].sort((a,b)=>a.order-b.order).map(layer=>layer.id)).toEqual(ids)
    store.getState().undo(); store.getState().undo(); store.getState().undo()
    expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    expect(store.getState().redo()).toBe(true)
  })
  it('keeps locked-layer controls reversible but prevents object edits, moves into locked layers and nonempty deletion', () => {
    const { store, deckId, run } = setup()
    expect(run({ type:'CreateRoom', deckId, roomId:id('room'), name:'Room', roomType:'lab',geometry:{kind:'rect',x:1024,y:1024,width:2048,height:2048} }).status).toBe('ready')
    expect(run({ type:'CreateLayer', deckId,layerId:id('custom'),name:'Custom',role:'vector' }).status).toBe('ready')
    expect(run({ type:'AssignToLayer',deckId,layerId:id('custom'),entities:[{kind:'room',id:id('room')}] }).status).toBe('ready')
    expect(run({ type:'DeleteLayer',deckId,layerId:id('custom') }).status).toBe('rejected')
    expect(run({ type:'UpdateLayer',deckId,layerId:id('custom'),patch:{locked:true} }).status).toBe('ready')
    const before=saveCanonicalDocument(store), count=store.getState().history.length
    expect(run({type:'MoveRoom',deckId,roomId:id('room'),delta:{x:1024,y:0}}).status).toBe('rejected')
    expect(run({type:'AssignToLayer',deckId,layerId:store.getState().document!.decks[0].layers[0].id,entities:[{kind:'room',id:id('room')}]}).status).toBe('rejected')
    expect(saveCanonicalDocument(store)).toBe(before); expect(store.getState().history).toHaveLength(count)
    expect(run({type:'UpdateLayer',deckId,layerId:id('custom'),patch:{locked:false,visible:false,opacity:0}}).status).toBe('ready')
    expect(getEntityLayerState(store.getState().document!.decks[0],'room','room').visible).toBe(false)
  })
  it('rejects malformed, duplicate and partial commands atomically and treats an unchanged setting as no-op', () => {
    const { store, deckId, run } = setup(), layerId=store.getState().document!.decks[0].layers[0].id
    const before=saveCanonicalDocument(store)
    expect(run({type:'UpdateLayer',deckId,layerId,patch:{visible:true}}).status).toBe('noop')
    for(const opacity of [NaN,-1,1.1])expect(run({type:'UpdateLayer',deckId,layerId,patch:{opacity}}).status).toBe('rejected')
    expect(run({type:'CreateLayer',deckId,layerId,name:'Duplicate',role:'vector'}).status).toBe('rejected')
    expect(run({type:'ReorderLayers',deckId,layerIds:[]}).status).toBe('rejected')
    expect(store.getState().executeTransaction({commands:[{type:'CreateLayer',deckId,layerId:id('new'),name:'New',role:'vector'}, {type:'DeleteLayer',deckId,layerId:id('missing')}]}).status).toBe('rejected')
    expect(saveCanonicalDocument(store)).toBe(before)
  })
  it('organizes legacy architecture memberships and private notes without changing geometry or IDs, with exact undo', () => {
    const {store,deckId,run}=setup(true)
    expect(run({type:'CreateAnnotation',deckId,annotation:{id:id('secret'),text:'GM_SECRET',visibility:'gm',position:{x:1024,y:1024},width:4096,fontSize:256}}).status).toBe('ready')
    const before=saveCanonicalDocument(store)
    expect(run({type:'OrganizeLayers',deckId}).status).toBe('ready')
    const doc=store.getState().document!, deck=doc.decks[0]
    expect(deck.layers.some(layer=>layer.role==='rooms')).toBe(true)
    expect(getRoomLabelLayerState(deck,'irrelevant').visible).toBe(true)
    expect(deck.layers.find(layer=>layer.id===doc.annotations![0].layerId)?.role).toBe('notes')
    expect(doc.annotations![0].visibility).toBe('gm')
    store.getState().undo();expect(saveCanonicalDocument(store)).toBe(before)
  })
  it('respects explicit locks and rejects locked targets and partial assignments atomically', () => {
    const { store, deckId, run } = setup()
    expect(run({type:'CreateRoom',deckId,roomId:id('room'),name:'Room',roomType:'lab',geometry:{kind:'rect',x:1024,y:1024,width:2048,height:2048}}).status).toBe('ready')
    const rooms = store.getState().document!.decks[0].layers.find(layer=>layer.role==='rooms')!
    const target = id('target')
    run({type:'CreateLayer',deckId,layerId:target,name:'Target',role:'vector'})
    run({type:'UpdateLayer',deckId,layerId:target,patch:{locked:true}})
    expect(run({type:'AssignToLayer',deckId,layerId:target,entities:[{kind:'room',id:id('room')}]}).status).toBe('rejected')
    run({type:'UpdateLayer',deckId,layerId:target,patch:{locked:false}})
    const before=saveCanonicalDocument(store)
    expect(run({type:'AssignToLayer',deckId,layerId:target,entities:[{kind:'room',id:id('room')},{kind:'door',id:id('missing')}]}).status).toBe('rejected')
    expect(saveCanonicalDocument(store)).toBe(before)
    const document=store.getState().document!
    store.getState().loadDocumentBaseline({...document, locks:[{id:id('lock'),scope:'geometry',target:{kind:'entity',deckId,entityKind:'layer',entityId:rooms.id}}]})
    expect(run({type:'UpdateLayer',deckId,layerId:rooms.id,patch:{locked:false}}).status).toBe('rejected')
    expect(run({type:'AssignToLayer',deckId,layerId:target,entities:[{kind:'room',id:id('room')}]}).status).toBe('rejected')
    expect(run({type:'MoveRoom',deckId,roomId:id('room'),delta:{x:1024,y:0}}).status).toBe('rejected')
    expect(store.getState().history).toHaveLength(0)
  })
  it('solos Labels in one undo step and never silently creates objects in hidden or incompatible layers', () => {
    const {store,deckId,run}=setup()
    const deck=store.getState().document!.decks[0], labels=deck.layers.find(layer=>layer.role==='labels')!
    const before=saveCanonicalDocument(store)
    expect(store.getState().executeTransaction({commands:deck.layers.map(layer=>({type:'UpdateLayer' as const,deckId,layerId:layer.id,patch:{visible:layer.id===labels.id}}))}).status).toBe('ready')
    expect(store.getState().history).toHaveLength(1)
    expect(getRoomLabelLayerState(store.getState().document!.decks[0],'room').visible).toBe(true)
    expect(run({type:'CreateRoom',deckId,roomId:id('room'),name:'Room',roomType:'lab',geometry:{kind:'rect',x:1024,y:1024,width:2048,height:2048}}).status).toBe('rejected')
    store.getState().undo();expect(saveCanonicalDocument(store)).toBe(before)
    expect(run({type:'CreateRoom',deckId,roomId:id('room'),name:'Room',roomType:'lab',geometry:{kind:'rect',x:1024,y:1024,width:2048,height:2048}}).status).toBe('ready')
    expect(run({type:'AssignToLayer',deckId,layerId:labels.id,entities:[{kind:'room',id:id('room')}]}).status).toBe('rejected')
    expect(run({type:'DeleteLayer',deckId,layerId:labels.id}).status).toBe('rejected')
  })
  it('preserves hidden legacy state during organization and assigns previously unowned geometry', () => {
    const {store,deckId,run}=setup(true)
    const document=store.getState().document!, deck=document.decks[0]
    store.getState().loadDocumentBaseline({...document,decks:[{...deck,layers:deck.layers.map(layer=>({...layer,elements:[],visible:false,opacity:.4}))}]})
    const before=saveCanonicalDocument(store)
    expect(run({type:'OrganizeLayers',deckId}).status).toBe('ready')
    const organized=store.getState().document!.decks[0]
    expect(getEntityLayerState(organized,'envelope',deck.facilityEnvelope.id)).toMatchObject({visible:false,opacity:0})
    expect(organized.layers.find(layer=>layer.role==='background')!.elements).toContainEqual({kind:'envelope',id:deck.facilityEnvelope.id})
    expect(organized.layers.find(layer=>layer.role==='background')!.opacity).toBe(.4)
    store.getState().undo();expect(saveCanonicalDocument(store)).toBe(before)
  })

  it.each(['document','deck'] as const)('preserves %s style locks across layer settings and reorder', kind => {
    const {store,deckId,run}=setup()
    const document=store.getState().document!, layerId=document.decks[0].layers[0].id
    store.getState().loadDocumentBaseline({...document,locks:[{id:id('style-lock'),scope:'style',target:kind==='document'?{kind}:{kind,deckId}}]})
    const before=saveCanonicalDocument(store)
    expect(run({type:'UpdateLayer',deckId,layerId,patch:{opacity:.2}}).status).toBe('rejected')
    expect(run({type:'ReorderLayers',deckId,layerIds:document.decks[0].layers.map(layer=>layer.id).reverse()}).status).toBe('rejected')
    expect(saveCanonicalDocument(store)).toBe(before);expect(store.getState().history).toHaveLength(0)
  })

})
