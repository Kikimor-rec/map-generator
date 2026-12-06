import type { FreighterHullSection } from './freighterHull'

export type ShipSubtype = 'military' | 'freighter' | 'explorer' | 'passenger' | 'mining' | 'carrier' | 'colonizer'
export interface ShipHullPlan { readonly subtype: ShipSubtype; readonly span: 'compact' | 'extended'; readonly dockingSide: 'port' | 'starboard' }
export const DEFAULT_SHIP_HULL: ShipHullPlan = { subtype: 'freighter', span: 'compact', dockingSide: 'port' }
const PROFILES = {
  military: { command: 2, crew: 0, cargo: 0, label: 'Combat' },
  freighter: { command: 0, crew: 0, cargo: 0, label: 'Cargo' },
  explorer: { command: 1, crew: 1, cargo: 0, label: 'Science' },
  passenger: { command: 0, crew: 2, cargo: 0, label: 'Passengers' },
  mining: { command: 0, crew: 0, cargo: 2, label: 'Mining' },
  carrier: { command: 0, crew: 0, cargo: 4, label: 'Hangar' },
  colonizer: { command: 0, crew: 3, cargo: 1, label: 'Colony' },
} as const

export function parseShipHullPlan(value: unknown): ShipHullPlan {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Invalid ship hull plan')
  const keys = Object.keys(value)
  const { subtype, span, dockingSide } = value as Record<string, unknown>
  if (keys.length !== 3 || !keys.includes('subtype') || !keys.includes('span') || !keys.includes('dockingSide') ||
      typeof subtype !== 'string' || !Object.prototype.hasOwnProperty.call(PROFILES, subtype) ||
      (span !== 'compact' && span !== 'extended') || (dockingSide !== 'port' && dockingSide !== 'starboard')) {
    throw new TypeError('Invalid ship hull plan')
  }
  return { subtype: subtype as ShipSubtype, span, dockingSide }
}

export function getShipHullLayout(plan: ShipHullPlan) {
  const cargoHeight = plan.span === 'extended' ? 22 : 16
  const engineeringY = 20 + cargoHeight
  const variation = PROFILES[plan.subtype]
  const sections: readonly FreighterHullSection[] = [
    { kind: 'command', x: 14 - variation.command, y: 2, width: 13 + variation.command, height: 8 },
    { kind: 'crew', x: 11, y: 10, width: 19, height: 10 + variation.crew },
    { kind: 'cargo', x: 8, y: 20 + variation.crew, width: 25 + variation.cargo, height: cargoHeight },
    { kind: 'engineering', x: 11, y: engineeringY + variation.crew, width: 19, height: 12 },
    { kind: 'docking', x: plan.dockingSide === 'port' ? 2 : 33 + variation.cargo, y: 24 + variation.crew, width: 6, height: 8 },
  ]
  return { width: 41 + variation.cargo, height: engineeringY + variation.crew + 14, spineX: 20, sections }
}

export function shipPayloadLabel(subtype: ShipSubtype): string {
  return PROFILES[subtype].label
}
