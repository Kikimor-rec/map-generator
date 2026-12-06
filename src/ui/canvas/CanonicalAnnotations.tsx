import { selectionContains, selectionMoveCommand, toggleObjectSelection } from '../../store/editorSelection'
import type { EditorCommand } from '../../domain/editorCommands'
import { useCallback, useEffect, useRef } from 'react'
import { EditorTool } from '../../core/types'
import { stableId, type IntPoint } from '../../domain'
import { annotationPosition, type EditorAnnotation, type EditorDocument } from '../../domain/editorDocument'
import { layoutAnnotation } from '../../domain/annotationTextLayout'
import type { EditorViewport } from '../../store/editorStore'
import { useEditorStore } from '../../store/editorStore'
import { actions, useEditor } from '../../store/EditorContext'
import { deleteCanonicalSelection, nudgeCanonicalSelection } from './canonicalSelectionActions'
import { getEntityLayerState, isEntityEditLocked } from '../../domain/editorLayers'

const U = 1024
const DEFAULT_WIDTH = 8 * U
const DEFAULT_FONT_SIZE = 384

function selectAnnotation(id: string) {
  useEditorStore.getState().setSelection({ kind: 'annotation', ids: [stableId(id)] })
}

function movement(from: { x: number; y: number }, to: { x: number; y: number }, snap: boolean): IntPoint {
  const step = snap ? U : 1
  return {
    x: Math.round((to.x - from.x) / step) * step,
    y: Math.round((to.y - from.y) / step) * step,
  }
}

/**
 * DOM/SVG annotation overlay. The Pixi map remains responsible for all map hits;
 * this layer only receives hits for notes, or its empty background while Annotate is active.
 */
export function CanonicalAnnotations({ viewport, gridSize, snap }: {
  viewport: EditorViewport
  gridSize: number
  snap: boolean
}) {
  const { state, dispatch } = useEditor()
  const document = useEditorStore(value => value.preview?.candidate ?? value.document) as EditorDocument | null
  const committed = useEditorStore(value => value.document) as EditorDocument | null
  const activeDeckId = useEditorStore(value => value.activeDeckId)
  const selection = useEditorStore(value => value.selection)
  const overlayRef = useRef<SVGSVGElement>(null)
  const drag = useRef<{
    command: Extract<EditorCommand, { type: 'MoveObjects' }>
    pointerId: number
    start: { x: number; y: number }
    base: EditorDocument
    preview: unknown
  } | null>(null)
  const scale = gridSize / U * viewport.zoom
  const activeDeck = document?.decks.find(deck => deck.id === activeDeckId)
  const annotations = (document?.annotations?.filter(note => note.deckId === activeDeckId) ?? [])
    .sort((a, b) => activeDeck ? getEntityLayerState(activeDeck, 'annotation', a.id, a.layerId).order
      - getEntityLayerState(activeDeck, 'annotation', b.id, b.layerId).order : 0)
  const layerStateKey = activeDeck?.layers.map(layer =>
    `${layer.id}:${layer.visible}:${layer.locked}:${layer.opacity}:${layer.order}`).join('|') ?? ''

  const cancelDrag = useCallback(() => {
    const current = drag.current
    if (!current) return
    if (useEditorStore.getState().preview === current.preview) useEditorStore.getState().cancelPreview()
    drag.current = null
  }, [])

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && drag.current) {
        event.preventDefault()
        event.stopPropagation()
        cancelDrag()
      }
    }
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', cancelDrag)
    return () => {
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', cancelDrag)
      cancelDrag()
    }
  }, [cancelDrag])

  useEffect(() => { cancelDrag() }, [cancelDrag, layerStateKey, state.activeTool, activeDeckId])

  const create = (event: React.PointerEvent<SVGRectElement>) => {
    if (state.activeTool !== EditorTool.Annotate || !activeDeckId || !overlayRef.current || !committed) return
    event.preventDefault()
    event.stopPropagation()
    const bounds = overlayRef.current.getBoundingClientRect()
    const point = movement({ x: 0, y: 0 }, {
      x: (event.clientX - bounds.left - viewport.x) / scale,
      y: (event.clientY - bounds.top - viewport.y) / scale,
    }, snap)
    const id = stableId(crypto.randomUUID())
    const result = useEditorStore.getState().executeTransaction({ commands: [{
      type: 'CreateAnnotation', deckId: stableId(activeDeckId), annotation: {
        id, text: 'New note', position: point, width: DEFAULT_WIDTH, fontSize: DEFAULT_FONT_SIZE, visibility: 'player',
      },
    }] })
    if (result.status !== 'rejected') {
      selectAnnotation(id)
      dispatch(actions.setActiveTool(EditorTool.Select))
    }
  }

  const beginDrag = (event: React.PointerEvent<SVGRectElement>, note: EditorAnnotation) => {
    if (event.button !== 0 || state.activeTool !== EditorTool.Select || !committed || useEditorStore.getState().preview) return
    event.preventDefault()
    event.stopPropagation()
    const store = useEditorStore.getState()
    if (event.shiftKey || event.ctrlKey || event.metaKey) {
      store.setSelection(toggleObjectSelection(committed, note.deckId, store.selection, { kind: 'annotation', id: note.id }, store.editGroupMembers))
      return
    }
    if (!selectionContains(store.selection, 'annotation', note.id)) selectAnnotation(note.id)
    const deck = committed.decks.find(value => value.id === note.deckId)
    if (!deck || isEntityEditLocked(committed, deck, 'annotation', note.id, note.layerId, ['content', 'geometry'])) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const command = selectionMoveCommand(committed, note.deckId, useEditorStore.getState().selection, { x: 0, y: 0 })
    drag.current = { command, pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, base: committed, preview: null }
  }

  const updateDrag = (event: React.PointerEvent<SVGRectElement>) => {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    event.preventDefault()
    event.stopPropagation()
    const currentStore = useEditorStore.getState()
    if (currentStore.document !== current.base || currentStore.preview !== current.preview) {
      cancelDrag()
      return
    }
    const deltaPixels = { x: event.clientX - current.start.x, y: event.clientY - current.start.y }
    const delta = movement({ x: 0, y: 0 }, { x: deltaPixels.x / scale, y: deltaPixels.y / scale }, snap)
    if (current.preview) currentStore.cancelPreview()
    current.preview = null
    if (!delta.x && !delta.y) return
    const result = useEditorStore.getState().beginPreview({ commands: [{ ...current.command, delta }] })
    current.preview = result.status === 'ready' ? useEditorStore.getState().preview : null
  }

  const commitDrag = (event: React.PointerEvent<SVGRectElement>) => {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    event.preventDefault()
    event.stopPropagation()
    updateDrag(event)
    if (current.preview && useEditorStore.getState().preview === current.preview) useEditorStore.getState().commitPreview()
    drag.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }

  return <svg ref={overlayRef} className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden" aria-label="Map annotations">
    <rect width="100%" height="100%" fill="transparent" style={{ pointerEvents: state.activeTool === EditorTool.Annotate ? 'all' : 'none' }}
      onPointerDown={create} />
    <g transform={`translate(${viewport.x} ${viewport.y}) scale(${scale})`}>
      {annotations.map(note => {
        const deck = document?.decks.find(value => value.id === note.deckId)
        if (!deck) return null
        const layer = getEntityLayerState(deck, 'annotation', note.id, note.layerId)
        if (!layer.visible) return null
        const editLocked = isEntityEditLocked(document!, deck, 'annotation', note.id, note.layerId, ['content', 'geometry'])
        const position = annotationPosition(document!, note)
        const layout = layoutAnnotation(note)
        const selected = selectionContains(selection, 'annotation', note.id)
        const gm = note.visibility === 'gm'
        return <g key={note.id} opacity={layer.opacity} aria-label={`${gm ? 'GM ' : ''}annotation: ${note.text}`} role="group">
          <rect x={position.x} y={position.y} width={note.width} height={layout.height} rx={note.fontSize / 4}
            fill={gm ? '#7c3aed' : '#0f172a'} fillOpacity="0.88" stroke={selected ? '#00ff9f' : gm ? '#c084fc' : '#00d4ff'}
            strokeWidth={selected ? note.fontSize / 12 : note.fontSize / 20}
            tabIndex={state.activeTool === EditorTool.Select ? 0 : -1} role="button"
            aria-label={`${gm ? 'GM ' : ''}annotation ${note.text}`}
            style={{ pointerEvents: state.activeTool === EditorTool.Select ? 'all' : 'none', cursor: editLocked ? 'default' : 'move' }}
            onPointerDown={event => beginDrag(event, note)} onPointerMove={updateDrag} onPointerUp={commitDrag}
            onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag}
            onKeyDown={event => {
              if (state.activeTool !== EditorTool.Select) return
              if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); selectAnnotation(note.id); return }
              if (event.key === 'Delete' || event.key === 'Backspace') {
                event.preventDefault(); event.stopPropagation(); if (!selectionContains(selection, 'annotation', note.id)) selectAnnotation(note.id); deleteCanonicalSelection(); return
              }
              const amount = (event.shiftKey ? 10 : 1) * U
              const delta = event.key === 'ArrowLeft' ? { x: -amount, y: 0 } : event.key === 'ArrowRight' ? { x: amount, y: 0 }
                : event.key === 'ArrowUp' ? { x: 0, y: -amount } : event.key === 'ArrowDown' ? { x: 0, y: amount } : null
              if (delta && !editLocked) {
                event.preventDefault()
                event.stopPropagation()
                if (!selectionContains(selection, 'annotation', note.id)) selectAnnotation(note.id)
                nudgeCanonicalSelection(delta.x, delta.y)
              }
            }} />
          {layout.lines.map((line, index) => <text key={index} x={position.x + layout.padding} y={position.y + layout.padding + (index + 1) * layout.lineHeight - (layout.lineHeight - note.fontSize) / 2}
            fill={gm ? '#f3e8ff' : '#e0f2fe'} fontFamily="JetBrains Mono, monospace" fontSize={note.fontSize}>{line}</text>)}
        </g>
      })}
    </g>
  </svg>
}
