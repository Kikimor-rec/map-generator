import { Container, EventBoundary, Rectangle } from 'pixi.js'
import type { Room } from '../../../core/types'
import { describe, expect, it } from 'vitest'

import { makeRoomDecorationPointerTransparent, roomContainsCanvasPoint } from '../roomInteractionLayer'

describe('room interaction layer', () => {
  it('keeps decorative overlays transparent while resize handles stay interactive', () => {
    const root = new Container()
    root.eventMode = 'static'

    const roomBody = new Container()
    roomBody.eventMode = 'static'
    roomBody.hitArea = new Rectangle(0, 0, 100, 100)

    const doorDecoration = makeRoomDecorationPointerTransparent(new Container())
    doorDecoration.hitArea = new Rectangle(40, 40, 20, 20)

    const labelDecoration = makeRoomDecorationPointerTransparent(new Container())
    labelDecoration.hitArea = new Rectangle(20, 20, 60, 30)

    const resizeHandle = new Container()
    resizeHandle.eventMode = 'static'
    resizeHandle.hitArea = new Rectangle(80, 80, 10, 10)

    root.addChild(roomBody, doorDecoration, labelDecoration, resizeHandle)
    const boundary = new EventBoundary(root)

    expect(boundary.hitTest(50, 45)).toBe(roomBody)
    expect(boundary.hitTest(85, 85)).toBe(resizeHandle)
  })
  it('selects actual polygon fill and excludes holes and empty bounding-box corners', () => {
    const room = { bounds: { x: 0, y: 0, width: 100, height: 100 }, footprint: { polygons: [{ outer: [{x:0,y:0},{x:100,y:0},{x:100,y:40},{x:40,y:40},{x:40,y:100},{x:0,y:100}], holes: [[{x:10,y:10},{x:30,y:10},{x:30,y:30},{x:10,y:30}]] }] } } as Room
    expect(roomContainsCanvasPoint(room, {x:80,y:80})).toBe(false)
    expect(roomContainsCanvasPoint(room, {x:20,y:20})).toBe(false)
    expect(roomContainsCanvasPoint(room, {x:20,y:70})).toBe(true)
    expect(roomContainsCanvasPoint(room, {x:40,y:70})).toBe(true)
  })

})
