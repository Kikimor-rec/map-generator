import { useEffect,useMemo,useState } from 'react'
import { useEditorStore } from '../../store/editorStore'
import { selectionObjects } from '../../store/editorSelection'
import { builtinEditorPresets } from '../../domain/builtinEditorPresets'
import { captureEditorPreset,MAX_PRESET_CHARACTERS,presetBounds,type EditorPreset } from '../../domain/editorPresets'
import { stableId } from '../../domain/mapDocumentV2'
import { deleteEditorPreset,loadEditorPresets,parseEditorPresetJson,saveEditorPreset,serializeEditorPreset } from '../../persistence/editorPresetPersistence'
import { insertCanonicalPreset } from '../canvas/canonicalPresetActions'

export function CanonicalPresetsPanel({onPlace}:{readonly onPlace:(preset:EditorPreset)=>void}) {
  const document=useEditorStore(state=>state.document),deckId=useEditorStore(state=>state.activeDeckId),selection=useEditorStore(state=>state.selection),preview=useEditorStore(state=>state.preview)
  const builtins=useMemo(builtinEditorPresets,[])
  const [items,setItems]=useState<readonly EditorPreset[]>([]),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('')
  const [name,setName]=useState(''),[query,setQuery]=useState(''),[chosen,setChosen]=useState<EditorPreset|null>(null),[deleted,setDeleted]=useState<EditorPreset|null>(null)
  const [json,setJson]=useState(''),[exchangeOpen,setExchangeOpen]=useState(false),[exported,setExported]=useState<{json:string;url:string;name:string}|null>(null),[x,setX]=useState('4'),[y,setY]=useState('4')
  useEffect(()=>{let cancelled=false;loadEditorPresets().then(rows=>{if(!cancelled){setItems(rows);setLoaded(true)}}).catch(error=>{if(!cancelled)setError(String(error))});return ()=>{cancelled=true}},[])
  useEffect(()=>()=>{if(exported)URL.revokeObjectURL(exported.url)},[exported])
  if(!document || !deckId) return null
  const objects=selectionObjects(document,deckId,selection)
  const disabled=busy || Boolean(preview)
  const run=async(action:()=>Promise<readonly EditorPreset[]>,success:string)=>{
    setBusy(true);setError('');setMessage('')
    try {setItems(await action());setLoaded(true);setMessage(success)} catch(error) {setError(error instanceof Error?error.message:String(error))} finally {setBusy(false)}
  }
  const importJson=(text:string)=>run(async()=>{
    const preset=parseEditorPresetJson(text)
    // Import is additive, even when the exchanged ID already exists locally.
    const imported={...preset,id:stableId(crypto.randomUUID())}
    const rows=await saveEditorPreset(imported);setChosen(imported);setJson('');return rows
  },'Preset imported into My presets.')
  const exportPreset=(preset:EditorPreset)=>{
    try {const json=serializeEditorPreset(preset);setExported({json,url:URL.createObjectURL(new Blob([json],{type:'application/json'})),name:`${preset.name.replace(/[^\p{L}\p{N}_-]+/gu,'_').slice(0,100)}.preset.json`});setExchangeOpen(true);setError('')} catch(error) {setError(String(error))}
  }
  const number=(value:string)=>value.trim()!=='' && Number.isSafeInteger(Number(value)) && Number.isSafeInteger(Number(value)*1024)
  const chosenBounds=chosen?presetBounds(chosen.document):null
  const matches=(preset:EditorPreset)=>preset.name.toLowerCase().includes(query.trim().toLowerCase())
  const row=(preset:EditorPreset,user:boolean)=><div key={preset.id} className="flex gap-1 items-center">
    <button type="button" className={`btn btn-secondary text-xs flex-1 text-left ${chosen?.id===preset.id?'border-cyber-blue text-cyber-blue':''}`} disabled={disabled} onClick={()=>setChosen(preset)} aria-label={`Choose preset ${preset.name}`}>{preset.name}</button>
    <button type="button" className="btn btn-secondary text-xs" disabled={disabled} aria-label={`Export preset ${preset.name}`} onClick={()=>exportPreset(preset)}>JSON</button>
    {user && <button type="button" className="btn btn-secondary text-xs" disabled={disabled || !loaded} aria-label={`Remove preset ${preset.name}`} onClick={()=>run(async()=>{const rows=await deleteEditorPreset(preset.id);setDeleted(preset);if(chosen?.id===preset.id)setChosen(null);return rows},'Preset removed. Restore is available below.')}>×</button>}
  </div>
  return <details className="panel m-2 shrink-0" id="canonical-presets-panel">
    <summary className="panel-header cursor-pointer">Room presets</summary>
    <div className="p-2 space-y-2 text-xs">
      <p className="text-space-400">Save rooms or groups with furniture, labels, notes and internal connections. A shaft includes every floor. My presets stay in this browser; shared JSON includes GM content.</p>
      <form className="space-y-2" onSubmit={event=>{event.preventDefault();run(async()=>{
        const state=useEditorStore.getState()
        if(!state.document || state.activeDeckId!==deckId || state.preview) throw new Error('Map changed; select objects again')
        const refs=selectionObjects(state.document,deckId,state.selection).map(ref=>({kind:ref.kind==='corridor'?'route' as const:ref.kind,id:ref.id}))
        const preset=captureEditorPreset(state.document,deckId,refs,stableId(crypto.randomUUID()),name)
        const rows=await saveEditorPreset(preset);setName('');setChosen(preset);return rows
      },'Selection saved in My presets.')}}>
        <input aria-label="New preset name" placeholder="Preset name" className="input text-xs" maxLength={128} value={name} disabled={disabled || !loaded} onChange={event=>setName(event.target.value)} />
        <button type="submit" className="btn btn-secondary w-full text-xs" disabled={disabled || !loaded || !objects.length || !name.trim()}>Save selection as preset</button>
      </form>
      <input aria-label="Search presets" placeholder="Search presets" className="input text-xs" value={query} onChange={event=>setQuery(event.target.value)} />
      <div className="max-h-48 overflow-y-auto space-y-1"><p className="text-space-400">Built-in</p>{builtins.filter(matches).map(preset=>row(preset,false))}
        <p className="text-space-400 pt-2">My presets ({items.length})</p>{items.filter(matches).map(preset=>row(preset,true))}{!items.length && loaded && <p className="text-space-500">No saved presets yet.</p>}</div>
      {chosen && <div className="space-y-2 border-t border-space-700 pt-2">
        <p>{chosen.name} · {chosen.document.decks.length} floors · {chosen.document.decks.reduce((sum,deck)=>sum+deck.rooms.length,0)} rooms · {chosen.document.props?.length ?? 0} objects · {chosenBounds!.width/1024}×{chosenBounds!.height/1024} cells</p>
        {chosen.schemaVersion===2 && <p className="text-space-400">The copied anchor maps to this floor. Other levels stay relative; missing floors are created. Undo removes the entire insertion.</p>}
        <button type="button" className="btn btn-secondary w-full text-xs" disabled={disabled} onClick={()=>onPlace(chosen)}>Place on map</button>
        <div className="flex gap-2"><label className="flex-1">X (cells)<input aria-label="Preset X cells" type="number" step="1" className="input text-xs" value={x} onChange={event=>setX(event.target.value)} /></label><label className="flex-1">Y (cells)<input aria-label="Preset Y cells" type="number" step="1" className="input text-xs" value={y} onChange={event=>setY(event.target.value)} /></label></div>
        <button type="button" className="btn btn-secondary w-full text-xs" disabled={disabled || !number(x) || !number(y)} onClick={()=>{const result=insertCanonicalPreset(chosen,{x:Number(x)*1024,y:Number(y)*1024});setMessage(result?.status==='ready'?'Preset inserted. Undo removes the entire insertion.':'');if(result?.status==='rejected')setError(result.message)}}>Insert at coordinates</button>
      </div>}
      <details open={exchangeOpen} onToggle={event=>setExchangeOpen(event.currentTarget.open)}><summary className="cursor-pointer text-space-300">Import / export JSON</summary><div className="space-y-2 pt-2">
        <label className="block">Import preset file<input aria-label="Import preset file" type="file" accept=".json,application/json" disabled={disabled || !loaded} className="block w-full mt-1" onChange={event=>{const file=event.target.files?.[0];event.target.value='';if(!file)return;if(file.size>MAX_PRESET_CHARACTERS){setError('Preset file exceeds the 2 MiB limit');return}file.text().then(importJson).catch(error=>setError(String(error)))}} /></label>
        <textarea aria-label="Preset JSON to import" className="input text-xs h-24" maxLength={MAX_PRESET_CHARACTERS} value={json} onChange={event=>setJson(event.target.value)} />
        <button type="button" className="btn btn-secondary text-xs" disabled={disabled || !loaded || !json.trim()} onClick={()=>importJson(json)}>Import preset JSON</button>
        {exported && <><a className="text-cyber-blue block" href={exported.url} download={exported.name}>Download preset JSON</a><textarea aria-label="Exported preset JSON" className="input text-xs h-24" readOnly value={exported.json} /><button className="btn btn-secondary text-xs" onClick={()=>setExported(null)}>Close preset export</button></>}
      </div></details>
      {deleted && <button className="btn btn-secondary text-xs" disabled={disabled} onClick={()=>run(async()=>{const rows=await saveEditorPreset(deleted);setDeleted(null);return rows},'Deleted preset restored.')}>Restore deleted preset</button>}
      {message && <p role="status" className="text-space-300">{message}</p>}{error && <p role="alert" className="text-red-300 break-words">{error}</p>}
      {!loaded && <button className="btn btn-secondary text-xs" disabled={busy} onClick={()=>run(loadEditorPresets,'Local library loaded.')}>Retry local library</button>}
    </div>
  </details>
}
