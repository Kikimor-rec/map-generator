import {
  FREIGHTER_SECTIONS,
  DEFAULT_FREIGHTER_HULL,
  getFreighterHullLayout,
  type FreighterHullPlan,
  type FreighterSectionKind,
} from '../../domain/freighterHull'

const SECTION_COLORS: Record<FreighterSectionKind, { fill: string; stroke: string }> = {
  command: { fill: '#2563eb', stroke: '#93c5fd' },
  crew: { fill: '#15803d', stroke: '#86efac' },
  cargo: { fill: '#b45309', stroke: '#fcd34d' },
  engineering: { fill: '#b91c1c', stroke: '#fca5a5' },
  docking: { fill: '#7e22ce', stroke: '#d8b4fe' },
}

export interface FreighterHullComposerProps {
  readonly plan: FreighterHullPlan
  readonly sections: readonly FreighterSectionKind[]
  readonly disabled: boolean
  readonly onPlanChange: (plan: FreighterHullPlan) => void
  readonly onSectionsChange: (sections: readonly FreighterSectionKind[]) => void
}

export function FreighterHullComposer({
  plan,
  sections,
  disabled,
  onPlanChange,
  onSectionsChange,
}: FreighterHullComposerProps) {
  const layout = getFreighterHullLayout(plan)
  const selected = new Set(sections)
  const missing = FREIGHTER_SECTIONS.filter(section => !selected.has(section.kind))

  const toggleSection = (kind: FreighterSectionKind) => {
    const next = selected.has(kind)
      ? FREIGHTER_SECTIONS.filter(section => section.kind !== kind && selected.has(section.kind)).map(section => section.kind)
      : FREIGHTER_SECTIONS.filter(section => selected.has(section.kind) || section.kind === kind).map(section => section.kind)
    onSectionsChange(next)
  }

  const loadPreset = () => {
    onPlanChange(DEFAULT_FREIGHTER_HULL)
    onSectionsChange(FREIGHTER_SECTIONS.map(section => section.kind))
  }

  return <section className="rounded border border-space-600 bg-space-900/60 p-3 space-y-3" aria-label="Cargo hull composer">
    <div className="flex items-start justify-between gap-3">
      <div>
        <h3 className="text-sm font-medium text-space-100">Cargo hull</h3>
        <p className="mt-1 text-xs text-space-400">Choose the ship masses before generating the rooms and corridors inside them.</p>
      </div>
      <button type="button" className="btn btn-secondary shrink-0 text-xs" disabled={disabled} onClick={loadPreset}>Load cargo hull preset</button>
    </div>

    <fieldset disabled={disabled} className="grid gap-2 sm:grid-cols-2">
      <label className="block text-xs text-space-300">Cargo bay
        <select aria-label="Cargo bay size" className="input mt-1" value={plan.cargoLength} onChange={event => onPlanChange({ ...plan, cargoLength: event.target.value as FreighterHullPlan['cargoLength'] })}>
          <option value="compact">Compact cargo bay</option>
          <option value="extended">Extended cargo bay</option>
        </select>
      </label>
      <label className="block text-xs text-space-300">Docking side
        <select aria-label="Docking side" className="input mt-1" value={plan.dockingSide} onChange={event => onPlanChange({ ...plan, dockingSide: event.target.value as FreighterHullPlan['dockingSide'] })}>
          <option value="port">Port</option>
          <option value="starboard">Starboard</option>
        </select>
      </label>
    </fieldset>

    <div className="rounded border border-space-700 bg-space-950 p-2" aria-label="Cargo hull layout preview">
      <svg className="mx-auto block h-[min(33vh,270px)] w-full" viewBox={`0 0 ${layout.width} ${layout.height}`} role="img" aria-label="True-scale cargo hull section layout">
        <rect x="0" y="0" width={layout.width} height={layout.height} fill="#09111d" />
        {layout.sections.map(section => {
          const color = SECTION_COLORS[section.kind]
          const present = selected.has(section.kind)
          return <g key={section.kind} opacity={present ? 1 : 0.2}>
            <rect x={section.x} y={section.y} width={section.width} height={section.height} rx="0.7" fill={color.fill} stroke={color.stroke} strokeWidth="0.35" />
            <text x={section.x + section.width / 2} y={section.y + section.height / 2} fill="white" fontSize="1.4" textAnchor="middle" dominantBaseline="middle">{FREIGHTER_SECTIONS.find(value => value.kind === section.kind)?.label}</text>
          </g>
        })}
      </svg>
    </div>

    <fieldset disabled={disabled} className="grid gap-2 sm:grid-cols-2">
      <legend className="mb-1 text-xs text-space-300">Functional sections</legend>
      {FREIGHTER_SECTIONS.map(section => {
        const active = selected.has(section.kind)
        const color = SECTION_COLORS[section.kind]
        return <button key={section.kind} type="button" aria-pressed={active} title={`${active ? 'Remove' : 'Add'} ${section.label} section`} className={`rounded border px-2 py-2 text-left text-xs transition-colors ${active ? 'border-space-300 text-space-100' : 'border-space-700 text-space-400'}`} style={active ? { backgroundColor: color.fill } : undefined} onClick={() => toggleSection(section.kind)}>
          <span className="font-medium">{section.label}</span>
          <span className="ml-2 opacity-80">{active ? 'Included' : 'Missing'}</span>
        </button>
      })}
    </fieldset>

    {missing.length > 0
      ? <p role="status" className="rounded bg-amber-950/60 px-2 py-2 text-xs text-amber-200">This is an initial draft. Add {missing.map(section => section.label).join(', ')} before generating.</p>
      : <p role="status" className="rounded bg-emerald-950/60 px-2 py-2 text-xs text-emerald-200">Hull is ready to generate a draft map. You can still edit its rooms, routes, and hull after applying it.</p>}
  </section>
}
