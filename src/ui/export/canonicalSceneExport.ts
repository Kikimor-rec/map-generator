import { buildCanonicalScene, scenePaintItems, sceneColors, SCENE_PALETTES, SCENE_CELL_SIZE, SCENE_MARGIN, type CanonicalScene, type SceneBounds, type SceneExportOptions, type ScenePrimitive } from './canonicalScene'
import type { EditorDocument } from '../../domain/editorDocument'
import { wrapLabelWords } from '../canvas/roomLabelLayout'
export type { SceneBounds } from './canonicalScene'
export const MAX_RASTER_DIMENSION = 8192
export const MAX_RASTER_PIXELS = 48_000_000
export interface CanonicalSvgExport { readonly svg: string; readonly bounds: SceneBounds; readonly mapBounds: SceneBounds; readonly deckName: string }
function finite(value: number, label: string): number { if (!Number.isFinite(value)) throw new TypeError(`${label} must be finite`); return value }
function escapeXml(value: string): string {
  return Array.from(value, character => {
    const code = character.codePointAt(0)!
    return code === 9 || code === 10 || code === 13 || (code >= 32 && code <= 0xD7FF)
      || (code >= 0xE000 && code <= 0xFFFD) || code >= 0x10000 ? character : '\uFFFD'
  }).join('').replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]!)
}
function primitiveSvg(p: ScenePrimitive, scene: CanonicalScene): string {
  const colors = sceneColors(p.style, scene.theme)
  const common = `class="${p.style.role}" opacity="${p.style.opacity}" fill="${colors.fill ?? 'none'}" stroke="${colors.stroke ?? 'none'}" stroke-width="${p.style.strokeWidth}"${p.id ? ` data-annotation-id="${escapeXml(p.id)}"` : ''}`
  if (p.kind === 'path') return `<path ${common} d="${p.rings.map(ring => `M ${ring.map(p => `${p.x} ${p.y}`).join(' L ')} Z`).join(' ')}" fill-rule="evenodd"/>`
  if (p.kind === 'rect') return `<rect ${common} x="${p.rect.x}" y="${p.rect.y}" width="${p.rect.width}" height="${p.rect.height}" rx="${p.radius ?? 0}"/>`
  if (p.kind === 'polyline') return `<polyline ${common} stroke-linecap="square" stroke-linejoin="round" points="${p.points.map(p => `${p.x},${p.y}`).join(' ')}"/>`
  if (p.kind === 'line') return `<line ${common} x1="${p.start.x}" y1="${p.start.y}" x2="${p.end.x}" y2="${p.end.y}"/>`
  return `<text class="${p.style.role}"${p.number ? ` data-room-number="${p.number}"` : ''}${p.id ? ` data-annotation-id="${escapeXml(p.id)}"` : ''} font-family="sans-serif" font-size="${p.fontSize}" opacity="${p.style.opacity}" fill="${colors.fill}" text-anchor="${p.align === 'center' ? 'middle' : 'start'}" dominant-baseline="middle"${p.title ? ` aria-label="${escapeXml(p.title)}"` : ''}>${p.title ? `<title>${escapeXml(p.title)}</title>` : ''}<tspan x="${p.x}" y="${p.y}">${escapeXml(p.text)}</tspan></text>`
}
function roomKeySvg(scene: CanonicalScene): { svg: string; width: number; height: number } {
  if (!scene.rooms.length) return { svg: '', width: 0, height: 0 }
  const x = scene.bounds.x + scene.bounds.width + SCENE_MARGIN, y = scene.bounds.y + SCENE_MARGIN
  const p = SCENE_PALETTES[scene.theme], width = 300
  let baseline = y + 52
  const entries = scene.rooms.map(room => {
    const lines = wrapLabelWords(room.name, width - 62, 14, true)!
    const result = `<text x="${x + 16}" y="${baseline}" fill="${p.roomStroke}">${room.number}</text><text aria-label="${escapeXml(room.name)}">${lines.map((line, index) => `<tspan x="${x + 46}" y="${baseline + index * 20}">${escapeXml(line)}</tspan>`).join('')}</text>`
    baseline += Math.max(1, lines.length) * 20 + 8
    return result
  }).join('')
  const height = baseline - y + 8
  return { svg: `<g class="room-key" font-family="sans-serif" font-size="14" fill="${p.text}"><rect x="${x}" y="${y}" width="${width}" height="${height}" rx="4" fill="${p.background}"/><text x="${x + 16}" y="${y + 24}">Rooms</text>${entries}</g>`, width, height }
}
/** Serialize the same renderer-neutral geometry used by vector PDF. */
export function exportCanonicalDeckSvg(document: EditorDocument, deckId?: string,
  options: SceneExportOptions & { includeRoomKey?: boolean; includeGrid?: boolean } = {},
): CanonicalSvgExport {
  const scene = buildCanonicalScene(document, deckId, options)
  const key = options.includeRoomKey === false ? { svg: '', width: 0, height: 0 } : roomKeySvg(scene)
  const bounds = { ...scene.bounds, width: scene.bounds.width + (key.width ? key.width + 2 * SCENE_MARGIN : 0),
    height: Math.max(scene.bounds.height, key.height + 2 * SCENE_MARGIN) }
  const grid = options.includeGrid && scene.grid.visible ? `<defs><pattern id="map-grid" width="${SCENE_CELL_SIZE}" height="${SCENE_CELL_SIZE}" patternUnits="userSpaceOnUse"><path d="M ${SCENE_CELL_SIZE} 0 L 0 0 0 ${SCENE_CELL_SIZE}" fill="none" stroke="${SCENE_PALETTES[scene.theme].grid}" stroke-width="0.5"/></pattern></defs><rect x="${scene.bounds.x}" y="${scene.bounds.y}" width="${scene.bounds.width}" height="${scene.bounds.height}" fill="url(#map-grid)" opacity="${.35 * scene.grid.opacity}"/>` : ''
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${bounds.width}" height="${bounds.height}" viewBox="${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}">${scenePaintItems(scene, options.includeGrid ?? false).map(item => item.kind === 'grid' ? grid : primitiveSvg(item, scene)).join('')}${key.svg}</svg>`, bounds, mapBounds: scene.bounds, deckName: scene.deckName }
}

export interface ViewportFit {
  readonly x: number
  readonly y: number
  readonly zoom: number
}

export function fitCanonicalSceneBounds(
  bounds: SceneBounds,
  canvas: { readonly width: number; readonly height: number },
): ViewportFit {
  const width = finite(canvas.width, 'canvas width')
  const height = finite(canvas.height, 'canvas height')
  if (width <= 0 || height <= 0 || bounds.width <= 0 || bounds.height <= 0) {
    throw new TypeError('Fit dimensions must be positive')
  }
  const padding = 48
  const zoom = Math.max(0.01, Math.min(1, (width - padding * 2) / bounds.width, (height - padding * 2) / bounds.height))
  return {
    zoom,
    x: width / 2 - (bounds.x + bounds.width / 2) * zoom,
    y: height / 2 - (bounds.y + bounds.height / 2) * zoom,
  }
}

export function assertRasterDimensions(width: number, height: number): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new TypeError('Export dimensions must be finite and positive')
  }
  if (width > MAX_RASTER_DIMENSION || height > MAX_RASTER_DIMENSION || width * height > MAX_RASTER_PIXELS) {
    throw new RangeError(`Export is too large; maximum is ${MAX_RASTER_DIMENSION}px per side and ${MAX_RASTER_PIXELS.toLocaleString()} pixels`)
  }
}

export async function rasterizeSvgExport(svg: string, width: number, height: number): Promise<Blob> {
  assertRasterDimensions(width, height)
  const image = new Image()
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('SVG image could not be rasterized'))
      image.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(width)
    canvas.height = Math.ceil(height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('PNG export requires a 2D canvas')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => {
      if (blob) resolve(blob)
      else reject(new Error('PNG export could not encode the image'))
    }, 'image/png'))
  } finally {
    URL.revokeObjectURL(url)
  }
}
