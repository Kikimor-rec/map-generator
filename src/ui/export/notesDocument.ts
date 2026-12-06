import type { EditorDocument } from '../../domain/editorDocument'
import type { NoteIcon, RichBlockNode, RichInlineNode, RichTextDocument } from '../../domain/editorNotes'
import type { StableId } from '../../domain/mapDocumentV2'

export const MAX_NOTES_EXPORT_CHARACTERS = 1048576

export type NotesAudience = 'gm' | 'player'
export interface NotesSpan { readonly text: string; readonly bold?: boolean; readonly italic?: boolean; readonly target?: string; readonly icon?: NoteIcon }
export interface NotesBlock {
  readonly kind: 'heading' | 'paragraph'
  readonly spans: readonly NotesSpan[]
  readonly level?: number
  readonly indent?: number
  readonly prefix?: string
  readonly anchor?: string
}
export interface NotesExportDocument { readonly title: string; readonly audience: NotesAudience; readonly blocks: readonly NotesBlock[] }
export const NOTE_ICON_LABELS: Readonly<Record<NoteIcon, string>> = { hazard: 'Опасность', loot: 'Находка', clue: 'Улика', encounter: 'Встреча' }

function roomAnchor(deckId: StableId, roomId: StableId): string {
  // Hex encoding is injective, stable across rename/reorder and safe in Markdown anchors.
  return `room-${Array.from(new TextEncoder().encode(JSON.stringify([deckId, roomId])), byte => byte.toString(16).padStart(2, '0')).join('')}`
}

/** Only the selected audience is read into this semantic document. All exporters share this boundary. */
export function buildNotesDocument(document: EditorDocument, audience: NotesAudience, title = document.provenance.subtype ?? 'Заметки карты'): NotesExportDocument {
  if (audience !== 'gm' && audience !== 'player') throw new TypeError('Choose a notes audience')
  const blocks: NotesBlock[] = []
  let totalCharacters = title.length
  let inlineCharacters = 0
  function assertSize(size: number) {
    if (size > MAX_NOTES_EXPORT_CHARACTERS) throw new RangeError('Notes export exceeds the 1 MiB text limit; shorten room names or reduce repeated references')
  }
  assertSize(totalCharacters)
  function add(block: NotesBlock) {
    totalCharacters += (block.anchor?.length ?? 0) + (block.prefix?.length ?? 0) + block.spans.reduce((sum, span) => sum + span.text.length + (span.target?.length ?? 0), 0)
    assertSize(totalCharacters)
    blocks.push(block)
  }
  const visibleNotes = (document.roomNotes ?? []).filter(note => audience === 'gm' || note.visibleToPlayer)
  const targets = new Set(visibleNotes.map(note => roomAnchor(note.deckId, note.roomId)))
  function inlineValue(node: RichInlineNode): NotesSpan {
    if (node.type === 'text') return { text: node.text, ...(node.marks?.some(mark => mark.type === 'bold') ? { bold: true } : {}), ...(node.marks?.some(mark => mark.type === 'italic') ? { italic: true } : {}) }
    if (node.type === 'hardBreak') return { text: '\n' }
    if (node.type === 'noteIcon') return { text: ` ${NOTE_ICON_LABELS[node.attrs.name]} `, icon: node.attrs.name }
    const deck = document.decks.find(deck => deck.id === node.attrs.deckId)
    const index = deck?.rooms.findIndex(room => room.id === node.attrs.roomId) ?? -1
    if (!deck || index < 0) return { text: ' [Удалённая комната] ', italic: true }
    const target = roomAnchor(deck.id, deck.rooms[index].id)
    return { text: ` ${String(index + 1).padStart(2, '0')} · ${deck.rooms[index].name} `,
      ...(targets.has(target) ? { target } : {}) }
  }
  function inline(node: RichInlineNode): NotesSpan {
    const span = inlineValue(node)
    inlineCharacters += span.text.length + (span.target?.length ?? 0)
    assertSize(inlineCharacters)
    return span
  }
  function richBlock(node: RichBlockNode, indent = 0, prefix?: string): void {
    if (node.type === 'paragraph' || node.type === 'heading') {
      add({ kind: node.type === 'heading' ? 'heading' : 'paragraph', spans: (node.content ?? []).map(inline),
        ...(node.type === 'heading' ? { level: node.attrs.level } : {}), ...(indent ? { indent } : {}), ...(prefix ? { prefix } : {}) })
    } else for (const [index, item] of node.content.entries()) {
      const marker = node.type === 'orderedList' ? `${node.attrs.start + index}.` : '•'
      item.content.forEach((child, childIndex) => richBlock(child, indent + 1, childIndex === 0 ? marker : undefined))
    }
  }
  function rich(doc: RichTextDocument | undefined) { doc?.content.forEach(block => richBlock(block)) }
  add({ kind: 'heading', level: 1, spans: [{ text: audience === 'gm' ? 'Записная книжка ГМ' : 'Брифинг для игроков' }] })
  rich(audience === 'gm' ? document.notebook?.gm : document.notebook?.player)
  for (const deck of document.decks) {
    const deckNotes = visibleNotes.filter(note => note.deckId === deck.id)
    if (!deckNotes.length) continue
    add({ kind: 'heading', level: 1, spans: [{ text: deck.name }] })
    for (const room of deck.rooms) {
      const note = deckNotes.find(note => note.roomId === room.id)
      if (!note) continue
      add({ kind: 'heading', level: 2, anchor: roomAnchor(deck.id, room.id), spans: [{ text: `${String(deck.rooms.indexOf(room) + 1).padStart(2, '0')} · ${room.name}` }] })
      const field = (label: string, text: string, icon?: NoteIcon) => {
        if (text.trim()) add({ kind: 'paragraph', spans: [{ text: `${label}: `, bold: true, ...(icon ? { icon } : {}) }, { text }] })
      }
      field('Назначение', note.purpose)
      field('Опасности', note.hazardTags.join(', '), 'hazard')
      field('Находки', note.loot, 'loot')
      field('Улики', note.clue, 'clue')
      field('Встречи', note.encounter, 'encounter')
      rich(note.notes)
    }
  }
  return { title, audience, blocks }
}

function escapeMarkdown(text: string): string {
  return Array.from(text).filter(char => char === '\n' || char === '\r' || char === '\t' || (char.codePointAt(0)! >= 32 && char.codePointAt(0) !== 127)).join('')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/[\\`*_{}[\]()#+.!|~-]/g, '\\$&').replace(/\r\n?/g, '\n').replace(/\n/g, '  \n')
}
export function notesDocumentMarkdown(document: NotesExportDocument): string {
  const lines = [`# ${escapeMarkdown(document.title)}`, `*${document.audience === 'gm' ? 'Версия ГМ' : 'Версия для игроков'}*`]
  for (const block of document.blocks) {
    if (block.anchor) lines.push(`<a id="${block.anchor}"></a>`)
    let text = block.spans.map(span => {
      const leading = span.text.match(/^\s*/u)?.[0] ?? ''
      const trailing = span.text.slice(leading.length).match(/\s*$/u)?.[0] ?? ''
      const core = span.text.slice(leading.length, span.text.length - trailing.length)
      let value = escapeMarkdown(core)
      if (value && span.icon) value = `[${value}]`
      if (value && span.bold) value = `**${value}**`
      if (value && span.italic) value = `*${value}*`
      if (value && span.target) value = `[${value}](#${span.target})`
      return `${escapeMarkdown(leading)}${value}${escapeMarkdown(trailing)}`
    }).join('')
    const indent = '    '.repeat(Math.max(0, (block.indent ?? 0) - 1))
    if (block.kind === 'heading') text = `${'#'.repeat(block.level ?? 2)} ${text}`
    else if (block.prefix) text = `${indent}${block.prefix === '•' ? '-' : block.prefix} ${text}`
    else if (block.indent) text = `${'    '.repeat(block.indent)}${text}`
    lines.push(text)
  }
  return `${lines.join('\n\n')}\n`
}
