import {
  getCandidateCount,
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
import type { MapJSONV2 } from '../../generators/mapJsonV2'
import type { MapDocumentV3 } from '../../domain/mapDocumentV3'
import type { FreighterHullPlan } from '../../domain/freighterHull'
import type { EditorHullPlan, FacilityHullPlan } from '../../domain/facilityHullPlan'
import { projectEnvelopeAuthoredV3ToV2 } from '../../domain/mapDocumentProjection'
import { normalizeEditorDocument, type EditorDocument } from '../../domain/editorDocument'
import { reifyGeneratedVerticalConnections } from '../../generation/generatedVerticalConnections'
import type { AcceptedGeneratedMapV2 } from '../../persistence/generatedMapV2Acceptance'

export interface AcceptedGenerationPreview {
  readonly payload: Readonly<MapJSONV2>
  readonly document: MapDocumentV3
  readonly applyDocument: EditorDocument
}

export function buildAcceptedGenerationPreview(
  accepted: AcceptedGeneratedMapV2,
  composition?: EditorHullPlan,
): AcceptedGenerationPreview {
  const projected = projectEnvelopeAuthoredV3ToV2(accepted.document)
  const document = reifyGeneratedVerticalConnections(accepted.payload, projected)
  if (composition && document.decks.length !== 1) throw new TypeError('A composed hull needs one deck')
  return Object.freeze({
    payload: accepted.payload,
    document: accepted.document,
    applyDocument: composition ? normalizeEditorDocument({ ...document, facilityCompositions: [{
      deckId: document.decks[0].id, ...composition,
    }] }) : document,
  })
}

export interface GenerationRunState {
  readonly epoch: number
  readonly active: null | { readonly mode: 'worker' | 'gallery'; readonly requestId?: string }
  readonly phase: 'idle' | 'generating' | 'accepting' | 'ready' | 'applying' | 'error' | 'closed'
  readonly preview: AcceptedGenerationPreview | null
  readonly gallery: readonly AcceptedGenerationPreview[]
  readonly error: string | null
  readonly progress: number
}

export type GenerationRunEvent =
  | { readonly type: 'START_WORKER'; readonly requestId: string }
  | { readonly type: 'START_GALLERY' }
  | { readonly type: 'PROGRESS'; readonly epoch: number; readonly value: number }
  | { readonly type: 'BEGIN_ACCEPTANCE'; readonly epoch: number }
  | { readonly type: 'ACCEPTED_PREVIEW'; readonly epoch: number; readonly preview: AcceptedGenerationPreview }
  | { readonly type: 'ACCEPTED_GALLERY'; readonly epoch: number; readonly previews: readonly AcceptedGenerationPreview[] }
  | { readonly type: 'RUN_FAILED'; readonly epoch: number; readonly message: string }
  | { readonly type: 'BEGIN_APPLY'; readonly accepted: AcceptedGenerationPreview }
  | { readonly type: 'APPLY_FAILED'; readonly message: string }
  | { readonly type: 'APPLY_SUCCEEDED' }
  | { readonly type: 'CANCEL' | 'CLOSE' | 'UNMOUNT' }

export type GenerationRunEffect =
  | { readonly type: 'TERMINATE_WORKER' }
  | { readonly type: 'POST_CANCEL'; readonly requestId: string }
  | { readonly type: 'CLEAR_INCOMPATIBLE_STATE' }
  | { readonly type: 'AUTHORIZE_APPLY' }
  | { readonly type: 'COMMIT_PREVIEW' | 'COMMIT_GALLERY' | 'COMMIT_APPLY' }

export interface GenerationRunStateMachine {
  snapshot(): GenerationRunState
  dispatch(event: GenerationRunEvent): readonly GenerationRunEffect[]
  isCurrent(epoch: number): boolean
}

const EMPTY_GALLERY: readonly AcceptedGenerationPreview[] = Object.freeze([])
const NO_EFFECTS: readonly GenerationRunEffect[] = Object.freeze([])

function freezeRunState(state: GenerationRunState): GenerationRunState {
  if (state.active !== null && !Object.isFrozen(state.active)) Object.freeze(state.active)
  if (!Object.isFrozen(state.gallery)) Object.freeze(state.gallery)
  return Object.freeze(state)
}

export function createGenerationRunStateMachine(): GenerationRunStateMachine {
  let state = freezeRunState({
    epoch: 0,
    active: null,
    phase: 'idle',
    preview: null,
    gallery: EMPTY_GALLERY,
    error: null,
    progress: 0,
  })
  const update = (next: GenerationRunState): void => { state = freezeRunState(next) }
  const currentRun = (epoch: number): boolean =>
    epoch === state.epoch && state.active !== null

  return {
    snapshot: () => state,
    isCurrent: epoch => epoch === state.epoch,
    dispatch(event) {
      switch (event.type) {
        case 'START_WORKER':
          update({
            ...state,
            epoch: state.epoch + 1,
            active: { mode: 'worker', requestId: event.requestId },
            phase: 'generating',
            preview: null,
            gallery: EMPTY_GALLERY,
            error: null,
            progress: 0,
          })
          return Object.freeze([{ type: 'TERMINATE_WORKER' }, { type: 'CLEAR_INCOMPATIBLE_STATE' }])
        case 'START_GALLERY':
          update({
            ...state,
            epoch: state.epoch + 1,
            active: { mode: 'gallery' },
            phase: 'generating',
            preview: null,
            gallery: EMPTY_GALLERY,
            error: null,
            progress: 0,
          })
          return Object.freeze([{ type: 'TERMINATE_WORKER' }, { type: 'CLEAR_INCOMPATIBLE_STATE' }])
        case 'PROGRESS':
          if (!currentRun(event.epoch) || state.phase !== 'generating') return NO_EFFECTS
          update({ ...state, progress: event.value })
          return NO_EFFECTS
        case 'BEGIN_ACCEPTANCE':
          if (!currentRun(event.epoch) || state.phase !== 'generating') return NO_EFFECTS
          update({ ...state, phase: 'accepting' })
          return NO_EFFECTS
        case 'ACCEPTED_PREVIEW':
          if (
            !currentRun(event.epoch)
            || state.phase !== 'accepting'
            || state.active?.mode !== 'worker'
          ) return NO_EFFECTS
          update({ ...state, active: null, phase: 'ready', preview: event.preview, error: null })
          return Object.freeze([{ type: 'COMMIT_PREVIEW' }])
        case 'ACCEPTED_GALLERY':
          if (
            !currentRun(event.epoch)
            || state.phase !== 'accepting'
            || state.active?.mode !== 'gallery'
          ) return NO_EFFECTS
          update({
            ...state,
            active: null,
            phase: 'ready',
            gallery: [...event.previews],
            error: null,
          })
          return Object.freeze([{ type: 'COMMIT_GALLERY' }])
        case 'RUN_FAILED':
          if (!currentRun(event.epoch)) return NO_EFFECTS
          update({ ...state, active: null, phase: 'error', error: event.message })
          return NO_EFFECTS
        case 'BEGIN_APPLY':
          if (
            (state.preview !== event.accepted && !state.gallery.includes(event.accepted))
            || (state.phase !== 'ready' && state.phase !== 'error')
          ) {
            return NO_EFFECTS
          }
          update({ ...state, phase: 'applying', error: null })
          return Object.freeze([{ type: 'AUTHORIZE_APPLY' }])
        case 'APPLY_FAILED':
          if (state.phase !== 'applying') return NO_EFFECTS
          update({ ...state, phase: 'error', error: event.message })
          return NO_EFFECTS
        case 'APPLY_SUCCEEDED':
          if (state.phase !== 'applying') return NO_EFFECTS
          update({ ...state, phase: 'ready', preview: null, gallery: EMPTY_GALLERY, error: null })
          return Object.freeze([{ type: 'COMMIT_APPLY' }])
        case 'CANCEL':
        case 'CLOSE':
        case 'UNMOUNT': {
          const effects: GenerationRunEffect[] = []
          if (state.active?.mode === 'worker' && state.active.requestId !== undefined) {
            effects.push({ type: 'POST_CANCEL', requestId: state.active.requestId })
          }
          effects.push({ type: 'TERMINATE_WORKER' }, { type: 'CLEAR_INCOMPATIBLE_STATE' })
          update({
            epoch: state.epoch + 1,
            active: null,
            phase: event.type === 'CANCEL' ? 'idle' : 'closed',
            preview: null,
            gallery: EMPTY_GALLERY,
            error: null,
            progress: 0,
          })
          return Object.freeze(effects)
        }
      }
    },
  }
}

export interface GenerationPanelEffectHandlers {
  readonly terminateWorker: () => void
  readonly postCancel: (requestId: string) => void
  readonly clearIncompatibleState: () => void
}

export function dispatchGenerationPanelEvent(
  machine: GenerationRunStateMachine,
  event: GenerationRunEvent,
  handlers: GenerationPanelEffectHandlers,
): readonly GenerationRunEffect[] {
  const effects = machine.dispatch(event)
  for (const effect of effects) {
    if (effect.type === 'TERMINATE_WORKER') handlers.terminateWorker()
    if (effect.type === 'POST_CANCEL') handlers.postCancel(effect.requestId)
    if (effect.type === 'CLEAR_INCOMPATIBLE_STATE') handlers.clearIncompatibleState()
  }
  return effects
}

export function runAuthorizedGenerationApply<T>(
  machine: GenerationRunStateMachine,
  accepted: AcceptedGenerationPreview,
  apply: () => T,
  getError: (result: T) => string | null,
): { readonly status: 'unauthorized' | 'failed' | 'applied'; readonly result?: T; readonly error?: string } {
  const authorization = machine.dispatch({ type: 'BEGIN_APPLY', accepted })
  if (!authorization.some(effect => effect.type === 'AUTHORIZE_APPLY')) {
    return { status: 'unauthorized' }
  }
  const result = apply()
  const error = getError(result)
  if (error !== null) {
    machine.dispatch({ type: 'APPLY_FAILED', message: error })
    return { status: 'failed', result, error }
  }
  const committed = machine.dispatch({ type: 'APPLY_SUCCEEDED' })
  if (!committed.some(effect => effect.type === 'COMMIT_APPLY')) {
    return { status: 'unauthorized', result }
  }
  return { status: 'applied', result }
}

export function parseCurrentGenerationWorkerResponse<T>(input: {
  readonly machine: GenerationRunStateMachine
  readonly epoch: number
  readonly requestId: string
  readonly activeRequestId: string | null
  readonly value: unknown
  readonly parse: (value: unknown) => T
}): T | null {
  if (
    input.activeRequestId !== input.requestId
    || !input.machine.isCurrent(input.epoch)
    || input.machine.snapshot().active?.requestId !== input.requestId
  ) return null
  try {
    return input.parse(input.value)
  } catch (error) {
    input.machine.dispatch({
      type: 'RUN_FAILED',
      epoch: input.epoch,
      message: error instanceof Error ? error.message : 'Invalid worker response',
    })
    throw error
  }
}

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
  decks: number | 'auto'
  qualityProfile: GenerationQualityProfile
  freighterHull?: FreighterHullPlan
  facilityHull?: FacilityHullPlan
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
  editorData: {
    rooms: MapProject['decks'][number]['rooms']
    corridors: MapProject['decks'][number]['corridors']
    junctions?: MapProject['decks'][number]['junctions']
    geometry?: MapProject['decks'][number]['geometry']
    pressure?: MapProject['decks'][number]['pressure']
  }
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
      decks: form.decks,
      qualityProfile: form.qualityProfile,
      ...(form.freighterHull ? { freighterHull: form.freighterHull } : {}),
      ...(form.facilityHull ? { facilityHull: form.facilityHull } : {}),
    },
  }
}
