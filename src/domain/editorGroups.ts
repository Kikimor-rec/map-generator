import { stableId, type StableId } from './mapDocumentV2'
import type { EditorDocument } from './editorDocument'

export const MAX_EDITOR_GROUPS = 256
export const MAX_EDITOR_GROUP_MEMBERS = 4096
export const MAX_EDITOR_GROUP_NAME = 128
export const GROUP_MEMBER_KINDS = ['room', 'route', 'door', 'junction', 'annotation', 'prop'] as const
export interface EditorGroupMember {
  readonly kind: (typeof GROUP_MEMBER_KINDS)[number]
  readonly id: StableId
}
export interface EditorGroup {
  readonly id: StableId
  readonly deckId: StableId
  readonly name: string
  readonly members: readonly EditorGroupMember[]
}

export function groupObjectIndex(document: EditorDocument, deckId: string): ReadonlyMap<string, EditorGroupMember> {
  const deck = document.decks.find(value => value.id === deckId)
  if (!deck) return new Map()
  const refs: EditorGroupMember[] = [
    ...deck.rooms.map(value => ({ kind: 'room' as const, id: value.id })),
    ...deck.routes.map(value => ({ kind: 'route' as const, id: value.id })),
    ...deck.doors.map(value => ({ kind: 'door' as const, id: value.id })),
    ...deck.junctions.map(value => ({ kind: 'junction' as const, id: value.id })),
    ...(document.annotations ?? []).filter(value => value.deckId === deckId).map(value => ({ kind: 'annotation' as const, id: value.id })),
    ...(document.props ?? []).filter(value => value.deckId === deckId).map(value => ({ kind: 'prop' as const, id: value.id })),
  ]
  return new Map(refs.map(ref => [ref.id, ref]))
}

/** Groups are editor metadata, never mechanical/pressure graph owners. */
export function normalizeEditorGroups(document: EditorDocument, groups: readonly EditorGroup[], usedIds: Set<string>): readonly EditorGroup[] {
  if (!Array.isArray(groups) || groups.length > MAX_EDITOR_GROUPS) throw new TypeError('A map can contain at most 256 groups')
  let memberCount = 0, textSize = 0
  const objects = new Map(document.decks.map(deck => [deck.id, groupObjectIndex(document, deck.id)]))
  const assigned = new Set<string>()
  return Object.freeze(groups.map(group => {
    const id = stableId(group.id), deckId = stableId(group.deckId)
    if (id.length > 128 || usedIds.has(id)) throw new TypeError('Group ID is too long or already used')
    usedIds.add(id)
    const index = objects.get(deckId)
    if (!index) throw new TypeError('Group refers to a missing deck')
    if (typeof group.name !== 'string' || !group.name.trim() || group.name.trim().length > MAX_EDITOR_GROUP_NAME) throw new TypeError('Group name must contain 1–128 characters')
    if (!Array.isArray(group.members) || !group.members.length || group.members.length > MAX_EDITOR_GROUP_MEMBERS) throw new TypeError('Group needs 1–4096 members')
    memberCount += group.members.length
    if (memberCount > MAX_EDITOR_GROUP_MEMBERS) throw new TypeError('Groups exceed the total 4096 member limit')
    textSize += id.length + deckId.length + group.name.length
    const members = group.members.map((member: EditorGroupMember) => {
      const memberId = stableId(member.id)
      const object = index.get(memberId)
      if (!object || object.kind !== member.kind) throw new TypeError('Group member does not exist on its deck or has the wrong kind')
      const key = JSON.stringify([deckId, memberId])
      if (assigned.has(key)) throw new TypeError('An object can belong to only one group; duplicate members are not allowed')
      assigned.add(key)
      textSize += memberId.length + member.kind.length
      if (textSize > 1048576) throw new TypeError('Group metadata exceeds 1 MiB')
      return Object.freeze({ kind: object.kind, id: memberId })
    })
    return Object.freeze({ id, deckId, name: group.name.trim(), members: Object.freeze(members) })
  }))
}

/** Only destructive commands call this; malformed imported references are rejected. */
export function pruneEditorGroups(document: EditorDocument): EditorDocument {
  if (!document.groups?.length) return document
  const objects = new Map(document.decks.map(deck => [deck.id, groupObjectIndex(document, deck.id)]))
  const groups = document.groups.flatMap(group => {
    const index = objects.get(group.deckId)
    const members = group.members.filter(member => index?.get(member.id)?.kind === member.kind)
    return members.length ? [{ ...group, members }] : []
  })
  const { groups: _groups, ...rest } = document
  return { ...rest, ...(groups.length ? { groups } : {}) }
}
