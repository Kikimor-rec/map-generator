import { describe, expect, it } from 'vitest'

import auditOutpostFixture from '../../testing/fixtures/generated-editor/audit-outpost-20260927.mapjson-v2.json'
import prototypeStationFixture from '../../testing/fixtures/generated-editor/prototype-station-20260927.mapjson-v2.json'
import { acceptGeneratedMapV2 } from '../../persistence/generatedMapV2Acceptance'
import { projectEnvelopeAuthoredV3ToV2 } from '../mapDocumentProjection'
import {
  CANONICAL_ROUTE_LATTICE_UNITS,
  createCanonicalRoutingGeometryCache,
  rerouteCanonicalRoomRoutes,
} from '../canonicalRouteRouter'
import type { MapDocumentV2, Room } from '../mapDocumentV2'
import type { MapJSONV2 } from '../../generators/mapJsonV2'
import { prepareEditorTransaction } from '../editorCommands'

const U = CANONICAL_ROUTE_LATTICE_UNITS

function auditOutpost(): MapDocumentV2 {
  const map = auditOutpostFixture as MapJSONV2
  expect(map.meta.candidateSelection?.selectedSeed)
    .toBe('AUDIT-OUTPOST-20260927::1nku49a')
  const accepted = acceptGeneratedMapV2(map)
  if (!accepted.success) throw new Error(JSON.stringify(accepted.diagnostics))
  return projectEnvelopeAuthoredV3ToV2(accepted.accepted.document)
}

function prototypeStation(): MapDocumentV2 {
  const map = prototypeStationFixture as MapJSONV2
  expect(map.meta.candidateSelection?.selectedSeed)
    .toBe('PROTOTYPE-STATION-20260927::0q9npho')
  const accepted = acceptGeneratedMapV2(map)
  if (!accepted.success) throw new Error(JSON.stringify(accepted.diagnostics))
  return projectEnvelopeAuthoredV3ToV2(accepted.accepted.document)
}

function prototypeMedicalBay(document: MapDocumentV2): Room {
  const room = document.decks[0].rooms.find(candidate => candidate.name === 'Medical Bay')
  if (!room) throw new Error('PROTOTYPE station has no Medical Bay')
  return room
}

function topDockingBay(document: MapDocumentV2): Room {
  const rooms = document.decks[0].rooms
    .filter(room => room.type === 'dockingBay')
    .sort((left, right) => {
      const leftY = left.geometry.kind === 'rect' ? left.geometry.y : Number.MAX_SAFE_INTEGER
      const rightY = right.geometry.kind === 'rect' ? right.geometry.y : Number.MAX_SAFE_INTEGER
      return leftY - rightY || left.id.localeCompare(right.id)
    })
  if (!rooms[0]) throw new Error('AUDIT outpost has no Docking Bay')
  return rooms[0]
}

describe('generated canonical room rerouting', () => {
  it('reroutes the linked PROTOTYPE station network after Medical Bay grows by one cell', () => {
    const original = prototypeStation()
    const originalDeck = original.decks[0]
    const room = prototypeMedicalBay(original)
    expect(room.geometry).toMatchObject({
      kind: 'rect', x: 13 * 1024, y: 9 * 1024, width: 4 * 1024, height: 4 * 1024,
    })
    if (room.geometry.kind !== 'rect') throw new Error('Medical Bay must be rectangular')
    const resizedRoom: Room = {
      ...room,
      geometry: { ...room.geometry, height: 5 * 1024 },
    }
    const candidateDeck = {
      ...originalDeck,
      rooms: originalDeck.rooms.map(candidate =>
        candidate.id === room.id ? resizedRoom : candidate
      ),
    }
    const originalJson = JSON.stringify(original)
    const candidateJson = JSON.stringify(candidateDeck)

    const result = rerouteCanonicalRoomRoutes(
      original,
      candidateDeck,
      room.id,
      createCanonicalRoutingGeometryCache(),
    )

    expect(result.ok, result.ok ? undefined : result.message).toBe(true)
    if (!result.ok) throw new Error(result.message)
    expect(result.dirtyRouteIds).toContain('route-3377b9af-0')
    expect(result.deck.rooms.find(candidate => candidate.id === room.id)?.geometry)
      .toEqual(resizedRoom.geometry)
    expect(JSON.stringify(original)).toBe(originalJson)
    expect(JSON.stringify(candidateDeck)).toBe(candidateJson)
  })

  it('moves the linked PROTOTYPE Medical Bay and remaps reciprocal endpoint segment references', () => {
    const original = prototypeStation()
    const originalJson = JSON.stringify(original)
    const originalDeck = original.decks[0]
    const room = prototypeMedicalBay(original)
    const sourceBefore = originalDeck.routes.find(route => route.id === 'route-3377b9af-0')!
    const reciprocalBefore = originalDeck.routes.find(route => route.id === 'route-cc699a21-0')!
    expect(reciprocalBefore.startAnchor).toMatchObject({
      kind: 'corridorPoint',
      corridorId: sourceBefore.id,
      segmentId: 'route-3377b9af-0-segment-0',
      offset: 0,
    })

    const result = prepareEditorTransaction(original, {
      commands: [{
        type: 'MoveRoom',
        deckId: originalDeck.id,
        roomId: room.id,
        delta: { x: 0, y: 1024 },
      }],
    })

    expect(result.status, result.status === 'rejected' ? result.message : undefined).toBe('ready')
    if (result.status !== 'ready') throw new Error('Medical Bay move must be ready')
    const movedDeck = result.candidate.decks[0]
    const sourceAfter = movedDeck.routes.find(route => route.id === sourceBefore.id)!
    const reciprocalAfter = movedDeck.routes.find(route => route.id === reciprocalBefore.id)!
    expect(movedDeck.rooms.find(candidate => candidate.id === room.id)?.geometry)
      .toMatchObject({ kind: 'rect', x: 13 * 1024, y: 10 * 1024 })
    expect(sourceAfter.path.points.at(-1)?.position).toEqual({ x: 15872, y: 10240 })
    expect(sourceAfter.path.segmentIds).not.toEqual(sourceBefore.path.segmentIds)
    expect(reciprocalAfter.startAnchor).toMatchObject({
      kind: 'corridorPoint',
      corridorId: sourceAfter.id,
      segmentId: sourceAfter.path.segmentIds[0],
      offset: 0,
    })
    expect(reciprocalAfter.path).toEqual(reciprocalBefore.path)
    expect(JSON.stringify(original)).toBe(originalJson)
  })

  it('atomically rejects the AUDIT outpost Docking Bay width shrink when its corridor cannot fit', () => {
    const original = auditOutpost()
    const originalDeck = original.decks[0]
    const room = topDockingBay(original)
    expect(room.geometry).toMatchObject({ kind: 'rect', width: 4 * U, height: 4 * U })
    if (room.geometry.kind !== 'rect') throw new Error('Docking Bay must be rectangular')
    const resizedRoom: Room = {
      ...room,
      geometry: { ...room.geometry, width: 2 * U },
    }
    const candidateDeck = {
      ...originalDeck,
      rooms: originalDeck.rooms.map(candidate => candidate.id === room.id ? resizedRoom : candidate),
    }
    const originalJson = JSON.stringify(original)
    const candidateJson = JSON.stringify(candidateDeck)

    const result = rerouteCanonicalRoomRoutes(
      original,
      candidateDeck,
      room.id,
      createCanonicalRoutingGeometryCache(),
    )

    expect(result).toEqual({
      ok: false,
      code: 'route-no-path',
      message: 'No canonical path for route route-55668942-0: blocked-stub',
      context: {
        deckId: 'generated-deck-0-46feec15',
        routeId: 'route-55668942-0',
        span: {
          start: { x: 16896, y: 4608 },
          end: { x: 17664, y: 4096 },
        },
        reason: 'blocked-stub',
        blockerEntityIds: [],
        repairHints: ['cancel', 'move-room'],
      },
    })
    expect(JSON.stringify(original)).toBe(originalJson)
    expect(JSON.stringify(candidateDeck)).toBe(candidateJson)
  })

  it('reroutes the same AUDIT outpost after a neighboring one-cell height shrink', () => {
    const original = auditOutpost()
    const originalDeck = original.decks[0]
    const room = topDockingBay(original)
    if (room.geometry.kind !== 'rect') throw new Error('Docking Bay must be rectangular')
    const resizedRoom: Room = {
      ...room,
      geometry: { ...room.geometry, height: 2 * U },
    }
    const candidateDeck = {
      ...originalDeck,
      rooms: originalDeck.rooms.map(candidate => candidate.id === room.id ? resizedRoom : candidate),
    }

    const result = rerouteCanonicalRoomRoutes(
      original,
      candidateDeck,
      room.id,
      createCanonicalRoutingGeometryCache(),
    )

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(`${result.context.routeId}: ${result.context.reason}`)
    expect(result.dirtyRouteIds).toContain('route-55668942-0')
    expect(result.deck.rooms.find(candidate => candidate.id === room.id)?.geometry)
      .toEqual(resizedRoom.geometry)
    const route = result.deck.routes.find(candidate => candidate.id === 'route-55668942-0')
    expect(route?.path.points.at(-1)?.position).toEqual({ x: 17920, y: 3072 })
  })
})
