import { jsPDF } from 'jspdf'
import { registerPdfFonts, pdfExportText as pdfNotesText } from './pdfFonts'
export { pdfExportText as pdfNotesText } from './pdfFonts'
import type { NotesBlock, NotesExportDocument, NotesSpan } from './notesDocument'
import type { NoteIcon } from '../../domain/editorNotes'

/** A vector text PDF with embedded Cyrillic fonts. The caller must supply an audience-filtered document. */
export async function createNotesPdf(document: NotesExportDocument, fontBuffers?: readonly ArrayBuffer[]): Promise<Blob> {
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', putOnlyUsedFonts: true, compress: true })
  await registerPdfFonts(pdf, fontBuffers)
  pdf.setProperties({ title: pdfNotesText(document.title), subject: document.audience === 'gm' ? 'GM notes' : 'Player notes', creator: 'Sci-Fi Map Editor' })
  const width = pdf.internal.pageSize.getWidth()
  const height = pdf.internal.pageSize.getHeight()
  const margin = 44
  const bottom = height - 48
  let y = 64
  let page = 1
  const anchors = new Map<string, { page: number; top: number }>()
  const links: { x: number; y: number; width: number; height: number; page: number; target: string }[] = []
  const style = (span: NotesSpan) => span.bold ? span.italic ? 'bolditalic' : 'bold' : span.italic ? 'italic' : 'normal'
  function newPage() {
    pdf.addPage(); page++
    pdf.setFont('NotoSans', 'normal'); pdf.setFontSize(8); pdf.setTextColor(110, 117, 128)
    const title = pdfNotesText(document.title).replace(/\n/g, ' ')
    pdf.text(pdf.splitTextToSize(title, width - 2 * margin)[0] ?? '', margin, 32)
    y = 62
  }
  function ensureSpace(amount: number) { if (y + amount > bottom) newPage() }
  function icon(name: NoteIcon, x: number, baseline: number) {
    pdf.setDrawColor(62, 93, 117); pdf.setLineWidth(0.8)
    const top = baseline - 8
    if (name === 'hazard') { pdf.triangle(x + 4, top, x, baseline, x + 8, baseline); pdf.line(x + 4, top + 3, x + 4, top + 5.5) }
    else if (name === 'loot') { pdf.lines([[4, -4], [4, 4], [-4, 4], [-4, -4]], x, top + 4, [1, 1], 'S', true) }
    else if (name === 'clue') { pdf.circle(x + 3, top + 3, 3); pdf.line(x + 5, top + 5, x + 8, top + 8) }
    else { pdf.circle(x + 4, top + 2, 2); pdf.line(x, baseline, x + 2, top + 5); pdf.line(x + 2, top + 5, x + 6, top + 5); pdf.line(x + 6, top + 5, x + 8, baseline) }
  }
  function drawBlock(block: NotesBlock, title = false) {
    const fontSize = title ? 22 : block.kind === 'heading' ? (block.level === 1 ? 17 : block.level === 2 ? 13 : 11.5) : 10
    const lineHeight = fontSize * 1.5
    if (block.kind === 'heading') { y += title ? 0 : 10; ensureSpace(lineHeight * 2) } else ensureSpace(lineHeight)
    if (block.anchor) anchors.set(block.anchor, { page, top: Math.max(0, y - fontSize) })
    const left = margin + (block.indent ?? 0) * 14
    const right = width - margin
    let x = left
    let hasText = false
    function setSpan(span: NotesSpan) {
      pdf.setFont('NotoSans', title || block.kind === 'heading' ? 'bold' : style(span)); pdf.setFontSize(fontSize)
      if (span.target) pdf.setTextColor(22, 95, 128)
      else pdf.setTextColor(31, 41, 55)
    }
    function nextLine() { y += lineHeight; ensureSpace(lineHeight); x = left; hasText = false }
    function draw(text: string, span: NotesSpan) {
      const advance = pdf.getTextWidth(text)
      pdf.text(text, x, y)
      if (span.target) links.push({ x, y: y - fontSize, width: advance, height: lineHeight, page, target: span.target })
      x += advance; hasText = true
    }
    if (block.prefix) { setSpan({ text: block.prefix }); pdf.text(pdfNotesText(block.prefix), left - 14, y) }
    for (const span of block.spans) {
      setSpan(span)
      if (span.icon) { if (x + 16 > right) nextLine(); if (hasText) x += 3; icon(span.icon, x, y); x += 13; hasText = true }
      const tokens = pdfNotesText(span.text).match(/\n|[^\S\n]+|[^\s]+/gu) ?? []
      for (const token of tokens) {
        setSpan(span)
        if (token === '\n') { nextLine(); continue }
        const whitespace = /^\s+$/.test(token)
        if (whitespace && !hasText) continue
        const advance = pdf.getTextWidth(token)
        if (advance <= right - left) {
          if (x + advance > right) { nextLine(); setSpan(span); if (whitespace) continue }
          draw(token, span)
        } else {
          for (const char of token) {
            if (x + pdf.getTextWidth(char) > right) { nextLine(); setSpan(span) }
            draw(char, span)
          }
        }
      }
    }
    y += lineHeight + (block.kind === 'heading' ? 3 : 5)
  }
  drawBlock({ kind: 'heading', spans: [{ text: document.title }] }, true)
  drawBlock({ kind: 'paragraph', spans: [{ text: document.audience === 'gm' ? 'Версия ГМ · приватный документ' : 'Версия для игроков', italic: true }] })
  document.blocks.forEach(block => drawBlock(block))
  for (const link of links) {
    const target = anchors.get(link.target)
    if (target) { pdf.setPage(link.page); pdf.link(link.x, link.y, link.width, link.height, { pageNumber: target.page, top: target.top }) }
  }
  for (let number = 1; number <= page; number++) {
    pdf.setPage(number); pdf.setFont('NotoSans', 'normal'); pdf.setFontSize(8); pdf.setTextColor(110, 117, 128)
    pdf.text(document.audience === 'gm' ? 'GM NOTES' : 'PLAYER NOTES', margin, height - 25)
    pdf.text(`${number} / ${page}`, width - margin, height - 25, { align: 'right' })
  }
  return new Blob([pdf.output('arraybuffer')], { type: 'application/pdf' })
}
