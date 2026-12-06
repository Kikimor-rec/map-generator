import { useEffect, useId, useRef, useState } from 'react'
import { stableId, type EditorCommand, type MapDeck } from '../../domain'
import { useEditorStore } from '../../store'
import { CreateVerticalConnectionDialog } from './CanonicalVerticalConnectionPanel'

const buttonClass = 'px-3 py-1.5 rounded text-sm text-space-300 hover:bg-space-700 disabled:opacity-40 disabled:cursor-not-allowed'

export function CanonicalDeckTabs() {
  const document = useEditorStore(state => state.document)
  const activeDeckId = useEditorStore(state => state.activeDeckId)
  const [mode, setMode] = useState<'create' | 'edit' | null>(null)
  const [transition,setTransition]=useState(false)
  const deck = document?.decks.find(value => value.id === activeDeckId)
  if (!document || !deck) return null
  return <div className="flex items-center gap-1 px-2 py-1 bg-space-800 border-b border-space-700">
    <div role="tablist" aria-label="Map decks" className="flex gap-1 flex-1 min-w-0 overflow-x-auto">
      {document.decks.map(value => <button key={value.id} type="button" role="tab"
        aria-selected={value.id === activeDeckId} title={`Level ${value.level}`}
        className={`shrink-0 px-3 py-1.5 rounded-t text-sm transition-colors ${value.id === activeDeckId
          ? 'bg-space-900 text-cyber-blue border-t border-x border-space-600' : 'text-space-400 hover:bg-space-700 hover:text-space-200'}`}
        onClick={() => { useEditorStore.getState().setActiveDeckId(value.id); setMode(null) }}
        onKeyDown={event => {
          if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return
          event.preventDefault()
          const index=document.decks.findIndex(d=>d.id===value.id)
          const target=event.key==='Home'?0:event.key==='End'?document.decks.length-1:
            (index+(event.key==='ArrowRight'?1:-1)+document.decks.length)%document.decks.length
          useEditorStore.getState().setActiveDeckId(document.decks[target].id)
          const tabs=event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
          tabs?.[target].focus()
        }} tabIndex={value.id === activeDeckId ? 0 : -1}>
        {value.name}<span className="ml-2 text-xs opacity-60">L{value.level}</span>
      </button>)}
    </div>
    <button type="button" className={buttonClass} disabled={document.decks.length >= 16} onClick={() => setMode('create')}>+ Add deck</button>
    <button type="button" className={buttonClass} onClick={() => setMode('edit')}>Deck settings</button>
    <button type="button" className={buttonClass} disabled={document.decks.length<2} onClick={()=>setTransition(true)}>+ Transition</button>
    {transition && <CreateVerticalConnectionDialog key={JSON.stringify([document.id,deck.id])} deckId={deck.id} onClose={()=>setTransition(false)}/>}
    {mode && <DeckSettings key={JSON.stringify([document.id,deck.id,deck.name,deck.level,mode])}
      mode={mode} deck={deck} decks={document.decks} onClose={() => setMode(null)} />}
  </div>
}

function DeckSettings({mode,deck,decks,onClose}:{mode:'create'|'edit';deck:MapDeck;decks:readonly MapDeck[];onClose:()=>void}) {
  const transitionCount=useEditorStore(state=>state.document?.verticalConnections?.filter(connection=>connection.stops.some(stop=>stop.deckId===deck.id)).length??0)
  const dialog=useRef<HTMLDialogElement>(null),prefix=useId()
  const [name,setName]=useState(mode==='create'?`Deck ${decks.length+1}`:deck.name)
  const [level,setLevel]=useState(() => {
    let candidate=Number.isSafeInteger(deck.level+1)?deck.level+1:0
    while(decks.some(value=>value.level===candidate)) candidate=Number.isSafeInteger(candidate+1)?candidate+1:0
    return String(mode==='create'?candidate:deck.level)
  })
  const [error,setError]=useState<string|null>(null)
  const [confirmDelete,setConfirmDelete]=useState(false)
  useEffect(()=>{dialog.current?.showModal()},[])
  const run=(command:EditorCommand,close=true) => {
    const result=useEditorStore.getState().executeTransaction({commands:[command]})
    if(result.status==='rejected'){setError(result.message);return false}
    setError(null)
    if(close) onClose()
    return true
  }
  const index=decks.findIndex(value=>value.id===deck.id)
  const valid=Boolean(name.trim()) && name.trim().length<=120 && level.trim()!=='' && Number.isSafeInteger(Number(level))
  const changed=mode==='create' || name.trim()!==deck.name || Number(level)!==deck.level
  return <dialog ref={dialog} aria-labelledby={`${prefix}-title`} onCancel={event=>{event.preventDefault();onClose()}}
    onClose={onClose} className="bg-space-900 text-space-200 border border-space-600 rounded-lg p-0 w-[440px] max-w-[95vw] backdrop:bg-black/60">
    <form className="p-5 space-y-4" onSubmit={event=>{
      event.preventDefault()
      if(!valid) return
      if(mode==='create') {
        const newDeckId=stableId(crypto.randomUUID())
        if(run({type:'CreateDeck',deckId:deck.id,newDeckId,name,level:Number(level)})) useEditorStore.getState().setActiveDeckId(newDeckId)
      } else run({type:'UpdateDeckDetails',deckId:deck.id,name,level:Number(level)})
    }}>
      <h2 id={`${prefix}-title`} className="text-lg font-semibold">{mode==='create'?'Add deck':'Deck settings'}</h2>
      <label className="block text-sm" htmlFor={`${prefix}-name`}>Deck name</label>
      <input id={`${prefix}-name`} className="input w-full" value={name} maxLength={120} required onChange={event=>setName(event.target.value)} />
      <label className="block text-sm" htmlFor={`${prefix}-level`}>Physical level</label>
      <input id={`${prefix}-level`} className="input w-full" type="number" step="1" required value={level} onChange={event=>setLevel(event.target.value)} />
      <p className="text-xs text-space-400">{mode==='create'?'Creates an empty deck with the current hull and shaft footprints.':
        'The physical level is separate from the order of tabs.'}</p>
      {mode==='edit' && <div className="flex items-center gap-2">
        <span className="text-sm flex-1">Tab order</span>
        <button type="button" className={buttonClass} disabled={index===0} onClick={()=>run({type:'ReorderDeck',deckId:deck.id,direction:'earlier'},false)}>Earlier</button>
        <button type="button" className={buttonClass} disabled={index===decks.length-1} onClick={()=>run({type:'ReorderDeck',deckId:deck.id,direction:'later'},false)}>Later</button>
      </div>}
      {error && <p role="alert" className="text-sm text-cyber-pink">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className={buttonClass} onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-primary text-sm" disabled={!valid || !changed}>{mode==='create'?'Create deck':'Apply deck settings'}</button>
      </div>
      {mode==='edit' && <div className="border-t border-space-700 pt-4">
        {confirmDelete ? <>
          <p className="text-sm mb-3">Delete “{deck.name}” and all its rooms, routes, furniture and notes? You can undo this action.</p>
          {transitionCount>0 && <p className="text-xs text-space-400 mb-3">Removes this deck’s stops from {transitionCount} transitions. Landing rooms on other decks remain.</p>}
          <div className="flex gap-2">
            <button type="button" className="px-3 py-1.5 rounded border border-cyber-pink text-cyber-pink text-sm" onClick={()=>run({type:'DeleteDeck',deckId:deck.id})}>Delete deck and contents</button>
            <button type="button" className={buttonClass} onClick={()=>setConfirmDelete(false)}>Keep deck</button>
          </div>
        </> : <button type="button" className="text-sm text-cyber-pink disabled:opacity-40" disabled={decks.length<2}
          onClick={()=>setConfirmDelete(true)}>Delete this deck…</button>}
        {decks.length<2 && <p className="text-xs text-space-400 mt-2">The project must keep at least one deck.</p>}
      </div>}
    </form>
  </dialog>
}
