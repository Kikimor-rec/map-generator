import { selectionObjects } from '../../store/editorSelection'
import { useEffect, useMemo, useState, type DragEvent } from 'react'
import { CUSTOM_LAYER_ROLES, isVectorLayer } from '../../domain/editorLayers'
import { stableId, type EditorCommand, type MapLayer, type StableId } from '../../domain'
import { useEditorStore } from '../../store'

type AssignmentKind = 'room' | 'route' | 'door' | 'annotation' | 'prop'

const roleLabel = (role: string) => role.replace(/(^|[-_ ])\w/g, value => value.toUpperCase())

function selectionEntities(kind: string | undefined, ids: readonly StableId[], deckId: StableId, document: ReturnType<typeof useEditorStore.getState>['document']) {
  if (!document || !kind) return []
  const objects = selectionObjects(document, deckId, { kind, ids })
  if (objects.some(object => object.kind === 'junction')) return []
  return objects.map(object => ({ kind: (object.kind === 'corridor' ? 'route' : object.kind) as AssignmentKind, id: object.id }))
}

function layerItemCount(layer: MapLayer, annotationCount: number, implicitLabelCount: number): number {
  return layer.elements.filter(element => element.kind !== 'port').length + annotationCount + implicitLabelCount
}

/** Canonical layer controls deliberately work from committed document state. */
export function CanonicalLayersPanel() {
  const document = useEditorStore(state => state.document)
  const activeDeckId = useEditorStore(state => state.activeDeckId)
  const selection = useEditorStore(state => state.selection)
  const [expanded, setExpanded] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [draggedLayerId, setDraggedLayerId] = useState<StableId | null>(null)
  const [renaming, setRenaming] = useState<{ readonly id: StableId; readonly name: string } | null>(null)
  const [newLayerName, setNewLayerName] = useState('')
  const [newLayerRole, setNewLayerRole] = useState<(typeof CUSTOM_LAYER_ROLES)[number]>('vector')
  const [targetLayerId, setTargetLayerId] = useState('')
  const [opacityDraft, setOpacityDraft] = useState<{ readonly id: StableId; readonly value: string } | null>(null)

  const deck = document?.decks.find(value => value.id === activeDeckId) ?? null
  const layers = useMemo(() => deck === null ? [] : [...deck.layers].sort((left, right) =>
    left.order - right.order || left.id.localeCompare(right.id)
  ), [deck])
  const selectedEntities = deck === null ? [] : selectionEntities(selection?.kind, selection?.ids ?? [], deck.id, document)

  useEffect(() => {
    setError(null)
    setDraggedLayerId(null)
    setRenaming(null)
    setOpacityDraft(null)
    setTargetLayerId('')
  }, [document?.id, deck?.id])

  if (deck === null) return null

  const execute = (commands: readonly EditorCommand[]) => {
    const result = useEditorStore.getState().executeTransaction({ commands })
    setError(result.status === 'rejected' ? result.message : null)
    return result.status !== 'rejected'
  }
  const updateLayer = (layerId: StableId, patch: Extract<EditorCommand, { type: 'UpdateLayer' }>['patch']) =>
    execute([{ type: 'UpdateLayer', deckId: deck.id, layerId, patch }])
  const reorder = (layerIds: readonly StableId[]) => execute([{ type: 'ReorderLayers', deckId: deck.id, layerIds }])
  const move = (layerId: StableId, direction: -1 | 1) => {
    const index = layers.findIndex(layer => layer.id === layerId)
    const target = index + direction
    if (target < 0 || target >= layers.length) return
    const ids = layers.map(layer => layer.id)
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    reorder(ids)
  }
  const handleDrop = (event: DragEvent<HTMLDivElement>, targetId: StableId) => {
    event.preventDefault()
    if (draggedLayerId === null || draggedLayerId === targetId) return
    const ids = layers.map(layer => layer.id).filter(id => id !== draggedLayerId)
    const targetIndex = ids.indexOf(targetId)
    if (targetIndex < 0) return
    ids.splice(targetIndex, 0, draggedLayerId)
    reorder(ids)
    setDraggedLayerId(null)
  }
  const annotationCount = (layerId: StableId) => document?.annotations?.filter(note =>
    note.deckId === deck.id && note.layerId === layerId
  ).length ?? 0
  const propCount = (layerId: StableId) => document?.props?.filter(prop => prop.deckId === deck.id && prop.layerId === layerId).length ?? 0
  const selectionLabel = selectedEntities.length === 1
    ? `Move ${selectedEntities[0].kind}`
    : `Move ${selectedEntities.length} selected objects`

  return <section id="canonical-layers-panel" className="panel m-2 shrink-0" aria-labelledby="canonical-layers-title">
    <div className="panel-header flex items-center justify-between gap-2">
      <button id="canonical-layers-title" type="button" className="text-left" aria-expanded={expanded}
        onClick={() => setExpanded(value => !value)}>Layers</button>
      <button type="button" className="btn btn-secondary px-2 py-1 text-xs" onClick={() =>
        execute([{ type: 'OrganizeLayers', deckId: deck.id }])}>Organize layers</button>
    </div>
    {expanded && <div className="space-y-3 p-2" onKeyDown={event => event.stopPropagation()}>
      <div className="max-h-64 space-y-1 overflow-y-auto pr-1">
        {layers.map((layer, index) => {
          const items = layerItemCount(layer, annotationCount(layer.id) + propCount(layer.id), layer.role === 'labels' ? deck.rooms.length : 0)
          const isRenaming = renaming?.id === layer.id
          const opacityValue = opacityDraft?.id === layer.id ? opacityDraft.value : String(Math.round(layer.opacity * 100))
          const opacity = Number(opacityValue) / 100
          const opacityValid = opacityValue.trim() !== '' && Number.isFinite(opacity) && opacity >= 0 && opacity <= 1
          return <div key={layer.id} draggable onDragStart={() => setDraggedLayerId(layer.id)}
            onDragEnd={() => setDraggedLayerId(null)} onDragOver={event => event.preventDefault()}
            onDrop={event => handleDrop(event, layer.id)}
            className="rounded border border-space-700 bg-space-800 p-2 text-xs">
            <div className="flex items-center gap-1">
              {isRenaming ? <input className="input min-w-0 flex-1 py-1 text-xs" aria-label={`Rename ${layer.name}`}
                value={renaming.name} onChange={event => setRenaming({ id: layer.id, name: event.target.value })} />
                : <span className="min-w-0 flex-1 truncate font-medium text-space-100" title={layer.name}>{layer.name}</span>}
              <button type="button" className="btn btn-secondary px-1.5 py-1 text-xs" aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
                onClick={() => updateLayer(layer.id, { visible: !layer.visible })}>{layer.visible ? 'Hide' : 'Show'}</button>
              <button type="button" className="btn btn-secondary px-1.5 py-1 text-xs" aria-label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
                onClick={() => updateLayer(layer.id, { locked: !layer.locked })}>{layer.locked ? 'Unlock' : 'Lock'}</button>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1 text-space-400">
              <span>{roleLabel(layer.role)} · {items} items</span>
              <button type="button" className="btn btn-secondary px-1.5 py-0.5 text-xs" aria-label={`Solo ${layer.name}`} onClick={() =>
                execute(layers.map(value => ({ type: 'UpdateLayer' as const, deckId: deck.id, layerId: value.id, patch: { visible: value.id === layer.id } })))}>Solo</button>
              <button type="button" className="btn btn-secondary px-1.5 py-0.5 text-xs" aria-label={`Lock other layers except ${layer.name}`} onClick={() =>
                execute(layers.map(value => ({ type: 'UpdateLayer' as const, deckId: deck.id, layerId: value.id, patch: { locked: value.id !== layer.id } })))}>Lock others</button>
              <button type="button" className="btn btn-secondary px-1.5 py-0.5 text-xs" disabled={index === 0}
                aria-label={`Move ${layer.name} up`} onClick={() => move(layer.id, -1)}>Up</button>
              <button type="button" className="btn btn-secondary px-1.5 py-0.5 text-xs" disabled={index === layers.length - 1}
                aria-label={`Move ${layer.name} down`} onClick={() => move(layer.id, 1)}>Down</button>
              {isRenaming ? <>
                <button type="button" className="btn btn-cyber px-1.5 py-0.5 text-xs" disabled={!renaming.name.trim()}
                  onClick={() => { if (updateLayer(layer.id, { name: renaming.name })) setRenaming(null) }}>Apply</button>
                <button type="button" className="btn btn-secondary px-1.5 py-0.5 text-xs" onClick={() => setRenaming(null)}>Cancel</button>
              </> : <button type="button" className="btn btn-secondary px-1.5 py-0.5 text-xs" aria-label={`Rename ${layer.name}`} onClick={() => setRenaming({ id: layer.id, name: layer.name })}>Rename</button>}
              <button type="button" className="btn btn-secondary px-1.5 py-0.5 text-xs text-red-400" aria-label={`Delete ${layer.name}`} disabled={items > 0}
                onClick={() => execute([{ type: 'DeleteLayer', deckId: deck.id, layerId: layer.id }])}>Delete</button>
            </div>
            <div className="mt-2 flex items-end gap-2"><label className="block min-w-0 flex-1 text-space-400" htmlFor={`opacity-${layer.id}`}>Opacity (0–100)
              <input id={`opacity-${layer.id}`} className="input mt-1 py-1 text-xs" type="number" min="0" max="100" step="1" value={opacityValue} aria-label={`Opacity for ${layer.name}`}
                onChange={event => setOpacityDraft({ id: layer.id, value: event.target.value })} />
            </label><button type="button" className="btn btn-secondary px-2 py-1 text-xs" aria-label={`Apply opacity for ${layer.name}`} disabled={!opacityValid || opacity === layer.opacity}
              onClick={() => { if (updateLayer(layer.id, { opacity })) setOpacityDraft(null) }}>Apply</button></div>
          </div>
        })}
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn btn-secondary flex-1 text-xs" onClick={() =>
          execute(layers.map(layer => ({ type: 'UpdateLayer' as const, deckId: deck.id, layerId: layer.id, patch: { visible: true } })))}>Show all</button>
        <button type="button" className="btn btn-secondary flex-1 text-xs" onClick={() =>
          execute(layers.map(layer => ({ type: 'UpdateLayer' as const, deckId: deck.id, layerId: layer.id, patch: { locked: false } })))}>Unlock all</button>
      </div>
      <form className="space-y-2" onSubmit={event => {
        event.preventDefault()
        if (!newLayerName.trim()) return
        if (execute([{ type: 'CreateLayer', deckId: deck.id, layerId: stableId(crypto.randomUUID()), name: newLayerName, role: newLayerRole }])) setNewLayerName('')
      }}>
        <label className="label" htmlFor="new-canonical-layer">New custom layer</label>
        <div className="flex gap-2"><input id="new-canonical-layer" className="input min-w-0 flex-1" value={newLayerName}
          onChange={event => setNewLayerName(event.target.value)} placeholder="Layer name" />
          <select className="input w-24" aria-label="Custom layer type" value={newLayerRole} onChange={event => setNewLayerRole(event.target.value as typeof newLayerRole)}>
            {CUSTOM_LAYER_ROLES.map(role => <option key={role} value={role}>{roleLabel(role)}</option>)}
          </select></div>
        <button type="submit" className="btn btn-cyber w-full text-xs" disabled={!newLayerName.trim()}>Create custom layer</button>
      </form>
      {selectedEntities.length > 0 && <div className="space-y-2">
        <label className="label" htmlFor="move-selection-layer">{selectionLabel}</label>
        <div className="flex gap-2"><select id="move-selection-layer" className="input min-w-0 flex-1" value={targetLayerId} onChange={event => setTargetLayerId(event.target.value)}>
          <option value="">Choose a layer…</option>{layers.filter(layer => selectedEntities.every(entity => entity.kind === 'annotation') || isVectorLayer(layer)).map(layer => <option key={layer.id} value={layer.id}>{layer.name}</option>)}
        </select><button type="button" className="btn btn-cyber text-xs" disabled={!targetLayerId} onClick={() =>
          execute([{ type: 'AssignToLayer', deckId: deck.id, layerId: stableId(targetLayerId), entities: selectedEntities }])}>Move</button></div>
      </div>}
      {error && <p role="alert" aria-live="polite" className="text-xs text-red-400">{error}</p>}
      <p className="text-xs text-space-400">Room numbers follow the Labels layer; GM notes follow their own layer.</p>
    </div>}
  </section>
}
