import type { EditorPreset } from '../../domain/editorPresets'
import type { PresetDockCandidate } from '../../domain/editorPresetDocking'
import { getRoomPortPosition } from '../../domain/mapDocumentV2'
import { getEntityLayerState } from '../../domain/editorLayers'
import type { IntPoint } from '../../geometry/types'
import type { EditorViewport } from '../../store/editorStore'

const U = 1024
const anchorDeck = (preset: EditorPreset) => preset.document.decks.find(deck => deck.id === (preset.schemaVersion === 2 ? preset.anchorDeckId : preset.document.decks[0].id))!
const points = (ring: readonly IntPoint[]) => ring.map(point => `${point.x},${point.y}`).join(' ')

/** Read-only ghost for the active preset floor. The regular canvas remains the sole hit target. */
export function CanonicalPresetPlacementPreview({ preset, position, candidate, viewport, gridSize, invalid = false }: {
  readonly preset: EditorPreset
  readonly position: IntPoint
  readonly candidate: PresetDockCandidate | null
  readonly viewport: EditorViewport
  readonly gridSize: number
  readonly invalid?: boolean
}) {
  const deck = anchorDeck(preset), scale = gridSize / U * viewport.zoom
  const stroke = invalid ? '#f87171' : '#67e8f9', fill = invalid ? '#ef4444' : '#00d4ff'
  const visible = (kind: 'room' | 'route', id: string, layerId?: string) => getEntityLayerState(deck, kind, id, layerId).visible
  const dockedSource = candidate?.docking.sourcePortId
  return <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden" aria-label="Preset placement preview">
    <g transform={`translate(${viewport.x} ${viewport.y}) scale(${scale})`}>
      <g transform={`translate(${position.x} ${position.y})`} opacity="0.55">
        {deck.routes.filter(route => visible('route', route.id, route.layerId)).map(route => <polyline key={route.id} points={points(route.path.points.map(point => point.position))} fill="none" stroke={stroke} strokeWidth={U / 2} strokeLinecap="round" strokeLinejoin="round" />)}
        {deck.rooms.filter(room => visible('room', room.id)).map(room => <g key={room.id}>
          {room.geometry.kind === 'rect'
            ? <rect x={room.geometry.x} y={room.geometry.y} width={room.geometry.width} height={room.geometry.height} fill={fill} fillOpacity="0.12" stroke={stroke} strokeWidth={U / 16} />
            : room.geometry.geometry.polygons.map((polygon, index) => <g key={index}><polygon points={points(polygon.outer)} fill={fill} fillOpacity="0.12" stroke={stroke} strokeWidth={U / 16} />{(polygon.holes ?? []).map((hole, holeIndex) => <polygon key={holeIndex} points={points(hole)} fill="none" stroke={stroke} strokeWidth={U / 16} />)}</g>)}
          {room.ports.map(port => {
            if (!getEntityLayerState(deck, 'port', port.id).visible || port.doorId && !getEntityLayerState(deck, 'door', port.doorId).visible) return null
            const point = getRoomPortPosition(room.geometry, port), selected = port.id === dockedSource
            return <circle key={port.id} cx={point.x} cy={point.y} r={selected ? U / 4 : U / 8} fill={selected ? '#facc15' : '#67e8f9'} />
          })}
        </g>)}
      </g>
      {candidate && <g>
        <line x1={candidate.sourcePosition.x} y1={candidate.sourcePosition.y} x2={candidate.targetPosition.x} y2={candidate.targetPosition.y} stroke="#facc15" strokeWidth={U / 12} strokeDasharray={`${U / 4} ${U / 8}`} />
        <circle cx={candidate.targetPosition.x} cy={candidate.targetPosition.y} r={U / 4} fill="none" stroke="#facc15" strokeWidth={U / 12} />
      </g>}
    </g>
  </svg>
}
