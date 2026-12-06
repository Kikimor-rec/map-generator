import { getFacilityHullLayout, parseFacilityHullPlan, type FacilityHullPlan } from '../../domain/facilityHullPlan'
import { FREIGHTER_SECTIONS } from '../../domain/freighterHull'
import { hullSectionRing } from '../../domain/hullSectionOutline'
import { shipPayloadLabel } from '../../domain/shipHull'
import { STATION_SECTIONS } from '../../domain/stationHull'
import { ARCHETYPE_CONFIGS } from '../../generators/roomConfigs'
import { FACILITY_SECTION_COLORS } from '../facilitySectionStyle'

export const compositionSections = (kind: FacilityHullPlan['kind']) => kind === 'station-v1' ? STATION_SECTIONS : FREIGHTER_SECTIONS

interface FacilityHullComposerProps {
  readonly plan: FacilityHullPlan
  readonly sections: readonly string[]
  readonly disabled: boolean
  readonly onPlanChange: (plan: FacilityHullPlan) => void
  readonly onSectionsChange: (sections: readonly string[]) => void
}

export function FacilityHullComposer({
  plan,
  sections,
  disabled,
  onPlanChange,
  onSectionsChange,
}: FacilityHullComposerProps) {
  const layout = getFacilityHullLayout(plan)
  const options = compositionSections(plan.kind)
  const archetype = plan.kind === 'station-v1' ? 'station' : 'ship'
  const subtypes = ARCHETYPE_CONFIGS[archetype].subtypes
  const name = archetype === 'ship' ? 'Ship hull' : 'Station hull'
  const selected = new Set(sections)
  const missing = options.filter(section => !selected.has(section.kind))
  const label = (kind: string) => kind === 'cargo' && plan.kind === 'ship-v1'
    ? shipPayloadLabel(plan.plan.subtype)
    : options.find(value => value.kind === kind)?.label

  const toggleSection = (kind: string) => {
    onSectionsChange(selected.has(kind) ? sections.filter(value => value !== kind) : [...sections, kind])
  }
  const update = (key: 'subtype' | 'span' | 'dockingSide', value: string) =>
    onPlanChange(parseFacilityHullPlan({ kind: plan.kind, plan: { ...plan.plan, [key]: value } }))

  return <section className="rounded border border-space-600 bg-space-900/60 p-3 space-y-3" aria-label="Hull composer">
    <div className="flex items-start justify-between gap-3">
      <div>
        <h3 className="text-sm font-medium text-space-100">{name}</h3>
        <p className="mt-1 text-xs text-space-400">Choose the functional sections before generating rooms and corridors.</p>
      </div>
      <button type="button" className="btn btn-secondary shrink-0 text-xs" disabled={disabled} onClick={() => onSectionsChange(options.map(section => section.kind))}>Load hull preset</button>
    </div>

    <fieldset disabled={disabled} className="grid gap-2 sm:grid-cols-3">
      <label className="block text-xs text-space-300">Subtype
        <select className="input mt-1" value={plan.plan.subtype} onChange={event => update('subtype', event.target.value)}>
          {subtypes.map(value => <option key={value.id} value={value.id}>{value.label}</option>)}
        </select>
      </label>
      <label className="block text-xs text-space-300">Hull span
        <select className="input mt-1" value={plan.plan.span} onChange={event => update('span', event.target.value)}>
          <option value="compact">Compact</option>
          <option value="extended">Extended</option>
        </select>
      </label>
      <label className="block text-xs text-space-300">Docking side
        <select className="input mt-1" value={plan.plan.dockingSide} onChange={event => update('dockingSide', event.target.value)}>
          <option value="port">Port</option>
          <option value="starboard">Starboard</option>
        </select>
      </label>
    </fieldset>

    {!plan.plan.contour && <button type="button" className="btn btn-secondary text-xs" disabled={disabled}
      onClick={() => onPlanChange(parseFacilityHullPlan({ kind: plan.kind, plan: { ...plan.plan, contour: 'profiled' } }))}>
      Use subtype contour
    </button>}

    <div className="rounded border border-space-700 bg-space-950 p-2">
      <svg className="mx-auto block h-[min(33vh,270px)] w-full" viewBox={`0 0 ${layout.width} ${layout.height}`} role="img" aria-label="Hull section layout">
        <rect x="0" y="0" width={layout.width} height={layout.height} fill="#09111d" />
        {layout.sections.map(section => {
          const color = FACILITY_SECTION_COLORS[section.kind]
          const present = selected.has(section.kind)
          const path = 'M ' + hullSectionRing(section).map(({ x, y }) => `${x} ${y}`).join(' L ') + ' Z'
          return <g key={section.kind} opacity={present ? 1 : 0.2}>
            <path d={path} fill={color.fill} stroke={color.stroke} strokeWidth="0.35" />
            <text x={section.x + section.width / 2} y={section.y + 2.5} fill="white" fontSize="1.4" textAnchor="middle" dominantBaseline="middle">{label(section.kind)}</text>
          </g>
        })}
        {'voids' in layout && layout.voids.map(gap => <rect key={`${gap.x}:${gap.y}`} x={gap.x} y={gap.y}
          width={gap.width} height={gap.height} fill="#09111d" stroke="#94a3b8" strokeWidth="0.35" />)}
      </svg>
    </div>

    <fieldset disabled={disabled} className="grid gap-2 sm:grid-cols-2">
      <legend className="mb-1 text-xs text-space-300">Functional sections</legend>
      {options.map(section => {
        const active = selected.has(section.kind)
        const color = FACILITY_SECTION_COLORS[section.kind]
        return <button key={section.kind} type="button" aria-pressed={active} title={`${active ? 'Remove' : 'Add'} ${label(section.kind)} section`} className={`rounded border px-2 py-2 text-left text-xs transition-colors ${active ? 'border-space-300 text-space-100' : 'border-space-700 text-space-400'}`} style={active ? { backgroundColor: color.fill } : undefined} onClick={() => toggleSection(section.kind)}>
          <span className="font-medium">{label(section.kind)}</span>
          <span className="ml-2 opacity-80">{active ? 'Included' : 'Missing'}</span>
        </button>
      })}
    </fieldset>

    {missing.length > 0
      ? <p role="status" className="rounded bg-amber-950/60 px-2 py-2 text-xs text-amber-200">This is an initial draft. Add {missing.map(section => section.label).join(', ')} before generating.</p>
      : <p role="status" className="rounded bg-emerald-950/60 px-2 py-2 text-xs text-emerald-200">Hull is ready to generate a draft map. You can still edit its rooms, routes, and hull after applying it.</p>}
  </section>
}
