import { useEffect, useMemo, useRef, useState } from 'react'
import { emptyRichText, emptyRoomNotes, normalizeRichText, type EditorNotebook, type EditorRoomNotes, type RoomNotesContent } from '../../domain/editorNotes'
import { stableId } from '../../domain/mapDocumentV2'
import { useEditorStore } from '../../store'
import { RichNotesInput, type NotesRoomTarget } from './RichNotesInput'
import './notesEditor.css'

type Workspace = 'room' | 'gm' | 'player'
type ExportFormat = 'markdown' | 'pdf'
interface ExportResult { readonly url: string; readonly filename: string; readonly text?: string }
type PendingAction =
  | { readonly kind: 'workspace'; readonly workspace: Workspace }
  | { readonly kind: 'room'; readonly roomId: string }
  | { readonly kind: 'close' }
  | { readonly kind: 'export'; readonly format: ExportFormat }

export interface CanonicalNotesEditorProps {
  readonly onClose: () => void
  readonly initialRoomId?: string
  readonly onExport?: (format: ExportFormat, audience: 'gm' | 'player') => Promise<ExportResult>
}

function clone<T>(value: T): T { return structuredClone(value) }
function same(left: unknown, right: unknown) { return JSON.stringify(left) === JSON.stringify(right) }
function emptyNotebook(): EditorNotebook { return { gm: emptyRichText(), player: emptyRichText() } }
function roomContent(note: EditorRoomNotes | undefined): RoomNotesContent {
  if (!note) return emptyRoomNotes()
  const { deckId: _deckId, roomId: _roomId, ...content } = note
  return content
}
function isEmptyRoomNotes(value: RoomNotesContent) {
  return !value.purpose && !value.hazardTags.length && !value.loot && !value.clue && !value.encounter && same(value.notes, emptyRichText()) && !value.visibleToPlayer
}

/** Local drafts are committed only by Apply, so canvas and global undo never see keystrokes. */
export function CanonicalNotesEditor({ onClose, initialRoomId, onExport }: CanonicalNotesEditorProps) {
  const document = useEditorStore(state => state.document)
  const activeDeckId = useEditorStore(state => state.activeDeckId)
  const activeDeck = document?.decks.find(deck => deck.id === activeDeckId) ?? document?.decks[0] ?? null
  const rooms = useMemo<readonly NotesRoomTarget[]>(() => document?.decks.flatMap(deck => deck.rooms.map(room => ({
    deckId: deck.id, roomId: room.id, label: `${deck.name} · ${room.name || room.id}`,
  }))) ?? [], [document])
  const activeRooms = useMemo(() => activeDeck?.rooms ?? [], [activeDeck])
  const [workspace, setWorkspace] = useState<Workspace>('room')
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(() => initialRoomId ?? activeRooms[0]?.id ?? null)
  const selectedRoom = activeRooms.find(room => room.id === selectedRoomId) ?? null
  const committedRoom = selectedRoom && activeDeck ? document?.roomNotes?.find(note => note.deckId === activeDeck.id && note.roomId === selectedRoom.id) : undefined
  const [roomBaseline, setRoomBaseline] = useState<RoomNotesContent>(() => clone(roomContent(committedRoom)))
  const [roomDraft, setRoomDraft] = useState<RoomNotesContent>(() => clone(roomContent(committedRoom)))
  const [hazardTagsText, setHazardTagsText] = useState(() => roomContent(committedRoom).hazardTags.join(', '))
  const committedNotebook = document?.notebook ?? emptyNotebook()
  const [notebookBaseline, setNotebookBaseline] = useState<EditorNotebook>(() => clone(committedNotebook))
  const [notebookDraft, setNotebookDraft] = useState<EditorNotebook>(() => clone(committedNotebook))
  const [pending, setPending] = useState<PendingAction | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [richTextError, setRichTextError] = useState<string | null>(null)
  const [exportAudience, setExportAudience] = useState<'gm' | 'player'>('gm')
  const [exporting, setExporting] = useState<ExportFormat | null>(null)
  const [download, setDownload] = useState<ExportResult | null>(null)
  const [copyMessage, setCopyMessage] = useState<string | null>(null)
  const [editorRevision, setEditorRevision] = useState(0)
  const closeButton = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDivElement>(null)
  const confirm = useRef<HTMLDivElement>(null)
  const mounted = useRef(false)

  useEffect(() => { closeButton.current?.focus() }, [])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => { if (pending) confirm.current?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus() }, [pending])
  useEffect(() => () => { if (download) URL.revokeObjectURL(download.url) }, [download])
  useEffect(() => {
    if (!selectedRoom && activeRooms[0]) setSelectedRoomId(initialRoomId && activeRooms.some(room => room.id === initialRoomId) ? initialRoomId : activeRooms[0].id)
  }, [activeRooms, initialRoomId, selectedRoom])
  useEffect(() => {
    const next = roomContent(committedRoom)
    if (!same(next, roomBaseline) && (!same(roomDraft, roomBaseline) || hazardTagsText !== roomBaseline.hazardTags.join(', '))) return
    if (!same(next, roomBaseline)) { setRoomBaseline(clone(next)); setRoomDraft(clone(next)); setHazardTagsText(next.hazardTags.join(', ')) }
  }, [committedRoom, roomBaseline, roomDraft, hazardTagsText])
  const setRoom = (roomId: string) => {
    const next = activeRooms.find(room => room.id === roomId)
    const nextCommitted = next && activeDeck ? document?.roomNotes?.find(note => note.deckId === activeDeck.id && note.roomId === next.id) : undefined
    setSelectedRoomId(roomId)
    setRoomBaseline(clone(roomContent(nextCommitted)))
    setRoomDraft(clone(roomContent(nextCommitted)))
    setHazardTagsText(roomContent(nextCommitted).hazardTags.join(', '))
    setError(null)
    setRichTextError(null)
  }
  const setWorkspaceAndReset = (next: Workspace) => { setWorkspace(next); setError(null); setRichTextError(null) }
  const commit = () => {
    if (richTextError) { setError(richTextError); return false }
    if (!document || !activeDeck) { setError('Open a canonical map before editing notes.'); return false }
    try {
      if (workspace === 'room') {
        if (!selectedRoom) { setError('Select a room before applying notes.'); return false }
        const content: RoomNotesContent = {
          ...roomDraft,
          hazardTags: hazardTagsText.split(',').map(tag => tag.trim()).filter(Boolean).filter((tag, index, all) => all.indexOf(tag) === index),
          notes: normalizeRichText(roomDraft.notes),
        }
        const command = isEmptyRoomNotes(content)
          ? { type: 'ClearRoomNotes' as const, deckId: stableId(activeDeck.id), roomId: selectedRoom.id }
          : { type: 'UpdateRoomNotes' as const, deckId: stableId(activeDeck.id), roomId: selectedRoom.id, content }
        const result = useEditorStore.getState().executeTransaction({ commands: [command] })
        if (result.status === 'rejected') { setError(result.message); return false }
        const baseline = isEmptyRoomNotes(content) ? emptyRoomNotes() : content
        setRoomBaseline(clone(baseline)); setRoomDraft(clone(baseline)); setHazardTagsText(baseline.hazardTags.join(', ')); setError(null)
        return true
      }
      const notebook: EditorNotebook = {
        gm: normalizeRichText(notebookDraft.gm), player: normalizeRichText(notebookDraft.player),
      }
      const result = useEditorStore.getState().executeTransaction({ commands: [{ type: 'UpdateNotebook', deckId: stableId(activeDeck.id), notebook }] })
      if (result.status === 'rejected') { setError(result.message); return false }
      setNotebookBaseline(clone(notebook)); setNotebookDraft(clone(notebook)); setError(null)
      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Notes could not be applied.')
      return false
    }
  }
  const exportNotes = async (format: ExportFormat) => {
    if (!onExport) return
    setExporting(format); setError(null); setCopyMessage(null)
    try {
      const result = await onExport(format, exportAudience)
      if (!mounted.current) { URL.revokeObjectURL(result.url); return }
      if (download) URL.revokeObjectURL(download.url)
      setDownload(result)
      const anchor = globalThis.document.createElement('a')
      anchor.href = result.url
      anchor.download = result.filename
      globalThis.document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Export failed.') }
    finally { setExporting(null) }
  }
  const resolvePending = (action: PendingAction, save: boolean) => {
    if (save && !commit()) return
    if (!save) {
      if (workspace === 'room') { setRoomDraft(clone(roomBaseline)); setHazardTagsText(roomBaseline.hazardTags.join(', ')) }
      else setNotebookDraft(clone(notebookBaseline))
      setError(null); setRichTextError(null); setEditorRevision(value => value + 1)
    }
    setPending(null)
    if (action.kind === 'workspace') setWorkspaceAndReset(action.workspace)
    else if (action.kind === 'room') setRoom(action.roomId)
    else if (action.kind === 'close') onClose()
    else void exportNotes(action.format)
  }
  const request = (action: PendingAction) => {
    if (richTextError) { setError(richTextError); setPending(action); return }
    if (dirty) setPending(action); else resolvePending(action, false)
  }
  const cancel = () => {
    if (workspace === 'room') { setRoomDraft(clone(roomBaseline)); setHazardTagsText(roomBaseline.hazardTags.join(', ')) }
    else setNotebookDraft(clone(notebookBaseline))
    setError(null); setRichTextError(null); setEditorRevision(value => value + 1); onClose()
  }
  const roomDirty = !same(roomDraft, roomBaseline) || hazardTagsText !== roomBaseline.hazardTags.join(', ')
  const dirty = workspace === 'room' ? roomDirty : !same(notebookDraft, notebookBaseline)
  const copyMarkdown = async () => {
    if (!download?.text) return
    try { await navigator.clipboard.writeText(download.text); setCopyMessage('Markdown copied.') }
    catch { setCopyMessage('Copy failed; select text from the preview.') }
  }

  const trapFocus = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return
    const root = pending ? confirm.current : dialog.current
    const controls = Array.from(root?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? [])
    const first = controls[0], last = controls[controls.length - 1]
    if (event.shiftKey && globalThis.document.activeElement === first) { event.preventDefault(); last?.focus() }
    else if (!event.shiftKey && globalThis.document.activeElement === last) { event.preventDefault(); first?.focus() }
  }

  return <div className="notes-editor__backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) request({ kind: 'close' }) }}>
    <div ref={dialog} className="notes-editor" role="dialog" aria-modal="true" aria-labelledby="notes-editor-title" onKeyDown={event => {
      event.stopPropagation()
      if (event.key === 'Escape') { event.preventDefault(); request({ kind: 'close' }) }
      trapFocus(event)
    }}>
      <header className="notes-editor__header">
        <div><h2 id="notes-editor-title">GM & room notes</h2><p>Draft changes apply as one undoable map transaction.</p></div>
        <button ref={closeButton} type="button" className="btn-icon" aria-label="Close notes editor" onClick={() => request({ kind: 'close' })}>×</button>
      </header>
      <div className="notes-editor__body">
        <aside className="notes-editor__rooms" aria-label="Rooms">
          <h3>Rooms</h3>
          {!activeDeck && <p className="notes-editor__muted">No map is open.</p>}
          {activeRooms.map(room => <button type="button" key={room.id} className={selectedRoomId === room.id ? 'is-selected' : ''}
            onClick={() => selectedRoomId === room.id ? undefined : request({ kind: 'room', roomId: room.id })}>{room.name || room.id}</button>)}
        </aside>
        <main className="notes-editor__main">
          <nav className="notes-editor__tabs" aria-label="Notes section">
            {([{ id: 'room', label: 'Room notes' }, { id: 'gm', label: 'GM notebook' }, { id: 'player', label: 'Player notebook' }] as const).map(tab => <button type="button" key={tab.id}
              aria-current={workspace === tab.id ? 'page' : undefined} className={workspace === tab.id ? 'is-active' : ''} onClick={() => workspace === tab.id ? undefined : request({ kind: 'workspace', workspace: tab.id })}>{tab.label}</button>)}
          </nav>
          {workspace === 'room' ? selectedRoom ? <section className="notes-editor__form">
            <div className="notes-editor__room-title"><span>{selectedRoom.name || selectedRoom.id}</span><code>{selectedRoom.id}</code></div>
            <label className="label" htmlFor="room-note-purpose">Purpose</label>
            <textarea id="room-note-purpose" className="input" rows={2} value={roomDraft.purpose} onChange={event => setRoomDraft(value => ({ ...value, purpose: event.target.value }))} />
            <label className="label" htmlFor="room-note-hazards">Hazard tags</label>
            <input id="room-note-hazards" className="input" value={hazardTagsText} onChange={event => setHazardTagsText(event.target.value)} placeholder="vacuum, radiation, alarm" />
            <div className="notes-editor__fields">
              {(['loot', 'clue', 'encounter'] as const).map(field => <div key={field}><label className="label capitalize" htmlFor={`room-note-${field}`}>{field}</label>
                <textarea id={`room-note-${field}`} className="input" rows={3} value={roomDraft[field]} onChange={event => setRoomDraft(value => ({ ...value, [field]: event.target.value }))} /></div>)}
            </div>
            <label className="notes-editor__visibility"><input type="checkbox" checked={roomDraft.visibleToPlayer} onChange={event => setRoomDraft(value => ({ ...value, visibleToPlayer: event.target.checked }))} /> Visible to players</label>
            {roomDraft.visibleToPlayer && <p className="notes-editor__notice">All room fields and this note are included in player-facing notes export.</p>}
            <RichNotesInput key={`room:${activeDeck?.id}:${selectedRoom.id}:${editorRevision}`} id="room-rich-notes" label="Room narrative" value={roomDraft.notes} rooms={rooms} onChange={notes => setRoomDraft(value => ({ ...value, notes }))} onValidationError={setRichTextError} />
          </section> : <p className="notes-editor__empty">Select a room to add structured notes.</p> : <section className="notes-editor__form">
            <p className="notes-editor__notebook-intro">{workspace === 'gm' ? 'Private GM notebook. Room links remain valid even if a room is later missing.' : 'Player notebook. Keep this version safe to reveal.'}</p>
            <RichNotesInput key={`notebook:${workspace}:${editorRevision}`} id={`${workspace}-notebook`} label={workspace === 'gm' ? 'GM notebook' : 'Player notebook'} value={notebookDraft[workspace]}
              rooms={rooms} onChange={notes => setNotebookDraft(value => ({ ...value, [workspace]: notes }))} onValidationError={setRichTextError} />
          </section>}
        </main>
      </div>
      <footer className="notes-editor__footer">
        <div className="notes-editor__export">
          <select className="input" aria-label="Notes export audience" value={exportAudience} onChange={event => setExportAudience(event.target.value as 'gm' | 'player')} disabled={!onExport || exporting !== null}>
            <option value="gm">GM export</option><option value="player">Player export</option>
          </select>
          <button type="button" className="btn btn-secondary text-xs" disabled={!onExport || exporting !== null || richTextError !== null} onClick={() => request({ kind: 'export', format: 'markdown' })}>{exporting === 'markdown' ? 'Exporting…' : 'Export Markdown'}</button>
          <button type="button" className="btn btn-secondary text-xs" disabled={!onExport || exporting !== null || richTextError !== null} onClick={() => request({ kind: 'export', format: 'pdf' })}>{exporting === 'pdf' ? 'Exporting…' : 'Export PDF'}</button>
        </div>
        <div className="notes-editor__actions"><button type="button" className="btn btn-secondary" onClick={cancel}>Cancel</button><button type="button" className="btn btn-cyber" disabled={!dirty || richTextError !== null} onClick={commit}>Apply</button></div>
      </footer>
      {download && <section className="notes-editor__download" role="status"><a href={download.url} download={download.filename}>{download.filename}</a><button type="button" className="btn btn-secondary text-xs" onClick={() => { URL.revokeObjectURL(download.url); setDownload(null) }}>Dismiss</button>
        {download.text !== undefined && <><button type="button" className="btn btn-secondary text-xs" onClick={() => void copyMarkdown()}>Copy Markdown</button><details><summary>Preview text</summary><pre>{download.text}</pre></details></>}{copyMessage && <span>{copyMessage}</span>}</section>}
      {error && <p className="notes-editor__error" role="alert">{error}</p>}
      {pending && <div ref={confirm} className="notes-editor__confirm" role="alertdialog" aria-modal="true" aria-labelledby="notes-confirm-title"><div><h3 id="notes-confirm-title">Unsaved notes</h3><p>Save this draft before continuing?</p><div className="notes-editor__confirm-actions"><button type="button" className="btn btn-cyber" disabled={richTextError !== null} onClick={() => resolvePending(pending, true)}>Save</button><button type="button" className="btn btn-secondary" onClick={() => resolvePending(pending, false)}>Discard</button><button type="button" className="btn btn-secondary" onClick={() => setPending(null)}>Keep editing</button></div></div></div>}
    </div>
  </div>
}
