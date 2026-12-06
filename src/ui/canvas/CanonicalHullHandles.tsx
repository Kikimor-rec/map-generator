import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useEditorStore, type EditorViewport } from '../../store/editorStore'
import { getEntityLayerState, isEntityEditLocked } from '../../domain/editorLayers'
import { stableId } from '../../domain/mapDocumentV2'
import { offsetHullPoints, resolveHullTarget, type HullTarget } from './hullEditing'
import { createHullGestureAdapter } from './hullGesture'
import type { IntPoint } from '../../geometry/types'

export function CanonicalHullHandles({ viewport, gridSize, snap, target, onTargetChange }: {
  viewport: EditorViewport; gridSize: number; snap: boolean; target: HullTarget | null; onTargetChange?: (target: HullTarget) => void
}) {
  const committed = useEditorStore(value => value.document)
  const visible = useEditorStore(value => value.preview?.candidate ?? value.document)
  const deckId = useEditorStore(value => value.activeDeckId)
  const deck = visible?.decks.find(value => value.id === deckId)
  const selected = deck ? resolveHullTarget(deck, target) : null
  const gesture = useMemo(() => createHullGestureAdapter(useEditorStore), [])
  const drag = useRef<{ pointerId: number; start: IntPoint; axis: 'x' | 'y' | 'both'; element: SVGElement } | null>(null)
  const scale = gridSize / 1024 * viewport.zoom
  const layerKey = deck?.layers.map(layer => `${layer.id}:${layer.locked}:${layer.visible}:${layer.opacity}:${layer.order}`).join('|')
  const cancel = useCallback(() => {
    const current = drag.current; drag.current = null; gesture.cancel()
    if (current?.element.hasPointerCapture(current.pointerId)) current.element.releasePointerCapture(current.pointerId)
  }, [gesture])
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && drag.current) { event.preventDefault(); event.stopPropagation(); cancel() } }
    const hidden = () => { if (document.hidden) cancel() }
    window.addEventListener('keydown', escape, true); window.addEventListener('blur', cancel); document.addEventListener('visibilitychange', hidden)
    return () => { window.removeEventListener('keydown', escape, true); window.removeEventListener('blur', cancel); document.removeEventListener('visibilitychange', hidden); cancel() }
  }, [cancel])
  useEffect(() => { cancel() }, [cancel, committed, deckId, selected?.polygonIndex, selected?.edgeIndex, layerKey, viewport.x, viewport.y, viewport.zoom, gridSize, snap])
  if (!deck || !visible || !selected) return null
  if (visible.facilityCompositions?.some(composition => composition.deckId === deck.id)) return null
  const layer = getEntityLayerState(deck, 'envelope', deck.facilityEnvelope.id)
  if (!layer.visible) return null
  const locked = isEntityEditLocked(visible, deck, 'envelope', deck.facilityEnvelope.id, undefined, ['geometry', 'hull'])
  const ring = deck.facilityEnvelope.geometry.polygons[selected.polygonIndex].outer
  const a = ring[selected.edgeIndex], endIndex = (selected.edgeIndex + 1) % ring.length, b = ring[endIndex]
  const axis = a.x === b.x ? 'x' : a.y === b.y ? 'y' : 'both'
  const restrict = (delta: IntPoint, direction: 'x' | 'y' | 'both') => ({ x: direction === 'y' ? 0 : delta.x, y: direction === 'x' ? 0 : delta.y })
  const begin = (event: React.PointerEvent<SVGCircleElement>, corners: readonly number[], direction: 'x' | 'y' | 'both') => {
    event.preventDefault(); event.stopPropagation()
    if (event.button !== 0 || locked || !gesture.begin({ ...selected, corners })) return
    event.currentTarget.focus(); event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { pointerId: event.pointerId, start: { x: event.clientX, y: event.clientY }, axis: direction, element: event.currentTarget }
  }
  const update = (event: React.PointerEvent<SVGCircleElement>) => {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    event.preventDefault(); event.stopPropagation()
    gesture.update(restrict({ x: (event.clientX-current.start.x)/scale, y: (event.clientY-current.start.y)/scale }, current.axis), snap ? 1024 : 1)
  }
  const commit = (event: React.PointerEvent<SVGCircleElement>) => {
    if (!drag.current || drag.current.pointerId !== event.pointerId) return
    update(event); const current = drag.current; drag.current = null; gesture.commit()
    if (current.element.hasPointerCapture(current.pointerId)) current.element.releasePointerCapture(current.pointerId)
  }
  const keyboard = (event: React.KeyboardEvent<SVGCircleElement>, corners: readonly number[], direction: 'x' | 'y' | 'both') => {
    // These keys belong to the hull tool, never the previous object selection.
    if (['Delete', 'Backspace', 'Enter', ' '].includes(event.key)) { event.preventDefault(); event.stopPropagation(); return }
    if (!event.key.startsWith('Arrow')) return
    event.preventDefault(); event.stopPropagation()
    const state = useEditorStore.getState()
    if (locked || state.preview || state.document !== committed) return
    const step = (snap ? 1024 : 128) * (event.shiftKey ? 10 : 1)
    const delta = restrict({ x: event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0, y: event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0 }, direction)
    if (!delta.x && !delta.y) return
    state.executeTransaction({ commands: [{ type: 'UpdateHullOutline', deckId: stableId(deck.id), polygonIndex: selected.polygonIndex, points: offsetHullPoints(ring, corners, delta) }] })
  }
  const handle = (point: IntPoint, corners: readonly number[], direction: 'x' | 'y' | 'both', label: string, fill: string) => <circle key={label} cx={point.x} cy={point.y} r={6/scale} fill={fill} stroke="#07121a" strokeWidth={2/scale} role="button" tabIndex={0} aria-label={label} aria-disabled={locked}
    style={{ pointerEvents: 'all', cursor: locked ? 'not-allowed' : direction === 'x' ? 'ew-resize' : direction === 'y' ? 'ns-resize' : 'move' }}
    onPointerDown={event => begin(event, corners, direction)} onPointerMove={update} onPointerUp={commit} onPointerCancel={cancel} onLostPointerCapture={cancel} onKeyDown={event => keyboard(event, corners, direction)} />
  return <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden" aria-label="Hull outline handles" onContextMenu={event => event.preventDefault()}>
    <g transform={`translate(${viewport.x} ${viewport.y}) scale(${scale})`} opacity={layer.opacity}>
      {deck.facilityEnvelope.geometry.polygons.flatMap((polygon, polygonIndex) => polygon.outer.map((start, edgeIndex) => {
        const end = polygon.outer[(edgeIndex+1)%polygon.outer.length], chosen = polygonIndex === selected.polygonIndex && edgeIndex === selected.edgeIndex
        const choose = () => onTargetChange?.({ deckId: deck.id, polygonIndex, edgeIndex })
        return <g key={`${polygonIndex}:${edgeIndex}`}><path d={`M${start.x},${start.y} L${end.x},${end.y}`} stroke={chosen ? '#00ff9f' : '#00d4ff'} strokeWidth={(chosen ? 3 : 1)/scale} />
          <path d={`M${start.x},${start.y} L${end.x},${end.y}`} stroke="transparent" strokeWidth={12/scale} role="button" tabIndex={0} aria-label={`Select hull component ${polygonIndex+1} edge ${edgeIndex+1}`} style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
            onPointerDown={event => { event.preventDefault(); event.stopPropagation(); if (event.button === 0 && !useEditorStore.getState().preview) { event.currentTarget.focus(); choose() } }}
            onKeyDown={event => { if (['Enter', ' ', 'Delete', 'Backspace', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) { event.preventDefault(); event.stopPropagation(); if (event.key === 'Enter' || event.key === ' ') choose() } }} /></g>
      }))}
      {handle(a, [selected.edgeIndex], 'both', 'Move hull start corner', '#e0f2fe')}
      {handle(b, [endIndex], 'both', 'Move hull end corner', '#e0f2fe')}
      {handle({ x: a.x/2+b.x/2, y: a.y/2+b.y/2 }, [selected.edgeIndex, endIndex], axis, 'Move hull edge', '#00ff9f')}
    </g>
  </svg>
}
