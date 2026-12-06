import type { EditorDocument } from './editorDocument'
import { verticalConnectionIds } from './editorVerticalConnections'
import type { LockScope, MapDeck, MapLayer, StableId } from './mapDocumentV2'
import { mapDeckStableIds, stableId } from './mapDocumentV2'

export const MAX_EDITOR_LAYERS = 64
export const STANDARD_EDITOR_LAYERS = [
  { role: 'background', name: 'Background', type: 'vector' },
  { role: 'routes', name: 'Corridors', type: 'vector' },
  { role: 'rooms', name: 'Rooms', type: 'vector' },
  { role: 'props', name: 'Props / Icons', type: 'vector' },
  { role: 'labels', name: 'Labels', type: 'label' },
  { role: 'notes', name: 'GM Notes', type: 'label' },
  { role: 'networks', name: 'Networks', type: 'vector' },
  { role: 'overlays', name: 'Overlays', type: 'overlay' },
] as const
export const CUSTOM_LAYER_ROLES = ['vector', 'label', 'overlay'] as const
export function isVectorLayer(layer: MapLayer): boolean {
  return !['label', 'overlay', 'labels', 'notes', 'overlays'].includes(layer.role)
}
export interface EntityLayerState {
  readonly visible: boolean
  readonly opacity: number
  readonly locked: boolean
  readonly order: number
  readonly layerId?: StableId
}
function effective(layers: readonly MapLayer[], selected?: readonly string[]): EntityLayerState {
  const visible = layers.filter(layer => layer.opacity > 0 && (selected ? selected.includes(layer.id) : layer.visible))
    .sort((a, b) => b.opacity - a.opacity || a.order - b.order || a.id.localeCompare(b.id))
  const layer = visible[0]
  return { visible: !!layer, opacity: layer?.opacity ?? 0, locked: layers.some(layer => layer.locked), order: layer?.order ?? 0, layerId: layer?.id }
}
/** Legacy objects without membership inherit Architecture (or the first layer). */
export function entityOwnerLayers(deck: MapDeck, kind: string, id: string, declaredLayerId?: string): readonly MapLayer[] {
  const owners = declaredLayerId ? deck.layers.filter(layer => layer.id === declaredLayerId)
    : deck.layers.filter(layer => layer.elements.some(element => element.kind === kind && element.id === id))
  if (owners.length && (kind !== 'room' || owners.some(layer => layer.role !== 'label'))) return owners
  const eligible = kind==='room'?deck.layers.filter(layer=>layer.role!=='label'):deck.layers
  const fallback = [...eligible].sort((a, b) => a.order - b.order).find(layer => layer.role === 'architecture') ?? eligible[0]
  return fallback ? [...owners, fallback] : owners
}
/** Explicit layer IDs can include hidden layers in export; editor calls omit them. */
export function getEntityLayerState(deck: MapDeck, kind: string, id: string, declaredLayerId?: string, selected?: readonly string[]): EntityLayerState {
  // Scoped automatic captions own their room for locks, not structural visibility.
  let owners = entityOwnerLayers(deck, kind, id, declaredLayerId)
  if(kind==='room') {
    owners=owners.filter(layer=>layer.role!=='label')
    if(!owners.length) {
      const eligible=deck.layers.filter(layer=>layer.role!=='label')
      const fallback=[...eligible].sort((a,b)=>a.order-b.order).find(layer=>layer.role==='architecture')??eligible[0]
      owners=fallback?[fallback]:[]
    }
  }
  if (!owners.length && selected === undefined) return { visible: true, opacity: 1, locked: false, order: 0 }
  return effective(owners, selected)
}
/** Scoped caption memberships override the legacy deck-wide Labels layer. */
export function getRoomLabelLayerState(deck: MapDeck, roomId: string, selected?: readonly string[]): EntityLayerState {
  const scoped=deck.layers.filter(layer=>layer.role==='label' && layer.elements.some(ref=>ref.kind==='room' && ref.id===roomId))
  if(scoped.length) return effective(scoped,selected)
  const master = deck.layers.filter(layer => layer.role === 'labels')
  return master.length ? effective(master, selected) : getEntityLayerState(deck, 'room', roomId, undefined, selected)
}
export function getOverlayLayerState(deck: MapDeck, selected?: readonly string[]): EntityLayerState {
  const master = deck.layers.filter(layer => layer.role === 'overlays')
  return master.length ? effective(master, selected) : { visible: true, opacity: 1, locked: false, order: 0 }
}
export function isEntityEditLocked(document: EditorDocument, deck: MapDeck, kind: string, id: string,
  declaredLayerId?: string, scopes: readonly LockScope[] = ['geometry', 'content', 'connections', 'routes'],
): boolean {
  const layers = entityOwnerLayers(deck, kind, id, declaredLayerId)
  if (layers.some(layer => layer.locked)) return true
  return document.locks.some(lock => {
    const target = lock.target
    if (!scopes.includes(lock.scope)) return false
    if (target.kind === 'document') return true
    if (target.deckId !== deck.id) return false
    if (target.kind === 'deck') return true
    return target.kind === 'entity' && (target.entityKind === kind && target.entityId === id ||
      target.entityKind === 'layer' && layers.some(layer => layer.id === target.entityId))
  })
}
/** Only explicit organize/New/Generate use this operation; Open preserves exact source memberships. */
export function organizeDeckLayers(document: EditorDocument, deck: MapDeck): void {
  const used = new Set<string>([document.id, ...document.decks.flatMap(d => [d.id, ...mapDeckStableIds(d)]),
    ...document.locks.map(lock => lock.id), ...(document.annotations ?? []).map(note => note.id), ...(document.props ?? []).map(prop => prop.id), ...verticalConnectionIds(document)])
  const layers = [...deck.layers]
  const originalArchitecture = layers.find(layer => layer.role === 'architecture')
  for (const standard of STANDARD_EDITOR_LAYERS) {
    if (layers.some(layer => layer.role === standard.role)) continue
    if (layers.length >= MAX_EDITOR_LAYERS) throw new RangeError(`A deck can contain at most ${MAX_EDITOR_LAYERS} layers`)
    let suffix = 0, name = `${deck.id}:layer:${standard.role}`
    while (used.has(name)) name = `${deck.id}:layer:${standard.role}:${++suffix}`
    used.add(name)
    layers.push({ id: stableId(name), name: standard.name, role: standard.role, visible: originalArchitecture?.visible ?? true, locked: false, opacity: originalArchitecture?.opacity ?? 1, order: Math.max(-1, ...layers.map(layer => layer.order)) + 1, elements: [] })
  }
  const roles: Record<string, string> = { envelope: 'background', structuralVoid: 'background', zone: 'background', room: 'rooms', port: 'rooms', route: 'routes', door: 'routes', junction: 'routes' }
  const architecture = layers.filter(layer => layer.role === 'architecture')
  for (const source of architecture) {
    for (const element of source.elements) {
      const target = layers.find(layer => layer.role === roles[element.kind])
      if (!target) continue
      if (!target.elements.some(value => value.kind === element.kind && value.id === element.id)) {
        ;(target as { elements: MapLayer['elements'] }).elements = [...target.elements, element]
      }
      if (element.kind === 'route') {
        ;(deck as { routes: MapDeck['routes'] }).routes = deck.routes.map(route => route.id === element.id ? { ...route, layerId: target.id } : route)
      }
    }
    ;(source as { elements: MapLayer['elements'] }).elements = source.elements.filter(element => !roles[element.kind])
  }
  // Imported documents can omit memberships for all entities except routes.
  const core = [
    { kind: 'envelope', id: deck.facilityEnvelope.id },
    ...deck.structuralVoids.map(value => ({ kind: 'structuralVoid', id: value.id })),
    ...deck.zonePolygons.map(value => ({ kind: 'zone', id: value.id })),
    ...deck.rooms.flatMap(room => [{ kind: 'room', id: room.id }, ...room.ports.map(port => ({ kind: 'port', id: port.id }))]),
    ...deck.doors.map(value => ({ kind: 'door', id: value.id })),
    ...deck.junctions.map(value => ({ kind: 'junction', id: value.id })),
  ] as { kind: MapLayer['elements'][number]['kind']; id: StableId }[]
  for (const element of core) {
    if (layers.some(layer => !(element.kind === 'room' && layer.role === 'label') && layer.elements.some(value => value.kind === element.kind && value.id === element.id))) continue
    const target = layers.find(layer => layer.role === roles[element.kind])!
    ;(target as { elements: MapLayer['elements'] }).elements = [...target.elements, element]
  }
  if (document.annotations) {
    ;(document as { annotations: EditorDocument['annotations'] }).annotations = document.annotations.map(note => {
      if (note.deckId !== deck.id || !architecture.some(layer => layer.id === note.layerId)) return note
      const target = layers.find(layer => layer.role === (note.visibility === 'gm' ? 'notes' : 'labels'))!
      return { ...note, layerId: target.id }
    })
  }
  if (document.props) {
    ;(document as { props: EditorDocument['props'] }).props = document.props.map(prop =>
      prop.deckId === deck.id && architecture.some(layer => layer.id === prop.layerId)
        ? { ...prop, layerId: layers.find(layer => layer.role === 'props')!.id } : prop)
  }
  ;(deck as { layers: MapDeck['layers'] }).layers = layers
}
