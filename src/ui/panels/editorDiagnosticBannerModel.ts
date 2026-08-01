import type { RouteNoPathReason, RouteRepairHint, StableId } from '../../domain'
import type { EditorDiagnostic } from '../../store/editorStore'

export interface EditorDiagnosticBannerModel {
  readonly routeId: StableId
  readonly reason: RouteNoPathReason
  readonly hint: string
}

const REPAIR_HINT_COPY: Record<RouteRepairHint, string> = {
  cancel: 'Cancel the room change.',
  'move-room': 'Move the room to another position.',
}

export function editorDiagnosticBannerModel(
  diagnostics: readonly EditorDiagnostic[]
): EditorDiagnosticBannerModel | null {
  const diagnostic = diagnostics.find(item => item.code === 'route-no-path' && item.context)
  const repairHint = diagnostic?.context?.repairHints[0]
  if (!diagnostic?.context || repairHint === undefined) return null

  return {
    routeId: diagnostic.context.routeId,
    reason: diagnostic.context.reason,
    hint: REPAIR_HINT_COPY[repairHint],
  }
}
