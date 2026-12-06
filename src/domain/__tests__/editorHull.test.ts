import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createMapDocumentV2, stableId } from '../mapDocumentV2'
import { normalizeEditorDocument } from '../editorDocument'
import { normalizedDocumentJson } from '../documentFingerprint'
import { prepareEditorTransaction, type EditorCommand } from '../editorCommands'
import { createDirectRerouteFixture, canonicalRectangle } from '../../testing/canonicalRoutingFixtures'
import { createEditorStore } from '../../store/editorStore'
import { hullContainsGeometry, validateHullTopology, assertHullEditingBudget } from '../editorHullGeometry'
import { addHullBay } from '../../ui/canvas/hullEditing'
import { serializeEditorProject, parseEditorProjectJson } from '../../persistence/editorProjectPersistence'
import type { Ring } from '../../geometry/types'
const rect = (x:number,y:number,width:number,height:number) => { const result=canonicalRectangle(x,y,x+width,y+height);return {polygons:result.polygons.map(p=>({...p,outer:p.outer.slice(0,-1)}))} }
const id = stableId
const deckId = id('deck-main')
function base() { return normalizeEditorDocument(createDirectRerouteFixture()) }
function command(points: Ring): EditorCommand { return { type: 'UpdateHullOutline', deckId, polygonIndex: 0, points } }
const expanded = rect(0,0,16384,16384).polygons[0].outer
function empty(ring=canonicalRectangle(0,0,8192,8192).polygons[0].outer) {
  return createMapDocumentV2({ id:'map',archetype:'station',provenance:{source:'test',sourceVersion:'1',stages:[]},decks:[{id:deckId,name:'Deck',level:0,facilityEnvelope:{id:'hull',archetype:'station',geometry:{polygons:[{outer:ring,holes:[]}]}},rooms:[],routes:[],doors:[],junctions:[],layers:[{id:'background',name:'Background',role:'background',visible:true,locked:false,opacity:1,order:0,elements:[{kind:'envelope',id:'hull'}]}]}] })
}
describe('canonical hull outline authoring', () => {
  it('expands hull without moving entities or changing any topology/metadata and round-trips exactly', () => {
    const source=base(), before=normalizedDocumentJson(source)
    const store=createEditorStore();store.getState().loadDocumentBaseline(source)
    expect(store.getState().beginPreview({commands:[command(expanded)]}).status).toBe('ready')
    expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    store.getState().commitPreview()
    const next=store.getState().document!, deck=next.decks[0]
    expect({...deck,facilityEnvelope:source.decks[0].facilityEnvelope}).toEqual(source.decks[0])
    expect(store.getState().history).toHaveLength(1)
    const json=normalizedDocumentJson(next);store.getState().undo();expect(normalizedDocumentJson(store.getState().document!)).toBe(before)
    store.getState().redo();expect(normalizedDocumentJson(store.getState().document!)).toBe(json)
    const saved=serializeEditorProject(next), parsed=parseEditorProjectJson(saved)
    expect(parsed.ok).toBe(true);if(parsed.ok)expect(serializeEditorProject(parsed.document)).toBe(saved)
  })
  it('adds an outward bay creating space for a room and a subsequent atomic copy', () => {
    const source=empty(), ring=source.decks[0].facilityEnvelope.geometry.polygons[0].outer
    const result=prepareEditorTransaction(source,{commands:[command(addHullBay(ring,0,4096)),{type:'CreateRoom',deckId,roomId:id('new'),name:'New',roomType:'operations',geometry:{kind:'rect',x:1024,y:-3072,width:2048,height:2048}},{type:'DuplicateObjects',deckId,idPrefix:id('copy'),entities:[{kind:'room',id:id('new')}],delta:{x:3072,y:0}}]})
    expect(result.status).toBe('ready');expect(result.candidate?.decks[0].rooms).toHaveLength(2)
  })
  it.each([
    [{x:0,y:0},{x:8192,y:8192},{x:0,y:8192},{x:8192,y:0},{x:8192,y:1024}],
    [{x:0,y:0},{x:8192,y:0},{x:4096,y:0},{x:8192,y:8192},{x:0,y:8192}],
    [{x:0,y:0},{x:NaN,y:0},{x:0,y:8192}],
    [{x:0,y:0},{x:Number.MAX_SAFE_INTEGER+1,y:0},{x:0,y:8192}],
  ])('rejects self-intersection/backtracking/unsafe outline atomically',points=>{
    const source=empty(),result=prepareEditorTransaction(source,{commands:[command(points)]})
    expect(result).toMatchObject({status:'rejected',candidate:source});expect(normalizedDocumentJson(source)).toBe(normalizedDocumentJson(empty()))
  })
  it('rejects shrinking through rooms, buffered routes and a standalone junction',()=>{
    const source=base()
    expect(prepareEditorTransaction(source,{commands:[command(canonicalRectangle(0,0,2048,8192).polygons[0].outer)]}).status).toBe('rejected')
    const routeOnly=normalizeEditorDocument({...source,decks:[{...source.decks[0],rooms:[],doors:[],routes:source.decks[0].routes.slice(1),layers:source.decks[0].layers.map(layer=>({...layer,elements:layer.elements.filter(value=>value.id===source.decks[0].routes[1].id)}))}]})
    expect(prepareEditorTransaction(routeOnly,{commands:[command(canonicalRectangle(0,0,8192,routeOnly.decks[0].routes[0].path.points[0].position.y + routeOnly.decks[0].routes[0].width / 4).polygons[0].outer)]}).status).toBe('rejected')
    const hub=normalizeEditorDocument({...empty(),decks:[{...empty().decks[0],junctions:[{id:id('hub'),kind:'hub',position:{x:7000,y:7000},routeIds:[]}]}]})
    expect(prepareEditorTransaction(hub,{commands:[command(canonicalRectangle(0,0,4096,4096).polygons[0].outer)]}).status).toBe('rejected')
  })
  it.each(['document','deck','entity','layer','background'])('honours %s geometry/hull locks',target=>{
    const source=empty()
    const locked=normalizeEditorDocument(target==='background'?{...source,decks:[{...source.decks[0],layers:source.decks[0].layers.map(layer=>({...layer,locked:true}))}]}:{...source,locks:[{id:id('lock'),scope:'hull',target:target==='document'?{kind:'document'}:target==='deck'?{kind:'deck',deckId}:{kind:'entity',deckId,entityKind:target==='layer'?'layer':'envelope',entityId:id(target==='layer'?'background':'hull')}}]})
    expect(prepareEditorTransaction(locked,{commands:[command(expanded)]})).toMatchObject({status:'rejected',candidate:locked})
  })
  it('preserves existing holes and rejects boundary contact or overlapping components',()=>{
    const source=empty(),hole=rect(2048,2048,1024,1024).polygons[0].outer
    const withHole=normalizeEditorDocument({...source,decks:[{...source.decks[0],facilityEnvelope:{...source.decks[0].facilityEnvelope,geometry:{polygons:[{outer:source.decks[0].facilityEnvelope.geometry.polygons[0].outer,holes:[hole]}]}}}]})
    const result=prepareEditorTransaction(withHole,{commands:[command(expanded)]})
    expect(result.status).toBe('ready');expect(result.candidate?.decks[0].facilityEnvelope.geometry.polygons[0].holes).toEqual([hole])
    expect(prepareEditorTransaction(withHole,{commands:[command(canonicalRectangle(2048,0,8192,8192).polygons[0].outer)]}).status).toBe('rejected')
    expect(()=>validateHullTopology({polygons:[{outer:expanded,holes:[hole]},{outer:rect(2560,2560,2048,2048).polygons[0].outer,holes:[]}]})).toThrow('overlap')
    expect(()=>assertHullEditingBudget({polygons:[{outer:Array.from({length:2049},(_,x)=>({x,y:x%2})),holes:[]}]},[],0)).toThrow('complex')
  })
  it('handles diagonal boundaries, concave excursions and enclosed holes with exact closed containment',()=>{
    const outer={polygons:[{outer:[{x:0,y:0},{x:8192,y:0},{x:4096,y:8192}],holes:[]}]}
    expect(hullContainsGeometry(rect(3072,1024,1024,1024),outer)).toBe(true)
    expect(hullContainsGeometry(rect(6144,4096,512,512),outer)).toBe(false)
    const hole=rect(2048,2048,1024,1024).polygons[0].outer
    const courtyard={polygons:[{outer:expanded,holes:[hole]}]}
    expect(hullContainsGeometry({polygons:[{outer:hole,holes:[]}]},courtyard)).toBe(false)
    expect(hullContainsGeometry(rect(1024,2048,1024,1024),courtyard)).toBe(true)
    expect(hullContainsGeometry(courtyard,courtyard)).toBe(true)
    const notch={polygons:[{outer:[{x:0,y:0},{x:8192,y:0},{x:8192,y:8192},{x:6144,y:8192},{x:6144,y:4096},{x:2048,y:4096},{x:2048,y:8192},{x:0,y:8192}],holes:[]}]}
    expect(hullContainsGeometry({polygons:[{outer:[{x:1024,y:7168},{x:7168,y:7168},{x:4096,y:1024}],holes:[]}]},notch)).toBe(false)
  })
  it('charges junction and hatch scans before expensive geometry traversal', () => {
    const ring = Array.from({ length: 256 }, (_, i) => ({ x: i, y: 0 }))
      .concat(Array.from({ length: 256 }, (_, i) => ({ x: 256, y: i })), Array.from({ length: 256 }, (_, i) => ({ x: 256-i, y: 256 })), Array.from({ length: 256 }, (_, i) => ({ x: 0, y: 256-i })))
    expect(() => assertHullEditingBudget({ polygons: [{ outer: ring, holes: [] }] }, [], 0, 10000)).toThrow('complex')
    const source = normalizeEditorDocument({ ...empty(ring), decks: [{ ...empty(ring).decks[0], junctions: Array.from({ length: 10000 }, (_, i) => ({ id: id(`j-${i}`), kind: 'hub' as const, position: { x: 128, y: 128 }, routeIds: [] })) }] })
    const result = prepareEditorTransaction(source, { commands: [command(ring.map(p => ({ x: p.x-1, y: p.y })))] })
    expect(result.status).toBe('rejected')
    if (result.status === 'rejected') expect(result.message).toContain('complex')
    expect(result.candidate).toBe(source)
  })
  it('preserves exterior hatch wall contact and polygon room footprints', () => {
    // Use the retained generated map: its complete airlock/pressure graph is
    // the contract under test, rather than constructing a partial hatch graph.
    const parsed = parseEditorProjectJson(readFileSync(new URL('../../../docs/qa/prototype/duplication/restored.map.json', import.meta.url), 'utf8'))
    if (!parsed.ok) throw new Error('Invalid retained generated QA map')
    const source = parsed.document, deck = source.decks[0], outline = deck.facilityEnvelope.geometry.polygons[0].outer
    const hullCommand = (points: Ring): EditorCommand => ({type:'UpdateHullOutline',deckId:deck.id,polygonIndex:0,points})
    const safeBay = outline.map((_, index) => prepareEditorTransaction(source, { commands: [hullCommand(addHullBay(outline,index,1024))] })).find(result => result.status === 'ready')
    expect(safeBay?.status).toBe('ready')
    expect(safeBay?.candidate?.decks[0].doors).toEqual(deck.doors)
    const xs=outline.map(p=>p.x), ys=outline.map(p=>p.y)
    const box=rect(Math.min(...xs)-1024,Math.min(...ys)-1024,Math.max(...xs)-Math.min(...xs)+2048,Math.max(...ys)-Math.min(...ys)+2048).polygons[0].outer
    const dislocated=prepareEditorTransaction(source,{commands:[hullCommand(box)]})
    expect(dislocated.status).toBe('rejected'); if(dislocated.status==='rejected')expect(dislocated.message).toContain('hatches')
    const polygon = normalizeEditorDocument({ ...empty(), decks: [{ ...empty().decks[0], rooms: [{ id: id('poly'), type: 'operations', name: 'Polygon room', geometry: { kind: 'polygon' as const, geometry: { polygons: [{ outer: [{x:1024,y:1024},{x:4096,y:1024},{x:2048,y:4096}], holes: [] }] } }, ports: [], exterior: false, tags: [] }] }] })
    expect(prepareEditorTransaction(polygon, { commands: [command(expanded)] }).status).toBe('ready')
    expect(prepareEditorTransaction(polygon, { commands: [command(rect(0,0,3072,8192).polygons[0].outer)] }).status).toBe('rejected')
  })

})
