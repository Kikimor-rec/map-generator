import { useEffect, useId, useRef, useState } from 'react'
import { useEditorStore } from '../../store/editorStore'
import { stableId, type StableId, type WallSide } from '../../domain/mapDocumentV2'
import { verticalConnectionForRoom, VERTICAL_KINDS, type EditorVerticalConnection, type VerticalConnectionKind } from '../../domain/editorVerticalConnections'
import type { EditorCommand } from '../../domain/editorCommands'

const kindLabel=(kind:VerticalConnectionKind)=>kind==='lift'?'Lift':kind==='stairs'?'Stairs':'Service shaft'

export function CreateVerticalConnectionDialog({deckId,sourceRoomId,onClose}:{deckId:StableId;sourceRoomId?:StableId;onClose:()=>void}) {
  const document=useEditorStore(state=>state.document)!,deck=document.decks.find(deck=>deck.id===deckId)!
  const sourceRoom=deck.rooms.find(room=>room.id===sourceRoomId)
  const initial=sourceRoom?.geometry.kind==='rect'?sourceRoom.geometry:{x:4*1024,y:4*1024,width:3*1024,height:3*1024}
  const dialog=useRef<HTMLDialogElement>(null),prefix=useId()
  const [target,setTarget]=useState(document.decks.find(value=>value.id!==deckId && value.level!==deck.level)?.id??'')
  const [name,setName]=useState(sourceRoom?.name??'Main lift'),[kind,setKind]=useState<VerticalConnectionKind>('lift')
  const [side,setSide]=useState<WallSide>('east'),[access,setAccess]=useState<'public'|'restricted'>('public')
  const [geometry,setGeometry]=useState({x:String(initial.x/1024),y:String(initial.y/1024),width:String(initial.width/1024),height:String(initial.height/1024)})
  const [error,setError]=useState<string|null>(null)
  useEffect(()=>{dialog.current?.showModal()},[])
  const valid=Object.values(geometry).every(value=>value.trim() && Number.isFinite(Number(value))) && name.trim() && target
  return <dialog ref={dialog} aria-labelledby={`${prefix}-title`} onCancel={event=>{event.preventDefault();onClose()}} onClose={onClose}
    className="bg-space-900 text-space-200 border border-space-600 rounded-lg p-0 w-[440px] max-w-[95vw] backdrop:bg-black/60">
    <form className="p-5 space-y-3" onKeyDown={event=>event.stopPropagation()} onSubmit={event=>{
      event.preventDefault();if(!valid)return
      const shape={kind:'rect' as const,x:Number(geometry.x)*1024,y:Number(geometry.y)*1024,width:Number(geometry.width)*1024,height:Number(geometry.height)*1024}
      const connectionId=stableId(crypto.randomUUID()),result=useEditorStore.getState().executeTransaction({commands:[{
        type:'CreateVerticalConnection',deckId,toDeckId:stableId(target),connectionId,name,kind,access,visibility:'player',geometry:shape,side,
        ...(sourceRoomId?{sourceRoomId}:{}),
      }]})
      if(result.status==='rejected'){setError(result.message);return}
      const stop=useEditorStore.getState().document!.verticalConnections!.find(value=>value.id===connectionId)!.stops.find(stop=>stop.deckId===deckId)!
      useEditorStore.getState().setSelection({kind:'room',ids:[stop.roomId]});onClose()
    }}>
      <h2 id={`${prefix}-title`} className="text-lg font-semibold">Connect floors</h2>
      <label className="label" htmlFor={`${prefix}-name`}>Transition name</label>
      <input id={`${prefix}-name`} className="input w-full" value={name} maxLength={128} required onChange={event=>setName(event.target.value)}/>
      <label className="label" htmlFor={`${prefix}-kind`}>Transition type</label>
      <select id={`${prefix}-kind`} className="input w-full" value={kind} onChange={event=>setKind(event.target.value as VerticalConnectionKind)}>
        {VERTICAL_KINDS.map(kind=><option key={kind} value={kind}>{kindLabel(kind)}</option>)}
      </select>
      <label className="label" htmlFor={`${prefix}-deck`}>Destination deck</label>
      <select id={`${prefix}-deck`} className="input w-full" value={target} onChange={event=>setTarget(event.target.value)}>
        {!target && <option value="">Add a deck with another physical level first</option>}
        {document.decks.filter(value=>value.id!==deckId && value.level!==deck.level).map(value=><option key={value.id} value={value.id}>{value.name} · L{value.level}</option>)}
      </select>
      {sourceRoom ? <p className="text-xs text-space-400">Uses “{sourceRoom.name}” as the current landing and creates a matching room on the destination deck. Existing contents and entrances remain.</p>:
        <div className="grid grid-cols-2 gap-2">{(['x','y','width','height'] as const).map(key=><label key={key} className="label">Landing {key} (cells)
          <input className="input w-full" type="number" step="0.5" min={key==='width'||key==='height'?1:undefined} value={geometry[key]} required onChange={event=>setGeometry({...geometry,[key]:event.target.value})}/>
        </label>)}</div>}
      <div className="grid grid-cols-2 gap-2">
        <label className="label">Entrance side<select className="input w-full" value={side} onChange={event=>setSide(event.target.value as WallSide)}>{(['north','east','south','west'] as const).map(side=><option key={side} value={side}>{side}</option>)}</select></label>
        <label className="label">Transition access<select className="input w-full" value={access} onChange={event=>setAccess(event.target.value as 'public'|'restricted')}><option value="public">Public</option><option value="restricted">Restricted</option></select></label>
      </div>
      <p className="text-xs text-space-400">The shaft shares its position and size across floors. Both landings must fit. Connect entrance doors with the Corridor tool.</p>
      {error && <p role="alert" className="text-sm text-cyber-pink">{error}</p>}
      <div className="flex justify-end gap-2"><button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button><button type="submit" className="btn btn-primary" disabled={!valid}>Create transition</button></div>
    </form>
  </dialog>
}

export function CanonicalVerticalConnectionPanel({deckId,roomId}:{deckId:StableId;roomId:StableId}) {
  const document=useEditorStore(state=>state.document),[create,setCreate]=useState(false)
  const connection=document?verticalConnectionForRoom(document,deckId,roomId):undefined
  const room=document?.decks.find(deck=>deck.id===deckId)?.rooms.find(room=>room.id===roomId)
  if(!document || !room)return null
  if(!connection)return <div className="panel m-2"><div className="panel-header">Vertical connection</div><div className="p-3">
    <button type="button" className="btn btn-secondary w-full text-xs" disabled={document.decks.length<2 || room.geometry.kind!=='rect'} onClick={()=>setCreate(true)}>Connect this room to another deck</button>
    {create && <CreateVerticalConnectionDialog deckId={deckId} sourceRoomId={roomId} onClose={()=>setCreate(false)}/>}
  </div></div>
  return <ConnectionSettings key={JSON.stringify(connection)} deckId={deckId} connection={connection}/>
}

function ConnectionSettings({deckId,connection}:{deckId:StableId;connection:EditorVerticalConnection}) {
  const document=useEditorStore(state=>state.document)!,prefix=useId()
  const [name,setName]=useState(connection.name),[kind,setKind]=useState(connection.kind),[access,setAccess]=useState(connection.access),[visibility,setVisibility]=useState(connection.visibility)
  const [target,setTarget]=useState(''),[error,setError]=useState<string|null>(null)
  const unused=document.decks.filter(deck=>!connection.stops.some(stop=>stop.deckId===deck.id))
  const run=(command:EditorCommand)=>{const result=useEditorStore.getState().executeTransaction({commands:[command]});setError(result.status==='rejected'?result.message:null)}
  return <section className="panel m-2" aria-label="Vertical connection properties"><div className="panel-header">Vertical connection</div>
    <form className="p-3 space-y-3" onKeyDown={event=>event.stopPropagation()} onSubmit={event=>{event.preventDefault();run({type:'UpdateVerticalConnection',deckId,connectionId:connection.id,name,kind,access,visibility})}}>
      <label className="label" htmlFor={`${prefix}-name`}>Transition name</label><input id={`${prefix}-name`} className="input w-full" maxLength={128} required value={name} onChange={event=>setName(event.target.value)}/>
      <label className="label" htmlFor={`${prefix}-kind`}>Transition type</label><select id={`${prefix}-kind`} className="input w-full" value={kind} onChange={event=>setKind(event.target.value as VerticalConnectionKind)}>{VERTICAL_KINDS.map(kind=><option key={kind} value={kind}>{kindLabel(kind)}</option>)}</select>
      <label className="label">Transition access<select className="input w-full" value={access} onChange={event=>setAccess(event.target.value as typeof access)}><option value="public">Public</option><option value="restricted">Restricted</option></select></label>
      <label className="label">Symbol audience<select className="input w-full" value={visibility} onChange={event=>setVisibility(event.target.value as typeof visibility)}><option value="player">Players and GM</option><option value="gm">GM only</option></select></label>
      <p className="text-xs text-space-400">GM-only hides the transition symbol from player exports. Landing rooms stay visible. Move or resize a landing to update the whole shaft.</p>
      <button type="submit" className="btn btn-primary w-full text-xs" disabled={!name.trim() || name===connection.name && kind===connection.kind && access===connection.access && visibility===connection.visibility}>Apply transition settings</button>
      <div className="space-y-2">{[...connection.stops].sort((a,b)=>document.decks.find(d=>d.id===a.deckId)!.level-document.decks.find(d=>d.id===b.deckId)!.level).map(stop=>{
        const deck=document.decks.find(deck=>deck.id===stop.deckId)!
        return <button key={stop.id} type="button" className="btn btn-secondary w-full text-xs" onClick={()=>{useEditorStore.getState().setActiveDeckId(stop.deckId);useEditorStore.getState().setSelection({kind:'room',ids:[stop.roomId]})}}>Go to {deck.name} · L{deck.level}</button>
      })}</div>
      {unused.length>0 && <div className="space-y-2"><label className="label">Add shaft stop<select className="input w-full" value={target} onChange={event=>setTarget(event.target.value)}><option value="">Choose deck</option>{unused.map(deck=><option key={deck.id} value={deck.id}>{deck.name} · L{deck.level}</option>)}</select></label>
        <button type="button" className="btn btn-secondary w-full text-xs" disabled={!target || connection.stops.length>=16} onClick={()=>run({type:'ExtendVerticalConnection',deckId,connectionId:connection.id,toDeckId:stableId(target),side:'east'})}>Add matching landing</button></div>}
      <button type="button" className="btn btn-secondary w-full text-xs text-cyber-pink" onClick={()=>run({type:'DeleteVerticalConnection',deckId,connectionId:connection.id})}>Disconnect floors (keep rooms)</button>
      <p className="text-xs text-space-400">Deleting this room or its deck disconnects its stop; other landing rooms and contents remain.</p>
      {error && <p role="alert" className="text-xs text-cyber-pink">{error}</p>}
    </form>
  </section>
}
