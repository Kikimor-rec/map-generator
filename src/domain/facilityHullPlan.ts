import { getFreighterHullLayout, type FreighterHullPlan } from './freighterHull'
import { getShipHullLayout, parseShipHullPlan, type ShipHullPlan } from './shipHull'
import { getStationHullLayout, parseStationHullPlan, type StationHullPlan } from './stationHull'

export type FacilityHullPlan =
  | { readonly kind: 'ship-v1'; readonly plan: ShipHullPlan }
  | { readonly kind: 'station-v1'; readonly plan: StationHullPlan }

export type EditorHullPlan = FacilityHullPlan | { readonly kind: 'freighter-v1'; readonly plan: FreighterHullPlan }

export function parseFacilityHullPlan(value: unknown): FacilityHullPlan {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError('Invalid facilityHull plan')
  const keys = Object.keys(value)
  if (keys.length !== 2 || !keys.includes('kind') || !keys.includes('plan')) throw new TypeError('Invalid facilityHull plan')
  const { kind, plan } = value as Record<string, unknown>
  switch (kind) {
    case 'ship-v1': return { kind, plan: parseShipHullPlan(plan) }
    case 'station-v1': return { kind, plan: parseStationHullPlan(plan) }
    default: throw new TypeError('Unknown facilityHull kind')
  }
}

export function getFacilityHullLayout(draft: EditorHullPlan) {
  switch (draft.kind) {
    case 'freighter-v1': return getFreighterHullLayout(draft.plan)
    case 'ship-v1': return getShipHullLayout(draft.plan)
    case 'station-v1': return getStationHullLayout(draft.plan)
  }
}
