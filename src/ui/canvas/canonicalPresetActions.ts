import { useEditorStore } from '../../store/editorStore'
import { objectsSelection } from '../../store/editorSelection'
import { editorDocumentIds,type EditorPreset } from '../../domain/editorPresets'
import { stableId, type StableId } from '../../domain/mapDocumentV2'
import type { PresetDocking } from '../../domain/editorPresetDocking'
import type { IntPoint } from '../../geometry/types'

export function createCanonicalPresetInsertionTransaction(preset: EditorPreset, deckId: StableId, position: IntPoint, idPrefix: StableId, docking?: PresetDocking) {
  return { commands: [{ type: 'InsertPreset' as const, deckId, preset, position, idPrefix, ...(docking ? { docking } : {}) }] }
}

export function insertCanonicalPreset(preset:EditorPreset,position:IntPoint,options?:{readonly docking?:PresetDocking;readonly idPrefix?:StableId}) {
  const state=useEditorStore.getState(),document=state.document,deckId=state.activeDeckId
  if(!document || !deckId || state.preview) return null
  const used=new Set(editorDocumentIds(document))
  const result=state.executeTransaction(createCanonicalPresetInsertionTransaction(preset,deckId,position,options?.idPrefix ?? stableId(crypto.randomUUID()),options?.docking))
  if(result.status==='ready') {
    const deck=result.candidate.decks.find(deck=>deck.id===deckId)!
    state.setSelection(objectsSelection([
      ...deck.rooms.map(room=>({kind:'room' as const,id:room.id})),...deck.routes.map(route=>({kind:'corridor' as const,id:route.id})),
      ...deck.doors.map(door=>({kind:'door' as const,id:door.id})),...deck.junctions.map(node=>({kind:'junction' as const,id:node.id})),
      ...(result.candidate.annotations ?? []).filter(note=>note.deckId===deckId).map(note=>({kind:'annotation' as const,id:note.id})),
      ...(result.candidate.props ?? []).filter(prop=>prop.deckId===deckId).map(prop=>({kind:'prop' as const,id:prop.id})),
    ].filter(ref=>!used.has(ref.id))))
  }
  return result
}
