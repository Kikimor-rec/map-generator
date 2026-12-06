import { describe, expect, it } from 'vitest'
import { generateGridMap } from '../index'
import { createStrictTestProductionGenerationDependencies } from '../../../testing/productionGenerationDependencies'
import { generateRoomProgram } from '../../roomProgram'
import { TileType } from '../types'
import { findExteriorHatchFace } from '../pressureTopology'
import { generateMap } from '../../generator'

const dependencies = createStrictTestProductionGenerationDependencies('2026-09-27T00:00:00.000Z')

describe('program-sized hulls', () => {
  it.each([
    ['ship', 'explorer', 'PROTOTYPE-SHIP-20260927::1f7d9ww', 450],
    ['station', 'trading', 'PROTOTYPE-STATION-20260927::0qjnb6n', 550],
  ] as const)('compacts a sparse %s while keeping every programmed room', (archetype, subtype, seed, maxHullArea) => {
    const options = { seed, archetype, subtype, sizeTier: 'sm' as const, loopiness: 0.5, danger: 0.3 }
    const result = generateGridMap(options, dependencies)
    expect(result.success, result.error).toBe(true)
    const program = generateRoomProgram({ request: { ...options, styleProfile: 'utilitarian' } })
    expect(result.placements!.map(room => room.roomId).sort()).toEqual(program.rooms.map(room => room.id).sort())
    const hullArea = result.canvas!.tiles.flat().filter(tile => tile.type !== TileType.VOID).length
    const roomArea = result.placements!.reduce((sum, room) => sum + room.tiles.length, 0)
    expect(hullArea).toBeLessThan(maxHullArea)
    expect(roomArea / hullArea).toBeGreaterThan(0.22)
    expect(result.map!.meta.ttrpgMetrics).toMatchObject({ connectedRoomPercent: 100, isolatedRooms: 0, facilityStructureStatus: 'pass', pressureStatus: 'pass' })
  })
})

// A boundary preference alone allowed the third airlock to land inland and
// caused both Standard candidates to fail strict V2 pressure acceptance.
it('keeps all exterior airlocks on the perimeter of the large research outpost', () => {
  const result = generateMap({
    seed: 'PROTOTYPE-OUTPOST-20260927', archetype: 'outpost', subtype: 'research',
    sizeTier: 'lg', qualityProfile: 'standard', loopiness: 0.5, danger: 0.3,
  }, dependencies)
  expect(result.success, JSON.stringify(result.issues)).toBe(true)
  const generated = generateGridMap({
    seed: result.map!.meta.seed, archetype: 'outpost', subtype: 'research',
    sizeTier: 'lg', loopiness: 0.5, danger: 0.3,
  }, dependencies)
  expect(generated.success, generated.error).toBe(true)
  const program = generateRoomProgram({ request: { ...generated.map!.meta, archetype: 'outpost', subtype: 'research', sizeTier: 'lg', styleProfile: 'utilitarian', loopiness: 0.5, danger: 0.3 } })
  const exterior = generated.placements!.filter(room => room.program.isExterior)
  expect(exterior.map(room => room.roomId).sort()).toEqual(program.rooms.filter(room => room.isExterior).map(room => room.id).sort())
  for (const room of exterior) expect(findExteriorHatchFace(generated.canvas!, room), room.roomId).toBeDefined()
})

it('retains alternate routes when the compact medium ship would become a tree', () => {
  const result = generateGridMap({
    seed: 'PROTOTYPE-SHIP-20260927::1frchau', archetype: 'ship', subtype: 'explorer',
    sizeTier: 'md', loopiness: 0.5, danger: 0.3,
  }, dependencies)
  expect(result.success, result.error).toBe(true)
  expect(result.map!.meta.ttrpgMetrics!.alternateRoutePairPercent).toBeGreaterThan(0)
})
