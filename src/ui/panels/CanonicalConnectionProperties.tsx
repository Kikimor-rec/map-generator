import { polygonWallKey, roomWalls, type PolygonWallBoundary } from '../../domain/roomPortGeometry'
import { useState } from 'react'
import { actions, useEditor } from '../../store/EditorContext'
import { useEditorStore } from '../../store/editorStore'
import { EditorTool } from '../../core/types'
import { stableId, type MapDeck, type Door, type Route, type IntPoint, type RouteEndpoint } from '../../domain'
import { reconnectRouteEndpointToRoom } from '../canvas/routeEndpointEditing'
import { insertRouteDetour, offsetInteriorRouteSegment } from '../canvas/routePathEditing'

const U = 1024
const select = (kind: string, id: string) => useEditorStore.getState().setSelection({ kind, ids: [stableId(id)] })

export function CanonicalRoomConnections({ deckId, roomId }: { deckId: string; roomId: string }) {
  const deck = useEditorStore(state => state.document?.decks.find(deck => deck.id === deckId))
  const { dispatch } = useEditor()
  const [target, setTarget] = useState('')
  if (!deck) return null
  const routes = deck.routes.filter(route => [route.startAnchor, route.endAnchor]
    .some(anchor => (anchor.kind === 'roomPort' || anchor.kind === 'door') && anchor.roomId === roomId))
  return <div className="panel m-2">
    <div className="panel-header">Connections & doors</div>
    <div className="p-3 space-y-3 text-sm">
      <label className="label" htmlFor="connect-room">Connect to room</label>
      <select id="connect-room" className="input" value={target} onChange={event => setTarget(event.target.value)}>
        <option value="">Choose a room…</option>
        {deck.rooms.filter(room => room.id !== roomId).map(room => <option key={room.id} value={room.id}>{room.name}</option>)}
      </select>
      <button className="btn btn-secondary w-full text-xs" disabled={!target || !deck.rooms.some(room => room.id === target)} onClick={() => {
        const routeId = stableId(crypto.randomUUID())
        const result = useEditorStore.getState().executeTransaction({ commands: [{
          type: 'CreateRoute', deckId: deck.id, routeId, startRoomId: stableId(roomId), endRoomId: stableId(target), width: U,
        }] })
        if (result.status !== 'rejected') { select('corridor', routeId); dispatch(actions.setActiveTool(EditorTool.Select)) }
      }}>Create corridor</button>
      {routes.map((route, index) => <button key={route.id} className="btn btn-secondary w-full text-left text-xs"
        onClick={() => select('corridor', route.id)}>Edit corridor {index + 1}</button>)}
      {deck.doors.filter(door => door.roomId === roomId).map((door, index) => <button key={door.id}
        className="btn btn-secondary w-full text-left text-xs" onClick={() => select('door', door.id)}>
        Door {index + 1} · {door.semantic}
      </button>)}
      <p className="text-xs text-space-400">Use the Door tool, then click a room wall to add a door.</p>
    </div>
  </div>
}

export function CanonicalConnectionProperties() {
  const document = useEditorStore(state => state.document)
  const activeDeckId = useEditorStore(state => state.activeDeckId)
  const selection = useEditorStore(state => state.selection)
  const deck = document?.decks.find(deck => deck.id === activeDeckId)
  if (!deck || selection?.ids.length !== 1) return null
  if (selection.kind === 'corridor' || selection.kind === 'route') {
    const route = deck.routes.find(route => route.id === selection.ids[0])
    return route ? <RouteProperties key={JSON.stringify(route)} deck={deck} route={route} /> : null
  }
  if (selection.kind === 'door') {
    const door = deck.doors.find(door => door.id === selection.ids[0])
    const port = deck.rooms.find(room => room.id === door?.roomId)?.ports.find(port => port.id === door?.portId)
    return door && port ? <DoorProperties key={JSON.stringify([door, port])} deck={deck} door={door} side={port.side} offset={port.offset} boundary={port.boundary} /> : null
  }
  return null
}

function RouteProperties({ deck, route }: { deck: MapDeck; route: Route }) {
  const [width, setWidth] = useState(String(route.width / U))
  const [message, setMessage] = useState<string | null>(null)
  const points = route.path.points.map(point => point.position)
  const changePath = (next: IntPoint[] | null) => {
    if (!next) { setMessage('This segment is too short or would collapse. Try the other direction.'); return }
    const result = useEditorStore.getState().executeTransaction({ commands: [{
      type: 'UpdateRoutePath', deckId: deck.id, routeId: route.id, points: next,
    }] })
    setMessage(result.status === 'rejected' ? result.message : null)
  }
  const roomName = (id: string) => deck.rooms.find(room => room.id === id)?.name ?? id
  return <div className="panel m-2">
    <div className="panel-header">Corridor Properties</div>
    <div className="p-3 space-y-3 text-sm" onKeyDown={event => event.stopPropagation()}>
      <p className="text-space-300">{[route.startAnchor, route.endAnchor].map(anchor =>
        anchor.kind === 'roomPort' || anchor.kind === 'door' ? roomName(anchor.roomId) : 'Junction').join(' → ')}</p>
      <label className="label" htmlFor="route-width">Width (cells)</label>
      <p className="text-xs text-space-400">Drag the corridor body or use canvas arrows to move its path. Doors and junctions stay connected; approaches rebuild automatically.</p>
      <input id="route-width" className="input" type="number" min="0.25" step="0.25" value={width} onChange={event => setWidth(event.target.value)} />
      <button className="btn btn-cyber w-full text-xs" disabled={!width.trim() || !Number.isFinite(Number(width)) || Number(width) <= 0 || Number(width) * U === route.width}
        onClick={() => {
          const result = useEditorStore.getState().executeTransaction({ commands: [{ type: 'UpdateRouteWidth', deckId: deck.id, routeId: route.id, width: Math.round(Number(width) * U) }] })
          setMessage(result.status === 'rejected' ? result.message : null)
        }}>Apply width</button>
      <div className="grid grid-cols-2 gap-2">
        <button className="btn btn-secondary text-xs" onClick={() => changePath(insertRouteDetour(points, -U))}>Add bend −</button>
        <button className="btn btn-secondary text-xs" onClick={() => changePath(insertRouteDetour(points, U))}>Add bend +</button>
      </div>
      <p className="text-xs text-space-400">Drag a segment handle on the map, or use the buttons below. Zoom in to reveal short segments. Endpoints remain attached.</p>
      {points.slice(1, -2).map((point, index) => <div key={index} className="flex items-center gap-2">
        <span className="flex-1 text-xs">Segment {index + 2}</span>
        <button className="btn btn-secondary text-xs" aria-label={`Move segment ${index + 2} negative`}
          onClick={() => changePath(offsetInteriorRouteSegment(points, index + 1, -U))}>{point.y === points[index + 2].y ? '↑' : '←'}</button>
        <button className="btn btn-secondary text-xs" aria-label={`Move segment ${index + 2} positive`}
          onClick={() => changePath(offsetInteriorRouteSegment(points, index + 1, U))}>{point.y === points[index + 2].y ? '↓' : '→'}</button>
      </div>)}
      <details className="border-t border-space-600 pt-2">
        <summary className="cursor-pointer py-2">Reconnect endpoints</summary>
        <EndpointConnection deck={deck} route={route} endpoint="start" />
        <EndpointConnection deck={deck} route={route} endpoint="end" />
      </details>
      {message && <p role="alert" className="text-xs text-amber-300">{message}</p>}
      <button className="btn btn-secondary w-full text-xs text-red-400" onClick={() => {
        useEditorStore.getState().executeTransaction({ commands: [{ type: 'DeleteRoute', deckId: deck.id, routeId: route.id }] })
      }}>Delete corridor</button>
    </div>
  </div>
}

function EndpointConnection({ deck, route, endpoint }: { deck: MapDeck; route: Route; endpoint: RouteEndpoint }) {
  const [roomId, setRoomId] = useState('')
  const [wall, setWall] = useState('west')
  const selectedRoom = deck.rooms.find(room => room.id === roomId)
  const walls = selectedRoom ? roomWalls(selectedRoom.geometry) : []
  const key = (value: typeof walls[number]) => value.boundary ? polygonWallKey(value.boundary) : value.side
  const chosen = walls.find(value => key(value) === wall) ?? walls[0]
  const [error, setError] = useState<string | null>(null)
  const label = endpoint === 'start' ? 'Start' : 'End'
  return <fieldset className="space-y-2 border-t border-space-700 py-3">
    <legend className="text-xs text-space-300">{label} connection</legend>
    <label className="label" htmlFor={`route-${endpoint}-room`}>{label} room</label>
    <select id={`route-${endpoint}-room`} className="input" value={roomId} onChange={event => setRoomId(event.target.value)}>
      <option value="">Choose a room…</option>
      {deck.rooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}
    </select>
    <label className="label" htmlFor={`route-${endpoint}-wall`}>{label} wall</label>
    <select id={`route-${endpoint}-wall`} className="input" value={chosen ? key(chosen) : ''} onChange={event => setWall(event.target.value)}>
      {walls.map(value => <option key={key(value)} value={key(value)}>{value.boundary ? `Edge ${value.boundary.edgeIndex+1} · ${value.boundary.holeIndex === undefined ? 'outer' : `courtyard ${value.boundary.holeIndex+1}`} · ${value.side}` : value.side}</option>)}
    </select>
    <button type="button" className="btn btn-secondary w-full text-xs" disabled={!roomId || !chosen}
      onClick={() => {
        try {
          const transaction = reconnectRouteEndpointToRoom(deck, route, endpoint, stableId(roomId), chosen.side, stableId(crypto.randomUUID()), chosen.boundary)
          const result = useEditorStore.getState().executeTransaction(transaction)
          setError(result.status === 'rejected' ? result.message : null)
        } catch (error) {
          setError(error instanceof Error ? error.message : 'The connection could not be changed.')
        }
      }}>Reconnect {endpoint}</button>
    <p className="text-xs text-space-400">Uses the middle of the chosen wall. Creates a doorway if needed; Undo restores the whole change.</p>
    {error && <p role="alert" className="text-xs text-amber-300">{error}</p>}
  </fieldset>
}

function DoorProperties({ deck, door, side, offset, boundary }: { deck: MapDeck; door: Door; side: 'north' | 'east' | 'south' | 'west'; offset: number; boundary?: PolygonWallBoundary }) {
  const interlock = deck.pressure?.interlockGroups.find(group => group.id === door.interlockGroupId)
  const protectedDoor = door.pressureBoundary || door.exterior || door.interlockGroupId !== undefined
  const [semantic, setSemantic] = useState(door.semantic)
  const walls = roomWalls(deck.rooms.find(room => room.id === door.roomId)!.geometry)
  const wallKey = (value: typeof walls[number]) => value.boundary ? polygonWallKey(value.boundary) : value.side
  const initialWall = boundary ? polygonWallKey(boundary) : side
  const [wall, setWall] = useState(initialWall)
  const [position, setPosition] = useState(String(offset * 100))
  const [error, setError] = useState<string | null>(null)
  const types = ['standard', 'airlock', 'secure', 'blast', 'emergency', 'hidden']
  const changed = semantic !== door.semantic || wall !== initialWall || Math.abs(Number(position) / 100 - offset) > 0.00001
  return <div className="panel m-2">
    <div className="panel-header">Door Properties</div>
    <form className="p-3 space-y-3 text-sm" onKeyDown={event => event.stopPropagation()} onSubmit={event => {
      event.preventDefault()
      const chosen = walls.find(value => wallKey(value) === wall)
      if (!chosen) {setError('Choose an existing room wall');return}
      const result = useEditorStore.getState().executeTransaction({ commands: [{ type: 'UpdateDoor', deckId: deck.id, doorId: door.id,
        semantic, side: chosen.side, boundary: chosen.boundary, offset: Number(position) / 100 }] })
      setError(result.status === 'rejected' ? result.message : null)
    }}>
      <button type="button" className="btn btn-secondary w-full text-xs" onClick={() => select('room', door.roomId)}>Select room</button>
      {interlock && <button type="button" className="btn btn-secondary w-full text-xs" onClick={() => select('room', interlock.chamberRoomId)}>Select airlock chamber</button>}
      <label className="label" htmlFor="door-type">Door type</label>
      <select id="door-type" className="input" value={semantic} onChange={event => setSemantic(event.target.value)}>
        {!types.includes(door.semantic) && <option value={door.semantic}>{door.semantic}</option>}
        {types.map(type => <option key={type}>{type}</option>)}
      </select>
      <label className="label" htmlFor="door-wall">Wall</label>
      <select id="door-wall" className="input" value={wall} onChange={event => setWall(event.target.value)}>
        {walls.map(value => <option key={wallKey(value)} value={wallKey(value)}>{value.boundary ? `Component ${value.boundary.polygonIndex+1} · ${value.boundary.holeIndex === undefined ? 'outer' : `courtyard ${value.boundary.holeIndex+1}`} · edge ${value.boundary.edgeIndex+1} · ${value.side}` : value.side}</option>)}
      </select>
      <label className="label" htmlFor="door-offset">Position along wall (%)</label>
      <input id="door-offset" type="number" className="input" min="0" max="100" step="any" required value={position} onChange={event => setPosition(event.target.value)} />
      <button type="submit" className="btn btn-cyber w-full text-xs" disabled={!changed || !position.trim() || !Number.isFinite(Number(position))}>Apply door</button>
      {error && <p role="alert" className="text-xs text-amber-300">{error}</p>}
      {protectedDoor && <p className="text-xs text-gray-400">{interlock ? 'Delete the complete assembly from its airlock chamber. Connected corridors will remain.' : 'This pressure boundary requires a pressure topology edit.'}</p>}
      <button type="button" disabled={protectedDoor} className="btn btn-secondary w-full text-xs text-red-400" onClick={() => {
        const result = useEditorStore.getState().executeTransaction({ commands: [{
        type: 'DeleteDoor', deckId: deck.id, doorId: door.id,
        }] })
        setError(result.status === 'rejected' ? result.message : null)
      }}>Delete door</button>
    </form>
  </div>
}
