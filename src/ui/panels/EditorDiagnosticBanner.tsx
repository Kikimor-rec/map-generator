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
          Route {model.routeId} / {model.reason}
        </span>
        <span className="block min-w-0 break-words text-space-200">{model.hint}</span>
      </div>
    </div>
  )
}

export function EditorDiagnosticBanner() {
  const diagnostic = useEditorStore(selectEditorDiagnosticBannerDiagnostic)
  const model = editorDiagnosticBannerModel(diagnostic === undefined ? [] : [diagnostic])
  return model === null ? null : <EditorDiagnosticBannerContent model={model} />
}
