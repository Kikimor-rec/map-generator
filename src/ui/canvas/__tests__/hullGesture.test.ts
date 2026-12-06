import { describe, expect, it } from 'vitest'
import { createEditorStore } from '../../../store/editorStore'
import { createMapDocumentV2, stableId } from '../../../domain/mapDocumentV2'
import { normalizedDocumentJson } from '../../../domain/documentFingerprint'
import { createHullGestureAdapter } from '../hullGesture'
import { addHullBay, offsetHullPoints, removeHullCorner, splitHullEdge } from '../hullEditing'
import { createBlankCanonicalDocument } from '../../../store/editorDocumentController'
import { serializeEditorProject } from '../../../persistence/editorProjectPersistence'
const ring = [{x:0,y:0},{x:8192,y:0},{x:8192,y:8192},{x:0,y:8192}]
const target = { deckId: stableId('deck'), polygonIndex: 0, edgeIndex: 0, corners: [0,1] }
function setup() {
  const document = createMapDocumentV2({id:'map',archetype:'station',provenance:{source:'test',sourceVersion:'1',stages:[]},decks:[{id:'deck',name:'Deck',level:0,facilityEnvelope:{id:'hull',archetype:'station',geometry:{polygons:[{outer:ring,holes:[]}]}},rooms:[],doors:[],routes:[],junctions:[],layers:[{id:'bg',name:'Background',role:'background',visible:true,locked:false,opacity:1,order:0,elements:[{kind:'envelope',id:'hull'}]}]}]})
  const store = createEditorStore(); store.getState().loadDocumentBaseline(document)
  return { store, gesture: createHullGestureAdapter(store) }
}
describe('hull gesture ownership and helpers', () => {
  it('uses the same preview ownership for room contour drag, exact undo and invalid final release', () => {
    const base=createBlankCanonicalDocument('outline-gesture'),store=createEditorStore(),deckId=base.decks[0].id
    store.getState().loadDocumentBaseline(base)
    store.getState().executeTransaction({commands:[{type:'CreateRoom',deckId,roomId:stableId('room'),name:'Room',roomType:'generic',geometry:{kind:'rect',x:4096,y:4096,width:8192,height:8192}}]})
    const before=serializeEditorProject(store.getState().document!),history=store.getState().history.length
    const gesture=createHullGestureAdapter(store),roomTarget={deckId,roomId:'room',polygonIndex:0,edgeIndex:0,corners:[0,1]}
    expect(gesture.begin(roomTarget)).toBe(true)
    expect(gesture.update({x:0,y:-1024})?.status).toBe('ready')
    expect(serializeEditorProject(store.getState().document!)).toBe(before)
    expect(gesture.commit()?.status).toBe('ready');expect(store.getState().history).toHaveLength(history+1)
    store.getState().undo();expect(serializeEditorProject(store.getState().document!)).toBe(before)
    expect(gesture.begin(roomTarget)).toBe(true)
    expect(gesture.update({x:0,y:-1024})?.status).toBe('ready')
    expect(gesture.update({x:0,y:8192})?.status).toBe('rejected')
    expect(gesture.commit()).toBeNull();expect(store.getState().preview).toBeNull()
    expect(serializeEditorProject(store.getState().document!)).toBe(before)
  })
  it('snaps cumulative preview from baseline and commits only one undoable change', () => {
    const { store, gesture } = setup(), before = normalizedDocumentJson(store.getState().document!)
    expect(gesture.begin(target)).toBe(true)
    expect(gesture.update({x:0,y:-600})?.status).toBe('ready')
    expect(gesture.update({x:0,y:-1700})?.status).toBe('ready')
    expect(store.getState().preview?.candidate.decks[0].facilityEnvelope.geometry.polygons[0].outer[0].y).toBe(-2048)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    expect(gesture.commit()?.status).toBe('ready'); expect(store.getState().history).toHaveLength(1)
    store.getState().undo(); expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    store.getState().redo(); expect(store.getState().document!.decks[0].facilityEnvelope.geometry.polygons[0].outer[0].y).toBe(-2048)
  })
  it.each(['cancel','zero','invalid','nonfinite'])('does not commit an earlier valid preview after %s', mode => {
    const {store,gesture}=setup(), before=normalizedDocumentJson(store.getState().document!)
    gesture.begin(target); gesture.update({x:0,y:-1024})
    if(mode==='cancel') gesture.cancel()
    else if(mode==='zero') gesture.update({x:0,y:0})
    else if(mode==='invalid') gesture.update({x:0,y:8192})
    else gesture.update({x:NaN,y:0})
    expect(gesture.commit()).toBeNull(); expect(store.getState().history).toHaveLength(0);expect(store.getState().preview).toBeNull()
    expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
  })
  it.each(['document','foreign-preview','foreign-diagnostics','deck'])('never overwrites %s changed by another action', mode => {
    const {store,gesture}=setup();gesture.begin(target);gesture.update({x:0,y:-1024})
    if(mode==='document') store.getState().executeTransaction({commands:[{type:'UpdateHullOutline',deckId:target.deckId,polygonIndex:0,points:offsetHullPoints(ring,[2,3],{x:0,y:1024})}]})
    else if(mode==='foreign-preview') store.getState().beginPreview({commands:[{type:'UpdateHullOutline',deckId:target.deckId,polygonIndex:0,points:offsetHullPoints(ring,[2,3],{x:0,y:2048})}]})
    else if(mode==='foreign-diagnostics') store.setState({diagnostics:[{code:'invalid-geometry',message:'Foreign diagnostic'}]})
    else store.setState({activeDeckId:stableId('other')})
    const document=store.getState().document, preview=store.getState().preview, diagnostics=store.getState().diagnostics
    expect(gesture.commit()).toBeNull();expect(store.getState().document).toBe(document)
    if(mode==='foreign-preview')expect(store.getState().preview).toBe(preview)
    if(mode==='foreign-diagnostics')expect(store.getState().diagnostics).toBe(diagnostics)
  })
  it('refuses locked source or an existing preview and cancels after a source lock', () => {
    const {store,gesture}=setup()
    store.setState({document:{...store.getState().document!,locks:[{id:stableId('lock'),scope:'hull',target:{kind:'document'}}]}})
    expect(gesture.begin(target)).toBe(false)
    const other=setup();other.store.getState().beginPreview({commands:[{type:'UpdateHullOutline',deckId:target.deckId,polygonIndex:0,points:offsetHullPoints(ring,[0,1],{x:0,y:-1024})}]})
    expect(other.gesture.begin(target)).toBe(false)
  })
  it('splits along integer diagonal edges, respects winding for bays, and bounds corners', () => {
    const triangle=[{x:0,y:0},{x:9,y:6},{x:0,y:12}]
    expect(splitHullEdge(triangle,0)[1]).toEqual({x:3,y:2})
    expect(()=>splitHullEdge([{x:0,y:0},{x:3,y:2},{x:0,y:8}],0)).toThrow('short')
    expect(addHullBay(ring,0,1024).slice(1,3)).toEqual([{x:0,y:-1024},{x:8192,y:-1024}])
    const reversed=[...ring].reverse();expect(addHullBay(reversed,2,1024).slice(3,5)).toEqual([{x:8192,y:-1024},{x:0,y:-1024}])
    expect(removeHullCorner(ring,0)).toHaveLength(3);expect(()=>removeHullCorner(triangle,0)).toThrow('three')
    expect(()=>offsetHullPoints(ring,[0],{x:Number.MAX_SAFE_INTEGER+1,y:0})).toThrow('valid')
  })
})
