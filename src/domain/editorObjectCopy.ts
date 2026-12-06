import type { EditorGroup } from './editorGroups'
import { verticalConnectionForRoom, verticalConnectionIds } from './editorVerticalConnections'
import { annotationPosition, type EditorAnnotation, type EditorDocument } from './editorDocument'
import { mapDeckStableIds, stableId, type Door, type MapDeck, type MapLayer, type MapLock, type PressureCompartment, type PressureInterlockGroup, type RouteAnchor, type StableId } from './mapDocumentV2'
import type { EditorRoomNotes } from './editorNotes'
import type { IntPoint } from '../geometry/types'
import { asManualProp, propPosition, type EditorProp } from './editorProps'

export interface CopyObjectRef { readonly kind: 'room' | 'route' | 'door' | 'junction' | 'annotation' | 'prop'; readonly id: StableId }
export interface ObjectCopyPlan {
  readonly groups: readonly EditorGroup[]
  readonly rooms: MapDeck['rooms']
  readonly routes: MapDeck['routes']
  readonly doors: MapDeck['doors']
  readonly junctions: MapDeck['junctions']
  readonly annotations: readonly EditorAnnotation[]
  readonly props: readonly EditorProp[]
  readonly roomNotes: readonly EditorRoomNotes[]
  readonly compartments: readonly PressureCompartment[]
  readonly interlockGroups: readonly PressureInterlockGroup[]
  readonly exteriorHatchDoorIds: readonly StableId[]
  readonly locks: readonly MapLock[]
  readonly idMap: ReadonlyMap<StableId, StableId>
  readonly sourceEntities: readonly { kind: 'room' | 'port' | 'route' | 'door' | 'junction'; id: StableId }[]
  readonly sourceAnnotations: readonly EditorAnnotation[]
  readonly sourceProps: readonly EditorProp[]
}

/** Builds a self-contained graph; all external mechanical anchors become free. */
export function createObjectCopyPlan(document: EditorDocument, deck: MapDeck, entities: readonly CopyObjectRef[], prefix: StableId, additionalUsedIds: readonly StableId[] = [], options: {readonly retainRoomPorts?:boolean;readonly internalConnectionsOnly?:boolean;readonly verticalAssembly?:boolean} = {}): ObjectCopyPlan {
  stableId(prefix)
  const rooms = new Set<StableId>(), routes = new Set<StableId>(), junctions = new Set<StableId>(), notes = new Set<StableId>(), props = new Set<StableId>()
  for (const entity of entities) {
    if (entity.kind === 'room' && deck.rooms.some(value => value.id === entity.id)) rooms.add(entity.id)
    else if (entity.kind === 'route' && deck.routes.some(value => value.id === entity.id)) routes.add(entity.id)
    else if (entity.kind === 'junction' && deck.junctions.some(value => value.id === entity.id)) junctions.add(entity.id)
    else if (entity.kind === 'door') {
      const door = deck.doors.find(value => value.id === entity.id)
      if (!door) throw new TypeError('Selected door does not exist on this deck')
      rooms.add(door.roomId)
    } else if (entity.kind === 'annotation' && document.annotations?.some(value => value.deckId === deck.id && value.id === entity.id)) notes.add(entity.id)
    else if (entity.kind === 'prop' && document.props?.some(value => value.deckId === deck.id && value.id === entity.id)) props.add(entity.id)
    else throw new TypeError('Selected object does not exist on this deck')
  }
  // An interlock is one assembly even when its doors are owned by different rooms.
  let expanded = true
  while (expanded) {
    expanded = false
    for (const group of deck.pressure?.interlockGroups ?? []) {
      const doorIds = [...group.innerDoorIds, ...group.outerDoorId ? [group.outerDoorId] : []]
      if (!rooms.has(group.chamberRoomId) && !deck.doors.some(door => rooms.has(door.roomId) && doorIds.includes(door.id))) continue
      for (const roomId of [group.chamberRoomId, ...deck.doors.filter(door => doorIds.includes(door.id)).map(door => door.roomId)]) {
        if (!rooms.has(roomId)) { rooms.add(roomId); expanded = true }
      }
    }
  }
  const eligible = deck.routes.filter(route => [route.startAnchor, route.endAnchor].every(anchor =>
    (anchor.kind !== 'roomPort' && anchor.kind !== 'door') || rooms.has(anchor.roomId)))
  const roomRoutes = new Set<StableId>(), roomJunctions = new Set<StableId>()
  for (const route of eligible) {
    if ([route.startAnchor, route.endAnchor].some(anchor => (anchor.kind === 'roomPort' || anchor.kind === 'door') && rooms.has(anchor.roomId))) roomRoutes.add(route.id)
  }
  // Expand only the room-derived network; an explicit standalone route does not pull in its neighbours.
  expanded = true
  while (expanded) {
    expanded = false
    for (const route of deck.routes.filter(value => roomRoutes.has(value.id))) {
      for (const anchor of [route.startAnchor, route.endAnchor]) if (anchor.kind === 'junction' && !roomJunctions.has(anchor.junctionId)) { roomJunctions.add(anchor.junctionId); expanded = true }
    }
    for (const route of eligible) {
      if (roomRoutes.has(route.id)) continue
      if (route.linkedRouteIds.some(id => roomRoutes.has(id)) || [route.startAnchor, route.endAnchor].some(anchor =>
        anchor.kind === 'junction' && roomJunctions.has(anchor.junctionId))) { roomRoutes.add(route.id); expanded = true }
    }
  }
  const internal=options.internalConnectionsOnly?internalRoomRoutes(eligible,rooms):roomRoutes
  for (const routeId of internal) routes.add(routeId)
  for (const route of deck.routes.filter(value => routes.has(value.id))) {
    for (const anchor of [route.startAnchor, route.endAnchor]) if (anchor.kind === 'junction') junctions.add(anchor.junctionId)
  }
  const sourceRooms = deck.rooms.filter(value => rooms.has(value.id))
  if(!options.verticalAssembly && sourceRooms.some(room=>verticalConnectionForRoom(document,deck.id,room.id))) throw new TypeError('Copy vertical landings as a multi-deck assembly; a single-floor fragment would lose the connection')
  const sourceDoors = deck.doors.filter(value => rooms.has(value.roomId))
  const sourceRoutes = deck.routes.filter(value => routes.has(value.id))
  const sourceJunctions = deck.junctions.filter(value => junctions.has(value.id))
  const sourceAnnotations = (document.annotations ?? []).filter(value => value.deckId === deck.id && (notes.has(value.id) || value.roomId && rooms.has(value.roomId)))
  const sourceProps = (document.props ?? []).filter(value => value.deckId === deck.id && (props.has(value.id) || value.roomId && rooms.has(value.roomId)))
  const keepPort = (port: MapDeck['rooms'][number]['ports'][number]) => options.retainRoomPorts || !!port.doorId || !port.routeIds.length || port.routeIds.some(id => routes.has(id))
  const sourceEntities: ObjectCopyPlan['sourceEntities'] = [
    ...sourceRooms.flatMap(room => [{ kind: 'room' as const, id: room.id }, ...room.ports.filter(keepPort).map(port => ({ kind: 'port' as const, id: port.id }))]),
    ...sourceDoors.map(value => ({ kind: 'door' as const, id: value.id })),
    ...sourceRoutes.map(value => ({ kind: 'route' as const, id: value.id })),
    ...sourceJunctions.map(value => ({ kind: 'junction' as const, id: value.id })),
  ]
  const used = new Set<string>([...additionalUsedIds, document.id, ...document.decks.flatMap(value => [value.id, ...mapDeckStableIds(value)]),
    ...document.locks.map(value => value.id), ...(document.annotations ?? []).map(value => value.id), ...(document.props ?? []).map(value => value.id), ...(document.groups ?? []).map(value => value.id), ...verticalConnectionIds(document)])
  const idMap = new Map<StableId, StableId>()
  let counter = 0
  const freshId = (): StableId => {
    let next: StableId
    do { next = stableId(`${prefix}-${++counter}`) } while (used.has(next))
    used.add(next)
    return next
  }
  const reserve = (old: StableId): StableId => {
    const existing = idMap.get(old)
    if (existing) return existing
    const next = freshId(); idMap.set(old, next)
    return next
  }
  for (const entity of sourceEntities) reserve(entity.id)
  for (const route of sourceRoutes) for (const id of [...route.path.points.map(value => value.id), ...route.path.segmentIds]) reserve(id)
  for (const note of sourceAnnotations) reserve(note.id)
  for (const prop of sourceProps) reserve(prop.id)
  const outside = deck.pressure?.outsideCompartmentId
  const neededCompartments = new Set(sourceRooms.flatMap(room => room.pressureCompartmentId ? [room.pressureCompartmentId] : []))
  for (const door of sourceDoors) for (const id of [door.fromCompartmentId, door.toCompartmentId]) if (id) neededCompartments.add(id)
  const sourceCompartments = deck.pressure?.compartments.filter(value => value.id !== outside && neededCompartments.has(value.id)) ?? []
  const sourceInterlocks = deck.pressure?.interlockGroups.filter(value => rooms.has(value.chamberRoomId)) ?? []
  for (const value of [...sourceCompartments, ...sourceInterlocks]) reserve(value.id)
  const mapped = (id: StableId) => {
    const value = idMap.get(id)
    if (!value) throw new TypeError(`Copy graph is missing ${id}`)
    return value
  }
  const sourceGroups = (document.groups ?? []).filter(group => group.deckId === deck.id && group.members.every(member => idMap.has(member.id)))
  for (const group of sourceGroups) reserve(group.id)
  const mappedList = (ids: readonly StableId[]) => ids.filter(id => idMap.has(id)).map(mapped)
  const compartment = (id: StableId | undefined) => id === undefined ? undefined : id === outside ? id : mapped(id)
  const anchor = (value: RouteAnchor, position: IntPoint): RouteAnchor => {
    if (value.kind === 'roomPort' && rooms.has(value.roomId)) return { ...value, roomId: mapped(value.roomId), portId: mapped(value.portId) }
    if (value.kind === 'door' && rooms.has(value.roomId)) return { ...value, roomId: mapped(value.roomId), doorId: mapped(value.doorId) }
    if (value.kind === 'junction' && junctions.has(value.junctionId)) return { ...value, junctionId: mapped(value.junctionId) }
    if (value.kind === 'corridorPoint' && routes.has(value.corridorId)) return { ...value, corridorId: mapped(value.corridorId), segmentId: mapped(value.segmentId),
      ...(value.sourcePointId === undefined ? {} : { sourcePointId: mapped(value.sourcePointId) }) }
    return { kind: 'free', position: { ...position } }
  }
  return {
    groups: sourceGroups.map(group => ({ ...group, id: mapped(group.id), name: `${group.name.slice(0,121)} (copy)`, members: group.members.map(member => ({ ...member, id: mapped(member.id) })) })),
    rooms: sourceRooms.map(room => ({ ...room, id: mapped(room.id), name: `${room.name} (copy)`, geometry: structuredClone(room.geometry),
      ports: room.ports.filter(keepPort).map(port => ({ ...port, id: mapped(port.id), routeIds: mappedList(port.routeIds),
        ...(port.doorId === undefined ? {} : { doorId: mapped(port.doorId) }) })),
      ...(room.pressureCompartmentId === undefined ? {} : { pressureCompartmentId: compartment(room.pressureCompartmentId) }),
    })),
    doors: sourceDoors.map(door => ({ ...door, id: mapped(door.id), roomId: mapped(door.roomId), portId: mapped(door.portId), routeIds: mappedList(door.routeIds),
      ...(door.interlockGroupId === undefined ? {} : { interlockGroupId: mapped(door.interlockGroupId) }),
      ...(door.fromCompartmentId === undefined ? {} : { fromCompartmentId: compartment(door.fromCompartmentId) }),
      ...(door.toCompartmentId === undefined ? {} : { toCompartmentId: compartment(door.toCompartmentId) }),
    } as Door)),
    routes: sourceRoutes.map(route => ({ ...route, id: mapped(route.id), startAnchor: anchor(route.startAnchor, route.path.points[0].position),
      endAnchor: anchor(route.endAnchor, route.path.points[route.path.points.length - 1].position), linkedRouteIds: mappedList(route.linkedRouteIds),
      path: { ...route.path, points: route.path.points.map(point => ({ ...point, id: mapped(point.id), position: { ...point.position } })), segmentIds: route.path.segmentIds.map(mapped) },
    })),
    junctions: sourceJunctions.map(value => ({ ...value, id: mapped(value.id), position: { ...value.position }, routeIds: mappedList(value.routeIds) })),
    annotations: sourceAnnotations.map(note => {
      const { roomId, ...rest } = note
      return { ...rest, id: mapped(note.id), position: roomId && rooms.has(roomId) ? { ...note.position } : annotationPosition(document, note),
        ...(roomId && rooms.has(roomId) ? { roomId: mapped(roomId) } : {}) }
    }),
    props: sourceProps.map(prop => {
      const { roomId, ...rest } = prop
      const copy = { ...rest, id: mapped(prop.id), position: roomId && rooms.has(roomId) ? { ...prop.position } : propPosition(document, prop),
        ...(roomId && rooms.has(roomId) ? { roomId: mapped(roomId) } : {}) }
      return roomId && rooms.has(roomId) ? copy : asManualProp(copy)
    }),
    roomNotes: (document.roomNotes ?? []).filter(value => value.deckId === deck.id && rooms.has(value.roomId)).map(value => ({ ...structuredClone(value), roomId: mapped(value.roomId), notes: copyRichRoomReferences(value.notes, deck.id, rooms, idMap) })),
    compartments: sourceCompartments.map(value => ({ ...value, id: mapped(value.id), roomIds: value.roomIds.filter(id => rooms.has(id)).map(mapped) })),
    interlockGroups: sourceInterlocks.map(value => ({ ...value, id: mapped(value.id), chamberRoomId: mapped(value.chamberRoomId), innerDoorIds: value.innerDoorIds.map(mapped),
      ...(value.outerDoorId === undefined ? {} : { outerDoorId: mapped(value.outerDoorId) }) })),
    locks: document.locks.filter(lock => lock.target.kind === 'entity' && lock.target.deckId === deck.id && idMap.has(lock.target.entityId)).map(lock => ({
      ...lock, id: freshId(), target: lock.target.kind === 'entity' ? { ...lock.target, entityId: mapped(lock.target.entityId) } : lock.target,
    })),
    exteriorHatchDoorIds: mappedList(deck.pressure?.exteriorHatchDoorIds ?? []), idMap, sourceEntities, sourceAnnotations, sourceProps,
  }
}
/** Remove external dead ends; a room preset only derives paths between included rooms. */
function internalRoomRoutes(routes:MapDeck['routes'],rooms:ReadonlySet<StableId>):Set<StableId> {
  if(rooms.size<2) return new Set()
  const graph=new Map<string,Set<string>>()
  const link=(a:string,b:string)=>{if(!graph.has(a))graph.set(a,new Set());if(!graph.has(b))graph.set(b,new Set());graph.get(a)!.add(b);graph.get(b)!.add(a)}
  const eligible=new Set(routes.map(route=>route.id))
  for(const route of routes) for(const [index,anchor] of [route.startAnchor,route.endAnchor].entries()) {
    const owner=`r:${route.id}`
    if(anchor.kind==='roomPort' || anchor.kind==='door') link(owner,`m:${anchor.roomId}`)
    else if(anchor.kind==='junction') link(owner,`j:${anchor.junctionId}`)
    else if(anchor.kind==='corridorPoint' && eligible.has(anchor.corridorId)) link(owner,`r:${anchor.corridorId}`)
    else link(owner,`f:${route.id}:${index}`)
  }
  const queue=[...graph].filter(([key,edges])=>!key.startsWith('m:') && edges.size<2).map(([key])=>key)
  for(let index=0;index<queue.length;index++) {
    const key=queue[index],edges=graph.get(key)
    if(!edges || edges.size>=2 || key.startsWith('m:'))continue
    for(const neighbour of edges) {const adjacent=graph.get(neighbour)!;adjacent.delete(key);if(!neighbour.startsWith('m:') && adjacent.size<2)queue.push(neighbour)}
    graph.delete(key)
  }
  const seen=new Set<string>(),result=new Set<StableId>()
  for(const key of graph.keys()) {
    if(seen.has(key))continue
    const component=[key];seen.add(key)
    for(let index=0;index<component.length;index++) for(const next of graph.get(component[index]) ?? []) if(!seen.has(next)){seen.add(next);component.push(next)}
    if(component.filter(node=>node.startsWith('m:')).length>=2) for(const node of component) if(node.startsWith('r:'))result.add(stableId(node.slice(2)))
  }
  return result
}
function copyRichRoomReferences<T>(value: T, deckId: StableId, rooms: ReadonlySet<StableId>, idMap: ReadonlyMap<StableId, StableId>): T {
  if (Array.isArray(value)) return value.map(item => copyRichRoomReferences(item, deckId, rooms, idMap)) as T
  if (value === null || typeof value !== 'object') return value
  const object = value as { type?: string; attrs?: { deckId?: StableId; roomId?: StableId } }
  if (object.type === 'roomReference' && object.attrs?.deckId === deckId && object.attrs.roomId && rooms.has(object.attrs.roomId)) {
    return { ...object, attrs: { ...object.attrs, roomId: idMap.get(object.attrs.roomId) } } as T
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copyRichRoomReferences(item, deckId, rooms, idMap)])) as T
}

export function appendObjectCopy(document: EditorDocument, deck: MapDeck, plan: ObjectCopyPlan, delta: IntPoint, sourceLayers: readonly MapLayer[] = deck.layers): EditorDocument {
  const shift = (point: IntPoint): IntPoint => {
    const x = point.x + delta.x, y = point.y + delta.y
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) throw new RangeError('Copy position exceeds safe geometry units')
    return { x, y }
  }
  const rooms = plan.rooms.map(room => ({ ...room, geometry: room.geometry.kind === 'rect' ? { ...room.geometry, ...shift(room.geometry) }
    : { kind: 'polygon' as const, geometry: { polygons: room.geometry.geometry.polygons.map(polygon => ({ outer: polygon.outer.map(shift), holes: polygon.holes?.map(hole => hole.map(shift)) })) } } }))
  const routes = plan.routes.map(route => ({ ...route,
    startAnchor: route.startAnchor.kind === 'free' ? { ...route.startAnchor, position: shift(route.startAnchor.position) } : route.startAnchor,
    endAnchor: route.endAnchor.kind === 'free' ? { ...route.endAnchor, position: shift(route.endAnchor.position) } : route.endAnchor,
    path: { ...route.path, points: route.path.points.map(point => ({ ...point, position: shift(point.position) })) },
  }))
  const copiedDeck: MapDeck = { ...deck, rooms: [...deck.rooms, ...rooms], routes: [...deck.routes, ...routes], doors: [...deck.doors, ...plan.doors],
    junctions: [...deck.junctions, ...plan.junctions.map(value => ({ ...value, position: shift(value.position) }))],
    layers: deck.layers.map(layer => ({ ...layer, elements: [...layer.elements, ...sourceLayers.filter(source => source.id === layer.id).flatMap(source => source.elements).filter(value => plan.idMap.has(value.id)).map(value => ({ ...value, id: plan.idMap.get(value.id)! }))] })),
    ...(deck.pressure ? { pressure: { ...deck.pressure, compartments: [...deck.pressure.compartments.map(value => value.id === deck.pressure!.outsideCompartmentId ? { ...value, roomIds: [...value.roomIds, ...rooms.filter(room => room.pressureCompartmentId === value.id).map(room => room.id)] } : value), ...plan.compartments],
      interlockGroups: [...deck.pressure.interlockGroups, ...plan.interlockGroups], exteriorHatchDoorIds: [...deck.pressure.exteriorHatchDoorIds, ...plan.exteriorHatchDoorIds] } } : {}),
  }
  const copiedNotes = plan.annotations.map(note => ({ ...note, position: note.roomId ? note.position : shift(note.position) }))
  return { ...document, locks: [...document.locks, ...plan.locks], decks: document.decks.map(value => value.id === deck.id ? copiedDeck : value),
    ...(plan.groups.length ? { groups: [...document.groups ?? [], ...plan.groups] } : {}),
    ...(copiedNotes.length ? { annotations: [...document.annotations ?? [], ...copiedNotes] } : {}),
    ...(plan.props.length ? { props: [...document.props ?? [], ...plan.props.map(prop => ({ ...prop, position: prop.roomId ? prop.position : shift(prop.position) }))] } : {}),
    ...(plan.roomNotes.length ? { roomNotes: [...document.roomNotes ?? [], ...plan.roomNotes] } : {}),
  }
}
