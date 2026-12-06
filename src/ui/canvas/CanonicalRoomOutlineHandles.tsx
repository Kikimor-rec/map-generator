import { supportsRoomPorts } from '../../domain/roomPortGeometry'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useEditorStore, type EditorViewport } from '../../store/editorStore'
import { getEntityLayerState, isEntityEditLocked } from '../../domain/editorLayers'
import { roomFootprint } from '../../domain/editorRoomGeometry'
import { stableId } from '../../domain/mapDocumentV2'
import { createHullGestureAdapter } from './hullGesture'
import { offsetHullPoints } from './hullEditing'
import { resolveRoomOutlineTarget, type RoomOutlineTarget } from './roomOutlineEditing'
import type { IntPoint } from '../../geometry/types'

export function CanonicalRoomOutlineHandles({ viewport, gridSize, snap, target, onTargetChange }: {
  viewport: EditorViewport; gridSize: number; snap: boolean; target: RoomOutlineTarget; onTargetChange?: (target: RoomOutlineTarget) => void
}) {
  const committed = useEditorStore(value => value.document), visible = useEditorStore(value => value.preview?.candidate ?? value.document)
  const deckId = useEditorStore(value => value.activeDeckId), deck = visible?.decks.find(value => value.id === deckId)
  const room = deck?.rooms.find(value => value.id === target.roomId)
  const selected = room && deck ? resolveRoomOutlineTarget(deck.id, room, target) : null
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
  useEffect(() => { cancel() }, [cancel, committed, deckId, target.roomId, selected?.polygonIndex, selected?.holeIndex, selected?.edgeIndex, layerKey, viewport.x, viewport.y, viewport.zoom, gridSize, snap])
  if (!deck || !room || !visible || !selected || deck.id !== target.deckId) return null
  const layer = getEntityLayerState(deck, 'room', room.id)
  if (!layer.visible) return null
  const locked = !supportsRoomPorts(room) || isEntityEditLocked(visible, deck, 'room', room.id, undefined, ['geometry', 'routes'])
  const polygon = roomFootprint(room.geometry).polygons[selected.polygonIndex]
  const ring = selected.holeIndex === undefined ? polygon.outer : polygon.holes![selected.holeIndex]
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
    const current = drag.current; if (!current || current.pointerId !== event.pointerId) return
    event.preventDefault(); event.stopPropagation()
    gesture.update(restrict({ x: (event.clientX-current.start.x)/scale, y: (event.clientY-current.start.y)/scale }, current.axis), snap ? 1024 : 1)
  }
  const commit = (event: React.PointerEvent<SVGCircleElement>) => {
    if (!drag.current || drag.current.pointerId !== event.pointerId) return
    update(event); const current = drag.current; drag.current = null; gesture.commit()
    if (current.element.hasPointerCapture(current.pointerId)) current.element.releasePointerCapture(current.pointerId)
  }
  const keyboard = (event: React.KeyboardEvent<SVGCircleElement>, corners: readonly number[], direction: 'x' | 'y' | 'both') => {
    if (['Delete', 'Backspace', 'Enter', ' '].includes(event.key)) { event.preventDefault(); event.stopPropagation(); return }
    if (!event.key.startsWith('Arrow')) return
    event.preventDefault(); event.stopPropagation()
    const state = useEditorStore.getState(); if (locked || state.preview || state.document !== committed) return
    const step = (snap ? 1024 : 128) * (event.shiftKey ? 10 : 1)
    const delta = restrict({ x: event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0, y: event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0 }, direction)
    if (delta.x || delta.y) state.executeTransaction({ commands: [{ type: 'UpdateRoomOutline', deckId: stableId(deck.id), roomId: room.id, polygonIndex: selected.polygonIndex, holeIndex: selected.holeIndex, points: offsetHullPoints(ring, corners, delta) }] })
  }
  const handle = (point: IntPoint, corners: readonly number[], direction: 'x' | 'y' | 'both', label: string) => <circle key={label} cx={point.x} cy={point.y} r={6/scale} fill="#e0f2fe" stroke="#07121a" strokeWidth={2/scale} role="button" tabIndex={0} aria-label={label} aria-disabled={locked}
    style={{ pointerEvents: 'all', cursor: locked ? 'not-allowed' : direction === 'x' ? 'ew-resize' : direction === 'y' ? 'ns-resize' : 'move' }}
    onPointerDown={event => begin(event, corners, direction)} onPointerMove={update} onPointerUp={commit} onPointerCancel={cancel} onLostPointerCapture={cancel} onKeyDown={event => keyboard(event, corners, direction)} />
  return <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden" aria-label="Room shape handles" onContextMenu={event => event.preventDefault()}>
    <g transform={`translate(${viewport.x} ${viewport.y}) scale(${scale})`} opacity={layer.opacity}>
      {ring.map((start, edgeIndex) => { const end = ring[(edgeIndex+1)%ring.length]; return <g key={edgeIndex}>
        <path d={`M${start.x},${start.y} L${end.x},${end.y}`} stroke={edgeIndex===selected.edgeIndex?'#00ff9f':'#00d4ff'} strokeWidth={(edgeIndex===selected.edgeIndex?3:1)/scale}/>
        <path d={`M${start.x},${start.y} L${end.x},${end.y}`} stroke="transparent" strokeWidth={12/scale} role="button" tabIndex={0} aria-label={`Select room edge ${edgeIndex+1}`} style={{pointerEvents:'stroke',cursor:'pointer'}}
          onPointerDown={event=>{event.preventDefault();event.stopPropagation();if(event.button===0&&!useEditorStore.getState().preview){event.currentTarget.focus();onTargetChange?.({...selected,edgeIndex})}}}
          onKeyDown={event=>{if(['Enter',' ','Delete','Backspace','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();event.stopPropagation();if(event.key==='Enter'||event.key===' ')onTargetChange?.({...selected,edgeIndex})}}}/>
      </g>})}
      {handle(a,[selected.edgeIndex],'both','Move room start corner')}
      {handle(b,[endIndex],'both','Move room end corner')}
      {handle({x:a.x/2+b.x/2,y:a.y/2+b.y/2},[selected.edgeIndex,endIndex],axis,'Move room edge')}
    </g>
  </svg>
}
