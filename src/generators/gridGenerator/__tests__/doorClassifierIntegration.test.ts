import { describe, expect, it } from 'vitest'
import { generateGridMap as generateGridMapProduction } from '../index'
import { createStrictTestProductionGenerationDependencies } from '../../../testing/productionGenerationDependencies'
import { acceptGeneratedMapV2 } from '../../../persistence/generatedMapV2Acceptance'
import { projectCanonicalDocumentForCanvas } from '../../../ui/canvas/canonicalCanvasProjection'
import { TileType, type GridCanvas, type RoomPlacement, type Tile } from '../types'
import type { DoorAccessMetadata, DoorSemantic } from '../doorClassifier'

const dependencies = createStrictTestProductionGenerationDependencies('2026-08-03T00:00:00.000Z')
const generateGridMap = (options: Parameters<typeof generateGridMapProduction>[0]) =>
  generateGridMapProduction(options, dependencies)
const projectGeneratedMap = (map: NonNullable<ReturnType<typeof generateGridMap>['map']>) => {
  const accepted = acceptGeneratedMapV2(map)
  if (!accepted.success) throw new Error(JSON.stringify(accepted.diagnostics))
  return projectCanonicalDocumentForCanvas(accepted.accepted.document).decks[0]
}

interface ClassifiedDoor {
  placement: RoomPlacement
  tile: Tile
  semantic: DoorSemantic
  access: DoorAccessMetadata
}

function collectClassifiedDoors(
  canvas: GridCanvas,
  placements: RoomPlacement[]
): ClassifiedDoor[] {
  return placements.flatMap(placement =>
    placement.doorPositions.map(position => {
      const tile = canvas.tiles[position.y][position.x]
      return {
        placement,
        tile,
        semantic: tile.metadata?.doorSemantic as DoorSemantic,
        access: tile.metadata?.doorAccess as DoorAccessMetadata,
      }
    })
  )
}

function generateFixtures() {
  return [
    generateGridMap({
      seed: 'door-semantics-ship',
      archetype: 'ship',
      subtype: 'freighter',
      sizeTier: 'lg',
    }),
    generateGridMap({
      seed: 'door-semantics-station',
      archetype: 'station',
      subtype: 'trading',
      sizeTier: 'lg',
    }),
    generateGridMap({
      seed: 'door-semantics-outpost',
      archetype: 'outpost',
      subtype: 'science',
      sizeTier: 'lg',
    }),
  ]
}

describe('active occupancy door semantics', () => {
  it('classifies every room-side port and leaves corridor trunk tiles unclassified', () => {
    for (const result of generateFixtures()) {
      expect(result.success, result.error).toBe(true)
      const classifiedDoors = collectClassifiedDoors(result.canvas!, result.placements!)

      expect(classifiedDoors.length).toBeGreaterThan(0)
      for (const door of classifiedDoors) {
        expect(['standard', 'bulkhead', 'secure', 'airlock']).toContain(door.semantic)
        expect(door.access).toMatchObject({
          version: 1,
          accessId: expect.stringContaining(`port-${door.placement.roomId}-`),
        })
        expect([TileType.DOOR, TileType.AIRLOCK]).toContain(door.tile.type)
      }

      for (const row of result.canvas!.tiles) {
        for (const tile of row) {
          if (
            tile.type === TileType.CORRIDOR ||
            tile.type === TileType.JUNCTION
          ) {
            expect(tile.metadata?.doorSemantic).toBeUndefined()
            expect(tile.metadata?.doorAccess).toBeUndefined()
          }
        }
      }
    }
  }, 15_000)

  it('produces airlock, secure, and bulkhead metadata in deterministic fixtures', () => {
    const classifiedDoors = generateFixtures().flatMap(result =>
      collectClassifiedDoors(result.canvas!, result.placements!)
    )
    const bySemantic = new Map(
      classifiedDoors.map(door => [door.semantic, door])
    )

    expect(bySemantic.get('airlock')?.tile.type).toBe(TileType.AIRLOCK)
    expect(bySemantic.get('airlock')?.access).toMatchObject({
      pressureBoundary: true,
      interlocked: true,
    })
    expect(bySemantic.get('secure')?.tile.type).toBe(TileType.DOOR)
    expect(bySemantic.get('secure')?.access).toMatchObject({
      lockedByDefault: true,
      checkpoint: true,
    })
    expect(bySemantic.get('bulkhead')?.tile.type).toBe(TileType.DOOR)
    expect(bySemantic.get('bulkhead')?.access).toMatchObject({
      pressureBoundary: true,
      interlocked: false,
    })
  })

  it('exports tile door semantics through each matching MapJSON V2 room port', () => {
    const result = generateGridMap({
      seed: 'door-port-export',
      archetype: 'station',
      subtype: 'trading',
      sizeTier: 'lg',
    })
    expect(result.success, result.error).toBe(true)

    const deck = result.map!.decks[0]
    const roomsById = new Map(deck.rooms.map(room => [room.id, room]))
    const doorsById = new Map(deck.doors.map(door => [door.id, door]))
    for (const placement of result.placements!) {
      const room = roomsById.get(placement.roomId)!
      for (let index = 0; index < placement.doorPositions.length; index += 1) {
        const position = placement.doorPositions[index]
        const semantic = result.canvas!.tiles[position.y][position.x]
          .metadata?.doorSemantic

        // Transport ports are sorted by wall/offset, independently of carving order.
        const port = room.ports.find(candidate => candidate.id === `port-${placement.roomId}-${index}`)
        expect(port).toBeDefined()
        expect(doorsById.get(port!.doorId!)?.semantic).toBe(semantic)
      }
    }
  })

  it('projects serialized doors, anchors, and route endpoints onto room walls', () => {
    const result = generateGridMap({
      seed: 'door-wall-projection',
      archetype: 'station',
      subtype: 'habitat',
      sizeTier: 'md',
    })
    expect(result.success, result.error).toBe(true)
    const deck = result.map!.decks[0]

    const portPosition = (room: typeof deck.rooms[number], port: typeof room.ports[number]) => {
      if (room.geometry.kind !== 'rect') throw new Error(`Expected rectangular room ${room.id}`)
      const { x, y, width, height } = room.geometry
      if (port.side === 'north') return { x: x + width * port.offset, y }
      if (port.side === 'east') return { x: x + width, y: y + height * port.offset }
      if (port.side === 'south') return { x: x + width * port.offset, y: y + height }
      return { x, y: y + height * port.offset }
    }
    for (const room of deck.rooms) {
      for (const port of room.ports) {
        const position = portPosition(room, port)
        expect(Number.isSafeInteger(position.x), `${room.id}/${port.id} x is not canonical`).toBe(true)
        expect(Number.isSafeInteger(position.y), `${room.id}/${port.id} y is not canonical`).toBe(true)
      }
    }

    for (const route of deck.routes) {
      for (const endpoint of [
        { anchor: route.startAnchor, point: route.path.points[0].position },
        { anchor: route.endAnchor, point: route.path.points[route.path.points.length - 1].position },
      ]) {
        if (endpoint.anchor?.kind !== 'roomPort') continue
        const room = deck.rooms.find(candidate => candidate.id === endpoint.anchor!.roomId)!
        const port = room.ports.find(candidate => candidate.id === endpoint.anchor!.portId)!
        expect(endpoint.point).toEqual(portPosition(room, port))
      }
    }
  })

  it('materializes grid port semantics as visible editor room doors without endpoint duplicates', () => {
    const result = generateGridMap({
      seed: 'door-editor-adapter',
      archetype: 'station',
      subtype: 'trading',
      sizeTier: 'lg',
    })
    expect(result.success, result.error).toBe(true)

    const editorData = projectGeneratedMap(result.map!)
    const editorRooms = new Map(editorData.rooms.map(room => [room.id, room]))
    const seenTypes = new Set<string>()

    const deck = result.map!.decks[0]
    const doorsById = new Map(deck.doors.map(door => [door.id, door]))
    for (const layoutRoom of deck.rooms) {
      const editorRoom = editorRooms.get(layoutRoom.id)!
      expect(editorRoom.doors).toHaveLength(layoutRoom.ports.length)

      for (const port of layoutRoom.ports) {
        const serializedDoor = doorsById.get(port.doorId!)!
        const editorDoor = editorRoom.doors.find(door => door.id === serializedDoor.id)
        expect(editorDoor, `missing editor door for ${port.id}`).toBeDefined()
        const expectedRotation =
          port.side === 'west' || port.side === 'east' ? 90 : 0
        expect(editorDoor!.rotation).toBe(expectedRotation)

        if (serializedDoor.semantic === 'airlock') {
          expect(editorDoor!.type).toBe('airlock')
          seenTypes.add('airlock')
        } else if (serializedDoor.semantic === 'secure') {
          expect(editorDoor!.type).toBe('secure')
          expect(editorDoor!.isLocked).toBe(true)
          seenTypes.add('secure')
        } else if (serializedDoor.semantic === 'bulkhead') {
          expect(editorDoor!.type).toBe('blast')
          seenTypes.add('bulkhead')
        }
      }
    }

    expect(seenTypes).toEqual(new Set(['airlock', 'secure', 'bulkhead']))
    const projectedDoorIds = editorData.rooms.flatMap(room => room.doors.map(door => door.id))
    expect(new Set(projectedDoorIds).size).toBe(projectedDoorIds.length)
  })
})
