import { useState } from 'react'
import { stableId } from '../../domain'
import { annotationPosition, type AnnotationContent, type EditorAnnotation, type EditorDocument } from '../../domain/editorDocument'
import { useEditorStore } from '../../store/editorStore'
import { actions, useEditor } from '../../store/EditorContext'
import { EditorTool } from '../../core/types'

const U = 1024

function roomOrigin(document: EditorDocument, deckId: string, roomId: string) {
  const room = document.decks.find(deck => deck.id === deckId)?.rooms.find(value => value.id === roomId)
  if (!room) return null
  if (room.geometry.kind === 'rect') return { x: room.geometry.x, y: room.geometry.y }
  let x = Infinity, y = Infinity
  for (const polygon of room.geometry.geometry.polygons) for (const point of polygon.outer) {
    x = Math.min(x, point.x); y = Math.min(y, point.y)
  }
  return { x, y }
}

function selectAnnotation(id: string) {
  useEditorStore.getState().setSelection({ kind: 'annotation', ids: [stableId(id)] })
}

export function CanonicalAnnotationPanel({ deckId, showList = true }: { deckId: string; showList?: boolean }) {
  const { dispatch } = useEditor()
  const document = useEditorStore(value => value.document) as EditorDocument | null
  const selection = useEditorStore(value => value.selection)
  const notes = document?.annotations?.filter(note => note.deckId === deckId) ?? []
  const selected = selection?.kind === 'annotation' && selection.ids.length === 1
    ? notes.find(note => note.id === selection.ids[0]) ?? null : null
  if (!document) return null
  return <>
    {showList && <div className="panel m-2 shrink-0">
      <div className="panel-header">Annotations</div>
      <div className="max-h-40 space-y-1 overflow-y-auto p-2">
        {!notes.length && <p className="px-2 py-1 text-xs text-space-400">Choose Annotate, then click the map.</p>}
        {notes.map(note => <button key={note.id} type="button" className={`w-full rounded px-2 py-1 text-left text-xs ${selected?.id === note.id ? 'bg-space-700 text-cyber-blue' : 'text-space-200 hover:bg-space-800'}`}
          onClick={() => { selectAnnotation(note.id); dispatch(actions.setActiveTool(EditorTool.Select)) }}>
          {note.visibility === 'gm' && <span className="mr-1 text-purple-300">GM</span>}{note.text.split(/\r?\n/, 1)[0]}
        </button>)}
      </div>
    </div>}
    {selected && <AnnotationForm key={JSON.stringify([selected.id, selected.text, selected.position, selected.width, selected.fontSize, selected.visibility, selected.roomId])}
      document={document} note={selected} />}
  </>
}

function AnnotationForm({ document, note }: { document: EditorDocument; note: EditorAnnotation }) {
  const { dispatch } = useEditor()
  const deck = document.decks.find(value => value.id === note.deckId)
  const [text, setText] = useState(note.text)
  const [x, setX] = useState(String(note.position.x / U))
  const [y, setY] = useState(String(note.position.y / U))
  const [width, setWidth] = useState(String(note.width / U))
  const [fontSize, setFontSize] = useState(String(note.fontSize / U))
  const [visibility, setVisibility] = useState(note.visibility)
  const [roomId, setRoomId] = useState(note.roomId ?? '')
  const [error, setError] = useState<string | null>(null)
  const numeric = [x, y, width, fontSize].every(value => value.trim() && Number.isFinite(Number(value)))
  const nextPosition = { x: Math.round(Number(x) * U), y: Math.round(Number(y) * U) }
  const nextWidth = Math.round(Number(width) * U)
  const nextFontSize = Math.round(Number(fontSize) * U)
  const valid = numeric && nextWidth >= 512 && nextWidth <= 131072 && nextFontSize >= 128 && nextFontSize <= 1024
    && nextWidth >= nextFontSize * 2 && text.length <= 4096 && Boolean(text.trim())
  const changed = text !== note.text || nextPosition.x !== note.position.x || nextPosition.y !== note.position.y
    || nextWidth !== note.width || nextFontSize !== note.fontSize || visibility !== note.visibility || (roomId || undefined) !== note.roomId
  const cancel = () => {
    setText(note.text); setX(String(note.position.x / U)); setY(String(note.position.y / U)); setWidth(String(note.width / U))
    setFontSize(String(note.fontSize / U)); setVisibility(note.visibility); setRoomId(note.roomId ?? ''); setError(null)
  }
  const changePin = (nextRoomId: string) => {
    if (!numeric || !Number.isSafeInteger(nextPosition.x) || !Number.isSafeInteger(nextPosition.y)) {
      setError('Enter valid X and Y coordinates before changing the room pin.')
      return
    }
    const absolute = annotationPosition(document, { ...note, position: nextPosition, ...(roomId ? { roomId: stableId(roomId) } : { roomId: undefined }) })
    const origin = nextRoomId ? roomOrigin(document, note.deckId, nextRoomId) : { x: 0, y: 0 }
    if (!origin) return
    setRoomId(nextRoomId)
    setX(String((absolute.x - origin.x) / U))
    setY(String((absolute.y - origin.y) / U))
    setError(null)
  }
  if (!deck) return null
  const positionLabel = roomId ? 'Offset (cells)' : 'Position (cells)'
  return <div className="panel m-2">
    <div className="panel-header">Annotation Properties</div>
    <form className="space-y-3 p-3" onSubmit={event => {
      event.preventDefault()
      if (!valid || !changed) return
      const content: AnnotationContent = { text, position: nextPosition, width: nextWidth, fontSize: nextFontSize, visibility,
        ...(roomId ? { roomId: stableId(roomId) } : {}) }
      const result = useEditorStore.getState().executeTransaction({ commands: [{ type: 'UpdateAnnotation', deckId: note.deckId, annotationId: note.id, content }] })
      setError(result.status === 'rejected' ? result.message : null)
    }} onKeyDown={event => {
      event.stopPropagation()
      if (event.key === 'Escape') { event.preventDefault(); cancel() }
    }}>
      <div><label className="label" htmlFor="annotation-text">Text</label><textarea id="annotation-text" className="input h-24 resize-y font-mono text-xs" required maxLength={4096} value={text}
        onChange={event => { setText(event.target.value); setError(null) }} /></div>
      <div className="grid grid-cols-2 gap-2">{([['x', x, setX], ['y', y, setY]] as const).map(([axis, value, setValue]) => <div key={axis}>
        <label className="label" htmlFor={`annotation-${axis}`}>{axis.toUpperCase()} {positionLabel}</label><input id={`annotation-${axis}`} className="input" type="number" step="0.125" required value={value}
          onChange={event => { setValue(event.target.value); setError(null) }} /></div>)}</div>
      <div className="grid grid-cols-2 gap-2"><div><label className="label" htmlFor="annotation-width">Width (cells)</label><input id="annotation-width" className="input" type="number" min={Math.max(0.5, Number(fontSize) * 2)} max="128" step="0.125" required value={width}
        onChange={event => { setWidth(event.target.value); setError(null) }} /></div><div><label className="label" htmlFor="annotation-font">Font (cells)</label><input id="annotation-font" className="input" type="number" min="0.125" max="1" step="0.125" required value={fontSize}
          onChange={event => { setFontSize(event.target.value); setError(null) }} /></div></div>
      <div><label className="label" htmlFor="annotation-visibility">Visibility</label><select id="annotation-visibility" className="input" value={visibility} onChange={event => { setVisibility(event.target.value as typeof visibility); setError(null) }}><option value="player">Player</option><option value="gm">GM only</option></select></div>
      <div><label className="label" htmlFor="annotation-room">Pin to room</label><select id="annotation-room" className="input" value={roomId} onChange={event => changePin(event.target.value)}><option value="">Unpinned</option>{deck.rooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}</select>
        <p className="mt-1 text-xs text-space-400">Pinning keeps this note in the same map position and stores its room-relative offset.</p></div>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
      <div className="flex gap-2"><button type="submit" className="btn btn-cyber flex-1 text-xs" disabled={!valid || !changed}>Apply</button><button type="button" className="btn btn-secondary text-xs" disabled={!changed && !error} onClick={cancel}>Cancel</button></div>
      <button type="button" className="btn btn-secondary w-full text-xs text-red-400" onClick={() => {
        const result = useEditorStore.getState().executeTransaction({ commands: [{ type: 'DeleteAnnotation', deckId: note.deckId, annotationId: note.id }] })
        if (result.status !== 'rejected') dispatch(actions.clearSelection())
        else setError(result.message)
      }}>Delete annotation</button>
    </form>
  </div>
}
