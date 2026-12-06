/**
 * Connectivity and corridor quality metrics for grid-generated maps.
 */

import type {
  DeckPressureTopology,
  GenerationRequest,
  LayoutConnector,
  Junction,
  TTRPGMetrics,
} from '../types'
import { TileType, type GridCanvas, type Point, type RoomPlacement, type Tile } from './types'
import { DIRECTIONS_4, getTile } from './canvas'
import {
  buildCorridorGraph,
  corridorNeighborCount,
  isCorridorLike,
  type CorridorGraph,
} from './corridorGraph'
import { validateMapAesthetics } from './aestheticValidator'
import { validateFacilityStructure } from './facilityValidator'
import { validateTTRPGPlayability } from './playabilityValidator'
import { validatePressureTopology } from './pressureValidator'

export interface ConnectivityAnalysis {
  reachableRoomIds: Set<string>
  isolatedRoomIds: string[]
  connectedRoomPercent: number
}

export function isConnectivityPassable(tile: Tile | undefined): boolean {
  return !!tile && (
    tile.type === TileType.FLOOR ||
    tile.type === TileType.DOOR ||
    tile.type === TileType.CORRIDOR ||
    tile.type === TileType.JUNCTION ||
    tile.type === TileType.AIRLOCK
  )
}

export function analyzeConnectivity(
  canvas: GridCanvas,
  placements: readonly RoomPlacement[]
): ConnectivityAnalysis {
  if (placements.length === 0) {
    return { reachableRoomIds: new Set(), isolatedRoomIds: [], connectedRoomPercent: 100 }
  }

  const startRoom = placements[0]
  const start = startRoom.doorPositions[0] ?? startRoom.tiles[0] ?? {
    x: startRoom.bounds.x,
    y: startRoom.bounds.y,
  }

  const queue: Point[] = [start]
  const visited = new Set<string>()
  const reachableRoomIds = new Set<string>()

  while (queue.length > 0) {
    const current = queue.shift()!
    const key = `${current.x},${current.y}`
    if (visited.has(key)) continue
    visited.add(key)

    const tile = getTile(canvas, current.x, current.y)
    if (!isConnectivityPassable(tile)) continue
    if (tile?.roomId) reachableRoomIds.add(tile.roomId)

    for (const dir of DIRECTIONS_4) {
      const next = { x: current.x + dir.x, y: current.y + dir.y }
      if (visited.has(`${next.x},${next.y}`)) continue
      if (isConnectivityPassable(getTile(canvas, next.x, next.y))) {
        queue.push(next)
      }
    }
  }

  const isolatedRoomIds = placements
    .map(p => p.roomId)
    .filter(roomId => !reachableRoomIds.has(roomId))

  return {
    reachableRoomIds,
    isolatedRoomIds,
    connectedRoomPercent: Math.round((reachableRoomIds.size / placements.length) * 100),
  }
}

export function calculateGridMetrics(
  canvas: GridCanvas,
  placements: readonly RoomPlacement[],
  connectors: readonly Pick<LayoutConnector, 'path'>[],
  junctions: readonly Junction[],
  corridorGraph?: CorridorGraph,
): Partial<TTRPGMetrics> {
  const connectivity = analyzeConnectivity(canvas, placements)
  const graph = corridorGraph ?? buildCorridorGraph(canvas)

  const corridorNodes = graph.nodes.filter(node => node.degree > 0)
  const deadEnds = corridorNodes.filter(node => node.degree === 1).length
  const deadEndRatio = corridorNodes.length > 0 ? deadEnds / corridorNodes.length : 0
  const loopCount = Math.max(0, graph.edges.length - graph.nodes.length + 1)
  const maxJunctionDegree = graph.nodes.reduce((max, node) => Math.max(max, node.degree), 0)

  return {
    totalConnectors: connectors.length,
    connectedRoomPercent: connectivity.connectedRoomPercent,
    isolatedRooms: connectivity.isolatedRoomIds.length,
    loopCount,
    deadEndRatio: Number(deadEndRatio.toFixed(2)),
    junctionCount: junctions.length,
    maxJunctionDegree,
    averageCorridorTurns: Number(averageTurns(connectors).toFixed(2)),
    criticalReachability: criticalReachability(connectivity.reachableRoomIds, placements),
  }
}

export function calculateGridMaterializationMetrics(
  canvas: GridCanvas,
  placements: readonly RoomPlacement[],
  graph: CorridorGraph,
  pressureTopology: DeckPressureTopology,
  request: Readonly<GenerationRequest>,
  entryRoomIds?:readonly string[],
): TTRPGMetrics {
  const connectors = graph.edges.map(edge => ({ path: edge.path }))
  const gridMetrics = calculateGridMetrics(
    canvas,
    placements,
    connectors,
    graph.junctions,
    graph,
  )
  const playability = validateTTRPGPlayability(canvas, placements as RoomPlacement[], {
    requestedLoopiness: request.loopiness ?? 0.5,
    ...(entryRoomIds?{entryRoomIds:[...entryRoomIds]}:{}),
  })
  const aesthetics = validateMapAesthetics(canvas, placements as RoomPlacement[])
  const facility = validateFacilityStructure(canvas)
  const pressure = validatePressureTopology(
    canvas,
    placements as RoomPlacement[],
    pressureTopology,
  )

  return {
    totalRooms: placements.length,
    totalConnectors: connectors.length,
    estimatedCombatEncounters: Math.floor(placements.length / 6),
    estimatedExplorationMinutes: placements.length * 4,
    keyLocations: placements.filter(room => room.program.importance === 'primary').length,
    hiddenAreas: placements.filter(room => room.program.accessLevel >= 3).length,
    ...gridMetrics,
    playabilityStatus: playability.status,
    connectedRoomPercent: playability.metrics.connectedRoomPercent,
    isolatedRooms: playability.metrics.isolatedRoomCount,
    deadEndRatio: playability.metrics.corridorDeadEndRatio,
    corridorDeadEndCount: playability.metrics.corridorDeadEndCount,
    junctionCount: playability.metrics.junctionCount,
    maxJunctionDegree: playability.metrics.maxJunctionDegree,
    criticalReachability: playability.metrics.criticalRoomReachabilityPercent,
    reachableRoomPairPercent: playability.metrics.reachableRoomPairPercent,
    alternateRoutePairPercent: playability.metrics.alternateRoutePairPercent,
    alternateRoutePairCandidateCount: playability.metrics.alternateRoutePairCandidateCount,
    entryBasis: playability.entryBasis,
    circulationCycleRank: playability.metrics.circulationCycleRank,
    averageRoomRouteDistance: playability.metrics.averageRoomRouteDistance,
    longestRoomRouteDistance: playability.metrics.longestRoomRoute?.distance ?? null,
    criticalRoomPairPathDistance: playability.metrics.criticalRoomPairPath?.distance ?? null,
    averageEntryToCriticalDistance: playability.metrics.averageEntryToCriticalDistance,
    zoneTransitionCount: playability.metrics.zoneTransitionCount,
    playabilityViolationCodes: playability.violations.map(issue => issue.code),
    throughRoomCount: placements.filter(room => room.circulationRole === 'through').length,
    circulationHubRoomCount: placements.filter(room => room.circulationRole === 'hub').length,
    aestheticStatus: aesthetics.status,
    aestheticViolationCodes: aesthetics.violations.map(issue => issue.code),
    hullUtilizationPercent: aesthetics.metrics.hullUtilizationPercent,
    corridorTurnRatio: aesthetics.metrics.corridorTurnRatio,
    clusteredJunctionPairs: aesthetics.metrics.clusteredJunctionPairCount,
    ambiguousDoorCount: aesthetics.metrics.ambiguousDoorCount,
    doorMetadataMismatchCount: aesthetics.metrics.doorMetadataMismatchCount,
    facilityStructureStatus: facility.status,
    facilityStructureViolationCodes: facility.violations.map(issue => issue.code),
    hullComponentCount: facility.metrics.hullComponentCount,
    structuralVoidCount: facility.metrics.structuralVoidCount,
    structuralVoidCollisionCount: facility.metrics.structuralVoidCollisionCount,
    hullAspectRatio: facility.metrics.hullAspectRatio,
    hullSymmetryPercent: facility.metrics.hullSymmetryPercent,
    silhouetteFitScore: facility.metrics.silhouetteFitScore,
    pressureStatus: pressure.status,
    pressureViolationCodes: pressure.violations.map(issue => issue.code),
    airlockRoomCount: pressure.metrics.airlockRoomCount,
    validAirlockRoomCount: pressure.metrics.validAirlockRoomCount,
    exteriorAirlockRoomCount: pressure.metrics.exteriorAirlockRoomCount,
    internalAirlockRoomCount: pressure.metrics.internalAirlockRoomCount,
    pressureBoundaryDoorCount: pressure.metrics.pressureBoundaryDoorCount,
    invalidPressureDoorCount: pressure.metrics.invalidPressureDoorCount,
    exteriorHatchCount: pressure.metrics.exteriorHatchCount,
    unresolvedExteriorHatchCount: pressure.metrics.unresolvedExteriorHatchCount,
    pressureCompartmentCount: pressure.metrics.pressureCompartmentCount,
    interlockGroupCount: pressure.metrics.interlockGroupCount,
    invalidInterlockGroupCount: pressure.metrics.invalidInterlockGroupCount,
  }
}

export function countCorridorDeadEnds(canvas: GridCanvas): number {
  let count = 0
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      if (isCorridorLike(getTile(canvas, x, y)) && corridorNeighborCount(canvas, { x, y }) === 1) {
        count++
      }
    }
  }
  return count
}

function averageTurns(connectors: readonly Pick<LayoutConnector, 'path'>[]): number {
  if (connectors.length === 0) return 0
  const turns = connectors.map(connector => {
    let count = 0
    for (let i = 2; i < connector.path.length; i++) {
      const a = connector.path[i - 2]
      const b = connector.path[i - 1]
      const c = connector.path[i]
      const dx1 = Math.sign(b.x - a.x)
      const dy1 = Math.sign(b.y - a.y)
      const dx2 = Math.sign(c.x - b.x)
      const dy2 = Math.sign(c.y - b.y)
      if (dx1 !== dx2 || dy1 !== dy2) count++
    }
    return count
  })
  return turns.reduce((sum, value) => sum + value, 0) / connectors.length
}

function criticalReachability(
  reachableRoomIds: Set<string>,
  placements: readonly RoomPlacement[],
): number {
  const critical = placements.filter(p => p.program.importance === 'primary')
  if (critical.length === 0) return 100
  const reachable = critical.filter(p => reachableRoomIds.has(p.roomId)).length
  return Math.round((reachable / critical.length) * 100)
}
