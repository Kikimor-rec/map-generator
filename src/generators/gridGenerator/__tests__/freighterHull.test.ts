import { describe, expect, it } from 'vitest'
import { getFreighterHullLayout, type FreighterHullPlan } from '../../../domain/freighterHull'
import { closedHullPoint } from '../../../domain/editorHullGeometry'
import { generateMap } from '../../generator'
import { createStrictTestProductionGenerationDependencies } from '../../../testing/productionGenerationDependencies'
import { parseEditorProjectJson, serializeEditorProject } from '../../../persistence/editorProjectPersistence'
import { parseGenerationWorkerRequest } from '../../../workers/generationProtocol'

const dependencies = createStrictTestProductionGenerationDependencies('2026-12-06T00:00:00.000Z')

describe('modular freighter generation', () => {
  it('carries an explicit, bounded hull composition to the production worker', () => {
    const request = {
      type: 'GENERATE',
      requestId: 'freighter',
      options: { freighterHull: { cargoLength: 'compact', dockingSide: 'port' } },
    }
    expect(parseGenerationWorkerRequest(request)).toEqual(request)
    expect(() => parseGenerationWorkerRequest({ ...request, options: {
      freighterHull: { cargoLength: 'unbounded', dockingSide: 'port' },
    } })).toThrow(/freighterHull/)
  })

  it.each<FreighterHullPlan>([
    { cargoLength: 'compact', dockingSide: 'port' },
    { cargoLength: 'compact', dockingSide: 'starboard' },
    { cargoLength: 'extended', dockingSide: 'port' },
    { cargoLength: 'extended', dockingSide: 'starboard' },
  ])('preserves the hull and operational docking in $cargoLength / $dockingSide', freighterHull => {
    const result = generateMap({ seed: 'cargo-proof', freighterHull, qualityProfile: 'draft' }, dependencies)
    expect(result.success, JSON.stringify(result.issues)).toBe(true)
    expect(result.map!.meta.ttrpgMetrics).toMatchObject({
      connectedRoomPercent: 100, isolatedRooms: 0, facilityStructureStatus: 'pass', pressureStatus: 'pass',
    })
    expect(result.map!.meta.ttrpgMetrics!.alternateRoutePairPercent).toBeGreaterThan(0)
    const parsed = parseEditorProjectJson(JSON.stringify(result.map))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    const [deck] = parsed.document.decks
    const { sections, width, height } = getFreighterHullLayout(freighterHull)
    const actualCells: boolean[] = []
    const plannedCells: boolean[] = []
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        actualCells.push(closedHullPoint({ x: x * 1024 + 512, y: y * 1024 + 512 }, deck.facilityEnvelope.geometry))
        plannedCells.push(sections.some(section => x >= section.x && x < section.x + section.width &&
          y >= section.y && y < section.y + section.height))
      }
    }
    expect(actualCells).toEqual(plannedCells)
    expect(deck.rooms.map(room => room.name)).toEqual(expect.arrayContaining(['Dock Airlock', 'Cargo Bay', 'Engine Room', 'Bridge']))
    const airlock = deck.rooms.find(room => room.name === 'Dock Airlock')!
    const hatch = deck.doors.find(door => door.roomId === airlock.id && door.pressureRole === 'outer-hatch')
    expect(airlock.exterior).toBe(true)
    expect(hatch).toBeDefined()
    expect(deck.pressure?.interlockGroups).toHaveLength(1)
    expect(parseEditorProjectJson(serializeEditorProject(parsed.document))).toEqual(parsed)
  }, 30000)

  it('rejects a conflicting multideck request before producing any new map', () => {
    const result = generateMap({ seed: 'cargo-proof', decks: 2, freighterHull: {
      cargoLength: 'compact', dockingSide: 'port',
    } }, dependencies)
    expect(result).toMatchObject({ success: false })
    expect(result.map).toBeUndefined()
  })
})
