import { nudgeCanonicalFocusedObject } from './canonicalSelectionActions'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { EditorTool } from '../../core/types'
import { stableId, type IntPoint, type Room } from '../../domain'
import { propPosition, propTemplates, type EditorProp } from '../../domain/editorProps'
import { getEntityLayerState, isEntityEditLocked } from '../../domain/editorLayers'
import { prepareEditorTransaction } from '../../domain/editorCommands'
import type { EditorViewport } from '../../store/editorStore'
import { useEditorStore } from '../../store/editorStore'
import { actions, useEditor } from '../../store/EditorContext'
import { createPropGestureAdapter } from './propGesture'
import { toggleObjectSelection } from '../../store/editorSelection'

const U = 1024

function delta(from: { x: number; y: number }, to: { x: number; y: number }, snap: boolean): IntPoint {
  const step = snap ? U : 1
  return { x: Math.round((to.x - from.x) / step) * step, y: Math.round((to.y - from.y) / step) * step }
}

function roomOrigin(room: Room): IntPoint | null {
  // Kept local because a pinned prop stores an offset from the room bounding-box origin.
  const geometry = room.geometry as { kind: string; x?: number; y?: number; geometry?: { polygons: readonly { outer: readonly IntPoint[] }[] } }
  if (geometry.kind === 'rect') return { x: geometry.x!, y: geometry.y! }
  const points = geometry.geometry?.polygons.flatMap(polygon => polygon.outer) ?? []
  return points.length ? { x: Math.min(...points.map(point => point.x)), y: Math.min(...points.map(point => point.y)) } : null
}

function roomContainsPoint(room: Room, point: IntPoint): boolean {
  const origin = roomOrigin(room)
  if (!origin) return false
  if (room.geometry.kind === 'rect') return point.x >= origin.x && point.x <= origin.x + room.geometry.width && point.y >= origin.y && point.y <= origin.y + room.geometry.height
  const points = room.geometry.geometry.polygons.flatMap(polygon => polygon.outer)
  return point.x >= origin.x && point.x <= Math.max(...points.map(value => value.x)) && point.y >= origin.y && point.y <= Math.max(...points.map(value => value.y))
}

function isSelected(selection: { readonly kind: string; readonly ids: readonly string[] } | null, id: string): boolean {
  return !!selection?.ids.includes(id) && (selection.kind === 'prop' || selection.kind === 'mixed')
}

/** SVG object layer; MapCanvas owns mounting and keeps Pixi responsible for all other map hits. */
export function CanonicalProps({ viewport, gridSize, snap, templateId }: {
  viewport: EditorViewport
  gridSize: number
  snap: boolean
  templateId: string
}) {
  const { state, dispatch } = useEditor()
  const document = useEditorStore(value => value.preview?.candidate ?? value.document)
  const committed = useEditorStore(value => value.document)
  const activeDeckId = useEditorStore(value => value.activeDeckId)
  const selection = useEditorStore(value => value.selection)
  const overlayRef = useRef<SVGSVGElement>(null)
  const gesture = useMemo(() => createPropGestureAdapter(useEditorStore), [])
  const drag = useRef<{ pointerId: number; start: IntPoint } | null>(null)
  const scale = gridSize / U * viewport.zoom
  const deck = document?.decks.find(value => value.id === activeDeckId)
  const props = (document?.props ?? []).filter(prop => prop.deckId === activeDeckId)
    .sort((left, right) => deck ? getEntityLayerState(deck, 'prop', left.id, left.layerId).order - getEntityLayerState(deck, 'prop', right.id, right.layerId).order : 0)
  const contextKey = `${activeDeckId ?? ''}:${state.activeTool}:${viewport.x}:${viewport.y}:${viewport.zoom}:${deck?.layers.map(layer => `${layer.id}:${layer.visible}:${layer.locked}:${layer.opacity}`).join('|') ?? ''}`

  const cancelDrag = useCallback(() => {
    gesture.cancel()
    drag.current = null
  }, [gesture])

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && drag.current) { event.preventDefault(); event.stopPropagation(); cancelDrag() }
    }
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', cancelDrag)
    const visibility = () => { if (globalThis.document.hidden) cancelDrag() }
    globalThis.document.addEventListener('visibilitychange', visibility)
    return () => { window.removeEventListener('keydown', escape, true); window.removeEventListener('blur', cancelDrag); globalThis.document.removeEventListener('visibilitychange', visibility); cancelDrag() }
  }, [cancelDrag])
  useEffect(() => { cancelDrag() }, [cancelDrag, contextKey])

  const canvasPoint = (event: React.PointerEvent<SVGRectElement>): IntPoint | null => {
    if (!overlayRef.current) return null
    const bounds = overlayRef.current.getBoundingClientRect()
    return delta({ x: 0, y: 0 }, { x: (event.clientX - bounds.left - viewport.x) / scale, y: (event.clientY - bounds.top - viewport.y) / scale }, snap)
  }

  const create = (event: React.PointerEvent<SVGRectElement>) => {
    if (event.button !== 0 || state.activeTool !== EditorTool.Object || !committed || !activeDeckId || useEditorStore.getState().preview) return
    const template = propTemplates.find(value => value.id === templateId)
    const point = canvasPoint(event)
    if (!template || !point) return
    event.preventDefault(); event.stopPropagation()
    const id = stableId(crypto.randomUUID())
    const base = { id, templateId: template.id, name: template.name, position: point, width: template.width, height: template.height, rotation: 0, visibility: 'player' as const }
    const deck = committed.decks.find(value => value.id === activeDeckId)
    const pinned = deck?.rooms.filter(room => roomContainsPoint(room, point)).map(room => {
      const origin = roomOrigin(room)!
      return { ...base, roomId: room.id, position: { x: point.x - origin.x, y: point.y - origin.y } }
    }).find(candidate => prepareEditorTransaction(committed, { commands: [{ type: 'CreateProp', deckId: stableId(activeDeckId), prop: candidate }] }).status !== 'rejected')
    const transaction = { commands: [{ type: 'CreateProp' as const, deckId: stableId(activeDeckId), prop: pinned ?? base }] }
    const result = useEditorStore.getState().executeTransaction(transaction)
    if (result.status !== 'rejected') {
      useEditorStore.getState().setSelection({ kind: 'prop', ids: [id] })
      dispatch(actions.setActiveTool(EditorTool.Select))
    }
  }

  const beginDrag = (event: React.PointerEvent<SVGRectElement>, prop: EditorProp, locked: boolean) => {
    if (event.button !== 0 || state.activeTool !== EditorTool.Select || !committed || useEditorStore.getState().preview) return
    event.preventDefault(); event.stopPropagation()
    const store = useEditorStore.getState()
    if (event.shiftKey || event.ctrlKey || event.metaKey) {
      store.setSelection(toggleObjectSelection(committed, prop.deckId, store.selection, { kind: 'prop', id: prop.id }, store.editGroupMembers))
      return
    }
    if (!isSelected(store.selection, prop.id)) store.setSelection({ kind: 'prop', ids: [prop.id] })
    if (locked || prop.locked || !gesture.begin(prop.deckId, prop.id)) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY } }
  }

  const updateDrag = (event: React.PointerEvent<SVGRectElement>) => {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    event.preventDefault(); event.stopPropagation()
    const move = delta({ x: 0, y: 0 }, { x: (event.clientX - current.start.x) / scale, y: (event.clientY - current.start.y) / scale }, snap)
    gesture.update(move)
    if (!gesture.getActiveGesture()) drag.current = null
  }

  const commitDrag = (event: React.PointerEvent<SVGRectElement>) => {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    updateDrag(event)
    gesture.commit()
    drag.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }

  return <svg ref={overlayRef} className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden" aria-label="Map objects">
    <rect width="100%" height="100%" fill="transparent" style={{ pointerEvents: state.activeTool === EditorTool.Object ? 'all' : 'none' }} onPointerDown={create} />
    <g transform={`translate(${viewport.x} ${viewport.y}) scale(${scale})`}>
      {props.map(prop => {
        if (!deck) return null
        const layer = getEntityLayerState(deck, 'prop', prop.id, prop.layerId)
        if (!layer.visible) return null
        const centre = propPosition(document!, prop)
        const locked = prop.locked || isEntityEditLocked(document!, deck, 'prop', prop.id, prop.layerId, ['geometry', 'content', 'style']) ||
          !!prop.roomId && isEntityEditLocked(document!, deck, 'room', prop.roomId, undefined, ['geometry', 'content', 'style'])
        const selected = isSelected(selection, prop.id)
        return <g key={prop.id} transform={`translate(${centre.x} ${centre.y})`} opacity={layer.opacity} role="group" aria-label={`${prop.visibility === 'gm' ? 'GM ' : ''}${prop.name}`}>
          <rect x={-prop.width / 2} y={-prop.height / 2} width={prop.width} height={prop.height} fill="transparent"
            transform={`rotate(${prop.rotation})`}
            stroke={selected ? '#00ff9f' : 'transparent'} strokeWidth={selected ? U / 16 : 0}
            tabIndex={state.activeTool === EditorTool.Select ? 0 : -1} role="button" aria-label={`Object ${prop.name}`}
            style={{ pointerEvents: state.activeTool === EditorTool.Select ? 'all' : 'none', cursor: locked ? 'default' : 'move' }}
            onPointerDown={event => beginDrag(event, prop, locked)} onPointerMove={updateDrag} onPointerUp={commitDrag} onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); useEditorStore.getState().setSelection({ kind: 'prop', ids: [prop.id] }); return }
              const amount = (event.shiftKey ? 10 : 1) * (snap ? U : 128)
              const move = event.key === 'ArrowLeft' ? { x: -amount, y: 0 } : event.key === 'ArrowRight' ? { x: amount, y: 0 } : event.key === 'ArrowUp' ? { x: 0, y: -amount } : event.key === 'ArrowDown' ? { x: 0, y: amount } : null
              if (move) { event.preventDefault(); event.stopPropagation(); const store = useEditorStore.getState(); if (!locked && !store.preview && store.document) nudgeCanonicalFocusedObject({ kind: 'prop', id: prop.id }, move.x, move.y) }
            }} />

        </g>
      })}
    </g>
  </svg>
}
