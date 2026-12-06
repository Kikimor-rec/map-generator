import { supportsRoomPorts } from '../../domain/roomPortGeometry'
import { verticalConnectionForRoom } from '../../domain/editorVerticalConnections'
import { useState } from 'react'
import { useEditorStore } from '../../store/editorStore'
import { stableId, type Room } from '../../domain/mapDocumentV2'
import { isEntityEditLocked } from '../../domain/editorLayers'
import { roomFootprint, roomLabelBox } from '../../domain/editorRoomGeometry'
import { rectangleHullGeometry } from '../../domain/editorHullGeometry'
import { splitHullEdge, removeHullCorner, addHullBay } from '../canvas/hullEditing'
import { resolveRoomOutlineTarget, type RoomOutlineTarget } from '../canvas/roomOutlineEditing'
import type { Ring } from '../../geometry/types'
import type { EditorDocument } from '../../domain/editorDocument'

export function CanonicalRoomOutlinePanel({ deckId, roomId, target, onTargetChange }: {
  deckId: string; roomId: string; target: RoomOutlineTarget | null; onTargetChange: (target: RoomOutlineTarget | null) => void
}) {
  const document = useEditorStore(value => value.document), preview = useEditorStore(value => value.preview)
  const deck = document?.decks.find(value => value.id === deckId), room = deck?.rooms.find(value => value.id === roomId)
  if (!room || !document || !deck) return null
  if(verticalConnectionForRoom(document,deck.id,room.id)) return null
  const locked = isEntityEditLocked(document, deck, 'room', room.id, undefined, ['geometry','routes'])
  const unsupported = !supportsRoomPorts(room), editing = target?.deckId === deckId && target.roomId === roomId
  const selected = resolveRoomOutlineTarget(deckId, room, target), polygon = roomFootprint(room.geometry).polygons[selected.polygonIndex]
  const ring = selected.holeIndex === undefined ? polygon.outer : polygon.holes![selected.holeIndex]
  return <section aria-label="Room shape" className="panel m-2">
    <div className="panel-header flex justify-between items-center">Room shape{editing && <button type="button" className="text-xs text-cyber-blue" onClick={()=>onTargetChange(null)}>Done shaping</button>}</div>
    <div className="p-3 space-y-3 text-xs">
      {unsupported ? <p className="text-amber-300">Shape editing for rooms with doors or ports is not available yet. Existing connections are preserved.</p> : !editing
        ? <><p className="text-space-400">Shape walls with corners and edges. Furniture and labels stay in place.</p><button className="btn btn-secondary w-full text-xs" type="button" disabled={locked||Boolean(preview)} onClick={()=>onTargetChange(selected)}>Edit room shape</button></>
        : <>
          <p className="text-space-400">Choose an edge. Drag its corners or centre, or use arrows. Invalid changes leave the room unchanged.</p>
          <label className="block">Component<select aria-label="Room shape component" className="input mt-1" disabled={Boolean(preview)||locked} value={selected.polygonIndex} onChange={event=>onTargetChange({...selected,polygonIndex:Number(event.target.value),holeIndex:undefined,edgeIndex:0})}>{roomFootprint(room.geometry).polygons.map((_,index)=><option key={index} value={index}>Component {index+1}</option>)}</select></label>
          <label className="block">Boundary<select aria-label="Room shape boundary" className="input mt-1" disabled={Boolean(preview)||locked} value={selected.holeIndex??-1} onChange={event=>onTargetChange({...selected,holeIndex:Number(event.target.value)<0?undefined:Number(event.target.value),edgeIndex:0})}><option value={-1}>Outer walls</option>{(polygon.holes??[]).map((_,index)=><option key={index} value={index}>Courtyard {index+1}</option>)}</select></label>
          <label className="block">Edge<select aria-label="Room shape edge" className="input mt-1" disabled={Boolean(preview)||locked} value={selected.edgeIndex} onChange={event=>onTargetChange({...selected,edgeIndex:Number(event.target.value)})}>{ring.map((a,index)=>{const b=ring[(index+1)%ring.length];return <option key={index} value={index}>{index+1}: ({a.x/1024}, {a.y/1024}) → ({b.x/1024}, {b.y/1024})</option>})}</select></label>
          <RoomOutlineForm key={JSON.stringify([selected,room.geometry])} document={document} room={room} target={selected} ring={ring} disabled={locked||Boolean(preview)} onTargetChange={onTargetChange}/>
        </>}
      {locked && <p role="status" className="text-amber-300">The room or its layer is locked.</p>}
    </div>
  </section>
}

function RoomOutlineForm({ document, room, target, ring, disabled, onTargetChange }: {
  document: EditorDocument; room: Room; target: RoomOutlineTarget; ring: Ring; disabled: boolean; onTargetChange: (target:RoomOutlineTarget|null)=>void
}) {
  const a=ring[target.edgeIndex],b=ring[(target.edgeIndex+1)%ring.length]
  const [values,setValues]=useState([a.x,a.y,b.x,b.y].map(value=>String(value/1024)))
  const [depth,setDepth]=useState('2'),[error,setError]=useState<string|null>(null)
  const apply=(make:()=>Ring|null,holeIndex=target.holeIndex,nextEdge=target.edgeIndex)=>{
    const state=useEditorStore.getState();if(disabled||state.preview)return
    if(state.document!==document||state.activeDeckId!==target.deckId){setError('The map changed. Choose the edge again.');return}
    try {
      const points=make(),result=state.executeTransaction({commands:[{type:'UpdateRoomOutline',deckId:stableId(target.deckId),roomId:room.id,polygonIndex:target.polygonIndex,holeIndex,points}]})
      if(result.status==='rejected')setError(result.message)
      else {setError(null);onTargetChange({...target,holeIndex:points===null?undefined:holeIndex,edgeIndex:points===null?0:Math.min(nextEdge,points.length-1)})}
    } catch(cause){setError(cause instanceof Error?cause.message:'Invalid room shape')}
  }
  const valid=values.every(value=>value.trim()&&Number.isSafeInteger(Number(value)*1024))
  const label=roomLabelBox({kind:'polygon',geometry:{polygons:[roomFootprint(room.geometry).polygons[target.polygonIndex]]}}),courtyardSize={width:Math.floor(label.width/2),height:Math.floor(label.height/2)}
  return <div onKeyDown={event=>event.stopPropagation()}>
    <fieldset disabled={disabled} className="space-y-3">
      <div className="grid grid-cols-2 gap-2">{['Room edge start X','Room edge start Y','Room edge end X','Room edge end Y'].map((label,index)=><label key={label} className="block">{label.replace('Room edge ','')} (cells)<input className="input mt-1" type="number" step="any" aria-label={label} value={values[index]} onChange={event=>setValues(current=>current.map((value,i)=>i===index?event.target.value:value))}/></label>)}</div>
      <button type="button" className="btn btn-primary w-full text-xs" disabled={!valid} onClick={()=>apply(()=>ring.map((point,index)=>index===target.edgeIndex?{x:Number(values[0])*1024,y:Number(values[1])*1024}:index===(target.edgeIndex+1)%ring.length?{x:Number(values[2])*1024,y:Number(values[3])*1024}:point))}>Apply room edge coordinates</button>
      <div className="flex gap-2"><button type="button" className="btn btn-secondary flex-1 text-xs" onClick={()=>apply(()=>splitHullEdge(ring,target.edgeIndex),target.holeIndex,target.edgeIndex+1)}>Split room edge</button><button type="button" className="btn btn-secondary flex-1 text-xs" disabled={ring.length<=3} onClick={()=>apply(()=>removeHullCorner(ring,target.edgeIndex),target.holeIndex,Math.max(0,target.edgeIndex-1))}>Remove room corner</button></div>
      <label className="block">Bay depth (cells)<input className="input mt-1" aria-label="Room bay depth" type="number" min="0" step="any" value={depth} onChange={event=>setDepth(event.target.value)}/></label>
      <button type="button" className="btn btn-secondary w-full text-xs" disabled={target.holeIndex!==undefined||a.x!==b.x&&a.y!==b.y||!depth.trim()||!Number.isSafeInteger(Number(depth)*1024)||Number(depth)<=0} onClick={()=>apply(()=>addHullBay(ring,target.edgeIndex,Number(depth)*1024),undefined,target.edgeIndex+1)}>Add room bay</button>
      <button type="button" className="btn btn-secondary w-full text-xs" disabled={courtyardSize.width<1||courtyardSize.height<1} onClick={()=>apply(()=>rectangleHullGeometry(Math.round(label.x+label.width/4),Math.round(label.y+label.height/4),courtyardSize.width,courtyardSize.height).polygons[0].outer,(roomFootprint(room.geometry).polygons[target.polygonIndex].holes??[]).length,0)}>Add room courtyard</button>
      {target.holeIndex!==undefined&&<button type="button" className="btn btn-secondary w-full text-xs" onClick={()=>apply(()=>null)}>Remove room courtyard</button>}
    </fieldset>
    {error&&<p role="alert" className="text-red-300 mt-2">{error}</p>}
  </div>
}
