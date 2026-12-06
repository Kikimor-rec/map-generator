import type { HullSectionRectangle } from './hullSectionOutline'

export const FREIGHTER_SECTIONS = [
  { kind: 'command', label: 'Command' },
  { kind: 'crew', label: 'Crew' },
  { kind: 'cargo', label: 'Cargo' },
  { kind: 'engineering', label: 'Engineering' },
  { kind: 'docking', label: 'Docking' },
] as const

export type FreighterSectionKind = typeof FREIGHTER_SECTIONS[number]['kind']

export interface FreighterHullPlan {
  readonly cargoLength: 'compact' | 'extended'
  readonly dockingSide: 'port' | 'starboard'
}

export interface FreighterHullSection extends HullSectionRectangle {
  readonly kind: FreighterSectionKind
}

export const DEFAULT_FREIGHTER_HULL: FreighterHullPlan = {
  cargoLength: 'compact',
  dockingSide: 'port',
}

export function parseFreighterHullPlan(value: unknown): FreighterHullPlan {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Invalid freighterHull plan')
  }
  const { cargoLength, dockingSide } = value as Record<string, unknown>
  const keys = Object.keys(value)
  if (keys.length !== 2 || !keys.includes('cargoLength') || !keys.includes('dockingSide') ||
    (cargoLength !== 'compact' && cargoLength !== 'extended') ||
    (dockingSide !== 'port' && dockingSide !== 'starboard')) {
    throw new TypeError('Invalid freighterHull plan')
  }
  return { cargoLength, dockingSide }
}

/** Fixed section sockets for the first single-deck freighter. Coordinates are grid cells. */
export function getFreighterHullLayout(plan: FreighterHullPlan) {
  const cargoHeight = plan.cargoLength === 'extended' ? 22 : 16
  const engineeringY = 20 + cargoHeight
  const sections: readonly FreighterHullSection[] = [
    { kind: 'command', x: 14, y: 2, width: 13, height: 8 },
    { kind: 'crew', x: 11, y: 10, width: 19, height: 10 },
    { kind: 'cargo', x: 8, y: 20, width: 25, height: cargoHeight },
    { kind: 'engineering', x: 11, y: engineeringY, width: 19, height: 12 },
    { kind: 'docking', x: plan.dockingSide === 'port' ? 2 : 33, y: 24, width: 6, height: 8 },
  ]
  return { width: 41, height: engineeringY + 14, spineX: 20, sections }
}
