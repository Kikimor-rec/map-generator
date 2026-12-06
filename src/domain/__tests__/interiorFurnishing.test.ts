import { describe, expect, it } from 'vitest'

import { normalizeEditorDocument, type EditorDocument } from '../editorDocument'
import { hasRoomDoorCirculation, planRoomFurnishing } from '../interiorFurnishing'
import { validatePropPlacement, type EditorProp } from '../editorProps'
import { createMapDocumentV2, stableId } from '../mapDocumentV2'

const U = 1024
const id = stableId

function fixture(options: { readonly type?: string; readonly width?: number; readonly height?: number; readonly doors?: boolean; readonly doorCount?: 1 | 2; readonly polygon?: boolean; readonly hole?: boolean } = {}): EditorDocument {
  const width = options.width ?? 10 * U, height = options.height ?? 8 * U, x = 2 * U, y = 2 * U
  const doorCount = options.doorCount ?? (options.doors ? 2 : 0)
  const ports = doorCount ? [
    { id: 'north-port', side: 'north' as const, offset: .5, mode: 'fixed' as const, routeIds: [], doorId: 'north-door' },
    ...(doorCount === 2 ? [{ id: 'south-port', side: 'south' as const, offset: .5, mode: 'fixed' as const, routeIds: [], doorId: 'south-door' }] : []),
  ] : []
  const polygonOuter = options.hole ? [{ x, y }, { x: x + 6 * U, y }, { x: x + 6 * U, y: y + 6 * U }, { x, y: y + 6 * U }] : [
    { x, y }, { x: x + 5 * U, y }, { x: x + 5 * U, y: y + 2 * U }, { x: x + 2 * U, y: y + 2 * U }, { x: x + 2 * U, y: y + 5 * U }, { x, y: y + 5 * U },
  ]
  const roomGeometry = options.polygon ? { kind: 'polygon' as const, geometry: { polygons: [{ outer: polygonOuter,
    holes: options.hole ? [[{ x: x + 2 * U, y: y + 2 * U }, { x: x + 4 * U, y: y + 2 * U }, { x: x + 4 * U, y: y + 4 * U }, { x: x + 2 * U, y: y + 4 * U }]] : [] }] } } : { kind: 'rect' as const, x, y, width, height }
  const map = createMapDocumentV2({ id: 'map', archetype: 'station', provenance: { source: 'test', sourceVersion: '1', stages: [] }, decks: [{
    id: 'deck', name: 'Deck', level: 0, facilityEnvelope: { id: 'hull', archetype: 'station', geometry: { polygons: [{ outer: [{ x: 0, y: 0 }, { x: Math.max(16 * U, x + width + 2 * U), y: 0 }, { x: Math.max(16 * U, x + width + 2 * U), y: Math.max(16 * U, y + height + 2 * U) }, { x: 0, y: Math.max(16 * U, y + height + 2 * U) }], holes: [] }] } },
    rooms: [{ id: 'room', type: options.type ?? 'bridge', name: 'Room', geometry: roomGeometry, ports }],
    doors: doorCount ? [{ id: 'north-door', roomId: 'room', portId: 'north-port', semantic: 'standard', routeIds: [], pressureBoundary: false, exterior: false }, ...(doorCount === 2 ? [{ id: 'south-door', roomId: 'room', portId: 'south-port', semantic: 'standard', routeIds: [], pressureBoundary: false, exterior: false }] : [])] : [], routes: [], junctions: [],
    layers: [{ id: 'props', role: 'props', name: 'Props', visible: true, locked: false, opacity: 1, order: 0, elements: [{ kind: 'envelope', id: 'hull' }, { kind: 'room', id: 'room' }, ...ports.map(port => ({ kind: 'port' as const, id: port.id })), ...(doorCount ? [{ kind: 'door' as const, id: 'north-door' }, ...(doorCount === 2 ? [{ kind: 'door' as const, id: 'south-door' }] : [])] : [])] }],
  }] })
  return normalizeEditorDocument(map)
}

const options = (variant: 0 | 1 | 2 = 0) => ({ seed: 731, variant, idPrefix: id('generated'), layerId: id('props') })

describe('interior furnishing', () => {
  it('is deterministic, varies safe layouts, and scales its typed program with room area', () => {
    const bridge = fixture({ type: 'bridge' })
    expect(hasRoomDoorCirculation(bridge, id('deck'), id('room'))).toBe(true)
    const first = planRoomFurnishing(bridge, id('deck'), id('room'), options())
    expect(planRoomFurnishing(bridge, id('deck'), id('room'), options())).toEqual(first)
    expect(first).toMatchObject({ status: 'furnished' })
    expect(first.props.map(prop => prop.templateId)).toContain('console')
    expect(first.props.map(prop => prop.templateId)).toContain('chair')
    expect(planRoomFurnishing(bridge, id('deck'), id('room'), options(1)).props).not.toEqual(first.props)
    expect(planRoomFurnishing(bridge, id('deck'), id('room'), options(2)).props).not.toEqual(first.props)
    expect(planRoomFurnishing(fixture({ type: 'armory' }), id('deck'), id('room'), options()).props.map(prop => prop.templateId)).toContain('weapons_rack')
    expect(planRoomFurnishing(fixture({ type: 'life_support' }), id('deck'), id('room'), options()).props.map(prop=>prop.templateId)).not.toContain('med_bed')
    const small = planRoomFurnishing(fixture({ type: 'generic', width: 4 * U, height: 4 * U }), id('deck'), id('room'), options())
    const large = planRoomFurnishing(fixture({ type: 'generic', width: 12 * U, height: 12 * U }), id('deck'), id('room'), options())
    expect(large.props.length).toBeGreaterThan(small.props.length)
  })

  it('keeps manual props unchanged and rejects a baseline that blocks all door-to-door cells', () => {
    const base = fixture({ width: 6 * U, height: 3 * U, doors: true })
    const wall: EditorProp = { id: id('manual-wall'), deckId: id('deck'), layerId: id('props'), templateId: 'crate', name: 'Manual divider', roomId: id('room'), position: { x: 3 * U, y: 3 * U / 2 }, width: 6 * U, height: U, rotation: 0, visibility: 'player' }
    expect(() => validatePropPlacement(base, wall, [wall])).not.toThrow()
    const source = { ...base, props: [wall] as const }
    expect(hasRoomDoorCirculation(source, id('deck'), id('room'))).toBe(false)
    const plan = planRoomFurnishing(source, id('deck'), id('room'), options())
    expect(plan).toMatchObject({ status: 'no-space', message: expect.stringMatching(/existing props/i) })
    expect(source.props).toEqual([wall])
  })

  it('rejects a one-door room when a manual divider disconnects its central workspace, and bounds aggregate scan work', () => {
    const base = fixture({ width: 6 * U, height: 4 * U, doorCount: 1 })
    const divider: EditorProp = { id: id('divider'), deckId: id('deck'), layerId: id('props'), templateId: 'crate', name: 'Divider', roomId: id('room'), position: { x: 3 * U, y: 2 * U }, width: 6 * U, height: U, rotation: 0, visibility: 'player' }
    expect(planRoomFurnishing({ ...base, props: [divider] }, id('deck'), id('room'), options())).toMatchObject({ status: 'no-space', message: expect.stringMatching(/central passage/) })
    const crowded = { ...fixture(), props: Array.from({ length: 100 }, (_, index): EditorProp => ({ id: id(`manual-${index}`), deckId: id('deck'), layerId: id('props'), templateId: 'chair', name: 'Manual', roomId: id('room'), position: { x: U / 2, y: U / 2 }, width: 32, height: 32, rotation: 0, visibility: 'player' })) }
    expect(() => planRoomFurnishing(crowded, id('deck'), id('room'), { ...options(), maxWork: 1000 })).toThrow(/work budget/)
  })

  it('caps global prop capacity across decks and rejects a narrow extreme room before grid loops', () => {
    const base = fixture()
    const almostFull: EditorDocument = { ...base, props: Array.from({ length: 999 }, (_, index): EditorProp => ({ id: id(`other-deck-${index}`), deckId: id('other-deck'), layerId: id('props'), templateId: 'chair', name: 'Elsewhere', position: { x: U, y: U }, width: 32, height: 32, rotation: 0, visibility: 'player' })) }
    const plan = planRoomFurnishing(almostFull, id('deck'), id('room'), options())
    expect(plan).toMatchObject({ status: 'furnished' })
    expect(plan.props).toHaveLength(1)
    expect(plan.workUsed).toBeGreaterThan(0)
    expect(() => planRoomFurnishing(base, id('deck'), id('room'), { ...options(), maxWork: 1 })).toThrow(/work budget/)
    expect(planRoomFurnishing(fixture({ width: 32, height: 1_000_000_000_000 }), id('deck'), id('room'), options())).toMatchObject({ status: 'no-space', message: expect.stringMatching(/smaller than one/) })
  })

  it('checks actual east-door access across a partial grid cell at the room edge',()=>{
    const base=fixture({width:4608,height:4096,doorCount:1})
    const east=normalizeEditorDocument({...base,decks:base.decks.map(deck=>({...deck,rooms:deck.rooms.map(room=>({...room,ports:room.ports.map(port=>({...port,side:'east' as const,offset:.5}))}))}))})
    expect(hasRoomDoorCirculation(east,id('deck'),id('room'))).toBe(true)
    const room=east.decks[0].rooms[0],x=room.geometry.kind==='rect' ? room.geometry.x : 0,y=room.geometry.kind==='rect' ? room.geometry.y : 0
    const blocked=normalizeEditorDocument({...east,decks:east.decks.map(deck=>({...deck,structuralVoids:[{id:id('door-strip'),kind:'shaft',traversable:false,visibleToPlayer:true,geometry:{polygons:[{outer:[{x:x+4224,y},{x:x+4480,y},{x:x+4480,y:y+4096},{x:x+4224,y:y+4096}],holes:[]}]}}]}))})
    expect(hasRoomDoorCirculation(blocked,id('deck'),id('room'))).toBe(false)
    expect(planRoomFurnishing(blocked,id('deck'),id('room'),options()).status).toBe('no-space')
  })
  it('charges scanned work when a thin polygon has no complete free grid cell',()=>{
    const base=fixture()
    const thin=normalizeEditorDocument({...base,decks:base.decks.map(deck=>({...deck,rooms:deck.rooms.map(room=>({...room,geometry:{kind:'polygon' as const,geometry:{polygons:[{outer:[{x:2*U,y:2*U},{x:2*U+128,y:2*U},{x:6*U+128,y:6*U},{x:6*U,y:6*U}],holes:[]}]}}}))}))})
    const plan=planRoomFurnishing(thin,id('deck'),id('room'),options())
    expect(plan.status).toBe('no-space')
    expect(plan.workUsed).toBeGreaterThan(0)
    expect(()=>planRoomFurnishing(thin,id('deck'),id('room'),{...options(),maxWork:plan.workUsed-1})).toThrow(/work budget/)
  })

  it('returns a clear no-space result for tiny rooms, supports polygon rooms and holes without doors, and rejects explicit grid budgets', () => {
    expect(planRoomFurnishing(fixture({ width: 256, height: 256 }), id('deck'), id('room'), options())).toMatchObject({ status: 'no-space' })
    expect(planRoomFurnishing(fixture({ type: 'storage', polygon: true }), id('deck'), id('room'), options()).status).toBe('furnished')
    const holed = fixture({ type: 'storage', polygon: true, hole: true })
    const reversedHole: EditorDocument = { ...holed, decks: holed.decks.map(deck => ({ ...deck, rooms: deck.rooms.map(room => room.geometry.kind === 'polygon' ? { ...room, geometry: { ...room.geometry, geometry: { polygons: room.geometry.geometry.polygons.map(polygon => ({ ...polygon, holes: polygon.holes.map(hole => [...hole].reverse()) })) } } } : room) })) }
    const standardPlan = planRoomFurnishing(holed, id('deck'), id('room'), options())
    expect(standardPlan.status).toBe('furnished')
    expect(planRoomFurnishing(reversedHole, id('deck'), id('room'), options()).props.length).toBe(standardPlan.props.length)
    const voided: EditorDocument = { ...fixture(), decks: fixture().decks.map(deck => ({ ...deck, structuralVoids: [{ id: id('void'), kind: 'shaft', traversable: false, visibleToPlayer: true, geometry: { polygons: [{ outer: [{ x: 2 * U, y: 2 * U }, { x: 12 * U, y: 2 * U }, { x: 12 * U, y: 10 * U }, { x: 2 * U, y: 10 * U }], holes: [] }] } }] })) }
    expect(hasRoomDoorCirculation(voided, id('deck'), id('room'))).toBe(false)
    expect(() => planRoomFurnishing(fixture({ width: 4097 * U, height: U }), id('deck'), id('room'), options())).toThrow(/work budget/)
  })
})
