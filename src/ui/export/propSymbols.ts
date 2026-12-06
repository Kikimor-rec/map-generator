import type { EditorDocument } from '../../domain/editorDocument'
import { propPosition, type EditorProp } from '../../domain/editorProps'
import type { IntPoint } from '../../geometry/types'

export interface PropSymbolPoint {
  readonly x: number
  readonly y: number
}

export interface PropSymbolStroke {
  readonly points: readonly PropSymbolPoint[]
  readonly closed?: boolean
  readonly fill?: boolean
}

export interface PropDrawingStroke {
  readonly points: readonly IntPoint[]
  readonly closed?: boolean
  readonly fill?: boolean
}

const rect = (left: number, top: number, right: number, bottom: number): PropSymbolStroke => ({
  points: [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }],
  closed: true,
})

const SYMBOLS: Readonly<Record<string, readonly PropSymbolStroke[]>> = {
  bed: [rect(-.42, -.46, .42, .46), { points: [{ x: -.30, y: -.37 }, { x: .30, y: -.37 }, { x: .30, y: -.18 }, { x: -.30, y: -.18 }], closed: true, fill: true }],
  bunk: [rect(-.42, -.46, .42, .46), { points: [{ x: -.42, y: 0 }, { x: .42, y: 0 }] }, { points: [{ x: -.30, y: -.36 }, { x: .30, y: -.36 }] }, { points: [{ x: -.30, y: .18 }, { x: .30, y: .18 }] }],
  desk: [rect(-.46, -.28, .46, .04), { points: [{ x: -.36, y: .04 }, { x: -.36, y: .38 }] }, { points: [{ x: .36, y: .04 }, { x: .36, y: .38 }] }],
  chair: [rect(-.25, -.10, .25, .34), { points: [{ x: -.32, y: -.10 }, { x: -.32, y: -.42 }, { x: .32, y: -.42 }, { x: .32, y: -.10 }] }],
  wardrobe: [rect(-.44, -.42, .44, .42), { points: [{ x: 0, y: -.42 }, { x: 0, y: .42 }] }, { points: [{ x: -.10, y: 0 }, { x: -.04, y: 0 }] }, { points: [{ x: .04, y: 0 }, { x: .10, y: 0 }] }],
  sofa: [rect(-.46, -.34, .46, .34), { points: [{ x: -.34, y: -.34 }, { x: -.34, y: .10 }, { x: .34, y: .10 }, { x: .34, y: -.34 }] }, { points: [{ x: -.46, y: .10 }, { x: .46, y: .10 }] }],
  table: [{ points: [{ x: 0, y: -.45 }, { x: .32, y: -.32 }, { x: .45, y: 0 }, { x: .32, y: .32 }, { x: 0, y: .45 }, { x: -.32, y: .32 }, { x: -.45, y: 0 }, { x: -.32, y: -.32 }], closed: true }, { points: [{ x: -.34, y: -.34 }, { x: -.24, y: -.24 }] }, { points: [{ x: .34, y: -.34 }, { x: .24, y: -.24 }] }, { points: [{ x: -.34, y: .34 }, { x: -.24, y: .24 }] }, { points: [{ x: .34, y: .34 }, { x: .24, y: .24 }] }],
  dining_table: [rect(-.46, -.28, .46, .28), { points: [{ x: -.36, y: -.40 }, { x: -.36, y: -.28 }] }, { points: [{ x: .36, y: -.40 }, { x: .36, y: -.28 }] }, { points: [{ x: -.36, y: .28 }, { x: -.36, y: .40 }] }, { points: [{ x: .36, y: .28 }, { x: .36, y: .40 }] }],
  console: [{ points: [{ x: -.46, y: -.38 }, { x: .46, y: -.38 }, { x: .34, y: .36 }, { x: -.34, y: .36 }], closed: true }, rect(-.28, -.24, .28, .02), { points: [{ x: -.25, y: .16 }, { x: .25, y: .16 }] }],
  terminal: [rect(-.40, -.45, .40, .12), rect(-.28, -.32, .28, -.06), { points: [{ x: -.25, y: .23 }, { x: .25, y: .23 }] }, { points: [{ x: -.16, y: .12 }, { x: -.16, y: .34 }, { x: .16, y: .34 }, { x: .16, y: .12 }] }],
  server_rack: [rect(-.36, -.46, .36, .46), { points: [{ x: -.24, y: -.24 }, { x: .24, y: -.24 }] }, { points: [{ x: -.24, y: 0 }, { x: .24, y: 0 }] }, { points: [{ x: -.24, y: .24 }, { x: .24, y: .24 }] }],
  med_bed: [rect(-.38, -.46, .38, .46), { points: [{ x: -.25, y: -.35 }, { x: .25, y: -.35 }] }, { points: [{ x: 0, y: .05 }, { x: 0, y: .31 }] }, { points: [{ x: -.13, y: .18 }, { x: .13, y: .18 }] }],
  reactor_core: [{ points: [{ x: 0, y: -.46 }, { x: .34, y: -.34 }, { x: .46, y: 0 }, { x: .34, y: .34 }, { x: 0, y: .46 }, { x: -.34, y: .34 }, { x: -.46, y: 0 }, { x: -.34, y: -.34 }], closed: true }, { points: [{ x: 0, y: -.22 }, { x: .22, y: 0 }, { x: 0, y: .22 }, { x: -.22, y: 0 }], closed: true, fill: true }],
  warp_core: [{ points: [{ x: 0, y: -.46 }, { x: .26, y: -.20 }, { x: .26, y: .20 }, { x: 0, y: .46 }, { x: -.26, y: .20 }, { x: -.26, y: -.20 }], closed: true }, { points: [{ x: 0, y: -.28 }, { x: 0, y: .28 }] }, { points: [{ x: -.26, y: 0 }, { x: .26, y: 0 }] }],
  crate: [rect(-.42, -.42, .42, .42), { points: [{ x: -.42, y: -.42 }, { x: .42, y: .42 }] }, { points: [{ x: .42, y: -.42 }, { x: -.42, y: .42 }] }],
  weapons_rack: [rect(-.46, -.30, .46, .30), { points: [{ x: -.30, y: .22 }, { x: -.08, y: -.22 }] }, { points: [{ x: 0, y: .22 }, { x: .22, y: -.22 }] }, { points: [{ x: -.36, y: .10 }, { x: -.22, y: .10 }] }, { points: [{ x: -.06, y: .10 }, { x: .08, y: .10 }] }],
  generic: [rect(-.40, -.40, .40, .40), { points: [{ x: -.24, y: 0 }, { x: .24, y: 0 }] }, { points: [{ x: 0, y: -.24 }, { x: 0, y: .24 }] }],
}

/** Returns a concise top-view schematic glyph in local prop coordinates. */
export function propSymbol(templateId: string): readonly PropSymbolStroke[] {
  return SYMBOLS[templateId] ?? SYMBOLS.generic
}

function safeSum(left: number, right: number, label: string): number {
  const result = BigInt(left) + BigInt(right)
  if (result > BigInt(Number.MAX_SAFE_INTEGER) || result < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError(`${label} exceeds safe geometry units`)
  }
  return Number(result)
}

/** Projects the normalized symbol onto the same rotated, integer footprint used for placement. */
export function propDrawing(document: EditorDocument, prop: EditorProp): readonly PropDrawingStroke[] {
  const centre = propPosition(document, prop)
  const radians = prop.rotation * Math.PI / 180
  const cosine = Math.cos(radians)
  const sine = Math.sin(radians)
  return Object.freeze(propSymbol(prop.templateId).map(stroke => Object.freeze({
    ...stroke,
    points: Object.freeze(stroke.points.map(point => {
      const x = point.x * prop.width
      const y = point.y * prop.height
      const offsetX = Math.round(x * cosine - y * sine)
      const offsetY = Math.round(x * sine + y * cosine)
      if (!Number.isSafeInteger(offsetX) || !Number.isSafeInteger(offsetY)) {
        throw new RangeError('Prop drawing rotation exceeds safe geometry units')
      }
      return Object.freeze({
        x: safeSum(centre.x, offsetX, 'Prop drawing x coordinate'),
        y: safeSum(centre.y, offsetY, 'Prop drawing y coordinate'),
      })
    })),
  })))
}
