import { Node, mergeAttributes, type Editor, type JSONContent } from '@tiptap/core'
import { Fragment, Slice } from '@tiptap/pm/model'
import { EditorContent, NodeViewWrapper, ReactNodeViewRenderer, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { useEffect, useMemo, useState } from 'react'
import { normalizeRichText, type NoteIcon, type RichTextDocument } from '../../domain/editorNotes'

export interface NotesRoomTarget {
  readonly deckId: string
  readonly roomId: string
  readonly label: string
}

interface Props {
  readonly id: string
  readonly label: string
  readonly value: RichTextDocument
  readonly rooms: readonly NotesRoomTarget[]
  readonly onChange: (value: RichTextDocument) => void
  readonly onValidationError: (message: string | null) => void
}

function iconLabel(name: NoteIcon) {
  return ({ hazard: '⚠ Hazard', loot: '◆ Loot', clue: '◈ Clue', encounter: '✦ Encounter' } as const)[name]
}
function same(left: unknown, right: unknown) { return JSON.stringify(left) === JSON.stringify(right) }

function createRoomReference(roomLabel: (deckId: string, roomId: string) => string) {
  return Node.create({
    name: 'roomReference', group: 'inline', inline: true, atom: true, selectable: true,
    addAttributes: () => ({ deckId: { default: '' }, roomId: { default: '' } }),
    parseHTML: () => [{ tag: 'span[data-room-reference]' }],
    renderHTML: ({ HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { 'data-room-reference': 'true' })],
    addNodeView: () => ReactNodeViewRenderer(({ node }) => {
      const deckId = String(node.attrs.deckId ?? '')
      const roomId = String(node.attrs.roomId ?? '')
      return <NodeViewWrapper as="span" className="notes-rich__chip" contentEditable={false}
        aria-label={`Room reference: ${roomLabel(deckId, roomId)}`}>⌂ {roomLabel(deckId, roomId)}</NodeViewWrapper>
    }),
  })
}

const NoteIconNode = Node.create({
  name: 'noteIcon', group: 'inline', inline: true, atom: true, selectable: true,
  addAttributes: () => ({ name: { default: 'clue' } }),
  parseHTML: () => [{ tag: 'span[data-note-icon]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { 'data-note-icon': 'true' })],
  addNodeView: () => ReactNodeViewRenderer(({ node }) => {
    const name = node.attrs.name as NoteIcon
    return <NodeViewWrapper as="span" className="notes-rich__icon" contentEditable={false}
      aria-label={iconLabel(name)}>{iconLabel(name)}</NodeViewWrapper>
  }),
})

function editorExtensions(roomLabel: (deckId: string, roomId: string) => string) {
  return [StarterKit.configure({
    blockquote: false,
    code: false,
    codeBlock: false,
    horizontalRule: false,
    heading: { levels: [1, 2, 3] },
    link: false,
    strike: false,
    underline: false,
  }), createRoomReference(roomLabel), NoteIconNode]
}

function ToolbarButton({ editor, title, active, onClick, children }: {
  readonly editor: Editor | null
  readonly title: string
  readonly active?: boolean
  readonly onClick: () => void
  readonly children: React.ReactNode
}) {
  return <button type="button" className={`notes-rich__tool${active ? ' is-active' : ''}`} title={title}
    aria-label={title} aria-pressed={active} disabled={!editor} onMouseDown={event => event.preventDefault()} onClick={onClick}>{children}</button>
}

/** A deliberately small rich-text surface. Pasted HTML is always reduced to plain text. */
export function RichNotesInput({ id, label, value, rooms, onChange, onValidationError }: Props) {
  const roomLabel = useMemo(() => {
    const labels = new Map(rooms.map(room => [`${room.deckId}\u0000${room.roomId}`, room.label]))
    return (deckId: string, roomId: string) => labels.get(`${deckId}\u0000${roomId}`) ?? `Missing room (${roomId})`
  }, [rooms])
  const extensions = useMemo(() => editorExtensions(roomLabel), [roomLabel])
  const [linkTarget, setLinkTarget] = useState(rooms[0] ? `${rooms[0].deckId}\u0000${rooms[0].roomId}` : '')
  const editor = useEditor({
    extensions,
    content: value as unknown as JSONContent,
    immediatelyRender: true,
    editorProps: {
      attributes: { class: 'notes-rich__content', 'aria-labelledby': `${id}-label` },
      handlePaste: (view, event) => {
        const text = event.clipboardData?.getData('text/plain') ?? ''
        if (text) {
          const lines = text.replace(/\r\n?/g, '\n').split('\n')
          const nodes = lines.flatMap((line, index) => [
            ...(line ? [view.state.schema.text(line)] : []),
            ...(index < lines.length - 1 ? [view.state.schema.nodes.hardBreak.create()] : []),
          ])
          view.dispatch(view.state.tr.replaceSelection(new Slice(Fragment.fromArray(nodes), 0, 0)))
        }
        return true
      },
    },
    onUpdate: ({ editor }) => {
      try {
        onChange(normalizeRichText(editor.getJSON()))
        onValidationError(null)
      } catch (cause) {
        onValidationError(cause instanceof Error ? `Rich text is invalid: ${cause.message}` : 'Rich text is invalid.')
      }
    },
  }, [extensions])

  useEffect(() => {
    if (!editor) return
    try {
      const current = normalizeRichText(editor.getJSON())
      if (!same(current, value)) editor.commands.setContent(value as unknown as JSONContent, { emitUpdate: false, errorOnInvalidContent: true })
    } catch (cause) {
      onValidationError(cause instanceof Error ? `Rich text is invalid: ${cause.message}` : 'Rich text is invalid.')
    }
  }, [editor, value, onValidationError])

  useEffect(() => {
    if (!rooms.some(room => `${room.deckId}\u0000${room.roomId}` === linkTarget)) {
      setLinkTarget(rooms[0] ? `${rooms[0].deckId}\u0000${rooms[0].roomId}` : '')
    }
  }, [rooms, linkTarget])

  const insertIcon = (name: NoteIcon) => editor?.chain().focus().insertContent({ type: 'noteIcon', attrs: { name } }).run()
  const insertRoom = () => {
    const [deckId, roomId] = linkTarget.split('\u0000')
    if (deckId && roomId) editor?.chain().focus().insertContent({ type: 'roomReference', attrs: { deckId, roomId } }).run()
  }

  return <section className="notes-rich" onKeyDown={event => event.stopPropagation()}>
    <span id={`${id}-label`} className="label">{label}</span>
    <div className="notes-rich__toolbar" role="toolbar" aria-label={`${label} formatting`}>
      <ToolbarButton editor={editor} title="Paragraph" active={editor?.isActive('paragraph')} onClick={() => editor?.chain().focus().setParagraph().run()}>¶</ToolbarButton>
      {([1, 2, 3] as const).map(level => <ToolbarButton key={level} editor={editor} title={`Heading ${level}`} active={editor?.isActive('heading', { level })}
        onClick={() => editor?.chain().focus().toggleHeading({ level }).run()}>H{level}</ToolbarButton>)}
      <ToolbarButton editor={editor} title="Bold" active={editor?.isActive('bold')} onClick={() => editor?.chain().focus().toggleBold().run()}><strong>B</strong></ToolbarButton>
      <ToolbarButton editor={editor} title="Italic" active={editor?.isActive('italic')} onClick={() => editor?.chain().focus().toggleItalic().run()}><em>I</em></ToolbarButton>
      <ToolbarButton editor={editor} title="Bullet list" active={editor?.isActive('bulletList')} onClick={() => editor?.chain().focus().toggleBulletList().run()}>•≡</ToolbarButton>
      <ToolbarButton editor={editor} title="Ordered list" active={editor?.isActive('orderedList')} onClick={() => editor?.chain().focus().toggleOrderedList().run()}>1≡</ToolbarButton>
      <span className="notes-rich__divider" aria-hidden="true" />
      {(['hazard', 'loot', 'clue', 'encounter'] as const).map(name => <ToolbarButton key={name} editor={editor} title={`Insert ${name} marker`} onClick={() => insertIcon(name)}>{iconLabel(name).slice(0, 1)}</ToolbarButton>)}
      <label className="sr-only" htmlFor={`${id}-room-link`}>Room link target</label>
      <select id={`${id}-room-link`} className="notes-rich__select" value={linkTarget} onChange={event => setLinkTarget(event.target.value)} disabled={!rooms.length}>
        {rooms.map(room => <option key={`${room.deckId}\u0000${room.roomId}`} value={`${room.deckId}\u0000${room.roomId}`}>{room.label}</option>)}
      </select>
      <ToolbarButton editor={editor} title="Insert room link" onClick={insertRoom}>⌂+</ToolbarButton>
    </div>
    <EditorContent editor={editor} />
    <p className="notes-rich__hint">Paste is kept as plain text. Ctrl/Cmd+Z undoes changes inside this note.</p>
  </section>
}
