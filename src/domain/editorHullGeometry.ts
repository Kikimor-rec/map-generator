import type { IntPoint, MultiPolygon, Polygon, Ring } from '../geometry/types'
import { classifyPointInRingExact, segmentsIntersect } from './canonicalRouteRouter'

export const MAX_HULL_EDITOR_VERTICES = 2048
export const MAX_HULL_EDITOR_WORK = 8_388_608
interface RationalPoint { x: bigint; y: bigint; denominator: bigint }
const rational = (point: IntPoint): RationalPoint => ({ x: BigInt(point.x), y: BigInt(point.y), denominator: 1n })
const rings = (geometry: MultiPolygon) => geometry.polygons.flatMap(polygon => [polygon.outer, ...polygon.holes ?? []])
const orientation = (a: IntPoint, b: IntPoint, c: IntPoint) => (BigInt(b.x)-BigInt(a.x))*(BigInt(c.y)-BigInt(a.y))-(BigInt(b.y)-BigInt(a.y))*(BigInt(c.x)-BigInt(a.x))
const area = (ring: Ring) => ring.reduce((sum,p,i) => sum+BigInt(p.x)*BigInt(ring[(i+1)%ring.length].y)-BigInt(ring[(i+1)%ring.length].x)*BigInt(p.y),0n)
function location(point: RationalPoint, ring: Ring): 'inside'|'outside'|'boundary' {
  let inside = false
  for (let i=0;i<ring.length;i++) {
    const a=ring[i],b=ring[(i+1)%ring.length],d=point.denominator
    const ax=BigInt(a.x)*d,ay=BigInt(a.y)*d,bx=BigInt(b.x)*d,by=BigInt(b.y)*d
    const cross=(bx-ax)*(point.y-ay)-(by-ay)*(point.x-ax)
    if (cross===0n && point.x >= (ax<bx?ax:bx) && point.x <= (ax>bx?ax:bx) && point.y >= (ay<by?ay:by) && point.y <= (ay>by?ay:by)) return 'boundary'
    if ((ay>point.y)!==(by>point.y) && (by>ay?cross>0n:cross<0n)) inside=!inside
  }
  return inside?'inside':'outside'
}
function containsPoint(point: RationalPoint, geometry: MultiPolygon, closed=true): boolean {
  return geometry.polygons.some(polygon => {
    const outer=location(point,polygon.outer)
    return outer!=='outside' && (closed || outer!=='boundary') && !(polygon.holes??[]).some(hole => {
      const hit=location(point,hole)
      return hit==='inside' || (!closed && hit==='boundary')
    })
  })
}
function contact(left: Ring,right: Ring): boolean {
  return left.some((a,i)=>right.some((c,j)=>segmentsIntersect(a,left[(i+1)%left.length],c,right[(j+1)%right.length])))
}
function simple(ring: Ring) {
  for (let i=0;i<ring.length;i++) {
    const a=ring[i],b=ring[(i+1)%ring.length],c=ring[(i+2)%ring.length]
    if (orientation(a,b,c)===0n && (BigInt(b.x)-BigInt(a.x))*(BigInt(c.x)-BigInt(b.x))+(BigInt(b.y)-BigInt(a.y))*(BigInt(c.y)-BigInt(b.y))<0n) throw new TypeError('Hull boundary doubles back on itself')
    for (let j=i+1;j<ring.length;j++) {
      if (j===i+1 || i===0 && j===ring.length-1) continue
      if (segmentsIntersect(a,b,ring[j],ring[(j+1)%ring.length])) throw new TypeError('Hull boundary intersects or touches itself')
    }
  }
}
export function validateHullTopology(geometry: MultiPolygon): void {
  for (const polygon of geometry.polygons) {
    simple(polygon.outer)
    const holes=polygon.holes??[]
    for (let i=0;i<holes.length;i++) {
      simple(holes[i])
      if (classifyPointInRingExact(holes[i][0],polygon.outer)!=='inside' || contact(holes[i],polygon.outer)) throw new TypeError('A courtyard must stay strictly inside its hull boundary')
      for (let j=0;j<i;j++) if (contact(holes[i],holes[j]) || classifyPointInRingExact(holes[i][0],holes[j])!=='outside' || classifyPointInRingExact(holes[j][0],holes[i])!=='outside') throw new TypeError('Courtyards must not overlap or contain one another')
    }
  }
  for (let i=0;i<geometry.polygons.length;i++) for (let j=0;j<i;j++) {
    const a=geometry.polygons[i],b=geometry.polygons[j]
    if ([a.outer, ...a.holes ?? []].some(left => [b.outer, ...b.holes ?? []].some(right => contact(left,right))) || containsPoint(rational(a.outer[0]),{polygons:[b]}) || containsPoint(rational(b.outer[0]),{polygons:[a]})) throw new TypeError('Hull components must not overlap or touch')
  }
}
/** Conservative work estimate covers edge intersections and rational interval samples before scans. */
export function assertHullEditingBudget(geometry: MultiPolygon, contents: readonly MultiPolygon[], routePoints: number, pointChecks = 0): void {
  const edges=rings(geometry).reduce((sum,ring)=>sum+ring.length,0)
  const innerEdges=contents.reduce((sum,content)=>sum+rings(content).reduce((n,ring)=>n+ring.length,0),0)
  const work=edges*edges+innerEdges*(2*edges*edges+8*edges)+routePoints*edges*20+pointChecks*edges
  if (edges>MAX_HULL_EDITOR_VERTICES || !Number.isSafeInteger(work) || work>MAX_HULL_EDITOR_WORK) throw new RangeError('This outline is too complex for interactive editing. Simplify it before editing the hull.')
}
function segmentSamples(a: IntPoint,b: IntPoint,geometry: MultiPolygon): RationalPoint[] {
  const dx=BigInt(b.x)-BigInt(a.x),dy=BigInt(b.y)-BigInt(a.y)
  const values: {n:bigint;d:bigint}[]=[{n:0n,d:1n},{n:1n,d:1n}]
  const add=(n:bigint,d:bigint) => { if (d<0n) { n=-n;d=-d } if (d && n>=0n && n<=d) values.push({n,d}) }
  for (const ring of rings(geometry)) for (let i=0;i<ring.length;i++) {
    const c=ring[i],e=ring[(i+1)%ring.length],ex=BigInt(e.x)-BigInt(c.x),ey=BigInt(e.y)-BigInt(c.y)
    const cx=BigInt(c.x)-BigInt(a.x),cy=BigInt(c.y)-BigInt(a.y),den=dx*ey-dy*ex
    if (den) {
      const t=cx*ey-cy*ex,u=cx*dy-cy*dx
      if (den>0n ? u>=0n && u<=den : u<=0n && u>=den) add(t,den)
    } else if (cx*dy-cy*dx===0n) {
      for (const p of [c,e]) {
        if (dx!==0n) add(BigInt(p.x)-BigInt(a.x),dx)
        else add(BigInt(p.y)-BigInt(a.y),dy)
      }
    }
  }
  values.sort((a,b)=>{const v=a.n*b.d-b.n*a.d;return v<0n?-1:v>0n?1:0})
  const samples: RationalPoint[]=[]
  for (let i=1;i<values.length;i++) {
    const left=values[i-1],right=values[i],n=left.n*right.d+right.n*left.d,d=2n*left.d*right.d
    samples.push({x:BigInt(a.x)*d+dx*n,y:BigInt(a.y)*d+dy*n,denominator:d})
  }
  return samples
}
function segmentInside(a: IntPoint,b: IntPoint,geometry: MultiPolygon): boolean { return segmentSamples(a,b,geometry).every(sample=>containsPoint(sample,geometry)) }

export interface GeometryWorkBudget { remaining: number }
export function createGeometryWorkBudget(): GeometryWorkBudget { return {remaining:MAX_HULL_EDITOR_WORK} }
export function chargeGeometryWork(budget: GeometryWorkBudget, units: number): void {
  if (!Number.isSafeInteger(units) || units<0 || units>budget.remaining) {
    budget.remaining=0
    throw new RangeError('Room placement exceeds the interactive geometry budget')
  }
  budget.remaining-=units
}
export const geometryEdgeCount=(geometry:MultiPolygon) => rings(geometry).reduce((sum,ring)=>sum+ring.length,0)

/** Exact positive-area intersection; coincident walls with opposite interiors do not overlap. */
export function geometryInteriorsOverlap(left:MultiPolygon,right:MultiPolygon,budget=createGeometryWorkBudget()):boolean {
  const bounds=(geometry:MultiPolygon)=>{
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
    for(const polygon of geometry.polygons) for(const point of polygon.outer) {minX=Math.min(minX,point.x);minY=Math.min(minY,point.y);maxX=Math.max(maxX,point.x);maxY=Math.max(maxY,point.y)}
    return {minX,minY,maxX,maxY}
  }
  const a=bounds(left),b=bounds(right),l=geometryEdgeCount(left),r=geometryEdgeCount(right)
  chargeGeometryWork(budget,l+r)
  if(a.maxX<=b.minX || b.maxX<=a.minX || a.maxY<=b.minY || b.maxY<=a.minY)return false
  chargeGeometryWork(budget,2*(l*(2*r+2)+r*(2*l+2))*(l+r))
  let span=1n
  for(const value of [a.minX,a.minY,a.maxX,a.maxY,b.minX,b.minY,b.maxX,b.maxY]) {const n=BigInt(value);if(n>span)span=n;if(-n>span)span=-n}
  const divisor=64n*span*span+1n
  const boundaryEnters=(source:MultiPolygon,target:MultiPolygon)=>source.polygons.some(polygon=>
    [polygon.outer,...polygon.holes??[]].some((ring,ringIndex)=>{
      const sign=(area(ring)>0n?1n:-1n)*(ringIndex===0?1n:-1n)
      return ring.some((point,index)=>{
        const end=ring[(index+1)%ring.length],dx=BigInt(end.x)-BigInt(point.x),dy=BigInt(end.y)-BigInt(point.y)
        return segmentSamples(point,end,target).some(sample=>{
          // Scale the inset by the sample denominator too: rational slivers must
          // not cross another integer boundary, even near safe-integer extremes.
          const inset={x:sample.x*divisor-sign*dy,y:sample.y*divisor+sign*dx,denominator:sample.denominator*divisor}
          return containsPoint(inset,source,false) && containsPoint(inset,target,false)
        })
      })
    }))
  return boundaryEnters(left,right) || boundaryEnters(right,left)
}
/** Exact closed-footprint containment, including diagonal edges and enclosed courtyards. */
export function hullContainsGeometry(inner: MultiPolygon,outer: MultiPolygon): boolean {
  for (const ring of rings(inner)) for (let i=0;i<ring.length;i++) {
    if (!containsPoint(rational(ring[i]),outer) || !segmentInside(ring[i],ring[(i+1)%ring.length],outer)) return false
  }
  // Test just inside every courtyard edge. A tiny rational inset cannot cross a
  // disjoint integer boundary, even near safe-integer extremes or narrow slivers.
  let span=1n
  for (const ring of [...rings(inner),...rings(outer)]) for (const p of ring) for (const value of [p.x,p.y]) { const v=BigInt(value);if (v>span) span=v;if (-v>span) span=-v }
  const divisor=64n*span*span+1n
  for (const polygon of outer.polygons) for (const hole of polygon.holes??[]) {
    const sign=area(hole)>0n?1n:-1n
    for (let i=0;i<hole.length;i++) {
      const a=hole[i],b=hole[(i+1)%hole.length],dx=BigInt(b.x)-BigInt(a.x),dy=BigInt(b.y)-BigInt(a.y)
      const sample={x:(BigInt(a.x)+BigInt(b.x))*divisor-2n*sign*dy,y:(BigInt(a.y)+BigInt(b.y))*divisor+2n*sign*dx,denominator:2n*divisor}
      if (location(sample,hole)==='inside' && !containsPoint(sample,outer,false) && containsPoint(sample,inner,false)) return false
    }
  }
  return true
}
export function closedHullPoint(point: IntPoint,geometry: MultiPolygon): boolean { return containsPoint(rational(point),geometry) }
export function rectangleHullGeometry(x:number,y:number,width:number,height:number): MultiPolygon {
  if (!Number.isSafeInteger(x+width) || !Number.isSafeInteger(y+height)) throw new RangeError('Room bounds exceed safe geometry units')
  return {polygons:[{outer:[{x,y},{x:x+width,y},{x:x+width,y:y+height},{x,y:y+height}],holes:[]}]}
}
export function outerMass(geometry: MultiPolygon): MultiPolygon { return {polygons:geometry.polygons.map((polygon:Polygon)=>({outer:polygon.outer,holes:[]}))} }
