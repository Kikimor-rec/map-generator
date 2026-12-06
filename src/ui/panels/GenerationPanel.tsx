/**
 * Generation Panel
 * UI for configuring and running the procedural map generator
 */

import { useState, useCallback, useRef, useEffect, useMemo } from 'react'
import { useEditor, actions } from '@store/EditorContext'
import { applyGeneratedMapToEditor } from '@store/editorDocumentController'
import { useEditorStore } from '@store/editorStore'
import {
  generateMap,
  deriveGridCandidateSeed,
  ARCHETYPE_CONFIGS,
  type GeneratorOptions,
  type Archetype,
  type Subtype,
  type SizeTier,
  type StyleProfile,
  type GenerationQualityProfile,
  type CandidateSelectionObjectives,
} from '@generators/index'
import { createCandidateAcceptanceSession, acceptGeneratedMapV2 } from '../../persistence/generatedMapV2Acceptance'
import { createGalleryProductionGenerationDependencies } from '../../generation/productionGenerationDependencies'
import { projectCanonicalDocumentForCanvas } from '../canvas/canonicalCanvasProjection'
import { exportCanonicalDeckSvg, fitCanonicalSceneBounds } from '../export/canonicalSceneExport'
import { parseGenerationWorkerResponse } from '../../workers/generationProtocol'
import type { FacilityHullPlan } from '../../domain/facilityHullPlan'
import { DEFAULT_SHIP_HULL } from '../../domain/shipHull'
import { DEFAULT_STATION_HULL } from '../../domain/stationHull'
import { FacilityHullComposer, compositionSections } from './FacilityHullComposer'
import {
  aggregateGalleryAttempts,
  type GalleryFailureSummary,
  type GalleryGenerationAttempt,
  buildGenerationWorkerRequest,
  FALLBACK_CANVAS_DIMENSIONS,
  formatGallerySelectionSummary,
  getGenerationProfilePresentation,
  type CanvasDimensions,
  buildAcceptedGenerationPreview,
  createGenerationRunStateMachine,
  dispatchGenerationPanelEvent,
  parseCurrentGenerationWorkerResponse,
  runAuthorizedGenerationApply,
  type AcceptedGenerationPreview,
} from './generationPanelModel'

// TYPES
interface GenerationPanelProps {
  isOpen: boolean
  onClose: () => void
}

interface GenerationState {
  isGenerating: boolean
  lastSeed: string | null
  lastTiming: number | null
  error: string | null
  progress: number
}
interface GalleryVariant {
  candidateIndex: number
  seed: string
  score: number
  paretoRank: number
  objectives?: CandidateSelectionObjectives
  roomCount: number
  corridorCount: number
  accepted: AcceptedGenerationPreview
  data: ReturnType<typeof projectCanonicalDocumentForCanvas>
}


function GeneratedMapPreview({ document, deckId, compact = false, expanded = false }: {
  document: AcceptedGenerationPreview['applyDocument']
  deckId?: string
  compact?: boolean
  expanded?: boolean
}) {
  const source = useMemo(() => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(exportCanonicalDeckSvg(document, deckId, {
    includeRoomKey: false, theme: expanded ? 'print' : 'blueprint', compositionOverview: expanded,
  }).svg)}`, [document, deckId, expanded])
  if (!expanded) return <img src={source} alt="Generated map preview" className={`w-full rounded bg-space-900 object-contain ${compact ? 'h-32' : 'h-64'}`} />

  const deck = document.decks.find(value => value.id === deckId) ?? document.decks[0]
  return <div className="grid gap-3 rounded bg-slate-50 p-3 text-slate-900 sm:grid-cols-[minmax(0,1fr)_10rem]">
    <img src={source} alt="Composed deck plan" className="h-[min(48vh,420px)] w-full object-contain" />
    <ol aria-label="Deck room key" className="space-y-1.5 self-center text-xs">
      {deck.rooms.map((room, index) => <li className="flex gap-2" key={room.id}>
        <span className="font-mono text-slate-500">{String(index + 1).padStart(2, '0')}</span>
        <span>{room.name}</span>
      </li>)}
    </ol>
  </div>
}

// CONSTANTS
const SIZE_TIERS: Array<{ value: SizeTier; label: string; description: string }> = [
  { value: 'xs', label: 'XS', description: 'Compact deck' },
  { value: 'sm', label: 'S', description: 'Small deck' },
  { value: 'md', label: 'M', description: 'Medium deck' },
  { value: 'lg', label: 'L', description: 'Large deck' },
  { value: 'xl', label: 'XL', description: 'Huge deck' },
]

const STYLE_PROFILES: Array<{ value: StyleProfile; label: string }> = [
  { value: 'utilitarian', label: 'Utilitarian' },
  { value: 'military', label: 'Military' },
  { value: 'luxury', label: 'Luxury' },
  { value: 'industrial', label: 'Industrial' },
  { value: 'organic', label: 'Organic' },
  { value: 'alien', label: 'Alien' },
  { value: 'realism', label: 'Realism' },
  { value: 'futurism', label: 'Futurism' },
]

function getCanvasDimensions(): CanvasDimensions {
  const bounds = document.querySelector<HTMLElement>('.canvas-container')
    ?.getBoundingClientRect()
  return bounds && Number.isFinite(bounds.width) && bounds.width > 0
    && Number.isFinite(bounds.height) && bounds.height > 0
    ? { width: bounds.width, height: bounds.height }
    : FALLBACK_CANVAS_DIMENSIONS
}

function generatedApplyError(
  result: ReturnType<typeof applyGeneratedMapToEditor>
): string | null {
  return result.status === 'ready' || result.status === 'noop' ? null : result.message
}

function applyGeneratedMap(document: AcceptedGenerationPreview['applyDocument']) {
  return applyGeneratedMapToEditor(useEditorStore, document)
}

export function GenerationPanel({ isOpen, onClose }: GenerationPanelProps) {
  const autoFurnish = useEditorStore(value => value.autoFurnishNewRooms)
  const savedComposition = useEditorStore(value => value.document?.facilityCompositions?.find(entry => entry.deckId === value.activeDeckId))
  const { dispatch } = useEditor()
  const activeRequestIdRef = useRef<string | null>(null)
  const galleryRunIdRef = useRef(0)
  const runMachineRef = useRef(createGenerationRunStateMachine())
  const workerRef = useRef<Worker | null>(null)

  // Generation options
  const [archetype, setArchetype] = useState<Archetype>('ship')
  const [subtype, setSubtype] = useState<Subtype>('explorer')
  const [sizeTier, setSizeTier] = useState<SizeTier>('md')
  const [styleProfile, setStyleProfile] = useState<StyleProfile>('utilitarian')
  const [loopiness, setLoopiness] = useState(0.5)
  const [danger, setDanger] = useState(0.3)
  const [decks, setDecks] = useState<number | 'auto'>(1)
  const [seed, setSeed] = useState('')
  const [composition, setComposition] = useState<FacilityHullPlan | null>(null)
  const [selectedSections, setSelectedSections] = useState<readonly string[]>([])
  const compositionReady = !composition || compositionSections(composition.kind).every(section => selectedSections.includes(section.kind))

  const [qualityProfile, setQualityProfile] =
    useState<GenerationQualityProfile>('standard')
  // Gallery mode - generate multiple variants
  const [galleryMode, setGalleryMode] = useState(false)
  const [variantCount, setVariantCount] = useState(4)
  const [variants, setVariants] = useState<GalleryVariant[]>([])
  const [galleryFailure, setGalleryFailure] =
    useState<GalleryFailureSummary | null>(null)
  const [selectedVariant, setSelectedVariant] = useState<number | null>(null)
  const [galleryDeckId, setGalleryDeckId] = useState<string | null>(null)

  // Generation state
  const [genState, setGenState] = useState<GenerationState>({
    isGenerating: false,
    lastSeed: null,
    lastTiming: null,
    error: null,
    progress: 0,
  })
  const [showSlowIndicator, setShowSlowIndicator] = useState(false)
  const [plainStatus, setPlainStatus] = useState<string | null>(null)
  const [previewDeckId, setPreviewDeckId] = useState<string | null>(null)

  // 3-tier parameter disclosure
  const [showLevel2, setShowLevel2] = useState(false)

  // Seed history (persist in localStorage)
  const [seedHistory, setSeedHistory] = useState<Array<{
    seed: string
    archetype: Archetype
    roomCount: number
    timestamp: number
  }>>(() => {
    try {
      const saved = localStorage.getItem('scifi-map-seed-history')
      return saved ? JSON.parse(saved) : []
    } catch { return [] }
  })

  // Preview mode: generate but don't apply yet
  const [previewData, setPreviewData] = useState<{
    accepted: AcceptedGenerationPreview
    seed: string
    roomCount: number
    corridorCount: number
    data: ReturnType<typeof projectCanonicalDocumentForCanvas>
    diagnostics: {
      connectedRoomPercent?: number
      isolatedRooms?: number
      junctionCount?: number
      deadEndRatio?: number
      aestheticStatus?: 'pass' | 'warning' | 'error'
      aestheticViolationCodes?: readonly string[]
      hullUtilizationPercent?: number
      corridorTurnRatio?: number
      clusteredJunctionPairs?: number
      ambiguousDoorCount?: number
      doorMetadataMismatchCount?: number
      candidateSelection?: AcceptedGenerationPreview['payload']['meta']['candidateSelection']
      facilityStructureStatus?: 'pass' | 'warning' | 'error'
      facilityStructureViolationCodes?: readonly string[]
      silhouetteFitScore?: number
      hullSymmetryPercent?: number
      structuralVoidCount?: number
      pressureStatus?: 'pass' | 'warning' | 'error'
      pressureViolationCodes?: readonly string[]
      airlockRoomCount?: number
      validAirlockRoomCount?: number
      unresolvedExteriorHatchCount?: number
      exteriorHatchCount?: number
      pressureCompartmentCount?: number
      interlockGroupCount?: number
      invalidInterlockGroupCount?: number
    }
  } | null>(null)

  const dispatchPanelEvent = useCallback((event: Parameters<typeof dispatchGenerationPanelEvent>[1]) =>
    dispatchGenerationPanelEvent(runMachineRef.current, event, {
      terminateWorker: () => {
        workerRef.current?.terminate()
        workerRef.current = null
        activeRequestIdRef.current = null
      },
      postCancel: requestId => {
        workerRef.current?.postMessage({ type: 'CANCEL', requestId })
      },
      clearIncompatibleState: () => {
        setPreviewData(null)
        setPreviewDeckId(null)
        setVariants([])
        setSelectedVariant(null)
        setGalleryDeckId(null)
        setGalleryFailure(null)
      },
    }), [])

  const changeCompositionSource = (draft: FacilityHullPlan | null, useAllSections = false) => {
    dispatchPanelEvent({ type: 'CANCEL' })
    setGalleryMode(false)
    setGenState(state => ({ ...state, error: null, lastSeed: null }))
    setComposition(draft)
    setSelectedSections(draft && useAllSections ? compositionSections(draft.kind).map(section => section.kind) : [])
  }

  const loadSavedHull = () => {
    if (!savedComposition) return
    const draft: FacilityHullPlan = savedComposition.kind === 'freighter-v1'
      ? { kind: 'ship-v1', plan: { subtype: 'freighter', span: savedComposition.plan.cargoLength, dockingSide: savedComposition.plan.dockingSide } }
      : { kind: savedComposition.kind, plan: savedComposition.plan } as FacilityHullPlan
    changeCompositionSource(draft, true)
  }

  // Available subtypes
  const availableSubtypes = ARCHETYPE_CONFIGS[archetype].subtypes
  const generationProfilePresentation = getGenerationProfilePresentation(
    sizeTier,
    qualityProfile,
    galleryMode,
  )

  const handleArchetypeChange = useCallback((newArchetype: Archetype) => {
    setArchetype(newArchetype)
    const subtypes = ARCHETYPE_CONFIGS[newArchetype].subtypes
    if (subtypes.length > 0) {
      setSubtype(subtypes[0].id as Subtype)
    }
  }, [])

  const generateRandomSeed = useCallback(() => {
    const newSeed = Math.random().toString(36).substring(2, 10).toUpperCase()
    setSeed(newSeed)
    return newSeed
  }, [])

  // Save seed to history
  const addToSeedHistory = useCallback((seedVal: string, roomCount: number) => {
    setSeedHistory(prev => {
      const sourceArchetype = composition?.kind === 'station-v1' ? 'station' : composition ? 'ship' : archetype
      const entry = { seed: seedVal, archetype: sourceArchetype, roomCount, timestamp: Date.now() }
      const updated = [entry, ...prev.filter(h => h.seed !== seedVal)].slice(0, 10)
      try { localStorage.setItem('scifi-map-seed-history', JSON.stringify(updated)) } catch {}
      return updated
    })
  }, [archetype, composition])

  // Apply preview to editor
  const handleApplyPreview = useCallback(() => {
    if (!previewData) return
    const applied = runAuthorizedGenerationApply(
      runMachineRef.current,
      previewData.accepted,
      () => applyGeneratedMap(previewData.accepted.applyDocument),
      generatedApplyError,
    )
    if (applied.status === 'unauthorized') return
    if (applied.status === 'failed') {
      setGenState(state => ({
        ...state,
        error: applied.error ?? 'Apply failed',
      }))
      return
    }
    const viewport = fitCanonicalSceneBounds(exportCanonicalDeckSvg(previewData.accepted.applyDocument).mapBounds, getCanvasDimensions())
    useEditorStore.getState().setViewport(viewport)
    dispatch(actions.setViewport(viewport))
    addToSeedHistory(previewData.seed, previewData.roomCount)
    setPreviewData(null)
    onClose()
  }, [previewData, dispatch, onClose, addToSeedHistory])

  const handleDiscardPreview = useCallback(() => {
    setPreviewData(null)
  }, [])

  const resultRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!genState.isGenerating && (previewData || variants.length > 0)) {
      resultRef.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [genState.isGenerating, previewData, variants])

  // Long-running indicator
  useEffect(() => {
    let timer: number | undefined
    if (genState.isGenerating) {
      timer = window.setTimeout(() => setShowSlowIndicator(true), 1000)
      setPlainStatus('Generating...')
    } else {
      setShowSlowIndicator(false)
      setPlainStatus(null)
    }
    return () => {
      if (timer) window.clearTimeout(timer)
    }
  }, [genState.isGenerating])

  // Simulated progress keeps the bar moving up to 90% between worker updates.
  useEffect(() => {
    if (!genState.isGenerating) return
    const timer = window.setInterval(() => {
      setGenState(s => {
        if (!s.isGenerating) return s
        const next = Math.min(90, s.progress + 3)
        return { ...s, progress: next }
      })
    }, 250)
    return () => window.clearInterval(timer)
  }, [genState.isGenerating])

  // Run generation
  const handleGenerate = useCallback(async () => {
    if (!compositionReady) return
    setGenState(s => ({
      ...s,
      isGenerating: true,
      error: null,
      progress: 0,
    }))
    setPlainStatus(null)

    const useSeed = seed.trim() || generateRandomSeed()
    
    // Initialize Worker
    const requestId = crypto.randomUUID()
    dispatchPanelEvent({ type: 'START_WORKER', requestId })
    activeRequestIdRef.current = requestId
    const runEpoch = runMachineRef.current.snapshot().epoch

    try {
      const worker = new Worker(new URL('../../workers/generation.worker.ts', import.meta.url), { type: 'module' });
      workerRef.current = worker;

      worker.onmessage = (event: MessageEvent<unknown>) => {
        let message
        try {
          message = parseCurrentGenerationWorkerResponse({
            machine: runMachineRef.current,
            epoch: runEpoch,
            requestId,
            activeRequestId: activeRequestIdRef.current,
            value: event.data,
            parse: parseGenerationWorkerResponse,
          })
        } catch (error) {
          worker.terminate()
          workerRef.current = null
          activeRequestIdRef.current = null
          setGenState(state => ({
            ...state,
            isGenerating: false,
            error: error instanceof Error ? error.message : 'Invalid worker response',
          }))
          return
        }
        if (message === null || message.requestId !== requestId) return

        if (message.type === 'PROGRESS') {
          runMachineRef.current.dispatch({ type: 'PROGRESS', epoch: runEpoch, value: message.progress })
          setGenState(s => ({
            ...s,
            progress: message.progress,
          }))
          setPlainStatus(message.stage)
        } else if (message.type === 'COMPLETE') {
          runMachineRef.current.dispatch({
            type: 'BEGIN_ACCEPTANCE',
            epoch: runEpoch,
          })
          try {
            const result = acceptGeneratedMapV2(message.map)
            if (!result.success) {
              throw new Error(result.diagnostics.map(item => `${item.path}: ${item.message}`).join('; '))
            }
            const accepted = buildAcceptedGenerationPreview(result.accepted, composition ?? undefined)
            const effects = runMachineRef.current.dispatch({
              type: 'ACCEPTED_PREVIEW',
              epoch: runEpoch,
              preview: accepted,
            })
            if (!effects.some(effect => effect.type === 'COMMIT_PREVIEW')) return
            const editorData = projectCanonicalDocumentForCanvas(accepted.applyDocument)
            const mapData = accepted.payload
            const metaData = {
              generator: 'procedural',
              seed: mapData.meta.seed,
              masterSeed: mapData.meta.candidateSelection?.masterSeed ?? useSeed,
              archetype, subtype,
              candidatesEvaluated: mapData.meta.candidateSelection?.evaluatedCandidates ?? 1,
              candidateSelection: mapData.meta.candidateSelection,
              ttrpgMetrics: mapData.meta.ttrpgMetrics
            };

            // Preview mode: show result before applying
            setPreviewData({
              accepted,
              seed: metaData.seed,
              roomCount: editorData.decks.reduce((count, deck) => count + deck.rooms.length, 0),
              corridorCount: editorData.decks.reduce((count, deck) => count + deck.corridors.length, 0),
              data: editorData,
              diagnostics: {
                connectedRoomPercent: metaData.ttrpgMetrics?.connectedRoomPercent,
                isolatedRooms: metaData.ttrpgMetrics?.isolatedRooms,
                junctionCount: metaData.ttrpgMetrics?.junctionCount,
                deadEndRatio: metaData.ttrpgMetrics?.deadEndRatio,
                aestheticStatus: metaData.ttrpgMetrics?.aestheticStatus,
                aestheticViolationCodes: metaData.ttrpgMetrics?.aestheticViolationCodes,
                hullUtilizationPercent: metaData.ttrpgMetrics?.hullUtilizationPercent,
                corridorTurnRatio: metaData.ttrpgMetrics?.corridorTurnRatio,
                clusteredJunctionPairs: metaData.ttrpgMetrics?.clusteredJunctionPairs,
                ambiguousDoorCount: metaData.ttrpgMetrics?.ambiguousDoorCount,
                doorMetadataMismatchCount: metaData.ttrpgMetrics?.doorMetadataMismatchCount,
                candidateSelection: metaData.candidateSelection,
                facilityStructureStatus: metaData.ttrpgMetrics?.facilityStructureStatus,
                facilityStructureViolationCodes: metaData.ttrpgMetrics?.facilityStructureViolationCodes,
                silhouetteFitScore: metaData.ttrpgMetrics?.silhouetteFitScore,
                hullSymmetryPercent: metaData.ttrpgMetrics?.hullSymmetryPercent,
                structuralVoidCount: metaData.ttrpgMetrics?.structuralVoidCount,
                pressureStatus: metaData.ttrpgMetrics?.pressureStatus,
                pressureViolationCodes: metaData.ttrpgMetrics?.pressureViolationCodes,
                airlockRoomCount: metaData.ttrpgMetrics?.airlockRoomCount,
                validAirlockRoomCount: metaData.ttrpgMetrics?.validAirlockRoomCount,
                exteriorHatchCount: metaData.ttrpgMetrics?.exteriorHatchCount,
                pressureCompartmentCount: metaData.ttrpgMetrics?.pressureCompartmentCount,
                interlockGroupCount: metaData.ttrpgMetrics?.interlockGroupCount,
                invalidInterlockGroupCount: metaData.ttrpgMetrics?.invalidInterlockGroupCount,
                unresolvedExteriorHatchCount: metaData.ttrpgMetrics?.unresolvedExteriorHatchCount,
              },
            })
            setPreviewDeckId(accepted.applyDocument.decks[0]?.id ?? null)
            addToSeedHistory(useSeed, editorData.decks.reduce((count, deck) => count + deck.rooms.length, 0))

            setGenState({
              isGenerating: false,
              lastSeed: useSeed,
              lastTiming: null,
              error: null,
              progress: 100,
            })
            setPlainStatus(null)

          } catch (err: any) {
            runMachineRef.current.dispatch({
              type: 'RUN_FAILED',
              epoch: runEpoch,
              message: err.message,
            })
            setGenState(s => ({ ...s, isGenerating: false, error: err.message }))
          }

          worker.terminate();
          workerRef.current = null;
          activeRequestIdRef.current = null;

        } else if (message.type === 'ERROR') {
          runMachineRef.current.dispatch({ type: 'RUN_FAILED', epoch: runEpoch, message: message.message })
          setGenState(s => ({ ...s, isGenerating: false, error: message.message }));
          worker.terminate();
          workerRef.current = null;
          activeRequestIdRef.current = null;
        } else if (message.type === 'CANCELLED') {
          setGenState(s => ({ ...s, isGenerating: false, error: 'Cancelled' }));
          worker.terminate();
          workerRef.current = null;
          activeRequestIdRef.current = null;
        }
      };

      worker.onerror = () => {
        if (activeRequestIdRef.current !== requestId || !runMachineRef.current.isCurrent(runEpoch)) return
        runMachineRef.current.dispatch({
          type: 'RUN_FAILED',
          epoch: runEpoch,
          message: 'Generation worker failed',
        })
        setGenState(s => ({ ...s, isGenerating: false, error: 'Generation worker failed' }))
        worker.terminate()
        workerRef.current = null
        activeRequestIdRef.current = null
      }

      // Start
      worker.postMessage(buildGenerationWorkerRequest(requestId, composition ? {
        seed: useSeed,
        archetype: composition.kind === 'station-v1' ? 'station' : 'ship', subtype: composition.plan.subtype,
        sizeTier: composition.plan.span === 'extended' ? 'md' : 'sm', styleProfile: 'utilitarian',
        loopiness: 0.5, danger: 0.3, decks: 1, qualityProfile: 'standard', facilityHull: composition,
      } : {
        seed: useSeed,
        archetype,
        subtype,
        sizeTier,
        styleProfile,
        loopiness,
        danger,
        decks,
        qualityProfile,
      }));

    } catch (error: any) {
      activeRequestIdRef.current = null
      setGenState(s => ({ ...s, isGenerating: false, error: error.message }));
    }

  }, [seed, archetype, subtype, sizeTier, styleProfile, loopiness, danger, decks, qualityProfile, composition, compositionReady, generateRandomSeed, addToSeedHistory, dispatchPanelEvent])

  const handleCancel = useCallback(() => {
    dispatchPanelEvent({ type: 'CANCEL' })
    galleryRunIdRef.current++
    setGenState(s => ({ ...s, isGenerating: false, error: 'Cancelled' }));
  }, [dispatchPanelEvent]);

  useEffect(() => {
    if (isOpen) return
    dispatchPanelEvent({ type: 'CLOSE' })
    galleryRunIdRef.current++
    setGenState(state => state.isGenerating
      ? { ...state, isGenerating: false, error: 'Cancelled' }
      : state)
  }, [isOpen, dispatchPanelEvent])

  useEffect(() => () => {
    dispatchPanelEvent({ type: 'UNMOUNT' })
  }, [dispatchPanelEvent])

  // Generate multiple raw variants, then rank them with the same evaluator as standard generation.
  const handleGenerateGallery = useCallback(async () => {
    const galleryRunId = ++galleryRunIdRef.current
    dispatchPanelEvent({ type: 'START_GALLERY' })
    const runEpoch = runMachineRef.current.snapshot().epoch
    setVariants([])
    setSelectedVariant(null)
    setGalleryDeckId(null)
    setPreviewData(null)
    setGalleryFailure(null)
    setGenState(s => ({ ...s, isGenerating: true, error: null, progress: 0 }))

    const attempts: GalleryGenerationAttempt<GalleryVariant>[] = []
    const masterSeed = seed.trim() || generateRandomSeed()

    // Use setTimeout to yield to UI thread between generations.
    const generateVariant = (index: number): Promise<void> => {
      return new Promise((resolve) => {
        setTimeout(() => {
          if (galleryRunIdRef.current !== galleryRunId || !runMachineRef.current.isCurrent(runEpoch)) {
            resolve()
            return
          }
          const variantSeed = deriveGridCandidateSeed(masterSeed, index)

          try {
            const options: GeneratorOptions = {
              seed: variantSeed,
              archetype,
              subtype,
              sizeTier,
              styleProfile,
              loopiness,
              danger,
              decks,
              qualityProfile: 'draft',
            }

            const session = createCandidateAcceptanceSession()
            const dependencies = createGalleryProductionGenerationDependencies(
              session,
              () => new Date().toISOString(),
            )
            const result = generateMap(options, dependencies)
            if (!result.success || !result.map) {
              throw new Error(result.issues.map(issue => issue.message).join(', ') || 'Generation failed')
            }

            const accepted = buildAcceptedGenerationPreview(session.resolve(result.map))
            const editorData = projectCanonicalDocumentForCanvas(accepted.applyDocument)
            const roomCount = editorData.decks.reduce((count, deck) => count + deck.rooms.length, 0)
            const corridorCount = editorData.decks.reduce((count, deck) => count + deck.corridors.length, 0)

            attempts.push({
              status: 'success',
              value: {
                candidateIndex: index,
                seed: variantSeed,
                score: 0,
                paretoRank: 0,
                roomCount,
                corridorCount,
                accepted,
                data: editorData,
              },
            })
          } catch (error: unknown) {
            const reason = error instanceof Error && error.message.trim().length > 0
              ? error.message
              : 'Generation failed'
            attempts.push({ status: 'failure', reason })
            console.warn(`Variant ${index + 1} failed:`, reason)
          }

          setGenState(s => ({ ...s, progress: ((index + 1) / variantCount) * 100 }))
          resolve()
        }, 10)
      })
    }

    for (let index = 0; index < variantCount; index++) {
      await generateVariant(index)
      if (galleryRunIdRef.current !== galleryRunId || !runMachineRef.current.isCurrent(runEpoch)) return
    }

    const galleryResult = aggregateGalleryAttempts(attempts)
    setGalleryFailure(galleryResult.failure)
    const failure = galleryResult.failure
    const successfulVariants = galleryResult.successes

    if (failure?.allFailed) {
      runMachineRef.current.dispatch({
        type: 'RUN_FAILED',
        epoch: runEpoch,
        message: `All ${failure.totalCount} gallery variants failed: ${failure.reasonSummary}`,
      })
      setGenState(s => ({
        ...s,
        isGenerating: false,
        progress: 100,
        error: `All ${failure.totalCount} gallery variants failed: ${failure.reasonSummary}`,
      }))
      return
    }

    const rankedVariants = successfulVariants
      .map(variant => {
        const selection = variant.accepted.payload.meta.candidateSelection
        return {
          ...variant,
          score: selection?.balancedScore ?? 0,
          paretoRank: selection?.paretoRank ?? 0,
          objectives: selection?.objectives,
        }
      })
      .sort((left, right) => right.score - left.score || left.candidateIndex - right.candidateIndex)

    runMachineRef.current.dispatch({ type: 'BEGIN_ACCEPTANCE', epoch: runEpoch })
    const effects = runMachineRef.current.dispatch({
      type: 'ACCEPTED_GALLERY',
      epoch: runEpoch,
      previews: rankedVariants.map(variant => variant.accepted),
    })
    if (!effects.some(effect => effect.type === 'COMMIT_GALLERY')) return
    setVariants(rankedVariants)
    setGenState(s => ({ ...s, isGenerating: false, progress: 100 }))
  }, [seed, archetype, subtype, sizeTier, styleProfile, loopiness, danger, decks, variantCount, generateRandomSeed, dispatchPanelEvent])

  // Apply selected variant
  const handleApplyVariant = useCallback((index: number) => {
    const variant = variants[index]
    if (!variant) return

    const applied = runAuthorizedGenerationApply(
      runMachineRef.current,
      variant.accepted,
      () => applyGeneratedMap(variant.accepted.applyDocument),
      generatedApplyError,
    )
    if (applied.status === 'unauthorized') return
    if (applied.status === 'failed') {
      setGenState(state => ({
        ...state,
        error: applied.error ?? 'Apply failed',
      }))
      return
    }
    const viewport = fitCanonicalSceneBounds(exportCanonicalDeckSvg(variant.accepted.applyDocument).mapBounds, getCanvasDimensions())
    useEditorStore.getState().setViewport(viewport)
    dispatch(actions.setViewport(viewport))
    setGenState(s => ({ ...s, lastSeed: variant.seed }))
    onClose()
  }, [variants, dispatch, onClose])


  if (!isOpen) return null

  return (
    <div role="dialog" aria-modal="true" aria-label="Map generator"
      className="fixed inset-0 bg-black/70 flex items-center justify-center z-50"
      onKeyDown={event => {
        event.stopPropagation()
        if (event.key === 'Escape') onClose()
      }}>
      <div className="panel w-full max-w-[720px] max-h-[85vh] overflow-hidden flex flex-col">
        <div className="panel-header flex items-center justify-between">
          <span>Map Generator</span>
          <button onClick={onClose} className="text-space-400 hover:text-white">
            X
          </button>
        </div>

        <div className="overflow-y-auto flex-1">
          <div className="p-4 space-y-3">
            <label className="block text-sm text-space-200">Layout source
              <select className="input mt-1" value={composition?.kind ?? 'procedural'}
                disabled={genState.isGenerating || Boolean(previewData)} onChange={event => {
                  const kind = event.target.value
                  changeCompositionSource(kind === 'ship-v1' ? { kind, plan: DEFAULT_SHIP_HULL }
                    : kind === 'station-v1' ? { kind, plan: DEFAULT_STATION_HULL } : null)
                }}>
                <option value="procedural">Procedural map</option>
                <option value="ship-v1">Compose ship hull</option>
                <option value="station-v1">Compose station hull</option>
              </select>
            </label>
            {savedComposition && !previewData && <button type="button" className="btn btn-secondary"
              disabled={genState.isGenerating} onClick={loadSavedHull}>Load saved hull</button>}
            {composition && !previewData && <FacilityHullComposer plan={composition} sections={selectedSections} disabled={genState.isGenerating}
              onPlanChange={setComposition} onSectionsChange={setSelectedSections} />}
            {/* ============ TIER 1: Essential Parameters ============ */}

            {/* Seed Input + History */}
            <div className="space-y-1">
              <label className="label" htmlFor="generation-seed">Seed</label>
              <div className="flex gap-2">
                <input
                  id="generation-seed"
                  autoFocus
                  type="text"
                  value={seed}
                  onChange={e => setSeed(e.target.value.toUpperCase())}
                  placeholder="Random seed"
                  className="input flex-1"
                />
                <button
                  onClick={generateRandomSeed}
                  className="btn btn-secondary"
                  title="Generate random seed"
                >
                  Random
                </button>
              </div>
              {/* Seed history */}
              {seedHistory.length > 0 && (
                <div className="flex gap-1 flex-wrap mt-1">
                  <span className="text-xs text-space-500">History:</span>
                  {seedHistory.slice(0, 5).map(h => (
                    <button
                      key={h.seed}
                      onClick={() => setSeed(h.seed)}
                      className={`text-xs px-2 py-0.5 rounded border transition-colors ${
                        seed === h.seed
                          ? 'bg-space-700 border-cyber-blue text-cyber-blue'
                          : 'bg-space-800 border-space-700 text-space-400 hover:border-space-500'
                      }`}
                      title={`${h.archetype} / ${h.roomCount} rooms`}
                    >
                      {h.seed}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <label className="flex items-start gap-2 text-xs text-space-300">
              <input type="checkbox" checked={autoFurnish} onChange={event => useEditorStore.getState().setAutoFurnishNewRooms(event.target.checked)} />
              <span>Furnish generated map <span className="text-space-500">— room interiors are added when the map is applied; manual editing remains available.</span></span>
            </label>

            {!composition && <>
            {/* Compact two-column layout */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-3">
                {/* Archetype Selection */}
                <div className="space-y-1">
                  <label className="label">Archetype</label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['ship', 'station', 'outpost'] as Archetype[]).map(arch => (
                      <button
                        key={arch}
                        onClick={() => handleArchetypeChange(arch)}
                        className={`px-3 py-2 rounded text-sm font-medium border transition-all ${archetype === arch
                          ? 'bg-space-700 border-cyber-blue text-cyber-blue'
                          : 'bg-space-800 border-space-600 text-space-300 hover:border-space-500'
                          }`}
                      >
                        {ARCHETYPE_CONFIGS[arch].label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Subtype Selection */}
                <div className="space-y-1">
                  <label className="label">Subtype</label>
                  <select
                    value={subtype}
                    onChange={e => setSubtype(e.target.value as Subtype)}
                    className="input w-full"
                  >
                    {availableSubtypes.map(st => (
                      <option key={st.id} value={st.id}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </div>

                {showLevel2 && (
                  <div className="space-y-1">
                    <label className="label">Style</label>
                    <select
                      value={styleProfile}
                      onChange={e => setStyleProfile(e.target.value as StyleProfile)}
                      className="input w-full"
                    >
                      {STYLE_PROFILES.map(sp => (
                        <option key={sp.value} value={sp.value}>
                          {sp.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="space-y-3">
                {/* Size Tier */}
                <div className="space-y-1">
                  <label className="label">Size</label>
                  <div className="grid grid-cols-5 gap-1">
                    {SIZE_TIERS.map(tier => (
                      <button
                        key={tier.value}
                        onClick={() => setSizeTier(tier.value)}
                        className={`px-2 py-2 rounded text-sm font-medium border transition-all ${sizeTier === tier.value
                          ? 'bg-space-700 border-cyber-blue text-cyber-blue'
                          : 'bg-space-800 border-space-600 text-space-300 hover:border-space-500'
                          }`}
                        title={tier.description}
                      >
                        {tier.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-space-400">
                    {SIZE_TIERS.find(t => t.value === sizeTier)?.description}
                  </p>
                </div>

                <div className="space-y-1">
                  <label className="label" htmlFor="generation-decks">Decks</label>
                  <select
                    id="generation-decks"
                    value={String(decks)}
                    onChange={event => setDecks(event.target.value === 'auto' ? 'auto' : Number(event.target.value))}
                    className="input w-full"
                  >
                    <option value="auto">Auto</option>
                    {Array.from({ length: 16 }, (_, index) => index + 1).map(count => (
                      <option key={count} value={count}>{count}</option>
                    ))}
                  </select>
                </div>

                {/* Generation Profile */}
                <div className="space-y-1">
                  <label className="label">Selection effort</label>
                  <div className="grid grid-cols-3 gap-1">
                    {generationProfilePresentation.options.map(profile => (
                      <button
                        key={profile.id}
                        onClick={() => setQualityProfile(profile.id)}
                        disabled={profile.disabled}
                        aria-pressed={profile.active}
                        className={`px-2 py-2 rounded text-sm font-medium border transition-all disabled:cursor-not-allowed disabled:opacity-60 ${profile.active
                          ? 'bg-space-700 border-cyber-blue text-cyber-blue'
                          : 'bg-space-800 border-space-600 text-space-300 hover:border-space-500'
                        }`}
                        title={galleryMode ? generationProfilePresentation.description : profile.description}
                      >
                        <span className="block">{profile.label}</span>
                        <span className="block text-[10px] font-normal">
                          {profile.candidateCount} {profile.candidateCount === 1 ? 'candidate' : 'candidates'}
                        </span>
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-space-400">
                    {generationProfilePresentation.description}
                  </p>
                </div>

                {/* ============ TIER 2: Secondary Parameters ============ */}
                {showLevel2 && (
                  <div className="space-y-1">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={galleryMode}
                        onChange={e => setGalleryMode(e.target.checked)}
                        className="w-4 h-4 accent-cyber-blue"
                      />
                      <span className="text-sm text-space-200">Gallery mode</span>
                    </label>
                    {galleryMode && (
                      <div className="flex items-center gap-2 mt-1">
                        <span className="text-xs text-space-400">Variants:</span>
                        {[2, 4, 6, 8].map(n => (
                          <button
                            key={n}
                            onClick={() => setVariantCount(n)}
                            className={`px-2 py-1 text-xs rounded ${variantCount === n
                              ? 'bg-cyber-blue text-white'
                              : 'bg-space-700 text-space-300 hover:bg-space-600'
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    )}
                    <p className="text-xs text-space-500">
                      {galleryMode ? `Generate ${variantCount} variants to compare` : 'Generate single map'}
                    </p>
                  </div>
                )}
                {/* Loopiness Slider */}
                <div className="space-y-1">
                  <div className="flex justify-between">
                    <label className="label">Connectivity</label>
                    <span className="text-xs text-space-400">{Math.round(loopiness * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.1"
                    value={loopiness}
                    onChange={e => setLoopiness(parseFloat(e.target.value))}
                    className="w-full"
                  />
                  <div className="flex justify-between text-xs text-space-500">
                    <span>Linear</span>
                    <span>Labyrinth</span>
                  </div>
                </div>

                {/* Danger Slider */}
                {showLevel2 && (
                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <label className="label">Danger</label>
                      <span className="text-xs text-space-400">{Math.round(danger * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.1"
                      value={danger}
                      onChange={e => setDanger(parseFloat(e.target.value))}
                      className="w-full"
                    />
                    <div className="flex justify-between text-xs text-space-500">
                      <span>Safe</span>
                      <span>Dangerous</span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Tier 2 toggle */}
            <button
              onClick={() => setShowLevel2(!showLevel2)}
              className="w-full py-2 px-3 text-sm text-left text-space-400 hover:text-space-200 border border-space-700 rounded hover:border-space-600 transition-colors flex justify-between items-center"
            >
              <span>{showLevel2 ? 'Less options' : 'More options (style, danger, gallery...)'}</span>
              <span className="text-xs">{showLevel2 ? '^' : 'v'}</span>
            </button>

            {/* Preview info */}
            <div className="p-3 bg-space-800 rounded border border-space-600 text-sm">
              <div className="text-space-400 mb-2">Preview:</div>
              <div className="text-space-200">
                <strong>{ARCHETYPE_CONFIGS[archetype].label}</strong> -{' '}
                {availableSubtypes.find(s => s.id === subtype)?.label}
                <br />
                <span className="text-xs text-space-400">
                  Size: {SIZE_TIERS.find(t => t.value === sizeTier)?.description} / Connectivity:{' '}
                  {Math.round(loopiness * 100)}%
                </span>
              </div>
            </div>

            {/* Error */}
            </>}
            {genState.error && (
              <div role="alert" className="p-3 bg-red-900/30 border border-red-700 rounded text-red-400 text-sm">
                {genState.error}
              </div>
            )}

            {/* Generation progress */}
            {genState.isGenerating && !galleryMode && (
              <div className="p-3 bg-space-800 border border-cyber-blue/30 rounded space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="inline-block w-2 h-2 bg-cyber-blue rounded-full animate-pulse" />
                    <span className="text-space-200 font-medium">{plainStatus || 'Generating...'}</span>
                  </div>
                  <span className="text-cyber-blue font-mono text-sm">{genState.progress.toFixed(0)}%</span>
                </div>
                <div className="h-2 bg-space-700 rounded overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-cyber-blue via-cyber-purple to-cyber-pink transition-all duration-500 ease-out"
                    style={{ width: `${Math.max(10, genState.progress)}%` }}
                  />
                </div>
                <div className="flex justify-between text-xs text-space-500">
                  <span className={genState.progress >= 15 ? 'text-cyber-blue' : ''}>Hull</span>
                  <span className={genState.progress >= 30 ? 'text-cyber-blue' : ''}>Zones</span>
                  <span className={genState.progress >= 45 ? 'text-cyber-blue' : ''}>Rooms</span>
                  <span className={genState.progress >= 60 ? 'text-cyber-blue' : ''}>Corridors</span>
                  <span className={genState.progress >= 85 ? 'text-cyber-blue' : ''}>Doors</span>
                  <span className={genState.progress >= 95 ? 'text-cyber-blue' : ''}>Done</span>
                </div>
                <div className="flex justify-end pt-2">
                  <button
                    onClick={handleCancel}
                    className="px-3 py-1 bg-red-900/50 hover:bg-red-800 text-red-200 text-xs rounded border border-red-800/50 transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
            {/* Gallery mode progress */}
            {genState.isGenerating && galleryMode && (
              <div className="p-3 bg-space-800 border border-space-600 rounded space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="text-space-300">
                    Generating variant {Math.ceil(genState.progress / 100 * variantCount)} of {variantCount}...
                  </span>
                  <span className="text-cyber-blue font-mono">
                    {genState.progress.toFixed(0)}%
                  </span>
                </div>
                <div className="h-2 bg-space-700 rounded overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-cyber-purple to-cyber-pink transition-all duration-300"
                    style={{ width: `${genState.progress}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-xs text-space-500">
                  <span className="flex items-center gap-2">
                    <span className="inline-block w-2 h-2 bg-cyber-blue rounded-full animate-pulse" />
                    Please wait...
                  </span>
                </div>
              </div>
            )}

            {/* Slow indicator for long-running jobs (>1s) */}
            {genState.isGenerating && showSlowIndicator && (
              <div className="p-2 bg-space-800 border border-space-700 rounded text-xs text-space-300 flex items-center justify-between">
                <span>Still generating... ({'>'}1s)</span>
                <span className="text-cyber-blue font-mono">{seed || genState.lastSeed}</span>
              </div>
            )}

            {/* Success info */}
            {genState.lastSeed && !genState.error && !genState.isGenerating && !galleryMode && (
              <div className="p-3 bg-green-900/30 border border-green-700 rounded text-green-400 text-sm">
                Done! Seed: <span className="font-mono">{genState.lastSeed}</span>
                {genState.lastTiming !== null && genState.lastTiming > 0 && (
                  <span className="text-green-500 ml-2">({genState.lastTiming.toFixed(0)}ms)</span>
                )}
              </div>
            )}

            {/* Gallery of Variants */}
            {galleryMode && variants.length > 0 && !genState.isGenerating && (
              <div ref={resultRef} className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-medium text-space-200">
                    Generated Variants ({variants.length})
                  </h3>
                  <span className="text-xs text-space-400">Click to select, double-click to apply</span>
                </div>
                {galleryFailure && !galleryFailure.allFailed && (
                  <div className="rounded border border-amber-500/50 bg-amber-500/10 p-2 text-xs text-amber-200">
                    {galleryFailure.failedCount} of {galleryFailure.totalCount} variants failed: {galleryFailure.reasonSummary}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2 max-h-64 overflow-y-auto">
                  {variants.map((v, i) => (
                    <div
                      key={v.seed}
                      role="button"
                      tabIndex={0}
                      aria-label={`Select variant ${i + 1}`}
                      onKeyDown={event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          setSelectedVariant(i)
                          setGalleryDeckId(v.accepted.applyDocument.decks[0]?.id ?? null)
                        }
                      }}
                      onClick={() => {
                        setSelectedVariant(i)
                        setGalleryDeckId(v.accepted.applyDocument.decks[0]?.id ?? null)
                      }}
                      onDoubleClick={() => handleApplyVariant(i)}
                      className={`p-3 rounded border cursor-pointer transition-all ${
                        selectedVariant === i
                          ? 'bg-space-700 border-cyber-blue'
                          : 'bg-space-800 border-space-600 hover:border-space-500'
                      }`}
                    >
                      <GeneratedMapPreview document={v.accepted.applyDocument} compact />
                      <div className="flex justify-between items-start mb-1 mt-2">
                        <span className="text-xs font-mono text-cyber-blue">{v.seed}</span>
                        {i === 0 && (
                          <span className="text-[10px] bg-cyber-green/20 text-cyber-green px-1 rounded">
                            Best
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-space-300">
                        {v.roomCount} rooms, {v.corridorCount} corridors
                      </div>
                      <div className="text-xs text-space-500">{v.accepted.applyDocument.decks.length} floors</div>
                      <div className="text-xs text-space-500">
                        {formatGallerySelectionSummary(v.score, v.paretoRank)}
                      </div>
                      {v.objectives && (
                        <div className="mt-1 text-[10px] text-space-500">
                          Route {(v.objectives.routeClarity * 100).toFixed(0)} · Hull {(v.objectives.hullUseFit * 100).toFixed(0)} · TTRPG {(v.objectives.ttrpgChoice * 100).toFixed(0)}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                {selectedVariant !== null && variants[selectedVariant] && (
                  <div className="rounded border border-cyber-blue/40 bg-space-800 p-3 space-y-2">
                    <div className="text-sm text-cyber-blue">Preview Variant {selectedVariant + 1}</div>
                    <div className="flex flex-wrap gap-1" aria-label="Gallery preview deck">
                      {variants[selectedVariant].accepted.applyDocument.decks.map(deck => (
                        <button
                          key={deck.id}
                          onClick={() => setGalleryDeckId(deck.id)}
                          className={`px-2 py-1 text-xs rounded ${galleryDeckId === deck.id ? 'bg-cyber-blue text-white' : 'bg-space-700 text-space-300'}`}
                        >
                          {deck.name}
                        </button>
                      ))}
                    </div>
                    <GeneratedMapPreview
                      document={variants[selectedVariant].accepted.applyDocument}
                      deckId={galleryDeckId ?? variants[selectedVariant].accepted.applyDocument.decks[0]?.id}
                    />
                    <button
                      onClick={() => handleApplyVariant(selectedVariant)}
                      className="w-full btn btn-cyber"
                    >
                      Apply Variant {selectedVariant + 1}
                    </button>
                  </div>
                )}
              </div>
            )}
            {/* Preview Result */}
            {previewData && !genState.isGenerating && (
              <div ref={resultRef} className="p-3 bg-space-800 border border-cyber-blue/40 rounded space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-cyber-blue">Map ready</span>
                  <span className="text-xs font-mono text-space-400">{previewData.seed}</span>
                </div>
                <div className="text-xs text-space-300">
                  {previewData.roomCount} rooms, {previewData.corridorCount} corridors
                </div>
                <div className="flex flex-wrap gap-1" aria-label="Preview deck">
                  {previewData.accepted.applyDocument.decks.map(deck => (
                    <button
                      key={deck.id}
                      onClick={() => setPreviewDeckId(deck.id)}
                      className={`px-2 py-1 text-xs rounded ${previewDeckId === deck.id ? 'bg-cyber-blue text-white' : 'bg-space-700 text-space-300'}`}
                    >
                      {deck.name}
                    </button>
                  ))}
                </div>
                {previewData.diagnostics.candidateSelection?.reasonCodes.includes('INCOMPLETE_ROOM_PROGRAM') && (
                  <p className="text-xs text-amber-200" role="status">
                    Some planned rooms could not fit. You can add rooms after applying this map.
                  </p>
                )}
                <GeneratedMapPreview document={previewData.accepted.applyDocument} deckId={previewDeckId ?? undefined} expanded={Boolean(composition)} />
                {composition && <p className="text-xs text-space-300">Applying replaces the current map. Undo restores the previous map.</p>}
                <details className="text-xs text-space-400">
                  <summary className="cursor-pointer py-2">Generation details</summary>
                <div className="grid grid-cols-2 gap-2 text-[11px] text-space-400">
                  <span>Connected: {previewData.diagnostics.connectedRoomPercent ?? '?'}%</span>
                  <span>Isolated: {previewData.diagnostics.isolatedRooms ?? '?'}</span>
                  <span>Junctions: {previewData.diagnostics.junctionCount ?? '?'}</span>
                  <span>Dead ends: {previewData.diagnostics.deadEndRatio ?? '?'}</span>
                </div>
                {previewData.diagnostics.candidateSelection && (
                  <div className="rounded border border-cyber-blue/40 bg-cyber-blue/10 p-2 text-[11px] text-space-300">
                    <div className="flex items-center justify-between font-medium text-cyber-blue">
                      <span>Candidate selection</span>
                      <span>
                        {previewData.diagnostics.candidateSelection.passedCandidates}/{previewData.diagnostics.candidateSelection.evaluatedCandidates} valid
                      </span>
                    </div>
                    <div className="mt-1 grid grid-cols-3 gap-1 text-space-400">
                      <span>Route {(previewData.diagnostics.candidateSelection.objectives.routeClarity * 100).toFixed(0)}</span>
                      <span>Hull {(previewData.diagnostics.candidateSelection.objectives.hullUseFit * 100).toFixed(0)}</span>
                      <span>TTRPG {(previewData.diagnostics.candidateSelection.objectives.ttrpgChoice * 100).toFixed(0)}</span>
                    </div>
                    <div className="mt-1 text-space-500">
                      Pareto {previewData.diagnostics.candidateSelection.paretoRank + 1} · candidate #{previewData.diagnostics.candidateSelection.selectedIndex + 1}
                    </div>
                  </div>
                )}
                {previewData.diagnostics.facilityStructureStatus && (
                  <div className={`rounded border p-2 text-[11px] ${
                    previewData.diagnostics.facilityStructureStatus === 'pass'
                      ? 'border-green-500/40 bg-green-500/10 text-green-300'
                      : previewData.diagnostics.facilityStructureStatus === 'error'
                        ? 'border-red-500/50 bg-red-500/10 text-red-300'
                        : 'border-amber-500/50 bg-amber-500/10 text-amber-200'
                  }`}>
                    <div className="flex items-center justify-between font-medium">
                      <span>Facility structure</span>
                      <span className="uppercase">
                        {previewData.diagnostics.facilityStructureStatus}
                      </span>
                    </div>
                    <div className="mt-1 grid grid-cols-3 gap-x-2 text-space-300">
                      <span>Silhouette: {previewData.diagnostics.silhouetteFitScore ?? '?'}</span>
                      <span>Symmetry: {previewData.diagnostics.hullSymmetryPercent ?? '?'}%</span>
                      <span>Voids: {previewData.diagnostics.structuralVoidCount ?? '?'}</span>
                    </div>
                    {(previewData.diagnostics.facilityStructureViolationCodes?.length ?? 0) > 0 && (
                      <div className="mt-1 text-space-400">
                        {previewData.diagnostics.facilityStructureViolationCodes?.join(' / ')}
                      </div>
                    )}
                  </div>
                )}
                {previewData.diagnostics.pressureStatus && (
                  <div className={`rounded border p-2 text-[11px] ${
                    previewData.diagnostics.pressureStatus === 'pass'
                      ? 'border-green-500/40 bg-green-500/10 text-green-300'
                      : previewData.diagnostics.pressureStatus === 'error'
                        ? 'border-red-500/50 bg-red-500/10 text-red-300'
                        : 'border-amber-500/50 bg-amber-500/10 text-amber-200'
                  }`}>
                    <div className="flex items-center justify-between font-medium">
                      <span>Airlock topology</span>
                      <span className="uppercase">{previewData.diagnostics.pressureStatus}</span>
                    </div>
                    <div className="mt-1 grid grid-cols-2 gap-x-2 text-space-300">
                      <span>
                        Airlocks: {previewData.diagnostics.validAirlockRoomCount ?? '?'}/{previewData.diagnostics.airlockRoomCount ?? '?'} valid
                      </span>
                      <span>
                        Exterior hatches: {previewData.diagnostics.exteriorHatchCount ?? '?'}
                      </span>
                      <span>Compartments: {previewData.diagnostics.pressureCompartmentCount ?? '?'}</span>
                      <span>Interlocks: {previewData.diagnostics.interlockGroupCount ?? '?'}</span>
                    </div>
                    {(previewData.diagnostics.unresolvedExteriorHatchCount ?? 0) > 0 && (
                      <div className="mt-1">Unresolved exterior hatches: {previewData.diagnostics.unresolvedExteriorHatchCount}</div>
                    )}
                    {(previewData.diagnostics.pressureViolationCodes?.length ?? 0) > 0 && (
                      <div className="mt-1 text-space-400">
                        {previewData.diagnostics.pressureViolationCodes?.join(' / ')}
                      </div>
                    )}
                  </div>
                )}
                {previewData.diagnostics.aestheticStatus && (
                  <div className={`rounded border p-2 text-[11px] ${
                    previewData.diagnostics.aestheticStatus === 'pass'
                      ? 'border-green-500/40 bg-green-500/10 text-green-300'
                      : previewData.diagnostics.aestheticStatus === 'error'
                        ? 'border-red-500/50 bg-red-500/10 text-red-300'
                        : 'border-amber-500/50 bg-amber-500/10 text-amber-200'
                  }`}>
                    <div className="flex items-center justify-between font-medium">
                      <span>Automatic visual review</span>
                      <span className="uppercase">{previewData.diagnostics.aestheticStatus}</span>
                    </div>
                    <div className="mt-1 grid grid-cols-2 gap-x-2 text-space-300">
                      <span>Hull use: {previewData.diagnostics.hullUtilizationPercent ?? '?'}%</span>
                      <span>Turn ratio: {previewData.diagnostics.corridorTurnRatio ?? '?'}</span>
                      <span>Close junctions: {previewData.diagnostics.clusteredJunctionPairs ?? '?'}</span>
                      <span>Unclear doors: {previewData.diagnostics.ambiguousDoorCount ?? '?'}</span>
                    </div>
                    {(previewData.diagnostics.aestheticViolationCodes?.length ?? 0) > 0 && (
                      <div className="mt-1 text-space-400">
                        {previewData.diagnostics.aestheticViolationCodes?.join(' · ')}
                      </div>
                    )}
                  </div>
                )}
                </details>
                <div className="flex gap-2">
                  {!composition && <button
                    onClick={handleApplyPreview}
                    className="flex-1 btn btn-cyber"
                  >
                    Apply
                  </button>}
                  <button
                    onClick={handleDiscardPreview}
                    className="btn btn-secondary"
                  >
                    Discard
                  </button>
                  <button
                    onClick={handleGenerate}
                    className="btn btn-secondary"
                    title="Generate with new random seed"
                  >
                    Reroll
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="p-4 border-t border-space-700 flex justify-end gap-2">
          <button onClick={onClose} className="btn btn-secondary">
            Cancel
          </button>
          {composition && previewData ? (
            <button type="button" className="btn btn-cyber" onClick={handleApplyPreview}>Apply composed map</button>
          ) : galleryMode ? (
            <button
              onClick={handleGenerateGallery}
              className="btn btn-cyber"
              disabled={genState.isGenerating}
            >
              {genState.isGenerating ? 'Generating...' : `Generate ${variantCount} Variants`}
            </button>
          ) : (
            <button
              onClick={handleGenerate}
              className="btn btn-cyber"
              disabled={genState.isGenerating || !!previewData || !compositionReady}
            >
              {genState.isGenerating ? 'Generating...' : composition ? 'Generate inside hull' : 'Generate'}
            </button>
          )}
        </div>
      </div >
    </div >
  )
}
