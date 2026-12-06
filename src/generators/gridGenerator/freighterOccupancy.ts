import type { FreighterSectionKind, getFreighterHullLayout } from '../../domain/freighterHull'
import type { ProgrammedRoom, SeededRNG } from '../types'
import type { Point, Rect } from './types'
import type { ShipHullPlan } from '../../domain/shipHull'

const PAYLOAD = {
  military: { type: 'weaponBay', label: 'Weapons Bay' },
  freighter: { type: 'cargoBay', label: 'Cargo Bay' },
  explorer: { type: 'scienceLab', label: 'Research Lab' },
  passenger: { type: 'commonArea', label: 'Passenger Lounge' },
  mining: { type: 'refinery', label: 'Ore Refinery' },
  carrier: { type: 'hangar', label: 'Flight Hangar' },
  colonizer: { type: 'cryoBay', label: 'Cryo Bay' },
} as const

type Layout = ReturnType<typeof getFreighterHullLayout>
interface FreighterRoomBay { room: ProgrammedRoom; rect: Rect; doors: readonly [Point, ...Point[]] }

function makeBay(roomType: string, label: string, zone: FreighterSectionKind, rect: Rect, door: Point, ...otherDoors: Point[]): FreighterRoomBay {
  const critical = roomType === 'bridge' || roomType === 'engineRoom' || roomType === 'reactor'
  return {
    room: {
      id: 'freighter-' + label.toLowerCase().replace(/ /g, '-'),
      roomType, label, zone, importance: critical ? 'primary' : 'secondary',
      accessLevel: critical ? 2 : 1,
      estimatedTiles: rect.width * rect.height,
      estimatedWidth: rect.width,
      estimatedHeight: rect.height,
      tags: ['freighter', zone],
      adjacencyPreferences: [],
      forbiddenAdjacencies: [],
      isExterior: roomType === 'airlock',
    },
    rect, doors: [door, ...otherDoors],
  }
}

/** Reserve freight access before the crew spine and keep a service bypass on the opposite side. */
export function planFreighterOccupancy({ sections, spineX }: Layout, rng: SeededRNG, shipHull?: ShipHullPlan) {
  const section = (kind: FreighterSectionKind) => sections.find(value => value.kind === kind)!
  const command = section('command')
  const crew = section('crew')
  const cargo = section('cargo')
  const engineering = section('engineering')
  const docking = section('docking')
  const port = docking.x < spineX
  const dockingY = docking.y + docking.height / 2
  const dockingDoorX = port ? docking.x + docking.width - 2 : docking.x + 1
  const freightEndX = dockingDoorX + (port ? 1 : -1)
  const serviceX = spineX + (port ? 8 : -8)
  const serviceStartY = cargo.y + 12
  const serviceEndY = engineering.y + 10
  const mainEndY = engineering.y + engineering.height - 2
  const lateral = (a: number, b: number, y: number): Rect =>
    ({ x: Math.min(a, b), y, width: Math.abs(a - b) + 1, height: 1 })
  const runs = [
    { id: 'main-spine', rect: { x: spineX, y: command.y + 1, width: 1, height: mainEndY - command.y } },
    { id: 'freight-access', rect: lateral(spineX, freightEndX, dockingY) },
    { id: 'service-forward', rect: lateral(spineX, serviceX, serviceStartY) },
    { id: 'service-bypass', rect: { x: serviceX, y: serviceStartY, width: 1, height: serviceEndY - serviceStartY + 1 } },
    { id: 'service-aft', rect: lateral(spineX, serviceX, serviceEndY) },
  ]

  const profiled = shipHull?.contour === 'profiled'
  const freightWidth = rng.randomInt(8, 9) + Math.min(cargo.width - 25, profiled ? 5 : 2)
  const cargoX = port ? cargo.x + 1 : cargo.x + cargo.width - 1 - freightWidth
  const cargoDoorX = cargoX + Math.floor(freightWidth / 2)
  const engineX = port ? spineX + 2 : spineX - 7
  const reactorX = port ? spineX - 8 : spineX + 1
  const payload = PAYLOAD[shipHull?.subtype ?? 'freighter']
  const rooms = [
    makeBay('bridge', 'Bridge', 'command',
      { x: command.x + 1, y: command.y + (profiled ? 2 : 1), width: spineX - command.x - 2, height: 5 }, { x: spineX - 2, y: command.y + 3 }),
    makeBay('comms', 'Comms', 'command',
      { x: spineX + 2, y: command.y + 2, width: 4, height: 5 }, { x: spineX + 2, y: command.y + 5 }),
    makeBay(shipHull ? 'quarters' : 'crewQuarters', 'Crew Quarters', 'crew',
      { x: profiled ? spineX - 8 : crew.x + 1, y: crew.y + 1, width: 7, height: 6 }, { x: spineX - 2, y: crew.y + 3 }),
    makeBay('messhall', 'Mess Hall', 'crew',
      { x: spineX + 2, y: crew.y + 2, width: 7, height: 6 }, { x: spineX + 2, y: crew.y + 5 }),
    makeBay('airlock', 'Dock Airlock', 'docking',
      { x: port ? docking.x : docking.x + 1, y: dockingY - 2, width: docking.width - 1, height: 5 }, { x: dockingDoorX, y: dockingY }),
    makeBay(payload.type, payload.label, 'cargo',
      { x: cargoX, y: cargo.y + 1, width: freightWidth, height: dockingY - cargo.y - 2 },
      { x: cargoDoorX, y: dockingY - 2 }, { x: port ? cargoX + freightWidth - 1 : cargoX, y: cargo.y + 3 }),
    makeBay('engineRoom', 'Engine Room', 'engineering',
      { x: engineX, y: engineering.y + 3, width: 6, height: 6 },
      { x: port ? engineX : engineX + 5, y: engineering.y + 5 },
      { x: port ? engineX + 5 : engineX, y: engineering.y + 6 }),
    makeBay('reactor', 'Reactor', 'engineering',
      { x: reactorX, y: engineering.y + 4, width: 8, height: 6 },
      { x: port ? reactorX + 7 : reactorX, y: engineering.y + 7 }),
  ]

  if (cargo.height > 16) {
    rooms.push(makeBay('storage', 'Reserve Cargo', 'cargo',
      { x: port ? spineX - 10 : spineX + 2, y: cargo.y + 13, width: 9, height: cargo.height - 14 },
      { x: port ? spineX - 2 : spineX + 2, y: cargo.y + 15 },
    ))
  }
  if (shipHull) {
    rooms.push(makeBay('lifeSupport', 'Life Support', 'engineering',
      { x: port ? spineX - 7 : spineX + 2, y: engineering.y + 1, width: 6, height: 3 },
      { x: port ? spineX - 2 : spineX + 2, y: engineering.y + 2 }))
    if (shipHull.subtype === 'military') rooms.push(makeBay('securityStation', 'Security Control', 'crew',
      { x: spineX - 7, y: crew.y + 7, width: 6, height: 3 }, { x: spineX - 2, y: crew.y + 8 }))
  }
  return { runs, rooms }
}
