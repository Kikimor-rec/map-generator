import { useState } from 'react'
import { useEditorStore } from '../../store/editorStore'
import { actions, useEditor } from '../../store/EditorContext'
import { EditorTool } from '../../core/types'
import { stableId, type MapDeck } from '../../domain/mapDocumentV2'
import type { EditorDocument } from '../../domain/editorDocument'
import type { Ring } from '../../geometry/types'
import { isEntityEditLocked } from '../../domain/editorLayers'
import { addHullBay, removeHullCorner, resolveHullTarget, splitHullEdge, type HullTarget } from '../canvas/hullEditing'

const U = 1024
export function CanonicalHullPanel({ target, onTargetChange }: { target: HullTarget | null; onTargetChange?: (target: HullTarget) => void }) {
  const document = useEditorStore(value => value.document)
  const activeDeckId = useEditorStore(value => value.activeDeckId)
  const preview = useEditorStore(value => value.preview)
  const [detachError, setDetachError] = useState<string | null>(null)
  const { dispatch } = useEditor()
  const deck = document?.decks.find(value => value.id === activeDeckId)
  if (!document || !deck) return null
  const selected = resolveHullTarget(deck, target)
  const ring = deck.facilityEnvelope.geometry.polygons[selected.polygonIndex].outer
  const locked = isEntityEditLocked(document, deck, 'envelope', deck.facilityEnvelope.id, undefined, ['geometry', 'hull'])
  const composition = document.facilityCompositions?.find(value => value.deckId === deck.id)
  return <section className="panel m-2 shrink-0" aria-label="Hull outline editor">
    <div className="panel-header flex justify-between items-center">Hull outline<button type="button" className="text-xs text-cyber-blue" onClick={() => dispatch(actions.setActiveTool(EditorTool.Select))}>Done</button></div>
    <div className="p-3 space-y-3 text-xs">
      {composition ? <>
        <p>Load the saved hull in the generator to change its sections. Detach it to edit the outline directly.</p>
        <button type="button" className="btn btn-secondary" disabled={Boolean(preview) || locked} onClick={() => {
          const result = useEditorStore.getState().executeTransaction({ commands: [{ type: 'DetachFacilityComposition', deckId: deck.id }] })
          setDetachError(result.status === 'rejected' ? result.message : null)
        }}>Detach composition</button>
        {detachError && <p role="alert" className="text-red-300">{detachError}</p>}
      </> : <>
      <p className="text-space-400">Choose an edge on the map. Drag its centre to move it, or either corner to reshape it. Coordinates and bay depth are in grid cells.</p>
      <label className="block">Component<select aria-label="Hull component" className="input mt-1" disabled={Boolean(preview)} value={selected.polygonIndex} onChange={event => onTargetChange?.({ deckId: deck.id, polygonIndex: Number(event.target.value), edgeIndex: 0 })}>
        {deck.facilityEnvelope.geometry.polygons.map((_, index) => <option key={index} value={index}>Component {index + 1}</option>)}
      </select></label>
      <label className="block">Edge<select aria-label="Hull edge" className="input mt-1" disabled={Boolean(preview)} value={selected.edgeIndex} onChange={event => onTargetChange?.({ ...selected, edgeIndex: Number(event.target.value) })}>
        {ring.map((a, index) => { const b = ring[(index + 1) % ring.length]; return <option key={index} value={index}>{index + 1}: ({a.x/U}, {a.y/U}) → ({b.x/U}, {b.y/U})</option> })}
      </select></label>
      <HullEdgeForm key={JSON.stringify([selected, ring])} document={document} deck={deck} target={selected} ring={ring} disabled={Boolean(preview) || locked} onTargetChange={onTargetChange} />
      </>}
      {locked && <p role="status" className="text-amber-300">The hull or its layer is locked. Unlock it in Manage layers before editing.</p>}
      <p className="text-space-400">Contents and courtyards stay in place. Exterior hatches must remain on their hull wall. Planning zones stay unchanged.</p>
    </div>
  </section>
}
function HullEdgeForm({ document, deck, target, ring, disabled, onTargetChange }: {
  document: EditorDocument; deck: MapDeck; target: HullTarget; ring: Ring; disabled: boolean; onTargetChange?: (target: HullTarget) => void
}) {
  const a = ring[target.edgeIndex], b = ring[(target.edgeIndex + 1) % ring.length]
  const [values, setValues] = useState([a.x/U, a.y/U, b.x/U, b.y/U].map(String))
  const [depth, setDepth] = useState('6')
  const [error, setError] = useState<string | null>(null)
  const apply = (make: () => Ring, nextIndex = target.edgeIndex) => {
    const state = useEditorStore.getState()
    if (disabled || state.preview) return
    if (state.document !== document || state.activeDeckId !== deck.id) { setError('The map changed. Choose the edge again before applying.'); return }
    try {
      const points = make()
      const result = state.executeTransaction({ commands: [{ type: 'UpdateHullOutline', deckId: stableId(deck.id), polygonIndex: target.polygonIndex, points }] })
      if (result.status === 'rejected') setError(result.message)
      else { setError(null); onTargetChange?.({ ...target, edgeIndex: Math.min(nextIndex, points.length - 1) }) }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Invalid hull outline') }
  }
  const numeric = values.every(value => value.trim() && Number.isSafeInteger(Number(value)*U))
  return <>
    <fieldset disabled={disabled} className="space-y-3">
      <div className="grid grid-cols-2 gap-2">{['Hull start X', 'Hull start Y', 'Hull end X', 'Hull end Y'].map((label, index) => <label key={label} className="block">{label.replace('Hull ', '')}<input className="input mt-1" type="number" step="any" aria-label={label} value={values[index]} onChange={event => setValues(current => current.map((value, i) => i === index ? event.target.value : value))} /></label>)}</div>
      <button type="button" className="btn btn-primary w-full text-xs" disabled={!numeric} onClick={() => apply(() => ring.map((point, index) => index === target.edgeIndex ? { x: Number(values[0])*U, y: Number(values[1])*U } : index === (target.edgeIndex+1)%ring.length ? { x: Number(values[2])*U, y: Number(values[3])*U } : point))}>Apply edge coordinates</button>
      <div className="flex gap-2"><button type="button" className="btn btn-secondary flex-1 text-xs" onClick={() => apply(() => splitHullEdge(ring, target.edgeIndex))}>Split edge</button><button type="button" className="btn btn-secondary flex-1 text-xs" disabled={ring.length <= 3} onClick={() => apply(() => removeHullCorner(ring, target.edgeIndex), Math.max(0, target.edgeIndex-1))}>Remove start corner</button></div>
      <label className="block">Bay depth<input type="number" step="1" min="1" className="input mt-1" aria-label="Hull bay depth" value={depth} onChange={event => setDepth(event.target.value)} /></label>
      <button type="button" className="btn btn-secondary w-full text-xs" disabled={a.x !== b.x && a.y !== b.y || !depth.trim() || !Number.isSafeInteger(Number(depth)*U) || Number(depth) <= 0} onClick={() => apply(() => addHullBay(ring, target.edgeIndex, Number(depth)*U), target.edgeIndex+1)}>Add outward bay</button>
    </fieldset>
    {error && <p role="alert" className="text-red-300">{error}</p>}
  </>
}
