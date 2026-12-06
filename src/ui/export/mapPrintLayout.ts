import { SCENE_CELL_SIZE, type SceneBounds, type SceneExportOptions } from './canonicalScene'

export interface MapPdfOptions extends SceneExportOptions {
  readonly mode: 'overview' | 'tiles'
  readonly paper: 'a4' | 'a3' | 'letter'
  readonly orientation: 'portrait' | 'landscape'
  readonly marginMm: number
  readonly cellSizeMm: number
  readonly overlapMm: number
  readonly includeGrid: boolean
  readonly includeRoomKey: boolean
}
export const DEFAULT_MAP_PDF_OPTIONS: MapPdfOptions = {
  audience: 'player', mode: 'overview', paper: 'a4', orientation: 'landscape',
  marginMm: 10, cellSizeMm: 25.4, overlapMm: 5, includeGrid: true,
  includeRoomKey: true, theme: 'print',
}
export const MM_TO_PT = 72 / 25.4
export const MAX_MAP_PDF_PAGES = 200
export interface MapPrintTile {
  readonly row: number
  readonly column: number
  readonly source: SceneBounds
  readonly offsetX: number
  readonly offsetY: number
}
export interface MapPrintLayout {
  readonly pageWidth: number
  readonly pageHeight: number
  readonly content: SceneBounds
  readonly scale: number
  readonly rows: number
  readonly columns: number
  readonly tiles: readonly MapPrintTile[]
}

export function planMapPrint(bounds: SceneBounds, options: MapPdfOptions): MapPrintLayout {
  if (!Object.values(bounds).every(Number.isFinite) || bounds.width <= 0 || bounds.height <= 0) throw new TypeError('Map bounds must be finite and positive')
  const papers = { a4: [210, 297], a3: [297, 420], letter: [215.9, 279.4] } as const
  const paper = papers[options.paper]
  if (!paper || !['portrait', 'landscape'].includes(options.orientation) || !['overview', 'tiles'].includes(options.mode)) throw new TypeError('Unknown print format')
  for (const [name, value] of Object.entries({ marginMm: options.marginMm, cellSizeMm: options.cellSizeMm, overlapMm: options.overlapMm })) {
    if (!Number.isFinite(value) || value < 0 || (name === 'cellSizeMm' && (value < 1 || value > 100))) throw new RangeError(`Invalid ${name}`)
  }
  const [pageWidth, pageHeight] = (options.orientation === 'landscape' ? [paper[1], paper[0]] : paper).map(mm => mm * MM_TO_PT)
  const margin = options.marginMm * MM_TO_PT
  // Header and footer sit outside the clipped map area on every sheet.
  const content = { x: margin, y: margin + 28, width: pageWidth - 2 * margin, height: pageHeight - 2 * margin - 54 }
  if (content.width < 72 || content.height < 72) throw new RangeError('Margins leave too little printable space')
  const overlap = options.overlapMm * MM_TO_PT
  if (overlap >= Math.min(content.width, content.height) / 2) throw new RangeError('Overlap must be less than half the printable area')
  if (options.mode === 'overview') {
    const scale = Math.min(content.width / bounds.width, content.height / bounds.height)
    return { pageWidth, pageHeight, content, scale, rows: 1, columns: 1, tiles: [{ row: 0, column: 0, source: bounds,
      offsetX: content.x + (content.width - bounds.width * scale) / 2 - bounds.x * scale,
      offsetY: content.y + (content.height - bounds.height * scale) / 2 - bounds.y * scale }] }
  }
  const scale = options.cellSizeMm * MM_TO_PT / SCENE_CELL_SIZE
  const stepX = (content.width - overlap) / scale, stepY = (content.height - overlap) / scale
  const columns = Math.max(1, Math.ceil((bounds.width * scale - overlap) / (content.width - overlap) - 1e-10))
  const rows = Math.max(1, Math.ceil((bounds.height * scale - overlap) / (content.height - overlap) - 1e-10))
  if (columns * rows > MAX_MAP_PDF_PAGES) throw new RangeError(`Map requires more than ${MAX_MAP_PDF_PAGES} pages; use a smaller cell size or overview`)
  const tiles: MapPrintTile[] = []
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const source = { x: bounds.x + column * stepX, y: bounds.y + row * stepY, width: content.width / scale, height: content.height / scale }
    tiles.push({ row, column, source, offsetX: content.x - source.x * scale, offsetY: content.y - source.y * scale })
  }
  return { pageWidth, pageHeight, content, scale, rows, columns, tiles }
}
