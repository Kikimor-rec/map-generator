import type { HullSectionRectangle } from './hullSectionOutline'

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
  readonly contour?: 'profiled'
}

export const DEFAULT_STATION_HULL: StationHullPlan = {
  subtype: 'research', span: 'compact', dockingSide: 'port', contour: 'profiled',
}

const SPECIALTY_WIDTH: Record<StationSubtype, number> = {
  trading: 16, research: 14, military: 13, mining: 18, manufacturing: 17, civilian: 15, habitat: 12,
}

const PROFILES = {
  trading: { hub: [28, 17], dock: 18, specialty: 17, living: [15, 11], power: [17, 11] },
  research: { hub: [20, 17], dock: 12, specialty: 21, living: [15, 15], power: [17, 11] },
  military: { hub: [21, 17], dock: 12, specialty: 13, living: [15, 10], power: [17, 10] },
  mining: { hub: [18, 17], dock: 13, specialty: 23, living: [15, 11], power: [21, 16] },
  manufacturing: { hub: [24, 17], dock: 16, specialty: 19, living: [15, 11], power: [25, 16] },
  civilian: { hub: [26, 19], dock: 14, specialty: 16, living: [23, 16], power: [17, 11] },
  habitat: { hub: [29, 23], dock: 12, specialty: 13, living: [23, 14], power: [19, 11] },
} as const

export function parseStationHullPlan(value: unknown): StationHullPlan {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError('Invalid station hull plan')
  const keys = Object.keys(value)
  const { subtype, span, dockingSide, contour } = value as Record<string, unknown>
  const profiled = keys.length === 4 && keys.includes('contour') && contour === 'profiled'
  if ((keys.length !== 3 && !profiled) || !keys.includes('subtype') || !keys.includes('span') || !keys.includes('dockingSide') ||
      typeof subtype !== 'string' || !Object.prototype.hasOwnProperty.call(SPECIALTY_WIDTH, subtype) ||
      (span !== 'compact' && span !== 'extended') || (dockingSide !== 'port' && dockingSide !== 'starboard')) {
    throw new TypeError('Invalid station hull plan')
  }
  return { subtype: subtype as StationSubtype, span, dockingSide, ...(profiled ? { contour: 'profiled' as const } : {}) }
}

export function getStationHullLayout(plan: StationHullPlan) {
  const extended = plan.span === 'extended'
  const profile = plan.contour === 'profiled' ? PROFILES[plan.subtype] : undefined
  const centerX = (profile ? 40 : 32) + (extended ? 5 : 0)
  const centerY = (profile ? 31 : 24) + (extended ? 5 : 0)
  const [hubWidth, hubHeight] = profile?.hub ?? [22, 17]
  const [livingWidth, livingLength] = profile?.living ?? [15, 11]
  const [powerWidth, powerLength] = profile?.power ?? [17, 11]
  const livingHeight = livingLength + (extended ? 3 : 0)
  const powerHeight = powerLength + (extended ? 3 : 0)
  const centered = (width: number) => centerX - Math.floor(width / 2)
  const hub = { x: centered(hubWidth), y: centerY - Math.floor(hubHeight / 2), width: hubWidth, height: hubHeight }
  const dockWidth = (profile?.dock ?? 12) + (extended ? 4 : 0)
  const specialtyWidth = (profile?.specialty ?? SPECIALTY_WIDTH[plan.subtype]) + (extended ? 2 : 0)
  const port = plan.dockingSide === 'port'
  const sections: readonly (HullSectionRectangle & { readonly kind: StationSectionKind })[] = [
    { kind: 'hub', ...hub, corners: profile && { topLeft: 3, topRight: 3, bottomLeft: 3, bottomRight: 3 } },
    { kind: 'docking', x: port ? hub.x - dockWidth : hub.x + hub.width, y: centerY - 5, width: dockWidth, height: 11,
      corners: profile && (port ? { topLeft: 2, bottomLeft: 2 } : { topRight: 2, bottomRight: 2 }) },
    { kind: 'specialty', x: port ? hub.x + hub.width : hub.x - specialtyWidth, y: centerY - 6, width: specialtyWidth, height: 13,
      corners: profile && (port ? { topRight: 2, bottomRight: 2 } : { topLeft: 2, bottomLeft: 2 }) },
    { kind: 'living', x: centered(livingWidth), y: hub.y - livingHeight, width: livingWidth, height: livingHeight,
      corners: profile && { topLeft: 2, topRight: 2 } },
    { kind: 'power', x: centered(powerWidth), y: hub.y + hub.height, width: powerWidth, height: powerHeight,
      corners: profile && { bottomLeft: 2, bottomRight: 2 } },
  ]
  const voids = plan.subtype === 'habitat'
    ? [profile
        ? { x: centerX - 7, y: centerY - 4, width: 14, height: 9 }
        : { x: centerX - 4, y: centerY - 2, width: 8, height: 5 }]
    : []
  return { width: centerX * 2, height: hub.y + hub.height + powerHeight + 2, sections, voids, centerX, centerY }
}
