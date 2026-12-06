import { describe, expect, it, vi } from 'vitest'
import { builtinEditorPresets } from '../builtinEditorPresets'
import { airlockDeletionPlan } from '../editorAirlockDeletion'
import { prepareEditorTransaction, type EditorCommand } from '../editorCommands'
import { normalizeEditorDocument, type EditorDocument } from '../editorDocument'
import { emptyRoomNotes } from '../editorNotes'
import { stableId as id } from '../mapDocumentV2'
import { createBlankCanonicalDocument } from '../../store/editorDocumentController'
import { createEditorStore } from '../../store/editorStore'
import { useEditorStore } from '../../store/editorStore'
import { writeCanonicalClipboard, readCanonicalClipboard } from '../../ui/canvas/canonicalClipboard'
import { parseEditorProjectJson, serializeEditorProject } from '../../persistence/editorProjectPersistence'
import { canonicalDeletionTransaction } from '../../ui/canvas/canonicalSelectionActions'
import { generateMap } from '../../generators'
import { acceptGeneratedMapV2 } from '../../persistence/generatedMapV2Acceptance'
import { projectEnvelopeAuthoredV3ToV2 } from '../mapDocumentProjection'
import { createStrictTestProductionGenerationDependencies } from '../../testing/productionGenerationDependencies'

const U = 1024
function ready(document: EditorDocument, ...commands: EditorCommand[]): EditorDocument {
  const result = prepareEditorTransaction(document, { commands })
  if (result.status !== 'ready') throw new Error(result.status === 'rejected' ? result.message : 'Unexpected no-op')
  return result.candidate
}
function source(): EditorDocument {
  const blank = createBlankCanonicalDocument('airlock-delete'), deckId = blank.decks[0].id
  let document = ready(blank, { type: 'InsertPreset', deckId, preset: builtinEditorPresets().find(preset => preset.id === 'builtin-airlock')!, idPrefix: id('airlock'), position: { x: 8 * U, y: 8 * U } })
  const chamber = document.decks[0].rooms[0]
  document = ready(document,
    { type: 'CreateRoom', deckId, roomId: id('north'), name: 'North', roomType: 'storage', geometry: { kind: 'rect', x: 8 * U, y: U, width: 5 * U, height: 5 * U } },
    { type: 'CreateRoom', deckId, roomId: id('south'), name: 'South', roomType: 'storage', geometry: { kind: 'rect', x: 8 * U, y: 17 * U, width: 5 * U, height: 5 * U } },
    { type: 'CreateRoute', deckId, routeId: id('north-route'), startRoomId: id('north'), endRoomId: chamber.id, width: U },
    { type: 'CreateRoute', deckId, routeId: id('south-route'), startRoomId: chamber.id, endRoomId: id('south'), width: U })
  const deck = document.decks[0]
  document = ready(document,
    { type: 'AttachRouteEndpoint', deckId, routeId: id('north-route'), endpoint: 'end', anchor: { kind: 'door', roomId: chamber.id, doorId: deck.doors[0].id }, preservePath: true },
    { type: 'AttachRouteEndpoint', deckId, routeId: id('south-route'), endpoint: 'start', anchor: { kind: 'door', roomId: chamber.id, doorId: deck.doors[1].id }, preservePath: true })
  const layerId = deck.layers.find(layer => layer.role === 'notes')!.id
  return normalizeEditorDocument({ ...document,
    annotations: [chamber.id, id('north')].map((roomId, index) => ({ id: id(`note-${index}`), deckId, roomId, layerId, text: `Secret ${index}`, position: { x: U, y: U }, width: 2 * U, fontSize: 256, visibility: 'gm' as const })),
    roomNotes: [chamber.id, id('north')].map(roomId => ({ ...emptyRoomNotes(), deckId, roomId, purpose: 'Private notes' })),
    groups: [{ id: id('assembly-group'), deckId, name: 'Airlock', members: [{ kind: 'room', id: chamber.id }, { kind: 'annotation', id: id('note-0') }] }],
  })
}
function command(document: EditorDocument): EditorCommand {
  return { type: 'DeleteAirlock', deckId: document.decks[0].id, roomId: document.decks[0].pressure!.interlockGroups[0].chamberRoomId }
}
function crossOwned(): EditorDocument {
  const document = source(), deck = document.decks[0], chamber = deck.rooms[0], door = deck.doors[0]
  const port = deck.rooms.find(room => room.id === 'north')!.ports[0]
  return normalizeEditorDocument({ ...document, decks: [{ ...deck,
    rooms: deck.rooms.map(room => room.id === 'north' ? { ...room, pressureCompartmentId: door.toCompartmentId, ports: room.ports.map(value => value.id === port.id ? { ...value, doorId: door.id } : value) } : room.id === chamber.id ? { ...room, ports: room.ports.map(value => {
      if (value.id === 'north-route:end-port') return { ...value, routeIds: [id('north-route')] }
      if (value.id !== door.portId) return value
      const { doorId: _door, ...withoutDoor } = value
      return { ...withoutDoor, routeIds: [] }
    }) } : room),
    doors: deck.doors.map(value => value.id === door.id ? { ...value, roomId: id('north'), portId: port.id } : value),
    routes: deck.routes.map(route => route.id === 'north-route' ? { ...route,
      startAnchor: { kind: 'door' as const, roomId: id('north'), doorId: door.id },
      endAnchor: { kind: 'roomPort' as const, roomId: chamber.id, portId: id('north-route:end-port') },
    } : route),
    pressure: { ...deck.pressure!, compartments: deck.pressure!.compartments.map(value => value.id === door.toCompartmentId ? { ...value, roomIds: [id('north')] } : value) },
  }] })
}

describe('complete airlock deletion', () => {
  it('keeps corridor paths and neighbouring rooms, removes owned contents, and round-trips one Undo/Redo', () => {
    const document = source(), deck = document.decks[0], chamberId = deck.rooms[0].id, store = createEditorStore()
    store.getState().loadDocumentBaseline(document)
    const before = serializeEditorProject(store.getState().document!)
    expect(store.getState().executeTransaction({ commands: [command(document)] }).status).toBe('ready')
    const next = store.getState().document!, floor = next.decks[0], after = serializeEditorProject(next)
    expect(floor.rooms).toEqual(deck.rooms.filter(room => room.id !== chamberId))
    expect(floor.doors).toHaveLength(0)
    expect(floor.pressure!.interlockGroups).toHaveLength(0)
    expect(floor.pressure!.compartments.map(value => value.id)).toEqual([deck.pressure!.outsideCompartmentId])
    for (const route of floor.routes) {
      const original = deck.routes.find(value => value.id === route.id)!
      expect(route.path).toEqual(original.path)
      expect(route.linkedRouteIds).toEqual(original.linkedRouteIds)
      for (const endpoint of ['start', 'end'] as const) {
        const anchor = endpoint === 'start' ? original.startAnchor : original.endAnchor
        const nextAnchor = endpoint === 'start' ? route.startAnchor : route.endAnchor
        expect(nextAnchor).toEqual((anchor.kind === 'door' || anchor.kind === 'roomPort') && anchor.roomId === chamberId
          ? { kind: 'free', position: original.path.points[endpoint === 'start' ? 0 : original.path.points.length - 1].position } : anchor)
      }
    }
    expect(next.props).toBeUndefined(); expect(next.groups).toBeUndefined()
    expect(next.annotations).toEqual(document.annotations!.filter(note => note.roomId !== chamberId))
    expect(next.roomNotes).toEqual(document.roomNotes!.filter(note => note.roomId !== chamberId))
    expect(store.getState().history).toHaveLength(1)
    store.getState().undo(); expect(serializeEditorProject(store.getState().document!)).toBe(before)
    store.getState().redo(); expect(serializeEditorProject(store.getState().document!)).toBe(after)
    const opened = parseEditorProjectJson(after)
    expect(opened.ok).toBe(true); if (opened.ok) expect(serializeEditorProject(opened.document)).toBe(after)
  })
  it('removes a neighbouring-owned hatch without removing its owner or compartment', () => {
    const document = crossOwned(), deck = document.decks[0], north = deck.rooms.find(room => room.id === 'north')!
    const next = ready(document, command(document)), floor = next.decks[0]
    expect(floor.rooms.map(room => room.id)).toEqual([id('north'), id('south')])
    expect(floor.rooms[0]).toMatchObject({ name: north.name, geometry: north.geometry, pressureCompartmentId: north.pressureCompartmentId })
    expect(floor.rooms[0].ports[0].doorId).toBeUndefined()
    expect(floor.rooms[0].ports[0].routeIds).toEqual([])
    expect(floor.routes[0].startAnchor.kind).toBe('free'); expect(floor.routes[0].endAnchor.kind).toBe('free')
    expect(floor.routes.map(route => route.path)).toEqual(deck.routes.map(route => route.path))
    expect(floor.pressure!.compartments.find(value => value.id === north.pressureCompartmentId)?.roomIds).toEqual([north.id])
    expect(next.annotations![0]).toEqual(document.annotations![1]); expect(next.roomNotes![0]).toEqual(document.roomNotes![1])
  })
  it('preserves protected corridor-point branches because no route geometry is removed or rerouted', () => {
    const document = source(), deck = document.decks[0], route = deck.routes[0], start = route.path.points[0].position
    const branch = { ...route, id: id('branch'), startAnchor: { kind: 'corridorPoint' as const, corridorId: route.id, segmentId: route.path.segmentIds[0], offset: 0.5 }, endAnchor: { kind: 'free' as const, position: { x: start.x + 2 * U, y: 7 * U } },
      path: { kind: 'orthogonal' as const, points: [{ id: id('branch-start'), locked: false, position: { x: start.x, y: 7 * U } }, { id: id('branch-end'), locked: false, position: { x: start.x + 2 * U, y: 7 * U } }], segmentIds: [id('branch-segment')] }, linkedRouteIds: [route.id] }
    const base = normalizeEditorDocument({ ...document, decks: [{ ...deck, routes: [...deck.routes.map(value => value.id === route.id ? { ...value, linkedRouteIds: [branch.id] } : value), branch], layers: deck.layers.map(layer => layer.id === branch.layerId ? { ...layer, elements: [...layer.elements, { kind: 'route' as const, id: branch.id }] } : layer) }],
      locks: [{ id: id('branch-lock'), scope: 'routes', target: { kind: 'entity', deckId: deck.id, entityKind: 'route', entityId: branch.id } }] })
    expect(ready(base, command(base)).decks[0].routes.find(value => value.id === branch.id)).toEqual(branch)
  })
  for (const entity of ['room', 'door', 'port', 'route', 'layer'] as const) it(`rejects a ${entity} lock atomically, including neighbouring-owned hatches`, () => {
    const document = crossOwned(), deck = document.decks[0]
    const entityId = entity === 'room' ? deck.rooms[0].id : entity === 'door' ? deck.doors[0].id : entity === 'port' ? deck.doors[0].portId : entity === 'route' ? deck.routes[0].id : deck.layers.find(layer => layer.role === 'routes')!.id
    const locked = normalizeEditorDocument({ ...document, locks: [{ id: id('deletion-lock'), scope: 'connections', target: { kind: 'entity', deckId: deck.id, entityKind: entity, entityId } }] })
    const before = serializeEditorProject(locked), result = prepareEditorTransaction(locked, { commands: [command(locked)] })
    expect(result.status).toBe('rejected'); expect(serializeEditorProject(result.candidate)).toBe(before)
  })
  it('rejects locked furniture and a hidden locked private-note layer using their actual editor lock contracts', () => {
    const document = source(), deck = document.decks[0]
    const candidates = [
      normalizeEditorDocument({ ...document, props: document.props!.map((prop, index) => index === 0 ? { ...prop, locked: true } : prop) }),
      normalizeEditorDocument({ ...document, decks: [{ ...deck, layers: deck.layers.map(layer => layer.role === 'notes' ? { ...layer, visible: false, locked: true } : layer) }] }),
    ]
    for (const locked of candidates) {
      const before = serializeEditorProject(locked), result = prepareEditorTransaction(locked, { commands: [command(locked)] })
      expect(result.status).toBe('rejected'); expect(serializeEditorProject(result.candidate)).toBe(before)
    }
  })
  it('retains a shared chamber compartment and unrelated pressure metadata', () => {
    const document = source(), deck = document.decks[0], chamberId = deck.rooms[0].pressureCompartmentId!
    const base = normalizeEditorDocument({ ...document, decks: [{ ...deck,
      rooms: deck.rooms.map(room => room.id === 'north' ? { ...room, pressureCompartmentId: chamberId } : room),
      pressure: { ...deck.pressure!, compartments: [...deck.pressure!.compartments.map(value => value.id === chamberId ? { ...value, roomIds: [...value.roomIds, id('north')] } : value),
        { id: id('unrelated-empty'), label: 'Reserved', kind: 'pressurized', nominalState: 'pressurized', roomIds: [] }] },
    }] })
    const floor = ready(base, command(base)).decks[0]
    expect(floor.pressure!.compartments.find(value => value.id === chamberId)?.roomIds).toEqual([id('north')])
    expect(floor.pressure!.compartments.find(value => value.id === 'unrelated-empty')).toEqual(base.decks[0].pressure!.compartments.find(value => value.id === 'unrelated-empty'))
  })
  it('retains other floors and checks locks on a vertical connection before removing its chamber stop', () => {
    const document = source(), deck = document.decks[0], roomId = deck.rooms[0].id, secondId = id('second-floor')
    const base = normalizeEditorDocument({ ...document, decks: [deck, { ...deck, id: secondId, level: 2 }], verticalConnections: [{ id: id('airlock-lift'), name: 'Lift', kind: 'lift', access: 'public', visibility: 'player', stops: [
      { id: id('stop-0'), deckId: deck.id, roomId }, { id: id('stop-1'), deckId: secondId, roomId },
    ] }] })
    const next = ready(base, command(base))
    expect(next.decks[1]).toEqual(base.decks[1]); expect(next.verticalConnections).toBeUndefined()
    const locked = normalizeEditorDocument({ ...base, locks: [{ id: id('other-floor-lock'), scope: 'connections', target: { kind: 'entity', deckId: secondId, entityKind: 'room', entityId: roomId } }] })
    const result = prepareEditorTransaction(locked, { commands: [command(locked)] })
    expect(result.status).toBe('rejected'); expect(result.candidate).toBe(locked)
  })
  it('cuts a complete self-owned chamber after clipboard write and keeps external corridors', async () => {
    const document = source(), deck = document.decks[0], chamberId = deck.rooms[0].id
    useEditorStore.getState().loadDocumentBaseline(document)
    useEditorStore.getState().setSelection({ kind: 'room', ids: [chamberId] })
    const before = serializeEditorProject(useEditorStore.getState().document!), write = vi.fn(async (_text: string) => {
      expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(before)
    })
    await writeCanonicalClipboard(true, write)
    const copy = readCanonicalClipboard(write.mock.calls[0][0]), next = useEditorStore.getState().document!
    expect(copy.document.decks[0].pressure!.interlockGroups).toHaveLength(1)
    expect(copy.document.props).toHaveLength(document.props!.length)
    expect(next.decks[0].routes.map(route => route.path)).toEqual(deck.routes.map(route => route.path))
    expect(next.decks[0].rooms.map(room => room.id)).toEqual([id('north'), id('south')])
    useEditorStore.getState().undo(); expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(before)
  })
  it('keeps cross-owned Cut explicit: no neighbouring owner is silently cut or clipboard overwritten', async () => {
    const document = crossOwned()
    useEditorStore.getState().loadDocumentBaseline(document)
    useEditorStore.getState().setSelection({ kind: 'room', ids: [document.decks[0].rooms[0].id] })
    const before = serializeEditorProject(useEditorStore.getState().document!), write = vi.fn(async () => {})
    await expect(writeCanonicalClipboard(true, write)).rejects.toThrow('Select the owning rooms')
    expect(write).not.toHaveBeenCalled(); expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(before)
  })
  it('cuts the captured internal corridor between two chambers instead of leaving a duplicate free corridor', async () => {
    const blank = createBlankCanonicalDocument('two-airlock-cut'), deckId = blank.decks[0].id
    const preset = builtinEditorPresets().find(preset => preset.id === 'builtin-airlock')!
    let document = ready(blank,
      { type: 'InsertPreset', deckId, preset, idPrefix: id('first-airlock'), position: { x: 8 * U, y: 8 * U } },
      { type: 'InsertPreset', deckId, preset, idPrefix: id('second-airlock'), position: { x: 8 * U, y: 18 * U } })
    const rooms = document.decks[0].rooms.map(room => room.id)
    document = ready(document, { type: 'CreateRoute', deckId, routeId: id('between-airlocks'), startRoomId: rooms[0], endRoomId: rooms[1], width: U })
    useEditorStore.getState().loadDocumentBaseline(document)
    useEditorStore.getState().setSelection({ kind: 'room', ids: rooms })
    const before = serializeEditorProject(useEditorStore.getState().document!), write = vi.fn(async (_text: string) => {})
    await writeCanonicalClipboard(true, write)
    expect(readCanonicalClipboard(write.mock.calls[0][0]).document.decks[0].routes).toHaveLength(1)
    expect(useEditorStore.getState().document!.decks[0].routes).toHaveLength(0)
    expect(useEditorStore.getState().document!.decks[0].rooms).toHaveLength(0)
    expect(useEditorStore.getState().history).toHaveLength(1)
    useEditorStore.getState().undo(); expect(serializeEditorProject(useEditorStore.getState().document!)).toBe(before)
  })
  it('keeps ordinary partial room/hatch deletion guarded', () => {
    const document = source(), deck = document.decks[0]
    for (const cmd of [{ type: 'DeleteRoom', deckId: deck.id, roomId: deck.rooms[0].id }, { type: 'DeleteDoor', deckId: deck.id, doorId: deck.doors[0].id }] as const) {
      const result = prepareEditorTransaction(document, { commands: [cmd] })
      expect(result.status).toBe('rejected'); expect(result.candidate).toBe(document)
    }
    expect(prepareEditorTransaction(document, { commands: [{ type: 'DeleteAirlock', deckId: deck.id, roomId: id('north') }] }).status).toBe('rejected')
  })
  it('selection deletion resolves the airlock before a selected neighbouring-owned hatch', () => {
    const document = crossOwned(), deck = document.decks[0], chamber = deck.pressure!.interlockGroups[0].chamberRoomId
    const transaction = canonicalDeletionTransaction(document, deck.id, [{ kind: 'door', id: deck.doors[0].id }, { kind: 'room', id: chamber }, { kind: 'annotation', id: id('note-0') }])
    expect(transaction.commands.map(cmd => cmd.type)).toEqual(['DeleteAirlock'])
    expect(ready(document, ...transaction.commands).decks[0].rooms).toHaveLength(2)
  })
  it('deletes a generated exterior entry interlock while preserving the outside compartment and all route paths', () => {
    const generated = generateMap({ seed: 'PROTOTYPE-STATION-20260927', archetype: 'station', subtype: 'trading', sizeTier: 'sm', styleProfile: 'utilitarian', loopiness: 0.5, danger: 0.3, qualityProfile: 'standard' }, createStrictTestProductionGenerationDependencies('2026-09-27T00:00:00.000Z'))
    if (!generated.success || !generated.map) throw new Error('Generation failed')
    const accepted = acceptGeneratedMapV2(generated.map)
    if (!accepted.success) throw new Error('Acceptance failed')
    const document = projectEnvelopeAuthoredV3ToV2(accepted.accepted.document), deck = document.decks[0]
    expect(deck.pressure!.interlockGroups.some(group => group.outerDoorId)).toBe(true)
    const selected = deck.pressure!.interlockGroups.find(group => group.outerDoorId)!, removed = airlockDeletionPlan(deck, selected.chamberRoomId)
    const next = ready(document, { type: 'DeleteAirlock', deckId: deck.id, roomId: selected.chamberRoomId }), floor = next.decks[0]
    expect(floor.rooms).toHaveLength(deck.rooms.length - 1)
    expect(floor.routes.map(route => route.path)).toEqual(deck.routes.map(route => route.path))
    expect(floor.pressure!.exteriorHatchDoorIds).not.toContain(selected.outerDoorId)
    expect(floor.pressure!.compartments.find(value => value.id === deck.pressure!.outsideCompartmentId)).toBeDefined()
    expect(floor.doors.some(door => removed.doorIds.has(door.id))).toBe(false)
    expect(parseEditorProjectJson(serializeEditorProject(next)).ok).toBe(true)
  })
})
