import { jsPDF } from 'jspdf'
import { buildCanonicalScene, scenePaintItems, sceneColors, SCENE_PALETTES, SCENE_CELL_SIZE, type CanonicalScene, type ScenePrimitive } from './canonicalScene'
import { MAX_MAP_PDF_PAGES, planMapPrint, type MapPdfOptions } from './mapPrintLayout'
import { pdfExportText, registerPdfFonts } from './pdfFonts'
import type { EditorDocument } from '../../domain/editorDocument'

/** Vector paths and selectable text; no screenshots, HTML or viewport transforms. */
export async function createMapPdf(document: EditorDocument, deckId: string | undefined, options: MapPdfOptions,
  fontBuffers?: readonly ArrayBuffer[],
): Promise<Blob> {
  const scene = buildCanonicalScene(document, deckId, options)
  const plan = planMapPrint(scene.bounds, options)
  const drawingWork = scene.primitives.reduce((total, p) => total + (p.kind === 'path' ? p.rings.reduce((count, ring) => count + ring.length, 0) : p.kind === 'polyline' ? p.points.length : p.kind === 'text' ? Math.max(1, p.text.length / 8) : 1), 0)
  if (drawingWork * plan.tiles.length > 2_000_000) throw new RangeError('Map is too complex for this print layout')
  const pdf = new jsPDF({ unit: 'pt', format: [plan.pageWidth, plan.pageHeight],
    orientation: options.orientation, compress: true, putOnlyUsedFonts: true, floatPrecision: 8 })
  await registerPdfFonts(pdf, fontBuffers)
  const title = pdfExportText(scene.deckName.slice(0, 1024)).replace(/\n/g, ' ')
  pdf.setProperties({ title, subject: options.audience === 'player' ? 'Player map' : 'GM map', creator: 'Sci-Fi Map Editor' })
  const palette = SCENE_PALETTES[scene.theme]
  const { content, scale } = plan
  function font(size: number, bold = false) { pdf.setFont('NotoSans', bold ? 'bold' : 'normal'); pdf.setFontSize(size) }
  function header(subtitle: string) {
    font(10, true); pdf.setTextColor('#172033')
    const firstLine = pdf.splitTextToSize(title.slice(0, 160), content.width)[0] ?? ''
    pdf.text(firstLine, content.x, content.y - 15)
    font(8); pdf.text(subtitle, content.x, plan.pageHeight - options.marginMm * 72 / 25.4 - 10)
  }
  function draw(p: ScenePrimitive, ox: number, oy: number) {
    const x = (value: number) => ox + value * scale, y = (value: number) => oy + value * scale
    const colors = sceneColors(p.style, scene.theme)
    pdf.saveGraphicsState()
    pdf.setGState(pdf.GState({ opacity: p.style.opacity, 'stroke-opacity': p.style.opacity }))
    pdf.setLineWidth(p.style.strokeWidth * scale)
    pdf.setLineCap(p.style.role === 'route' ? 'square' : 'butt'); pdf.setLineJoin('round')
    if (colors.fill) pdf.setFillColor(colors.fill)
    if (colors.stroke) pdf.setDrawColor(colors.stroke)
    const style = colors.fill && colors.stroke ? 'FD' : colors.fill ? 'F' : 'S'
    if (p.kind === 'path') {
      pdf.path(p.rings.flatMap(ring => ring.map((point, index) => ({ op: index ? 'l' : 'm', c: [x(point.x), y(point.y)] })).concat([{ op: 'h', c: [] }])))
      if (colors.fill && colors.stroke) pdf.fillStrokeEvenOdd()
      else if (colors.fill) pdf.fillEvenOdd()
      else pdf.stroke()
    } else if (p.kind === 'rect') {
      if (p.radius) pdf.roundedRect(x(p.rect.x), y(p.rect.y), p.rect.width * scale, p.rect.height * scale, p.radius * scale, p.radius * scale, style)
      else pdf.rect(x(p.rect.x), y(p.rect.y), p.rect.width * scale, p.rect.height * scale, style)
    } else if (p.kind === 'line') pdf.line(x(p.start.x), y(p.start.y), x(p.end.x), y(p.end.y))
    else if (p.kind === 'polyline') {
      pdf.path(p.points.map((point, index) => ({ op: index ? 'l' : 'm', c: [x(point.x), y(point.y)] }))); pdf.stroke()
    } else {
      const text = pdfExportText(p.text).replace(/\n/g, ' ')
      font(p.fontSize * scale, p.style.role === 'label')
      const width = pdf.getTextWidth(text)
      if (width > p.maxWidth * scale) pdf.setFontSize(p.fontSize * scale * p.maxWidth * scale / width)
      pdf.setTextColor(colors.fill ?? palette.text)
      pdf.text(text, x(p.x), y(p.y), { align: p.align === 'center' ? 'center' : 'left', baseline: 'middle' })
    }
    pdf.restoreGraphicsState()
  }
  for (const [index, tile] of plan.tiles.entries()) {
    if (index) pdf.addPage([plan.pageWidth, plan.pageHeight], options.orientation)
    header(options.mode === 'tiles'
      ? `Sheet ${tile.row + 1},${tile.column + 1} / ${plan.rows} rows x ${plan.columns} columns | Cell ${options.cellSizeMm} mm | Overlap ${options.overlapMm} mm`
      : `Overview | ${options.audience === 'player' ? 'Players' : 'GM'} | Room key ${options.includeRoomKey ? 'on following pages' : 'omitted'}`)
    pdf.saveGraphicsState()
    pdf.rect(content.x, content.y, content.width, content.height, null); pdf.clip(); pdf.discardPath()
    pdf.setFillColor(palette.background); pdf.rect(content.x, content.y, content.width, content.height, 'F')
    for (const item of scenePaintItems(scene, options.includeGrid)) {
      if (item.kind !== 'grid') { draw(item, tile.offsetX, tile.offsetY); continue }
      const source = options.mode === 'overview' ? scene.bounds : tile.source
      const startX = Math.ceil(source.x / SCENE_CELL_SIZE) * SCENE_CELL_SIZE, startY = Math.ceil(source.y / SCENE_CELL_SIZE) * SCENE_CELL_SIZE
      const count = Math.ceil(source.width / SCENE_CELL_SIZE) + Math.ceil(source.height / SCENE_CELL_SIZE)
      if (count > 20_000 || scale * SCENE_CELL_SIZE < .5) throw new RangeError('Grid is too dense at this scale; omit the grid or use tiled print')
      pdf.saveGraphicsState(); pdf.setGState(pdf.GState({ opacity: .35 * scene.grid.opacity, 'stroke-opacity': .35 * scene.grid.opacity }))
      pdf.setDrawColor(palette.grid); pdf.setLineWidth(.3)
      // Grid phase is anchored to the document origin across every overlapped sheet.
      for (let sx = startX; sx <= source.x + source.width; sx += SCENE_CELL_SIZE) pdf.line(tile.offsetX + sx * scale, tile.offsetY + source.y * scale, tile.offsetX + sx * scale, tile.offsetY + (source.y + source.height) * scale)
      for (let sy = startY; sy <= source.y + source.height; sy += SCENE_CELL_SIZE) pdf.line(tile.offsetX + source.x * scale, tile.offsetY + sy * scale, tile.offsetX + (source.x + source.width) * scale, tile.offsetY + sy * scale)
      pdf.restoreGraphicsState()
    }
    pdf.restoreGraphicsState()
    pdf.setDrawColor('#64748b'); pdf.setLineWidth(.4)
    pdf.rect(content.x, content.y, content.width, content.height)
    if (options.mode === 'tiles') {
      // Trim border and matching corner marks remain outside the map clipping path.
      for (const sx of [content.x, content.x + content.width]) for (const sy of [content.y, content.y + content.height]) {
        pdf.line(sx - 3, sy, sx + 3, sy); pdf.line(sx, sy - 3, sx, sy + 3)
      }
    }
  }
  if (options.includeRoomKey && scene.rooms.length) drawRoomKey(pdf, scene, options, plan.pageWidth, plan.pageHeight, content.x, content.width)
  const pages = pdf.getNumberOfPages()
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page); font(8); pdf.setTextColor('#64748b')
    pdf.text(`${page} / ${pages}`, plan.pageWidth - content.x, plan.pageHeight - options.marginMm * 72 / 25.4 - 10, { align: 'right' })
  }
  return new Blob([pdf.output('arraybuffer')], { type: 'application/pdf' })
}
function drawRoomKey(pdf: jsPDF, scene: CanonicalScene, options: MapPdfOptions, width: number, height: number, margin: number, textWidth: number) {
  let y = 0, column = 0
  const columns = textWidth >= 550 ? 2 : 1
  const columnWidth = (textWidth - (columns - 1) * 24) / columns
  const bottom = height - margin - 38
  function newPage() {
    if (pdf.getNumberOfPages() >= MAX_MAP_PDF_PAGES) throw new RangeError(`Map and room key require more than ${MAX_MAP_PDF_PAGES} pages`)
    pdf.addPage([width, height], options.orientation)
    pdf.setFont('NotoSans', 'bold'); pdf.setFontSize(16); pdf.setTextColor('#172033')
    pdf.text('Rooms', margin, margin + 24)
    pdf.setFont('NotoSans', 'normal'); pdf.setFontSize(9)
    pdf.text(pdf.splitTextToSize(pdfExportText(scene.deckName.slice(0, 160)), textWidth)[0] ?? '', margin, margin + 42)
    y = margin + 66; column = 0
  }
  function ensureLine() {
    if (y + 14 <= bottom) return
    if (column + 1 < columns) { column++; y = margin + 66 } else newPage()
  }
  newPage()
  for (const room of scene.rooms) {
    pdf.setFont('NotoSans', 'normal'); pdf.setFontSize(10)
    const lines: string[] = pdf.splitTextToSize(pdfExportText(room.name), columnWidth - 35)
    let first = true
    for (const line of lines.length ? lines : ['']) {
      ensureLine()
      const x = margin + column * (columnWidth + 24)
      pdf.setFont('NotoSans', 'bold'); pdf.setFontSize(10)
      if (first) pdf.text(room.number, x, y)
      pdf.setFont('NotoSans', 'normal'); pdf.text(line, x + 35, y)
      y += 15; first = false
    }
    y += 7
  }
}
