import type { RouteNoPathReason, RouteRepairHint, StableId } from '../../domain'
import type { EditorDiagnostic, EditorStoreState } from '../../store/editorStore'

export interface EditorDiagnosticBannerModel {
  readonly routeId: StableId
  readonly reason: RouteNoPathReason
  readonly hint: string
}

const REPAIR_HINT_COPY: Record<RouteRepairHint, string> = {
  cancel: 'Cancel the room change.',
  'move-room': 'Move the room to another position.',
}
const GENERIC_REPAIR_HINT = 'Adjust the room position or cancel the change.'

export function selectEditorDiagnosticBannerDiagnostic(
  state: Pick<EditorStoreState, 'diagnostics'>
): EditorDiagnostic | undefined {
  return state.diagnostics.find(item => item.code === 'route-no-path' && item.context)
}

export function editorDiagnosticBannerModel(
  diagnostics: readonly EditorDiagnostic[]
): EditorDiagnosticBannerModel | null {
  const diagnostic = selectEditorDiagnosticBannerDiagnostic({ diagnostics })
  const repairHint = diagnostic?.context?.repairHints[0]
  if (!diagnostic?.context) return null

  return {
    routeId: diagnostic.context.routeId,
    reason: diagnostic.context.reason,
    hint: repairHint === undefined
      ? GENERIC_REPAIR_HINT
      : REPAIR_HINT_COPY[repairHint] ?? GENERIC_REPAIR_HINT,
  }
}
