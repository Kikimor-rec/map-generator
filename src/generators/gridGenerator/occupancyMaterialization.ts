/**
 * Occupancy-first grid generator.
 *
 * This module treats the tile canvas as the source of truth. Corridors are
 * carved cells, not visual paths. Graph edges and editor polylines are derived
 * after carving.
 */

import type {
  DeckPressureTopology,
  ProgrammedRoom,
  GenerationRequest,
  RoomProgram,
  SeededRNG,
  TTRPGMetrics,
} from '../types'
import { createRNG } from '../rng'
import { generateRoomProgram } from '../roomProgram'
import { programmedFloorArea, roomProgramCanvasSize } from './roomProgramHull'
import { TileType, type GridCanvas, type Point, type Rect, type RoomPlacement, type ZoneDefinition } from './types'
import { createCanvas, createCanvasCustom, fillRect, getTile, isInBounds } from './canvas'
import { getDefaultZones, partitionZones } from './zones'
import { addConnectorIdToTile, connectorIdForRooms, getTileConnectorIds } from './corridorGraph'
import { buildCorridorGraph, type CorridorGraph } from './corridorGraph'
import { carveHull, getDefaultHullConfig } from './hull'
import { carveStationCirculation } from './stationCirculation'
import { carveOutpostCirculation } from './outpostCirculation'
import type { HullLayout } from './types'
import {
  selectFunctionalRoomSlot,
  type FunctionalModuleKind,
  type FunctionalRoomSlotCandidate,
} from './functionalRoomPlacement'
import type { GridGeneratorOptions } from './index'
import { classifyDoor, type ExteriorProximity } from './doorClassifier'
import {
  canInterruptBackbone,
  planRoomCirculation,
  type RoomCirculationPlan,
} from './roomCirculation'
import { captureOriginalHullMask } from './facilityValidator'
import { extractFacilityEnvelope, extractStructuralVoids } from './geometry'
import { buildDeckPressureTopology, findExteriorHatchFace } from './pressureTopology'
import { calculateGridMaterializationMetrics } from './metrics'
import { stableJson } from '../../testing/stableJson'
import type { MultiPolygon } from '../../geometry/types'
import { getFreighterHullLayout, parseFreighterHullPlan } from '../../domain/freighterHull'
import { getShipHullLayout } from '../../domain/shipHull'
import { getStationHullLayout } from '../../domain/stationHull'
import { parseFacilityHullPlan, type EditorHullPlan } from '../../domain/facilityHullPlan'
import { hullSectionBands } from '../../domain/hullSectionOutline'
import { planFreighterOccupancy } from './freighterOccupancy'
import { planStationOccupancy } from './stationOccupancy'

type DeepReadonly<T> = T extends (...args: never[]) => unknown
  ? never
  : T extends readonly (infer Item)[]
    ? readonly DeepReadonly<Item>[]
    : T extends object
      ? { readonly [Key in keyof T]: DeepReadonly<T[Key]> }
      : T

export type FrozenTileSnapshot = DeepReadonly<GridCanvas['tiles'][number][number]>
export type FrozenRoomPlacement = DeepReadonly<RoomPlacement>
export type FrozenCorridorGraph = DeepReadonly<CorridorGraph>
export type FrozenGeneratedPressureTopologyV1 = DeepReadonly<DeckPressureTopology>

export interface AuthoredFreeTerminalSource {
  readonly sourceKey: string
  readonly position: Readonly<{ x: number; y: number }>
}

export interface FrozenOccupancySnapshot {
  readonly width: number
  readonly height: number
  readonly tileSize: number
  readonly tiles: readonly (readonly FrozenTileSnapshot[])[]
  readonly archetype: GridCanvas['archetype']
  readonly sizeTier: GridCanvas['sizeTier']
  readonly originalHullMask?: readonly (readonly boolean[])[]
}

export interface GridGeometrySnapshot {
  readonly request: Readonly<GenerationRequest>
  readonly generationIdentity: string
  readonly generatedAt: string
  readonly canvas: FrozenOccupancySnapshot
  readonly placements: readonly FrozenRoomPlacement[]
  readonly corridorGraph: FrozenCorridorGraph
  readonly pressureSource: FrozenGeneratedPressureTopologyV1
  readonly facilityEnvelope: MultiPolygon
  readonly structuralVoids: readonly MultiPolygon[]
  readonly authoredFreeTerminals: readonly AuthoredFreeTerminalSource[]
}

export interface GridMaterializationSnapshot {
  readonly geometry: GridGeometrySnapshot
  readonly metrics: Readonly<TTRPGMetrics>
}

export interface GridMaterializationResult {
  readonly success: boolean
  readonly snapshot?: GridMaterializationSnapshot
  readonly canvas?: GridCanvas
  readonly placements?: RoomPlacement[]
  readonly plannedRoomIds?: readonly string[]
  readonly error?: string
  readonly timing: {
    readonly total: number
    readonly hull: number
    readonly zones: number
    readonly spine: number
    readonly rooms: number
    readonly doors: number
    readonly convert: number
  }
}

interface CorridorRun {
  id: string
  points: Point[]
}

interface Slot {
  rect: Rect
  door: Point
  corridorStart: Point
  anchor: Point
  zone: string
}

interface BackboneTransitSlot {
  rect: Rect
  doors: Point[]
  orientation: 'horizontal' | 'vertical' | 'hub'
  runId?: string
  zone: string
}

type FunctionalSlot = Slot & FunctionalRoomSlotCandidate

interface VerticalHullRun {
  x: number
  startY: number
  endY: number
}

interface HorizontalHullSpan {
  left: number
  right: number
}

const MAIN_CORRIDOR_WIDTH = 1

export interface GridMaterializationLayout {
  readonly program: RoomProgram
  readonly hullSeed: string
  readonly dimensions: Readonly<{width:number;height:number}>
  readonly landings: readonly {readonly roomId:string;readonly rect:Rect}[]
}

/** Reserve bays against the shared hull and circulation before any floor places rooms. */
export function planSharedGridLayout(options:GridGeneratorOptions,programs:readonly RoomProgram[],landingRoomIds:readonly string[]) {
  const archetype=options.archetype??'ship',sizeTier=options.sizeTier??'md',subtype=options.subtype??'explorer'
  const seed=String(options.seed??'0'),loopiness=options.loopiness??.5
  let canvas=createCanvas(archetype,sizeTier)
  carveHull(canvas,getDefaultHullConfig(archetype,subtype),createRNG(seed),{loopiness})
  const sizes=programs.map(program=>roomProgramCanvasSize(canvas,program.rooms))
  const dimensions={width:Math.max(...sizes.map(value=>value.width)),height:Math.max(...sizes.map(value=>value.height))}
  canvas=createCanvasCustom(dimensions.width,dimensions.height,archetype,sizeTier)
  const rng=createRNG(seed),hullLayout=carveHull(canvas,getDefaultHullConfig(archetype,subtype),rng,{loopiness})
  canvas.originalHullMask=captureOriginalHullMask(canvas)
  const zones=getDefaultZones(archetype,subtype)
  if(archetype==='station') partitionZones(canvas,zones,rng)
  else if(archetype==='outpost' && hullLayout?.kind==='clustered-outpost') assignOutpostModuleZones(canvas,zones,hullLayout,subtype)
  else assignZones(canvas,zones)
  const spines=carveBaseSpines(canvas,archetype,loopiness,hullLayout)
  markJunctionTiles(canvas)
  const rooms=programs[0].rooms.filter(room=>landingRoomIds.includes(room.id))
  const slots=buildRoomSlots(canvas,zones,spines,rng,rooms)
    .filter(slot=>slot.rect.width===slot.rect.height && slot.rect.width>=2 && slot.rect.width<=4 && canPlaceRoom(canvas,slot.rect)
      && findHullPathToNearestCorridor(canvas,stepOutsideRoom(slot.rect,slot.door),slot.rect).length>0)
    .sort((a,b)=>b.rect.width-a.rect.width
      || Number(rectTouchesExterior(canvas,a.rect))-Number(rectTouchesExterior(canvas,b.rect))
      || Math.abs(a.rect.x+a.rect.width/2-canvas.width/2)+Math.abs(a.rect.y+a.rect.height/2-canvas.height/2)
      -Math.abs(b.rect.x+b.rect.width/2-canvas.width/2)-Math.abs(b.rect.y+b.rect.height/2-canvas.height/2)
      || a.rect.y-b.rect.y || a.rect.x-b.rect.x)
  const landings:Rect[]=[]
  for(const slot of slots) {
    if(rectsOverlapAny(slot.rect,landings,1)) continue
    landings.push(slot.rect)
    if(landings.length===landingRoomIds.length) break
  }
  if(landings.length!==landingRoomIds.length) throw new RangeError('The shared hull has no room for all vertical landing bays')
  return {dimensions,landings,hullSeed:seed}
}

export function generateGridMaterialization(
  options: GridGeneratorOptions,
  generatedAt: string,
  authoredFreeTerminals: readonly AuthoredFreeTerminalSource[],
  layout?:GridMaterializationLayout,
): GridMaterializationResult {
  return materializeGrid(options, generatedAt, authoredFreeTerminals, true, layout)
}

function planComposedOccupancy(draft: EditorHullPlan, rng: SeededRNG) {
  if (draft.kind === 'station-v1') {
    const layout = getStationHullLayout(draft.plan)
    return { kind: 'composed', layout, voids: layout.voids, ...planStationOccupancy(layout, draft.plan, rng) } as const
  }
  const layout = draft.kind === 'ship-v1' ? getShipHullLayout(draft.plan) : getFreighterHullLayout(draft.plan)
  return { kind: 'composed', layout, voids: [],
    ...planFreighterOccupancy(layout, rng, draft.kind === 'ship-v1' ? draft.plan : undefined),
  } as const
}

function materializeGrid(
  options: GridGeneratorOptions,
  generatedAt: string,
  authoredFreeTerminals: readonly AuthoredFreeTerminalSource[],
  fitProgram: boolean,
  layout?:GridMaterializationLayout,
): GridMaterializationResult {
  const startTime = performance.now()
  const seed = options.seed ?? Date.now().toString()
  let compacted = false
  const fallback = (): GridMaterializationResult => {
    const result = materializeGrid({ ...options, seed }, generatedAt, authoredFreeTerminals, false,layout)
    return { ...result, timing: { ...result.timing, total: performance.now() - startTime } }
  }
  const timing = {
    total: 0,
    hull: 0,
    zones: 0,
    spine: 0,
    rooms: 0,
    doors: 0,
    convert: 0,
  }

  try {
    if (options.facilityHull !== undefined && options.freighterHull !== undefined) {
      throw new RangeError('Choose a single hull composition')
    }
    const hull: EditorHullPlan | undefined = options.facilityHull !== undefined
      ? parseFacilityHullPlan(options.facilityHull)
      : options.freighterHull === undefined ? undefined : { kind: 'freighter-v1', plan: parseFreighterHullPlan(options.freighterHull) }
    const hullArchetype = hull?.kind === 'station-v1' ? 'station' : 'ship'
    const hullSubtype = !hull || hull.kind === 'freighter-v1' ? 'freighter' : hull.plan.subtype
    if (hull && (layout || (options.archetype !== undefined && options.archetype !== hullArchetype) ||
      (options.subtype !== undefined && options.subtype !== hullSubtype) || (options.decks !== undefined && options.decks !== 1))) {
      throw new RangeError('A composed hull requires one deck of the selected subtype')
    }
    const archetype = options.archetype ?? hullArchetype
    const subtype = options.subtype ?? (hull ? hullSubtype : 'explorer')
    const sizeTier = options.sizeTier ?? (hull ? 'sm' : 'md')
    const styleProfile = options.styleProfile ?? 'utilitarian'
    const loopiness = options.loopiness ?? 0.5
    const danger = options.danger ?? 0.3
    let rng = createRNG(layout?.hullSeed??seed)

    const request: GenerationRequest = {
      seed: String(seed),
      archetype,
      subtype,
      styleProfile: styleProfile as any,
      sizeTier,
      loopiness,
      danger,
    }

    const plan = hull
      ? planComposedOccupancy(hull, rng)
      : { kind: 'procedural', program: layout?.program ?? generateRoomProgram({ request }) } as const
    const dimensions = plan.kind === 'composed' ? plan.layout : layout?.dimensions
    let canvas = dimensions ? createCanvasCustom(dimensions.width, dimensions.height, archetype, sizeTier) : createCanvas(archetype, sizeTier)

    const hullStart = performance.now()
    let hullLayout: HullLayout | undefined
    if (plan.kind === 'composed') {
      for (const section of plan.layout.sections) {
        for (const band of hullSectionBands(section)) {
          fillRect(canvas, band, TileType.HULL, { zoneId: section.kind })
        }
      }
      for (const gap of plan.voids) fillRect(canvas, gap, TileType.VOID)
      if (plan.runs.some(run => !canPlaceRoom(canvas, run.rect))) {
        throw new RangeError('A planned corridor lies outside the composed hull')
      }
    } else {
      hullLayout = carveHull(canvas, getDefaultHullConfig(archetype, subtype), rng, { loopiness })
    }
    if (plan.kind === 'procedural' && fitProgram && !layout) {
      const dimensions = roomProgramCanvasSize(canvas, plan.program.rooms)
      compacted = dimensions.width !== canvas.width || dimensions.height !== canvas.height
      if (compacted) {
        canvas = createCanvasCustom(dimensions.width, dimensions.height, archetype, sizeTier)
        // Keep the seeded hull profile and downstream RNG independent of the
        // preliminary area measurement on the original envelope.
        rng = createRNG(seed)
        hullLayout = carveHull(canvas, getDefaultHullConfig(archetype, subtype), rng, { loopiness })
      }
    }
    canvas.originalHullMask = captureOriginalHullMask(canvas)
    const facilityBounds = getFacilityBounds(canvas)
    timing.hull = performance.now() - hullStart

    const zonesStart = performance.now()
    const zones = getDefaultZones(archetype, subtype)
    if (plan.kind === 'procedural' && archetype === 'station') {
      partitionZones(canvas, zones, rng)
    } else if (plan.kind === 'procedural' && archetype === 'outpost' && hullLayout?.kind === 'clustered-outpost') {
      assignOutpostModuleZones(canvas, zones, hullLayout, subtype)
    } else if (plan.kind === 'procedural') {
      assignZones(canvas, zones)
    }
    timing.zones = performance.now() - zonesStart
    if(layout) rng=createRNG(seed)

    const spineStart = performance.now()
    const spines = plan.kind === 'composed'
      ? plan.runs.map(run => carveRectCorridor(canvas, run.id, run.rect))
      : carveBaseSpines(canvas, archetype, loopiness, hullLayout)
    markJunctionTiles(canvas)
    timing.spine = performance.now() - spineStart

    const roomsStart = performance.now()
    const placements = plan.kind === 'composed' ? plan.rooms.map(({ room, rect, doors }) => {
      if (!canPlaceRoom(canvas, rect)) throw new RangeError(`${room.label} does not fit its hull section`)
      const placed = carveRoom(canvas, room, { rect, door: doors[0], zone: room.zone })
      placed.doorPositions = [...doors]
      for (const door of doors) {
        if (!carvePortConnection(canvas, placed, door, rng)) throw new RangeError(`${room.label} has no corridor approach`)
      }
      if (doors.length > 1) placed.circulationRole = 'through'
      return placed
    }) : placeRoomsOnCorridorBays(
      canvas,
      plan.program,
      zones,
      spines,
      rng,
      subtype,
      facilityBounds,
      hullLayout,
      layout?.landings
    )
    timing.rooms = performance.now() - roomsStart
    if (plan.kind === 'procedural' && compacted && (
      placements.length !== plan.program.rooms.length ||
      placements.reduce((area, room) => area + room.tiles.length, 0) < programmedFloorArea(plan.program.rooms) * 0.8
    )) return fallback()

    const doorsStart = performance.now()
    placeDoorTiles(canvas, placements)
    markJunctionTiles(canvas)
    timing.doors = performance.now() - doorsStart

    const convertStart = performance.now()
    const geometry = captureGridGeometrySnapshot({
      request,
      generatedAt,
      canvas,
      placements,
      authoredFreeTerminals,
    })
    const metrics = calculateGridMaterializationMetrics(
      geometry.canvas as GridCanvas,
      geometry.placements as readonly RoomPlacement[],
      geometry.corridorGraph as CorridorGraph,
      geometry.pressureSource as DeckPressureTopology,
      geometry.request,
      layout?.landings.map(value=>value.roomId),
    )
    // A denser envelope is not useful if it breaks access or removes every
    // alternative route requested by the connectivity control.
    if (compacted && (
      metrics.connectedRoomPercent !== 100 ||
      metrics.facilityStructureStatus === 'error' ||
      metrics.pressureStatus === 'error' ||
      (loopiness > 0 && metrics.alternateRoutePairPercent === 0)
    )) return fallback()
    const snapshot = deepFreeze({ geometry, metrics })
    timing.convert = performance.now() - convertStart

    timing.total = performance.now() - startTime

    return {
      success: true,
      snapshot,
      canvas,
      placements,
      plannedRoomIds: plan.kind === 'composed'
        ? plan.rooms.map(({ room }) => room.id)
        : plan.program.rooms.map(room => room.id),
      timing,
    }
  } catch (error) {
    if (compacted) return fallback()
    timing.total = performance.now() - startTime
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
      timing,
    }
  }
}

export function captureGridGeometrySnapshot(input: {
  readonly request: Readonly<GenerationRequest>
  readonly generatedAt: string
  readonly canvas: GridCanvas
  readonly placements: readonly RoomPlacement[]
  readonly authoredFreeTerminals: readonly AuthoredFreeTerminalSource[]
}): GridGeometrySnapshot {
  const request = normalizeGenerationRequest(
    clonePlainData(input.request) as GenerationRequest,
  )
  const canvas = clonePlainData(input.canvas) as unknown as GridCanvas
  const placements = clonePlainData(input.placements) as unknown as RoomPlacement[]
  const authoredFreeTerminals = normalizeAuthoredFreeTerminals(
    clonePlainData(input.authoredFreeTerminals) as AuthoredFreeTerminalSource[],
  )
  const corridorGraph = buildCorridorGraph(canvas)
  const pressureSource = buildDeckPressureTopology(canvas, placements)
  const facilityEnvelope = extractFacilityEnvelope(canvas)
  const structuralVoids = extractStructuralVoids(canvas)

  return deepFreeze({
    request,
    generationIdentity: stableJson({
      candidateSeed: String(request.seed),
      archetype: request.archetype,
      subtype: request.subtype,
      styleProfile: request.styleProfile,
      sizeTier: request.sizeTier,
      gridUnit: request.gridUnit,
      boundsHint: request.boundsHint,
      symmetry: request.symmetry,
      modularity: request.modularity,
      readability: request.readability,
      loopiness: request.loopiness,
      secretness: request.secretness,
      danger: request.danger,
      setpieceBias: request.setpieceBias,
      decks: request.decks,
      maxRoomsPerDeck: request.maxRoomsPerDeck,
      verticality: request.verticality,
      roomCountTarget: request.roomCountTarget,
      includeList: request.includeList,
      excludeList: request.excludeList,
      mustHaveSetpieces: request.mustHaveSetpieces,
      accessPolicy: request.accessPolicy,
      maxCorridorLength: request.maxCorridorLength,
      maxDeadEndRatio: request.maxDeadEndRatio,
      minAltPathsBetweenCritical: request.minAltPathsBetweenCritical,
      maxRoomsTotal: request.maxRoomsTotal,
    }),
    generatedAt: input.generatedAt,
    canvas,
    placements,
    corridorGraph,
    pressureSource,
    facilityEnvelope,
    structuralVoids,
    authoredFreeTerminals,
  }) as GridGeometrySnapshot
}

function normalizeGenerationRequest(
  request: Readonly<GenerationRequest>,
): Readonly<GenerationRequest> {
  const finite = (value: number | undefined, fallback: number): number => {
    const resolved = value ?? fallback
    if (!Number.isFinite(resolved)) {
      throw new TypeError('Generation identity requires finite numbers')
    }
    return resolved === 0 ? 0 : resolved
  }
  const unavailableNumbers = [
    request.gridUnit,
    request.symmetry,
    request.modularity,
    request.readability,
    request.secretness,
    request.setpieceBias,
    request.decks,
    request.maxRoomsPerDeck,
    request.verticality,
    request.roomCountTarget,
    request.maxCorridorLength,
    request.maxDeadEndRatio,
    request.minAltPathsBetweenCritical,
    request.maxRoomsTotal,
    request.boundsHint?.w,
    request.boundsHint?.h,
  ]
  if (unavailableNumbers.some(value => value !== undefined && !Number.isFinite(value))) {
    throw new TypeError('Generation identity requires finite numbers')
  }

  return deepFreeze({
    seed: String(request.seed),
    archetype: request.archetype ?? 'ship',
    subtype: request.subtype ?? 'explorer',
    styleProfile: request.styleProfile ?? 'utilitarian',
    sizeTier: request.sizeTier ?? 'md',
    gridUnit: 1024,
    boundsHint: null,
    symmetry: null,
    modularity: null,
    readability: null,
    loopiness: finite(request.loopiness, 0.5),
    secretness: null,
    danger: finite(request.danger, 0.3),
    setpieceBias: null,
    decks: 1,
    maxRoomsPerDeck: null,
    verticality: 0,
    roomCountTarget: null,
    includeList: [],
    excludeList: [],
    mustHaveSetpieces: [],
    accessPolicy: 'soft',
    maxCorridorLength: null,
    maxDeadEndRatio: null,
    minAltPathsBetweenCritical: null,
    maxRoomsTotal: null,
  } as unknown as GenerationRequest)
}

function normalizeAuthoredFreeTerminals(
  sources: readonly AuthoredFreeTerminalSource[],
): readonly AuthoredFreeTerminalSource[] {
  const keys = new Set<string>()
  const positions = new Set<string>()
  const normalized = sources.map(source => {
    if (!source.sourceKey || source.sourceKey.trim() !== source.sourceKey) {
      throw new TypeError('Authored free terminal sourceKey must be non-empty and trimmed')
    }
    if (keys.has(source.sourceKey)) {
      throw new TypeError(`Duplicate authored free terminal sourceKey: ${source.sourceKey}`)
    }
    if (!Number.isSafeInteger(source.position.x) || !Number.isSafeInteger(source.position.y)) {
      throw new TypeError(`Authored free terminal ${source.sourceKey} requires canonical safe-integer coordinates`)
    }
    const positionKey = `${source.position.x},${source.position.y}`
    if (positions.has(positionKey)) {
      throw new TypeError(`Duplicate authored free terminal position: ${positionKey}`)
    }
    keys.add(source.sourceKey)
    positions.add(positionKey)
    return {
      sourceKey: source.sourceKey,
      position: {
        x: source.position.x === 0 ? 0 : source.position.x,
        y: source.position.y === 0 ? 0 : source.position.y,
      },
    }
  })
  return deepFreeze(normalized.sort((a, b) => a.sourceKey.localeCompare(b.sourceKey)))
}

function clonePlainData(value: unknown, ancestors = new WeakSet<object>()): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('Snapshot requires finite numbers')
    return value === 0 ? 0 : value
  }
  if (typeof value !== 'object') {
    throw new TypeError(`Snapshot does not support ${typeof value}`)
  }
  if (ancestors.has(value)) throw new TypeError('Snapshot does not support cyclic values')
  if (Object.getOwnPropertySymbols(value).length > 0) {
    throw new TypeError('Snapshot does not support symbol keys')
  }
  const descriptors = Object.getOwnPropertyDescriptors(value)
  if (Object.values(descriptors).some(descriptor => descriptor.get || descriptor.set)) {
    throw new TypeError('Snapshot does not support accessors')
  }
  ancestors.add(value)
  try {
    if (Array.isArray(value)) {
      if (Object.getPrototypeOf(value) !== Array.prototype) {
        throw new TypeError('Snapshot supports only arrays and plain objects')
      }
      return value.map(item => clonePlainData(item, ancestors))
    }
    if (Object.getPrototypeOf(value) !== Object.prototype) {
      throw new TypeError('Snapshot supports only arrays and plain objects')
    }
    return Object.fromEntries(Object.keys(value).map(key => [
      key,
      clonePlainData(descriptors[key].value, ancestors),
    ]))
  } finally {
    ancestors.delete(value)
  }
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child)
    Object.freeze(value)
  }
  return value
}

function assignZones(canvas: GridCanvas, zones: ZoneDefinition[]): void {
  if (zones.length === 0) return

  for (let y = 0; y < canvas.height; y++) {
    const ratio = y / Math.max(1, canvas.height - 1)
    let cumulative = 0
    let selected = zones[zones.length - 1]
    for (const zone of zones) {
      cumulative += zone.sizePercent
      if (ratio <= cumulative) {
        selected = zone
        break
      }
    }
    for (let x = 0; x < canvas.width; x++) {
      const tile = canvas.tiles[y][x]
      if (tile.type !== TileType.VOID) {
        canvas.tiles[y][x] = { ...tile, zoneId: selected.id }
      }
    }
  }
}

function getFacilityBounds(canvas: GridCanvas): Rect {
  let minX = canvas.width
  let minY = canvas.height
  let maxX = -1
  let maxY = -1

  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      if (canvas.tiles[y][x].type === TileType.VOID) continue
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
    }
  }

  return maxX < minX || maxY < minY
    ? { x: 0, y: 0, width: canvas.width, height: canvas.height }
    : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
}

function nearestOutpostModule(
  point: Point,
  layout: HullLayout
): HullLayout['modules'][number] {
  return [...layout.modules].sort((a, b) => {
    const distanceA = (point.x - a.center.x) ** 2 + (point.y - a.center.y) ** 2
    const distanceB = (point.x - b.center.x) ** 2 + (point.y - b.center.y) ** 2
    return distanceA - distanceB || a.id.localeCompare(b.id)
  })[0]
}

function getOutpostModuleKind(
  role: HullLayout['modules'][number]['kind'],
  satelliteIndex: number,
  subtype: string
): FunctionalModuleKind {
  if (role === 'hub') return 'command'

  const plans: Record<string, FunctionalModuleKind[]> = {
    science: ['science', 'habitation', 'utility', 'access', 'security', 'logistics'],
    research: ['science', 'habitation', 'utility', 'access', 'security', 'logistics'],
    mining: ['industrial', 'logistics', 'utility', 'habitation', 'access', 'security'],
    military: ['security', 'utility', 'habitation', 'access', 'logistics', 'industrial'],
    blacksite: ['security', 'science', 'utility', 'habitation', 'access', 'logistics'],
    frontier: ['habitation', 'utility', 'logistics', 'access', 'science', 'security'],
    ruins: ['industrial', 'utility', 'habitation', 'access', 'science', 'security'],
  }
  const plan = plans[subtype.toLowerCase()] ?? plans.frontier
  return plan[satelliteIndex % plan.length]
}

function annotateFunctionalSlot(
  canvas: GridCanvas,
  slot: Slot,
  subtype: string,
  hullLayout?: HullLayout
): FunctionalSlot {
  const annotated: FunctionalSlot = {
    ...slot,
    id: rectKey(slot.rect),
    zoneId: slot.zone,
    touchesExterior: rectTouchesExterior(canvas, slot.rect),
    connectionDistance:
      Math.abs(slot.corridorStart.x - slot.anchor.x) +
      Math.abs(slot.corridorStart.y - slot.anchor.y),
  }

  if (canvas.archetype !== 'outpost' || hullLayout?.kind !== 'clustered-outpost') {
    return annotated
  }

  const center = {
    x: slot.rect.x + slot.rect.width / 2,
    y: slot.rect.y + slot.rect.height / 2,
  }
  const nearest = nearestOutpostModule(center, hullLayout)
  const satelliteIndex = Math.max(0, hullLayout.modules.indexOf(nearest) - 1)
  return {
    ...annotated,
    moduleRole: nearest.kind,
    moduleKind: getOutpostModuleKind(nearest.kind, satelliteIndex, subtype),
  }
}

function rectTouchesExterior(canvas: GridCanvas, rect: Rect): boolean {
  for (let x = rect.x; x < rect.x + rect.width; x += 1) {
    if (isVoidOrOutOfBounds(canvas, x, rect.y - 1)) return true
    if (isVoidOrOutOfBounds(canvas, x, rect.y + rect.height)) return true
  }
  for (let y = rect.y; y < rect.y + rect.height; y += 1) {
    if (isVoidOrOutOfBounds(canvas, rect.x - 1, y)) return true
    if (isVoidOrOutOfBounds(canvas, rect.x + rect.width, y)) return true
  }
  return false
}

function assignOutpostModuleZones(
  canvas: GridCanvas,
  zones: ZoneDefinition[],
  layout: HullLayout,
  subtype: string
): void {
  if (layout.kind !== 'clustered-outpost' || layout.modules.length === 0) return

  const mainZone = zones.find(zone => zone.id === 'main')?.id ?? zones[0]?.id ?? 'main'
  const supportZone = zones.find(zone => zone.id === 'support')?.id ?? mainZone
  const specializedZone = zones.find(zone => zone.id === 'specialized')?.id ?? supportZone

  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      const tile = canvas.tiles[y][x]
      if (tile.type === TileType.VOID) continue

      const nearest = nearestOutpostModule({ x, y }, layout)
      const satelliteIndex = Math.max(0, layout.modules.indexOf(nearest) - 1)
      const moduleKind = getOutpostModuleKind(nearest.kind, satelliteIndex, subtype)
      const zoneId = nearest.kind === 'hub'
        ? mainZone
        : moduleKind === 'habitation' || moduleKind === 'utility'
          ? supportZone
          : specializedZone
      canvas.tiles[y][x] = { ...tile, zoneId }
    }
  }
}

function carveBaseSpines(
  canvas: GridCanvas,
  archetype: string,
  loopiness: number,
  hullLayout?: HullLayout
): CorridorRun[] {
  if (archetype === 'ship') {
    return carveShipCirculation(canvas)
  }

  if (archetype === 'station') {
    return carveStationCirculation(canvas, loopiness)
  }

  if (archetype === 'outpost' && hullLayout?.kind === 'clustered-outpost') {
    return carveOutpostCirculation(canvas, hullLayout)
  }

  const runs: CorridorRun[] = []
  const mainX = Math.max(4, Math.floor(canvas.width * 0.5))
  const top = 2
  const bottom = canvas.height - 3
  const midY = Math.floor(canvas.height * 0.62)
  const upperY = Math.floor(canvas.height * 0.38)

  runs.push(carveRectCorridor(canvas, 'spine-main', { x: mainX, y: top, width: MAIN_CORRIDOR_WIDTH, height: bottom - top + 1 }))
  runs.push(carveRectCorridor(canvas, 'spine-mid', { x: 2, y: midY, width: canvas.width - 4, height: MAIN_CORRIDOR_WIDTH }))

  if (canvas.height >= 44) {
    runs.push(carveRectCorridor(canvas, 'spine-upper', { x: mainX, y: upperY, width: Math.max(4, canvas.width - mainX - 3), height: MAIN_CORRIDOR_WIDTH }))
  }

  if (archetype !== 'ship') {
    const crossX = Math.floor(canvas.width * 0.62)
    runs.push(carveRectCorridor(canvas, 'spine-secondary', { x: crossX, y: 2, width: MAIN_CORRIDOR_WIDTH, height: canvas.height - 4 }))
  }

  markJunctionTiles(canvas)
  return runs
}

function carveShipCirculation(canvas: GridCanvas): CorridorRun[] {
  const longestRun = findLongestVerticalHullRun(canvas)
  if (!longestRun) {
    throw new Error('Unable to find a longitudinal hull run for ship circulation')
  }

  const inset = longestRun.endY - longestRun.startY >= 4 ? 1 : 0
  const mainStartY = longestRun.startY + inset
  const mainEndY = longestRun.endY - inset
  const main = carveRectCorridor(canvas, 'spine-main', {
    x: longestRun.x,
    y: mainStartY,
    width: MAIN_CORRIDOR_WIDTH,
    height: mainEndY - mainStartY + 1,
  })

  const ratios = canvas.sizeTier === 'xs' || canvas.sizeTier === 'sm'
    ? [0.55]
    : [0.36, 0.66]
  const usedYs: number[] = []
  const transverseRuns: CorridorRun[] = []

  for (let index = 0; index < ratios.length; index += 1) {
    const y = chooseTransverseY(canvas, mainStartY, mainEndY, longestRun.x, ratios[index], usedYs)
    if (y === null) continue

    const span = findHullSpanAtRow(canvas, y, longestRun.x)
    if (!span) continue

    usedYs.push(y)
    transverseRuns.push(carveRectCorridor(canvas, `spine-transverse-${index + 1}`, {
      x: span.left + 1,
      y,
      width: span.right - span.left - 1,
      height: MAIN_CORRIDOR_WIDTH,
    }))
  }

  markJunctionTiles(canvas)
  return [main, ...transverseRuns]
}

function findLongestVerticalHullRun(canvas: GridCanvas): VerticalHullRun | null {
  let minHullX = canvas.width
  let maxHullX = -1
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      if (canvas.tiles[y][x].type !== TileType.HULL) continue
      minHullX = Math.min(minHullX, x)
      maxHullX = Math.max(maxHullX, x)
    }
  }
  if (maxHullX < minHullX) return null

  const hullCenterX = (minHullX + maxHullX) / 2
  let best: VerticalHullRun | null = null

  const consider = (candidate: VerticalHullRun) => {
    if (!best) {
      best = candidate
      return
    }

    const candidateLength = candidate.endY - candidate.startY + 1
    const bestLength = best.endY - best.startY + 1
    const candidateCenterDistance = Math.abs(candidate.x - hullCenterX)
    const bestCenterDistance = Math.abs(best.x - hullCenterX)
    if (
      candidateLength > bestLength ||
      (
        candidateLength === bestLength &&
        (
          candidateCenterDistance < bestCenterDistance ||
          (candidateCenterDistance === bestCenterDistance && candidate.x < best.x)
        )
      )
    ) {
      best = candidate
    }
  }

  for (let x = minHullX; x <= maxHullX; x += 1) {
    let startY: number | null = null
    for (let y = 0; y <= canvas.height; y += 1) {
      const isHull = y < canvas.height && canvas.tiles[y][x].type === TileType.HULL
      if (isHull && startY === null) {
        startY = y
      } else if (!isHull && startY !== null) {
        consider({ x, startY, endY: y - 1 })
        startY = null
      }
    }
  }

  return best
}

function chooseTransverseY(
  canvas: GridCanvas,
  mainStartY: number,
  mainEndY: number,
  mainX: number,
  targetRatio: number,
  usedYs: number[]
): number | null {
  const targetY = mainStartY + Math.round((mainEndY - mainStartY) * targetRatio)
  const candidates: Array<{ y: number; distance: number; width: number }> = []

  for (let y = mainStartY + 2; y <= mainEndY - 2; y += 1) {
    if (usedYs.some(usedY => Math.abs(usedY - y) < 6)) continue
    const span = findHullSpanAtRow(canvas, y, mainX)
    if (!span) continue
    const width = span.right - span.left + 1
    if (width < 7) continue
    candidates.push({ y, distance: Math.abs(y - targetY), width })
  }

  candidates.sort((a, b) => (
    a.distance - b.distance ||
    b.width - a.width ||
    a.y - b.y
  ))
  return candidates[0]?.y ?? null
}

function findHullSpanAtRow(
  canvas: GridCanvas,
  y: number,
  throughX: number
): HorizontalHullSpan | null {
  const isBackboneCarvable = (x: number) => {
    const tile = getTile(canvas, x, y)
    return !!tile && (
      tile.type === TileType.HULL ||
      tile.type === TileType.CORRIDOR ||
      tile.type === TileType.JUNCTION
    )
  }
  if (!isBackboneCarvable(throughX)) return null

  let left = throughX
  let right = throughX
  while (isBackboneCarvable(left - 1)) left -= 1
  while (isBackboneCarvable(right + 1)) right += 1
  return { left, right }
}

function carveRectCorridor(canvas: GridCanvas, id: string, rect: Rect): CorridorRun {
  const points: Point[] = []
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      if (!isInBounds(canvas, x, y)) continue
      const existing = getTile(canvas, x, y)
      if (!existing || existing.type === TileType.VOID || existing.type === TileType.FLOOR) continue
      canvas.tiles[y][x] = addConnectorIdToTile({ ...existing, type: TileType.CORRIDOR, spineLevel: 0 }, id)
      points.push({ x, y })
    }
  }
  return { id, points }
}

function placeRoomsOnCorridorBays(
  canvas: GridCanvas,
  roomProgram: RoomProgram,
  zones: ZoneDefinition[],
  spines: CorridorRun[],
  rng: SeededRNG,
  subtype: string,
  facilityBounds: Rect,
  hullLayout?: HullLayout,
  landings:readonly {readonly roomId:string;readonly rect:Rect}[]=[]
): RoomPlacement[] {
  const placements: RoomPlacement[] = []
  const occupied: Rect[] = []
  const sortedRooms = [...roomProgram.rooms].sort((a, b) => {
    const importance = { primary: 0, secondary: 1, tertiary: 2 }
    const ai = importance[a.importance] ?? 2
    const bi = importance[b.importance] ?? 2
    if (ai !== bi) return ai - bi
    return b.estimatedTiles - a.estimatedTiles
  })

  const circulationPlans = new Map<string, RoomCirculationPlan>()
  for (const room of sortedRooms) {
    circulationPlans.set(
      room.id,
      planRoomCirculation(room, canvas.archetype, rng)
    )
  }

  if(landings.length) {
    const candidates=buildRoomSlots(canvas,zones,spines,rng,sortedRooms.filter(room=>landings.some(value=>value.roomId===room.id)))
    for(const landing of landings) {
      const room=sortedRooms.find(value=>value.id===landing.roomId)
      const slot=candidates.find(value=>rectKey(value.rect)===rectKey(landing.rect) && canPlaceRoom(canvas,value.rect))
      if(!room || !slot || rectsOverlapAny(slot.rect,occupied,1)) throw new RangeError('A reserved vertical landing cannot be placed')
      const placed=carveRoom(canvas,room,slot)
      if(!carvePortConnection(canvas,placed,placed.doorPositions[0],rng)) throw new RangeError('A reserved vertical landing has no horizontal approach')
      placements.push(placed);occupied.push(placed.bounds)
    }
  }

  const transitPlacements = placeBackboneTransitRooms(
    canvas,
    sortedRooms.filter(room=>!landings.some(value=>value.roomId===room.id)),
    spines,
    circulationPlans,
    occupied,
    rng
  )
  placements.push(...transitPlacements)
  const transitRoomIds = new Set(transitPlacements.map(room => room.roomId))

  const slots = buildRoomSlots(canvas, zones, spines, rng, sortedRooms)
  const functionalSlots = slots.map(slot => annotateFunctionalSlot(
    canvas,
    slot,
    subtype,
    hullLayout
  ))

  // Exterior contact is scarce. Reserve it before larger interior rooms can
  // consume the only legal airlock bay and leave a map with no entry.
  const placementOrder = [...sortedRooms].sort((a, b) => Number(b.isExterior) - Number(a.isExterior))
  for (const room of placementOrder) {
    if (transitRoomIds.has(room.id) || landings.some(value=>value.roomId===room.id)) continue
    const roomSizes = new Set(roomSlotSizes(room).map(size => `${size.width}x${size.height}`))
    const availableSlots = functionalSlots.filter(slot => (
      (!room.isExterior || slot.touchesExterior) &&
      roomSizes.has(`${slot.rect.width}x${slot.rect.height}`) &&
      !rectsOverlapAny(slot.rect, occupied, 1) && canPlaceRoom(canvas, slot.rect)
    ))
    const selectedSlot = selectFunctionalRoomSlot(room, availableSlots, {
      archetype: canvas.archetype,
      subtype,
      width: canvas.width,
      height: canvas.height,
      facilityBounds,
      center: hullLayout?.kind === 'clustered-outpost'
        ? hullLayout.modules.find(module => module.kind === 'hub')?.center
        : undefined,
    }, slot => (
      // Exterior access is a geometric requirement, not just a score bonus.
      // The shared hatch test also excludes enclosed voids and the inner door.
      (!room.isExterior || !!findExteriorHatchFace(canvas, slotRoomGeometry(slot))) &&
      // A hull-fit bay can face an isolated pocket. Continue to the next usable
      // bay instead of dropping the room when the best location has no route.
      findHullPathToNearestCorridor(canvas, stepOutsideRoom(slot.rect, slot.door), slot.rect).length > 0
    ))
    if (!selectedSlot) continue
    const placed = carveRoom(canvas, room, selectedSlot)

    if (!carvePortConnection(canvas, placed, placed.doorPositions[0], rng)) {
      for (const tile of placed.tiles) {
        canvas.tiles[tile.y][tile.x] = {
          type: TileType.HULL,
          zoneId: placed.zone,
        }
      }
      continue
    }

    placements.push(placed)
    occupied.push(placed.bounds)
  }

  assignRoomCirculation(canvas, placements, circulationPlans)
  return placements
}

function placeBackboneTransitRooms(
  canvas: GridCanvas,
  rooms: ProgrammedRoom[],
  spines: CorridorRun[],
  plans: Map<string, RoomCirculationPlan>,
  occupied: Rect[],
  rng: SeededRNG
): RoomPlacement[] {
  const targetCount = canvas.sizeTier === 'lg' || canvas.sizeTier === 'xl' ? 2 : 1
  const candidates = rooms.filter(canInterruptBackbone).sort((a, b) => {
    const aHub = plans.get(a.id)?.desiredRole === 'hub' ? 0 : 1
    const bHub = plans.get(b.id)?.desiredRole === 'hub' ? 0 : 1
    return aHub - bHub
  })
  const placements: RoomPlacement[] = []

  for (const room of candidates) {
    if (placements.length >= targetCount) break
    const slot = findBackboneTransitSlot(canvas, room, spines, occupied, rng)
    if (!slot) continue

    const originalPlan = plans.get(room.id)
    plans.set(room.id, originalPlan?.desiredRole === 'hub'
      ? originalPlan
      : {
          desiredRole: 'through',
          targetConnectionCount: 2,
          reason: 'backbone-interruption',
        })

    const placement = carveBackboneTransitRoom(canvas, room, slot)
    placements.push(placement)
    occupied.push(slot.rect)
  }

  return placements
}

function findBackboneTransitSlot(
  canvas: GridCanvas,
  room: ProgrammedRoom,
  spines: CorridorRun[],
  occupied: Rect[],
  rng: SeededRNG
): BackboneTransitSlot | null {
  const preferredWidth = clampRoomDimension(room.estimatedWidth)
  const preferredHeight = clampRoomDimension(room.estimatedHeight)
  const sizes = uniqueSizes([
    { width: preferredWidth, height: preferredHeight },
    { width: 4, height: 4 },
    { width: 3, height: 3 },
  ])
  const slots: BackboneTransitSlot[] = []
  const seen = new Set<string>()

  for (const run of spines) {
    const runKeys = new Set(run.points.map(pointKey))
    for (const point of run.points) {
      const vertical =
        runKeys.has(pointKey({ x: point.x, y: point.y - 1 })) &&
        runKeys.has(pointKey({ x: point.x, y: point.y + 1 }))
      const horizontal =
        runKeys.has(pointKey({ x: point.x - 1, y: point.y })) &&
        runKeys.has(pointKey({ x: point.x + 1, y: point.y }))

      for (const size of sizes) {
        if (vertical) {
          appendTransitSlotsAt(
            canvas, slots, seen, occupied, run.id, point, size, 'vertical'
          )
        }
        if (horizontal) {
          appendTransitSlotsAt(
            canvas, slots, seen, occupied, run.id, point, size, 'horizontal'
          )
        }
      }
    }
  }

  if (canvas.archetype === 'station') {
    slots.push(...findJunctionTransitSlots(canvas, occupied))
  }

  return rng.shuffle(slots)[0] ?? null
}


function findJunctionTransitSlots(
  canvas: GridCanvas,
  occupied: Rect[]
): BackboneTransitSlot[] {
  const slots: BackboneTransitSlot[] = []

  for (let y = 2; y < canvas.height - 2; y += 1) {
    for (let x = 2; x < canvas.width - 2; x += 1) {
      const center = getTile(canvas, x, y)
      if (!isCorridorLike(center)) continue
      const corridorDegree = [
        getTile(canvas, x, y - 1),
        getTile(canvas, x + 1, y),
        getTile(canvas, x, y + 1),
        getTile(canvas, x - 1, y),
      ].filter(isCorridorLike).length
      if (corridorDegree < 3 && getTileConnectorIds(center).length < 2) continue

      const rect = { x: x - 1, y: y - 1, width: 3, height: 3 }
      if (
        rectsOverlapAny(rect, occupied, 2) ||
        !rectContainsOnlyHullAndCorridor(canvas, rect)
      ) {
        continue
      }

      const doors = junctionExitDoors(canvas, rect)
      if (doors.length < 3) continue
      slots.push({
        rect,
        doors,
        orientation: 'hub',
        zone: center?.zoneId ?? 'main',
      })
    }
  }

  return slots
}

function rectContainsOnlyHullAndCorridor(
  canvas: GridCanvas,
  rect: Rect
): boolean {
  for (let y = rect.y; y < rect.y + rect.height; y += 1) {
    for (let x = rect.x; x < rect.x + rect.width; x += 1) {
      const tile = getTile(canvas, x, y)
      if (!tile || (tile.type !== TileType.HULL && !isCorridorLike(tile))) {
        return false
      }
    }
  }
  return true
}

function junctionExitDoors(canvas: GridCanvas, rect: Rect): Point[] {
  const candidates = [
    ...Array.from({ length: rect.width }, (_, offset) => ({
      door: { x: rect.x + offset, y: rect.y },
      outside: { x: rect.x + offset, y: rect.y - 1 },
      wall: 'top',
    })),
    ...Array.from({ length: rect.height }, (_, offset) => ({
      door: { x: rect.x + rect.width - 1, y: rect.y + offset },
      outside: { x: rect.x + rect.width, y: rect.y + offset },
      wall: 'right',
    })),
    ...Array.from({ length: rect.width }, (_, offset) => ({
      door: { x: rect.x + offset, y: rect.y + rect.height - 1 },
      outside: { x: rect.x + offset, y: rect.y + rect.height },
      wall: 'bottom',
    })),
    ...Array.from({ length: rect.height }, (_, offset) => ({
      door: { x: rect.x, y: rect.y + offset },
      outside: { x: rect.x - 1, y: rect.y + offset },
      wall: 'left',
    })),
  ] as Array<{ door: Point; outside: Point; wall: RoomWall }>

  const selected = new Map<RoomWall, Point>()
  for (const candidate of candidates) {
    if (!isCorridorLike(getTile(canvas, candidate.outside.x, candidate.outside.y))) {
      continue
    }
    if (!selected.has(candidate.wall)) {
      selected.set(candidate.wall, candidate.door)
    }
  }
  return [...selected.values()]
}

function appendTransitSlotsAt(
  canvas: GridCanvas,
  slots: BackboneTransitSlot[],
  seen: Set<string>,
  occupied: Rect[],
  runId: string,
  point: Point,
  size: { width: number; height: number },
  orientation: 'horizontal' | 'vertical'
): void {
  const crossSize = orientation === 'vertical' ? size.width : size.height
  const offsets = Array.from(new Set([
    Math.floor(crossSize / 2),
    1,
    Math.max(1, crossSize - 2),
  ]))

  for (const offset of offsets) {
    const rect = orientation === 'vertical'
      ? {
          x: point.x - offset,
          y: point.y - Math.floor(size.height / 2),
          width: size.width,
          height: size.height,
        }
      : {
          x: point.x - Math.floor(size.width / 2),
          y: point.y - offset,
          width: size.width,
          height: size.height,
        }
    const key = `${orientation}:${rectKey(rect)}:${runId}`
    if (
      seen.has(key) ||
      rectsOverlapAny(rect, occupied, 2) ||
      !isViableBackboneTransitSlot(canvas, rect, orientation, point, runId)
    ) {
      continue
    }
    seen.add(key)

    const doors: [Point, Point] = orientation === 'vertical'
      ? [
          { x: point.x, y: rect.y },
          { x: point.x, y: rect.y + rect.height - 1 },
        ]
      : [
          { x: rect.x, y: point.y },
          { x: rect.x + rect.width - 1, y: point.y },
        ]
    const centerTile = getTile(
      canvas,
      rect.x + Math.floor(rect.width / 2),
      rect.y + Math.floor(rect.height / 2)
    )
    slots.push({
      rect,
      doors,
      orientation,
      runId,
      zone: centerTile?.zoneId ?? 'main',
    })
  }
}

function isViableBackboneTransitSlot(
  canvas: GridCanvas,
  rect: Rect,
  orientation: 'horizontal' | 'vertical',
  axisPoint: Point,
  runId: string
): boolean {
  if (
    rect.x < 1 ||
    rect.y < 1 ||
    rect.x + rect.width >= canvas.width - 1 ||
    rect.y + rect.height >= canvas.height - 1
  ) {
    return false
  }

  const exits = orientation === 'vertical'
    ? [
        { x: axisPoint.x, y: rect.y - 1 },
        { x: axisPoint.x, y: rect.y + rect.height },
      ]
    : [
        { x: rect.x - 1, y: axisPoint.y },
        { x: rect.x + rect.width, y: axisPoint.y },
      ]
  if (!exits.every(exit => tileBelongsOnlyToRun(canvas, exit, runId))) {
    return false
  }

  for (let y = rect.y; y < rect.y + rect.height; y += 1) {
    for (let x = rect.x; x < rect.x + rect.width; x += 1) {
      const tile = getTile(canvas, x, y)
      if (!tile || (tile.type !== TileType.HULL && !isCorridorLike(tile))) {
        return false
      }
      if (!isCorridorLike(tile)) continue
      const onAxis = orientation === 'vertical'
        ? x === axisPoint.x
        : y === axisPoint.y
      if (!onAxis || !tileBelongsOnlyToRun(canvas, { x, y }, runId)) {
        return false
      }
    }
  }
  return true
}

function tileBelongsOnlyToRun(
  canvas: GridCanvas,
  point: Point,
  runId: string
): boolean {
  const tile = getTile(canvas, point.x, point.y)
  if (!isCorridorLike(tile)) return false
  const connectorIds = getTileConnectorIds(tile)
  return connectorIds.length === 1 && connectorIds[0] === runId
}

function carveBackboneTransitRoom(
  canvas: GridCanvas,
  room: ProgrammedRoom,
  slot: BackboneTransitSlot
): RoomPlacement {
  fillRect(canvas, slot.rect, TileType.FLOOR, {
    roomId: room.id,
    zoneId: slot.zone,
  })
  const tiles: Point[] = []
  for (let y = slot.rect.y; y < slot.rect.y + slot.rect.height; y += 1) {
    for (let x = slot.rect.x; x < slot.rect.x + slot.rect.width; x += 1) {
      tiles.push({ x, y })
    }
  }

  return {
    roomId: room.id,
    roomType: room.roomType,
    label: room.label,
    tiles,
    bounds: slot.rect,
    zone: slot.zone,
    doorPositions: slot.doors,
    circulationRole: 'through',
    interruptsBackbone: true,
    program: room,
  }
}

function clampRoomDimension(value: number): number {
  return Math.max(3, Math.min(5, Math.round(value)))
}

function uniqueSizes(
  sizes: Array<{ width: number; height: number }>
): Array<{ width: number; height: number }> {
  return [...new Map(sizes.map(size => [
    `${size.width}x${size.height}`,
    size,
  ])).values()]
}

function roomSlotSizes(room: ProgrammedRoom): Array<{ width: number; height: number }> {
  // Each room may use its own programmed footprint or a compact fallback, but
  // not every other room's dimensions. This bounds ranking work on large maps.
  const sizes = [
    { width: room.estimatedWidth, height: room.estimatedHeight },
    { width: room.estimatedHeight, height: room.estimatedWidth },
    { width: 5, height: 5 },
    { width: 5, height: 4 },
    { width: 4, height: 5 },
    { width: 4, height: 4 },
    { width: 4, height: 3 },
    { width: 3, height: 4 },
    { width: 3, height: 3 },
    { width: 2, height: 2 },
  ]
  if (Math.min(room.estimatedWidth, room.estimatedHeight) === 2) {
    for (let length = 3; length <= Math.min(5, Math.max(room.estimatedWidth, room.estimatedHeight)); length++) {
      sizes.push({ width: 2, height: length }, { width: length, height: 2 })
    }
  }
  return uniqueSizes(sizes)
}

function buildRoomSlots(
  canvas: GridCanvas,
  zones: ZoneDefinition[],
  spines: CorridorRun[],
  rng: SeededRNG,
  rooms: readonly ProgrammedRoom[]
): Slot[] {
  const mainSpine = spines[0]
  const mainX = Math.min(...mainSpine.points.map(p => p.x))
  const yValues = Array.from(new Set(mainSpine.points.map(p => p.y))).sort((a, b) => a - b)
  const slots: Slot[] = []
  const zoneAtY = (y: number) => {
    const ratio = y / Math.max(1, canvas.height - 1)
    let cumulative = 0
    for (const zone of zones) {
      cumulative += zone.sizePercent
      if (ratio <= cumulative) return zone.id
    }
    return zones[zones.length - 1]?.id ?? 'main'
  }

  const roomHeights = [4, 5, 6, 7]
  let index = 0
  let y = yValues[0] + 3
  let previousSideLeft: boolean | null = null
  let sameSideCount = 0
  while (y < yValues[yValues.length - 1] - 4) {
    const height = roomHeights[index % roomHeights.length]
    const width = index % 3 === 0 ? 5 : 4
    const sideLeft: boolean = sameSideCount >= 2 && previousSideLeft !== null
      ? !previousSideLeft
      : rng.chance(0.5)
    sameSideCount = sideLeft === previousSideLeft ? sameSideCount + 1 : 1
    previousSideLeft = sideLeft
    const x = sideLeft ? mainX - width - 1 : mainX + MAIN_CORRIDOR_WIDTH + 1
    const rect = { x, y, width, height }
    const doorY = y + Math.floor(height / 2)
    const door = sideLeft ? { x: x + width - 1, y: doorY } : { x, y: doorY }
    const corridorStart = sideLeft ? { x: x + width, y: doorY } : { x: x - 1, y: doorY }
    const anchor = sideLeft ? { x: mainX, y: doorY } : { x: mainX + MAIN_CORRIDOR_WIDTH - 1, y: doorY }
    slots.push({ rect, door, corridorStart, anchor, zone: zoneAtY(y) })
    index++
    y += rng.randomInt(4, 6)
  }

  for (const branch of spines.slice(1)) {
    const branchYs = Array.from(new Set(branch.points.map(point => point.y)))
    if (branchYs.length !== 1) continue
    const branchY = branchYs[0]
    const branchXs = branch.points.map(point => point.x)
    const branchMinX = Math.min(...branchXs)
    const branchMaxX = Math.max(...branchXs)

    for (let x = branchMinX; x + 4 <= branchMaxX; x += 6) {
      const above = rng.chance(0.5)
      const width = 5
      const height = 4
      const y = above ? branchY - height - 1 : branchY + MAIN_CORRIDOR_WIDTH + 1
      const rect = { x, y, width, height }
      const door = above ? { x: x + Math.floor(width / 2), y: y + height - 1 } : { x: x + Math.floor(width / 2), y }
      const corridorStart = above ? { x: door.x, y: y + height } : { x: door.x, y: y - 1 }
      const anchor = above ? { x: door.x, y: branchY } : { x: door.x, y: branchY + MAIN_CORRIDOR_WIDTH - 1 }
      slots.push({ rect, door, corridorStart, anchor, zone: zoneAtY(y + Math.floor(height / 2)) })
    }
  }

  const fixedSlots = slots.filter(slot => (
    slot.rect.x >= 1 &&
    slot.rect.y >= 1 &&
    slot.rect.x + slot.rect.width < canvas.width - 1 &&
    slot.rect.y + slot.rect.height < canvas.height - 1
  ))

  // The original fixed bays are useful for elongated ships, but circular and
  // clustered hulls need candidates derived from the actual occupancy mask.
  const backboneAnchors = spines.flatMap(spine => spine.points)
  const maskAwareSlots = buildMaskAwareSlots(canvas, backboneAnchors, fixedSlots, rooms)
  if (canvas.archetype !== 'ship') {
    return interleaveSlotsBySector(canvas, maskAwareSlots)
  }

  return [...fixedSlots, ...maskAwareSlots]
}

function buildMaskAwareSlots(
  canvas: GridCanvas,
  anchors: Point[],
  existingSlots: Slot[],
  rooms: readonly ProgrammedRoom[]
): Slot[] {
  const slots: Slot[] = []
  const seen = new Set(existingSlots.map(slot => rectKey(slot.rect)))
  const nearestAnchors = new Map<number, { anchor: Point; distance: number }>()
  if (anchors.length === 0) return slots

  const sizes = uniqueSizes(rooms.flatMap(roomSlotSizes))

  for (const size of sizes) {
    for (let y = 1; y + size.height < canvas.height - 1; y += 1) {
      for (let x = 1; x + size.width < canvas.width - 1; x += 1) {
        const rect = { x, y, ...size }
        const key = rectKey(rect)
        if (seen.has(key) || !canPlaceRoom(canvas, rect)) continue

        const connection = chooseMaskAwareDoor(canvas, rect, anchors, nearestAnchors)
        if (!connection) continue

        const centerTile = getTile(
          canvas,
          x + Math.floor(size.width / 2),
          y + Math.floor(size.height / 2)
        )
        slots.push({
          rect,
          door: connection.door,
          corridorStart: connection.outside,
          anchor: connection.anchor,
          zone: centerTile?.zoneId ?? 'main',
        })
        seen.add(key)
      }
    }
  }

  return slots
}

/**
 * Keep the first-fit room placer from exhausting one side of a circular or
 * clustered hull before it considers the rest of the structure.
 */
function interleaveSlotsBySector(canvas: GridCanvas, slots: Slot[]): Slot[] {
  const center = {
    x: (canvas.width - 1) / 2,
    y: (canvas.height - 1) / 2,
  }
  const sectorCount = 8
  const buckets = Array.from({ length: sectorCount }, () => [] as Slot[])

  for (const slot of slots) {
    const slotCenter = {
      x: slot.rect.x + (slot.rect.width - 1) / 2,
      y: slot.rect.y + (slot.rect.height - 1) / 2,
    }
    const angle = Math.atan2(slotCenter.y - center.y, slotCenter.x - center.x)
    const normalized = (angle + Math.PI * 2 + Math.PI / 2) % (Math.PI * 2)
    const sector = Math.floor(normalized / (Math.PI * 2 / sectorCount)) % sectorCount
    buckets[sector].push(slot)
  }

  const ordered: Slot[] = []
  let index = 0
  while (ordered.length < slots.length) {
    let appended = false
    for (const bucket of buckets) {
      if (index >= bucket.length) continue
      ordered.push(bucket[index])
      appended = true
    }
    if (!appended) break
    index += 1
  }

  return ordered
}

function chooseMaskAwareDoor(
  canvas: GridCanvas,
  rect: Rect,
  anchors: Point[],
  nearestAnchors: Map<number, { anchor: Point; distance: number }>
): { door: Point; outside: Point; anchor: Point } | null {
  const candidates: Array<{ door: Point; outside: Point }> = []
  const centerX = rect.x + Math.floor(rect.width / 2)
  const centerY = rect.y + Math.floor(rect.height / 2)

  candidates.push(
    { door: { x: rect.x, y: centerY }, outside: { x: rect.x - 1, y: centerY } },
    {
      door: { x: rect.x + rect.width - 1, y: centerY },
      outside: { x: rect.x + rect.width, y: centerY },
    },
    { door: { x: centerX, y: rect.y }, outside: { x: centerX, y: rect.y - 1 } },
    {
      door: { x: centerX, y: rect.y + rect.height - 1 },
      outside: { x: centerX, y: rect.y + rect.height },
    }
  )

  let best: { door: Point; outside: Point; anchor: Point; distance: number } | null = null
  for (const candidate of candidates) {
    const outsideTile = getTile(canvas, candidate.outside.x, candidate.outside.y)
    if (
      !outsideTile ||
      outsideTile.type === TileType.VOID ||
      outsideTile.type === TileType.FLOOR ||
      outsideTile.type === TileType.DOOR
    ) {
      continue
    }

    // Many footprints share the same outside cell. The fixed backbone's
    // nearest anchor only needs to be measured once per cell, not per room size.
    const key = candidate.outside.y * canvas.width + candidate.outside.x
    let nearest = nearestAnchors.get(key)
    if (!nearest) {
      for (const anchor of anchors) {
        const distance =
          Math.abs(candidate.outside.x - anchor.x) +
          Math.abs(candidate.outside.y - anchor.y)
        if (!nearest || distance < nearest.distance) nearest = { anchor, distance }
      }
      if (nearest) nearestAnchors.set(key, nearest)
    }
    if (nearest && (!best || nearest.distance < best.distance)) {
      best = { ...candidate, ...nearest }
    }
  }

  return best
}

function rectKey(rect: Rect): string {
  return `${rect.x},${rect.y},${rect.width},${rect.height}`
}

function slotRoomGeometry(slot: Pick<Slot, 'rect' | 'door'>): Pick<RoomPlacement, 'tiles' | 'bounds' | 'doorPositions'> {
  const tiles: Point[] = []
  for (let y = slot.rect.y; y < slot.rect.y + slot.rect.height; y++) {
    for (let x = slot.rect.x; x < slot.rect.x + slot.rect.width; x++) {
      tiles.push({ x, y })
    }
  }

  return { tiles, bounds: slot.rect, doorPositions: [slot.door] }
}

function carveRoom(canvas: GridCanvas, room: RoomProgram['rooms'][number], slot: Pick<Slot, 'rect' | 'door' | 'zone'>): RoomPlacement {
  fillRect(canvas, slot.rect, TileType.FLOOR, { roomId: room.id, zoneId: slot.zone })
  return {
    roomId: room.id,
    roomType: room.roomType,
    label: room.label,
    ...slotRoomGeometry(slot),
    zone: slot.zone,
    circulationRole: 'terminal',
    program: room,
  }
}

function carvePortConnection(
  canvas: GridCanvas,
  room: RoomPlacement,
  door: Point,
  _rng: SeededRNG
): boolean {
  const connectorId = connectorIdForRooms(room.roomId, 'corridor-network')
  const outside = stepOutsideRoom(room.bounds, door)
  const path = findHullPathToNearestCorridor(canvas, outside, room.bounds)
  if (path.length === 0) return false

  for (const point of path) {
    const existing = getTile(canvas, point.x, point.y)
    if (
      !existing ||
      existing.type === TileType.VOID ||
      existing.type === TileType.FLOOR ||
      existing.type === TileType.DOOR
    ) {
      continue
    }
    canvas.tiles[point.y][point.x] = addConnectorIdToTile(
      { ...existing, type: TileType.CORRIDOR, spineLevel: 1 },
      connectorId
    )
  }

  const tile = getTile(canvas, door.x, door.y)
  if (tile) {
    canvas.tiles[door.y][door.x] = { ...tile, type: TileType.DOOR, roomId: room.roomId }
  }

  return true
}

interface AdditionalRoomConnection {
  door: Point
  path: Point[]
}

type RoomWall = 'top' | 'right' | 'bottom' | 'left'

function assignRoomCirculation(
  canvas: GridCanvas,
  placements: RoomPlacement[],
  plans: Map<string, RoomCirculationPlan>
): void {
  for (const room of placements) {
    const plan = plans.get(room.roomId)
    if (!plan) continue
    if (plan.targetConnectionCount <= 1 || room.doorPositions.length === 0) {
      room.circulationRole = 'terminal'
      continue
    }

    const primaryDoor = room.doorPositions[0]
    const primaryNetworkPoint = stepOutsideRoom(room.bounds, primaryDoor)

    while (room.doorPositions.length < plan.targetConnectionCount) {
      const connection = findAdditionalRoomConnection(
        canvas,
        room,
        primaryNetworkPoint
      )
      if (!connection) break

      const connectorId = connectorIdForRooms(
        room.roomId,
        `transit-${room.doorPositions.length}`
      )
      for (const point of connection.path) {
        const existing = getTile(canvas, point.x, point.y)
        if (!existing || existing.type === TileType.VOID) continue
        canvas.tiles[point.y][point.x] = addConnectorIdToTile(
          { ...existing, type: TileType.CORRIDOR, spineLevel: 1 },
          connectorId
        )
      }

      const doorTile = getTile(canvas, connection.door.x, connection.door.y)
      if (doorTile) {
        canvas.tiles[connection.door.y][connection.door.x] = {
          ...doorTile,
          type: TileType.DOOR,
          roomId: room.roomId,
        }
      }
      room.doorPositions.push(connection.door)
    }

    room.circulationRole =
      room.doorPositions.length >= 3 && plan.desiredRole === 'hub'
        ? 'hub'
        : room.doorPositions.length >= 2
          ? 'through'
          : 'terminal'
  }
}

function findAdditionalRoomConnection(
  canvas: GridCanvas,
  room: RoomPlacement,
  primaryNetworkPoint: Point
): AdditionalRoomConnection | null {
  const usedDoorKeys = new Set(room.doorPositions.map(pointKey))
  const usedWalls = new Set(room.doorPositions.map(door =>
    determineRoomWall(room.bounds, door)
  ))
  const primaryWall = determineRoomWall(room.bounds, room.doorPositions[0])
  const minimumTargetSeparation = Math.max(
    3,
    Math.ceil(Math.max(room.bounds.width, room.bounds.height) / 2)
  )

  const candidates = enumerateRoomDoorCandidates(room.bounds)
    .filter(door => !usedDoorKeys.has(pointKey(door)))
    .map(door => ({
      door,
      wall: determineRoomWall(room.bounds, door),
    }))
    .filter(candidate => !usedWalls.has(candidate.wall))
    .map(candidate => {
      const outside = stepOutsideRoom(room.bounds, candidate.door)
      const path = findHullPathToDistinctCorridor(
        canvas,
        outside,
        room.bounds,
        primaryNetworkPoint,
        minimumTargetSeparation
      )
      if (path.length === 0) return null
      const wallPriority =
        candidate.wall === oppositeWall(primaryWall) ? 0 : 1
      return {
        door: candidate.door,
        path,
        score: wallPriority * 1000 + path.length,
      }
    })
    .filter((candidate): candidate is AdditionalRoomConnection & { score: number } =>
      candidate !== null
    )
    .sort((a, b) =>
      a.score - b.score ||
      a.door.y - b.door.y ||
      a.door.x - b.door.x
    )

  if (candidates.length === 0) return null
  return {
    door: candidates[0].door,
    path: candidates[0].path,
  }
}

function findHullPathToDistinctCorridor(
  canvas: GridCanvas,
  start: Point,
  roomBounds: Rect,
  primaryNetworkPoint: Point,
  minimumTargetSeparation: number
): Point[] {
  const startTile = getTile(canvas, start.x, start.y)
  if (!isHullRouteTile(startTile)) return []

  const queue: Point[] = [start]
  const parents = new Map<string, Point | null>([[pointKey(start), null]])
  let head = 0

  while (head < queue.length) {
    const current = queue[head++]
    const tile = getTile(canvas, current.x, current.y)
    if (tile && isCorridorTileType(tile.type)) {
      const separation =
        Math.abs(current.x - primaryNetworkPoint.x) +
        Math.abs(current.y - primaryNetworkPoint.y)
      if (separation >= minimumTargetSeparation) {
        return reconstructPath(current, parents)
      }
      // The first nearby corridor is the same branch. Do not walk along it and
      // pretend that a distant tile is a distinct connection.
      continue
    }

    for (const direction of [
      { x: 0, y: -1 },
      { x: 1, y: 0 },
      { x: 0, y: 1 },
      { x: -1, y: 0 },
    ]) {
      const next = {
        x: current.x + direction.x,
        y: current.y + direction.y,
      }
      const key = pointKey(next)
      if (
        parents.has(key) ||
        pointInsideRect(next, roomBounds) ||
        !isHullRouteTile(getTile(canvas, next.x, next.y))
      ) {
        continue
      }
      parents.set(key, current)
      queue.push(next)
    }
  }

  return []
}

function enumerateRoomDoorCandidates(bounds: Rect): Point[] {
  const result: Point[] = []
  const centerX = bounds.x + Math.floor(bounds.width / 2)
  const centerY = bounds.y + Math.floor(bounds.height / 2)
  const offsets = [0, -1, 1]

  for (const offset of offsets) {
    const x = Math.max(bounds.x, Math.min(bounds.x + bounds.width - 1, centerX + offset))
    const y = Math.max(bounds.y, Math.min(bounds.y + bounds.height - 1, centerY + offset))
    result.push(
      { x, y: bounds.y },
      { x, y: bounds.y + bounds.height - 1 },
      { x: bounds.x, y },
      { x: bounds.x + bounds.width - 1, y }
    )
  }

  return [...new Map(result.map(point => [pointKey(point), point])).values()]
}

function determineRoomWall(bounds: Rect, door: Point): RoomWall {
  if (door.y === bounds.y) return 'top'
  if (door.x === bounds.x + bounds.width - 1) return 'right'
  if (door.y === bounds.y + bounds.height - 1) return 'bottom'
  return 'left'
}

function oppositeWall(wall: RoomWall): RoomWall {
  if (wall === 'top') return 'bottom'
  if (wall === 'bottom') return 'top'
  if (wall === 'left') return 'right'
  return 'left'
}

function isCorridorTileType(type: TileType): boolean {
  return type === TileType.CORRIDOR || type === TileType.JUNCTION
}

function findHullPathToNearestCorridor(
  canvas: GridCanvas,
  start: Point,
  roomBounds: Rect
): Point[] {
  const startTile = getTile(canvas, start.x, start.y)
  if (!isHullRouteTile(startTile)) return []

  const queue: Point[] = [start]
  const parents = new Map<string, Point | null>([[pointKey(start), null]])
  let head = 0

  while (head < queue.length) {
    const current = queue[head++]
    const tile = getTile(canvas, current.x, current.y)
    if (
      tile &&
      (tile.type === TileType.CORRIDOR || tile.type === TileType.JUNCTION)
    ) {
      return reconstructPath(current, parents)
    }

    for (const direction of [
      { x: 0, y: -1 },
      { x: 1, y: 0 },
      { x: 0, y: 1 },
      { x: -1, y: 0 },
    ]) {
      const next = {
        x: current.x + direction.x,
        y: current.y + direction.y,
      }
      const key = pointKey(next)
      if (
        parents.has(key) ||
        pointInsideRect(next, roomBounds) ||
        !isHullRouteTile(getTile(canvas, next.x, next.y))
      ) {
        continue
      }
      parents.set(key, current)
      queue.push(next)
    }
  }

  return []
}

function isHullRouteTile(tile: ReturnType<typeof getTile>): boolean {
  return !!tile && (
    tile.type === TileType.HULL ||
    tile.type === TileType.CORRIDOR ||
    tile.type === TileType.JUNCTION ||
    tile.type === TileType.AIRLOCK
  )
}

function reconstructPath(end: Point, parents: Map<string, Point | null>): Point[] {
  const path: Point[] = []
  let current: Point | null = end
  while (current) {
    path.unshift(current)
    current = parents.get(pointKey(current)) ?? null
  }
  return path
}

function pointKey(point: Point): string {
  return `${point.x},${point.y}`
}

function stepOutsideRoom(bounds: Rect, door: Point): Point {
  if (door.x === bounds.x) return { x: door.x - 1, y: door.y }
  if (door.x === bounds.x + bounds.width - 1) return { x: door.x + 1, y: door.y }
  if (door.y === bounds.y) return { x: door.x, y: door.y - 1 }
  return { x: door.x, y: door.y + 1 }
}

function placeDoorTiles(canvas: GridCanvas, placements: RoomPlacement[]): void {
  for (const placement of placements) {
    for (let doorIndex = 0; doorIndex < placement.doorPositions.length; doorIndex += 1) {
      const door = placement.doorPositions[doorIndex]
      const tile = getTile(canvas, door.x, door.y)
      if (!tile) continue

      const outside = stepOutsideRoom(placement.bounds, door)
      const outsideTile = getTile(canvas, outside.x, outside.y)
      const exteriorProximity = classifyExteriorProximity(
        canvas,
        placement.bounds,
        outside
      )
      const classification = classifyDoor({
        connectionId: `port-${placement.roomId}-${doorIndex}`,
        room: {
          id: placement.roomId,
          roomType: placement.roomType,
          zone: placement.zone,
          accessLevel: placement.program.accessLevel,
          isExterior: placement.program.isExterior,
          tags: placement.program.tags,
        },
        neighbor: exteriorProximity === 'boundary'
          ? undefined
          : {
              id: 'corridor-network',
              roomType: 'corridor',
              zone: outsideTile?.zoneId ?? placement.zone,
              accessLevel: 1,
              isExterior: false,
              tags: ['circulation'],
            },
        exteriorProximity,
      })
      const isAirlockTile = classification.semantic === 'airlock' && (
        exteriorProximity === 'boundary' ||
        normalizeRoomType(placement.roomType) === 'airlock'
      )

      canvas.tiles[door.y][door.x] = {
        ...tile,
        type: isAirlockTile ? TileType.AIRLOCK : TileType.DOOR,
        roomId: placement.roomId,
        metadata: {
          ...(tile.metadata ?? {}),
          doorSemantic: classification.semantic,
          doorAccess: classification.access,
        },
      }
    }
  }
}

function classifyExteriorProximity(
  canvas: GridCanvas,
  bounds: Rect,
  outsideDoor: Point
): ExteriorProximity {
  const outsideTile = getTile(canvas, outsideDoor.x, outsideDoor.y)
  if (!outsideTile || outsideTile.type === TileType.VOID) return 'boundary'

  for (let x = bounds.x; x < bounds.x + bounds.width; x += 1) {
    if (isVoidOrOutOfBounds(canvas, x, bounds.y - 1)) return 'near-hull'
    if (isVoidOrOutOfBounds(canvas, x, bounds.y + bounds.height)) return 'near-hull'
  }
  for (let y = bounds.y; y < bounds.y + bounds.height; y += 1) {
    if (isVoidOrOutOfBounds(canvas, bounds.x - 1, y)) return 'near-hull'
    if (isVoidOrOutOfBounds(canvas, bounds.x + bounds.width, y)) return 'near-hull'
  }

  return 'interior'
}

function isVoidOrOutOfBounds(canvas: GridCanvas, x: number, y: number): boolean {
  const tile = getTile(canvas, x, y)
  return !tile || tile.type === TileType.VOID
}

function normalizeRoomType(roomType: string): string {
  return roomType.trim().toLowerCase().replace(/[\s_-]+/g, '')
}

function markJunctionTiles(canvas: GridCanvas): void {
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const tile = getTile(canvas, x, y)
      if (tile?.type === TileType.JUNCTION) {
        canvas.tiles[y][x] = { ...tile, type: TileType.CORRIDOR }
      }
    }
  }

  const candidates = new Set<string>()
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const tile = getTile(canvas, x, y)
      if (!tile || tile.type !== TileType.CORRIDOR) continue
      const degree = [
        getTile(canvas, x - 1, y),
        getTile(canvas, x + 1, y),
        getTile(canvas, x, y - 1),
        getTile(canvas, x, y + 1),
      ].filter(isCorridorLike).length
      const connectorIds = getTileConnectorIds(tile)
      if (connectorIds.length > 1 && degree >= 3) {
        candidates.add(`${x},${y}`)
      }
    }
  }

  for (const key of candidates) {
    const [x, y] = key.split(',').map(Number)
    if (candidates.has(`${x - 1},${y}`) || candidates.has(`${x},${y - 1}`)) {
      continue
    }
    const tile = getTile(canvas, x, y)
    if (tile) {
      canvas.tiles[y][x] = { ...tile, type: TileType.JUNCTION }
    }
  }
}

function isCorridorLike(tile: ReturnType<typeof getTile>): boolean {
  return !!tile && (tile.type === TileType.CORRIDOR || tile.type === TileType.JUNCTION)
}

function canPlaceRoom(canvas: GridCanvas, rect: Rect): boolean {
  for (let y = rect.y; y < rect.y + rect.height; y++) {
    for (let x = rect.x; x < rect.x + rect.width; x++) {
      const tile = getTile(canvas, x, y)
      if (!tile || tile.type !== TileType.HULL) return false
    }
  }
  return true
}

function rectsOverlapAny(rect: Rect, rects: Rect[], padding: number): boolean {
  return rects.some(other => (
    rect.x - padding < other.x + other.width &&
    rect.x + rect.width + padding > other.x &&
    rect.y - padding < other.y + other.height &&
    rect.y + rect.height + padding > other.y
  ))
}

function pointInsideRect(point: Point, rect: Rect): boolean {
  return point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height
}
