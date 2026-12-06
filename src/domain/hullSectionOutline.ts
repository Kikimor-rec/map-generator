export type HullSectionCorners = Readonly<Partial<Record<'topLeft' | 'topRight' | 'bottomRight' | 'bottomLeft', number>>>

interface SectionRectangle {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface HullSectionRectangle extends SectionRectangle {
  readonly corners?: HullSectionCorners
}

/** Fill contiguous grid bands so the outline and the traversable hull use the same cuts. */
export function hullSectionBands(section: HullSectionRectangle): readonly SectionRectangle[] {
  const { x, y, width, height, corners } = section
  if (!corners) return [section]
  const { topLeft = 0, topRight = 0, bottomRight = 0, bottomLeft = 0 } = corners
  const bands: SectionRectangle[] = []
  for (let row = 0; row < height; row++) {
    const fromBottom = height - 1 - row
    const left = Math.max(0, topLeft - row, bottomLeft - fromBottom)
    const right = Math.max(0, topRight - row, bottomRight - fromBottom)
    const band = { x: x + left, y: y + row, width: width - left - right, height: 1 }
    const previous = bands[bands.length - 1]
    if (previous?.x === band.x && previous.width === band.width) {
      bands[bands.length - 1] = { ...previous, height: previous.height + 1 }
    } else {
      bands.push(band)
    }
  }
  return bands
}

/** Walk the right edge down and left edge up to trace the occupied grid cells. */
export function hullSectionRing(section: HullSectionRectangle) {
  if (!section.corners) {
    const { x, y, width, height } = section
    return [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }]
  }
  const bands = hullSectionBands(section)
  const right = bands.flatMap(band => [{ x: band.x + band.width, y: band.y }, { x: band.x + band.width, y: band.y + band.height }])
  const left = [...bands].reverse().flatMap(band => [{ x: band.x, y: band.y + band.height }, { x: band.x, y: band.y }])
  const points = [...right, ...left]
  return points.filter((point, index) => !index || point.x !== points[index - 1].x || point.y !== points[index - 1].y)
}
