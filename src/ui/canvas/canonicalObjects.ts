import type { Rect } from '../../core/types'
import { annotationPosition, type EditorDocument } from '../../domain/editorDocument'
import { propBounds } from '../../domain/editorProps'
import { layoutAnnotation } from '../../domain/annotationTextLayout'
import { entityOwnerLayers, getEntityLayerState, isEntityEditLocked } from '../../domain/editorLayers'
import type { MapDeck, Room, StableId } from '../../domain/mapDocumentV2'
import type { EditorSelection, EditorViewport } from '../../store/editorStore'
import { CANONICAL_CANVAS_GRID_SIZE, CANONICAL_UNITS_PER_CELL } from './canonicalCanvasProjection'

export const CANONICAL_OBJECT_TYPES = [
  { kind: 'room', label: 'Rooms' },
  { kind: 'corridor', label: 'Corridors' },
  { kind: 'door', label: 'Doors' },
  { kind: 'junction', label: 'Junctions' },
  { kind: 'annotation', label: 'Labels / Notes' },
  { kind: 'prop', label: 'Furniture / Equipment' },
] as const
export type CanonicalObjectKind = (typeof CANONICAL_OBJECT_TYPES)[number]['kind']
export interface CanonicalObjectEntry {
  readonly id: StableId
  readonly kind: CanonicalObjectKind
  readonly title: string
  readonly detail: string
  readonly tags: readonly string[]
  readonly layerIds: readonly StableId[]
  readonly layerName: string
  readonly hidden: boolean
  /** At least one relevant edit scope is protected. */
  readonly locked: boolean
  readonly bounds: Rect | null
  readonly searchText: string
}
export interface CanonicalObjectFilter {
  readonly query?: string
  readonly kind?: CanonicalObjectKind | ''
  readonly layerId?: string
  readonly hiddenOnly?: boolean
  readonly lockedOnly?: boolean
}
const scale = CANONICAL_CANVAS_GRID_SIZE / CANONICAL_UNITS_PER_CELL
const number = (index: number) => String(index + 1).padStart(2, '0')
const searchable = (text: string) => text.normalize('NFKC').toLowerCase()
function pointBounds(points: readonly { readonly x: number; readonly y: number }[], padding = 0): Rect | null {
  if (!points.length) return null
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const point of points) {
    minX = Math.min(minX, point.x); minY = Math.min(minY, point.y)
    maxX = Math.max(maxX, point.x); maxY = Math.max(maxY, point.y)
  }
  return { x: minX - padding, y: minY - padding, width: maxX - minX + 2 * padding, height: maxY - minY + 2 * padding }
}
function roomBounds(room: Room): Rect | null {
  const geometry = room.geometry
  return geometry.kind === 'rect' ? geometry : pointBounds(geometry.geometry.polygons.flatMap(polygon => polygon.outer))
}
function canvasBounds(bounds: Rect | null): Rect | null {
  return bounds === null ? null : { x: bounds.x * scale, y: bounds.y * scale, width: bounds.width * scale, height: bounds.height * scale }
}

/** Read-only inventory. It never projects through the editable legacy model. */
export function canonicalObjectEntries(document: EditorDocument, deckId: string): readonly CanonicalObjectEntry[] {
  const deck = document.decks.find(value => value.id === deckId)
  if (!deck) return []
  const entries: CanonicalObjectEntry[] = []
  const roomName = (id: string) => deck.rooms.find(room => room.id === id)?.name ?? id
  const add = (kind: CanonicalObjectKind, id: StableId, title: string, detail: string, tags: readonly string[],
    bounds: Rect | null, declaredLayerId?: StableId, extraLocked = false, extraSearch = '') => {
    const entityKind = kind === 'corridor' ? 'route' : kind
    const owners = entityOwnerLayers(deck, entityKind, id, declaredLayerId)
    const layerName = owners.map(layer => layer.name).join(', ')
    const state = getEntityLayerState(deck, entityKind, id, declaredLayerId)
    entries.push({ id, kind, title, detail, tags, layerIds: owners.map(layer => layer.id), layerName,
      hidden: !state.visible,
      locked: extraLocked || isEntityEditLocked(document, deck, entityKind, id, declaredLayerId, ['geometry', 'content', 'connections', 'routes', 'style']),
      bounds: canvasBounds(bounds), searchText: searchable([title, detail, ...tags, layerName, id, extraSearch].join(' ')),
    })
  }
  for (const [index, room] of deck.rooms.entries()) {
    add('room', room.id, `${number(index)} · ${room.name}`, room.type, room.tags, roomBounds(room))
  }
  const anchorLabel = (anchor: MapDeck['routes'][number]['startAnchor']) =>
    'roomId' in anchor ? roomName(anchor.roomId) : anchor.kind === 'junction' ? 'Junction' : anchor.kind === 'corridorPoint' ? 'Corridor connection' : 'Free endpoint'
  for (const [index, route] of deck.routes.entries()) {
    add('corridor', route.id, `Corridor ${number(index)}`, `${anchorLabel(route.startAnchor)} → ${anchorLabel(route.endAnchor)} · ${route.kind}`,
      [route.kind], pointBounds(route.path.points.map(point => point.position), route.width / 2), route.layerId)
  }
  for (const [index, door] of deck.doors.entries()) {
    const room = deck.rooms.find(value => value.id === door.roomId)
    const port = room?.ports.find(value => value.id === door.portId)
    const rect = room ? roomBounds(room) : null
    let bounds: Rect | null = null
    if (rect && port) {
      const x = rect.x + (port.side === 'east' ? rect.width : port.side === 'west' ? 0 : rect.width * port.offset)
      const y = rect.y + (port.side === 'south' ? rect.height : port.side === 'north' ? 0 : rect.height * port.offset)
      bounds = pointBounds([{ x, y }], CANONICAL_UNITS_PER_CELL / 2)
    }
    add('door', door.id, `Door ${number(index)}`, `${roomName(door.roomId)} · ${door.semantic}`,
      [door.semantic, ...(door.pressureRole ? [door.pressureRole] : [])], bounds, undefined,
      !!room && isEntityEditLocked(document, deck, 'room', room.id, undefined, ['geometry', 'content', 'connections', 'routes']))
  }
  for (const [index, junction] of deck.junctions.entries()) {
    add('junction', junction.id, `Junction ${number(index)}`, `${junction.kind} · ${junction.routeIds.length} corridors`,
      [junction.kind], pointBounds([junction.position], CANONICAL_UNITS_PER_CELL * 0.75))
  }
  for (const note of document.annotations ?? []) {
    if (note.deckId !== deck.id) continue
    const position = annotationPosition(document, note)
    const layout = layoutAnnotation(note)
    add('annotation', note.id, note.text.split(/\r?\n/, 1)[0],
      `${note.visibility === 'gm' ? 'GM note' : 'Player label'}${note.roomId ? ` · ${roomName(note.roomId)}` : ''}`,
      [note.visibility], { ...position, width: note.width, height: layout.height }, note.layerId,
      !!note.roomId && isEntityEditLocked(document, deck, 'room', note.roomId, undefined, ['geometry', 'content']), note.text)
  }
  for (const prop of document.props ?? []) {
    if (prop.deckId !== deck.id) continue
    add('prop', prop.id, prop.name, `${prop.templateId}${prop.roomId ? ` · ${roomName(prop.roomId)}` : ''}`,
      [prop.templateId, prop.visibility], propBounds(document, prop), prop.layerId,
      !!prop.locked || !!prop.roomId && isEntityEditLocked(document, deck, 'room', prop.roomId, undefined, ['geometry', 'content']), prop.name)
  }
  return entries
}
export function filterCanonicalObjects(entries: readonly CanonicalObjectEntry[], filter: CanonicalObjectFilter): readonly CanonicalObjectEntry[] {
  const words = searchable(filter.query ?? '').trim().split(/\s+/).filter(Boolean)
  return entries.filter(entry => (!filter.kind || entry.kind === filter.kind)
    && (!filter.layerId || entry.layerIds.includes(filter.layerId as StableId))
    && (!filter.hiddenOnly || entry.hidden) && (!filter.lockedOnly || entry.locked)
    && words.every(word => entry.searchText.includes(word)))
}
export function canonicalSelectionBounds(entries: readonly CanonicalObjectEntry[], selection: EditorSelection | null): Rect | null {
  const kind = selection?.kind === 'route' ? 'corridor' : selection?.kind
  const selected = entries.filter(entry => (kind === 'mixed' || entry.kind === kind) && selection?.ids.includes(entry.id))
  const corners = selected.flatMap(entry => entry.bounds ? [
    { x: entry.bounds.x, y: entry.bounds.y },
    { x: entry.bounds.x + entry.bounds.width, y: entry.bounds.y + entry.bounds.height },
  ] : [])
  return pointBounds(corners)
}
/** Center preserves zoom. Explicit Focus fits the bounds with comfortable padding. */
export function canonicalObjectViewport(bounds: Rect | null, viewport: EditorViewport,
  canvas: { readonly width: number; readonly height: number }, fit = false): EditorViewport | null {
  if (!bounds || ![bounds.x, bounds.y, bounds.width, bounds.height, canvas.width, canvas.height, viewport.zoom].every(Number.isFinite)
    || bounds.width < 0 || bounds.height < 0 || canvas.width <= 0 || canvas.height <= 0 || viewport.zoom <= 0) return null
  const zoom = fit ? Math.max(0.1, Math.min(2, Math.max(1, canvas.width - 80) / Math.max(40, bounds.width),
    Math.max(1, canvas.height - 80) / Math.max(40, bounds.height))) : viewport.zoom
  return { x: canvas.width / 2 - (bounds.x + bounds.width / 2) * zoom,
    y: canvas.height / 2 - (bounds.y + bounds.height / 2) * zoom, zoom }
}


/** Orthogonal corridor hits use individual segments, including crossings with endpoints outside. */
export function canonicalMarqueeObjects(document: EditorDocument, deckId: string, rect: Rect): CanonicalObjectEntry[] {
  const deck = document.decks.find(value => value.id === deckId)
  if (!deck) return []
  const intersects = (bounds: Rect) => bounds.x <= rect.x + rect.width && bounds.x + bounds.width >= rect.x
    && bounds.y <= rect.y + rect.height && bounds.y + bounds.height >= rect.y
  const scale = CANONICAL_CANVAS_GRID_SIZE / CANONICAL_UNITS_PER_CELL
  return canonicalObjectEntries(document, deckId).filter(entry => {
    if (entry.hidden || !entry.bounds || !intersects(entry.bounds)) return false
    if (entry.kind !== 'corridor') return true
    const route = deck.routes.find(value => value.id === entry.id)!
    const padding = route.width * scale / 2
    return route.path.points.slice(1).some((point, index) => {
      const start = route.path.points[index].position, end = point.position
      return intersects({ x: Math.min(start.x, end.x) * scale - padding, y: Math.min(start.y, end.y) * scale - padding,
        width: Math.abs(end.x - start.x) * scale + padding * 2, height: Math.abs(end.y - start.y) * scale + padding * 2 })
    })
  })
}
