import { describe, expect, it } from 'vitest'

import { generateMap } from '../../generators'
import { acceptGeneratedMapV2 } from '../../persistence/generatedMapV2Acceptance'
import { createEditorStore } from '../../store/editorStore'
import { createStrictTestProductionGenerationDependencies } from '../../testing/productionGenerationDependencies'
import { normalizedDocumentHash, normalizedDocumentJson } from '../documentFingerprint'
import { getRoomPortPosition, type MapDocumentV2 } from '../mapDocumentV2'
import { projectEnvelopeAuthoredV3ToV2 } from '../mapDocumentProjection'

const CELL = 1024

function prototypeStation(): MapDocumentV2 {
  const generated = generateMap({
    seed: 'PROTOTYPE-STATION-20260927',
    archetype: 'station',
    subtype: 'trading',
    sizeTier: 'sm',
    styleProfile: 'utilitarian',
    loopiness: 0.5,
    danger: 0.3,
    qualityProfile: 'standard',
  }, createStrictTestProductionGenerationDependencies('2026-09-27T00:00:00.000Z'))
  if (!generated.success || !generated.map) throw new Error('Prototype station generation failed')
  expect(generated.map.meta.candidateSelection?.selectedSeed)
    .toBe('PROTOTYPE-STATION-20260927::0r3mikl')
  const accepted = acceptGeneratedMapV2(generated.map)
  if (!accepted.success) throw new Error(JSON.stringify(accepted.diagnostics))
  return projectEnvelopeAuthoredV3ToV2(accepted.accepted.document)
}

describe('generated room resize commands', () => {
  it('commits and round-trips a station room resize whose normalized port would be fractional', () => {
    const original = prototypeStation()
    const deck = original.decks[0]
    const room = deck.rooms.find(candidate => candidate.name === 'Engineering Bay')
    if (!room || room.geometry.kind !== 'rect') throw new Error('Engineering Bay is missing')
    expect(room.geometry).toEqual({
      kind: 'rect',
      x: 4 * CELL,
      y: 9 * CELL,
      width: 2 * CELL,
      height: 6 * CELL,
    })
    const routeId = 'route-0abf3186-0'
    const routeBefore = deck.routes.find(candidate => candidate.id === routeId)
    if (!routeBefore) throw new Error(`Route ${routeId} is missing`)
    const portId = routeBefore.startAnchor.kind === 'roomPort' && routeBefore.startAnchor.roomId === room.id
      ? routeBefore.startAnchor.portId
      : routeBefore.endAnchor.kind === 'roomPort' && routeBefore.endAnchor.roomId === room.id
        ? routeBefore.endAnchor.portId
        : undefined
    if (!portId) throw new Error(`Route ${routeId} is not attached to Engineering Bay`)
    const portBefore = room.ports.find(candidate => candidate.id === portId)
    if (!portBefore) throw new Error(`Port ${portId} is missing`)
    const doorBefore = portBefore.doorId
      ? deck.doors.find(candidate => candidate.id === portBefore.doorId)
      : undefined
    const beforeJson = normalizedDocumentJson(original)
    const beforeHash = normalizedDocumentHash(original)
    const store = createEditorStore()
    store.getState().bootstrapDocument(original)

    const result = store.getState().executeTransaction({
      commands: [{
        type: 'ResizeRoom',
        deckId: deck.id,
        roomId: room.id,
        geometry: { ...room.geometry, height: 5 * CELL },
      }],
    })

    expect(result.status).toBe('ready')
    if (result.status !== 'ready') throw new Error(result.message)
    const committed = store.getState().document!
    const committedDeck = committed.decks[0]
    const committedRoom = committedDeck.rooms.find(candidate => candidate.id === room.id)!
    if (committedRoom.geometry.kind !== 'rect') throw new Error('Engineering Bay became non-rectangular')
    const committedPort = committedRoom.ports.find(candidate => candidate.id === portId)!
    const anchor = getRoomPortPosition(committedRoom.geometry, committedPort)
    expect(committedPort.offset).toBe(0.7)
    expect(anchor).toEqual({ x: 6 * CELL, y: 12.5 * CELL })
    expect(Number.isSafeInteger(anchor.x) && Number.isSafeInteger(anchor.y)).toBe(true)
    expect(committedPort.routeIds).toEqual(portBefore.routeIds)
    expect(committedPort.doorId).toBe(portBefore.doorId)
    if (doorBefore) {
      expect(committedDeck.doors.find(candidate => candidate.id === doorBefore.id)).toEqual(doorBefore)
    }
    const routeAfter = committedDeck.routes.find(candidate => candidate.id === routeId)!
    const attachedAtStart = routeAfter.startAnchor.kind === 'roomPort'
      && routeAfter.startAnchor.roomId === room.id
    expect(routeAfter.path.points[attachedAtStart ? 0 : routeAfter.path.points.length - 1].position)
      .toEqual(anchor)
    expect(store.getState().history).toHaveLength(1)
    const afterJson = normalizedDocumentJson(committed)
    const afterHash = normalizedDocumentHash(committed)

    expect(store.getState().undo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(beforeJson)
    expect(normalizedDocumentHash(store.getState().document!)).toBe(beforeHash)
    expect(store.getState().redo()).toBe(true)
    expect(normalizedDocumentJson(store.getState().document!)).toBe(afterJson)
    expect(normalizedDocumentHash(store.getState().document!)).toBe(afterHash)
  })
})
