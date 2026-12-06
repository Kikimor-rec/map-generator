import type { ProgrammedRoom } from '../types'
import { TileType, type GridCanvas } from './types'

/** Usable room area, including the minimum 2x2 footprint of tiny rooms. */
export function programmedFloorArea(rooms: readonly ProgrammedRoom[]): number {
  return rooms.reduce((area, room) => area + Math.max(4, room.estimatedTiles), 0)
}

/** Fit an envelope to its program; tier dimensions remain the upper bound. */
export function roomProgramCanvasSize(
  canvas: GridCanvas,
  rooms: readonly ProgrammedRoom[],
): { width: number; height: number } {
  const original = { width: canvas.width, height: canvas.height }
  // Outpost modules already define occupied capacity, rather than a solid hull.
  if (canvas.archetype === 'outpost' || rooms.length === 0) return original
  const hullArea = canvas.tiles.reduce((sum, row) => sum + row.filter(tile => tile.type !== TileType.VOID).length, 0)
  if (hullArea === 0) return original

  // Leave room for walls, circulation and subsequent edits. Room count protects
  // programs with many tiny rooms from being squeezed into an unusable envelope.
  const targetHullArea = Math.max(programmedFloorArea(rooms) / 0.35, rooms.length * 24)
  const margin = 4
  const minimum = canvas.archetype === 'ship'
    ? { width: 16, height: 32 }
    : { width: 24, height: 24 }
  const scale = Math.min(1, Math.max(
    Math.sqrt(targetHullArea / hullArea),
    (minimum.width - margin) / (canvas.width - margin),
    (minimum.height - margin) / (canvas.height - margin),
  ))
  const scaled = (dimension: number) => Math.min(dimension, 2 * Math.ceil((margin + (dimension - margin) * scale) / 2))
  return { width: scaled(canvas.width), height: scaled(canvas.height) }
}
