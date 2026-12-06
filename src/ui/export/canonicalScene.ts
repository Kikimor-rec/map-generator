import { getRoomPortPosition } from '../../domain/mapDocumentV2'
import { verticalConnectionForRoom, verticalStopDrawing } from '../../domain/editorVerticalConnections'
import type { IntPoint, MultiPolygon } from '../../geometry/types'
import type { Room } from '../../domain/mapDocumentV2'
import { annotationPosition, type EditorDocument } from '../../domain/editorDocument'
import { getEntityLayerState, getOverlayLayerState, getRoomLabelLayerState, type EntityLayerState } from '../../domain/editorLayers'
import { layoutAnnotation } from '../../domain/annotationTextLayout'
import { CANONICAL_CANVAS_GRID_SIZE, CANONICAL_UNITS_PER_CELL } from '../canvas/canonicalCanvasProjection'
import { createGeometryWorkBudget } from '../../domain/editorHullGeometry'
import { roomLabelBox } from '../../domain/editorRoomGeometry'
import { layoutRoomLabel, measureLabelWidth } from '../canvas/roomLabelLayout'
import { propDrawing } from './propSymbols'
import { getCompositionSections } from '../../domain/editorFacilityComposition'
import { FACILITY_SECTION_COLORS } from '../facilitySectionStyle'

export interface SceneBounds { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
export interface SceneExportOptions {
  readonly audience?: 'player' | 'gm'
  readonly layerIds?: readonly string[]
  readonly theme?: 'blueprint' | 'print'
  readonly compositionOverview?: boolean
}
export type SceneRole = 'hull' | 'section' | 'void' | 'route' | 'overview-route' | 'room' | 'door' | 'overview-hatch' | 'prop' | 'label' | 'annotation-box' | 'annotation-text'
export interface SceneStyle { readonly role: SceneRole; readonly opacity: number; readonly strokeWidth: number; readonly gm?: boolean; readonly section?: string; readonly order?: number }
export interface ScenePoint { readonly x: number; readonly y: number }
interface PrimitiveBase { readonly style: SceneStyle; readonly id?: string }
export type ScenePrimitive = PrimitiveBase & (
  { readonly kind: 'path'; readonly rings: readonly (readonly ScenePoint[])[] } |
  { readonly kind: 'rect'; readonly rect: SceneBounds; readonly radius?: number } |
  { readonly kind: 'polyline'; readonly points: readonly ScenePoint[] } |
  { readonly kind: 'line'; readonly start: ScenePoint; readonly end: ScenePoint } |
  { readonly kind: 'text'; readonly x: number; readonly y: number; readonly text: string; readonly fontSize: number;
    readonly align: 'left' | 'center'; readonly maxWidth: number; readonly number?: string; readonly title?: string }
)
export interface CanonicalScene {
  readonly deckName: string
  readonly bounds: SceneBounds
  readonly primitives: readonly ScenePrimitive[]
  readonly rooms: readonly { readonly id: string; readonly number: string; readonly name: string }[]
  readonly theme: 'blueprint' | 'print'
  readonly grid: EntityLayerState
}
export const SCENE_CELL_SIZE = CANONICAL_CANVAS_GRID_SIZE
const SCALE = SCENE_CELL_SIZE / CANONICAL_UNITS_PER_CELL
export const SCENE_MARGIN = 12
const MAX_SCENE_TEXT = 1_048_576
export const SCENE_PALETTES = {
  blueprint: { background: '#101827', hull: '#101827', room: '#172554', void: '#020617', hullStroke: '#60a5fa', roomStroke: '#93c5fd', voidStroke: '#475569', route: '#64748b', door: '#fbbf24', text: '#e2e8f0', grid: '#94a3b8', note: '#0f172a', noteStroke: '#00d4ff', gmNote: '#7c3aed', gmStroke: '#c084fc' },
  print: { background: '#ffffff', hull: '#fafafa', room: '#ffffff', void: '#e2e8f0', hullStroke: '#334155', roomStroke: '#475569', voidStroke: '#64748b', route: '#cbd5e1', door: '#0f172a', text: '#172033', grid: '#94a3b8', note: '#f0f9ff', noteStroke: '#0369a1', gmNote: '#faf5ff', gmStroke: '#7e22ce' },
} as const
export function sceneColors(style: SceneStyle, theme: CanonicalScene['theme']) {
  const p = SCENE_PALETTES[theme]
  switch (style.role) {
    case 'hull': return { fill: p.hull, stroke: p.hullStroke }
    case 'section': {
      const color = style.section ? FACILITY_SECTION_COLORS[style.section] : undefined
      return { fill: color?.fill ?? p.hull, stroke: color?.stroke ?? p.hullStroke }
    }
    case 'void': return { fill: p.void, stroke: p.voidStroke }
    case 'room': return { fill: p.room, stroke: p.roomStroke }
    case 'route': return { stroke: p.route }
    case 'overview-route': return { stroke: theme === 'print' ? '#546c87' : '#9eb3ce' }
    case 'door': return { stroke: p.door }
    case 'overview-hatch': return { stroke: theme === 'print' ? '#a6480c' : p.door }
    case 'prop': return { stroke: p.roomStroke }
    case 'annotation-box': return { fill: style.gm ? p.gmNote : p.note, stroke: style.gm ? p.gmStroke : p.noteStroke }
    default: return { fill: p.text }
  }
}
function finite(value: number): number { if (!Number.isFinite(value)) throw new TypeError('Scene coordinates must be finite'); return value }
function scaled(value: IntPoint): ScenePoint { return { x: finite(value.x) * SCALE, y: finite(value.y) * SCALE } }
function rings(geometry: MultiPolygon): readonly (readonly ScenePoint[])[] {
  const count = geometry.polygons.reduce((total, polygon) => total + polygon.outer.length + (polygon.holes ?? []).reduce((n, ring) => n + ring.length, 0), 0)
  if (count > 100_000) throw new RangeError('Map geometry exceeds 100,000 vertices')
  return geometry.polygons.flatMap(polygon => [polygon.outer, ...(polygon.holes ?? [])].map(ring => {
    if (ring.length < 3) throw new TypeError('Scene rings need at least three points')
    return ring.map(scaled)
  }))
}
function doorPosition(room: Room, portId: string): (ScenePoint & { vertical: boolean }) | undefined {
  const port = room.ports.find(value => value.id === portId)
  if (!port) return
  return {...scaled(getRoomPortPosition(room.geometry,port)),vertical:port.side === 'east' || port.side === 'west'}
}

/** Filters privacy and layers before constructing any bounds or print pages. No viewport state is read. */
export function buildCanonicalScene(document: EditorDocument, deckId?: string, options: SceneExportOptions = {}): CanonicalScene {
  const activeDeck = deckId === undefined ? document.decks[0] : document.decks.find(value => value.id === deckId)
  if (!activeDeck) throw new TypeError('Active deck does not exist')
  const deck = activeDeck
  if (options.theme !== undefined && !['print', 'blueprint'].includes(options.theme)) throw new TypeError('Unknown export theme')
  if (options.audience !== undefined && !['gm', 'player'].includes(options.audience)) throw new TypeError('Unknown export audience')
  if (options.layerIds?.some(id => !deck.layers.some(layer => layer.id === id))) throw new TypeError('Unknown export layer')
  function layerStyle(kind: string, id: string, declared?: string): EntityLayerState | undefined {
    const state = getEntityLayerState(deck, kind, id, declared, options.layerIds)
    return state.visible ? state : undefined
  }
  const primitives: ScenePrimitive[] = []
  const labels: ScenePrimitive[] = []
  const roomKey: CanonicalScene['rooms'][number][] = []
  const labelBudget = createGeometryWorkBudget()
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, textSize = deck.name.length
  function textBudget(text: string) { textSize += text.length; if (textSize > MAX_SCENE_TEXT) throw new RangeError('Map export text exceeds 1 MiB') }
  function add(p: ScenePrimitive, target = primitives) {
    if (primitives.length + labels.length > 50_000) throw new RangeError('Map export contains too many primitives')
    const pad = p.style.strokeWidth / 2
    function bound(x: number, y: number, padding = pad) {
      finite(x); finite(y); minX = Math.min(minX, x - padding); minY = Math.min(minY, y - padding)
      maxX = Math.max(maxX, x + padding); maxY = Math.max(maxY, y + padding)
    }
    if (p.kind === 'path') p.rings.forEach(ring => ring.forEach(point => bound(point.x, point.y)))
    else if (p.kind === 'rect') { bound(p.rect.x, p.rect.y); bound(p.rect.x + p.rect.width, p.rect.y + p.rect.height) }
    else if (p.kind === 'polyline') p.points.forEach(point => bound(point.x, point.y))
    else if (p.kind === 'line') { bound(p.start.x, p.start.y); bound(p.end.x, p.end.y) }
    else {
      textBudget(p.text)
      const width = Math.min(p.maxWidth, measureLabelWidth(p.text, p.fontSize))
      const left = p.align === 'center' ? p.x - width / 2 : p.x
      bound(left, p.y - p.fontSize / 2, 0); bound(left + width, p.y + p.fontSize / 2, 0)
    }
    target.push(p)
  }
  const hullLayer = layerStyle('envelope', deck.facilityEnvelope.id)
  const composition = document.facilityCompositions?.find(entry => entry.deckId === deck.id)
  const overview = Boolean(composition && options.compositionOverview)
  if (hullLayer) add({ kind: 'path', rings: rings(deck.facilityEnvelope.geometry), style: { role: 'hull', order: hullLayer.order, opacity: hullLayer.opacity, strokeWidth: overview ? 6 : 3 } })
  if (hullLayer && composition) for (const section of getCompositionSections(composition)) {
    add({ kind: 'path', rings: rings(section.geometry), style: { role: 'section', section: section.id,
      order: hullLayer.order, opacity: hullLayer.opacity * (overview ? 0.25 : 0.18), strokeWidth: 2 } })
  }
  for (const value of deck.structuralVoids) {
    if (options.audience === 'player' && !value.visibleToPlayer) continue
    const layer = layerStyle('structuralVoid', value.id)
    if (layer) add({ kind: 'path', rings: rings(value.geometry), style: { role: 'void', order: layer.order, opacity: layer.opacity, strokeWidth: 3 } })
  }
  for (const route of deck.routes) {
    const layer = layerStyle('route', route.id, route.layerId)
    if (layer) add({ kind: 'polyline', points: route.path.points.map(p => scaled(p.position)), style: { role: overview ? 'overview-route' : 'route', order: layer.order, opacity: layer.opacity, strokeWidth: Math.max(1, finite(route.width) * SCALE) } })
  }
  for (const [index, room] of deck.rooms.entries()) {
    const layer = layerStyle('room', room.id)
    const labelLayer = getRoomLabelLayerState(deck, room.id, options.layerIds)
    if (!layer && !labelLayer.visible) continue
    const style: SceneStyle = { role: 'room', opacity: layer?.opacity ?? 0, order: layer?.order, strokeWidth: overview ? 5 : 2 }
    const number = String(index + 1).padStart(2, '0')
    textBudget(room.name)
    roomKey.push({ id: room.id, name: room.name, number })
    const box = roomLabelBox(room.geometry,labelBudget)
    const { x, y } = scaled(box)
    const width = finite(box.width) * SCALE, height = finite(box.height) * SCALE
    if (room.geometry.kind === 'polygon') {
      if (layer) add({ kind: 'path', rings: rings(room.geometry.geometry), style })
      if (width <= 0 || height <= 0) continue
    } else {
      if (width <= 0 || height <= 0) throw new TypeError('Room dimensions must be positive')
      if (layer) add({ kind: 'rect', rect: { x, y, width, height }, style })
    }
    const vertical=verticalConnectionForRoom(document,deck.id,room.id)
    if(vertical && (vertical.visibility==='player' || options.audience!=='player')) {
      const stop=vertical.stops.find(value=>value.deckId===deck.id)!,drawing=verticalStopDrawing(document,vertical,stop)
      if(layer) for(const points of drawing.lines) add({kind:'polyline',id:vertical.id,points:points.map(scaled),style:{role:'door',order:layer.order,opacity:layer.opacity,strokeWidth:1.5}})
      if(labelLayer.visible) for(const [text,y] of [[drawing.name,drawing.nameY],[drawing.destinations,drawing.levelsY]] as const) add({kind:'text',id:vertical.id,text,x:drawing.x*SCALE,y:y*SCALE,fontSize:drawing.fontSize*SCALE,align:'center',maxWidth:drawing.maxWidth*SCALE,
        style:{role:'label',order:labelLayer.order,opacity:labelLayer.opacity,strokeWidth:0}},labels)
      continue
    }
    if (!labelLayer.visible) continue
    const label = layoutRoomLabel(room.name, number, Math.max(1, width - 16), Math.max(1, height - 16), overview ? 38 : 14)
    label.lines.forEach((text, line) => add({ kind: 'text', x: x + width / 2,
      y: y + height / 2 + (line - (label.lines.length - 1) / 2) * label.fontSize * 1.2,
      text, fontSize: label.fontSize, align: 'center', maxWidth: Math.max(1, width - 8), number, title: room.name,
      style: { role: 'label', opacity: labelLayer.opacity, order: labelLayer.order, strokeWidth: 0 } }, labels))
  }
  for (const door of deck.doors) {
    const layer = layerStyle('door', door.id)
    if (!layer) continue
    const room = deck.rooms.find(room => room.id === door.roomId)
    const p = room && doorPosition(room, door.portId)
    if (!p) continue
    const exteriorHatch = overview && door.exterior
    const halfLength = exteriorHatch ? 24 : 12
    const x = p.vertical ? 0 : halfLength, y = p.vertical ? halfLength : 0
    add({ kind: 'line', start: { x: p.x - x, y: p.y - y }, end: { x: p.x + x, y: p.y + y },
      style: { role: exteriorHatch ? 'overview-hatch' : 'door', order: layer.order, opacity: layer.opacity, strokeWidth: overview ? 8 : 4 } })
  }
  for (const prop of document.props ?? []) {
    if (prop.deckId !== deck.id || (options.audience === 'player' && prop.visibility !== 'player')) continue
    const layer = layerStyle('prop', prop.id, prop.layerId)
    if (!layer) continue
    for (const stroke of propDrawing(document, prop)) {
      const points = stroke.points.map(scaled)
      if (stroke.closed) points.push(points[0])
      add({ kind: 'polyline', id: prop.id, points, style: { role: 'prop', order: layer.order, opacity: layer.opacity, strokeWidth: 2 } })
    }
  }
  primitives.push(...labels)
  for (const note of document.annotations ?? []) {
    if (note.deckId !== deck.id || (options.audience === 'player' && note.visibility !== 'player')) continue
    const layer = layerStyle('room', note.id, note.layerId)
    if (!layer) continue
    textBudget(note.text)
    const p = scaled(annotationPosition(document, note)), layout = layoutAnnotation(note)
    const font = note.fontSize * SCALE, width = note.width * SCALE
    const style = { opacity: layer.opacity, order: layer.order, gm: note.visibility === 'gm', strokeWidth: font / 20 }
    add({ kind: 'rect', id: note.id, rect: { ...p, width, height: layout.height * SCALE }, radius: font / 4, style: { ...style, role: 'annotation-box' } })
    layout.lines.forEach((text, index) => add({ kind: 'text', id: note.id, x: p.x + layout.padding * SCALE,
      y: p.y + (layout.padding + (index + .5) * layout.lineHeight) * SCALE,
      text, fontSize: font, maxWidth: width - 2 * layout.padding * SCALE, align: 'left', style: { ...style, role: 'annotation-text', strokeWidth: 0 } }))
  }
  if (!primitives.length) throw new TypeError('Deck has no exportable geometry on selected layers')
  const bounds = { x: minX - SCENE_MARGIN, y: minY - SCENE_MARGIN, width: maxX - minX + 2 * SCENE_MARGIN, height: maxY - minY + 2 * SCENE_MARGIN }
  if (!Object.values(bounds).every(Number.isFinite) || bounds.width <= 0 || bounds.height <= 0) throw new TypeError('Invalid scene bounds')
  return { deckName: deck.name, bounds, primitives: primitives.sort((a, b) => (a.style.order ?? 0) - (b.style.order ?? 0)),
    rooms: roomKey, theme: options.theme ?? 'blueprint', grid: getOverlayLayerState(deck, options.layerIds) }
}

/** Import/Fit must also accept saved maps whose layers are all hidden or transparent. */
export function canonicalDeckFitBounds(document: EditorDocument, deckId?: string): SceneBounds {
  const decks = document.decks.map(deck => ({ ...deck, layers: deck.layers.map(layer => ({ ...layer, visible: true, opacity: 1 })) }))
  return buildCanonicalScene({ ...document, decks }, deckId, { audience: 'gm' }).bounds
}

/** Share paint order across SVG and PDF; legacy grids sit between geometry and text. */
export function scenePaintItems(scene: CanonicalScene, includeGrid: boolean): readonly (ScenePrimitive | { readonly kind: 'grid' })[] {
  const items: (ScenePrimitive | { readonly kind: 'grid'; readonly order: number })[] = [...scene.primitives]
  if (includeGrid && scene.grid.visible) items.push({ kind: 'grid', order: scene.grid.order })
  const order = (item: typeof items[number]) => item.kind === 'grid' ? item.order : item.style.order ?? 0
  const rank = (item: typeof items[number]) => item.kind === 'grid' ? 1
    : item.style.role === 'label' || item.style.role.startsWith('annotation') ? 2 : 0
  return items.sort((a, b) => order(a) - order(b) || rank(a) - rank(b))
}
