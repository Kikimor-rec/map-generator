import type { jsPDF } from 'jspdf'
import { NOTES_FONT_RANGES } from './notesFontCoverage'

const FONT_FILES = ['NotoSans-Regular.ttf', 'NotoSans-Bold.ttf', 'NotoSans-Italic.ttf', 'NotoSans-BoldItalic.ttf'] as const
const FONT_STYLES = ['normal', 'bold', 'italic', 'bolditalic'] as const
let fontCache: Promise<readonly ArrayBuffer[]> | undefined
function fetchFonts() {
  if (!fontCache) fontCache = Promise.all(FONT_FILES.map(async filename => {
    const response = await fetch(`${import.meta.env.BASE_URL}fonts/${filename}`)
    if (!response.ok) throw new Error(`PDF font could not be loaded: ${filename}`)
    return response.arrayBuffer()
  })).catch(error => { fontCache = undefined; throw error })
  return fontCache
}
function base64(bytes: ArrayBuffer): string {
  const data = new Uint8Array(bytes)
  let binary = ''
  for (let start = 0; start < data.length; start += 8192) binary += String.fromCharCode(...data.subarray(start, start + 8192))
  return btoa(binary)
}

/** Unsupported code points get readable labels; original saved notes are never altered. */
export function pdfExportText(text: string): string {
  return Array.from(text.replace(/\r\n?/g, '\n')).map(char => {
    const code = char.codePointAt(0)!
    if (char === '\n') return char
    if (char === '\t') return '    '
    if (code < 32 || code === 127) return ''
    return NOTES_FONT_RANGES.some(([start, end]) => code >= start && code <= end) ? char : `[U+${code.toString(16).toUpperCase()}]`
  }).join('')
}

export async function registerPdfFonts(pdf: jsPDF, fontBuffers?: readonly ArrayBuffer[]): Promise<void> {
  const fonts = fontBuffers ?? await fetchFonts()
  if (fonts.length !== FONT_FILES.length) throw new Error('PDF requires four font styles')
  fonts.forEach((font, index) => {
    pdf.addFileToVFS(FONT_FILES[index], base64(font))
    pdf.addFont(FONT_FILES[index], 'NotoSans', FONT_STYLES[index])
  })
}
