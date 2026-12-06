import { useState } from 'react'
import { stableId } from '../../domain/mapDocumentV2'
import { createRNG } from '../../generators/rng'
import { useEditorStore } from '../../store/editorStore'

export function CanonicalFurnishingPanel({ deckId }: { readonly deckId: string }) {
  const document = useEditorStore(value=>value.document)
  const selection = useEditorStore(value=>value.selection)
  const automatic = useEditorStore(value=>value.autoFurnishNewRooms)
  const pending = useEditorStore(value=>value.preview !== null)
  const [scope,setScope] = useState<'selected'|'deck'>('selected')
  const [seed,setSeed] = useState(()=>String(createRNG(document?.provenance.seed ?? 'interior').randomInt(0,0xFFFFFFFF)))
  const [variant,setVariant] = useState('seeded')
  const [message,setMessage] = useState<string | null>(null)
  const deck = document?.decks.find(value=>value.id===deckId)
  if (!deck || !document) return null
  const roomIds = scope === 'deck' ? deck.rooms.map(room=>room.id) : deck.rooms.filter(room=>selection?.ids.includes(room.id)).map(room=>room.id)
  const validSeed = seed.trim() !== '' && Number.isInteger(Number(seed)) && Number(seed)>=0 && Number(seed)<=0xFFFFFFFF
  const fill = (mode:'fill'|'regenerate') => {
    const state = useEditorStore.getState()
    if (state.preview || state.document !== document) { setMessage('Finish the current edit before furnishing rooms.'); return }
    if (!validSeed || !roomIds.length) return
    const nextSeed = mode==='regenerate' ? (Number(seed)+1)>>>0 : Number(seed)
    const before = document.props ?? []
    const result = state.executeTransaction({commands:[{type:'FurnishRooms',deckId:stableId(deckId),roomIds,
      seed:nextSeed,mode,idPrefix:stableId(crypto.randomUUID()),...(variant==='seeded' ? {} : {variant:Number(variant) as 0|1|2})}]})
    if (result.status==='rejected') { setMessage(result.message); return }
    const after = result.candidate.props ?? []
    const changed = roomIds.filter(roomId=>JSON.stringify(before.filter(prop=>prop.roomId===roomId && prop.deckId===deckId)) !== JSON.stringify(after.filter(prop=>prop.roomId===roomId && prop.deckId===deckId))).length
    const created = after.filter(prop=>prop.origin==='interior' && !before.some(old=>old.id===prop.id)).length
    setSeed(String(nextSeed))
    setMessage(changed ? `${changed} rooms furnished · ${created} generated objects. ${roomIds.length-changed} rooms unchanged.` : 'Rooms unchanged: already furnished, insufficient free space, or unsupported door geometry.')
  }
  return <section className="panel m-2" aria-label="Room interiors">
    <div className="panel-header">Room interiors</div>
    <div className="space-y-3 p-3">
      <label className="flex gap-2 text-xs"><input type="checkbox" checked={automatic} onChange={event=>useEditorStore.getState().setAutoFurnishNewRooms(event.target.checked)} />Automatically furnish new rooms</label>
      <p className="text-xs text-space-400">Also applies when generating a new map. This session only; opening a saved map keeps its contents.</p>
      <label className="label" htmlFor="interior-scope">Rooms to furnish</label>
      <select id="interior-scope" className="input" value={scope} onChange={event=>{setScope(event.target.value as typeof scope);setMessage(null)}}>
        <option value="selected">Selected rooms ({deck.rooms.filter(room=>selection?.ids.includes(room.id)).length})</option>
        <option value="deck">Whole deck ({deck.rooms.length})</option>
      </select>
      <div><label className="label" htmlFor="interior-seed">Interior seed</label><input id="interior-seed" className="input" type="number" min="0" max="4294967295" step="1" value={seed} onChange={event=>{setSeed(event.target.value);setMessage(null)}} /></div>
      <div><label className="label" htmlFor="interior-variant">Layout variant</label><select id="interior-variant" className="input" value={variant} onChange={event=>{setVariant(event.target.value);setMessage(null)}}>
        <option value="seeded">Choose from seed</option><option value="0">Variant 1</option><option value="1">Variant 2</option><option value="2">Variant 3</option>
      </select></div>
      <div className="flex gap-2"><button type="button" className="btn btn-cyber flex-1 text-xs" disabled={!validSeed || !roomIds.length || pending} onClick={()=>fill('fill')}>Fill interiors</button>
        <button type="button" className="btn btn-secondary flex-1 text-xs" disabled={!validSeed || !roomIds.length || pending} onClick={()=>fill('regenerate')}>Regenerate interiors</button></div>
      <p className="text-xs text-space-400">Reroll replaces untouched generated objects. Moving or editing an object makes it manual and keeps it on future rerolls. Manual objects and locked contents stay protected.</p>
      {message && <p role="status" className="text-xs text-space-300">{message}</p>}
    </div>
  </section>
}
