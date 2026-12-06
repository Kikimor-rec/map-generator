import { getTile } from './canvas'
import { TileType } from './types'
import type { FrozenOccupancySnapshot } from './occupancyMaterialization'

export function generateGridDebugOutput(canvas: FrozenOccupancySnapshot): string {
  const chars: Record<TileType, string> = {
    [TileType.VOID]: ' ',
    [TileType.HULL]: '.',
    [TileType.FLOOR]: '#',
    [TileType.CORRIDOR]: '=',
    [TileType.DOOR]: '+',
    [TileType.JUNCTION]: '*',
    [TileType.AIRLOCK]: 'A',
    [TileType.WALL]: '|',
  }

  let output = ''
  for (let y = 0; y < canvas.height; y += 1) {
    for (let x = 0; x < canvas.width; x += 1) {
      const tile = getTile(canvas as never, x, y)
      output += tile?.roomId
        ? tile.roomId.charAt(0).toUpperCase()
        : chars[tile?.type ?? TileType.VOID]
    }
    output += '\n'
  }
  return output
}
