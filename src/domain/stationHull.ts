export const STATION_SECTIONS = [
  { kind: 'hub', label: 'Central Hub' },
  { kind: 'docking', label: 'Docking Perimeter' },
  { kind: 'power', label: 'Power and Service' },
  { kind: 'living', label: 'Living Sector' },
  { kind: 'specialty', label: 'Specialty Sector' },
] as const

export type StationSectionKind = typeof STATION_SECTIONS[number]['kind']
export type StationSubtype = 'trading' | 'research' | 'military' | 'mining' | 'manufacturing' | 'civilian' | 'habitat'

export interface StationHullPlan {
  readonly subtype: StationSubtype
  readonly span: 'compact' | 'extended'
  readonly dockingSide: 'port' | 'starboard'
}

export const DEFAULT_STATION_HULL: StationHullPlan = {
  subtype: 'research', span: 'compact', dockingSide: 'port',
}

const SPECIALTY_WIDTH: Record<StationSubtype, number> = {
  trading: 16, research: 14, military: 13, mining: 18, manufacturing: 17, civilian: 15, habitat: 12,
}

export function parseStationHullPlan(value: unknown): StationHullPlan {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError('Invalid station hull plan')
  const keys = Object.keys(value)
  const { subtype, span, dockingSide } = value as Record<string, unknown>
  if (keys.length !== 3 || !keys.includes('subtype') || !keys.includes('span') || !keys.includes('dockingSide') ||
      typeof subtype !== 'string' || !Object.prototype.hasOwnProperty.call(SPECIALTY_WIDTH, subtype) ||
      (span !== 'compact' && span !== 'extended') || (dockingSide !== 'port' && dockingSide !== 'starboard')) {
    throw new TypeError('Invalid station hull plan')
  }
  return { subtype: subtype as StationSubtype, span, dockingSide }
}

export function getStationHullLayout(plan: StationHullPlan) {
  const extended = plan.span === 'extended'
  const centerX = extended ? 37 : 32
  const centerY = extended ? 29 : 24
  const hub = { x: centerX - 11, y: centerY - 8, width: 22, height: 17 }
  const arms = extended ? 14 : 11
  const dockWidth = extended ? 16 : 12
  const specialtyWidth = SPECIALTY_WIDTH[plan.subtype] + (extended ? 2 : 0)
  const port = plan.dockingSide === 'port'
  const sections: readonly ({ readonly kind: StationSectionKind } & typeof hub)[] = [
    { kind: 'hub', ...hub },
    { kind: 'docking', x: port ? hub.x - dockWidth : hub.x + hub.width, y: centerY - 5, width: dockWidth, height: 11 },
    { kind: 'specialty', x: port ? hub.x + hub.width : hub.x - specialtyWidth, y: centerY - 6, width: specialtyWidth, height: 13 },
    { kind: 'living', x: centerX - 7, y: hub.y - arms, width: 15, height: arms },
    { kind: 'power', x: centerX - 8, y: hub.y + hub.height, width: 17, height: arms },
  ]
  const voids = plan.subtype === 'habitat'
    ? [{ x: centerX - 4, y: centerY - 2, width: 8, height: 5 }]
    : []
  return { width: centerX * 2, height: hub.y + hub.height + arms + 2, sections, voids, centerX, centerY }
}
