import type { getStationHullLayout, StationHullPlan, StationSectionKind } from '../../domain/stationHull'
import type { ProgrammedRoom, SeededRNG } from '../types'
import type { Point, Rect } from './types'

type Layout = ReturnType<typeof getStationHullLayout>
interface StationRoomBay { room: ProgrammedRoom; rect: Rect; doors: readonly [Point, ...Point[]] }

const SPECIALTY: Record<StationHullPlan['subtype'], readonly { type: string; label: string }[]> = {
  trading: [{ type: 'market', label: 'Trade Concourse' }],
  research: [{ type: 'scienceLab', label: 'Research Lab' }],
  military: [{ type: 'securityStation', label: 'Security Control' }, { type: 'weaponBay', label: 'Weapons Bay' }],
  mining: [{ type: 'refinery', label: 'Ore Refinery' }],
  manufacturing: [{ type: 'factory', label: 'Fabrication Bay' }],
  civilian: [{ type: 'commonArea', label: 'Civic Concourse' }],
  habitat: [{ type: 'medbay', label: 'Habitat Medical' }],
}

function makeBay(roomType: string, label: string, zone: StationSectionKind, rect: Rect,
  door: Point, ...otherDoors: Point[]): StationRoomBay {
  const critical = roomType === 'bridge' || roomType === 'reactor' || roomType === 'lifeSupport'
  return {
    room: {
      id: 'station-' + roomType, roomType, label, zone, importance: critical ? 'primary' : 'secondary',
      accessLevel: critical ? 2 : 1, estimatedTiles: rect.width * rect.height,
      estimatedWidth: rect.width, estimatedHeight: rect.height, tags: ['station', zone],
      adjacencyPreferences: [], forbiddenAdjacencies: [], isExterior: roomType === 'airlock',
    },
    rect, doors: [door, ...otherDoors],
  }
}

export function planStationOccupancy(layout: Layout, plan: StationHullPlan, rng: SeededRNG) {
  const section = (kind: StationSectionKind) => layout.sections.find(value => value.kind === kind)!
  const { centerX: cx, centerY: cy } = layout
  const hub = section('hub'), dock = section('docking'), power = section('power')
  const living = section('living'), specialty = section('specialty')
  const left = hub.x + 2, right = hub.x + hub.width - 3
  const top = hub.y + 2, bottom = hub.y + hub.height - 3
  const port = plan.dockingSide === 'port'
  const airlockX = port ? dock.x : dock.x + dock.width - 4
  const airlockDoorX = port ? airlockX + 3 : airlockX
  const profiled = plan.contour === 'profiled'
  const specialtyRoomWidth = rng.randomInt(7, 8) + (profiled && specialty.width >= 19 ? 4 : 0)
  const specialtyRoomX = port ? specialty.x + 1 : specialty.x + specialty.width - specialtyRoomWidth - 1
  const dockRoomWidth = profiled && dock.width >= 18 ? 10 : 6
  const dockRoomX = port ? dock.x + 5 : dock.x + dock.width - dockRoomWidth - 5
  const quartersWidth = profiled && living.width >= 21 ? 9 : 5
  const cross = (id: string, a: number, b: number, y: number) => ({
    id, rect: { x: Math.min(a, b), y, width: Math.abs(a - b) + 1, height: 1 },
  })
  const spine = (id: string, x: number, y: number, end: number) => ({
    id, rect: { x, y, width: 1, height: end - y + 1 },
  })
  const runs = [
    cross('hub-ring-north', left, right, top),
    cross('hub-ring-south', left, right, bottom),
    spine('hub-ring-west', left, top, bottom),
    spine('hub-ring-east', right, top, bottom),
    cross('dock-spoke', port ? left : right, airlockDoorX + (port ? 1 : -1), cy),
    cross('specialty-spoke', port ? right : left, specialtyRoomX + 3, cy),
    spine('living-spoke', cx, living.y + 2, top),
    spine('power-spoke', cx, bottom, power.y + 7),
    spine('reactor-service', cx - 5, bottom, power.y + 1),
  ]
  const rooms = [
    makeBay('bridge', 'Station Control', 'hub',
      { x: cx - 4, y: top + 1, width: 9, height: 3 }, { x: cx, y: top + 1 }),
    makeBay('airlock', 'Dock Airlock', 'docking',
      { x: airlockX, y: cy - 2, width: 4, height: 5 }, { x: airlockDoorX, y: cy }),
    makeBay('dockingBay', 'Dock Operations', 'docking',
      { x: dockRoomX, y: cy + 1, width: dockRoomWidth, height: 4 }, { x: dockRoomX + 2, y: cy + 1 }),
    makeBay('quarters', 'Living Quarters', 'living',
      { x: cx - 1 - quartersWidth, y: living.y + 1, width: quartersWidth, height: 7 }, { x: cx - 2, y: living.y + 4 }),
    makeBay('reactor', 'Reactor', 'power',
      { x: cx - 7, y: power.y + 2, width: 6, height: 6 },
      { x: cx - 5, y: power.y + 2 }, { x: cx - 2, y: power.y + 5 }),
    makeBay('lifeSupport', 'Life Support', 'power',
      { x: cx + 1, y: power.y + 2, width: 6, height: 6 }, { x: cx + 1, y: power.y + 5 }),
  ]
  for (const [index, room] of SPECIALTY[plan.subtype].entries()) {
    const y = index === 0 ? cy - 5 : cy + 1
    rooms.push(makeBay(room.type, room.label, 'specialty',
      { x: specialtyRoomX, y, width: specialtyRoomWidth, height: 5 },
      { x: specialtyRoomX + 3, y: index === 0 ? cy - 1 : y }))
  }
  return { runs, rooms }
}
