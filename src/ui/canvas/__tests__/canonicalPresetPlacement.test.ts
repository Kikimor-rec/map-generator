import { describe, expect, it } from 'vitest'
import { builtinEditorPresets } from '../../../domain/builtinEditorPresets'
import { resolvePresetPlacement, type CanonicalPresetPlacementSession } from '../canonicalPresetPlacement'

describe('canonical preset placement resolution', () => {
  it('uses a nearby compatible port, while Alt keeps ordinary grid placement', () => {
    const preset = builtinEditorPresets().find(value => value.schemaVersion === 2)!
    const source = preset.document.decks.find(deck => deck.id === preset.anchorDeckId)!
    const sourceRoom = source.rooms[0], sourcePort = sourceRoom.ports[0]
    const target = {
      ...source,
      id: 'target-deck',
      rooms: [{ ...sourceRoom, id: 'target-room', ports: [{ ...sourcePort, id: 'target-port', side: 'west' as const, doorId: undefined, routeIds: [] }] }],
      routes: [], doors: [],
    }
    const session: CanonicalPresetPlacementSession = {
      preset, document: preset.document, deckId: target.id, idPrefix: 'placement-prefix', autoDocking: true,
    }

    const docked = resolvePresetPlacement(session, target, { x: -7168, y: 0 }, 64, false)
    expect(docked.docking).toMatchObject({ sourceRoomId: sourceRoom.id, sourcePortId: sourcePort.id, target: { kind: 'roomPort', roomId: 'target-room', portId: 'target-port' } })
    expect(docked.position).toEqual({ x: -7168, y: 0 })

    const free = resolvePresetPlacement(session, target, { x: -7168, y: 0 }, 64, true)
    expect(free).toEqual({ position: { x: -7168, y: 0 }, candidate: null })
  })
})
