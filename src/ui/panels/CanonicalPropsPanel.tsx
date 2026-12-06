import { useState } from 'react'
import { stableId } from '../../domain'
import { propPosition, propTemplates, type EditorProp, type PropContent } from '../../domain/editorProps'
import { isEntityEditLocked } from '../../domain/editorLayers'
import { useEditorStore } from '../../store/editorStore'
import { actions, useEditor } from '../../store/EditorContext'
import { EditorTool } from '../../core/types'

const U = 1024

export function CanonicalPropsPanel({ deckId, templateId, onTemplateChange }: { deckId: string; templateId: string; onTemplateChange: (templateId: string) => void }) {
  const { dispatch } = useEditor()
  const document = useEditorStore(value => value.document)
  const selection = useEditorStore(value => value.selection)
  const prop = document?.props?.find(value => value.deckId === deckId && value.id === selection?.ids[0] && (selection.kind === 'prop' || selection.kind === 'mixed'))
  return <div className="space-y-2"> <div className="panel m-2"><div className="panel-header">Object library</div><div className="space-y-2 p-3"><label className="label" htmlFor="prop-template">Template</label><select id="prop-template" className="input" value={templateId} onChange={event => { onTemplateChange(event.target.value); dispatch(actions.setActiveTool(EditorTool.Object)) }}>{propTemplates.map(template => <option key={template.id} value={template.id}>{template.name}</option>)}</select><button type="button" className="btn btn-cyber w-full text-xs" onClick={() => dispatch(actions.setActiveTool(EditorTool.Object))}>Place selected object</button><p className="text-xs text-space-400">Click inside a room to attach the object. Keep doors and corridors clear.</p></div></div>{prop && document && selection?.ids.length === 1 && <PropInspector key={`${prop.id}:${JSON.stringify(prop)}:${JSON.stringify(propPosition(document, prop))}`} prop={prop} document={document} />}</div>
}

function PropInspector({ prop, document }: { prop: EditorProp; document: NonNullable<ReturnType<typeof useEditorStore.getState>['document']> }) {
  const deck = document.decks.find(value => value.id === prop.deckId)
  const absolute = propPosition(document, prop)
  const [name, setName] = useState(prop.name)
  const [x, setX] = useState(String(absolute.x / U)); const [y, setY] = useState(String(absolute.y / U))
  const [width, setWidth] = useState(String(prop.width / U)); const [height, setHeight] = useState(String(prop.height / U))
  const [rotation, setRotation] = useState(String(prop.rotation)); const [visibility, setVisibility] = useState(prop.visibility)
  const [roomId, setRoomId] = useState(prop.roomId ?? ''); const [error, setError] = useState<string | null>(null)
  if (!deck) return null
  const values = [x, y, width, height, rotation]
  const numeric = values.every(value => value.trim() && Number.isFinite(Number(value)))
  const centre = { x: Math.round(Number(x) * U), y: Math.round(Number(y) * U) }
  const next = { width: Math.round(Number(width) * U), height: Math.round(Number(height) * U), rotation: Math.round(Number(rotation)) }
  const valid = numeric && Number.isSafeInteger(centre.x) && Number.isSafeInteger(centre.y) && next.width >= 32 && next.width <= 131072 && next.height >= 32 && next.height <= 131072 && Number.isInteger(Number(rotation)) && next.rotation >= 0 && next.rotation <= 359 && Boolean(name.trim()) && name.length <= 256
  const parentLocked = isEntityEditLocked(document, deck, 'prop', prop.id, prop.layerId, ['geometry', 'content', 'style']) || !!prop.roomId && isEntityEditLocked(document, deck, 'room', prop.roomId, undefined, ['geometry', 'content', 'style'])
  const locked = prop.locked || parentLocked
  const cancel = () => { setName(prop.name); setX(String(absolute.x / U)); setY(String(absolute.y / U)); setWidth(String(prop.width / U)); setHeight(String(prop.height / U)); setRotation(String(prop.rotation)); setVisibility(prop.visibility); setRoomId(prop.roomId ?? ''); setError(null) }
  const content = (): PropContent => {
    const target = roomId ? deck.rooms.find(room => room.id === roomId) : undefined
    const origin = target?.geometry.kind === 'rect' ? { x: target.geometry.x, y: target.geometry.y } : target ? (() => { const points = target.geometry.geometry.polygons.flatMap(polygon => polygon.outer); return { x: Math.min(...points.map(point => point.x)), y: Math.min(...points.map(point => point.y)) } })() : { x: 0, y: 0 }
    return { templateId: prop.templateId, name: name.trim(), position: { x: centre.x - origin.x, y: centre.y - origin.y }, width: next.width, height: next.height, rotation: next.rotation, visibility, ...(roomId ? { roomId: stableId(roomId) } : {}) }
  }
  return <div className="panel m-2"><div className="panel-header">Object Properties</div><form className="space-y-3 p-3" onSubmit={event => { event.preventDefault(); if (!valid || locked) return; const current = useEditorStore.getState().document?.props?.find(value => value.id === prop.id); if (current !== prop) { setError('This object changed; reopen its inspector.'); return }; const result = useEditorStore.getState().executeTransaction({ commands: [{ type: 'UpdateProp', deckId: prop.deckId, propId: prop.id, content: content() }] }); setError(result.status === 'rejected' ? result.message : null) }} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); cancel() } }}>
    <p className="text-xs text-space-400">{prop.origin === 'interior' ? 'Generated object. Moving or editing makes it manual; a reroll keeps manual objects.' : 'Manual object. Kept when regenerating room interiors.'}</p>
    <div><label className="label" htmlFor="prop-name">Name</label><input id="prop-name" className="input" required maxLength={256} disabled={locked} value={name} onChange={event => { setName(event.target.value); setError(null) }} /></div>
    <div className="grid grid-cols-2 gap-2">{([['x', x, setX], ['y', y, setY], ['width', width, setWidth], ['height', height, setHeight]] as const).map(([field, value, setValue]) => <div key={field}><label className="label capitalize" htmlFor={`prop-${field}`}>{field === 'x' || field === 'y' ? 'World centre' : 'Size'} {field.toUpperCase()} (cells)</label><input id={`prop-${field}`} className="input" type="number" step="0.03125" required disabled={locked} value={value} onChange={event => { setValue(event.target.value); setError(null) }} /></div>)}</div>
    <div><label className="label" htmlFor="prop-rotation">Angle (degrees)</label><input id="prop-rotation" className="input" type="number" min="0" max="359" step="1" required disabled={locked} value={rotation} onChange={event => { setRotation(event.target.value); setError(null) }} /></div>
    <div><label className="label" htmlFor="prop-room">Room attachment</label><select id="prop-room" className="input" disabled={locked} value={roomId} onChange={event => { setRoomId(event.target.value); setError(null) }}><option value="">Unpinned</option>{deck.rooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}</select></div>
    <div><label className="label" htmlFor="prop-visibility">Privacy</label><select id="prop-visibility" className="input" disabled={locked} value={visibility} onChange={event => { setVisibility(event.target.value as typeof visibility); setError(null) }}><option value="player">Player</option><option value="gm">GM only</option></select></div>
    {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    <div className="flex gap-2"><button type="submit" className="btn btn-cyber flex-1 text-xs" disabled={!valid || locked}>Apply</button><button type="button" className="btn btn-secondary text-xs" onClick={cancel}>Cancel</button></div>
    <button type="button" className="btn btn-secondary w-full text-xs" disabled={parentLocked} onClick={() => { const result = useEditorStore.getState().executeTransaction({ commands: [{ type: 'SetPropLocked', deckId: prop.deckId, propId: prop.id, locked: !prop.locked }] }); setError(result.status === 'rejected' ? result.message : null) }}>{prop.locked ? 'Unlock object' : 'Lock object'}</button>
    <button type="button" className="btn btn-secondary w-full text-xs text-red-400" disabled={locked} onClick={() => { const result = useEditorStore.getState().executeTransaction({ commands: [{ type: 'DeleteProp', deckId: prop.deckId, propId: prop.id }] }); if (result.status !== 'rejected') useEditorStore.getState().setSelection(null); else setError(result.message) }}>Delete object</button>
  </form></div>
}
