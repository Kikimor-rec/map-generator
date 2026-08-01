import type { EditorDiagnostic } from '../../store/editorStore'
import { editorDiagnosticBannerModel } from './editorDiagnosticBannerModel'

interface EditorDiagnosticBannerProps {
  readonly diagnostics: readonly EditorDiagnostic[]
}

export function EditorDiagnosticBanner({ diagnostics }: EditorDiagnosticBannerProps) {
  const model = editorDiagnosticBannerModel(diagnostics)
  if (model === null) return null

  return (
    <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center px-3">
      <div
        role="alert"
        aria-live="assertive"
        className="w-full max-w-xl border-l-2 border-amber-400 bg-space-900/95 px-3 py-2 text-xs text-amber-100 shadow-lg shadow-space-950/40"
      >
        <span className="font-mono text-amber-300">
          Route {model.routeId} / {model.reason}
        </span>
        <span className="ml-2 text-space-200">{model.hint}</span>
      </div>
    </div>
  )
}
