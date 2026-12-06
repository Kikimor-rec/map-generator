import type { IntPoint, Ring } from '../geometry/types'
import type { PolygonRoomGeometry, Room, RoomGeometry, RoomPort, WallSide } from './mapDocumentV2'

export interface PolygonWallBoundary {
  readonly polygonIndex: number
  readonly holeIndex?: number
  readonly edgeIndex: number
}
export const polygonWallKey = (boundary: PolygonWallBoundary) => `${boundary.polygonIndex}:${boundary.holeIndex ?? -1}:${boundary.edgeIndex}`
export interface RoomWall {
  readonly a: IntPoint
  readonly b: IntPoint
  readonly side: WallSide
  readonly boundary?: PolygonWallBoundary
}
const equal = (a: IntPoint, b: IntPoint) => a.x === b.x && a.y === b.y
const index = (n: number) => Number.isSafeInteger(n) && n >= 0

function boundaryRing(geometry: PolygonRoomGeometry, boundary: PolygonWallBoundary): Ring {
  if (!index(boundary.polygonIndex) || !index(boundary.edgeIndex) || boundary.holeIndex !== undefined && !index(boundary.holeIndex)) throw new TypeError('Invalid polygon wall indices')
  const polygon = geometry.geometry.polygons[boundary.polygonIndex]
  const ring = boundary.holeIndex === undefined ? polygon?.outer : polygon?.holes?.[boundary.holeIndex]
  if (!ring || !ring[boundary.edgeIndex]) throw new TypeError('Polygon wall does not exist')
  return ring
}
function ringArea(ring: Ring): bigint {
  return ring.reduce((sum,p,i) => { const q=ring[(i+1)%ring.length]; return sum+BigInt(p.x)*BigInt(q.y)-BigInt(q.x)*BigInt(p.y) },0n)
}
function wallFromRing(ring: Ring, boundary: PolygonWallBoundary, area = ringArea(ring)): RoomWall {
  const a = ring[boundary.edgeIndex], b = ring[(boundary.edgeIndex + 1) % ring.length]
  if (equal(a,b) || a.x !== b.x && a.y !== b.y) throw new TypeError('Doors and connections require a horizontal or vertical room wall')
  if (!area) throw new TypeError('Polygon wall ring must enclose an area')
  const sign = (area > 0n ? 1 : -1) * (boundary.holeIndex === undefined ? 1 : -1)
  const nx = Math.sign(b.y-a.y)*sign, ny = -Math.sign(b.x-a.x)*sign
  return { a,b,side: nx > 0 ? 'east' : nx < 0 ? 'west' : ny > 0 ? 'south' : 'north', boundary }
}
export function polygonRoomWall(geometry: PolygonRoomGeometry, boundary: PolygonWallBoundary): RoomWall {
  return wallFromRing(boundaryRing(geometry,boundary),boundary)
}
export function roomWalls(geometry: RoomGeometry): readonly RoomWall[] {
  if (geometry.kind === 'rect') {
    const { x,y,width,height } = geometry
    return [
      {a:{x,y},b:{x:x+width,y},side:'north'},
      {a:{x:x+width,y},b:{x:x+width,y:y+height},side:'east'},
      {a:{x,y:y+height},b:{x:x+width,y:y+height},side:'south'},
      {a:{x,y},b:{x,y:y+height},side:'west'},
    ]
  }
  return geometry.geometry.polygons.flatMap((polygon,polygonIndex) => [polygon.outer,...polygon.holes ?? []].flatMap((ring,ringIndex) => { const area=ringArea(ring); return ring.flatMap((a,edgeIndex) => {
    const b = ring[(edgeIndex+1)%ring.length]
    if (equal(a,b) || a.x !== b.x && a.y !== b.y) return []
    return [wallFromRing(ring,{polygonIndex,...ringIndex ? {holeIndex:ringIndex-1} : {},edgeIndex},area)]
  }) }))
}
export function roomPortWall(geometry: RoomGeometry, port: Pick<RoomPort,'side'|'boundary'>): RoomWall {
  if (geometry.kind === 'rect') {
    if (port.boundary !== undefined) throw new TypeError('Rectangular room ports cannot contain a polygon boundary')
    const wall = roomWalls(geometry).find(w => w.side === port.side)
    if (!wall) throw new TypeError('Invalid room wall side')
    return wall
  }
  if (!port.boundary) throw new TypeError('Polygon room ports require an explicit wall boundary')
  const wall = polygonRoomWall(geometry,port.boundary)
  if (wall.side !== port.side) throw new TypeError('Port side does not match its polygon wall outward normal')
  return wall
}
export function polygonPortPosition(geometry: PolygonRoomGeometry, port: Pick<RoomPort,'side'|'boundary'|'offset'>): IntPoint {
  const {a,b} = roomPortWall(geometry,port)
  if (!Number.isFinite(port.offset) || port.offset <= 0 || port.offset >= 1) throw new TypeError('Polygon port must lie inside its wall, away from corners')
  const coordinate = (start: number,end: number) => {
    const delta = BigInt(end)-BigInt(start)
    if (delta > BigInt(Number.MAX_SAFE_INTEGER) || delta < BigInt(Number.MIN_SAFE_INTEGER)) throw new RangeError('Polygon wall extent exceeds the safe integer range')
    const value = BigInt(start)+BigInt(Math.round(Number(delta)*port.offset))
    const result = Number(value)
    if (!Number.isSafeInteger(result)) throw new RangeError('Polygon port exceeds the safe integer range')
    return result
  }
  const point = {x:coordinate(a.x,b.x),y:coordinate(a.y,b.y)}
  if (equal(point,a) || equal(point,b)) throw new TypeError('Polygon port must remain away from corners')
  if ('doorId' in port && port.doorId !== undefined && Math.min(Math.abs(point.x-a.x)+Math.abs(point.y-a.y),Math.abs(point.x-b.x)+Math.abs(point.y-b.y)) < 384) throw new TypeError('The door opening must fit entirely on its room wall')
  return point
}
export function wallOffset(wall: RoomWall, point: IntPoint): number {
  return wall.a.x === wall.b.x ? (point.y-wall.a.y)/(wall.b.y-wall.a.y) : (point.x-wall.a.x)/(wall.b.x-wall.a.x)
}
export function supportsRoomPorts(room: Room): boolean {
  return room.geometry.kind === 'rect' || room.ports.every(port => port.boundary !== undefined)
}

/** Preserve a real wall position through splits; local deformations retain its fraction. */
export function remapRoomPorts(room: Room, next: PolygonRoomGeometry, oldPosition: (port: RoomPort) => IntPoint): readonly RoomPort[] {
  if (!supportsRoomPorts(room)) throw new TypeError('Legacy polygon ports need explicit wall placement before shaping')
  const walls = roomWalls(next)
  return room.ports.map(port => {
    const position = oldPosition(port)
    if (!Number.isSafeInteger(position.x) || !Number.isSafeInteger(position.y)) throw new TypeError('Preserve the exact door position: choose an integer wall coordinate before shaping')
    const oldWall = roomPortWall(room.geometry,port)
    let wall = walls.find(w => w.side === port.side && (w.a.x === w.b.x
      ? position.x === w.a.x && position.y > Math.min(w.a.y,w.b.y) && position.y < Math.max(w.a.y,w.b.y)
      : position.y === w.a.y && position.x > Math.min(w.a.x,w.b.x) && position.x < Math.max(w.a.x,w.b.x)))
    let offset = wall ? wallOffset(wall,position) : port.offset
    if (!wall) {
      const boundary = oldWall.boundary ?? {polygonIndex:0,edgeIndex:{north:0,east:1,south:2,west:3}[port.side]}
      const oldRing = room.geometry.kind === 'polygon' ? boundaryRing(room.geometry,boundary) : roomWalls(room.geometry).map(w => w.side === 'south' || w.side === 'west' ? w.b : w.a)
      const newRing = boundaryRing(next,boundary)
      const changed = oldRing.flatMap((p,i) => newRing[i] && !equal(p,newRing[i]) ? [i] : [])
      if (oldRing.length === newRing.length && changed.length > 0 && changed.length <= 2 && (changed.length === 1 || (changed[0]+1)%oldRing.length === changed[1] || (changed[1]+1)%oldRing.length === changed[0])) {
        const candidate = polygonRoomWall(next,boundary)
        if (candidate.side === port.side) wall = candidate
        if (room.geometry.kind === 'rect' && (port.side === 'south' || port.side === 'west')) offset = 1-port.offset
      }
    }
    if (!wall) throw new TypeError('Keep the wall carrying this door or connection. Move or remove its connection first.')
    const mapped = {...port,side:wall.side,offset,boundary:wall.boundary!}
    polygonPortPosition(next,mapped)
    return mapped
  })
}
