import { z } from 'zod'
import { EDITOR_PRESET_FORMAT, MAX_PRESET_CHARACTERS, MAX_PRESET_LIBRARY_CHARACTERS, MAX_USER_PRESETS, normalizeEditorPreset, type EditorPreset } from '../domain/editorPresets'
import { parseEditorProjectJson, serializeEditorProject } from './editorProjectPersistence'

const fields={format:z.literal(EDITOR_PRESET_FORMAT),id:z.string().min(1).max(128),name:z.string().min(1).max(128),project:z.unknown()}
const schema=z.discriminatedUnion('schemaVersion',[
  z.strictObject({...fields,schemaVersion:z.literal(1)}),
  z.strictObject({...fields,schemaVersion:z.literal(2),anchorDeckId:z.string().min(1).max(128)}),
])
export function parseEditorPresetJson(text:string):EditorPreset {
  if(text.length>MAX_PRESET_CHARACTERS) throw new RangeError('Preset exceeds the 2 MiB character limit')
  const parsed=schema.parse(JSON.parse(text))
  const project=parseEditorProjectJson(JSON.stringify(parsed.project))
  if(!project.ok) throw new TypeError(project.diagnostics[0]?.message ?? 'Invalid preset project')
  const base={format:parsed.format,id:parsed.id as EditorPreset['id'],name:parsed.name,document:project.document}
  return normalizeEditorPreset({...base,...(parsed.schemaVersion===2?{schemaVersion:2 as const,anchorDeckId:parsed.anchorDeckId as EditorPreset['id']}:{schemaVersion:1 as const})})
}
export function serializeEditorPreset(preset:EditorPreset):string {
  const normalized=normalizeEditorPreset(preset)
  const json=JSON.stringify({format:normalized.format,schemaVersion:normalized.schemaVersion,id:normalized.id,name:normalized.name,...(normalized.schemaVersion===2?{anchorDeckId:normalized.anchorDeckId}:{}),project:JSON.parse(serializeEditorProject(normalized.document))},null,2)
  if(json.length>MAX_PRESET_CHARACTERS) throw new RangeError('Preset exceeds the 2 MiB character limit')
  return json
}
export interface StoredPreset {readonly id:string;readonly json:string}
export function validatePresetLibrary(rows:readonly StoredPreset[]):EditorPreset[] {
  if(rows.length>MAX_USER_PRESETS || rows.reduce((sum,row)=>sum+(typeof row?.json==='string'?row.json.length:MAX_PRESET_LIBRARY_CHARACTERS+1),0)>MAX_PRESET_LIBRARY_CHARACTERS) throw new RangeError('Preset library exceeds 100 entries or 8 MiB')
  const ids=new Set<string>()
  return rows.map(row=>{
    if(!row || typeof row.id!=='string' || typeof row.json!=='string' || ids.has(row.id)) throw new TypeError('Invalid or duplicate stored preset')
    const preset=parseEditorPresetJson(row.json)
    if(row.id!==preset.id) throw new TypeError('Stored preset identity mismatch')
    ids.add(row.id);return preset
  }).sort((a,b)=>a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
}

const DATABASE='scifi-map-presets',STORE='presets'
async function openDatabase():Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    let rejected=false
    const request=indexedDB.open(DATABASE,1)
    request.onupgradeneeded=()=>request.result.createObjectStore(STORE,{keyPath:'id'})
    request.onblocked=()=>{rejected=true;reject(new Error('Preset library is blocked by another tab. Close that tab and retry.'))}
    request.onerror=()=>reject(request.error ?? new Error('Could not open the local preset library'))
    request.onsuccess=()=>{if(rejected){request.result.close();return}request.result.onversionchange=()=>request.result.close();resolve(request.result)}
  })
}
/** One read/write transaction checks the aggregate limit before any write. */
async function accessLibrary(change?:{save:StoredPreset}|{remove:string}):Promise<EditorPreset[]> {
  const db=await openDatabase()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(STORE,change?'readwrite':'readonly'),store=tx.objectStore(STORE)
    let result:EditorPreset[]=[]
    let failure:unknown
    tx.oncomplete=()=>{db.close();resolve(result)}
    tx.onabort=tx.onerror=()=>{db.close();reject(failure ?? tx.error ?? new Error('Could not save the local preset library'))}
    const request=store.getAll(undefined,MAX_USER_PRESETS+1)
    request.onsuccess=()=>{
      try {
        const rows=request.result as StoredPreset[]
        validatePresetLibrary(rows)
        const next=change && 'save' in change ? [...rows.filter(row=>row.id!==change.save.id),change.save] : change && 'remove' in change ? rows.filter(row=>row.id!==change.remove) : rows
        result=validatePresetLibrary(next)
        if(change && 'save' in change) store.put(change.save)
        else if(change) store.delete(change.remove)
      } catch(error) {failure=error;tx.abort()}
    }
  })
}
export const loadEditorPresets=()=>accessLibrary()
export const saveEditorPreset=(preset:EditorPreset)=>accessLibrary({save:{id:preset.id,json:serializeEditorPreset(preset)}})
export const deleteEditorPreset=(id:string)=>accessLibrary({remove:id})
