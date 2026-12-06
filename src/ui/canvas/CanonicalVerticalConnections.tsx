import { useEditorStore } from '../../store/editorStore'
import { verticalStopDrawing } from '../../domain/editorVerticalConnections'
import { getEntityLayerState, getRoomLabelLayerState } from '../../domain/editorLayers'
import type { EditorViewport } from '../../store/editorStore'

export function CanonicalVerticalConnections({viewport,gridSize}:{viewport:EditorViewport;gridSize:number}) {
  const document=useEditorStore(state=>state.preview?.candidate??state.document)
  const deckId=useEditorStore(state=>state.activeDeckId),deck=document?.decks.find(deck=>deck.id===deckId)
  if(!document || !deck)return null
  return <svg aria-label="Vertical connections" className="pointer-events-none absolute inset-0 h-full w-full overflow-hidden">
    <g transform={`translate(${viewport.x} ${viewport.y}) scale(${gridSize/1024*viewport.zoom})`}>
      {(document.verticalConnections??[]).map(connection=>{
        const stop=connection.stops.find(stop=>stop.deckId===deck.id)
        if(!stop)return null
        const layer=getEntityLayerState(deck,'room',stop.roomId),labels=getRoomLabelLayerState(deck,stop.roomId)
        if(!layer.visible && !labels.visible)return null
        const drawing=verticalStopDrawing(document,connection,stop)
        return <g key={connection.id} role="img" aria-label={`${connection.name}: ${drawing.destinations}`}>
          {layer.visible && <g opacity={layer.opacity}>{drawing.lines.map((points,index)=><polyline key={index} points={points.map(point=>`${point.x},${point.y}`).join(' ')} fill="none" stroke={connection.visibility==='gm'?'#c084fc':'#fbbf24'} strokeWidth={48} />)}</g>}
          {labels.visible && <g opacity={labels.opacity}>
            <text x={drawing.x} y={drawing.nameY} textAnchor="middle" fontSize={drawing.fontSize} fill="#e2e8f0" fontFamily="JetBrains Mono, monospace">{drawing.name}</text>
            <text x={drawing.x} y={drawing.levelsY} textAnchor="middle" fontSize={drawing.fontSize} fill={connection.visibility==='gm'?'#c084fc':'#fbbf24'} fontFamily="JetBrains Mono, monospace">{drawing.destinations}</text>
          </g>}
        </g>
      })}
    </g>
  </svg>
}
