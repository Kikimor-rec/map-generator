import { canonicalObjectEntries, canonicalObjectViewport, canonicalSelectionBounds } from './canonicalObjects'
import { objectsSelection, selectionObjects, selectionMoveCommand, type SelectionObject } from '../../store/editorSelection'
import { stableId, prepareEditorTransaction, type EditorCommand } from '../../domain'
import { useEditorStore } from '../../store/editorStore'
import type { IntPoint } from '../../geometry/types'
import type { EditorDocument } from '../../domain/editorDocument'
import type { StableId } from '../../domain/mapDocumentV2'
import { isAirlockChamber } from '../../domain/editorAirlockDeletion'

/** Resolve parent cascades before committing one deletion transaction. */
export function canonicalDeletionTransaction(document: EditorDocument, deckId: StableId, objects: readonly SelectionObject[]) {
  const sourceDeck = document.decks.find(deck => deck.id === deckId)
  const order = (object: SelectionObject) => object.kind === 'room' ? sourceDeck && isAirlockChamber(sourceDeck, object.id) ? -2 : -1 : object.kind === 'corridor' ? 0 : 1
  const commands: EditorCommand[] = [...objects].sort((a, b) => order(a) - order(b)).flatMap(object => {
    switch (object.kind) {
      case 'room': return [{ type: sourceDeck && isAirlockChamber(sourceDeck, object.id) ? 'DeleteAirlock' : 'DeleteRoom', deckId, roomId: object.id } as EditorCommand]
      case 'corridor': return [{ type: 'DeleteRoute', deckId, routeId: object.id } as EditorCommand]
      case 'junction': return [{ type: 'DeleteJunction', deckId, junctionId: object.id } as EditorCommand]
      case 'door': return [{ type: 'DeleteDoor', deckId, doorId: object.id } as EditorCommand]
      case 'annotation': return [{ type: 'DeleteAnnotation', deckId, annotationId: object.id } as EditorCommand]
      case 'prop': return [{ type: 'DeleteProp', deckId, propId: object.id } as EditorCommand]
      default: return []
    }
  })
  // A parent deletion may already remove another selected route through its attachments.
  let candidate = document
  const applicable: EditorCommand[] = []
  for (const command of commands) {
    const deck = candidate.decks.find(value => value.id === deckId)
    if ((command.type === 'DeleteRoom' || command.type === 'DeleteAirlock') && !deck?.rooms.some(value => value.id === command.roomId)) continue
    if (command.type === 'DeleteRoute' && !deck?.routes.some(value => value.id === command.routeId)) continue
    if (command.type === 'DeleteJunction' && !deck?.junctions.some(value => value.id === command.junctionId)) continue
    if (command.type === 'DeleteDoor' && !deck?.doors.some(value => value.id === command.doorId)) continue
    if (command.type === 'DeleteAnnotation' && !candidate.annotations?.some(value => value.deckId === deckId && value.id === command.annotationId)) continue
    if (command.type === 'DeleteProp' && !candidate.props?.some(value => value.deckId === deckId && value.id === command.propId)) continue
    const prepared = prepareEditorTransaction(candidate, { commands: [command] })
    if (prepared.status === 'rejected') return { commands: [...applicable, command] }
    applicable.push(command)
    candidate = prepared.candidate
  }
  return { commands: applicable }
}

export function deleteCanonicalSelection() {
  const store = useEditorStore.getState()
  if (!store.document || !store.activeDeckId || !store.selection?.ids.length || store.preview) return
  try {
    const transaction = canonicalDeletionTransaction(store.document, store.activeDeckId, selectionObjects(store.document, store.activeDeckId, store.selection))
    if (transaction.commands.length) return store.executeTransaction(transaction)
  } catch (error) {
    useEditorStore.setState({ diagnostics: [{ code: 'invalid-target', message: error instanceof Error ? error.message : 'Selected objects could not be deleted' }] })
  }
}

export function nudgeCanonicalSelection(dx: number, dy: number) {
  const store = useEditorStore.getState()
  if (!store.document || !store.activeDeckId || !store.selection || store.preview) return
  return store.executeTransaction({ commands: [selectionMoveCommand(store.document, stableId(store.activeDeckId), store.selection, { x: dx, y: dy })] })
}

/** Copy the committed selection; unfinished gestures keep ownership of their preview. */
export function duplicateCanonicalSelection(delta?: IntPoint) {
  const store = useEditorStore.getState()
  if (!store.document || !store.activeDeckId || !store.selection?.ids.length || store.preview) return
  const deckId = stableId(store.activeDeckId)
  const objects = selectionObjects(store.document, deckId, store.selection)
  if (!objects.length) return
  const originalIds = new Set(canonicalObjectEntries(store.document, deckId).map(object => object.id))
  const result = store.executeTransaction({ commands: [{ type: 'DuplicateObjects', deckId,
    idPrefix: stableId(`copy-${crypto.randomUUID()}`),
    entities: objects.map(object => ({ kind: object.kind === 'corridor' ? 'route' : object.kind, id: object.id })),
    ...(delta === undefined ? {} : { delta }),
  }] })
  if (result.status === 'ready') {
    const copies = canonicalObjectEntries(result.candidate, deckId).filter(object => !originalIds.has(object.id))
    // Focus the duplicated contents; owned connections follow the selected rooms.
    const primary = copies.filter(object => object.kind === 'room' || object.kind === 'annotation' || object.kind === 'prop')
    store.setSelection(objectsSelection(copies.some(object => object.kind === 'room') ? primary : copies))
  }
  return result
}

/** Shared object-list and status-bar navigation; view state never enters history. */
export function centerCanonicalSelection(fit = false): boolean {
  const store = useEditorStore.getState()
  if (!store.document || !store.activeDeckId || store.preview) return false
  const canvas = document.querySelector('.canvas-container')?.getBoundingClientRect()
  if (!canvas) return false
  const bounds = canonicalSelectionBounds(canonicalObjectEntries(store.document, store.activeDeckId), store.selection)
  const viewport = canonicalObjectViewport(bounds, store.viewport, canvas, fit)
  if (!viewport) return false
  store.setViewport(viewport)
  return true
}


export function groupCanonicalSelection(name?: string) {
  const store = useEditorStore.getState()
  if (!store.document || !store.activeDeckId || store.preview) return
  const members = selectionObjects(store.document, store.activeDeckId, store.selection).map(object => ({ kind: object.kind === 'corridor' ? 'route' as const : object.kind, id: object.id }))
  if (members.length < 2) return
  const nextName = name?.trim() || `Group ${(store.document.groups ?? []).filter(group => group.deckId === store.activeDeckId).length + 1}`
  return store.executeTransaction({ commands: [{ type: 'CreateGroup', deckId: store.activeDeckId,
    groupId: stableId(`group-${crypto.randomUUID()}`), name: nextName, members }] })
}

export function ungroupCanonicalSelection() {
  const store = useEditorStore.getState()
  if (!store.document || !store.activeDeckId || store.preview) return
  const selected = new Set(selectionObjects(store.document, store.activeDeckId, store.selection).map(object => object.id))
  const groupIds = (store.document.groups ?? []).filter(group => group.deckId === store.activeDeckId && group.members.some(member => selected.has(member.id))).map(group => group.id)
  if (!groupIds.length) return
  return store.executeTransaction({ commands: [{ type: 'Ungroup', deckId: store.activeDeckId, groupIds }] })
}


/** Keyboard focus can precede map selection; run the same group expansion as a click. */
export function nudgeCanonicalFocusedObject(object: SelectionObject, dx: number, dy: number) {
  const store = useEditorStore.getState()
  if (!store.document || !store.activeDeckId || store.preview) return
  if (!selectionObjects(store.document, store.activeDeckId, store.selection).some(value => value.id === object.id && value.kind === object.kind)) {
    store.setSelection(objectsSelection([object]))
  }
  return nudgeCanonicalSelection(dx, dy)
}
