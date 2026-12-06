import type { RoomGeometry, MapDeck, StableId } from './mapDocumentV2'
import type { IntPoint, MultiPolygon } from '../geometry/types'
import { chargeGeometryWork, closedHullPoint, createGeometryWorkBudget, geometryEdgeCount, geometryInteriorsOverlap, hullContainsGeometry, rectangleHullGeometry, validateHullTopology, type GeometryWorkBudget } from './editorHullGeometry'

export function roomFootprint(geometry:RoomGeometry):MultiPolygon {
  return geometry.kind==='rect'?rectangleHullGeometry(geometry.x,geometry.y,geometry.width,geometry.height):geometry.geometry
}
export function roomGeometryOrigin(geometry: RoomGeometry): IntPoint {
  if (geometry.kind === 'rect') return { x: geometry.x, y: geometry.y }
  let x = Infinity, y = Infinity
  for (const polygon of geometry.geometry.polygons) for (const point of polygon.outer) {
    x = Math.min(x, point.x); y = Math.min(y, point.y)
  }
  return { x, y }
}
export function translateRoomGeometry(geometry:RoomGeometry,delta:IntPoint):RoomGeometry {
  const shift=(point:IntPoint)=>{
    const x=point.x+delta.x,y=point.y+delta.y
    if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y))throw new RangeError('Moved room exceeds safe geometry units')
    return {x,y}
  }
  return geometry.kind==='rect'?{...geometry,...shift(geometry)}:{kind:'polygon',geometry:{polygons:geometry.geometry.polygons.map(polygon=>({outer:polygon.outer.map(shift),holes:(polygon.holes??[]).map(hole=>hole.map(shift))}))}}
}
export function assertRoomGeometryPlacement(deck:MapDeck,geometry:RoomGeometry,roomId?:StableId,budget:GeometryWorkBudget=createGeometryWorkBudget()):void {
  const footprint=roomFootprint(geometry),edges=geometryEdgeCount(footprint),hullEdges=geometryEdgeCount(deck.facilityEnvelope.geometry)
  chargeGeometryWork(budget,edges*(2*hullEdges*hullEdges+8*hullEdges)+edges*edges)
  if(geometry.kind==='polygon') for(const polygon of footprint.polygons) validateHullTopology({polygons:[polygon]})
  if(!hullContainsGeometry(footprint,deck.facilityEnvelope.geometry))throw new TypeError('Room geometry must remain inside the facility envelope')
  for(const obstacle of deck.structuralVoids) if(!obstacle.traversable && geometryInteriorsOverlap(footprint,obstacle.geometry,budget))throw new TypeError('Room geometry overlaps a non-traversable structural void')
  for(const other of deck.rooms) if(other.id!==roomId && geometryInteriorsOverlap(footprint,roomFootprint(other.geometry),budget))throw new TypeError(`Room geometry overlaps room ${other.id}`)
}

/** A bounded display sample finds a clear label box inside concave rooms and outside holes. */
export function roomLabelBox(geometry:RoomGeometry,budget:GeometryWorkBudget=createGeometryWorkBudget()):{x:number;y:number;width:number;height:number} {
  if(geometry.kind==='rect')return geometry
  const footprint=geometry.geometry,ringList=footprint.polygons.flatMap(polygon=>[polygon.outer,...polygon.holes??[]])
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
  for(const polygon of footprint.polygons)for(const point of polygon.outer){minX=Math.min(minX,point.x);minY=Math.min(minY,point.y);maxX=Math.max(maxX,point.x);maxY=Math.max(maxY,point.y)}
  const edges = geometryEdgeCount(footprint)
  // Include courtyard containment probes, which classify each hole edge against
  // every ring. Exhausting a presentation budget hides the label, never the map.
  const work = edges*512 + 4*(2*edges*edges+8*edges) + 16
  if (!Number.isSafeInteger(work) || work > budget.remaining) {
    budget.remaining = 0
    return { x: minX, y: minY, width: 0, height: 0 }
  }
  chargeGeometryWork(budget, work)
  let best:{x:number;y:number;radius:number}|undefined
  for(let row=0;row<16;row++)for(let column=0;column<16;column++) {
    const point={x:Math.round(minX+(column+.5)*(maxX-minX)/16),y:Math.round(minY+(row+.5)*(maxY-minY)/16)}
    if(!closedHullPoint(point,footprint))continue
    let distance=Infinity
    for(const ring of ringList)for(let index=0;index<ring.length;index++) {
      const a=ring[index],b=ring[(index+1)%ring.length],dx=b.x-a.x,dy=b.y-a.y
      const t=Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/(dx*dx+dy*dy)))
      distance=Math.min(distance,Math.hypot(point.x-a.x-t*dx,point.y-a.y-t*dy))
    }
    if(!best || distance>best.radius)best={...point,radius:distance}
  }
  if(!best || best.radius<1)return {x:minX,y:minY,width:0,height:0}
  const half=Math.floor(best.radius/Math.SQRT2*.95),box={x:best.x-half,y:best.y-half,width:half*2,height:half*2}
  return half>0 && hullContainsGeometry(rectangleHullGeometry(box.x,box.y,box.width,box.height),footprint)?box:{x:best.x,y:best.y,width:0,height:0}
}
