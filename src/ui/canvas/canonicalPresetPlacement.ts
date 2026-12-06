import type { EditorDocument } from '../../domain/editorDocument'
import type { EditorPreset } from '../../domain/editorPresets'
import { findPresetDockingCandidate, type PresetDockCandidate, type PresetDocking } from '../../domain/editorPresetDocking'
import type { MapDeck, StableId } from '../../domain/mapDocumentV2'
import type { IntPoint } from '../../geometry/types'

export interface CanonicalPresetPlacementSession {
  readonly preset: EditorPreset
  readonly document: EditorDocument
  readonly deckId: StableId
  readonly idPrefix: StableId
  readonly autoDocking: boolean
}
export interface PresetPlacementResolution {
  readonly position: IntPoint
  readonly docking?: PresetDocking
  readonly candidate: PresetDockCandidate | null
}
export function resolvePresetPlacement(session: CanonicalPresetPlacementSession, activeDeck: MapDeck | undefined, rawPosition: IntPoint, radius: number, bypassDocking: boolean): PresetPlacementResolution {
  const pointer = { x: Math.round(rawPosition.x), y: Math.round(rawPosition.y) }
  const candidate = session.autoDocking && !bypassDocking && activeDeck
    ? findPresetDockingCandidate(session.preset, activeDeck, pointer, radius)
    : null
  return candidate
    ? { position: candidate.position, docking: candidate.docking, candidate }
    : { position: { x: Math.round(pointer.x / 1024) * 1024, y: Math.round(pointer.y / 1024) * 1024 }, candidate: null }
}
export function presetPlacementIdentity(resolution: PresetPlacementResolution | null) {
  return resolution ? `${resolution.position.x}:${resolution.position.y}:${resolution.docking ? JSON.stringify(resolution.docking) : ''}` : ''
}
