import { GEOMETRY_UNITS_PER_CELL } from './geometryUnits'
import { isVectorLayer } from './editorLayers'
import type { EditorDocument } from './editorDocument'
import { MAX_EDITOR_PROPS, estimatePropPlacementWork, propContactsGeometry, propFootprint, propTemplates, validatePropPlacement, type EditorProp } from './editorProps'
import { hullContainsGeometry } from './editorHullGeometry'
import { createRNG } from '../generators/rng'
import { getRoomPortPosition, mapDeckStableIds, stableId, type MapDeck, type Room, type StableId } from './mapDocumentV2'

const CELL = GEOMETRY_UNITS_PER_CELL
const MAX_FURNISHING_GRID_CELLS = 4096
const MAX_FURNISHING_GRID_SIDE = MAX_FURNISHING_GRID_CELLS
const MAX_FURNISHING_PROPS = 12
const MAX_CANDIDATES_PER_TEMPLATE = 32
const MAX_FURNISHING_WORK = 8_388_608
const WALL_INSET = CELL / 8

export interface InteriorFurnishingOptions {
  readonly seed: number
  readonly variant: 0 | 1 | 2
  readonly idPrefix: StableId
  readonly layerId: StableId
  readonly maxWork?: number
}

export interface InteriorFurnishingPlan {
  readonly props: readonly EditorProp[]
  readonly status: 'furnished' | 'no-space'
  readonly message?: string
  /** Conservative bounded work reservation for this room; callers can aggregate selected-room plans. */
  readonly workUsed: number
}

interface Bounds { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
interface Cell { readonly column: number; readonly row: number }
interface Footprint { readonly id: string; readonly geometry: ReturnType<typeof propFootprint>; readonly bounds: Bounds }

function roomBounds(room: Room): Bounds {
  if (room.geometry.kind === 'rect') return room.geometry
  const points = room.geometry.geometry.polygons.flatMap(polygon => polygon.outer)
  const xs = points.map(point => point.x), ys = points.map(point => point.y)
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
}

function roomAreaCells(room: Room): number {
  if (room.geometry.kind === 'rect') return room.geometry.width * room.geometry.height / (CELL * CELL)
  const twiceArea = room.geometry.geometry.polygons.reduce((total, polygon) => {
    const ringArea = (ring: readonly { readonly x: number; readonly y: number }[]) => ring.reduce((sum, point, index) => {
      const next = ring[(index + 1) % ring.length]
      return sum + BigInt(point.x) * BigInt(next.y) - BigInt(point.y) * BigInt(next.x)
    }, 0n)
    const absolute = (value: bigint) => value < 0n ? -value : value
    return total + absolute(ringArea(polygon.outer)) - (polygon.holes ?? []).reduce((sum, hole) => sum + absolute(ringArea(hole)), 0n)
  }, 0n)
  return Number(twiceArea < 0n ? -twiceArea : twiceArea) / (2 * CELL * CELL)
}

function shuffled<T>(values: readonly T[], random: () => number): T[] {
  const result = [...values]
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1))
    ;[result[index], result[other]] = [result[other], result[index]]
  }
  return result
}

function programFor(type: string, variant: 0 | 1 | 2, desired: number): readonly string[] {
  const normalized = type.toLowerCase().replace(/[_\s-]/g, '')
  const groups: readonly [readonly string[], readonly string[]][] = [
    [['armory', 'securitypost', 'brig'], ['weapons_rack', 'terminal', 'crate', 'weapons_rack']],
    [['bridge', 'cic', 'command', 'navigation', 'comms', 'communication', 'security'], ['console', 'chair', 'terminal', 'console']],
    [['med', 'medical', 'cryo'], ['med_bed', 'terminal', 'med_bed', 'crate']],
    [['engineering', 'engine', 'reactor', 'power', 'maintenance', 'refinery', 'lifesupport'], ['warp_core', 'console', 'crate', 'terminal']],
    [['cargo', 'storage', 'hangar', 'docking', 'manufacturing', 'mining'], ['crate', 'crate', 'console', 'crate']],
    [['quarters', 'crew', 'residential', 'habitat', 'barracks', 'lifePod'.toLowerCase()], ['bed', 'desk', 'chair', 'wardrobe']],
    [['mess', 'galley', 'bar', 'common', 'rec', 'market', 'trading'], ['dining_table', 'chair', 'chair', 'console']],
    [['lab', 'science', 'research', 'observatory'], ['table', 'terminal', 'chair', 'crate']],
    [['airlock', 'turbolift', 'jefferies', 'corridor'], ['terminal', 'console', 'crate']],
  ]
  const selected = groups.find(([aliases]) => aliases.some(alias => normalized.includes(alias)))?.[1] ?? ['terminal', 'crate', 'chair']
  const variants = [selected, [...selected.slice(1), selected[0]], [...selected].reverse()] as const
  return Array.from({ length: desired }, (_, index) => variants[variant][index % variants[variant].length])
}

function candidatePositions(bounds: Bounds, width: number, height: number, variant: 0 | 1 | 2, random: () => number): readonly { readonly x: number; readonly y: number }[] {
  const columns = Math.floor(bounds.width / CELL), rows = Math.floor(bounds.height / CELL)
  const walls = ([0, 1, 2, 3] as const).map(value => (value + variant) % 4)
  const result: { x: number; y: number }[] = []
  for (const wall of walls) {
    const count = wall < 2 ? columns : rows
    for (const index of shuffled(Array.from({ length: count }, (_, value) => value), random)) {
      const jitter = Math.round((random() - .5) * CELL / 8)
      const x = wall === 0 ? bounds.x + (index + .5) * CELL + jitter : wall === 1 ? bounds.x + (index + .5) * CELL + jitter : wall === 2 ? bounds.x + width / 2 + WALL_INSET : bounds.x + bounds.width - width / 2 - WALL_INSET
      const y = wall === 0 ? bounds.y + height / 2 + WALL_INSET : wall === 1 ? bounds.y + bounds.height - height / 2 - WALL_INSET : bounds.y + (index + .5) * CELL + jitter
      if (Number.isSafeInteger(x) && Number.isSafeInteger(y)) result.push({ x, y })
    }
  }
  return result.slice(0, MAX_CANDIDATES_PER_TEMPLATE)
}

function nearbyPositions(anchor: EditorProp, bounds: Bounds, width: number, height: number): readonly { readonly x: number; readonly y: number }[] {
  const position = anchor.position
  const dx = Math.ceil((anchor.width + width) / 2 + WALL_INSET)
  const dy = Math.ceil((anchor.height + height) / 2 + WALL_INSET)
  return [{ x: bounds.x + position.x + dx, y: bounds.y + position.y }, { x: bounds.x + position.x - dx, y: bounds.y + position.y }, { x: bounds.x + position.x, y: bounds.y + position.y + dy }, { x: bounds.x + position.x, y: bounds.y + position.y - dy }]
}

function usedIds(document: EditorDocument): Set<string> {
  return new Set([document.id, ...document.locks.map(lock => lock.id), ...document.decks.flatMap(deck => [deck.id, ...mapDeckStableIds(deck)]),
    ...(document.groups ?? []).map(group => group.id), ...(document.props ?? []).map(prop => prop.id), ...(document.annotations ?? []).map(annotation => annotation.id)])
}

function doorCells(room: Room): readonly (Cell & { readonly connector: ReturnType<typeof propFootprint> })[] | undefined {
  if (room.geometry.kind !== 'rect') return room.ports.length ? undefined : []
  const geometry = room.geometry
  const columns = Math.floor(geometry.width / CELL), rows = Math.floor(geometry.height / CELL)
  if (columns < 1 || rows < 1) return []
  return room.ports.map(port => {
    const point = getRoomPortPosition(geometry, port)
    const column = Math.max(0, Math.min(columns - 1, Math.floor((point.x - geometry.x) / CELL)))
    const row = Math.max(0, Math.min(rows - 1, Math.floor((point.y - geometry.y) / CELL)))
    const half = CELL / 2
    const approachX = port.side === 'east' ? point.x-CELL : port.side === 'west' ? point.x : point.x-half
    const approachY = port.side === 'south' ? point.y-CELL : port.side === 'north' ? point.y : point.y-half
    // The actual port can sit in the fractional strip omitted by the grid. A
    // cell-sized connection to it must be clear too, not only its floored node.
    const left = Math.min(geometry.x+column*CELL,approachX)
    const top = Math.min(geometry.y+row*CELL,approachY)
    const right = Math.max(geometry.x+(column+1)*CELL,approachX+CELL)
    const bottom = Math.max(geometry.y+(row+1)*CELL,approachY+CELL)
    return { column, row, connector: {polygons:[{outer:[{x:left,y:top},{x:right,y:top},{x:right,y:bottom},{x:left,y:bottom}],holes:[]}]} }
  })
}

function gridCells(room: Room): { readonly columns: number; readonly rows: number } {
  const bounds = roomBounds(room)
  const columns = Math.floor(bounds.width / CELL), rows = Math.floor(bounds.height / CELL)
  if (columns < 1 || rows < 1) return { columns, rows }
  const work = columns * rows
  if (columns > MAX_FURNISHING_GRID_SIDE || rows > MAX_FURNISHING_GRID_SIDE || !Number.isSafeInteger(work) || work > MAX_FURNISHING_GRID_CELLS) throw new RangeError('Interior furnishing grid exceeds the work budget')
  return { columns, rows }
}

function roomGeometry(room: Room) {
  if (room.geometry.kind === 'polygon') return room.geometry.geometry
  const { x, y, width, height } = room.geometry
  return { polygons: [{ outer: [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }], holes: [] }] }
}

function footprintBounds(geometry: ReturnType<typeof propFootprint>): Bounds {
  const points = geometry.polygons[0].outer
  const xs = points.map(point => point.x), ys = points.map(point => point.y)
  return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
}

function intersectsBounds(left: Bounds, right: Bounds): boolean {
  return left.x <= right.x + right.width && right.x <= left.x + left.width && left.y <= right.y + right.height && right.y <= left.y + left.height
}

/** `propContactsGeometry` covers edges; containment completes grid occupancy for a small prop inside a cell. */
const geometriesMeet = propContactsGeometry

function edgeCount(room: Room, deck: MapDeck | undefined): number {
  const geometryEdges = (geometry: { readonly polygons: readonly { readonly outer: readonly unknown[]; readonly holes?: readonly (readonly unknown[])[] }[] }) => geometry.polygons.reduce((sum, polygon) => sum + polygon.outer.length + (polygon.holes ?? []).reduce((holes, hole) => holes + hole.length, 0), 0)
  return geometryEdges(roomGeometry(room)) + (deck?.structuralVoids.reduce((sum, value) => sum + geometryEdges(value.geometry), 0) ?? 0)
}

class WorkBudget {
  used = 0
  constructor(readonly max: number) { if (!Number.isSafeInteger(max) || max < 1) throw new RangeError('Interior furnishing maxWork must be a positive safe integer') }
  charge(amount: number): void { if (!Number.isSafeInteger(amount) || amount < 0 || amount > this.max - this.used) throw new RangeError('Interior furnishing exceeds the work budget'); this.used += amount }
}

function nearestCentralCell(cells: readonly Cell[], columns: number, rows: number): Cell | undefined {
  return [...cells].sort((left, right) => Math.abs(left.column * 2 + 1 - columns) + Math.abs(left.row * 2 + 1 - rows) - Math.abs(right.column * 2 + 1 - columns) - Math.abs(right.row * 2 + 1 - rows) || left.row - right.row || left.column - right.column)[0]
}

function buildCirculationModel(document: EditorDocument, deckId: StableId, roomId: StableId, props: readonly EditorProp[], budget: WorkBudget) {
  const deck = document.decks.find(candidate => candidate.id === deckId)
  const room = deck?.rooms.find(candidate => candidate.id === roomId)
  if (!deck || !room) throw new TypeError('Interior furnishing refers to a missing deck or room')
  const doors = doorCells(room)
  if (doors === undefined) return undefined
  const { columns, rows } = gridCells(room)
  if (columns < 1 || rows < 1) return undefined
  const bounds = roomBounds(room), blocked = new Set<string>()
  const cellFootprint = (column: number, row: number) => ({ polygons: [{ outer: [
    { x: bounds.x + column * CELL, y: bounds.y + row * CELL }, { x: bounds.x + (column + 1) * CELL, y: bounds.y + row * CELL },
    { x: bounds.x + (column + 1) * CELL, y: bounds.y + (row + 1) * CELL }, { x: bounds.x + column * CELL, y: bounds.y + (row + 1) * CELL },
  ], holes: [] }] })
  const deckProps = props.filter(prop => prop.deckId === deckId)
  budget.charge(deckProps.length * 4)
  const footprints = deckProps.map(prop => ({ id: prop.id, geometry: propFootprint(document, prop), bounds: undefined as Bounds | undefined }))
    .map(value => ({ ...value, bounds: footprintBounds(value.geometry) }) satisfies Footprint).filter(value => intersectsBounds(value.bounds, bounds))
  const cells: Cell[] = []
  const key = (cell: Cell) => `${cell.column},${cell.row}`
  for (let row = 0; row < rows; row += 1) for (let column = 0; column < columns; column += 1) {
    const cell = cellFootprint(column, row)
    budget.charge(edgeCount(room, deck) ** 2 + deck.structuralVoids.length * 16 + footprints.length * 16)
    if (!hullContainsGeometry(cell, roomGeometry(room)) || deck.structuralVoids.some(value => !value.traversable && geometriesMeet(cell, value.geometry))) { blocked.add(key({ column, row })); continue }
    cells.push({ column, row })
    if (footprints.some(prop => geometriesMeet(prop.geometry, cell))) blocked.add(key({ column, row }))
  }
  const central = nearestCentralCell(cells, columns, rows)
  if (!central) return undefined
  budget.charge(doors.length*(edgeCount(room,deck)**2+footprints.length*16))
  const portalBlocked = doors.some(door=>!hullContainsGeometry(door.connector,roomGeometry(room)) ||
    deck.structuralVoids.some(value=>!value.traversable && geometriesMeet(door.connector,value.geometry)) ||
    footprints.some(prop=>geometriesMeet(prop.geometry,door.connector)))
  return {
    get workUsed() { return budget.used },
    accessible(additional: readonly Footprint[]): boolean {
      budget.charge(cells.length * (additional.length * 16 + 4) + doors.length*additional.length*16)
      if (portalBlocked || doors.some(door=>additional.some(prop=>geometriesMeet(prop.geometry,door.connector)))) return false
      const occupied = new Set(blocked)
      for (const cell of cells) if (additional.some(prop => geometriesMeet(prop.geometry, cellFootprint(cell.column, cell.row)))) occupied.add(key(cell))
      const anchors = doors.length ? [...doors, central] : [central]
      if (anchors.some(cell => occupied.has(key(cell)))) return false
      const seen = new Set<string>([key(anchors[0])]), queue = [anchors[0]]
      for (let index = 0; index < queue.length; index += 1) {
        const current = queue[index]
        for (const next of [{ column: current.column + 1, row: current.row }, { column: current.column - 1, row: current.row }, { column: current.column, row: current.row + 1 }, { column: current.column, row: current.row - 1 }]) {
          const nextKey = key(next)
          if (next.column < 0 || next.column >= columns || next.row < 0 || next.row >= rows || occupied.has(nextKey) || seen.has(nextKey)) continue
          seen.add(nextKey); queue.push(next)
        }
      }
      if (anchors.some(cell => !seen.has(key(cell)))) return false
      return additional.every(prop => cells.some(cell => {
        if (!geometriesMeet(prop.geometry, cellFootprint(cell.column, cell.row))) return false
        return [{ column: cell.column + 1, row: cell.row }, { column: cell.column - 1, row: cell.row }, { column: cell.column, row: cell.row + 1 }, { column: cell.column, row: cell.row - 1 }].some(next => seen.has(key(next)))
      }))
    }
  }
}

/** Checks one-cell-wide free space against actual prop footprints, room shape, and non-traversable voids. */
export function hasRoomDoorCirculation(document: EditorDocument, deckId: StableId, roomId: StableId, props: readonly EditorProp[] = document.props ?? []): boolean {
  const model = buildCirculationModel(document, deckId, roomId, props, new WorkBudget(MAX_FURNISHING_WORK))
  return model?.accessible([]) ?? false
}

function planId(used: Set<string>, prefix: StableId, index: number): StableId {
  let suffix = index, value = `${prefix}-interior-${suffix}`
  while (used.has(value)) value = `${prefix}-interior-${++suffix}`
  used.add(value)
  return stableId(value)
}

export function planRoomFurnishing(document: EditorDocument, deckId: StableId, roomId: StableId, options: InteriorFurnishingOptions): InteriorFurnishingPlan {
  if (!Number.isSafeInteger(options.seed) || options.variant !== 0 && options.variant !== 1 && options.variant !== 2) throw new TypeError('Interior furnishing options require a safe integer seed and variant 0, 1, or 2')
  const budget = new WorkBudget(options.maxWork ?? MAX_FURNISHING_WORK)
  const deck = document.decks.find(candidate => candidate.id === deckId)
  const room = deck?.rooms.find(candidate => candidate.id === roomId)
  if (!deck || !room) throw new TypeError('Interior furnishing refers to a missing deck or room')
  stableId(options.idPrefix); stableId(options.layerId)
  if (!deck.layers.some(layer => layer.id === options.layerId && isVectorLayer(layer))) throw new TypeError('Interior furnishing requires a vector layer on the selected deck')
  if (room.geometry.kind === 'polygon' && room.ports.length) return { props: [], status: 'no-space', message: 'Polygon rooms with doors have unsupported door approach geometry', workUsed: 0 }
  const dimensions = gridCells(room)
  if (dimensions.columns < 1 || dimensions.rows < 1) return { props: [], status: 'no-space', message: 'Room is smaller than one furnishing cell', workUsed: 0 }
  const existing = document.props ?? []
  const capacity = MAX_EDITOR_PROPS - existing.length
  if (capacity <= 0) return { props: [], status: 'no-space', message: 'The map prop limit leaves no furnishing capacity', workUsed: 0 }

  const bounds = roomBounds(room), area = roomAreaCells(room)
  const desired = Math.min(MAX_FURNISHING_PROPS, capacity, Math.max(1, Math.floor(area / 8)))
  const circulation = buildCirculationModel(document, deckId, roomId, existing, budget)
  if (!circulation?.accessible([])) return { props: [], status: 'no-space', message: 'The room, voids or existing props prevent a door approach or accessible central passage', workUsed: budget.used }
  const random = createRNG(`${options.seed}:${room.id}:${options.variant}`).random
  const templates = new Map(propTemplates.map(template => [template.id, template]))
  const used = usedIds(document), planned: EditorProp[] = [], allProps: EditorProp[] = [...existing]
  const plannedFootprints: Footprint[] = []
  let workstation: EditorProp | undefined
  for (const templateId of programFor(room.type, options.variant, desired)) {
    if (planned.length >= desired) break
    const template = templates.get(templateId)
    if (!template) continue
    const positions = templateId === 'chair' && workstation ? [...nearbyPositions(workstation, bounds, template.width, template.height), ...candidatePositions(bounds, template.width, template.height, options.variant, random)] : candidatePositions(bounds, template.width, template.height, options.variant, random)
    let placed: EditorProp | undefined
    for (const centre of positions) {
      const prop: EditorProp = { id: planId(used, options.idPrefix, planned.length), deckId, layerId: options.layerId, templateId: template.id, name: template.name,
        position: { x: centre.x - bounds.x, y: centre.y - bounds.y }, width: template.width, height: template.height, rotation: 0, visibility: 'player', roomId }
      const proposed = [...allProps, prop]
      budget.charge(estimatePropPlacementWork(document, prop, proposed))
      try { validatePropPlacement(document, prop, proposed) } catch (error) {
        if (error instanceof RangeError) throw error
        if (error instanceof TypeError && /outside|touches|overlaps|blocks|cross|Cannot verify/.test(error.message)) continue
        throw error
      }
      const geometry = propFootprint(document, prop)
      const footprint: Footprint = { id: prop.id, geometry, bounds: footprintBounds(geometry) }
      if (!circulation.accessible([...plannedFootprints, footprint])) continue
      placed = prop
      plannedFootprints.push(footprint)
      break
    }
    if (!placed) continue
    planned.push(placed); allProps.push(placed)
    if (templateId === 'desk' || templateId === 'console' || templateId === 'table' || templateId === 'dining_table') workstation = placed
  }
  if (!planned.length) return { props: [], status: 'no-space', message: 'No program furniture fits without blocking doors, props, or circulation', workUsed: circulation.workUsed }
  return { props: Object.freeze(planned), status: 'furnished', workUsed: circulation.workUsed }
}
