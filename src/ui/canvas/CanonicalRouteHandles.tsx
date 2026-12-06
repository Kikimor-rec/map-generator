import { useCallback, useEffect, useRef, useState } from 'react'
import type { EditorViewport } from '../../store/editorStore'
import { useEditorStore } from '../../store/editorStore'
import { createRouteSegmentGestureAdapter } from './routeSegmentGesture'
import { getEntityLayerState, isEntityEditLocked } from '../../domain/editorLayers'

/** Screen-sized, keyboard-accessible handles over the canonical Pixi route. */
export function CanonicalRouteHandles({ viewport, gridSize, snap }: {
  viewport: EditorViewport
  gridSize: number
  snap: boolean
}) {
  const document = useEditorStore(state => state.preview?.candidate ?? state.document)
  const selection = useEditorStore(state => state.selection)
  const deckId = useEditorStore(state => state.activeDeckId)
  const routeId = selection?.ids.length === 1 && ['corridor', 'route'].includes(selection.kind) ? selection.ids[0] : null
  const deck = document?.decks.find(value => value.id === deckId)
  const route = deck?.routes.find(route => route.id === routeId)
  const layer = deck && route ? getEntityLayerState(deck, 'route', route.id, route.layerId) : null
  const editLocked = Boolean(deck && route && isEntityEditLocked(document!, deck, 'route', route.id, route.layerId, ['routes', 'connections']))
  const layerStateKey = deck?.layers.map(value => `${value.id}:${value.visible}:${value.locked}:${value.opacity}`).join('|') ?? ''
  const adapterRef = useRef<ReturnType<typeof createRouteSegmentGestureAdapter> | null>(null)
  if (!adapterRef.current) adapterRef.current = createRouteSegmentGestureAdapter(useEditorStore)
  const adapter = adapterRef.current
  const pointer = useRef<{ id: number; x: number; y: number; axis: 'x' | 'y'; button: HTMLButtonElement } | null>(null)
  const [dragging, setDragging] = useState(false)
  const cancel = useCallback(() => {
    const captured = pointer.current
    pointer.current = null
    adapter.cancel()
    if (captured?.button.hasPointerCapture(captured.id)) captured.button.releasePointerCapture(captured.id)
    setDragging(false)
  }, [adapter])

  useEffect(() => {
    cancel()
    return cancel
  }, [cancel, deckId, routeId, viewport.x, viewport.y, viewport.zoom, gridSize, snap, layerStateKey])

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && adapter.getActiveGesture()) {
        event.preventDefault()
        event.stopPropagation()
        cancel()
      }
    }
    const hidden = () => { if (window.document.visibilityState === 'hidden') cancel() }
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', cancel)
    window.document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', cancel)
      window.document.removeEventListener('visibilitychange', hidden)
    }
  }, [adapter, cancel])

  if (!route || !deckId || !layer?.visible || editLocked) return null
  const scale = gridSize / 1024 * viewport.zoom
  const update = (clientX: number, clientY: number) => {
    const drag = pointer.current
    if (drag) adapter.update(((drag.axis === 'y' ? clientY - drag.y : clientX - drag.x) / scale), snap ? 1024 : 1)
  }
  return <div className="pointer-events-none absolute inset-0 overflow-hidden">
    {route.path.points.slice(1, -2).map((point, index) => {
      const segmentIndex = index + 1
      const next = route.path.points[segmentIndex + 1]
      // At overview zoom, short neighboring handles would cover each other.
      const screenLength = (Math.abs(point.position.x - next.position.x) + Math.abs(point.position.y - next.position.y)) * scale
      if (screenLength < 24) return null
      const verticalMove = point.position.y === next.position.y
      const locked = point.locked || next.locked
      return <button key={segmentIndex} type="button"
        aria-label={`Move corridor segment ${segmentIndex + 1} ${verticalMove ? 'vertically' : 'horizontally'}`}
        title={locked ? 'This segment has a locked point' : 'Drag to move segment · Arrow keys to nudge · Escape to cancel'}
        disabled={locked}
        className="pointer-events-auto absolute flex h-6 w-6 items-center justify-center rounded border border-cyber-green bg-space-900 text-xs text-cyber-green shadow focus:outline-none focus:ring-2 focus:ring-cyber-blue disabled:opacity-40"
        style={{ left: (point.position.x + next.position.x) / 2 * scale + viewport.x,
          top: (point.position.y + next.position.y) / 2 * scale + viewport.y,
          transform: 'translate(-50%, -50%)', touchAction: 'none', cursor: verticalMove ? 'ns-resize' : 'ew-resize' }}
        onPointerDown={event => {
          if (event.button !== 0 || pointer.current) return
          event.preventDefault()
          event.stopPropagation()
          const gesture = adapter.begin({ deckId, routeId: route.id, segmentIndex })
          if (!gesture) return
          event.currentTarget.focus({ preventScroll: true })
          event.currentTarget.setPointerCapture(event.pointerId)
          pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, axis: gesture.axis, button: event.currentTarget }
          setDragging(true)
        }}
        onPointerMove={event => {
          if (pointer.current?.id !== event.pointerId) return
          event.stopPropagation()
          update(event.clientX, event.clientY)
        }}
        onPointerUp={event => {
          if (pointer.current?.id !== event.pointerId) return
          event.stopPropagation()
          update(event.clientX, event.clientY)
          pointer.current = null
          adapter.commit()
          if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
          setDragging(false)
        }}
        onPointerCancel={cancel}
        onLostPointerCapture={() => { if (pointer.current) cancel() }}
        onKeyDown={event => {
          event.stopPropagation()
          if (!event.key.startsWith('Arrow')) return
          event.preventDefault()
          if (pointer.current) return
          const direction = verticalMove
            ? event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
            : event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
          if (direction && adapter.begin({ deckId, routeId: route.id, segmentIndex })) {
            adapter.update(direction * (event.shiftKey ? 10 : 1) * (snap ? 1024 : 128), snap ? 1024 : 1)
            adapter.commit()
          }
        }}><span aria-hidden="true">{locked ? '•' : verticalMove ? '↕' : '↔'}</span></button>
    })}
    {dragging && <div role="status" className="absolute bottom-4 left-4 rounded bg-space-900/95 px-4 py-2 text-sm text-cyber-green">Release to apply · Escape to cancel</div>}
  </div>
}
