import { useState } from 'react'
import { ROOM_TYPE_CONFIGS } from '@core/types'
import { useEditorStore } from '@store/index'
import { stableId, type Room, type EditorCommand } from '../../domain'
import { CANONICAL_UNITS_PER_CELL } from '../canvas/canonicalCanvasProjection'
import { airlockDeletionPlan, isAirlockChamber } from '../../domain/editorAirlockDeletion'

interface Props {
  deckId: string
  roomId: string
}

/** Read committed data: an unfinished canvas gesture must not become a form baseline. */
export function CanonicalRoomProperties({ deckId, roomId }: Props) {
  const room = useEditorStore(value => value.document?.decks
    .find(deck => deck.id === deckId)?.rooms.find(room => room.id === roomId))
  if (!room) return null
  return <RoomDetailsForm
    key={JSON.stringify([deckId, room.id, room.name, room.type, room.geometry])}
    deckId={deckId}
    room={room}
  />
}

function RoomDetailsForm({ deckId, room }: { deckId: string; room: Room }) {
  const deck = useEditorStore(value => value.document?.decks.find(deck => deck.id === deckId))!
  const airlock = isAirlockChamber(deck, room.id)
  const [name, setName] = useState(room.name)
  const [roomType, setRoomType] = useState(room.type)
  const [error, setError] = useState<string | null>(null)
  const baseGeometry = room.geometry.kind === 'rect' ? room.geometry : null
  const [geometry, setGeometry] = useState(() => ({
    x: String((baseGeometry?.x ?? 0) / CANONICAL_UNITS_PER_CELL),
    y: String((baseGeometry?.y ?? 0) / CANONICAL_UNITS_PER_CELL),
    width: String((baseGeometry?.width ?? 1024) / CANONICAL_UNITS_PER_CELL),
    height: String((baseGeometry?.height ?? 1024) / CANONICAL_UNITS_PER_CELL),
  }))
  const nextGeometry = { kind: 'rect' as const, ...Object.fromEntries(Object.entries(geometry)
    .map(([key, value]) => [key, Math.round(Number(value) * CANONICAL_UNITS_PER_CELL)])) } as { kind: 'rect'; x: number; y: number; width: number; height: number }
  const geometryValid = Object.values(geometry).every(value => value.trim() && Number.isFinite(Number(value)))
    && nextGeometry.width >= CANONICAL_UNITS_PER_CELL && nextGeometry.height >= CANONICAL_UNITS_PER_CELL
  const geometryChanged = baseGeometry !== null && (['x', 'y', 'width', 'height'] as const)
    .some(key => nextGeometry[key] !== baseGeometry[key])
  const changed = name !== room.name || roomType !== room.type || geometryChanged
  const roomTypes = Object.values(ROOM_TYPE_CONFIGS)
  const knownType = roomTypes.some(config => config.id === room.type)
  const cancel = () => {
    setName(room.name)
    setRoomType(room.type)
    if (baseGeometry) setGeometry({ x: String(baseGeometry.x / 1024), y: String(baseGeometry.y / 1024),
      width: String(baseGeometry.width / 1024), height: String(baseGeometry.height / 1024) })
    setError(null)
  }

  return (
    <div className="panel m-2">
      <div className="panel-header">Room Properties</div>
      <form
        className="p-3 space-y-3"
        onSubmit={event => {
          event.preventDefault()
          if (!geometryValid) return
          const commands: EditorCommand[] = [{
            type: 'UpdateRoomDetails', deckId: stableId(deckId), roomId: room.id, name, roomType,
          }]
          if (geometryChanged) commands.push({ type: 'ResizeRoom', deckId: stableId(deckId), roomId: room.id, geometry: nextGeometry })
          const result = useEditorStore.getState().executeTransaction({ commands })
          setError(result.status === 'rejected' ? result.message : null)
        }}
        onKeyDown={event => {
          // Native form navigation/undo must not trigger canvas shortcuts.
          event.stopPropagation()
          if (event.key === 'Escape') {
            event.preventDefault()
            cancel()
          }
        }}
      >
        <div>
          <label className="label" htmlFor="canonical-room-name">Name</label>
          <input id="canonical-room-name" className="input" type="text" required
            value={name} onChange={event => { setName(event.target.value); setError(null) }} />
        </div>
        <div>
          <label className="label" htmlFor="canonical-room-type">Type</label>
          <select id="canonical-room-type" className="input" value={roomType}
            onChange={event => { setRoomType(event.target.value); setError(null) }}>
            {!knownType && <option value={room.type}>{room.type}</option>}
            {roomTypes.map(config => <option key={config.id} value={config.id}>{config.name}</option>)}
          </select>
        </div>
        {baseGeometry && <div className="grid grid-cols-2 gap-2">
          {(['x', 'y', 'width', 'height'] as const).map(key => <div key={key}>
            <label className="label capitalize" htmlFor={`room-${key}`}>{key} (cells)</label>
            <input id={`room-${key}`} className="input" type="number" step="0.5" required
              min={key === 'width' || key === 'height' ? 1 : undefined}
              value={geometry[key]} onChange={event => { setGeometry({ ...geometry, [key]: event.target.value }); setError(null) }} />
          </div>)}
        </div>}
        {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
        <div className="flex gap-2">
          <button type="submit" className="btn btn-cyber flex-1 text-xs"
            disabled={!changed || !geometryValid || !name.trim() || !roomType.trim()}>Apply</button>
          <button type="button" className="btn btn-secondary text-xs" disabled={!changed && !error}
            onClick={cancel}>Cancel</button>
        </div>
        {airlock && <p className="text-xs text-gray-400">Remove this chamber and {airlockDeletionPlan(deck, room.id).doorIds.size} hatches. Neighbouring rooms stay; corridors keep their paths with free ends. One Undo restores the assembly.</p>}
        <button type="button" className="btn btn-secondary w-full text-xs text-red-400" onClick={() => {
          const result = useEditorStore.getState().executeTransaction({ commands: [{ type: airlock ? 'DeleteAirlock' : 'DeleteRoom', deckId: stableId(deckId), roomId: room.id }] })
          setError(result.status === 'rejected' ? result.message : null)
        }}>{airlock ? 'Delete airlock assembly' : 'Delete room & connected corridors'}</button>
      </form>
    </div>
  )
}
