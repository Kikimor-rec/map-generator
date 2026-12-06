import type { EditorDocument } from '../domain/editorDocument'
import type { EditorCommand } from '../domain/editorCommands'
import type { StableId } from '../domain/mapDocumentV2'
import type { IntPoint } from '../geometry/types'
import type { EditorSelection } from './editorStore'

export type SelectionKind = 'room' | 'corridor' | 'door' | 'junction' | 'annotation' | 'prop'
export interface SelectionObject { readonly kind: SelectionKind; readonly id: StableId }

/** Map IDs are unique within a deck; annotation IDs are unique across the project. */
export function selectionObjects(document: EditorDocument, deckId: string, selection: EditorSelection | null): SelectionObject[] {
  const deck = document.decks.find(value => value.id === deckId)
  if (!deck || !selection) return []
  const kind = selection.kind === 'route' ? 'corridor' : selection.kind
  const objects: SelectionObject[] = [
    ...deck.rooms.map(value => ({ kind: 'room' as const, id: value.id })),
    ...deck.routes.map(value => ({ kind: 'corridor' as const, id: value.id })),
    ...deck.doors.map(value => ({ kind: 'door' as const, id: value.id })),
    ...deck.junctions.map(value => ({ kind: 'junction' as const, id: value.id })),
    ...(document.annotations ?? []).filter(value => value.deckId === deckId).map(value => ({ kind: 'annotation' as const, id: value.id })),
    ...(document.props ?? []).filter(value => value.deckId === deckId).map(value => ({ kind: 'prop' as const, id: value.id })),
  ]
  const byId = new Map(objects.map(value => [value.id, value]))
  return [...new Set(selection.ids)].flatMap(id => {
    const object = byId.get(id)
    return object && (kind === 'mixed' || kind === object.kind) ? [object] : []
  })
}
export function objectsSelection(objects: readonly SelectionObject[]): EditorSelection | null {
  const unique = [...new Map(objects.map(value => [value.id, value])).values()]
  return unique.length ? { kind: unique.every(value => value.kind === unique[0].kind) ? unique[0].kind : 'mixed', ids: unique.map(value => value.id) } : null
}
export function toggleObjectSelection(document: EditorDocument, deckId: string, selection: EditorSelection | null, object: SelectionObject, individual = false): EditorSelection | null {
  const objects = selectionObjects(document, deckId, selection)
  const group = individual ? undefined : document.groups?.find(group => group.deckId === deckId && group.members.some(member => member.id === object.id))
  const toggled = group ? group.members.map(member => ({ kind: member.kind === 'route' ? 'corridor' as const : member.kind, id: member.id })) : [object]
  const ids = new Set(toggled.map(value => value.id))
  return objectsSelection(objects.some(value => ids.has(value.id)) ? objects.filter(value => !ids.has(value.id)) : [...objects, ...toggled])
}
export function selectionContains(selection: { readonly kind?: string; readonly type?: string | null; readonly ids: readonly string[] } | null, kind: SelectionKind, id: string): boolean {
  const actualKind = selection?.kind ?? selection?.type
  return !!selection?.ids.includes(id) && (actualKind === 'mixed' || actualKind === kind || (kind === 'corridor' && actualKind === 'route'))
}
export function selectionMoveCommand(document: EditorDocument, deckId: StableId, selection: EditorSelection | null, delta: IntPoint): Extract<EditorCommand, { type: 'MoveObjects' }> {
  const objects = selectionObjects(document, deckId, selection)
  return { type: 'MoveObjects', deckId,
    roomIds: objects.filter(value => value.kind === 'room').map(value => value.id),
    annotationIds: objects.filter(value => value.kind === 'annotation').map(value => value.id),
    propIds: objects.filter(value => value.kind === 'prop').map(value => value.id),
    connections: objects.flatMap<{ kind: 'route' | 'door' | 'junction'; id: StableId }>(value => value.kind === 'corridor' ? [{ kind: 'route' as const, id: value.id }]
      : value.kind === 'door' || value.kind === 'junction' ? [{ kind: value.kind, id: value.id }] : []), delta }
}

/** Selection remains ordinary object references; groups never alter generator IDs. */
export function expandGroupSelection(document: EditorDocument, deckId: string, selection: EditorSelection | null): EditorSelection | null {
  if (!selection || !document.groups?.some(group => group.deckId === deckId && group.members.some(member => selection.ids.includes(member.id)))) return selection
  const objects = selectionObjects(document, deckId, selection)
  const ids = new Set(objects.map(object => object.id))
  const members = (document.groups ?? []).filter(group => group.deckId === deckId && group.members.some(member => ids.has(member.id))).flatMap(group => group.members.map(member => ({ kind: member.kind === 'route' ? 'corridor' as const : member.kind, id: member.id })))
  return objectsSelection([...objects, ...members])
}
