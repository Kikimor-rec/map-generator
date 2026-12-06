import { useMemo, useRef, useState } from 'react'
import { objectsSelection, selectionContains, selectionObjects, toggleObjectSelection } from '../../store/editorSelection'
import { EditorTool } from '../../core/types'
import { actions, useEditor } from '../../store/EditorContext'
import { useEditorStore } from '../../store/editorStore'
import { CANONICAL_OBJECT_TYPES, canonicalObjectEntries, filterCanonicalObjects, type CanonicalObjectKind } from '../canvas/canonicalObjects'
import { centerCanonicalSelection, duplicateCanonicalSelection } from '../canvas/canonicalSelectionActions'
import { CANONICAL_UNITS_PER_CELL } from '../canvas/canonicalCanvasProjection'

export function CanonicalObjectsPanel() {
  const { dispatch } = useEditor()
  const document = useEditorStore(state => state.document)
  const deckId = useEditorStore(state => state.activeDeckId)
  const selection = useEditorStore(state => state.selection)
  const preview = useEditorStore(state => state.preview)
  const rangeAnchor = useRef<string | null>(null)
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<CanonicalObjectKind | ''>('')
  const [layerId, setLayerId] = useState('')
  const [hiddenOnly, setHiddenOnly] = useState(false)
  const [lockedOnly, setLockedOnly] = useState(false)
  const [center, setCenter] = useState(true)
  const [offset, setOffset] = useState({ x: '1', y: '1' })
  const [copyError, setCopyError] = useState<string | null>(null)
  const entries = useMemo(() => document && deckId ? canonicalObjectEntries(document, deckId) : [], [document, deckId])
  const deck = document?.decks.find(value => value.id === deckId)
  const effectiveLayerId = deck?.layers.some(layer => layer.id === layerId) ? layerId : ''
  const filtered = useMemo(() => filterCanonicalObjects(entries, { query, kind, layerId: effectiveLayerId, hiddenOnly, lockedOnly }),
    [entries, query, kind, effectiveLayerId, hiddenOnly, lockedOnly])
  const selectedObjects = entries.filter(entry => selectionContains(selection, entry.kind, entry.id))
  const selected = selection?.ids.length === 1 ? selectedObjects[0] : undefined
  if (!deck) return null
  const reset = () => { setQuery(''); setKind(''); setLayerId(''); setHiddenOnly(false); setLockedOnly(false) }
  return <section className="panel m-2 shrink-0" aria-label="Objects" onKeyDown={event => {
    // Arrow keys in this panel navigate controls; they must not nudge map geometry.
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Delete', 'Backspace'].includes(event.key)) event.stopPropagation()
  }}>
    <div className="panel-header flex items-center justify-between"><span>Objects</span>
      <span className="font-mono text-space-400" aria-live="polite">{filtered.length} / {entries.length}</span>
    </div>
    <div className="space-y-2 p-2 border-b border-space-700">
      <input type="search" aria-label="Search objects" placeholder="Search name, tag or text…" value={query}
        onChange={event => setQuery(event.target.value)} className="input text-xs" />
      <div className="grid grid-cols-2 gap-2">
        <select aria-label="Object type" className="input text-xs" value={kind} onChange={event => setKind(event.target.value as CanonicalObjectKind | '')}>
          <option value="">All types</option>{CANONICAL_OBJECT_TYPES.map(type => <option key={type.kind} value={type.kind}>{type.label}</option>)}
        </select>
        <select aria-label="Object layer" className="input text-xs" value={effectiveLayerId} onChange={event => setLayerId(event.target.value)}>
          <option value="">All layers</option>{[...deck.layers].sort((a, b) => a.order - b.order).map(layer => <option key={layer.id} value={layer.id}>{layer.name}</option>)}
        </select>
      </div>
      <div className="flex gap-3 text-xs text-space-300">
        <label className="flex items-center gap-1"><input type="checkbox" checked={hiddenOnly} onChange={event => setHiddenOnly(event.target.checked)} />Hidden only</label>
        <label className="flex items-center gap-1"><input type="checkbox" checked={lockedOnly} onChange={event => setLockedOnly(event.target.checked)} />Locked only</label>
      </div>
      <div className="flex items-center justify-between text-xs text-space-300">
        <label className="flex items-center gap-1"><input type="checkbox" checked={center} onChange={event => setCenter(event.target.checked)} />Center on select</label>
        <button type="button" className="text-cyber-blue hover:underline" onClick={reset}>Reset filters</button>
      </div>
    </div>
    <div className="flex gap-2 px-2 py-2 border-b border-space-700">
      <button type="button" className="btn btn-secondary text-xs" disabled={!!preview || !filtered.length} onClick={() => {
        dispatch(actions.setActiveTool(EditorTool.Select))
        useEditorStore.getState().setSelection(objectsSelection(filtered))
        if (center) centerCanonicalSelection()
      }}>Select results</button>
      <button type="button" className="btn btn-secondary text-xs" disabled={!!preview || !selection?.ids.length} onClick={() => useEditorStore.getState().setSelection(null)}>Clear</button>
    </div>
    {!!selectedObjects.length && <div className="p-2 border-b border-space-700 space-y-2" aria-label="Duplicate selection">
      <button type="button" className="btn btn-secondary text-xs" disabled={!!preview} title="Find a nearby free position (Ctrl/Cmd+D)" onClick={() => {
        setCopyError(null)
        if (duplicateCanonicalSelection()?.status === 'ready' && center) centerCanonicalSelection()
      }}>Duplicate</button>
      <p className="text-xs text-space-400">Copies include room doors, pinned labels, notes and internal corridors. External connections are detached.</p>
      <details>
        <summary className="cursor-pointer text-xs text-space-300">Place copy at offset…</summary>
        <form className="mt-2 space-y-2" onSubmit={event => {
          event.preventDefault()
          const delta = { x: Number(offset.x) * CANONICAL_UNITS_PER_CELL, y: Number(offset.y) * CANONICAL_UNITS_PER_CELL }
          if (!offset.x.trim() || !offset.y.trim() || !Number.isSafeInteger(delta.x) || !Number.isSafeInteger(delta.y) || (!delta.x && !delta.y)) {
            setCopyError('Enter a non-zero offset in cells. Values must resolve to whole map units.')
            return
          }
          setCopyError(null)
          if (duplicateCanonicalSelection(delta)?.status === 'ready' && center) centerCanonicalSelection()
        }}>
          <div className="grid grid-cols-2 gap-2">
            {(['x', 'y'] as const).map(axis => <label key={axis} className="text-xs text-space-300">{axis.toUpperCase()} offset (cells)
              <input type="number" step="any" aria-label={`Duplicate ${axis.toUpperCase()} offset (cells)`} className="input text-xs" value={offset[axis]} disabled={!!preview}
                onChange={event => { setOffset(value => ({ ...value, [axis]: event.target.value })); setCopyError(null) }} />
            </label>)}
          </div>
          <button type="submit" className="btn btn-secondary text-xs" disabled={!!preview}>Duplicate at offset</button>
        </form>
      </details>
      {copyError && <p role="alert" className="text-xs text-amber-300">{copyError}</p>}
    </div>}
    {selectedObjects.length > 1 && <div className="p-2 border-b border-space-700 space-y-2" aria-label="Selected objects">
      <div className="flex items-center justify-between"><span className="text-xs text-cyber-blue">{selectedObjects.length} selected</span>
        <button type="button" className="btn btn-secondary text-xs" disabled={!!preview} onClick={() => centerCanonicalSelection(true)}>Focus</button></div>
      <p className="text-xs text-space-400">Drag selected rooms, labels, corridors or junctions, or use canvas arrows. Connections stay attached and their approaches update automatically.</p>
    </div>}
    {selected && <div className="border-b border-space-700 p-2 space-y-2" aria-label="Selected object">
      <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-xs text-cyber-blue">{selected.title}</span>
        <button type="button" className="btn btn-secondary text-xs" disabled={!!preview || !selected.bounds} onClick={() => centerCanonicalSelection(true)}>Focus</button>
      </div>
      {selected.hidden && <p className="text-xs text-space-400">Hidden on the map. Show its layer to reveal it.</p>}
      {selected.locked && <p className="text-xs text-amber-300">Editing is locked by the map, room or layer.</p>}
      {selected.kind === 'junction' && <p className="text-xs text-space-400">Drag the marker or use canvas arrows to move this junction and its connected endpoints.</p>}
    </div>}
    <p className="px-2 py-1 text-[10px] text-space-400">Ctrl/Cmd-click toggles · Shift-click selects a range</p>
    {preview && <p className="px-3 py-2 text-xs text-amber-300">Finish the map preview to select objects.</p>}
    <div className="max-h-56 overflow-y-auto p-1 space-y-1" aria-label="Object results">
      {filtered.map(entry => <button key={entry.id} type="button" disabled={!!preview} aria-pressed={selectionContains(selection, entry.kind, entry.id)}
        className={`w-full rounded px-2 py-1.5 text-left text-xs disabled:opacity-40 ${selectionContains(selection, entry.kind, entry.id) ? 'bg-space-700 text-cyber-blue' : 'text-space-200 hover:bg-space-800'}`}
        onClick={event => {
          dispatch(actions.setActiveTool(EditorTool.Select))
          let next = objectsSelection([entry])
          if (event.shiftKey && rangeAnchor.current) {
            const from = filtered.findIndex(value => value.id === rangeAnchor.current)
            const to = filtered.findIndex(value => value.id === entry.id)
            next = from < 0 ? objectsSelection([entry]) : objectsSelection([
              ...selectionObjects(document!, deck.id, selection), ...filtered.slice(Math.min(from, to), Math.max(from, to) + 1),
            ])
          } else if (event.ctrlKey || event.metaKey || event.shiftKey) {
            next = toggleObjectSelection(document!, deck.id, selection, entry, useEditorStore.getState().editGroupMembers)
          }
          if (!event.shiftKey) rangeAnchor.current = entry.id
          useEditorStore.getState().setSelection(next)
          if (center) centerCanonicalSelection()
        }}>
        <span className="block truncate">{entry.title}</span>
        <span className="block truncate text-[10px] text-space-400">{entry.detail}</span>
        <span className="block truncate text-[10px] text-space-500">{entry.hidden ? 'Hidden · ' : ''}{entry.locked ? 'Locked · ' : ''}{entry.layerName || 'No layer'}</span>
      </button>)}
      {!filtered.length && <p className="p-2 text-xs text-space-400">{entries.length ? 'No matching objects. Reset filters to see all.' : 'Draw a room or generate a map to get started.'}</p>}
    </div>

  </section>
}
