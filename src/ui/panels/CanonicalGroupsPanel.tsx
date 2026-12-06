import { useState } from 'react'
import { EditorTool } from '../../core/types'
import { actions, useEditor } from '../../store/EditorContext'
import { useEditorStore } from '../../store/editorStore'
import { objectsSelection, selectionObjects } from '../../store/editorSelection'
import type { EditorGroup } from '../../domain/editorGroups'
import { groupCanonicalSelection, ungroupCanonicalSelection, centerCanonicalSelection } from '../canvas/canonicalSelectionActions'

function GroupRow({ group, disabled }: { readonly group: EditorGroup; readonly disabled: boolean }) {
  const { dispatch } = useEditor()
  const [name, setName] = useState(group.name)
  return <div className="rounded border border-space-700 p-2 space-y-2">
    <button type="button" className="w-full text-left text-xs text-cyber-blue" disabled={disabled} aria-label={`Select group ${group.name}`} onClick={() => {
      dispatch(actions.setActiveTool(EditorTool.Select))
      useEditorStore.getState().setSelection(objectsSelection(group.members.map(member => ({ kind: member.kind === 'route' ? 'corridor' as const : member.kind, id: member.id }))))
      centerCanonicalSelection(true)
    }}>{group.name} · {group.members.length} objects</button>
    <form className="flex gap-2" onSubmit={event => {
      event.preventDefault()
      useEditorStore.getState().executeTransaction({ commands: [{ type: 'RenameGroup', deckId: group.deckId, groupId: group.id, name }] })
    }}>
      <input className="input text-xs min-w-0" aria-label={`Name for group ${group.name}`} maxLength={128} value={name} disabled={disabled} onChange={event => setName(event.target.value)} />
      <button type="submit" className="btn btn-secondary text-xs" disabled={disabled || !name.trim() || name.trim() === group.name}>Rename</button>
    </form>
    <button type="button" className="btn btn-secondary text-xs" disabled={disabled} aria-label={`Ungroup ${group.name}`} onClick={() =>
      useEditorStore.getState().executeTransaction({ commands: [{ type: 'Ungroup', deckId: group.deckId, groupIds: [group.id] }] })}>Ungroup</button>
  </div>
}

export function CanonicalGroupsPanel() {
  const document = useEditorStore(state => state.document)
  const deckId = useEditorStore(state => state.activeDeckId)
  const selection = useEditorStore(state => state.selection)
  const pending = useEditorStore(state => state.preview !== null)
  const individual = useEditorStore(state => state.editGroupMembers)
  const [name, setName] = useState('')
  if (!document || !deckId) return null
  const groups = (document.groups ?? []).filter(group => group.deckId === deckId)
  const objects = selectionObjects(document, deckId, selection)
  const selectedIds = new Set(objects.map(object => object.id))
  const hasGroup = groups.some(group => group.members.some(member => selectedIds.has(member.id)))
  return <section className="panel m-2 shrink-0" aria-label="Groups">
    <div className="panel-header">Groups <span className="text-space-400">({groups.length})</span></div>
    <div className="p-2 space-y-2">
      <form onSubmit={event => { event.preventDefault(); if (groupCanonicalSelection(name)?.status === 'ready') setName('') }} className="space-y-2">
        <input className="input text-xs" aria-label="New group name" placeholder="Group name" maxLength={128} disabled={pending} value={name} onChange={event => setName(event.target.value)} />
        <div className="flex gap-2">
          <button type="submit" className="btn btn-secondary text-xs" title="Ctrl/Cmd+G" disabled={pending || objects.length < 2}>Group selection</button>
          <button type="button" className="btn btn-secondary text-xs" title="Ctrl/Cmd+Shift+G" disabled={pending || !hasGroup} onClick={() => ungroupCanonicalSelection()}>Ungroup selection</button>
        </div>
      </form>
      <label className="flex gap-2 text-xs text-space-300"><input type="checkbox" checked={individual} disabled={pending} onChange={event => useEditorStore.getState().setEditGroupMembers(event.target.checked)} />Edit group members individually</label>
      <p className="text-xs text-space-400">Click a member to select its group. Groups are saved with the map; locks and connection rules still apply.</p>
      <div className="max-h-64 overflow-y-auto space-y-2">{groups.map(group => <GroupRow key={`${document.id}:${group.id}:${group.name}`} group={group} disabled={pending} />)}</div>
    </div>
  </section>
}
