import { stableId, type StableId } from './mapDocumentV2'

export const NOTE_ICONS = ['hazard', 'loot', 'clue', 'encounter'] as const
export type NoteIcon = typeof NOTE_ICONS[number]
export const MAX_RICH_TEXT_CHARACTERS = 65536
export const MAX_RICH_TEXT_NODES = 4096
export const MAX_ROOM_NOTES = 1000

export type RichInlineNode =
  | { readonly type: 'text'; readonly text: string; readonly marks?: readonly { readonly type: 'bold' | 'italic' }[] }
  | { readonly type: 'hardBreak' }
  | { readonly type: 'roomReference'; readonly attrs: { readonly deckId: StableId; readonly roomId: StableId } }
  | { readonly type: 'noteIcon'; readonly attrs: { readonly name: NoteIcon } }
export type RichBlockNode =
  | { readonly type: 'paragraph'; readonly content?: readonly RichInlineNode[] }
  | { readonly type: 'heading'; readonly attrs: { readonly level: 1 | 2 | 3 }; readonly content?: readonly RichInlineNode[] }
  | { readonly type: 'bulletList'; readonly content: readonly RichListItem[] }
  | { readonly type: 'orderedList'; readonly attrs: { readonly start: number }; readonly content: readonly RichListItem[] }
export interface RichListItem { readonly type: 'listItem'; readonly content: readonly RichBlockNode[] }
export interface RichTextDocument { readonly type: 'doc'; readonly content: readonly RichBlockNode[] }
export interface RoomNotesContent {
  readonly purpose: string
  readonly hazardTags: readonly string[]
  readonly loot: string
  readonly clue: string
  readonly encounter: string
  readonly notes: RichTextDocument
  readonly visibleToPlayer: boolean
}
export interface EditorRoomNotes extends RoomNotesContent { readonly deckId: StableId; readonly roomId: StableId }
export interface EditorNotebook { readonly gm: RichTextDocument; readonly player: RichTextDocument }

export function emptyRichText(): RichTextDocument { return { type: 'doc', content: [{ type: 'paragraph' }] } }
export function emptyRoomNotes(): RoomNotesContent {
  return { purpose: '', hazardTags: [], loot: '', clue: '', encounter: '', notes: emptyRichText(), visibleToPlayer: false }
}

function object(value: unknown, allowed: readonly string[], required: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Notes must contain objects')
  const record = value as Record<string, unknown>
  if (Object.keys(record).some(key => !allowed.includes(key)) || required.some(key => !Object.prototype.hasOwnProperty.call(record, key))) {
    throw new TypeError('Unknown or missing note fields')
  }
  return record
}
function string(value: unknown, max: number): string {
  if (typeof value !== 'string' || value.length > max) throw new TypeError(`Note text exceeds ${max} characters or is not text`)
  return value
}
function referenceId(value: unknown): StableId {
  if (typeof value !== 'string' || !value || value.length > 512 || value.trim() !== value) throw new TypeError('Invalid note reference ID')
  return stableId(value)
}

/** Validate shape and depth before cloning. No HTML, URLs or extension attributes enter editor snapshots. */
export function normalizeRichText(value: unknown): RichTextDocument {
  let nodes = 0
  let characters = 0
  const inlineTypes = ['text', 'hardBreak', 'roomReference', 'noteIcon']
  const blockTypes = ['paragraph', 'heading', 'bulletList', 'orderedList']
  function visit(value: unknown, allowedTypes: readonly string[], depth: number): unknown {
    if (++nodes > MAX_RICH_TEXT_NODES || depth > 12) throw new TypeError('Rich text exceeds node or nesting limits')
    const node = object(value, ['type', 'content', 'text', 'marks', 'attrs'], ['type'])
    if (typeof node.type !== 'string' || !allowedTypes.includes(node.type)) throw new TypeError('Invalid rich text node placement')
    const type = node.type
    if (type === 'text') {
      object(value, ['type', 'text', 'marks'], ['type', 'text'])
      const text = string(node.text, MAX_RICH_TEXT_CHARACTERS)
      characters += text.length
      if (!text.length || characters > MAX_RICH_TEXT_CHARACTERS) throw new TypeError('Rich text exceeds text limits')
      let marks: readonly { type: 'bold' | 'italic' }[] | undefined
      if (node.marks !== undefined) {
        if (!Array.isArray(node.marks) || node.marks.length > 2) throw new TypeError('Invalid text marks')
        const types = node.marks.map(mark => object(mark, ['type'], ['type']).type)
        if (types.some(type => type !== 'bold' && type !== 'italic') || new Set(types).size !== types.length) throw new TypeError('Unsupported text marks')
        if (types.length) marks = Object.freeze(types.sort().map(type => Object.freeze({ type: type as 'bold' | 'italic' })))
      }
      return Object.freeze({ type, text, ...(marks ? { marks } : {}) })
    }
    if (type === 'hardBreak') { object(value, ['type'], ['type']); return Object.freeze({ type }) }
    if (type === 'roomReference' || type === 'noteIcon') {
      object(value, ['type', 'attrs'], ['type', 'attrs'])
      const attrs = type === 'roomReference' ? object(node.attrs, ['deckId', 'roomId'], ['deckId', 'roomId']) : object(node.attrs, ['name'], ['name'])
      if (type === 'noteIcon') {
        if (!NOTE_ICONS.includes(attrs.name as NoteIcon)) throw new TypeError('Unsupported note icon')
        return Object.freeze({ type, attrs: Object.freeze({ name: attrs.name }) })
      }
      return Object.freeze({ type, attrs: Object.freeze({ deckId: referenceId(attrs.deckId), roomId: referenceId(attrs.roomId) }) })
    }
    object(value, type === 'heading' || type === 'orderedList' ? ['type', 'attrs', 'content'] : ['type', 'content'], ['type'])
    let attrs: { level: number } | { start: number } | undefined
    if (type === 'heading') {
      const heading = object(node.attrs, ['level'], ['level'])
      if (![1, 2, 3].includes(heading.level as number)) throw new TypeError('Invalid heading level')
      attrs = { level: heading.level as number }
    } else if (type === 'orderedList') {
      const ordered = object(node.attrs, ['start', 'type'], ['start'])
      if (!Number.isSafeInteger(ordered.start) || (ordered.start as number) < 1 || (ordered.start as number) > 1000000 || (ordered.type !== undefined && ordered.type !== null)) throw new TypeError('Invalid ordered list attributes')
      attrs = { start: ordered.start as number }
    }
    const childTypes = type === 'doc' ? blockTypes : type === 'listItem' ? blockTypes : type === 'bulletList' || type === 'orderedList' ? ['listItem'] : inlineTypes
    if (node.content !== undefined && !Array.isArray(node.content)) throw new TypeError('Invalid rich text content')
    const children = (node.content ?? []) as unknown[]
    if (children.length > MAX_RICH_TEXT_NODES) throw new TypeError('Too many rich text children')
    if (['doc', 'listItem', 'bulletList', 'orderedList'].includes(type) && !children.length) throw new TypeError('Missing rich text blocks')
    if (type === 'listItem' && (children[0] as { type?: unknown })?.type !== 'paragraph') throw new TypeError('List items must start with a paragraph')
    const content = Object.freeze(children.map(child => visit(child, childTypes, depth + 1)))
    return Object.freeze({ type, ...(attrs ? { attrs: Object.freeze(attrs) } : {}), ...(content.length ? { content } : {}) })
  }
  return visit(value, ['doc'], 0) as RichTextDocument
}

export function normalizeRoomNotes(value: unknown): EditorRoomNotes {
  const note = object(value, ['deckId', 'roomId', 'purpose', 'hazardTags', 'loot', 'clue', 'encounter', 'notes', 'visibleToPlayer'],
    ['deckId', 'roomId', 'purpose', 'hazardTags', 'loot', 'clue', 'encounter', 'notes', 'visibleToPlayer'])
  if (typeof note.visibleToPlayer !== 'boolean' || !Array.isArray(note.hazardTags) || note.hazardTags.length > 16) throw new TypeError('Invalid room notes visibility or hazard tags')
  const hazardTags = note.hazardTags.map(tag => string(tag, 64).trim())
  if (hazardTags.some(tag => !tag) || new Set(hazardTags).size !== hazardTags.length) throw new TypeError('Hazard tags must be unique and nonempty')
  return Object.freeze({ deckId: referenceId(note.deckId), roomId: referenceId(note.roomId), purpose: string(note.purpose, 2048),
    hazardTags: Object.freeze(hazardTags), loot: string(note.loot, 4096), clue: string(note.clue, 4096), encounter: string(note.encounter, 4096),
    notes: normalizeRichText(note.notes), visibleToPlayer: note.visibleToPlayer })
}

export function normalizeNotebook(value: unknown): EditorNotebook {
  const notebook = object(value, ['gm', 'player'], ['gm', 'player'])
  return Object.freeze({ gm: normalizeRichText(notebook.gm), player: normalizeRichText(notebook.player) })
}
