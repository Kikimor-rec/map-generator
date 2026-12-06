import { describe, expect, it } from 'vitest'
import { generateGridMap } from '../index'
import { evaluateGridCandidate } from '../candidateSelector'
import { createStrictTestProductionGenerationDependencies } from '../../../testing/productionGenerationDependencies'
import { acceptGeneratedMapV2 } from '../../../persistence/generatedMapV2Acceptance'
import { buildAcceptedGenerationPreview } from '../../../ui/panels/generationPanelModel'
import { parseEditorProjectJson, serializeEditorProject } from '../../../persistence/editorProjectPersistence'
import { parseGenerationWorkerRequest } from '../../../workers/generationProtocol'

const dependencies = createStrictTestProductionGenerationDependencies('2026-10-03T00:00:00.000Z')

describe('automatic multi-deck occupancy generation', () => {
  it('preserves the exact one-floor result and auto XS compatibility', () => {
    const options = { seed: 'single-floor-compatibility', archetype: 'ship' as const, subtype: 'explorer', sizeTier: 'xs' as const }
    const original = generateGridMap(options, dependencies)
    expect(original.success).toBe(true)
    expect(generateGridMap({ ...options, decks: 1 }, dependencies).map).toEqual(original.map)
    expect(generateGridMap({ ...options, decks: 'auto' }, dependencies).map).toEqual(original.map)
  })

  it.each([
    ['ship', 'explorer', 2], ['station', 'research', 3], ['outpost', 'research', 2],
  ] as const)('generates connected %s %s with %i floors and preserves every shaft on Open', (archetype, subtype, decks) => {
    const options = { seed: 'multi-deck-geometry', archetype, subtype, sizeTier: 'md' as const, decks }
    const result = generateGridMap(options, dependencies)
    expect(result.error).toBeUndefined()
    expect(result.success).toBe(true)
    expect(result.map!.decks).toHaveLength(decks)
    expect(generateGridMap(options, dependencies).map).toEqual(result.map)
    expect(evaluateGridCandidate({ index: 0, seed: options.seed, map: result.map, plannedRoomIds: result.plannedRoomIds }).hardIssues).toEqual([])
    const accepted = acceptGeneratedMapV2(result.map)
    expect(accepted.success).toBe(true)
    if (!accepted.success) return
    const document = buildAcceptedGenerationPreview(accepted.accepted).applyDocument
    expect(document.verticalConnections).toHaveLength(2)
    for (const shaft of document.verticalConnections!) {
      expect(shaft.stops).toHaveLength(decks)
      const rooms = shaft.stops.map(stop => document.decks.find(deck=>deck.id===stop.deckId)!.rooms.find(room=>room.id===stop.roomId)!)
      expect(rooms.every(room=>JSON.stringify(room.geometry)===JSON.stringify(rooms[0].geometry))).toBe(true)
      expect(rooms.every(room=>room.ports.length>0)).toBe(true)
    }
    const roomIds = document.decks.flatMap(deck=>deck.rooms.map(room=>room.id))
    expect(new Set(roomIds).size).toBe(roomIds.length)
    expect(document.decks.every(deck=>JSON.stringify(deck.facilityEnvelope.geometry)===JSON.stringify(document.decks[0].facilityEnvelope.geometry))).toBe(true)
    const opened = parseEditorProjectJson(JSON.stringify(result.map))
    expect(opened.ok).toBe(true)
    if (opened.ok) expect(opened.document).toEqual(document)
    const saved = parseEditorProjectJson(serializeEditorProject(document))
    expect(saved.ok).toBe(true)
    if (saved.ok) expect(saved.document).toEqual(document)
  }, 30000)

  it.each([0, 17, 1.5, 'two', null])('rejects invalid worker deck option %s', decks => {
    expect(()=>parseGenerationWorkerRequest({type:'GENERATE',requestId:'multi-deck',options:{decks}})).toThrow()
  })
  it('accepts the upper bound with complete 16-floor shafts and the facility room budget', () => {
    const result = generateGridMap({seed:'multi-deck-geometry',archetype:'station',subtype:'research',sizeTier:'xl',decks:16},dependencies)
    expect(result.error).toBeUndefined()
    expect(result.map!.decks).toHaveLength(16)
    expect(result.map!.decks.reduce((count,deck)=>count+deck.rooms.length,0)).toBeLessThanOrEqual(100)
    expect(evaluateGridCandidate({index:0,seed:'multi-deck-geometry',map:result.map,plannedRoomIds:result.plannedRoomIds}).hardIssues).toEqual([])
    const opened=parseEditorProjectJson(JSON.stringify(result.map))
    expect(opened.ok).toBe(true)
    if(opened.ok) expect(opened.document.verticalConnections!.map(connection=>connection.stops.length)).toEqual([16,16])
  },30000)
  it('accepts bounded fixed and automatic worker floor options', () => {
    for (const decks of [1, 16, 'auto']) expect(parseGenerationWorkerRequest({type:'GENERATE',requestId:'multi-deck',options:{decks}})).toEqual({type:'GENERATE',requestId:'multi-deck',options:{decks}})
  })
})
