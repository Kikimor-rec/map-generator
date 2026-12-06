import type { DisplayObject } from 'pixi.js'
import type { Point, Room } from '../../core/types'
import { pointInPolygonGeometry } from '../../geometry/rasterize'

export function roomContainsCanvasPoint(room:Room,point:Point):boolean {
  return room.footprint?pointInPolygonGeometry(point,room.footprint):point.x>=room.bounds.x && point.y>=room.bounds.y && point.x<=room.bounds.x+room.bounds.width && point.y<=room.bounds.y+room.bounds.height
}

export function makeRoomDecorationPointerTransparent<T extends DisplayObject>(
  decoration: T,
): T {
  decoration.eventMode = 'none'
  return decoration
}
