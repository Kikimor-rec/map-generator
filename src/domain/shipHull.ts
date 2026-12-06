import type { FreighterHullSection } from './freighterHull'

export type ShipSubtype = 'military' | 'freighter' | 'explorer' | 'passenger' | 'mining' | 'carrier' | 'colonizer'
export interface ShipHullPlan { readonly subtype: ShipSubtype; readonly span: 'compact' | 'extended'; readonly dockingSide: 'port' | 'starboard'; readonly contour?: 'profiled' }
export const DEFAULT_SHIP_HULL: ShipHullPlan = { subtype: 'freighter', span: 'compact', dockingSide: 'port', contour: 'profiled' }
const PROFILES = {
  military: { classic: [2, 0, 0], bow: [15, 11], crew: [19, 10], bay: 27, stern: 23, label: 'Combat' },
  freighter: { classic: [0, 0, 0], bow: [13, 8], crew: [19, 10], bay: 29, stern: 19, label: 'Cargo' },
  explorer: { classic: [1, 1, 0], bow: [13, 14], crew: [19, 11], bay: 25, stern: 19, label: 'Science' },
  passenger: { classic: [0, 2, 0], bow: [17, 8], crew: [29, 15], bay: 25, stern: 19, label: 'Passengers' },
  mining: { classic: [0, 0, 2], bow: [13, 8], crew: [19, 10], bay: 33, stern: 23, label: 'Mining' },
  carrier: { classic: [0, 0, 4], bow: [13, 8], crew: [21, 10], bay: 37, stern: 25, label: 'Hangar' },
  colonizer: { classic: [0, 3, 1], bow: [15, 8], crew: [23, 14], bay: 29, stern: 29, label: 'Colony' },
} as const

export function parseShipHullPlan(value: unknown): ShipHullPlan {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid ship hull plan')
  const keys = Object.keys(value)
  const { subtype, span, dockingSide, contour } = value as Record<string, unknown>
  const profiled = keys.length === 4 && keys.includes('contour') && contour === 'profiled'
  if ((keys.length !== 3 && !profiled) || !keys.includes('subtype') || !keys.includes('span') || !keys.includes('dockingSide') ||
      typeof subtype !== 'string' || !Object.prototype.hasOwnProperty.call(PROFILES, subtype) ||
      (span !== 'compact' && span !== 'extended') || (dockingSide !== 'port' && dockingSide !== 'starboard')) {
    throw new TypeError('Invalid ship hull plan')
  }
  return { subtype: subtype as ShipSubtype, span, dockingSide, ...(profiled ? { contour: 'profiled' as const } : {}) }
}

export function getShipHullLayout(plan: ShipHullPlan) {
  const cargoHeight = plan.span === 'extended' ? 22 : 16
  const profile = PROFILES[plan.subtype]
  if (plan.contour !== 'profiled') {
    const [command, crew, cargo] = profile.classic
    const engineeringY = 20 + cargoHeight + crew
    const sections: readonly FreighterHullSection[] = [
      { kind: 'command', x: 14 - command, y: 2, width: 13 + command, height: 8 },
      { kind: 'crew', x: 11, y: 10, width: 19, height: 10 + crew },
      { kind: 'cargo', x: 8, y: 20 + crew, width: 25 + cargo, height: cargoHeight },
      { kind: 'engineering', x: 11, y: engineeringY, width: 19, height: 12 },
      { kind: 'docking', x: plan.dockingSide === 'port' ? 2 : 33 + cargo, y: 24 + crew, width: 6, height: 8 },
    ]
    return { width: 41 + cargo, height: engineeringY + 14, spineX: 20, sections }
  }

  const spineX = 26
  const centered = (width: number) => spineX - Math.floor(width / 2)
  const [bowWidth, bowHeight] = profile.bow
  const [crewWidth, crewHeight] = profile.crew
  const crewY = 2 + bowHeight
  const cargoX = centered(profile.bay)
  const cargoY = crewY + crewHeight
  const engineeringY = cargoY + cargoHeight
  const port = plan.dockingSide === 'port'
  const nose = plan.subtype === 'freighter' ? 2 : 3
  const sections: readonly FreighterHullSection[] = [
    { kind: 'command', x: centered(bowWidth), y: 2, width: bowWidth, height: bowHeight, corners: { topLeft: nose, topRight: nose } },
    { kind: 'crew', x: centered(crewWidth), y: crewY, width: crewWidth, height: crewHeight, corners: { topLeft: 2, topRight: 2 } },
    { kind: 'cargo', x: cargoX, y: cargoY, width: profile.bay, height: cargoHeight, corners: { bottomLeft: 3, bottomRight: 3 } },
    { kind: 'engineering', x: centered(profile.stern), y: engineeringY, width: profile.stern, height: 12, corners: { bottomLeft: 2, bottomRight: 2 } },
    { kind: 'docking', x: port ? cargoX - 6 : cargoX + profile.bay,
      y: cargoY + (plan.subtype === 'carrier' ? 6 : 4), width: 6, height: 8,
      corners: port ? { topLeft: 2, bottomLeft: 1 } : { topRight: 2, bottomRight: 1 } },
  ]
  return { width: spineX * 2 + 1, height: engineeringY + 14, spineX, sections }
}

export function shipPayloadLabel(subtype: ShipSubtype): string {
  return PROFILES[subtype].label
}
