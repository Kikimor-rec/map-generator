import { useEditorStore } from '../../store/editorStore'
import {
  editorDiagnosticBannerModel,
  selectEditorDiagnosticBannerDiagnostic,
  type EditorDiagnosticBannerModel,
} from './editorDiagnosticBannerModel'

interface EditorDiagnosticBannerContentProps {
  readonly model: EditorDiagnosticBannerModel
}

export function EditorDiagnosticBannerContent({ model }: EditorDiagnosticBannerContentProps) {
  return (
    <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center px-3">
      <div
        role="alert"
        aria-live="assertive"
        className="flex w-full max-w-xl flex-col gap-1 border-l-2 border-amber-400 bg-space-900/95 px-3 py-2 text-xs text-amber-100 shadow-lg shadow-space-950/40 sm:flex-row sm:items-baseline sm:gap-2"
      >
        <span translate="no" className="block min-w-0 break-all font-mono text-amber-300">
          <span title={`Route ${model.routeId} / ${model.reason}`}>
            {model.reason === 'blocked-stub' ? 'The corridor does not fit at this doorway. Increase the room size or move the doorway away from a corner.'
              : model.reason === 'outside-envelope' ? 'This change would take the corridor outside the hull.'
                : 'No clear corridor path at this position.'}
          </span>
        </span>
        <span className="block min-w-0 break-words text-space-200">{model.hint}</span>
      </div>
    </div>
  )
}

export function EditorDiagnosticBanner() {
  const firstDiagnostic = useEditorStore(state => state.diagnostics[0])
  const diagnostic = useEditorStore(selectEditorDiagnosticBannerDiagnostic)
  const model = editorDiagnosticBannerModel(diagnostic === undefined ? [] : [diagnostic])
  if (model) return <EditorDiagnosticBannerContent model={model} />
  if (!firstDiagnostic) return null
  return <div role="alert" className="pointer-events-none absolute inset-x-4 top-3 z-20 rounded border border-amber-400 bg-space-900/95 p-3 text-sm text-amber-100">
    {firstDiagnostic.message}
  </div>
}
