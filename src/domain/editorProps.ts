import { OBJECT_TEMPLATES, type ObjectTemplate } from '../generators/objectTemplates'
import type { IntPoint, MultiPolygon } from '../geometry/types'
import { GEOMETRY_UNITS_PER_CELL } from './geometryUnits'
import { hullContainsGeometry, closedHullPoint } from './editorHullGeometry'
import { routeIntersectsRoom, segmentsIntersect } from './canonicalRouteRouter'
import { isVectorLayer } from './editorLayers'
import { getRoomPortPosition, stableId, type MapDocumentV2, type Room, type StableId } from './mapDocumentV2'

const PIXELS_PER_CELL = 32
const UNITS_PER_LEGACY_PIXEL = GEOMETRY_UNITS_PER_CELL / PIXELS_PER_CELL
export const MAX_EDITOR_PROPS = 1000
export const MAX_EDITOR_PROP_NAME = 256
export const MIN_EDITOR_PROP_SIZE = 32
export const MAX_EDITOR_PROP_SIZE = 131072
export const MAX_EDITOR_PROP_PLACEMENT_WORK = 8_388_608

export interface EditorPropTemplate extends Omit<ObjectTemplate, 'width' | 'height'> {
  readonly width: number
  readonly height: number
}

/** Legacy templates expressed in canonical geometry units, without changing generator data. */
export const propTemplates: readonly EditorPropTemplate[] = Object.freeze(Object.values(OBJECT_TEMPLATES).map(template => Object.freeze({
  ...template,
  width: template.width * UNITS_PER_LEGACY_PIXEL,
  height: template.height * UNITS_PER_LEGACY_PIXEL,
})))

export interface PropContent {
  readonly templateId: string
  readonly name: string
  /** Absolute centre, or an offset from a pinned room's bounding-box origin. */
  readonly position: IntPoint
  readonly width: number
  readonly height: number
  readonly rotation: number
  readonly visibility: 'player' | 'gm'
  readonly roomId?: StableId
  /** Metadata lock; document, deck and layer locks remain MapDocumentV2 concerns. */
  readonly locked?: boolean
}

export interface EditorProp extends PropContent {
  readonly id: StableId
  readonly deckId: StableId
  readonly layerId: StableId
  /** Only untouched generated objects may be replaced by an interior reroll. */
  readonly origin?: 'interior'
}

export function asManualProp(prop: EditorProp): EditorProp {
  if (prop.origin === undefined) return prop
  const manual = { ...prop }
  delete manual.origin
  return manual
}

function roomBounds(room: Room): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } {
  if (room.geometry.kind === 'rect') return room.geometry
  const points = room.geometry.geometry.polygons.flatMap(polygon => polygon.outer)
  const xs = points.map(point => point.x)
  const ys = points.map(point => point.y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  const maxX = Math.max(...xs)
  const maxY = Math.max(...ys)
  return { x, y, width: maxX - x, height: maxY - y }
}

function roomGeometry(room: Room): MultiPolygon {
  if (room.geometry.kind === 'polygon') return room.geometry.geometry
  const { x, y, width, height } = room.geometry
  return { polygons: [{ outer: [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }], holes: [] }] }
}

function edgeCount(geometry: MultiPolygon): number {
  return geometry.polygons.reduce((total, polygon) => total + polygon.outer.length + (polygon.holes ?? []).reduce((sum, hole) => sum + hole.length, 0), 0)
}

/** Bounds exact containment and pairwise footprint work before interactive placement. */
export function estimatePropPlacementWork(document: MapDocumentV2, prop: EditorProp, allProps: readonly EditorProp[]): number {
  if (allProps.length > MAX_EDITOR_PROPS) throw new RangeError(`A map can contain at most ${MAX_EDITOR_PROPS} props`)
  const deck = propDeck(document, prop)
  const room = prop.roomId === undefined ? undefined : deck.rooms.find(candidate => candidate.id === prop.roomId)
  if (prop.roomId !== undefined && !room) throw new TypeError(`Prop ${prop.id} refers to a missing room`)
  const pinned = room === undefined ? 0 : edgeCount(roomGeometry(room))
  const hull = edgeCount(deck.facilityEnvelope.geometry)
  const roomEdges = deck.rooms.reduce((total, value) => total + edgeCount(roomGeometry(value)), 0)
  const voidEdges = deck.structuralVoids.reduce((total, value) => total + edgeCount(value.geometry), 0)
  const routePoints = deck.routes.reduce((total, value) => total + value.path.points.length, 0)
  const containment = (edges: number) => 4 * (2 * edges * edges + 8 * edges)
  return containment(hull) + containment(pinned) + allProps.length * 16 + deck.doors.length * (16 + deck.rooms.length) +
    (!prop.roomId ? deck.rooms.reduce((total, value) => total + containment(edgeCount(roomGeometry(value))), 0) + roomEdges * 4 + routePoints * 80 : 0) + voidEdges * 4
}
export function assertPropPlacementBudget(document: MapDocumentV2, prop: EditorProp, allProps: readonly EditorProp[]): void {
  const work = estimatePropPlacementWork(document, prop, allProps)
  if (!Number.isSafeInteger(work) || work > MAX_EDITOR_PROP_PLACEMENT_WORK) throw new RangeError('Prop placement exceeds the interactive geometry budget')
}

/** Closed contact is conservative for free props: walls and void edges stay clear. */
export function propContactsGeometry(footprint: MultiPolygon, geometry: MultiPolygon): boolean {
  const rings = (value: MultiPolygon) => value.polygons.flatMap(polygon => [polygon.outer, ...polygon.holes ?? []])
  const left = rings(footprint), right = rings(geometry)
  return left.some(ring => ring.some(point => closedHullPoint(point, geometry))) ||
    right.some(ring => ring.some(point => closedHullPoint(point, footprint))) ||
    left.some(a => right.some(b => a.some((point, i) => b.some((other, j) => segmentsIntersect(point, a[(i + 1) % a.length], other, b[(j + 1) % b.length])))))
}

function safeSum(left: number, right: number, label: string): number {
  const result = BigInt(left) + BigInt(right)
  if (result > BigInt(Number.MAX_SAFE_INTEGER) || result < BigInt(Number.MIN_SAFE_INTEGER)) throw new RangeError(`${label} exceeds safe geometry units`)
  return Number(result)
}

function propDeck(document: MapDocumentV2, prop: Pick<EditorProp, 'id' | 'deckId'>) {
  const deck = document.decks.find(candidate => candidate.id === prop.deckId)
  if (!deck) throw new TypeError(`Prop ${prop.id} has a missing deck`)
  return deck
}

export function propPosition(document: MapDocumentV2, prop: EditorProp): IntPoint {
  if (prop.roomId === undefined) return prop.position
  const room = propDeck(document, prop).rooms.find(candidate => candidate.id === prop.roomId)
  if (!room) throw new TypeError(`Prop ${prop.id} refers to a missing room`)
  const bounds = roomBounds(room)
  return Object.freeze({ x: safeSum(bounds.x, prop.position.x, 'Prop x coordinate'), y: safeSum(bounds.y, prop.position.y, 'Prop y coordinate') })
}

/** An integer, deterministic rounded footprint for every integer degree. */
export function propFootprint(document: MapDocumentV2, prop: EditorProp): MultiPolygon {
  const centre = propPosition(document, prop)
  const radians = prop.rotation * Math.PI / 180
  const cosine = Math.cos(radians)
  const sine = Math.sin(radians)
  const corners = [[-prop.width / 2, -prop.height / 2], [prop.width / 2, -prop.height / 2], [prop.width / 2, prop.height / 2], [-prop.width / 2, prop.height / 2]] as const
  const outer = corners.map(([x, y]) => {
    const offsetX = Math.round(x * cosine - y * sine)
    const offsetY = Math.round(x * sine + y * cosine)
    if (!Number.isSafeInteger(offsetX) || !Number.isSafeInteger(offsetY)) throw new RangeError('Prop footprint rotation exceeds safe geometry units')
    const point = { x: safeSum(centre.x, offsetX, 'Prop footprint x coordinate'), y: safeSum(centre.y, offsetY, 'Prop footprint y coordinate') }
    return Object.freeze(point)
  })
  return Object.freeze({ polygons: Object.freeze([Object.freeze({ outer: Object.freeze(outer), holes: Object.freeze([]) })]) })
}

export function propBounds(document: MapDocumentV2, prop: EditorProp): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } {
  const outer = propFootprint(document, prop).polygons[0].outer
  const xs = outer.map(point => point.x)
  const ys = outer.map(point => point.y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return Object.freeze({ x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y })
}

/** True only when two canonical prop footprints share positive area; boundary contact is allowed. */
export function propFootprintsOverlap(left: MultiPolygon, right: MultiPolygon): boolean {
  const a = left.polygons[0].outer
  const b = right.polygons[0].outer
  for (const ring of [a, b]) for (let index = 0; index < ring.length; index += 1) {
    const start = ring[index]
    const end = ring[(index + 1) % ring.length]
    const axis = { x: BigInt(start.y) - BigInt(end.y), y: BigInt(end.x) - BigInt(start.x) }
    const project = (point: IntPoint) => BigInt(point.x) * axis.x + BigInt(point.y) * axis.y
    const leftProjection = a.map(project)
    const rightProjection = b.map(project)
    const leftMin = leftProjection.reduce((min, value) => value < min ? value : min)
    const leftMax = leftProjection.reduce((max, value) => value > max ? value : max)
    const rightMin = rightProjection.reduce((min, value) => value < min ? value : min)
    const rightMax = rightProjection.reduce((max, value) => value > max ? value : max)
    if (leftMax <= rightMin || rightMax <= leftMin) return false
  }
  return true
}

function doorApproach(room: Room, portId: StableId): MultiPolygon | undefined {
  const port = room.ports.find(candidate => candidate.id === portId)
  if (!port) return undefined
  const point = getRoomPortPosition(room.geometry, port)
  const half = GEOMETRY_UNITS_PER_CELL / 2
  const depth = GEOMETRY_UNITS_PER_CELL
  switch (port.side) {
    case 'north': return { polygons: [{ outer: [{ x: point.x - half, y: point.y }, { x: point.x + half, y: point.y }, { x: point.x + half, y: point.y + depth }, { x: point.x - half, y: point.y + depth }], holes: [] }] }
    case 'east': return { polygons: [{ outer: [{ x: point.x - depth, y: point.y - half }, { x: point.x, y: point.y - half }, { x: point.x, y: point.y + half }, { x: point.x - depth, y: point.y + half }], holes: [] }] }
    case 'south': return { polygons: [{ outer: [{ x: point.x - half, y: point.y - depth }, { x: point.x + half, y: point.y - depth }, { x: point.x + half, y: point.y }, { x: point.x - half, y: point.y }], holes: [] }] }
    case 'west': return { polygons: [{ outer: [{ x: point.x, y: point.y - half }, { x: point.x + depth, y: point.y - half }, { x: point.x + depth, y: point.y + half }, { x: point.x, y: point.y + half }], holes: [] }] }
  }
}

/** Throws when a prop cannot occupy the selected deck without blocking a door or another prop. */
export function validatePropPlacement(document: MapDocumentV2, prop: EditorProp, allProps: readonly EditorProp[]): void {
  assertPropPlacementBudget(document, prop, allProps)
  const deck = propDeck(document, prop)
  const footprint = propFootprint(document, prop)
  if (!hullContainsGeometry(footprint, deck.facilityEnvelope.geometry)) throw new TypeError(`Prop ${prop.id} is outside the facility envelope`)
  if (deck.structuralVoids.some(value => !value.traversable && propContactsGeometry(footprint, value.geometry))) throw new TypeError(`Prop ${prop.id} touches a structural void`)
  if (prop.roomId !== undefined) {
    const room = deck.rooms.find(candidate => candidate.id === prop.roomId)
    if (!room) throw new TypeError(`Prop ${prop.id} refers to a missing room`)
    if (!hullContainsGeometry(footprint, roomGeometry(room))) throw new TypeError(`Prop ${prop.id} is outside pinned room ${room.id}`)
  }
  const blocker = allProps.find(candidate => candidate.id !== prop.id && candidate.deckId === prop.deckId && propFootprintsOverlap(footprint, propFootprint(document, candidate)))
  if (blocker) throw new TypeError(`Prop ${prop.id} overlaps prop ${blocker.id}`)
  for (const door of deck.doors) {
    const room = deck.rooms.find(candidate => candidate.id === door.roomId)
    const approach = room && doorApproach(room, door.portId)
    if (approach && propFootprintsOverlap(footprint, approach)) throw new TypeError(`Prop ${prop.id} blocks door ${door.id} approach`)
  }
  if (!prop.roomId) {
    for (const room of deck.rooms) {
      const geometry = roomGeometry(room)
      if (!hullContainsGeometry(footprint, geometry) && propContactsGeometry(footprint, geometry)) throw new TypeError('The object would cross or touch a room wall')
    }
    const obstacle: Room = { id: prop.id, type: 'prop', name: prop.name, geometry: { kind: 'polygon', geometry: footprint }, ports: [], exterior: false, tags: [] }
    if (deck.routes.some(route => routeIntersectsRoom(route, obstacle))) throw new TypeError('The object would block a corridor')
  }
}

/** Preflight the whole affected batch, including imported projects, before exact scans. */
export function validateEditorPropPlacements(document: MapDocumentV2 & { readonly props?: readonly EditorProp[] }, deckId: StableId, ids?: ReadonlySet<StableId>): void {
  const props = (document.props ?? []).filter(prop => prop.deckId === deckId)
  const affected = props.filter(prop => !ids || ids.has(prop.id))
  const work = props.reduce((total, prop) => total + estimatePropPlacementWork(document, prop, props), 0)
  if (!Number.isSafeInteger(work) || work > MAX_EDITOR_PROP_PLACEMENT_WORK) throw new RangeError('Prop placement batch exceeds the interactive geometry budget')
  for (const prop of affected) validatePropPlacement(document, prop, props)
}

export function normalizeEditorProps(document: MapDocumentV2, props: readonly EditorProp[], usedIds: Set<string>): readonly EditorProp[] {
  if (!Array.isArray(props) || props.length > MAX_EDITOR_PROPS) throw new TypeError(`A map can contain at most ${MAX_EDITOR_PROPS} props`)
  return Object.freeze(props.map(raw => {
    const id = stableId(raw.id)
    if (usedIds.has(id)) throw new TypeError(`Duplicate prop id: ${id}`)
    const deck = document.decks.find(candidate => candidate.id === raw.deckId)
    if (!deck || !deck.layers.some(layer => layer.id === raw.layerId && isVectorLayer(layer))) throw new TypeError(`Prop ${id} has a missing deck or vector layer`)
    if (typeof raw.templateId !== 'string' || !Object.prototype.hasOwnProperty.call(OBJECT_TEMPLATES, raw.templateId)) throw new TypeError(`Prop ${id} has an unknown template`)
    if (typeof raw.name !== 'string' || !raw.name.trim() || raw.name.length > MAX_EDITOR_PROP_NAME) throw new TypeError(`Prop name must contain 1–${MAX_EDITOR_PROP_NAME} characters`)
    if (![raw.position.x, raw.position.y, raw.width, raw.height, raw.rotation].every(Number.isSafeInteger) || raw.width < MIN_EDITOR_PROP_SIZE || raw.width > MAX_EDITOR_PROP_SIZE || raw.height < MIN_EDITOR_PROP_SIZE || raw.height > MAX_EDITOR_PROP_SIZE || raw.rotation < 0 || raw.rotation > 359) throw new TypeError('Prop geometry must use bounded safe integer units and rotation from 0 through 359')
    if (raw.visibility !== 'player' && raw.visibility !== 'gm') throw new TypeError('Unsupported prop visibility')
    const roomId = raw.roomId === undefined ? undefined : stableId(raw.roomId)
    if (roomId !== undefined && !deck.rooms.some(room => room.id === roomId)) throw new TypeError(`Prop ${id} refers to a missing room`)
    if (raw.locked !== undefined && typeof raw.locked !== 'boolean') throw new TypeError('Prop lock must be a boolean')
    if (raw.origin !== undefined && raw.origin !== 'interior') throw new TypeError('Unsupported prop origin')
    const prop: EditorProp = Object.freeze({ id, deckId: deck.id, layerId: stableId(raw.layerId), templateId: raw.templateId, name: raw.name, position: Object.freeze({ ...raw.position }), width: raw.width, height: raw.height, rotation: raw.rotation, visibility: raw.visibility, locked: raw.locked ?? false, ...(roomId === undefined ? {} : { roomId }), ...(raw.origin === undefined ? {} : { origin: raw.origin }) })
    propFootprint(document, prop)
    usedIds.add(id)
    return prop
  }))
}
