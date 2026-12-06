import { captureEditorPresetFragment, editorDocumentIds, type EditorPreset } from '../../domain/editorPresets'
import { createObjectCopyPlan } from '../../domain/editorObjectCopy'
import { prepareEditorTransaction, type EditorCommand, type EditorTransaction } from '../../domain/editorCommands'
import type { EditorDocument } from '../../domain/editorDocument'
import { mapDeckStableIds, stableId, type MapDeck, type StableId } from '../../domain/mapDocumentV2'
import { serializeEditorPreset, parseEditorPresetJson } from '../../persistence/editorPresetPersistence'
import { selectionObjects, type SelectionObject } from '../../store/editorSelection'
import { useEditorStore, type EditorSelection } from '../../store/editorStore'
import { canonicalDeletionTransaction } from './canonicalSelectionActions'

export interface CanonicalClipboardCapture {
  readonly document: EditorDocument
  readonly deckId: StableId
  readonly selectionKey: string
  readonly preset: EditorPreset
  readonly text: string
  readonly deletion?: EditorTransaction
}
const selectionKey = (selection: EditorSelection | null) => JSON.stringify(selection)

type CapturedSource = ReturnType<typeof captureEditorPresetFragment>['sourcePlans'][number]
function cutCandidate(document:EditorDocument,transaction:EditorTransaction):EditorDocument {
  const prepared=prepareEditorTransaction(document,transaction)
  if(prepared.status!=='ready') throw new TypeError(prepared.status==='rejected'?prepared.message:'No objects could be cut')
  return prepared.candidate
}
function deckContentIds(document:EditorDocument,deck:MapDeck):readonly StableId[] {
  return [...mapDeckStableIds(deck),...(document.annotations??[]).filter(value=>value.deckId===deck.id).map(value=>value.id),
    ...(document.props??[]).filter(value=>value.deckId===deck.id).map(value=>value.id),...(document.groups??[]).filter(value=>value.deckId===deck.id).map(value=>value.id)]
}
/** Preserve outside approaches before parent deletion can cascade into their network. */
function multiDeckCut(document:EditorDocument,sources:readonly CapturedSource[],anchor:StableId,selected:readonly SelectionObject[]):EditorTransaction {
  const selectedRooms=new Set(selected.filter(value=>value.kind==='room').map(value=>value.id))
  const anchorSource=sources.find(value=>value.source.id===anchor)!
  if(anchorSource.plan.sourceEntities.some(value=>value.kind==='room' && !selectedRooms.has(value.id))) {
    throw new TypeError('Select the owning rooms and complete airlock assembly before cutting. Copy is available independently.')
  }
  if(!selectedRooms.size) throw new TypeError('Select a landing room to cut the complete shaft. Copy is available independently.')
  const commands:EditorCommand[]=[]
  for(const {source,plan} of sources) {
    const rooms=new Set(plan.sourceEntities.filter(value=>value.kind==='room').map(value=>value.id))
    const routes=new Set(plan.sourceEntities.filter(value=>value.kind==='route').map(value=>value.id))
    const junctions=new Set(plan.sourceEntities.filter(value=>value.kind==='junction').map(value=>value.id))
    for(const route of source.routes.filter(value=>!routes.has(value.id))) for(const endpoint of ['start','end'] as const) {
      const target=endpoint==='start'?route.startAnchor:route.endAnchor
      if((target.kind==='roomPort'||target.kind==='door') && rooms.has(target.roomId)
        || target.kind==='junction' && junctions.has(target.junctionId)
        || target.kind==='corridorPoint' && routes.has(target.corridorId)) commands.push({type:'DetachRouteEndpoint',deckId:source.id,routeId:route.id,endpoint})
    }
  }
  let candidate=commands.length?cutCandidate(document,{commands}):document
  for(const {source,plan} of sources) {
    const objects:SelectionObject[]=[...plan.sourceEntities.filter(value=>value.kind!=='port').map(value=>({kind:value.kind==='route'?'corridor' as const:value.kind as Exclude<SelectionObject['kind'],'corridor'>,id:value.id})),
      ...plan.sourceAnnotations.map(value=>({kind:'annotation' as const,id:value.id})),...plan.sourceProps.map(value=>({kind:'prop' as const,id:value.id}))]
    const deletion=canonicalDeletionTransaction(candidate,source.id,objects)
    if(deletion.commands.length) {candidate=cutCandidate(candidate,deletion);commands.push(...deletion.commands)}
  }
  for(const {source,plan} of sources) {
    const next=candidate.decks.find(value=>value.id===source.id)!
    const remaining=new Set(deckContentIds(candidate,next))
    if(deckContentIds(document,source).some(value=>!remaining.has(value) && !plan.idMap.has(value))) {
      throw new TypeError('Cut would remove connections outside the copied selection. Include their routes and owning rooms, or use Copy.')
    }
  }
  const capturedRooms=(deckId:StableId,roomId:StableId)=>sources.some(source=>source.source.id===deckId && source.plan.sourceEntities.some(value=>value.kind==='room' && value.id===roomId))
  const allowedVerticalIds=new Set((document.verticalConnections??[]).filter(connection=>connection.stops.every(stop=>capturedRooms(stop.deckId,stop.roomId))).flatMap(connection=>[connection.id,...connection.stops.map(stop=>stop.id)]))
  const remainingVerticalIds=new Set((candidate.verticalConnections??[]).flatMap(connection=>[connection.id,...connection.stops.map(stop=>stop.id)]))
  if((document.verticalConnections??[]).some(connection=>[connection.id,...connection.stops.map(stop=>stop.id)].some(value=>!remainingVerticalIds.has(value) && !allowedVerticalIds.has(value)))) {
    throw new TypeError('Cut would disconnect a shaft outside the copied selection. Use Copy.')
  }
  return {commands}
}

/** Clipboard uses the same bounded portable contract as presets, without a library entry. */
export function captureCanonicalClipboard(cut = false): CanonicalClipboardCapture {
  const state = useEditorStore.getState(), document = state.document, deckId = state.activeDeckId
  if (!document || !deckId) throw new TypeError('Open a map before copying objects')
  if (state.preview) throw new TypeError('Finish or cancel the current edit before using the clipboard')
  const objects = selectionObjects(document, deckId, state.selection)
  if (!objects.length) throw new TypeError('Select objects to copy or cut')
  const refs = objects.map(object => ({ ...object, kind: object.kind === 'corridor' ? 'route' as const : object.kind }))
  const prefix = stableId(`clipboard-${crypto.randomUUID()}`)
  const {preset,sourcePlans}=captureEditorPresetFragment(document, deckId, refs, prefix, 'Clipboard selection')
  let deletion: EditorTransaction | undefined
  if (cut) {
    if(preset.schemaVersion===2) {
      deletion=multiDeckCut(document,sourcePlans,deckId,objects)
      cutCandidate(document,deletion)
    } else {
      const deck = document.decks.find(deck => deck.id === deckId)!
      const plan = createObjectCopyPlan(document, deck, refs, prefix, [], { retainRoomPorts: true, internalConnectionsOnly: true })
      // A selected door may copy its owner, but cutting must not implicitly remove that room.
      const selectedRooms = new Set(objects.filter(object => object.kind === 'room').map(object => object.id))
      if (plan.sourceEntities.some(entity => entity.kind === 'room' && !selectedRooms.has(entity.id))) {
        throw new TypeError('Select the owning rooms and complete airlock assembly before cutting. Copy is available independently.')
      }
      // Airlock deletion preserves approaches. Cut must still remove routes and
      // junctions actually captured inside the fragment, just as ordinary rooms do.
      const capturedConnections = plan.sourceEntities.flatMap<SelectionObject>(entity =>
        entity.kind === 'route' ? [{ kind: 'corridor' as const, id: entity.id }] :
        entity.kind === 'junction' ? [{ kind: 'junction' as const, id: entity.id }] : [])
      deletion = canonicalDeletionTransaction(document, deckId, [...objects, ...capturedConnections])
      const prepared = prepareEditorTransaction(document, deletion)
      if (prepared.status !== 'ready') throw new TypeError(prepared.status === 'rejected' ? prepared.message : 'No objects could be cut')
      // Entity IDs may repeat on other decks. Only this deck can prove an object survived.
      const remainingDeck = prepared.candidate.decks.find(value => value.id === deckId)!
      const remaining = new Set([
        ...selectionObjects(prepared.candidate, deckId, { kind: 'mixed', ids: editorDocumentIds(prepared.candidate) }).map(object => object.id),
        ...remainingDeck.rooms.flatMap(room => room.ports.map(port => port.id)),
      ])
      const contentIds = [
        ...selectionObjects(document, deckId, { kind: 'mixed', ids: editorDocumentIds(document) }).map(object => object.id),
        ...deck.rooms.flatMap(room => room.ports.map(port => port.id)),
      ]
      if (contentIds.some(id => !remaining.has(id) && !plan.idMap.has(id))) {
        throw new TypeError('Cut would remove connections outside the copied selection. Include their routes and owning rooms, or use Copy.')
      }
    }
  }
  return { document, deckId, selectionKey: selectionKey(state.selection), preset, text: serializeEditorPreset(preset), ...(deletion ? { deletion } : {}) }
}

/** Async clipboard writes may finish after navigation or editing; never delete a stale source. */
export function commitCanonicalCut(capture: CanonicalClipboardCapture) {
  const state = useEditorStore.getState()
  if (!capture.deletion) throw new TypeError('This clipboard capture is not a cut')
  if (state.document !== capture.document || state.activeDeckId !== capture.deckId || state.preview || selectionKey(state.selection) !== capture.selectionKey) {
    throw new TypeError('The map or selection changed while copying. The source was not cut; copy it again.')
  }
  const result = state.executeTransaction(capture.deletion)
  if (result.status !== 'ready') throw new TypeError(result.status === 'rejected' ? result.message : 'The source was not cut')
  return result
}

export function readCanonicalClipboard(text: string): EditorPreset {
  return parseEditorPresetJson(text)
}

export async function writeCanonicalClipboard(cut: boolean, writeText: (text: string) => Promise<void>) {
  const capture = captureCanonicalClipboard(cut)
  await writeText(capture.text)
  if (cut) commitCanonicalCut(capture)
}
