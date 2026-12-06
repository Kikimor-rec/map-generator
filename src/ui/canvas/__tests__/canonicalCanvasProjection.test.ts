import { describe, expect, it } from 'vitest'

import { RoomType } from '../../../core/types'
import { createMapDocumentV2, prepareEditorTransaction } from '../../../domain'
import { createDirectRerouteFixture } from '../../../testing/canonicalRoutingFixtures'
import {
  CANONICAL_CANVAS_GRID_SIZE,
  projectCanonicalDocumentForCanvas,
} from '../canonicalCanvasProjection'

function document() {
  return createMapDocumentV2({
    id: 'document',
    archetype: 'ship',
    provenance: { source: 'test', sourceVersion: '1', subtype: 'explorer', stages: [] },
    decks: [{
      id: 'deck',
      name: 'Deck',
      level: 1,
      facilityEnvelope: {
        id: 'hull',
        archetype: 'ship',
        geometry: { polygons: [{ outer: [
          { x: 0, y: 0 }, { x: 4096, y: 0 }, { x: 4096, y: 2048 }, { x: 0, y: 2048 },
        ], holes: [] }] },
      },
      rooms: [{
        id: 'room',
        type: 'unknown-semantic-room',
        name: 'Room',
        geometry: { kind: 'rect', x: 1024, y: 0, width: 1024, height: 2048 },
        pressureCompartmentId: 'inside',
        ports: [{
          id: 'port', side: 'east', offset: 0.5, mode: 'fixed', routeIds: ['route'], doorId: 'door',
        }],
      }],
      doors: [{
        id: 'door', roomId: 'room', portId: 'port', semantic: 'pressure bulkhead',
        routeIds: ['route'], pressureBoundary: true, pressureRole: 'bulkhead',
        fromCompartmentId: 'inside', toCompartmentId: 'other', exterior: false,
      }],
      routes: [{
        id: 'route', kind: 'corridor', layerId: 'routes', width: 512, clearance: 0,
        startAnchor: { kind: 'door', roomId: 'room', doorId: 'door' },
        endAnchor: { kind: 'free', position: { x: 3072, y: 1024 } },
        path: {
          kind: 'orthogonal',
          points: [
            { id: 'start', position: { x: 2048, y: 1024 }, locked: false },
            { id: 'end', position: { x: 3072, y: 1024 }, locked: false },
          ],
          segmentIds: ['segment'],
        },
        linkedRouteIds: [],
      }],
      pressure: {
        version: 1,
        outsideCompartmentId: 'outside',
        externalEnvironment: 'vacuum',
        compartments: [
          { id: 'outside', label: 'Outside', kind: 'exterior', nominalState: 'vacuum', roomIds: [] },
          { id: 'inside', label: 'Inside', kind: 'pressurized', nominalState: 'pressurized', roomIds: ['room'] },
          { id: 'other', label: 'Other', kind: 'pressurized', nominalState: 'pressurized', roomIds: [] },
        ],
        exteriorHatchDoorIds: [],
        interlockGroups: [],
      },
      layers: [{
        id: 'routes', role: 'routes', name: 'Routes', visible: true, locked: false,
        opacity: 1, order: 0, elements: [{ kind: 'route', id: 'route' }],
      }],
    }],
  })
}

describe('canonical canvas projection', () => {
  it('projects fixed-point geometry and semantic fallbacks without sharing mutable data', () => {
    const canonical = document()
    const project = projectCanonicalDocumentForCanvas(canonical)
    const room = project.decks[0].rooms[0]
    const corridor = project.decks[0].corridors[0]

    expect(project.gridSize).toBe(CANONICAL_CANVAS_GRID_SIZE)
    expect(project.name).toBe('explorer')
    expect(room.type).toBe(RoomType.Generic)
    expect(room.isLocked).toBe(true)
    expect(project.layers.every(layer => layer.isLocked)).toBe(true)
    expect(room.metadata.canonicalType).toBe('unknown-semantic-room')
    expect(room.bounds).toEqual({ x: 40, y: 0, width: 40, height: 80 })
    expect(room.doors[0]).toMatchObject({
      id: 'door', type: 'blast', position: { x: 80, y: 40 }, boundarySide: 'right',
    })
    expect(corridor.segments).toEqual([{
      start: { x: 80, y: 40 }, end: { x: 120, y: 40 },
    }])
    expect(corridor.startAnchor).toEqual({
      kind: 'roomPort', roomId: 'room', portId: 'port', doorId: 'door',
      position: { x: 80, y: 40 },
    })
    expect(project.decks[0].pressure?.compartments.map(value => value.id)).toEqual([
      'outside', 'inside', 'other',
    ])

    project.decks[0].geometry!.facilityEnvelope.polygons[0].outer[0].x = 999
    expect(canonical.decks[0].facilityEnvelope.geometry.polygons[0].outer[0].x).toBe(0)
  })

  it('projects detached exact polygon footprints and their navigation bounds', () => {
    const base = document()
    const canonical = createMapDocumentV2({
      ...base,
      decks: [{
        ...base.decks[0], doors: [], routes: [],
        layers: base.decks[0].layers.map(layer=>({...layer,elements:layer.elements.filter(ref=>ref.kind==='room')})),
        rooms: [{
          ...base.decks[0].rooms[0], ports: [],
          geometry: {
            kind: 'polygon',
            geometry: { polygons: [{ outer: [
              { x: 0, y: 0 }, { x: 1024, y: 0 }, { x: 0, y: 1024 },
            ], holes: [] }] },
          },
        }],
      }],
    })

    const room=projectCanonicalDocumentForCanvas(canonical).decks[0].rooms[0]
    expect(room.bounds).toEqual({x:0,y:0,width:40,height:40})
    expect(room.footprint?.polygons[0].outer).toEqual([{x:0,y:0},{x:40,y:0},{x:0,y:40}])
    room.footprint!.polygons[0].outer[0].x=999
    const geometry=canonical.decks[0].rooms[0].geometry
    expect(geometry.kind==='polygon' && geometry.geometry.polygons[0].outer[0].x).toBe(0)
  })

  it('scales presentation dimensions and rejects invalid grid sizes', () => {
    const project = projectCanonicalDocumentForCanvas(document(), 80)
    expect(project.decks[0].rooms[0].doors[0].width).toBe(60)
    expect(project.decks[0].corridors[0].width).toBe(40)
    expect(() => projectCanonicalDocumentForCanvas(document(), 0)).toThrow(/grid size/)
    expect(() => projectCanonicalDocumentForCanvas(document(), Number.NaN)).toThrow(/grid size/)
  })

  it('projects rerouted preview segments and stable IDs exactly from the candidate', () => {
    const prepared = prepareEditorTransaction(createDirectRerouteFixture(), {
      commands: [{
        type: 'MoveRoom',
        deckId: 'deck-main',
        roomId: 'room-left',
        delta: { x: 0, y: 512 },
      }],
    })
    if (prepared.status !== 'ready') throw new Error(prepared.message)
    const candidateRoute = prepared.candidate.decks[0].routes.find(route => route.id === 'route-direct')!

    const projectedRoute = projectCanonicalDocumentForCanvas(prepared.candidate)
      .decks[0].corridors.find(route => route.id === 'route-direct')!

    expect(candidateRoute.path.points.length).toBeGreaterThan(2)
    expect(projectedRoute.segmentIds).toEqual(candidateRoute.path.segmentIds)
    expect(projectedRoute.segments).toEqual(candidateRoute.path.points.slice(1).map((point, index) => ({
      start: {
        x: candidateRoute.path.points[index].position.x / 25.6,
        y: candidateRoute.path.points[index].position.y / 25.6,
      },
      end: { x: point.position.x / 25.6, y: point.position.y / 25.6 },
    })))
  })
})
