import {
  getCandidateCount,
  type EditorMapData,
  type Archetype,
  type GenerationQualityProfile,
  type MapSize,
  type SizeTier,
  type StyleProfile,
  type Subtype,
} from '../../generators'
import {
  DEFAULT_LAYERS,
  MAP_THEMES,
  MapThemeId,
  type MapProject,
} from '../../core/types'

import type { GenerationWorkerRequest } from '../../workers/generationProtocol'

export interface GenerationProfileOption {
  id: GenerationQualityProfile
  label: string
  candidateCount: number
  description: string
}

export interface GenerationProfilePresentationOption extends GenerationProfileOption {
  active: boolean
  disabled: boolean
}

export interface GenerationProfilePresentation {
  options: readonly GenerationProfilePresentationOption[]
  description: string
}

export interface GenerationFormState {
  seed: string
  archetype: Archetype
  subtype: Subtype
  sizeTier: SizeTier
  styleProfile: StyleProfile
  loopiness: number
  danger: number
  qualityProfile: GenerationQualityProfile
}

export interface CanvasDimensions {
  width: number
  height: number
}

export const FALLBACK_CANVAS_DIMENSIONS: Readonly<CanvasDimensions> = Object.freeze({
  width: 980,
  height: 720,
})

export interface ViewportFitGeometry {
  rooms?: readonly {
    bounds: { x: number; y: number; width: number; height: number }
  }[]
  corridors?: readonly {
    width?: number
    segments?: readonly {
      start: { x: number; y: number }
      end: { x: number; y: number }
    }[]
  }[]
}

export interface FittedViewport {
  x: number
  y: number
  zoom: number
}

const VIEWPORT_PADDING = 48
const MAX_VIEWPORT_ZOOM = 1

// Keep these presentation bounds aligned with the normal, unselected MapCanvas skin.
const ROOM_BORDER_WIDTH = 2.5
const ROOM_SHADOW_OFFSET_X = 5
const ROOM_SHADOW_OFFSET_Y = 7
const CORRIDOR_MIN_FLOOR_WIDTH = 14
const CORRIDOR_MAX_FLOOR_WIDTH = 28
const CORRIDOR_DEFAULT_FLOOR_WIDTH = 20
const CORRIDOR_WALL_WIDTH_ADDITION = 8
const CORRIDOR_SHADOW_WIDTH_ADDITION = 12
const CORRIDOR_SHADOW_OFFSET_X = 5
const CORRIDOR_SHADOW_OFFSET_Y = 7

export function fitViewportForEditorData(
  editorData: ViewportFitGeometry,
  canvas: CanvasDimensions,
): FittedViewport {
  const hasValidCanvasDimensions = Number.isFinite(canvas.width) && canvas.width > 0
    && Number.isFinite(canvas.height) && canvas.height > 0
  const effectiveCanvas = hasValidCanvasDimensions
    ? canvas
    : FALLBACK_CANVAS_DIMENSIONS
  const { width: canvasWidth, height: canvasHeight } = effectiveCanvas
  const points: Array<{ x: number; y: number }> = []
  for (const room of editorData.rooms ?? []) {
    const borderRadius = ROOM_BORDER_WIDTH / 2
    points.push({
      x: room.bounds.x - borderRadius,
      y: room.bounds.y - borderRadius,
    })
    points.push({
      x: room.bounds.x + room.bounds.width + Math.max(borderRadius, ROOM_SHADOW_OFFSET_X),
      y: room.bounds.y + room.bounds.height + Math.max(borderRadius, ROOM_SHADOW_OFFSET_Y),
    })
  }
  for (const corridor of editorData.corridors ?? []) {
    const floorWidth = Math.min(
      Math.max(corridor.width || CORRIDOR_DEFAULT_FLOOR_WIDTH, CORRIDOR_MIN_FLOOR_WIDTH),
      CORRIDOR_MAX_FLOOR_WIDTH,
    )
    const wallRadius = (floorWidth + CORRIDOR_WALL_WIDTH_ADDITION) / 2
    const shadowRadius = (floorWidth + CORRIDOR_SHADOW_WIDTH_ADDITION) / 2
    const left = Math.min(-wallRadius, CORRIDOR_SHADOW_OFFSET_X - shadowRadius)
    const right = Math.max(wallRadius, CORRIDOR_SHADOW_OFFSET_X + shadowRadius)
    const top = Math.min(-wallRadius, CORRIDOR_SHADOW_OFFSET_Y - shadowRadius)
    const bottom = Math.max(wallRadius, CORRIDOR_SHADOW_OFFSET_Y + shadowRadius)
    for (const segment of corridor.segments ?? []) {
      points.push(
        { x: segment.start.x + left, y: segment.start.y + top },
        { x: segment.start.x + right, y: segment.start.y + bottom },
        { x: segment.end.x + left, y: segment.end.y + top },
        { x: segment.end.x + right, y: segment.end.y + bottom },
      )
    }
  }

  if (points.length === 0) {
    return { x: canvasWidth / 2, y: canvasHeight / 2, zoom: 1 }
  }

  const minX = Math.min(...points.map(point => point.x))
  const minY = Math.min(...points.map(point => point.y))
  const maxX = Math.max(...points.map(point => point.x))
  const maxY = Math.max(...points.map(point => point.y))
  const width = Math.max(Number.MIN_VALUE, maxX - minX)
  const height = Math.max(Number.MIN_VALUE, maxY - minY)
  const availableWidth = Math.max(1, canvasWidth - VIEWPORT_PADDING * 2)
  const availableHeight = Math.max(1, canvasHeight - VIEWPORT_PADDING * 2)
  const zoom = Math.min(MAX_VIEWPORT_ZOOM, availableWidth / width, availableHeight / height)

  return {
    x: canvasWidth / 2 - (minX / 2 + maxX / 2) * zoom,
    y: canvasHeight / 2 - (minY / 2 + maxY / 2) * zoom,
    zoom,
  }
}

const PROFILE_LABELS = Object.freeze({
  draft: 'Draft',
  standard: 'Standard',
  polish: 'Polish',
}) satisfies Readonly<Record<GenerationQualityProfile, string>>

const PROFILE_IDS: readonly GenerationQualityProfile[] = Object.freeze([
  'draft',
  'standard',
  'polish',
])

export function getGenerationProfileOptions(
  size: MapSize,
): readonly GenerationProfileOption[] {
  return PROFILE_IDS.map(id => {
    const candidateCount = getCandidateCount(id, size)
    const candidateLabel = candidateCount === 1 ? 'candidate' : 'candidates'

    return {
      id,
      label: PROFILE_LABELS[id],
      candidateCount,
      description: `Hard-gate selection from ${candidateCount} ${candidateLabel}.`,
    }
  })
}

export function getGenerationProfilePresentation(
  size: MapSize,
  selectedSingleMapProfile: GenerationQualityProfile,
  galleryMode: boolean,
): GenerationProfilePresentation {
  const options = getGenerationProfileOptions(size)
  const activeProfile = galleryMode ? 'draft' : selectedSingleMapProfile

  return {
    options: options.map(option => ({
      ...option,
      active: option.id === activeProfile,
      disabled: galleryMode,
    })),
    description: galleryMode
      ? 'Gallery generates multiple Draft seeded variants, then ranks them.'
      : options.find(option => option.id === activeProfile)?.description ?? '',
  }
}
export type GalleryGenerationAttempt<T> =
  | { status: 'success'; value: T }
  | { status: 'failure'; reason: string }

export interface GalleryFailureSummary {
  failedCount: number
  totalCount: number
  allFailed: boolean
  reasonSummary: string
}

export interface GalleryAggregation<T> {
  successes: T[]
  failure: GalleryFailureSummary | null
}

export function aggregateGalleryAttempts<T>(
  attempts: readonly GalleryGenerationAttempt<T>[],
): GalleryAggregation<T> {
  const successes: T[] = []
  const reasonCounts = new Map<string, number>()

  for (const attempt of attempts) {
    if (attempt.status === 'success') {
      successes.push(attempt.value)
      continue
    }

    const reason = attempt.reason.trim() || 'Generation failed'
    reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1)
  }

  if (reasonCounts.size === 0) return { successes, failure: null }

  const reasonSummary = [...reasonCounts.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([reason, count]) => `${reason} (${count})`)
    .join('; ')
  const failedCount = attempts.length - successes.length

  return {
    successes,
    failure: {
      failedCount,
      totalCount: attempts.length,
      allFailed: successes.length === 0,
      reasonSummary,
    },
  }
}

export interface GalleryProjectInput {
  projectId: string
  deckId: string
  name: string
  description: string
  timestamp: string
  seed: string
  score: number
  editorData: EditorMapData
}

export function buildGalleryProject(input: GalleryProjectInput): MapProject {
  return {
    id: input.projectId,
    name: input.name,
    description: input.description,
    version: '1.0.0',
    createdAt: input.timestamp,
    updatedAt: input.timestamp,
    gridSize: 40,
    decks: [{
      id: input.deckId,
      name: 'Deck 1',
      level: 1,
      rooms: input.editorData.rooms,
      corridors: input.editorData.corridors,
      junctions: input.editorData.junctions ?? [],
      geometry: input.editorData.geometry,
      pressure: input.editorData.pressure,
    }],
    layers: [...DEFAULT_LAYERS],
    theme: MAP_THEMES[MapThemeId.Blueprint],
    metadata: { seed: input.seed, score: input.score },
  }
}


export function formatGallerySelectionSummary(
  score: number,
  paretoRank: number,
): string {
  return `Selection score: ${Math.round(score * 100)}% · Pareto ${paretoRank + 1}`
}

export function buildGenerationWorkerRequest(
  requestId: string,
  form: GenerationFormState,
): Extract<GenerationWorkerRequest, { type: 'GENERATE' }> {
  return {
    type: 'GENERATE',
    requestId,
    options: {
      seed: form.seed,
      archetype: form.archetype,
      subtype: form.subtype,
      sizeTier: form.sizeTier,
      styleProfile: form.styleProfile,
      loopiness: form.loopiness,
      danger: form.danger,
      qualityProfile: form.qualityProfile,
    },
  }
}
