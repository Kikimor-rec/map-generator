import type { MultiPolygon, Ring } from '../geometry/types'
import { hullContainsGeometry, validateHullTopology } from './editorHullGeometry'
import { compileFacilityEnvelopeV1 } from './facilityEnvelopeCompiler'
import { getFacilityHullLayout, parseFacilityHullPlan, type EditorHullPlan } from './facilityHullPlan'
import { parseFreighterHullPlan } from './freighterHull'
import { cellsToGeometryUnits } from './geometryUnits'
import { stableId, type MapDocumentV2, type StableId } from './mapDocumentV2'

export const MAX_EDITOR_FACILITY_COMPOSITIONS = 16

export type EditorFacilityComposition = EditorHullPlan & { readonly deckId: StableId }

export function parseEditorFacilityComposition({ deckId, kind, plan }: {
  readonly deckId: string; readonly kind: unknown; readonly plan: unknown
}): EditorFacilityComposition {
  const draft: EditorHullPlan = kind === 'freighter-v1'
    ? { kind, plan: parseFreighterHullPlan(plan) }
    : parseFacilityHullPlan({ kind, plan })
  Object.freeze(draft.plan)
  return Object.freeze({ deckId: stableId(deckId), ...draft })
}

const envelopes = new Map<string, MultiPolygon>()

type SectionRectangle = Pick<ReturnType<typeof getFacilityHullLayout>['sections'][number], 'x' | 'y' | 'width' | 'height'>
function rectangleRing({ x, y, width, height }: SectionRectangle): Ring {
  return [[x, y], [x + width, y], [x + width, y + height], [x, y + height]]
    .map(([px, py]) => ({ x: cellsToGeometryUnits(px), y: cellsToGeometryUnits(py) }))
}

export function getCompositionSections(draft: EditorHullPlan) {
  const layout = getFacilityHullLayout(draft)
  const gaps = 'voids' in layout ? layout.voids : []
  return layout.sections.map(section => ({
    id: section.kind,
    geometry: {
      polygons: [{
        outer: rectangleRing(section),
        holes: gaps.filter(gap => gap.x >= section.x && gap.y >= section.y &&
          gap.x + gap.width <= section.x + section.width && gap.y + gap.height <= section.y + section.height)
          .map(rectangleRing),
      }],
    },
  }))
}

function compositionEnvelope(draft: EditorHullPlan): MultiPolygon {
  const key = JSON.stringify(draft)
  const cached = envelopes.get(key)
  if (cached) return cached
  const envelope = compileFacilityEnvelopeV1({ sections: getCompositionSections(draft), connections: [] })
  envelopes.set(key, envelope)
  return envelope
}

export function normalizeFacilityCompositions(
  document: MapDocumentV2,
  entries: readonly EditorFacilityComposition[],
): readonly EditorFacilityComposition[] {
  if (!Array.isArray(entries) || entries.length > MAX_EDITOR_FACILITY_COMPOSITIONS) {
    throw new TypeError('Too many saved hull compositions')
  }
  const used = new Set<StableId>()
  return Object.freeze(entries.map((entry): EditorFacilityComposition => {
    const composition = parseEditorFacilityComposition(entry)
    const { deckId, ...draft } = composition
    const deck = document.decks.find(value => value.id === deckId)
    if (!deck || used.has(deckId)) throw new TypeError('A hull composition must refer to one unique deck')
    used.add(deckId)
    const archetype = composition.kind === 'station-v1' ? 'station' : 'ship'
    if (document.archetype !== archetype || deck.facilityEnvelope.archetype !== archetype) {
      throw new TypeError('Unsupported hull composition for this map')
    }
    const actual = deck.facilityEnvelope.geometry
    const expected = compositionEnvelope(draft)
    if (actual.polygons.length !== expected.polygons.length || actual.polygons.some(polygon =>
      polygon.outer.length + (polygon.holes ?? []).reduce((total, ring) => total + ring.length, 0) > 128)) {
      throw new TypeError('The saved composition does not match the hull')
    }
    validateHullTopology(actual)
    if (!hullContainsGeometry(actual, expected) || !hullContainsGeometry(expected, actual)) {
      throw new TypeError('The saved composition does not match the hull')
    }
    return composition
  }))
}
