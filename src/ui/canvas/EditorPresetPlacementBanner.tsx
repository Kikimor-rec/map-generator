import type { EditorPreset } from '../../domain/editorPresets'
export type PresetPlacementFeedback = { readonly status: 'pending' | 'valid' | 'invalid'; readonly message?: string }

export function EditorPresetPlacementBanner({preset,onCancel,autoDocking,onAutoDockingChange,feedback}:{readonly preset:EditorPreset;readonly onCancel:()=>void;readonly autoDocking:boolean;readonly onAutoDockingChange:(enabled:boolean)=>void;readonly feedback:PresetPlacementFeedback|null}) {
  return <div className="absolute top-2 left-2 z-50 bg-space-900 border border-cyber-blue rounded p-2 text-xs text-space-200 flex items-center gap-2" role="status">
    <span>{preset.name}: click the map to place on the grid. Escape cancels.</span>
    {preset.schemaVersion===2 && <span>{preset.document.decks.length} floors; missing levels will be created.</span>}
    <label className="flex items-center gap-1"><input type="checkbox" checked={autoDocking} onChange={event=>onAutoDockingChange(event.target.checked)} />Auto-connect ports</label>
    {feedback && <span className={feedback.status==='invalid'?'text-red-300':feedback.status==='valid'?'text-green-300':'text-cyber-blue'}>{feedback.status==='pending'?'Checking placement…':feedback.message ?? (feedback.status==='valid'?'Placement ready':'Placement rejected')}</span>}
    <button type="button" className="btn btn-secondary text-xs" onClick={onCancel}>Cancel preset placement</button>
  </div>
}
