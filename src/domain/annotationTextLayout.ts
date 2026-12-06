import type { AnnotationContent } from './editorDocument'

/** The canvas and exports share fixed monospace wrapping in document units. */
export function layoutAnnotation(note: Pick<AnnotationContent, 'text' | 'width' | 'fontSize'>) {
  const padding = note.fontSize / 2
  const columns = Math.max(1, Math.floor((note.width - 2 * padding) / (note.fontSize * 0.6)))
  const lines: string[] = []
  for (const paragraph of note.text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')) {
    let remaining = Array.from(paragraph)
    while (remaining.length > columns) {
      const lastSpace = remaining.slice(0, columns + 1).lastIndexOf(' ')
      const end = lastSpace > 0 ? lastSpace : columns
      lines.push(remaining.slice(0, end).join(''))
      remaining = remaining.slice(end + (lastSpace > 0 ? 1 : 0))
    }
    lines.push(remaining.join(''))
  }
  const lineHeight = note.fontSize * 1.25
  return { lines, padding, lineHeight, height: lines.length * lineHeight + 2 * padding }
}
